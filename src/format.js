// 日志文件的读写。每条记录：## 时间 → 原文 → 图片和属性 → ^log-编号
// 按习惯配色：开心黄、平静青、充实绿、感动粉、疲惫灰、焦虑紫、难过蓝、生气红；已核对两两区分度，色弱也能分
import { tidy } from "./mdtools.js";

export const MOODS = {
  开心: "#d9a800", 平静: "#3ab5ce", 充实: "#3e982f", 感动: "#f47a9b",
  疲惫: "#787573", 焦虑: "#8f40cf", 难过: "#205490", 生气: "#b0241f",
};
const HEAD = /^## (\d{2}:\d{2})\s*$/;
const ID = /^\^(log-\d{8}-\d{6}(?:-\d+)?)\s*$/;
const IMG = /^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/;
const PROP = /^(心情|标签|人物|私密|手动|资料|相关|附件)::[ \t]*(.*)$/;
// 图片直接显示，别的文件只放链接。附件存成“编号-原名”，显示时去掉编号
export const isPic = (p) => /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(p);
export const fileName = (p) => p.slice(p.lastIndexOf("/") + 1).replace(/^\d{8}-\d{6}(?:-\d+)?(?:-p\d+)?-/, "");
// 正文里单独一行的图片
const EMBED = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
export const picsIn = (text) => [...text.matchAll(EMBED)].map((m) => m[1]).filter(isPic); // 和文字挤在同一行的也算，不然会被当成没用到的图清掉
export const dropPics = (text, gone = () => true) => text.split("\n").filter((l) => { const p = l.match(IMG)?.[1]; return !(p && isPic(p) && gone(p)); }).map((l) => l.replace(EMBED, (m, p) => (isPic(p) && gone(p) ? "" : m))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
// 正文末尾的图片和以前一样放到最后，前面的留在原处
export function splitTail(text) {
  const ls = text.split("\n"), images = [];
  while (ls.length) { const l = ls.at(-1), p = l.match(IMG)?.[1]; if (p && isPic(p)) images.unshift(p); else if (l.trim()) break; ls.pop(); }
  return images.length ? { text: ls.join("\n"), images } : { text, images };
}
const pad = (n, w = 2) => String(n).padStart(w, "0");

export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function newId(d, taken = new Set()) {
  const base = `log-${dayOf(d).replaceAll("-", "")}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

export function cleanTag(t) {
  return String(t ?? "").trim().replace(/^#+/, "").replace(/[\s,，、#.。!！?？:：;；()（）"'“”]+/g, "-").replace(/^-+|-+$/g, "");
}

// 原文里若正好有一行长得像记录标题或编号，加反斜杠避免把文件拆乱，读取时还原
// 写日志时插在正文里的图片，文件名以 -p 结尾（见 main.js 的 stash）。写在最后的那几张存在 images 里，显示和修改时要放回正文末尾
const placed = (p) => /-p(?:-\d+)?\.[a-z0-9]+$/i.test(p);
export const tailPics = (e) => (e.text ? e.images.filter(placed) : []);
export const fullText = (e) => [e.text, ...tailPics(e).map((p) => `![[${p}]]`)].join("\n");
const GAP = /^[\s\u200b-\u200d\u2060\ufeff]+/, FIRST = /^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/;
// 没有封面的才自动配图
export const bare = (e) => !layout(e).top.length;
// 首页上怎么摆图：{ top 放在最上面的, text 正文 }。每张只出现一次，用户放的图不挪位置
// 上面只放：配图、没写字单独发的图；正文一开头就是图的，本来就在最上面，也按封面的样子显示
export function layout(e, here = () => true) {
  const full = fullText(e), own = e.images.filter((p) => !tailPics(e).includes(p));
  if (own.length || !e.text) return { top: own, text: e.text ? full : "" };
  // 开头的空格、换行、看不见的字符都不算
  const top = [];
  let left = full.replace(GAP, "");
  for (let m; (m = left.match(FIRST)) && isPic(m[1]); left = left.slice(m[0].length).replace(GAP, "")) top.push(m[1]);
  // 还没同步过来的图放上面会凭空少一张，留在正文里显示
  return top.length && top.every(here) ? { top: [...new Set(top)], text: left } : { top: [], text: full };
}
// 夹在正文中间的图片照原样写；末尾的图片行会被当成这条记录的配图，所以要加反斜杠（平时存之前已用 splitTail 挪走）
const esc = (s) => { const ls = s.split("\n"); let end = ls.length; while (end && (!ls[end - 1].trim() || IMG.test(ls[end - 1]))) end--; return ls.map((l, i) => (HEAD.test(l) || ID.test(l) || PROP.test(l) || (i >= end && IMG.test(l)) ? "\\" + l : l)).join("\n"); };
const unesc = (s) => s.split("\n").map((l) => (l[0] === "\\" && [HEAD, ID, PROP, IMG].some((r) => r.test(l.slice(1))) ? l.slice(1) : l)).join("\n");

export function parseDay(content) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const entries = [];
  let cur = null;
  const close = (end) => {
    if (!cur) return;
    entries.push(readEntry(cur, lines.slice(cur.start + 1, end)));
    entries.at(-1).end = end;
    cur = null;
  };
  lines.forEach((line, i) => {
    const h = line.match(HEAD);
    if (h) { close(i); cur = { start: i, time: h[1], id: null }; return; }
    const id = cur && line.match(ID);
    if (id) { cur.id = id[1]; close(i + 1); }
  });
  close(lines.length);
  return entries;
}

function readEntry({ start, time, id }, body) {
  const e = { id, time, start, text: "", images: [], files: [], mood: "", tags: [], people: [], private: false, manual: [], note: "", links: [] };
  let end = body.length;
  if (id) end--; // 去掉编号行
  // 属性在末尾，从下往上读，碰到普通文字就停
  while (end > 0) {
    const l = body[end - 1], p = l.match(PROP), m = l.match(IMG);
    if (p) {
      const v = p[2].trim();
      if (p[1] === "心情") e.mood = v;
      else if (p[1] === "标签") e.tags = v.split(/\s+/).map(cleanTag).filter(Boolean);
      else if (p[1] === "人物") e.people = v.split(/[、,，]\s*/).filter(Boolean);
      else if (p[1] === "资料") e.note = v.replace(/^\[\[|\]\]$/g, "").split("|")[0];
      else if (p[1] === "相关") e.links = [...v.matchAll(/\[\[([^\]|]+)/g)].map((x) => x[1]);
      else if (p[1] === "附件") e.files = [...v.matchAll(/\[\[([^\]|]+)/g)].map((x) => x[1]);
      else if (p[1] === "私密") e.private = v === "是";
      else e.manual = v.split(/\s+/).filter(Boolean);
    } else if (m) e.images.unshift(m[1]);
    else if (l.trim()) break;
    end--;
  }
  e.text = tidy(unesc(body.slice(0, end).join("\n")));
  return e;
}

export function writeEntry(e) {
  const out = [`## ${e.time}`];
  if (e.text) out.push(esc(e.text), "");
  for (const i of e.images) out.push(`![[${i}]]`);
  if (e.files.length) out.push(`附件:: ${e.files.map((f) => `[[${f}|${fileName(f)}]]`).join("、")}`);
  if (e.mood) out.push(`心情:: ${e.mood}`);
  if (e.tags.length) out.push(`标签:: ${e.tags.map((t) => "#" + t).join(" ")}`);
  if (e.people.length) out.push(`人物:: ${e.people.join("、")}`);
  if (e.note) out.push(`资料:: [[${e.note}]]`);
  if (e.links.length) out.push(`相关:: ${e.links.map((l) => `[[${l}]]`).join(" ")}`);
  if (e.private) out.push("私密:: 是");
  if (e.manual.length) out.push(`手动:: ${e.manual.join(" ")}`);
  if (e.id) out.push(`^${e.id}`);
  return out.join("\n");
}

export const blankEntry = (o) => ({ id: null, time: "", text: "", images: [], files: [], mood: "", tags: [], people: [], private: false, manual: [], note: "", links: [], ...o });

export function appendEntry(content, e) {
  const body = content.replace(/\s+$/, "");
  return (body ? body + "\n\n" : "") + writeEntry(e) + "\n";
}

// 只重写这一条，文件其余部分原样保留。fn 返回 null 表示删除，返回 undefined 表示不改
export function updateEntry(content, id, fn) {
  const text = content.replace(/\r\n/g, "\n");
  const e = parseDay(text).find((x) => x.id === id);
  if (!e) return content;
  const next = fn({ ...e, images: [...e.images], files: [...e.files], tags: [...e.tags], people: [...e.people], manual: [...e.manual] });
  if (next === undefined) return content;
  const lines = text.split("\n");
  const rest = lines.slice(e.end);
  if (next === null) while (rest.length > 1 && !rest[0].trim()) rest.shift();
  return [...lines.slice(0, e.start), ...(next ? writeEntry(next).split("\n") : []), ...rest].join("\n");
}

// 两台设备的记录合到一起后，按时间排好。有一条没编号就不动，可能是用户自己写的标题
export function sortDay(content) {
  const text = content.replace(/\r\n/g, "\n"), all = parseDay(text);
  if (all.length < 2 || all.some((e) => !e.id) || all.every((e, i) => !i || all[i - 1].time <= e.time)) return content;
  const lines = text.split("\n"), cut = all.map((e, i) => ({ time: e.time, s: lines.slice(e.start, all[i + 1]?.start).join("\n").trimEnd() }));
  const head = lines.slice(0, all[0].start).join("\n").trimEnd();
  return [head, ...cut.sort((a, b) => a.time.localeCompare(b.time)).map((x) => x.s)].filter(Boolean).join("\n\n") + "\n";
}

export function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// 一条记录最多两个心情，存成“开心、难过”
export const moodsOf = (e) => [...new Set(String(e.mood || "").split(/[、,，\s]+/))].filter((m) => Object.hasOwn(MOODS, m)).slice(0, 2);

// 一天里最多的两种心情和各自份量；一样多时较晚的在前。一条有两个心情就各算一半
export function dayMoods(entries) {
  const n = new Map();
  for (const e of [...entries].reverse().sort((a, b) => b.time.localeCompare(a.time))) {
    const ms = moodsOf(e);
    for (const m of ms) n.set(m, (n.get(m) || 0) + 1 / ms.length);
  }
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([mood, weight]) => ({ mood, weight }));
}

// 心情颜色：两种就按比例从中间切开。少的那种至少占三成，不然小格子里看不见
export function moodPaint(list, angle = "90deg") {
  if (!list.length) return "";
  const [a, b] = list;
  if (!b) return MOODS[a.mood];
  const cut = Math.round(Math.min(0.7, a.weight / (a.weight + b.weight)) * 100);
  return `linear-gradient(${angle}, ${MOODS[a.mood]} ${cut}%, ${MOODS[b.mood]} ${cut}%)`;
}

// 搜索：空格隔开的每个词都要出现，查原文、标签、人物和心情
export const words = (q) => [...new Set(q.toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, "")).filter(Boolean))];
export function matches(e, ws) {
  const hay = [dropPics(e.text), ...(e.files || []).map(fileName), ...(e.tags || []), ...(e.people || []), e.mood].join("\n").toLowerCase();
  return ws.length > 0 && ws.every((w) => hay.includes(w));
}
