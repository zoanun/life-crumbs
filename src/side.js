import { KINDS } from "./notes.js";
import { STATUS, dayOf, groupOf, isLate, isOpen, showDay, timesOf } from "./todos.js";

// 资料页、待办页的右栏：只放和这一页有关的。box(标题) 建一块，返回放内容的地方
const pills = (w) => w.createDiv("ll-ppl");
function pill(el, text, on, fn, cls = "") { const b = el.createEl("button", { text, cls: `ll-link ${cls}`, attr: on === null ? {} : { "aria-pressed": String(on) } }); b.onclick = fn; }
function row(w, name, more, fn) { const b = w.createEl("button", { cls: "ll-siderow" }); b.createSpan({ text: name }); b.createSpan({ text: more, cls: "ll-sub" }); b.onclick = fn; }
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1, -3);

export function noteSide(box, view) {
  const p = view.plugin, all = [...p.notes].filter(([path]) => path.split("/").length > 2).map(([path, l]) => ({ path, l, kind: path.split("/")[1], n: p.related(path).length }));
  if (!all.length) return;
  const kinds = [...new Set([...KINDS, ...all.map((x) => x.kind)])].map((k) => [k, all.filter((x) => x.kind === k).length]).filter(([, n]) => n);
  const el = pills(box("分类"));
  // 再点一下就取消
  for (const [k, n] of kinds) pill(el, `${k} ${n}`, view.noteKind === k, () => { view.noteKind = view.noteKind === k ? "" : k; view.refresh(); });
  const often = all.filter((x) => x.n).sort((a, b) => b.n - a.n || a.path.localeCompare(b.path, "zh")).slice(0, 8);
  if (often.length) { const w = box("常被提到的"); for (const x of often) row(w, nameOf(x.path), `${x.n} 条日志`, () => p.openNote(x.path)); }
  const w = box("最近更新的");
  for (const x of [...all].sort((a, b) => (b.l.at || 0) - (a.l.at || 0)).slice(0, 5)) row(w, nameOf(x.path), x.l.at ? showDay(dayOf(new Date(x.l.at))) : "", () => p.openNote(x.path));
}

export function todoSide(box, view) {
  const p = view.plugin, now = new Date(), all = p.todos(), open = all.filter(isOpen), OPEN = ["todo", "doing"];
  if (!all.length) return;
  const f = { status: OPEN, when: [], level: [], weight: [], repeat: [], ...p.settings.todoFilter }, only = (o) => ({ status: OPEN, when: [], level: [], weight: [], repeat: [], ...o }), same = (a, b) => ["status", "when", "level", "weight", "repeat"].every((k) => [...a[k]].sort().join() === [...b[k]].sort().join());
  const items = [...["过期了", "今天", "以后", "没定时间"].map((k) => [k, open.filter((t) => groupOf(t, now) === k).length, { when: [k] }]), ...["doing", "done", "dropped"].map((k) => [STATUS[k], all.filter((t) => t.status === k).length, { status: [k] }])].filter(([, n]) => n);
  const el = pills(box("概览"));
  for (const [name, n, o] of items) { const want = only(o), on = same(f, want); pill(el, `${name} ${n}`, on, () => { p.settings.todoFilter = on ? undefined : want; p.persist(); view.refresh(); }, name === "过期了" ? "ll-red" : ""); }
  const loop = open.filter((t) => t.repeat).sort((a, b) => (a.plan || a.due).localeCompare(b.plan || b.due));
  if (loop.length) { const w = box("循环的"); for (const t of loop.slice(0, 6)) row(w, t.text, `${timesOf(t, now).find(([k]) => k === "repeat")[1]}${isLate(t, now) ? " · 过期了" : ""}`, () => p.editTodo(t.id)); }
  const done = all.filter((t) => t.status === "done" && t.closedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 5);
  if (done.length) { const w = box("最近做完的"); for (const t of done) row(w, t.text, showDay(t.closedAt, now), () => p.editTodo(t.id)); }
}
