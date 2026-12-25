// 待办：存成普通的 Markdown 任务清单，不装插件也能看能改。没做完的在 待办/待办.md，做完和废弃的过几天归到 待办/归档/年份.md
export const TODO_DIR = "待办";
export const TODO_FILE = `${TODO_DIR}/待办.md`;
export const archiveOf = (year) => `${TODO_DIR}/归档/${year}.md`;
export const isTodoPath = (p) => p === TODO_FILE || /^待办\/归档\/\d{4}\.md$/.test(p);
export const STATUS = { todo: "未做", doing: "进行中", done: "已完成", dropped: "已废弃" };
export const LEVELS = ["高", "中", "低"]; // 急不急
export const WEIGHTS = ["重要", "不重要"]; // 重不重要，和急不急分开
export const KEEP_DAYS = 7; // 做完后在当前文件里再留几天，方便反悔

const BOX = { " ": "todo", "/": "doing", x: "done", X: "done", "-": "dropped" }, MARK = { todo: " ", doing: "/", done: "x", dropped: "-" };
// 计划：打算什么时候开始做；结束：最晚哪天要完成（早先写成“截止”，照样认）；开始、完成：实际开始和做完的时间，自动记
const KEYS = { 计划: "plan", 结束: "due", 截止: "due", 开始: "start", 重复: "repeat", 优先级: "level", 重要性: "weight", 来源: "source", 完成: "closedAt", 次数: "count", 跳过: "skip", 漏掉: "miss", 新建: "created", 改于: "edited" };
const WD = "日一二三四五六", pad = (n) => String(n).padStart(2, "0");
const LINE = /^([ \t]*)[-*+] \[([ xX/-])\] (.*)$/, ID = /\s*\^(td-[a-z0-9-]+)\s*$/;
const FIELD = new RegExp(`\\s*\\[(${Object.keys(KEYS).join("|")}):: ((?:\\[\\[[^\\]]*\\]\\]|[^\\]])*)\\]\\s*$`);

export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const stampOf = (d) => `${dayOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const at = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const open = (t) => t.status === "todo" || t.status === "doing";
export { open as isOpen };
export const oneLine = (s, n = 200) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// 时间只认 2026-12-25 或 2026-12-25 15:00，而且那一天真的存在；别的都算没写
export function cleanTime(v) {
  const m = String(v ?? "").trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?$/);
  if (!m || dayOf(at(m[1])) !== m[1] || (m[2] && (Number(m[2]) > 23 || Number(m[3]) > 59))) return "";
  return m[1] + (m[2] ? ` ${m[2]}:${m[3]}` : "");
}

// ---------- 重复 ----------
// { every, unit: day|week|month|year, days: [0-6], date: 1-31, until: 最后一天 }，没有 until 就一直重复下去。文字写法能来回转换，不丢东西
export function cleanRepeat(r) {
  if (!r || !["day", "week", "month", "year"].includes(r.unit)) return null;
  const out = { every: Math.min(99, Math.max(1, Math.round(Number(r.every)) || 1)), unit: r.unit };
  const days = [...new Set((Array.isArray(r.days) ? r.days : []).map(Number).filter((d) => d >= 0 && d <= 6 && Number.isInteger(d)))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (r.unit === "week" && days.length) out.days = days;
  if (r.unit === "month" && Number(r.date) >= 1 && Number(r.date) <= 31) out.date = Math.round(Number(r.date));
  const until = cleanTime(r.until).slice(0, 10);
  if (until) out.until = until;
  return out;
}
export function showRepeat(r) {
  if (!r) return "";
  if (r.until) return `${showRepeat({ ...r, until: "" })}，到${r.until}为止`;
  const n = r.every > 1 ? r.every : "";
  if (r.unit === "week") return `每${n}周${r.days?.length ? (n ? "的周" : "") + r.days.map((d) => WD[d]).join("、") : ""}`;
  return r.unit === "month" ? `每${n ? `${n}个` : ""}月${r.date ? `${r.date}号` : ""}` : `每${n}${r.unit === "day" ? "天" : "年"}`;
}
export function parseRepeat(s) {
  const m = String(s || "").match(/^每(\d*)(天|周|个月|月|年)(?:的周)?([日一二三四五六、]*)(?:(\d{1,2})号)?(?:，到(\d{4}-\d{2}-\d{2})为止)?$/);
  return m ? cleanRepeat({ every: Number(m[1]) || 1, unit: { 天: "day", 周: "week", 个月: "month", 月: "month", 年: "year" }[m[2]], days: [...m[3].replace(/、/g, "")].map((c) => WD.indexOf(c)), date: m[4], until: m[5] }) : null;
}
// from 之后（不含）最近的一次；base 是原来那次，隔周、隔月从它算起
export function nextDay(r, base, from) {
  const b = at(base), monday = (d) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  if (r.unit === "month" || r.unit === "year") {
    const step = r.every * (r.unit === "year" ? 12 : 1), date = (r.unit === "month" && r.date) || b.getDate();
    for (let i = 0; i < 5000; i++) {
      const first = new Date(b.getFullYear(), b.getMonth() + i * step, 1, 12), last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      first.setDate(Math.min(date, last)); // 没有 31 号的月份算最后一天
      if (dayOf(first) > from) return dayOf(first);
    }
  }
  for (const d = new Date(b), n = 0; n < 1; ) {
    const days = Math.round((d - b) / 864e5), weeks = Math.round((monday(d) - monday(b)) / 6048e5);
    if (dayOf(d) > from && (r.unit === "day" ? days % r.every === 0 : weeks % r.every === 0 && (r.days || [b.getDay()]).includes(d.getDay()))) return dayOf(d);
    d.setDate(d.getDate() + 1);
  }
}
// 从 base 那次算起（算一次），到 to 那天为止一共轮到几次
export function countDays(r, base, to) {
  if (to < base) return 0;
  const b = at(base), end = at(to), days = Math.min(20000, Math.round((end - b) / 864e5));
  if (r.unit === "day") return Math.floor(days / r.every) + 1;
  let n = 1;
  if (r.unit === "week") {
    const lead = (b.getDay() + 6) % 7, on = r.days || [b.getDay()];
    for (let i = 1; i <= days; i++) if (Math.floor((lead + i) / 7) % r.every === 0 && on.includes((b.getDay() + i) % 7)) n++;
    return n;
  }
  for (let d = nextDay(r, base, base); d && d <= to && n < 1000; d = nextDay(r, base, d)) n++;
  return n;
}
// 循环的进度：做完几次、目前轮到几次、总共几次（没有最后一天的不算总共）
export function progress(t, now = new Date()) {
  const past = t.count + t.skip + t.miss, base = whenOf(t).slice(0, 10), to = t.closedAt ? t.closedAt.slice(0, 10) : dayOf(now), left = (d) => (t.status === "done" || !base ? 0 : countDays(t.repeat, base, d)), until = t.repeat.until;
  return { done: t.count, sofar: past + left(until && until < to ? until : to), all: until ? past + left(until) : 0 };
}
// 只说了怎么重复、没说哪天的，从今天起找第一次
export function firstDay(r, today) { const y = at(today); y.setDate(y.getDate() - 1); return r.unit === "day" || (r.unit === "week" && !r.days) || (r.unit === "month" && !r.date) || r.unit === "year" ? today : nextDay({ ...r, every: 1 }, today, dayOf(y)); }

// ---------- 读写 ----------
export const newId = (now = new Date()) => `td-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
export const blank = (o) => ({ id: "", parent: "", text: "", status: "todo", start: "", plan: "", due: "", repeat: null, level: "", weight: "", note: "", source: "", created: "", closedAt: "", count: 0, skip: 0, miss: 0, edited: "", ...o });
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

// 返回 { head, list }。list 按文件里的顺序，子任务用 parent 指到上一级；看不懂的行归到上一条的备注，不丢
export function parseTodos(content) {
  const list = [], head = [], stack = [], seen = new Set();
  for (const raw of String(content || "").replace(/\r\n/g, "\n").split("\n")) {
    const m = raw.match(LINE);
    if (!m) {
      const t = list.at(-1);
      if (!t) head.push(raw);
      else if (raw.trim()) t.note += (t.note ? "\n" : "") + raw.trim().replace(/^> ?/, "");
      continue;
    }
    const depth = m[1].replace(/\t/g, "    ").length, t = blank({ status: BOX[m[2]] });
    let s = m[3];
    const id = s.match(ID);
    if (id) { t.id = id[1]; s = s.slice(0, id.index); }
    for (let f; (f = s.match(FIELD)); s = s.slice(0, f.index)) {
      const k = KEYS[f[1]], v = f[2].trim();
      if (k === "repeat") t.repeat = parseRepeat(v);
      else if (k === "count" || k === "skip" || k === "miss") t[k] = Number(v) || 0;
      else if (k === "source") t.source = v.replace(/^\[\[|\]\]$/g, "").split("|")[0];
      else if (k === "level") t.level = LEVELS.includes(v) ? v : "";
      else if (k === "weight") t.weight = WEIGHTS.includes(v) ? v : "";
      else t[k] = k === "closedAt" || k === "edited" || k === "created" ? v : cleanTime(v);
    }
    t.text = s.trim();
    while (stack.length && stack.at(-1).depth >= depth) stack.pop();
    t.parent = stack.at(-1)?.id || "";
    // 手写的没有编号：按内容算一个，几台设备算出来一样
    if (!t.id || seen.has(t.id)) { const base = `td-h${hash(`${t.parent}|${t.text}`)}`; t.id = base; for (let i = 2; seen.has(t.id); i++) t.id = `${base}-${i}`; }
    seen.add(t.id); stack.push({ depth, id: t.id }); list.push(t);
  }
  return { head: head.join("\n").trim(), list };
}
export function writeTodos({ head = "", list }) {
  const out = [], done = new Set(), ids = new Set(list.map((t) => t.id));
  const put = (t, depth) => {
    if (done.has(t.id)) return;
    done.add(t.id);
    const tab = "\t".repeat(depth), f = (k, v) => (v ? ` [${k}:: ${v}]` : "");
    out.push(`${tab}- [${MARK[t.status]}] ${oneLine(t.text, 500)}${f("计划", t.plan)}${f("结束", t.due)}${f("开始", t.start)}${f("重复", showRepeat(t.repeat))}${f("优先级", t.level)}${f("重要性", t.weight)}${f("来源", t.source && `[[${t.source}|原日志]]`)}${f("完成", t.closedAt)}${f("次数", t.count)}${f("跳过", t.skip)}${f("漏掉", t.miss)}${f("新建", t.created)}${f("改于", t.edited)} ^${t.id}`);
    // 备注每行前面加 >，免得里面的“- [ ]”被当成另一条待办
    for (const l of t.note.split("\n").filter((x) => x.trim())) out.push(`${tab}\t> ${l.trim()}`);
    for (const c of list) if (c.parent === t.id) put(c, depth + 1);
  };
  for (const t of list) if (!t.parent || !ids.has(t.parent)) put(t, 0);
  for (const t of list) put(t, 0); // 上下级绕成圈的，也不能丢
  return [head, out.join("\n")].filter(Boolean).join("\n\n") + "\n";
}

// ---------- 改动 ----------
export const childrenOf = (list, id) => list.filter((t) => t.parent === id);
export function below(list, id) { const out = [], go = (x) => { for (const c of childrenOf(list, x)) if (!out.includes(c)) { out.push(c); go(c.id); } }; go(id); return out; }
const same = (s) => oneLine(s).toLowerCase().replace(/[\s，。、；：！？,.;:!?“”"']/g, "");
export const twin = (list, text, parent = "") => list.find((t) => open(t) && t.parent === parent && same(t.text) === same(text));

export function addTodo(list, o, now = new Date()) {
  const t = blank({ ...o, id: o.id || newId(now), text: oneLine(o.text, 500), start: cleanTime(o.start), plan: cleanTime(o.plan), due: cleanTime(o.due), repeat: cleanRepeat(o.repeat), level: LEVELS.includes(o.level) ? o.level : "", weight: WEIGHTS.includes(o.weight) ? o.weight : "", parent: list.some((x) => x.id === o.parent) ? o.parent : "", created: stampOf(now).slice(0, 16), edited: stampOf(now) });
  return [...list, settle(t, now)];
}
// 时间前后颠倒就换过来；有重复却没说哪天的，补上第一次
function settle(t, now) {
  if (t.plan && t.due && t.plan.slice(0, t.due.length) > t.due.slice(0, t.plan.length)) [t.plan, t.due] = [t.due, t.plan];
  if (t.status === "doing" && !t.start) t.start = stampOf(now).slice(0, 16);
  if (t.repeat && !t.plan && !t.due) t.plan = firstDay(t.repeat, dayOf(now));
  return t;
}
export const editTodo = (list, id, o, now = new Date()) => list.map((t) => (t.id === id ? settle({ ...t, ...o, id, edited: stampOf(now) }, now) : t));
export const removeTodo = (list, id) => { const gone = new Set([id, ...below(list, id).map((t) => t.id)]); return list.filter((t) => !gone.has(t.id)); };

// 循环的推到 next 那天，子任务一起重新来过
function moveOn(list, me, base, next, more, stamp) {
  const kids = new Set(below(list, me.id).map((t) => t.id)), gap = Math.round((at(next) - at(base)) / 864e5);
  const move = (v) => { if (!v) return ""; const d = at(v.slice(0, 10)); d.setDate(d.getDate() + gap); return dayOf(d) + v.slice(10); };
  // 中间没做就过去了的，记成漏掉
  const eve = at(next); eve.setDate(eve.getDate() - 1);
  const miss = me.miss + Math.max(0, countDays(me.repeat, base, dayOf(eve)) - 1);
  return list.map((t) => (t.id === me.id ? { ...t, ...more, miss, status: "todo", start: "", plan: move(t.plan) || (t.due ? "" : next), due: move(t.due), edited: stamp }
    : kids.has(t.id) ? { ...t, status: "todo", closedAt: "", start: "", plan: move(t.plan), due: move(t.due), edited: stamp } : t));
}
// 跳过这次：这一次单独留一条废弃的记录，循环接着走。今天正好轮到的话停在今天，不会把今天的也跳掉
export function skipTodo(list, id, now = new Date()) {
  const me = list.find((t) => t.id === id);
  if (!me?.repeat || !open(me)) return list;
  const stamp = stampOf(now), today = dayOf(now), base = (whenOf(me) || today).slice(0, 10), eve = at(today);
  eve.setDate(eve.getDate() - 1);
  const next = nextDay(me.repeat, base, base < today ? dayOf(eve) : base), over = !!me.repeat.until && next > me.repeat.until, closedAt = stamp.slice(0, 16);
  if (over && !me.count) return setStatus(list, id, "dropped", now);
  // 编号按哪一次来定，两台设备都跳过同一次也只有一条
  const one = { ...me, id: `${id}-${base}`, repeat: null, count: 0, skip: 0, miss: 0, note: "", status: "dropped", closedAt, edited: stamp };
  const rest = over ? setStatus(list, id, "done", now).map((t) => (t.id === id ? { ...t, count: me.count, skip: me.skip + 1 } : t)) : moveOn(list, me, base, next, { skip: me.skip + 1 }, stamp);
  return rest.some((t) => t.id === one.id) ? rest : [...rest, one];
}
// 改状态。完成或废弃上级，没做完的下级跟着走；重新打开下级，上级也打开。重复的完成一次就排到下一次
export function setStatus(list, id, status, now = new Date()) {
  const me = list.find((t) => t.id === id), stamp = stampOf(now), kids = new Set(below(list, id).map((t) => t.id));
  if (!me || !STATUS[status] || me.status === status) return list;
  // 重复的始终只有一条：做完这次就推到下一次；过了说好的最后一天才真的结束
  let last = false, miss = me.miss;
  if (status === "done" && me.repeat) {
    const base = (whenOf(me) || dayOf(now)).slice(0, 10), today = dayOf(now), next = nextDay(me.repeat, base, base > today ? base : today);
    last = !!me.repeat.until && next > me.repeat.until;
    if (!last) return moveOn(list, me, base, next, { count: me.count + 1 }, stamp);
    miss += Math.max(0, countDays(me.repeat, base, me.repeat.until) - 1);
  }
  const closing = status === "done" || status === "dropped", ups = new Set();
  if (!closing) for (let p = me.parent; p && !ups.has(p); p = list.find((t) => t.id === p)?.parent) ups.add(p);
  return list.map((t) => {
    if (t.id === id || (closing && kids.has(t.id) && open(t))) return { ...t, status, closedAt: closing ? stamp.slice(0, 16) : "", start: status === "doing" ? stamp.slice(0, 16) : closing ? t.start : "", edited: stamp, ...(last && t.id === id ? { count: t.count + 1, miss } : {}) };
    return ups.has(t.id) && !open(t) ? { ...t, status: "todo", closedAt: "", edited: stamp } : t;
  });
}

// ---------- 归档、合并 ----------
// 整棵都结束并且过了几天的，移到归档。返回 { keep, move: Map(年份 → 列表) }
export function split(list, now = new Date()) {
  const d = new Date(now); d.setDate(d.getDate() - KEEP_DAYS);
  const line = dayOf(d), move = new Map(), gone = new Set();
  for (const t of list) {
    if (t.parent && list.some((x) => x.id === t.parent)) continue;
    const tree = [t, ...below(list, t.id)];
    if (tree.some((x) => open(x) || !x.closedAt || x.closedAt.slice(0, 10) >= line)) continue;
    const y = t.closedAt.slice(0, 4);
    move.set(y, [...(move.get(y) || []), ...tree]);
    tree.forEach((x) => gone.add(x.id));
  }
  return { keep: list.filter((t) => !gone.has(t.id)), move };
}
// 几份里有同一条（一台归档时另一台又改了），留最后改过的
export function newest(groups) {
  const best = new Map();
  for (const [file, list] of groups) for (const t of list) { const b = best.get(t.id); if (!b || t.edited > b.t.edited) best.set(t.id, { file, t }); }
  return new Map(groups.map(([file, list]) => [file, list.filter((t) => best.get(t.id).file === file)]));
}
// 两台设备都改过：一条一条、一项一项地合。只有一边改的用改过的；两边改了同一项，用后改的
export function mergeTodos(base, ours, theirs) {
  const [b, o, t] = [base, ours, theirs].map(parseTodos), get = (x) => new Map(x.list.map((y) => [y.id, y])), B = get(b), O = get(o), T = get(t), eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const one = (id) => {
    const x = B.get(id), p = O.get(id), q = T.get(id);
    if (!p || !q) { const left = p || q; return x && eq(left, x) ? null : left; } // 一边删了、另一边没动就删；动过就留着
    if (eq(p, q)) return p;
    const late = q.edited > p.edited ? q : p, out = {};
    for (const k of Object.keys(p)) out[k] = x && eq(p[k], x[k]) ? q[k] : x && eq(q[k], x[k]) ? p[k] : late[k];
    out.edited = late.edited;
    // 状态和完成时间要配套
    if (open(out)) out.closedAt = ""; else out.closedAt ||= late.closedAt || late.edited.slice(0, 16);
    return out;
  };
  return writeTodos({ head: o.head || t.head, list: [...new Set([...O.keys(), ...T.keys()])].map(one).filter(Boolean) });
}

// ---------- 显示 ----------
// 哪一天要管它：有截止看截止，没有就看开始
export const whenOf = (t) => t.plan || t.due;
// 过没过期：有结束日期看结束，没有就看计划
export function isLate(t, now = new Date()) {
  const v = t.due || t.plan;
  return open(t) && !!v && (v.length > 10 ? v < stampOf(now).slice(0, 16) : v < dayOf(now));
}
export function groupOf(t, now = new Date()) {
  const today = dayOf(now), days = [t.plan, t.due].filter(Boolean).map((v) => v.slice(0, 10));
  if (!days.length) return "没定时间";
  if (isLate(t, now) && (t.due || t.plan).slice(0, 10) < today) return "过期了";
  return days.some((d) => d <= today) ? "今天" : "以后";
}
// 谁排前面：先看哪天，同一天的看优先级、重不重要，再看几点。av、bv 是各自的时间
const RANK = { 高: 0, 中: 1, "": 2, 低: 3 }, HEFT = { 重要: 0, "": 1, 不重要: 2 };
export const ahead = (a, b, av = whenOf(a) || "9999", bv = whenOf(b) || "9999") => av.slice(0, 10).localeCompare(bv.slice(0, 10)) || RANK[a.level] - RANK[b.level] || HEFT[a.weight] - HEFT[b.weight] || av.localeCompare(bv);
// 首页上要提醒的：过期的、三天内要开始或要结束的，还有正在做的（不管哪天）。做完和废弃的不要。过期的在前，没日期的在后
export function soon(list, now = new Date(), days = 3) {
  const end = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12)), late = (t) => (groupOf(t, now) === "过期了" ? 0 : 1);
  return list.filter((t) => open(t) && (t.status === "doing" || [t.plan, t.due].some((v) => v && v.slice(0, 10) <= end))).sort((a, b) => late(a) - late(b) || ahead(a, b));
}
export function showDay(v, now = new Date()) {
  if (!v) return "";
  const day = v.slice(0, 10), diff = Math.round((at(day) - at(dayOf(now))) / 864e5), d = at(day);
  const name = { "-1": "昨天", 0: "今天", 1: "明天", 2: "后天" }[diff] || `${d.getFullYear() === now.getFullYear() ? "" : `${d.getFullYear()}年`}${d.getMonth() + 1}月${d.getDate()}日 周${WD[d.getDay()]}`;
  return name + (v.length > 10 ? ` ${v.slice(11)}` : "");
}
// 和时间有关的几项：[种类, 日期, 是不是过期了]。种类在画面上用图标表示
// “4/6”是做完 4 次、目前轮到过 6 次
function tally(t, now) { const p = progress(t, now); return `${p.sofar ? ` · ${p.done}/${p.sofar}` : ""}${p.all ? ` · 总共${p.all}次` : ""}${t.skip ? ` · 跳过${t.skip}次` : ""}`; }
export function timesOf(t, now = new Date()) {
  const late = isLate(t, now), out = [];
  if (t.plan) out.push(["plan", showDay(t.plan, now), late && !t.due]);
  if (t.due) out.push(["due", showDay(t.due, now), late]);
  if (t.repeat) out.push(["repeat", `${showRepeat({ ...t.repeat, until: "" })}${t.repeat.until ? ` → ${showDay(t.repeat.until, now)}` : ""}${tally(t, now)}`, false]);
  if (t.start) out.push(["start", showDay(t.start, now), false]);
  if (t.closedAt) out.push(["end", showDay(t.closedAt, now), false]);
  return out;
}
