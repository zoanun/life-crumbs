import { Menu, setIcon } from "obsidian";
import { ConfirmModal } from "./modals.js";
import { TodoModal } from "./todomodal.js";
import { mark } from "./view.js";
import { LEVELS, STATUS, WEIGHTS, below, childrenOf, groupOf, isLate, isOpen, soon, timesOf, whenOf } from "./todos.js";

const WHEN = ["过期了", "今天", "以后", "没定时间"];
const FRESH = () => ({ status: ["todo", "doing"], when: [], level: [], weight: [], repeat: [] });
const RANK = { 高: 0, 中: 1, "": 2, 低: 3 }, HEFT = { 重要: 0, "": 1, 不重要: 2 };

// 待办页。上面的输入框和筛选只建一次，重画时只换下面的列表，正在打的字不会丢
export function todoPage(view) {
  const el = view.left, p = view.plugin;
  let page = el.querySelector(":scope > .ll-todopage");
  if (!page) {
    el.empty();
    page = el.createDiv("ll-todopage");
    const h = page.createDiv("ll-filter");
    h.createEl("button", { text: "打开待办文件", cls: "ll-link" }).onclick = () => p.openTodoFile();
    const add = page.createDiv("ll-todoadd"), i = add.createEl("input", { type: "text", cls: "ll-find", attr: { placeholder: "加一条待办", "aria-label": "加一条待办", enterkeyhint: "done" } });
    const go = async () => { const v = i.value.trim(); if (!v) return i.focus(); i.value = ""; await p.addTodo({ text: v }); i.focus(); };
    i.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) go(); };
    add.createEl("button", { text: "加上", cls: "ll-btn ll-main" }).onclick = go;
    add.createEl("button", { text: "写详细点", cls: "ll-btn" }).onclick = () => { const v = i.value; new TodoModal(p.app, { todo: null, list: p.todos(), done: (o) => { i.value = ""; p.addTodo(o); } }).open(); const t = activeDocument.querySelector(".ll-todom .ll-name"); if (t && v) { t.value = v; t.dispatchEvent(new Event("input")); } };
    page.createDiv("ll-asks"); page.createDiv("ll-todofilter"); page.createDiv("ll-todos");
  }
  asks(page.querySelector(".ll-asks"), p);
  filters(page.querySelector(".ll-todofilter"), view);
  draw(page.querySelector(".ll-todos"), view);
}

function asks(el, p) {
  el.empty();
  for (const a of p.data.asks || []) {
    const list = a.ids.map((id) => p.todos().find((t) => t.id === id)).filter(Boolean), c = el.createDiv("ll-ask");
    c.createDiv({ text: `“${a.quote}”说的是哪一条？选了会改成${STATUS[a.status]}。` });
    const r = c.createDiv("ll-chips");
    for (const t of list) r.createEl("button", { text: t.text }).onclick = () => p.answerAsk(a, t.id);
    r.createEl("button", { text: "都不是" }).onclick = () => p.answerAsk(a, null);
  }
}

// 每一类里可以同时选好几个；一个都不选，就是这一类不限
function filters(el, view) {
  const p = view.plugin, f = { ...FRESH(), ...p.settings.todoFilter }, made = el.querySelector(".ll-fgroups");
  const save = () => { p.settings.todoFilter = f; p.persist(); view.refresh(); };
  if (!made) el.createDiv("ll-fgroups");
  const box = el.querySelector(".ll-fgroups");
  box.empty();
  const group = (name, key, opts, same) => {
    const row = same || box.createDiv("ll-frow");
    if (!same) row.createSpan({ text: name, cls: "ll-sub" });
    const g = row.createDiv({ cls: "ll-seg", attr: { role: "group", "aria-label": `${name}，可以多选` } });
    for (const [k, label] of opts) {
      const on = f[key].includes(k), b = g.createEl("button", { text: label, attr: { "aria-pressed": String(on), "data-f": `${key}-${k}` } });
      if (key === "weight") star(b, k, true); else if (key === "level") flag(b, k, true);
      b.onclick = () => { f[key] = on ? f[key].filter((x) => x !== k) : [...f[key], k]; save(); };
    }
    return row;
  };
  group("状态", "status", Object.entries(STATUS)); group("只看重复的", "repeat", [["yes", "重复的"]], group("时间", "when", WHEN.map((x) => [x, x]))); group("重不重要", "weight", WEIGHTS.map((x) => [x, x]), group("优先级", "level", LEVELS.map((x) => [x, x])));
  if (JSON.stringify([f.status, f.when, f.level, f.weight, f.repeat]) !== JSON.stringify(Object.values(FRESH()))) box.createEl("button", { text: "恢复默认", cls: "ll-link" }).onclick = () => { Object.assign(f, FRESH()); save(); };
}

function draw(el, view) {
  const p = view.plugin, now = new Date(), all = p.todos(), f = { ...FRESH(), ...p.settings.todoFilter }, ws = (view.pageWords || "").toLowerCase().split(/\s+/).filter(Boolean);
  el.empty();
  const hit = (t) => (!f.status.length || f.status.includes(t.status)) && (!f.when.length || f.when.includes(groupOf(t, now))) && (!f.level.length || f.level.includes(t.level)) && (!f.weight.length || f.weight.includes(t.weight)) && (!f.repeat.length || t.repeat) && ws.every((w) => `${t.text}\n${t.note}`.toLowerCase().includes(w));
  // 子任务符合条件时，上级也带出来，不然看不出是哪件事的
  const show = new Set(all.filter(hit).map((t) => t.id)), up = new Set();
  for (const t of all) if (below(all, t.id).some((c) => show.has(c.id))) up.add(t.id);
  const roots = all.filter((t) => (show.has(t.id) || up.has(t.id)) && !all.some((x) => x.id === t.parent));
  // 有条件的子任务按最急的那个归组
  const kin = (t) => [t, ...below(all, t.id)].filter((x) => show.has(x.id)), key = (t) => (isOpen(t) || kin(t).some(isOpen) ? WHEN[Math.min(...kin(t).filter(isOpen).map((x) => WHEN.indexOf(groupOf(x, now))))] : "已经结束");
  const when = (t) => kin(t).map(whenOf).filter(Boolean).sort()[0] || "9999";
  if (!roots.length) el.createEl("p", { text: all.length ? "没有符合条件的待办。" : "还没有待办。写日志时说到要做的事，会自动加到这里。", cls: "ll-empty" });
  // 不分标题，只按急不急排好；是什么状态看前面的方框
  const g = el.createDiv("ll-todog");
  for (const name of [...WHEN, "已经结束"]) {
    const list = roots.filter((t) => key(t) === name).sort((a, b) => (name === "已经结束" ? b.closedAt.localeCompare(a.closedAt) : when(a).localeCompare(when(b)) || RANK[a.level] - RANK[b.level] || HEFT[a.weight] - HEFT[b.weight]));
    if (!list.length) continue;
    const limit = name === "已经结束" && !ws.length ? 100 : Infinity;
    for (const t of list.slice(0, limit)) item(g, view, t, all, show, up, now);
    if (list.length > limit) g.createEl("p", { text: `只显示最近 ${limit} 条，更早的可以搜索。`, cls: "ll-empty" });
  }
}

const CLOCK = { start: ["play", "实际开始"], plan: ["calendar", "计划开始"], due: ["alarm-clock", "最晚结束"], repeat: ["repeat", "循环"], end: ["check-check", "做完或不做的时间"] };
const icon = (el, name, cls = "") => { const x = el.createSpan({ cls: `ll-ic ${cls}`, attr: { "aria-hidden": "true" } }); setIcon(x, name); return x; };
// 实心星是重要，空心星是不重要。筛选按钮上本来就有字，不用再念一遍
function star(el, weight, first) {
  if (!weight) return;
  const x = icon(el, "star", weight === "重要" ? "ll-star on" : "ll-star");
  if (first) el.prepend(x); else el.createSpan({ text: weight, cls: "ll-sr" });
}
// 小旗子是优先级：红色高，橙色中，蓝色低
function flag(el, level, first) {
  if (!level) return;
  const x = icon(el, "flag", `ll-flag l${LEVELS.indexOf(level)}`);
  if (first) el.prepend(x); else el.createSpan({ text: `优先级${level}`, cls: "ll-sr" });
}
// 旗子、星星在名字前面
const title = (el, t) => { const x = el.createSpan("ll-todotext"); flag(x, t.level); star(x, t.weight); x.appendText(t.text); };
// 图标加内容，图标的意思只念给读屏的人听
function fact(el, text, pic, name, late) { const x = el.createSpan({ cls: late ? "ll-late" : "" }); icon(x, pic, `k-${pic}`); x.createSpan({ text: name, cls: "ll-sr" }); x.appendText(text); }
// 前面的方框。样子就是状态：空的未做，红色叹号过期，绿点进行中（过期的是红框），打勾完成，横线废弃
function check(line, t, now, p) {
  const late = isLate(t, now), b = line.createEl("button", { cls: "ll-todocheck", attr: { role: "checkbox", "aria-checked": String(t.status === "done"), "aria-label": `${t.text}，${STATUS[t.status]}${late ? "，过期了" : ""}` } });
  b.dataset.s = t.status; b.toggleClass("late", late);
  const icon = { done: "check", dropped: "minus" }[t.status];
  if (icon) setIcon(b, icon); else if (late && t.status !== "doing") b.createSpan({ text: "!", attr: { "aria-hidden": "true" } });
  // 右键（手机上长按）直接换状态。图标和列表里的方框一个样，现在的状态加底色
  b.oncontextmenu = (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const m = new Menu().setUseNativeMenu(false), loop = t.repeat && isOpen(t);
    for (const [k, pic] of [["todo", "square"], ["doing", "circle-dot"], ["done", "check"], ["dropped", "circle-minus"]]) {
      if (k === "dropped" && loop) m.addItem((i) => i.setTitle("跳过这次").setIcon("skip-forward").onClick(() => p.skipTodo(t.id)));
      m.addItem((i) => { i.setTitle(loop && k === "done" ? "这次做完了" : loop && k === "dropped" ? "整个不做了，废弃" : STATUS[k]).setIcon(pic).onClick(() => { if (k !== t.status) p.setTodo(t.id, k); });
        // iconEl、dom 没有公开，拿不到就用上面的普通图标
        if (i.iconEl) { i.iconEl.empty(); const x = i.iconEl.createSpan({ cls: "ll-mk", attr: { "data-s": k } }); if (k === "done" || k === "dropped") setIcon(x, k === "done" ? "check" : "minus"); }
        if (k === t.status) i.dom?.addClass("ll-cur");
      });
    }
    m.showAtMouseEvent(ev);
  };
  return b;
}

function item(el, view, t, all, show, up, now) {
  const p = view.plugin, kids = childrenOf(all, t.id), c = el.createDiv(`ll-todo ${isOpen(t) ? "" : "finished"} ${show.has(t.id) ? "" : "dim"}`), line = c.createDiv("ll-todoline");
  c.dataset.id = t.id; c.dataset.status = t.status;
  const box = check(line, t, now, p);
  box.onclick = () => p.setTodo(t.id, isOpen(t) ? "done" : "todo");
  const b = line.createEl("button", { cls: "ll-todobody", attr: { "aria-label": `修改 ${t.text}` } });
  b.onclick = () => p.editTodo(t.id);
  title(b, t);
  const meta = b.createSpan("ll-todometa"), add = (...x) => fact(meta, ...x);
  for (const [k, text, late] of timesOf(t, now)) add(text, ...CLOCK[k], late);
  if (kids.length) add(`${kids.filter((k) => k.status === "done").length}/${kids.filter((k) => k.status !== "dropped").length}`, "list-checks", "子任务");
  if (!meta.childElementCount) meta.remove();
  if (t.note) b.createSpan({ text: t.note, cls: "ll-todonote" });
  // 搜到的词标出来：只搜任务名和备注，日期那行不标
  const ws = (view.pageWords || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (ws.length && show.has(t.id)) b.querySelectorAll(":scope > .ll-todotext, :scope > .ll-todonote").forEach((x) => mark(x, ws));
  const more = line.createEl("button", { cls: "ll-more", attr: { "aria-label": "更多" } });
  setIcon(more, "more-horizontal");
  more.onclick = (ev) => {
    const m = new Menu(), go = (name, icon, fn) => m.addItem((i) => i.setTitle(name).setIcon(icon).onClick(fn));
    if (t.status !== "doing") go("开始做", "play", () => p.setTodo(t.id, "doing"));
    if (t.status === "doing") go("先不做，放回未做", "circle", () => p.setTodo(t.id, "todo"));
    if (isOpen(t)) { go(t.repeat ? "这次做完了" : "完成", "check", () => p.setTodo(t.id, "done")); if (t.repeat) go("跳过这次", "skip-forward", () => p.skipTodo(t.id)); go(t.repeat ? "整个不做了，废弃" : "废弃，不做了", "circle-minus", () => p.setTodo(t.id, "dropped")); } else go("重新打开", "rotate-ccw", () => p.setTodo(t.id, "todo"));
    m.addSeparator();
    go("加子任务", "list-tree", () => p.newTodo(t.id));
    go("修改", "pencil", () => p.editTodo(t.id));
    if (t.source) go("看原来的日志", "file-text", () => p.openSource(t.source));
    m.addSeparator();
    const n = below(all, t.id).length;
    go("删除", "trash-2", () => new ConfirmModal(p.app, "删除这条待办？", `${t.text}${n ? `，连同 ${n} 个子任务` : ""}。不想做了可以选“废弃”，会留着记录。`, "删除", () => p.removeTodo(t.id)).open());
    m.showAtMouseEvent(ev);
  };
  const inner = kids.filter((k) => show.has(k.id) || up.has(k.id));
  if (inner.length) { const s = c.createDiv("ll-todosub"); for (const k of inner) item(s, view, k, all, show, up, now); }
}

// 首页右边的小块：过期的和三天内的
export function todoWidget(box, view) {
  const p = view.plugin, now = new Date(), list = soon(p.todos(), now), most = 10;
  if (!list.length) return;
  const w = box("近三天的待办", "todo");
  for (const t of list.slice(0, most)) {
    const r = w.createDiv("ll-todoline"), c = check(r, t, now, p);
    c.onclick = () => p.setTodo(t.id, "done");
    const b = r.createEl("button", { cls: "ll-todobody" });
    title(b, t);
    const meta = b.createSpan("ll-todometa");
    for (const [k, text, late] of timesOf(t, now)) fact(meta, text, ...CLOCK[k], late);
    b.onclick = () => p.editTodo(t.id);
  }
  w.createEl("button", { text: list.length > most ? `还有 ${list.length - most} 条，看全部` : "看全部待办", cls: "ll-link" }).onclick = () => view.showTodos();
}
