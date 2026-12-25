import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/todos.js";
import { unionMerge } from "../src/git.js";

const NOW = new Date(2026, 11, 25, 10, 0); // 周五
const mk = (o, list = []) => T.addTodo(list, o, NOW);

test("待办：写成 Markdown 再读回来一样，子任务、备注、特殊字符都在", () => {
  let l = mk({ id: "td-a", text: "交 [报告] ^x", start: "2026-12-26", due: "2026-12-28 09:00", level: "高", weight: "重要", note: "第一行\n- [ ] 不是待办", source: "日志/2026/2026-12-25#^log-20261225-100000", repeat: { every: 2, unit: "week", days: [5, 1] } });
  l = mk({ id: "td-b", text: "写初稿", parent: "td-a" }, l); l = mk({ id: "td-c", text: "改错字", parent: "td-b" }, l); l = mk({ id: "td-d", text: "买牛奶" }, l);
  const s = T.writeTodos({ head: "# 待办", list: l }), r = T.parseTodos(s);
  assert.deepEqual(r.list, l); assert.equal(r.head, "# 待办"); assert.equal(T.writeTodos(r), s);
  assert.deepEqual(T.parseTodos(s.replace(/\n/g, "\r\n")).list, l);
});
test("待办：手写的也认，每次读编号都一样；上下级绕圈也不丢", () => {
  const s = "- [ ] 手写\n    - [x] 小的\n  随便一句\n- [ ] 手写\n", a = T.parseTodos(s).list, b = T.parseTodos(s).list;
  assert.deepEqual(a, b); assert.equal(a.length, 3); assert.equal(a[1].parent, a[0].id); assert.equal(a[1].note, "随便一句"); assert.equal(new Set(a.map((x) => x.id)).size, 3);
  const loop = [T.blank({ id: "td-1", text: "甲", parent: "td-2" }), T.blank({ id: "td-2", text: "乙", parent: "td-1" })];
  assert.equal(T.parseTodos(T.writeTodos({ list: loop })).list.length, 2);
});
test("待办：不存在的日期、乱写的时间不要；前后颠倒换过来", () => {
  for (const v of ["2026-02-30", "明天", "2026-12-25 25:00", null, "2026-1-5"]) assert.equal(T.cleanTime(v), "");
  assert.equal(T.cleanTime("2026-12-25T15:00:00"), "2026-12-25 15:00");
  const [t] = mk({ text: "x", plan: "2026-12-30", due: "2026-12-26" }); assert.equal(t.plan, "2026-12-26"); assert.equal(t.due, "2026-12-30");
  const [s] = mk({ text: "x", plan: "2026-12-30 15:00", due: "2026-12-30" }); assert.equal(s.plan, "2026-12-30 15:00");
});
test("待办：重复的写法来回不丢，下一次算得对", () => {
  for (const r of [{ every: 1, unit: "day" }, { every: 3, unit: "day" }, { every: 1, unit: "week" }, { every: 1, unit: "week", days: [1, 3, 5] }, { every: 2, unit: "week", days: [5] }, { every: 2, unit: "week", days: [6, 0] }, { every: 1, unit: "month", date: 1 }, { every: 3, unit: "month", date: 31 }, { every: 1, unit: "year" }]) assert.deepEqual(T.parseRepeat(T.showRepeat(r)), r, T.showRepeat(r));
  const next = (repeat, due, now = NOW) => T.setStatus(T.addTodo([], { id: "td-a", text: "x", repeat, due }, now), "td-a", "done", now)[0];
  assert.equal(next({ unit: "month", date: 1 }).plan, "2027-02-01"); // 第一次是 1 月 1 号，提前做完就到 2 月
  assert.equal(next({ unit: "month", date: 1 }, "2026-12-01").due, "2027-01-01");
  assert.equal(next({ unit: "month", date: 31 }, "2027-01-31", new Date(2027, 0, 31, 9)).due, "2027-02-28");
  assert.equal(next({ unit: "week", days: [1, 3, 5] }, "2026-12-25").due, "2026-12-28");
  assert.equal(next({ every: 2, unit: "week", days: [5] }, "2026-12-25").due, "2027-01-08");
  assert.equal(next({ every: 2, unit: "week", days: [1, 5] }, "2026-12-21").due, "2027-01-04");
  assert.equal(next({ unit: "day" }, "2020-01-01 08:00").due, "2026-12-26 08:00");
  assert.equal(next({ unit: "year" }, "2024-02-29").due, "2027-02-28");
  assert.equal(next({ unit: "day" }, "2026-12-25").count, 1);
});
test("待办：完成、废弃带着没做完的下级；重新打开下级时上级也打开；重复的下级也重来", () => {
  let l = mk({ id: "td-a", text: "搬家" }); l = mk({ id: "td-b", text: "打包", parent: "td-a" }, l); l = mk({ id: "td-c", text: "叫车", parent: "td-a" }, l);
  l = T.setStatus(l, "td-b", "done", NOW); l = T.setStatus(l, "td-a", "dropped", NOW);
  assert.deepEqual(l.map((t) => t.status), ["dropped", "done", "dropped"]);
  l = T.setStatus(l, "td-c", "doing", NOW); assert.deepEqual(l.map((t) => t.status), ["todo", "done", "doing"]); assert.equal(l[0].closedAt, "");
  assert.equal(T.removeTodo(l, "td-a").length, 0);
  let r = mk({ id: "td-a", text: "大扫除", repeat: { unit: "week", days: [5] } }); r = mk({ id: "td-b", text: "擦窗", parent: "td-a" }, r);
  r = T.setStatus(T.setStatus(r, "td-b", "done", NOW), "td-a", "done", NOW); assert.deepEqual(r.map((t) => t.status), ["todo", "todo"]);
});
test("待办：结束满几天、下级也都结束才归档，按结束的年份放；两边都有时留后改的", () => {
  let l = mk({ id: "td-a", text: "甲" }); l = mk({ id: "td-b", text: "乙" }, l); l = mk({ id: "td-c", text: "丙", parent: "td-b" }, l);
  l = T.setStatus(l, "td-a", "done", NOW); l = T.editTodo(l, "td-b", { status: "done", closedAt: "2026-12-25 10:00" }, NOW);
  assert.equal(T.split(l, new Date(2026, 11, 30)).move.size, 0);
  const s = T.split(l, new Date(2027, 0, 5)); assert.deepEqual([...s.move.keys()], ["2026"]); assert.deepEqual(s.keep.map((t) => t.id), ["td-b", "td-c"]);
  const old = [{ ...l[0], edited: "1" }], now = [{ ...l[0], edited: "2" }], m = T.newest([["当前", now], ["归档", old]]);
  assert.equal(m.get("当前").length, 1); assert.equal(m.get("归档").length, 0);
});
test("待办：两台设备都改过，一条条合并，不重复、不丢、不复活", () => {
  const w = (list) => T.writeTodos({ head: "# 待办", list }), later = new Date(2026, 11, 25, 11);
  let b = mk({ id: "td-a", text: "甲" }); b = mk({ id: "td-b", text: "乙" }, b); b = mk({ id: "td-c", text: "丙" }, b);
  const o = T.addTodo(T.removeTodo(T.setStatus(b, "td-a", "done", NOW), "td-b"), { id: "td-x", text: "电脑加的" }, NOW);
  const t = T.addTodo(T.editTodo(b, "td-a", { due: "2026-12-31" }, later), { id: "td-y", text: "手机加的", parent: "td-c" }, later);
  const r = T.parseTodos(T.mergeTodos(w(b), w(o), w(t))).list, a = r.find((x) => x.id === "td-a");
  assert.deepEqual(r.map((x) => x.id).sort(), ["td-a", "td-c", "td-x", "td-y"]); assert.equal(a.status, "done"); assert.equal(a.due, "2026-12-31"); assert.equal(r.find((x) => x.id === "td-y").parent, "td-c");
  const keep = T.parseTodos(T.mergeTodos(w(b), w(T.removeTodo(b, "td-b")), w(T.editTodo(b, "td-b", { note: "还要" }, later)))).list; assert.ok(keep.some((x) => x.id === "td-b"));
  const clash = T.parseTodos(T.mergeTodos(w(b), w(T.setStatus(b, "td-a", "done", NOW)), w(T.setStatus(b, "td-a", "doing", later)))).list[0]; assert.equal(clash.status, "doing"); assert.equal(clash.closedAt, "");
  const g = unionMerge(() => true, () => true)({ contents: [w(b), w(o), w(t)], path: "待办.md" }); assert.ok(g.cleanMerge); assert.equal(g.mergedText.match(/\^td-a/g).length, 1);
});
test("待办：分组和时间的说法", () => {
  const g = (o) => T.groupOf(T.blank(o), NOW);
  assert.equal(g({ due: "2026-12-24" }), "过期了"); assert.equal(g({ due: "2026-12-25 09:00" }), "今天"); assert.ok(T.isLate(T.blank({ due: "2026-12-25 09:00" }), NOW)); assert.ok(!T.isLate(T.blank({ due: "2026-12-25" }), NOW));
  assert.equal(g({ due: "2026-12-26" }), "以后"); assert.equal(g({}), "没定时间"); assert.equal(g({ plan: "2026-12-20", due: "2026-12-30" }), "今天");
  assert.equal(T.showDay("2026-12-26 15:00", NOW), "明天 15:00"); assert.equal(T.showDay("2027-01-05", NOW), "2027年1月5日 周二");
  assert.deepEqual(T.timesOf(T.blank({ start: "2026-12-20", due: "2026-12-24", repeat: { unit: "month", every: 1, date: 1 }, count: 2 }), NOW), [["due", "昨天", true], ["repeat", "每月1号 · 2/3", false], ["start", "12月20日 周日", false]]);
  assert.deepEqual(T.timesOf(T.blank({ start: "2026-12-24", plan: "2026-12-24" }), NOW), [["plan", "昨天", true], ["start", "昨天", false]]); assert.deepEqual(T.timesOf(T.blank({ status: "dropped", closedAt: "2026-12-25 09:00" }), NOW), [["end", "今天 09:00", false]]);
});
test("重要性：和优先级分开存；乱写的不要；两台设备各改一项，都留着", () => {
  const base = T.writeTodos({ list: T.addTodo([], { id: "td-w", text: "体检", level: "低", weight: "重要" }) }), a = T.parseTodos(base).list;
  assert.match(base, /\[优先级:: 低\] \[重要性:: 重要\]/); assert.deepEqual([a[0].level, a[0].weight, a[0].text], ["低", "重要", "体检"]);
  assert.equal(T.addTodo([], { text: "甲", weight: "一般" })[0].weight, ""); assert.equal(T.parseTodos("- [ ] 甲 [重要性:: 乱写]").list[0].weight, "");
  const m = T.parseTodos(T.mergeTodos(base, T.writeTodos({ list: T.editTodo(a, "td-w", { level: "高" }) }), T.writeTodos({ list: T.editTodo(a, "td-w", { weight: "不重要" }) }))).list[0]; assert.deepEqual([m.level, m.weight], ["高", "不重要"]);
});
test("重复：没说到什么时候就一直只有一条往后推；说了最后一天，做完最后一次就结束", () => {
  let l = mk({ id: "td-r", text: "吃药", due: "2026-12-25 08:00", repeat: { unit: "day", until: "2026-12-27" } });
  assert.match(T.writeTodos({ list: l }), /\[重复:: 每天，到2026-12-27为止\]/); assert.deepEqual(T.parseTodos(T.writeTodos({ list: l })).list[0].repeat, { every: 1, unit: "day", until: "2026-12-27" });
  for (const d of [25, 26, 27]) l = T.setStatus(l, "td-r", "done", new Date(2026, 11, d, 9));
  assert.deepEqual([l.length, l[0].status, l[0].count, l[0].due], [1, "done", 3, "2026-12-27 08:00"]);
  let n = mk({ id: "td-n", text: "跑步", due: "2026-12-25", repeat: { unit: "day" } }); for (let i = 0; i < 50; i++) n = T.setStatus(n, "td-n", "done", new Date(2026, 11, 25 + i, 9)); assert.deepEqual([n.length, n[0].status, n[0].count], [1, "todo", 50]);
  assert.equal(T.cleanRepeat({ unit: "day", until: "乱写" }).until, undefined); assert.equal(T.timesOf(l[0], NOW)[1][1], "每天 → 后天 · 3/3 · 总共3次");
});
test("三种日期：计划过了、结束没到，不算过期但今天要管；早先写的“截止”照样认；循环时一起往后推", () => {
  const g = (o) => T.groupOf(T.blank(o), NOW);
  assert.equal(g({ plan: "2026-12-24", due: "2026-12-30" }), "今天"); assert.equal(g({ plan: "2026-12-24" }), "过期了"); assert.equal(g({ plan: "2026-12-26" }), "以后"); assert.equal(g({ start: "2026-12-20" }), "没定时间");
  const [o] = T.parseTodos("- [ ] 旧的 [截止:: 2026-12-30]").list; assert.equal(o.due, "2026-12-30"); assert.match(T.writeTodos({ list: [{ ...o, plan: "2026-12-29" }] }), /\[计划:: 2026-12-29\] \[结束:: 2026-12-30\]/);
  const [r] = T.setStatus(mk({ id: "td-p", text: "周报", plan: "2026-12-25 10:00", due: "2026-12-27", repeat: { unit: "week" } }), "td-p", "done", NOW); assert.deepEqual([r.plan, r.due, r.status], ["2027-01-01 10:00", "2027-01-03", "todo"]);
});
test("实际开始的时间：开始做时自动记，做完还留着，放回未做或循环到下一次就清掉", () => {
  const go = (l, s, h) => T.setStatus(l, "td-s", s, new Date(2026, 11, 26, h)), a = go(mk({ id: "td-s", text: "周报", plan: "2026-12-26" }), "doing", 9);
  assert.equal(a[0].start, "2026-12-26 09:00"); const d = go(a, "done", 11)[0]; assert.deepEqual([d.start, d.closedAt], ["2026-12-26 09:00", "2026-12-26 11:00"]);
  assert.equal(go(a, "todo", 10)[0].start, ""); assert.equal(mk({ text: "x", status: "doing" })[0].start, "2026-12-25 10:00");
  const r = go(go(mk({ id: "td-s", text: "跑步", plan: "2026-12-26", repeat: { unit: "day" } }), "doing", 9), "done", 10)[0]; assert.deepEqual([r.start, r.plan, r.status], ["", "2026-12-27", "todo"]);
});
test("跳过这次：那一次留一条废弃的，循环接着走；正好轮到今天就停在今天；跳过最后一次就结束", () => {
  const run = (o, now) => T.skipTodo(mk({ id: "td-k", text: "跑步", plan: "2026-12-21 19:00", repeat: { unit: "week", days: [1, 3, 5] }, ...o }), "td-k", now), wed = new Date(2026, 11, 23, 9), tue = new Date(2026, 11, 22, 9);
  const l = run({ count: 2 }, wed); assert.deepEqual(l.map((t) => [t.id, t.status, t.plan, t.count, t.skip, !!t.repeat]), [["td-k", "todo", "2026-12-23 19:00", 2, 1, true], ["td-k-2026-12-21", "dropped", "2026-12-21 19:00", 0, 0, false]]);
  assert.equal(run({}, tue)[0].plan, "2026-12-23 19:00"); assert.equal(run({ plan: "2026-12-23" }, wed)[0].plan, "2026-12-25");
  const back = T.parseTodos(T.writeTodos({ list: l })).list; assert.deepEqual([back.length, back[0].skip, back[1].id, back[1].status], [2, 1, "td-k-2026-12-21", "dropped"]); assert.match(T.timesOf(l[0], NOW)[1][1], /· 2\/5 · 跳过1次/);
  const end = (count) => run({ plan: "2026-12-25", count, repeat: { unit: "day", until: "2026-12-25" } }, NOW).map((t) => t.status); assert.deepEqual(end(3), ["done", "dropped"]); assert.deepEqual(end(0), ["dropped"]);
  const base = T.writeTodos({ list: mk({ id: "td-k", text: "跑步", plan: "2026-12-21", repeat: { unit: "week" } }) }), both = T.writeTodos({ list: T.skipTodo(T.parseTodos(base).list, "td-k", wed) }); assert.equal(T.parseTodos(T.mergeTodos(base, both, both)).list.length, 2);
  assert.equal(T.skipTodo(mk({ id: "td-k", text: "一次的" }), "td-k", NOW).length, 1);
});
test("循环的进度：做完几次 / 目前轮到几次，有最后一天的再算总共；漏掉的也算进去", () => {
  const p = (l, d) => { const x = T.progress(l[0], new Date(2026, 11, d, 9)); return [x.done, x.sofar, x.all]; }, on = (d) => new Date(2026, 11, d, 9);
  let l = mk({ id: "td-g", text: "跑步", plan: "2026-12-21", repeat: { unit: "week", days: [1, 3, 5] } }); assert.deepEqual(p(l, 20), [0, 0, 0]); assert.deepEqual(p(l, 21), [0, 1, 0]); assert.deepEqual(p(l, 24), [0, 2, 0]);
  l = T.setStatus(l, "td-g", "done", on(21)); assert.deepEqual(p(l, 22), [1, 1, 0]); assert.deepEqual(p(l, 25), [1, 3, 0]);
  l = T.setStatus(l, "td-g", "done", on(26)); assert.deepEqual([l[0].plan, l[0].miss], ["2026-12-28", 1]); assert.deepEqual(p(l, 26), [2, 3, 0]); assert.equal(T.parseTodos(T.writeTodos({ list: l })).list[0].miss, 1);
  let u = mk({ id: "td-u", text: "吃药", plan: "2026-12-25", repeat: { unit: "day", until: "2026-12-31" } }); assert.deepEqual(p(u, 25), [0, 1, 7]); u = T.setStatus(u, "td-u", "done", on(25)); assert.deepEqual(p(u, 27), [1, 3, 7]);
  u = T.skipTodo(u, "td-u", on(26)); assert.deepEqual(p(u, 26), [1, 2, 7]); u = T.setStatus(u, "td-u", "done", on(31)); assert.deepEqual([u[0].status, ...p(u, 31)], ["done", 2, 7, 7]);
  assert.equal(T.countDays({ unit: "month", every: 1, date: 31 }, "2026-12-31", "2027-03-31"), 4); assert.equal(T.countDays({ unit: "week", every: 2, days: [1, 5] }, "2026-12-21", "2027-01-08"), 4); assert.equal(T.countDays({ unit: "year", every: 1 }, "2024-02-29", "2027-02-28"), 4);
});
test("首页的待办：过期的在最前，再是三天内的；正在做的不管哪天都出现；更晚的、没日期的、做完和废弃的不出现", () => {
  const l = [["d", { plan: "2026-12-28" }], ["e", { plan: "2026-12-29" }], ["a", { due: "2026-12-20" }], ["b", { plan: "2026-12-25 18:00" }], ["c", { plan: "2026-12-30", due: "2026-12-27" }], ["f", {}], ["g", { plan: "2026-12-25", status: "done" }], ["h", { plan: "2026-12-10", due: "2027-01-30" }], ["i", { status: "doing" }], ["j", { plan: "2026-12-20", status: "dropped" }], ["k", { plan: "2027-01-20", status: "doing" }]].map(([id, o]) => T.blank({ id, text: id, ...o }));
  assert.deepEqual(T.soon(l, NOW).map((t) => t.id), ["a", "h", "b", "d", "c", "k", "i"]);
});
test("排序：先看哪天，同一天要紧的在前，再看几点；首页的提醒也一样", () => {
  const now = new Date(2026, 11, 25, 10), t = (text, plan, level = "", weight = "") => T.blank({ id: `td-${text}`, text, plan, level, weight }), l = [t("普通三点", "2026-12-25 15:00"), t("高八点", "2026-12-25 20:00", "高"), t("重要九点", "2026-12-25 21:00", "", "重要"), t("低", "2026-12-25", "低"), t("明天高", "2026-12-26", "高"), t("普通两点", "2026-12-25 14:00"), t("昨天低", "2026-12-24", "低")], want = "昨天低,高八点,重要九点,普通两点,普通三点,低,明天高";
  assert.equal([...l].sort((a, b) => T.ahead(a, b)).map((x) => x.text).join(), want); assert.equal(T.soon(l, now).map((x) => x.text).join(), want);
});
