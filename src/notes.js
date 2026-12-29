import { dropPics, fileName, isPic, picsIn } from "./format.js";

// 资料：把纯介绍性的记录存成 资料/类别/名称.md，一条一段，同名的往后加
// 分类：这四个是默认的，“资料”下面用户自己建的文件夹也算（见 main.js 的 kinds）
export const KINDS = ["人物", "宠物", "物品", "概念"];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 还没有的分类，只有用户点名要（“放到餐厅类”“新建分类叫餐厅”“挪到餐厅”）才算，不让魔搭自己发明
export function namedKind(text, name) {
  const k = cleanTitle(name), q = "[“\"「『]?", e = escRe(k);
  if (!k || k.length > 10 || k === "附件" || k === NOTE_DIR) return "";
  return new RegExp(`${e}[”"」』]?(?:这个|这一|的)?(?:分类|类别|类|文件夹)|(?:分类|类别|文件夹)(?:名字)?(?:叫做?|是|为|：|:)?${q}${e}|(?:放|挪|移|归|存|搬|收)(?:到|进|入|在)${q}${e}`, "i").test(text) ? k : "";
}
export const pickKind = (name, kinds, text) => kinds.find((k) => k.toLowerCase() === String(name ?? "").trim().toLowerCase()) || namedKind(text, name);
export const NOTE_DIR = "资料";
const HEAD = /^## (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\s*$/;
const ID = /^\^(log-\d{8}-\d{6}(?:-\d+)?)\s*$/;
// 单独一行的图片，或指向附件文件夹的链接
const IMG = /^(?:!\[\[([^\]|]+)(?:\|[^\]]*)?|\[\[([^\]|]*\/附件\/[^\]|]+)\|[^\]]*)\]\]\s*$/;
export const isMedia = (l) => IMG.test(l.trim());
const embed = (p) => (isPic(p) || !p.includes("/附件/") ? `![[${p}]]` : `[[${p}|${fileName(p)}]]`);
const PRIV = /^私密:: 是\s*$/;
const special = (l) => HEAD.test(l) || ID.test(l) || IMG.test(l) || PRIV.test(l);

// 放在资料末尾的小块，由插件显示“提到它的日志”，内容固定，不会引起同步冲突
export const BLOCK = "```life-log\n相关日志\n```";

// 原文有没有提到这个名称。英文按整词算，避免 cat 命中 category
export function mentions(text, title) {
  if (title.length < 2) return false;
  if (/^[\x20-\x7e]+$/.test(title)) return new RegExp(`(^|[^a-z0-9])${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i").test(text);
  return text.includes(title);
}

// 原文提到了这些叫法里的哪些。names 第一个是正式名称；两个字的人的别名可能也是普通词（如“木头”），要 sure(别名) 确认是指人才算
export const shortAlias = (n, i, person) => person && i > 0 && n.length < 3;
export const called = (text, names, person, sure) => names.filter((n, i) => mentions(text, n) && (!shortAlias(n, i, person) || sure(n)));

export const cleanTitle = (t) => String(t ?? "").replace(/[\\/:*?"<>|#^[\]\n\r]+/g, " ").replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 40).trim();

// 用户明说“这个是资料”“存到资料里”“资料：…”。只认单独成句的说法，“今天在找资料”“这是资料室”不算；别的说法交给 AI 认
const SELF = "(?:这|以下|下面|上面|以上)(?:个|条|些|段|份)?(?:内容|信息|东西|记录)?";
const SAY = `${SELF}(?:都|就|也)?(?:是|算是|算|属于|当作|当|作为)(?:一?[条份个])?资料|(?:请|麻烦|帮我|给我)*(?:把|将)?(?:${SELF})?(?:请|帮我|给我|都)*(?:存|记|放|归类|归档|归|收录|收|保存|加|写|整理)(?:(?:到|进|入|在|成|为)(?:我的)?资料(?:库|里面|里|中)?|资料(?:里面|里))(?:去)?`;
const DECLARE = new RegExp(`(^|[\\s，。、；：！？,.;:!?（(【])(?:${SAY})(?:啊|哦|吧|哈|呀|来的)?($|[\\s，。、；：！？,.;:!?）)】])`, "g");
const LABEL = /^\s*资料\s*[:：\n]|[（(【[]资料[】\])）]|(^|\s)#资料(?=\s|$)/g;
// 去掉“这个是资料”这类话，剩下的才是要存的内容
export function stripDeclare(text) {
  // 前后的标点留一个：换行优先，其次句号
  const t = text.replace(LABEL, "").replace(DECLARE, (_, a, b) => [a, b].find((x) => x === "\n") || [a, b].find((x) => /[。！？.!?]/.test(x)) || (a && b && !/[（(【]/.test(a) ? a : ""));
  return t === text ? text : t.replace(/^[\s，。、；：！？,.;:!?]+|[\s，、；：,;:]+$/g, "") || text;
}
export const declared = (text) => stripDeclare(text) !== text;

const LOG = "## 冲突日志";

// 资料文件 = 属性 + 正文（只有最新内容，用户可以随便改）+ 冲突日志 + 等待合并的新内容 + 相关日志
export function splitNote(content) {
  const text = content.replace(/\r\n/g, "\n"), fm = text.match(/^---\n[\s\S]*?\n---\n?/)?.[0] || "";
  const lines = text.slice(fm.length).replace(BLOCK, "").split("\n"), body = [], records = [], conflicts = [];
  let inLog = false;
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(HEAD), end = h ? lines.findIndex((l, n) => n > i && (ID.test(l) || HEAD.test(l))) : -1;
    if (h && end > 0 && ID.test(lines[end])) {
      const r = { day: h[1], time: h[2], id: lines[end].match(ID)[1], text: "", images: [], private: false }, t = lines.slice(i + 1, end);
      while (t.length && (!t.at(-1).trim() || IMG.test(t.at(-1)) || PRIV.test(t.at(-1)))) { const l = t.pop(), m = l.match(IMG); if (m) r.images.unshift(m[1] || m[2]); if (PRIV.test(l)) r.private = true; }
      r.text = t.map((x) => (x[0] === "\\" && special(x.slice(1)) ? x.slice(1) : x)).join("\n").trim();
      records.push(r);
      inLog = false; i = end;
    } else if (lines[i].trim() === LOG) inLog = true;
    else if (inLog && /^#{1,6} /.test(lines[i])) { inLog = false; body.push(lines[i]); }
    else if (inLog) { if (lines[i].trim()) conflicts.push(lines[i].trim()); }
    else body.push(lines[i]);
  }
  return { fm, body: body.join("\n").replace(/\n{3,}/g, "\n\n").trim(), conflicts: [...new Set(conflicts)], records };
}
export function joinNote({ fm, body, conflicts, records }) {
  const rec = (r) => [`## ${r.day} ${r.time}`, r.text.split("\n").map((l) => (special(l) ? "\\" + l : l)).join("\n"), "", ...r.images.map(embed), ...(r.private ? ["私密:: 是"] : []), `^${r.id}`].join("\n");
  return fm + "\n" + [body, conflicts.length ? `${LOG}\n${conflicts.join("\n")}` : "", ...records.map(rec), BLOCK].filter(Boolean).join("\n\n") + "\n";
}
export const bodyOf = (r) => [r.text, ...r.images.map(embed)].filter(Boolean).join("\n");
export const waiting = (n) => n.records.filter((r) => !r.private);

// 新内容：资料是空的就直接当正文，否则先排在后面等合并。私密的单独放着，永远不参与合并
export function putRecord(n, r) {
  if (n.records.some((x) => x.id === r.id)) return n;
  if (r.private || n.body || waiting(n).length) return { ...n, records: [...n.records, r] };
  // 既有用户自己说的，又有网上查到的：自己说的先当正文，查到的等着合并进来
  const all = r.text.split("\n"), web = all.filter((l) => NET.test(l) || SRC.test(l)), own = all.filter((l) => !web.includes(l));
  if (web.length && own.some((l) => l.trim())) return { ...n, body: bodyOf({ ...r, text: own.join("\n") }), records: [...n.records, { ...r, text: web.join("\n"), images: [] }] };
  return { ...n, body: bodyOf(r) };
}

const grams = (s) => { const t = s.replace(/[\s，。、；：！？,.;:!?\-—()（）“”"']/g, ""); return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)); };
// “团团是宠物，不是物体”是在纠正分类，不是介绍：后半句去掉
export const dropFix = (s) => s.replace(/((?:是|属于|算)[^，,。；！？\n]*)[，,]\s*(?:而|并|可)?不是(?:一?[个件种只])?(?:物体|物品|东西|人物|人|概念|宠物)(?=[。；！？\n]|$)/g, "$1");
// 去掉后只剩“团团是我的宠物”，放在哪一类已经说明了，还有别的内容就不写
const onlyKind = (s, kind, names) => names.some((n) => s.startsWith(n) && new RegExp(`^(?:就|也)?(?:是|属于|算是?)(?:我|我们|咱们?|我家|家里)?养?的?(?:一?[个只种])?${escRe(kind)}[。！]?$`).test(s.slice(n.length)));
function plainFacts(list, { kind, names = [] } = {}) {
  const all = [...new Set(list.map(dropFix))], left = kind ? all.filter((s) => !onlyKind(s, kind, names)) : all;
  return left.length ? left : all;
}
// 来源：只有两边说法不同的才写出谁说的，写成一条，都留着。平常的内容不写，免得啰嗦，只在网上查到的那条末尾
// 放看不见的记号（几个就是来源行里的第几个网页），以后再遇到说法不同才分得清；1.1.7 写成“（[网上](网址)）”，照样认
const HID = "\u2063", NET = /\s*(?:（\[(?:网上|来源)\]\((\S+?)\)）|(\u2063+))\s*$/, SRC = /^\s*(?:[-*] )?来源：\s*\[[^\]]*\]\(/, SPLIT = /^.{1,24}有不同说法：/;
export const fromWeb = (text, i = 0) => text + HID.repeat(i + 1);
const urlOf = (link) => link.slice(link.lastIndexOf("](") + 2, -1);
export const noMarks = (body) => body.split("\n").filter((l) => !SRC.test(l)).map((l) => l.replace(NET, "")).join("\n");
const sources = (text) => text.split("\n").filter((l) => SRC.test(l)).flatMap((l) => l.match(/\[[^\]]*\]\([^)\s]+\)/g) || []);
// 把正文和等待合并的新内容拆成一条条，编上号，写明是谁说的。以前查的没有逐条标来源，分不清，叫“原有”
export function noteItems(n) {
  const old = n.body.split("\n").some((l) => SRC.test(l)) && !n.body.split("\n").some((l) => NET.test(l)), out = [];
  const add = (text, day) => { const src = sources(text); for (const l of text.split("\n")) {
    if (!l.trim() || IMG.test(l) || SRC.test(l)) continue;
    const raw = l.trim().replace(/^[-*] /, ""), m = raw.match(NET), url = m ? m[1] || (src[m[2].length - 1] ? urlOf(src[m[2].length - 1]) : "") : "";
    out.push({ n: out.length + 1, day, raw, text: raw.replace(NET, ""), url, who: SPLIT.test(raw) ? "两种说法" : m ? "网上" : old && !day ? "原有" : "我说的" });
  } };
  add(n.body, "");
  for (const r of waiting(n)) add(dropPics(r.text), r.day);
  return out;
}
const share = (s, have) => { const g = grams(s); return g.length ? g.filter((y) => have.has(y)).length / g.length : 0; };
const SAID = { 我说的: "我说的是", 原有: "原来写的是", 两种说法: "原来写的是", 网上: "网上查到的是" };
// 套用 AI 的合并结果。没写进去的话由程序补回来，免得悄悄丢失
export function applyMerge(n, { facts, conflicts }, about = {}) {
  const items = noteItems(n), used = waiting(n), day = used.at(-1)?.day || "", imgs = [...new Set([...n.body.split("\n").filter((l) => IMG.test(l)), ...used.flatMap((r) => [...picsIn(r.text), ...r.images].map(embed))])];
  const at = (k) => items.find((x) => x.n === Number(k)), near = (t) => { const g = new Set(grams(t)), best = items.map((x) => [share(x.text, g), x]).sort((a, b) => b[0] - a[0])[0]; return best?.[0] > 0.2 ? best[1] : undefined; };
  let told = false; // 魔搭有没有说明每条是从哪来的
  let list = facts.map((f) => {
    const text = (typeof f === "string" ? f : f.text).replace(NET, ""), from = (f.from || []).map(at).filter(Boolean);
    if (from.length) told = true;
    return { text, from: from.length ? from : [near(text)].filter(Boolean) };
  });
  const log = [], both = [];
  conflicts = conflicts.filter((c) => !(c.a && c.a === c.b)); // 以前记过的“不同说法”又报一遍，不算
  for (const c of conflicts) {
    const a = at(c.a) || items.find((x) => x.text.includes(c.old)), b = at(c.b) || items.find((x) => x !== a && x.text.includes(c.new));
    if (a && b && (a.who === "网上") !== (b.who === "网上")) {
      const [me, net, x, y] = b.who === "网上" ? [a, b, c.old, c.new] : [b, a, c.new, c.old];
      both.push(`${c.what}有不同说法：${SAID[me.who]}“${x}”；网上查到的是“${y}”${net.url ? `（[来源](${net.url})）` : ""}`);
    } else log.push(`- ${day} ${c.what}：${c.old} → ${c.new}`);
  }
  const mine = (f) => !f.from.length || f.from.some((x) => x.who !== "网上"), extra = conflicts.map((c) => `${c.what}${c.old}|${c.new}`).join("|");
  const hold = list.filter(mine).map((f) => f.text).join("|") + "|" + extra, any = list.map((f) => f.text).join("|") + "|" + extra, inHold = new Set(grams(hold)), inAny = new Set(grams(any));
  const cited = new Set([...list.flatMap((f) => f.from), ...conflicts.flatMap((c) => [at(c.a), at(c.b)])]);
  for (const x of items) {
    const web = x.who === "网上", have = web ? inAny : inHold, words = web ? any : hold;
    if (x.who === "两种说法") { if (!cited.has(x) && share(x.text, inAny) < 0.6) list.push({ text: x.text, from: [x] }); continue; }
    if (x.day && !told) continue;
    if (x.day && !cited.has(x)) { if (web ? share(x.text, inAny) < 0.4 : share(x.text, inHold) < 0.6 || !honest(x.text, words)) list.push({ text: x.text, from: [x] }); continue; }
    for (const s of x.text.match(/[^。；！？]*[。；！？]|[^。；！？]+$/g) || []) {
      const t = s.trim().replace(/[。；]$/, "");
      if (grams(t).length > 1 && (share(t, have) < (x.day ? 0.15 : 0.4) || (!web && !honest(t, words)))) list.push({ text: t, from: [x] });
    }
  }
  const src = new Map([n.body, ...used.map((r) => r.text)].flatMap(sources).map((l) => [urlOf(l), l])), nth = (u) => Math.max(0, [...src.keys()].indexOf(u));
  const keep = new Set(plainFacts(list.map((f) => f.text), about)), lines = [];
  for (const f of list) {
    const text = dropFix(f.text), real = f.from.filter((x) => x.who !== "两种说法");
    if (keep.has(text)) lines.push(f.from.length && !real.length ? f.from[0].raw : real.length && real.every((x) => x.who === "网上") ? fromWeb(text, nth(real[0].url)) : text);
  }
  return {
    ...n, body: [...[...new Set([...lines, ...both])].map((f) => `- ${f}`), ...(src.size ? [`- 来源：${[...src.values()].join("、")}`] : []), ...(imgs.length ? ["", ...imgs] : [])].join("\n"),
    conflicts: [...n.conflicts, ...log], records: n.records.filter((r) => r.private),
  };
}

// 原文里哪几句既不是在叫人去查，也没写进 own。宁可多报，不能漏
const ASK = /呼叫|智能填充|联网|上网|网上|帮我|帮忙|麻烦|给我|查一?[查下]|查询|查找|搜索|搜一?[搜下]|找一?[找下]|一下|填充|填写|补充|补全|完善|整理|资料库?|信息|内容|介绍|存到|存进|放到|放进|写到|写进|记到|关于|这个|那个|了解|知道|然后|顺便|他|她|它|我|请|想|要|查|搜|找|填|补|存|放|到|里|进|把|的|是|和|并|再|用|写|吧|啊|哦|下|个|去/g;
export function leftOut(text, own, names = [], need = 0.4) {
  const have = new Set(grams(own.join("|"))), all = own.join("|"), bare = (s) => names.filter((x) => x.length > 1).sort((a, b) => b.length - a.length).reduce((t, x) => t.replace(new RegExp(escRe(x), "gi"), ""), s);
  return dropPics(text).split(/[。！？!?；;，,\n]/).map((s) => s.trim()).filter((s) => bare(s).replace(ASK, "").replace(/[\s\p{P}\p{S}]/gu, "").length > 2 && (share(bare(s), have) < need || !honest(s, all)));
}

// 整理资料前问用户的话。ids 是要动的几份（路径），后面是整理成什么样
export function planText({ ids, kind, title, aliases = [], whole }, fresh) {
  const from = ids.map((p) => p.replace(/\.md$/, "").split("/").slice(1)), also = aliases.length ? `加上别名“${aliases.join("、")}”` : "", tail = `${fresh ? `“${kind}”是新分类，会一起建好。` : ""}${whole ? "这条日志只是吩咐，办完就从日志里拿掉。" : ""}`;
  if (ids.length > 1) return { title: `把 ${from.map((x) => x.join("/")).join("、")} 并成一份？`, text: `合并后放在 ${kind}/${title}${also ? "，" + also : ""}。内容都会留着，日志里的链接跟着改，多出来的文件移到回收站。${tail}`, ok: "合并" };
  const [k, t] = from[0], what = [k !== kind && `从“${k}”挪到“${kind}”`, t !== title && `改名为“${title}”，原来的名字留作别名`, also].filter(Boolean).join("；");
  return { title: `整理“${t}”这份资料？`, text: `${what}。日志里的链接跟着改。${tail}`, ok: "确定" };
}

// 笔记属性里的别名（Obsidian 自带的 aliases），两种写法都认
export function getAliases(content) {
  const fm = content.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---/)?.[1] || "", m = fm.match(/^aliases:[ \t]*(.*)((?:\n[ \t]*- .*)*)/m);
  if (!m) return [];
  const raw = m[2] ? m[2].split("\n").map((l) => l.replace(/^\s*- /, "")) : m[1].replace(/^\[|\]$/g, "").split(",");
  return [...new Set(raw.map((x) => x.trim().replace(/^(["'])(.*)\1$/, "$2")).filter(Boolean))];
}

// ---------- 整理成书面语 ----------
export const STYLE = "用简洁、正式的书面语。去掉“嗯、那个、就是说、哈、吧、啊、呢”这类语气词和口头禅；说错又改口的，只写最后改定的说法，不写改口的过程。意思、名称、数字照原文，数字的写法也不变，不补充、不评价。说到用户本人就写我，不加引号";
// 事实里的数字必须在材料里出现过，不然就是编的
export const honest = (fact, material) => (fact.match(/\d+(?:[.,]\d+)*/g) || []).every((n) => material.replace(/,/g, "").includes(n.replace(/,/g, "")));
const URLS = /https?:\/\/[^\s)\]}>"']+/g;
// 太长、有代码或表格的不整理，免得弄坏
export const canPolish = (raw) => raw.length <= 3000 && !/```|^\s*\|/m.test(raw);
// 整理后的能不能用：没有多出数字，网址一个不少，也没删得太多。不能用就返回空，照原话存
export function polished(clean, raw) {
  const c = typeof clean === "string" ? clean.trim() : "";
  if (!c || !canPolish(raw) || !honest(c, raw) || (raw.match(URLS) || []).some((u) => !c.includes(u)) || (c.match(URLS) || []).some((u) => !raw.includes(u))) return "";
  return c.length > raw.length * 1.3 + 20 || (raw.length > 60 && c.length < raw.length * 0.3) ? "" : c;
}

// ---------- 家人的称呼 ----------
// “我姐姐是林雪”“林雪是我姐”：称呼也算别名。同学、同事、老师这类可以有很多个，不算
const HOME = "[大二三四五小]?(?:姐姐?|哥哥?|弟弟?|妹妹?|舅舅?|姑姑?|姨妈?|叔叔?)|爸爸?|妈妈?|父亲|母亲|爷爷|奶奶|外公|外婆|姥姥|姥爷|伯伯|伯父|伯母|舅妈|婶婶|姑父|姨父|老公|老婆|丈夫|妻子|爱人|对象|男朋友|女朋友|儿子|女儿|嫂子|姐夫|妹夫|弟媳|公公|婆婆|岳父|岳母|侄子|侄女|外甥女?";
const FULL = new RegExp(`^(?:${HOME})$`);
export const isKin = (x) => FULL.test(x);
const whole = (x) => (/^[姐哥弟妹爸妈舅姑叔]$/.test(x) ? x + x : x);
export function kinOf(text, name) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = text.match(new RegExp(`(?:^|[^\\u4e00-\\u9fa5a-zA-Z]|是|，)我(?:的|们)?(${HOME})(?:的)?(?:名字|大名|全名|真名)?(?:就是|是|叫做?|名叫|，|,|：|:)?\\s*${n}`)) || text.match(new RegExp(`${n}(?:就)?是我(?:的)?(?:亲)?(${HOME})(?![\\u4e00-\\u9fa5])`));
  return m ? whole(m[1]) : "";
}
// “我妈妈林秀今年…”：称呼和真名都写了，就用真名当名称，称呼当别名
export function properName(text, people, title = people[0] || "") {
  const real = !title || isKin(title) ? people.find((p) => !isKin(p) && (title ? whole(kinOf(text, p)) === whole(title) : kinOf(text, p))) : "", name = real || title, kin = name ? kinOf(text, name) : "";
  return { title: name, aliases: kin && kin !== name ? [kin] : [] };
}
