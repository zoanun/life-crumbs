import test from "node:test";
import { badFolder, dayFolders, relinkData, relinkText } from "../src/folder.js";
import { AutoSync } from "../src/autosync.js";
import { fit, lastSpan, spanOf, sumKey, sumLines, sumPath } from "../src/sums.js";
import assert from "node:assert/strict";
import * as F from "../src/format.js";
import { rankChat, ModelBook, classify, outOfCredits, IMAGE_MODELS } from "../src/models.js";
import { ModelScope, AIError, parseAnalysis } from "../src/ai.js";
import { Queue } from "../src/queue.js";
import { pickStation, readCma } from "../src/station.js";

const E = (o) => F.blankEntry({ time: "21:10", id: "log-20261223-211000", ...o });

globalThis.window ??= globalThis; // 源码按 Obsidian 的要求用 window.setTimeout

test("写入再读出，内容一致", () => {
  const e = E({ text: "第一行\n\n第二行 #不是标签", images: ["日志/a.webp"], mood: "平静", tags: ["散步", "江边"], people: ["小林", "妈妈"], private: true, manual: ["心情"] });
  const [r] = F.parseDay(F.appendEntry("---\n天气: 晴\n---\n", e));
  for (const k of ["id", "time", "text", "images", "mood", "tags", "people", "private", "manual"]) assert.deepEqual(r[k], e[k], k);
});
test("原文里有像标题、编号、属性、图片的行也不会拆乱", () => {
  const text = "## 12:00\n^log-20261223-111111\n心情:: 生气\n![[x.png]]";
  const c = F.appendEntry(F.appendEntry("", E({ text })), E({ id: "log-20261223-220000", time: "22:00", text: "后一条" }));
  const r = F.parseDay(c);
  assert.equal(r.length, 2); assert.equal(r[0].text, text); assert.equal(r[0].mood, ""); assert.equal(r[1].text, "后一条");
});
test("更新只动一条，手写内容原样保留", () => {
  const a = "前言\n\n## 08:00\n手写的，没有编号\n\n";
  let c = F.appendEntry(a, E({ text: "甲" })) + "\n中间手写\n";
  c = F.appendEntry(c, E({ id: "log-20261223-230000", time: "23:00", text: "乙" }));
  const n = F.updateEntry(c, "log-20261223-211000", (e) => ({ ...e, mood: "开心" }));
  assert.equal(n.replace("心情:: 开心\n", ""), c);
  const d = F.updateEntry(c, "log-20261223-211000", () => null);
  assert.ok(!d.includes("甲") && d.includes("中间手写") && d.includes("乙") && d.includes("手写的，没有编号"));
  assert.equal(F.updateEntry(c, "log-不存在", () => null), c);
});
test("Windows 换行也能读", () => assert.equal(F.parseDay("## 08:00\r\n早\r\n\r\n心情:: 开心\r\n^log-20261223-080000\r\n")[0].mood, "开心"));
test("同一秒记两条，编号不重复", () => {
  const d = new Date(2026, 0, 2, 3, 4, 5), a = F.newId(d); assert.equal(a, "log-20260102-030405");
  const b = F.newId(d, new Set([a])); assert.notEqual(a, b);
  assert.equal(F.parseDay(F.appendEntry("", E({ id: b, text: "x" })))[0].id, b);
});
test("一天里两种心情都留下，按份量排；一样多较晚的在前", () => {
  const m = (time, mood) => ({ time, mood }), L = (...a) => F.dayMoods(a).map((x) => x.mood + x.weight);
  assert.deepEqual(L(m("08:00", "开心"), m("20:00", "难过")), ["难过1", "开心1"]);
  assert.deepEqual(L(m("08:00", "开心"), m("09:00", "开心"), m("20:00", "难过"), m("21:00", "平静、开心")), ["开心2.5", "难过1"]);
  assert.deepEqual(L(m("08:00", "")), []); assert.equal(F.moodPaint([]), ""); assert.equal(F.moodPaint(F.dayMoods([m("1", "开心")])), F.MOODS.开心);
  assert.match(F.moodPaint(F.dayMoods([m("08:00", "开心"), m("20:00", "难过")])), /50%.*50%/);
  assert.match(F.moodPaint([{ mood: "开心", weight: 9 }, { mood: "难过", weight: 1 }]), /70%/);
});
test("一条记录两个心情：能存能读，AI 给多了只留两个", () => {
  const e = E({ text: "x", mood: "开心、难过" }); assert.deepEqual(F.moodsOf(F.parseDay(F.appendEntry("", e))[0]), ["开心", "难过"]);
  assert.equal(parseAnalysis('{"moods":["难过","难过","开心","平静"]}', "").mood, "难过、开心"); assert.equal(parseAnalysis('{"moods":["狂喜","开心"]}', "").mood, "开心"); assert.equal(parseAnalysis('{"moods":[]}', ""), null);
});
test("模型顺序：DeepSeek、Qwen、其他，排除专用模型", () => {
  const r = rankChat([{ id: "ZhipuAI/GLM-4.7-Flash", created: 9 }, { id: "Qwen/Qwen4-35B-A3B", created: 8 }, { id: "Qwen/Qwen-Image-Edit", created: 9 }, { id: "deepseek-ai/DeepSeek-V4-Pro", created: 9 }, { id: "deepseek-ai/DeepSeek-V4.1-Flash", created: 5 }, { id: "deepseek-ai/DeepSeek-V4.1-Flash-1017", created: 7 }, { id: "XGenerationLab/XiYanSQL-QwenCoder-32B-2412", created: 1 }]);
  assert.deepEqual(r, ["deepseek-ai/DeepSeek-V4.1-Flash-1017", "deepseek-ai/DeepSeek-V4.1-Flash", "deepseek-ai/DeepSeek-V4-Pro", "Qwen/Qwen4-35B-A3B", "ZhipuAI/GLM-4.7-Flash"]);
});
test("错误分类", () => {
  assert.equal(classify(400, "Model id : x , has no provider supported"), "gone"); assert.equal(classify(429), "limited");
  assert.equal(classify(401), "token"); assert.equal(classify(500, "x"), "temp"); assert.equal(classify(400, "bad size"), "temp");
});
test("AI 回答检查", () => {
  const g = parseAnalysis('<think>{}</think>```json\n{"mood":"开心","tags":["#吃 饭","吃-饭","2026","a","b","c"],"people":["小林","张三","我"],"visual":99}\n```', "和小林吃饭，我很开心");
  assert.deepEqual(g.tags, ["吃-饭", "a", "b"]); assert.deepEqual(g.people, ["小林"]); assert.equal(g.visual, 10);
  assert.equal(parseAnalysis('{"mood":"狂喜"}', ""), null); assert.equal(parseAnalysis("不会", ""), null); assert.equal(parseAnalysis('{"mood":"toString"}', ""), null);
});

const LIST = { data: [{ id: "deepseek-ai/D-Flash", created: 2 }, { id: "Qwen/Q-Flash", created: 1 }] };
const good = { choices: [{ message: { content: '{"mood":"平静","tags":["散步"],"people":[],"visual":8,"image_prompt":"江边"}' } }] };
function client(handler, now) {
  const log = [], book = new ModelBook({}, now);
  const ai = new ModelScope({ book, token: () => "T", timeout: 200, request: async (r) => { log.push(r); const x = await handler(r, r.body && JSON.parse(r.body)); return { status: x[0], text: JSON.stringify(x[1]) }; } });
  return { ai, book, log };
}
test("第一个下架就自动换 Qwen，并记下可用日期；一天内不再试坏的", async () => {
  let t = 1000;
  const { ai, book, log } = client((r, b) => r.url.endsWith("/models") ? [200, LIST] : b.model.startsWith("deepseek") ? [400, { error: { message: "has no provider supported" } }] : [200, good], () => t);
  assert.equal((await ai.analyze("江边", [])).mood, "平静");
  assert.equal(book.current("chat"), "Qwen/Q-Flash"); assert.equal(book.d.records["Qwen/Q-Flash"].firstOk, 1000); assert.equal(book.d.records["deepseek-ai/D-Flash"].firstOk, undefined);
  const n = log.length; t += 3600e3; await ai.analyze("江边", []); assert.equal(log.length, n + 1);
  assert.equal(book.d.records["Qwen/Q-Flash"].firstOk, 1000); assert.equal(book.d.records["Qwen/Q-Flash"].lastOk, t);
  t += 25 * 3600e3; await ai.analyze("江边", []); assert.equal(log.filter((l) => l.url.endsWith("/models")).length, 2);
});
test("token 无效或断网时不怪模型", async () => {
  for (const [h, kind] of [[(r) => r.url.endsWith("/models") ? [200, LIST] : [401, {}], "token"], [(r) => { if (r.url.endsWith("/models")) return [200, LIST]; throw new Error("断网"); }, "network"], [(r) => r.url.endsWith("/models") ? [200, LIST] : new Promise(() => {}), "network"]]) {
    const { ai, book } = client(h); await assert.rejects(ai.analyze("x", []), (e) => e.kind === kind); assert.deepEqual(book.d.records, {});
  }
});
test("token 不会出现在查列表的请求里", async () => {
  const { ai, log } = client(() => [200, LIST]); await ai.refresh(); assert.equal(log[0].headers.Authorization, undefined);
});

function queue(over = {}) {
  const st = { t: 0, saved: [], applied: [], notes: [], submits: 0 };
  const entry = E({ text: "江边" });
  const h = { jobs: [], imageDays: {}, pace: {}, entry, tags: () => [], settings: () => ({ autoImage: true, minVisual: 6, maxImages: 3 }), persist: async () => {}, changed() {}, notify: (m) => st.notes.push(m),
    getEntry: async () => h.entry, applyAnalysis: async (j, r) => st.applied.push(r), saveImage: async (j, u) => st.saved.push(u),
    ai: { analyze: async () => ({ mood: "平静", tags: [], people: [], visual: 8, prompt: "江边" }), submitImage: async () => { st.submits++; return { taskId: "t" + st.submits, model: "m" }; }, pollImage: async () => ({ done: true, url: "u" }), findImageModels: async () => [] }, ...over };
  return { q: new Queue(h, () => st.t), h, st };
}
const J = (o = {}) => ({ id: "log-20261223-211000", path: "p", day: "2026-12-23", kind: "analyze", ...o });
test("判断完自动排队配图，取回后存图", async () => {
  const { q, h, st } = queue(); q.add(J()); await q.tick(); assert.equal(st.applied.length, 1); assert.equal(h.jobs[0].kind, "image");
  await q.tick(); assert.equal(h.jobs[0].taskId, "t1"); await q.tick(); assert.equal(st.saved.length, 0); st.t = 6e3; await q.tick(); assert.deepEqual(st.saved, ["u"]); assert.equal(h.jobs.length, 0);
});
test("私密、已有照片、没有画面描述、超过每天张数都不配图；平淡的也配", async () => {
  const p = queue(); p.h.entry.private = true; p.q.add(J()); await p.q.tick(); assert.equal(p.st.applied.length, 0); assert.equal(p.h.jobs.length, 0);
  const a = queue(); a.h.entry.images = ["x"]; a.q.add(J()); await a.q.tick(); assert.equal(a.h.jobs.length, 0);
  const b = queue(); b.h.imageDays["2026-12-23"] = 3; b.q.add(J()); await b.q.tick(); assert.equal(b.h.jobs.length, 0);
  const c = queue(); c.h.ai.analyze = async () => ({ visual: 1, prompt: "x" }); c.q.add(J()); await c.q.tick(); assert.equal(c.h.jobs[0]?.kind, "image");
  const d = queue(); d.h.ai.analyze = async () => ({ visual: 0, prompt: "" }); d.q.add(J()); await d.q.tick(); assert.equal(d.h.jobs.length, 0);
});
test("取图时断网或限流：继续等原任务，不重复提交；一次只提交一张", async () => {
  const { q, h, st } = queue(); h.ai.pollImage = async () => { throw new AIError("network", "x"); };
  q.add(J({ kind: "image", prompt: "a" })); q.add(J({ id: "log-20261223-220000", kind: "image", prompt: "b" }));
  for (let i = 0; i < 6; i++) { await q.tick(); st.t += 60e3; } assert.equal(st.submits, 1);
  h.ai.pollImage = async () => ({ done: true, url: "u" }); for (let i = 0; i < 4; i++) { await q.tick(); st.t += 60e3; } assert.equal(st.submits, 2); assert.equal(st.saved.length, 2);
});
test("改过原文的记录只更新心情，不自动配图", async () => {
  const { q, h, st } = queue(); q.add(J({ noImage: true })); await q.tick(); assert.equal(st.applied.length, 1); assert.equal(h.jobs.length, 0);
});
test("确定修改后按新内容重画，不受每天张数限制，旧图先留着", async () => {
  const { q, h } = queue(); h.entry.images = ["旧-ai.webp"]; h.imageDays["2026-12-23"] = 3; q.add(J({ redraw: true })); await q.tick();
  assert.deepEqual([h.jobs.length, h.jobs[0].kind, h.jobs[0].replace, h.jobs[0].prompt], [1, "image", true, "江边"]); assert.deepEqual(h.entry.images, ["旧-ai.webp"]);
});
test("两次提交生图至少隔一分钟", async () => {
  const { q, h, st } = queue(); st.t = 1e6; const at = []; h.ai.submitImage = async () => { at.push(st.t); return { taskId: "t" + at.length, model: "m" }; };
  for (const n of [1, 2, 3]) q.add(J({ id: "log-20261223-22000" + n, kind: "image", prompt: "a" }));
  for (let i = 0; i < 60; i++) { await q.tick(); st.t += 5e3; }
  assert.equal(at.length, 3); assert.ok(at[1] - at[0] >= 60e3 && at[2] - at[1] >= 60e3); assert.equal(st.saved.length, 3);
});
test("生图限流：一次只试一个模型，隔一分钟换下一个；全限流就等半小时", async () => {
  const tried = [], S = { t: 1e6 }, { ai, book } = client((r, b) => { tried.push([S.t, b.model]); return [429, { error: { message: "Too many requests" } }]; }, () => S.t);
  const { q, h, st } = queue(); st.t = 1e6; h.ai = ai; q.add(J({ kind: "image", prompt: "a" }));
  const step = async (ms) => { st.t += ms; S.t = st.t; await q.tick(); };
  await q.tick(); assert.equal(tried.length, 1);
  for (let i = 0; i < 40; i++) await step(5e3);
  assert.deepEqual(tried.map((x) => x[1]), IMAGE_MODELS); for (let i = 1; i < 4; i++) assert.ok(tried[i][0] - tried[i - 1][0] >= 60e3);
  assert.equal(book.usable("image").length, 0); await step(20 * 60e3); assert.equal(tried.length, 4); assert.equal(h.jobs.length, 1);
  await step(45 * 60e3); assert.equal(tried.length, 5);
});
test("生成失败最多三次，然后停下并提示", async () => {
  const { q, h, st } = queue(); h.ai.pollImage = async () => ({ failed: true, error: "坏了" }); q.add(J({ kind: "image", prompt: "a" }));
  for (let i = 0; i < 12; i++) { await q.tick(); st.t += 60e3; } assert.equal(st.submits, 3); assert.equal(h.jobs.length, 0); assert.equal(st.notes.length, 1);
});
test("AI 失败会保留任务并延后重试", async () => {
  const { q, h, st } = queue(); let n = 0; h.ai.analyze = async () => { if (n++ < 1) throw new AIError("network", "断网"); return { visual: 0 }; };
  q.add(J()); await q.tick(); assert.equal(h.jobs.length, 1); await q.tick(); assert.equal(n, 1); st.t = 61e3; await q.tick(); assert.equal(h.jobs.length, 0);
});
import { areas, findArea } from "../src/area.js";
test("省市区县：坐标齐全、名字不重复、常见写法都能找回", () => {
  const keys = [], T = areas(); assert.equal(T.length, 35);
  for (const p of T) { if (p.whole) keys.push(p.whole); else assert.ok(p.cities.length, p.name); for (const c of p.cities) keys.push(c, ...c.subs); }
  for (const k of keys) { assert.ok(Number.isFinite(k.lat) && Number.isFinite(k.lon) && Math.abs(k.lat) < 60, k.key); assert.equal(findArea(k.key).at, k, k.key); }
  assert.equal(new Set(keys.map((k) => k.key)).size, keys.length);
  for (const [n, key, lat] of [["大连", "大连", 38.91], ["大连市", "大连", 38.91], ["庄河", "大连 庄河", 39.7], ["北京", "北京", 39.9], ["吉林", "吉林", 43.84], ["营口", "营口", 40.67], ["首尔", "首尔", 37.57]]) { const a = findArea(n).at; assert.equal(a.key, key); assert.ok(Math.abs(a.lat - lat) < 0.1, n); }
  assert.equal(findArea("没有这里"), null); assert.equal(findArea("鼓楼区"), null); assert.equal(findArea(""), null);
});

test("搜索：多个词都要有，不分大小写，标签人物心情也能搜", () => {
  const e = E({ text: "和小林吃 KFC", tags: ["吃饭"], people: ["小林"], mood: "开心" }), y = (q) => F.matches(e, F.words(q));
  for (const q of ["kfc", "小林 吃", "#吃饭", "开心", " 小林  开心 "]) assert.ok(y(q), q); for (const q of ["小林 难过", "", "  ", "火锅"]) assert.ok(!y(q), q);
});

import * as N from "../src/notes.js";
import * as S from "../src/secret.js";
test("资料名称不能编造，不能带文件名里的非法字符；日志里留链接", () => {
  const p = (note, text, titles) => parseAnalysis(JSON.stringify({ mood: "平静", note }), text, titles).note;
  assert.deepEqual(p({ kind: "人物", title: "小林" }, "小林是同学"), { kind: "人物", title: "小林", aliases: [] }); assert.equal(p({ kind: "人物", title: "张三" }, "小林是同学"), null);
  assert.deepEqual(p({ kind: "人物", title: "小林" }, "她不吃香菜", ["小林"]), { kind: "人物", title: "小林", aliases: [] }); assert.equal(p({ kind: "地点", title: "小林" }, "小林"), null); assert.equal(p(null, "x"), null);
  assert.equal(N.cleanTitle('../a/b:"c"#[d]..'), "a b c d");
  assert.equal(F.parseDay(F.appendEntry("", E({ note: "资料/人物/小林" })))[0].note, "资料/人物/小林");
});
test("判断成资料就搬走且不配图；移回来过的、关了开关的不搬", async () => {
  const note = { kind: "人物", title: "小林" }, mk = (over) => { const x = queue(); x.moved = 0; x.h.toNote = async () => { x.moved++; return true; }; x.h.ai.analyze = async () => ({ mood: "平静", tags: [], people: [], visual: 9, prompt: "x", note }); x.h.settings = () => ({ autoImage: true, minVisual: 6, maxImages: 3, autoNote: true, ...over }); x.q.add(J()); return x; };
  const a = mk(); await a.q.tick(); assert.deepEqual([a.moved, a.h.jobs.length, a.st.applied.length], [1, 0, 0]);
  const b = mk(); b.h.entry.manual = ["日志"]; await b.q.tick(); assert.deepEqual([b.moved, b.st.applied.length], [0, 1]);
  const c = mk({ autoNote: false }); await c.q.tick(); assert.deepEqual([c.moved, c.st.applied.length], [0, 1]);
});

test("明说是资料：认得出说法、不误认、去掉那句话、一定有名称、不看开关", async () => {
  const yes = { "这个是资料，明天要去办护照": "明天要去办护照", "资料：wifi 是 abc": "wifi 是 abc", "今天去了医院，挂号要带医保卡。这是资料": "今天去了医院，挂号要带医保卡。", "小林属兔，帮我存到资料里，不吃香菜": "小林属兔，不吃香菜", "把这个记到资料里\n- a\n- b": "- a\n- b", "【资料】护照要带照片": "护照要带照片", "护照要带照片 #资料": "护照要带照片", "以下内容都是资料：甲": "甲" };
  for (const [t, left] of Object.entries(yes)) assert.equal(N.stripDeclare(t), left, t);
  for (const t of ["今天在公司找资料", "这是资料室，很安静", "整理资料，好累", "这个不是资料，随便记的", "桌上这些都是资料", "我把照片存到资料里了", "这个是资料", "资料还没交"]) assert.ok(!N.declared(t), t);
  const t = "这个是资料，明天去办护照", p = (j, x = t) => parseAnalysis(JSON.stringify(j), x, [], N.declared(x)).note;
  assert.deepEqual(p({ note: { kind: "概念", title: "护照办理" } }), { kind: "概念", title: "护照办理", aliases: [], force: true });
  assert.deepEqual(p({ note: null }), { kind: "概念", title: "明天去办护照", aliases: [], force: true, guess: true });
  assert.equal(p({ mood: "平静", note: { kind: "概念", title: "护照办理", declared: true } }, "明天去办护照，当资料留着").force, true); assert.equal(p({ mood: "平静", note: { kind: "概念", title: "护照办理", declared: true } }, "明天去办护照"), null);
  const x = queue(); let moved = 0; x.h.toNote = async () => ++moved; x.h.ai.analyze = async () => ({ mood: "平静", tags: [], people: [], visual: 0, prompt: "", note: { kind: "概念", title: "a", aliases: [], force: true } }); x.h.settings = () => ({ autoNote: false }); x.q.add(J()); await x.q.tick(); assert.equal(moved, 1);
});

test("私密内容存资料时，名称里不带密码", () => {
  assert.equal(S.safeTitle("家里wifi密码是 abc12345"), "家里wifi密码"); assert.equal(S.safeTitle("abc12345 是大门密码"), "是大门密码"); assert.equal(S.safeTitle("ms-0123456789abcdef"), "私密资料");
});

test("附件：能存能读，不算图片；进资料再拆开还在", () => {
  const f = "日志/2026/附件/20261223-101112-p2-合同 v2.pdf", [r] = F.parseDay(F.appendEntry("", E({ text: "签好了", images: ["a.webp"], files: [f] })));
  assert.deepEqual([r.files, r.images, r.text], [[f], ["a.webp"], "签好了"]); assert.equal(F.fileName(f), "合同 v2.pdf"); assert.ok(!F.isPic(f));
  const rec = { day: "2026-12-23", time: "10:11", id: "log-20261223-101112", text: "签好了", images: ["日志/2026/附件/a.webp", f], private: true }, n = N.putRecord(N.splitNote(""), rec);
  assert.deepEqual(N.splitNote(N.joinNote(n)).records[0], rec);
  const o = N.putRecord(N.splitNote(""), { ...rec, private: false }); assert.ok(o.body.includes(`[[${f}|合同 v2.pdf]]`)); assert.ok(N.applyMerge(o, { facts: ["签好了"], conflicts: [] }).body.includes(f)); assert.ok(!N.isMedia("[[小林]]"));
});

import * as M from "../src/mdtools.js";
test("工具栏：标题、列表、缩进、加粗能加能去；勾选框写回对的那一个", () => {
  const run = (f, t, s = t.length, e = s) => f(t, s, e).text, all = (f, t) => run(f, t, 0, t.length), [ul, ol, task] = ["ul", "ol", "task"].map(M.listOp);
  let t = "买菜"; for (const w of ["# 买菜", "## 买菜", "### 买菜", "买菜"]) { t = run(M.heading, t); assert.equal(t, w); }
  assert.equal(all(ul, "a\n\nb"), "- a\n\n- b"); assert.equal(all(ul, "- a\n- b"), "a\nb"); assert.equal(all(ol, "- a\n- b"), "1. a\n2. b"); assert.equal(all(task, "1. a\n\t2. b"), "- [ ] a\n\t- [ ] b"); assert.equal(run(task, "- [x] a"), "a"); assert.equal(run(ul, ""), "- ");
  assert.equal(run(M.indent, "- a"), "\t- a"); assert.equal(run(M.outdent, "\t- a"), "- a"); assert.equal(run(M.indent, "字"), "　　字"); assert.equal(run(M.outdent, "　　字"), "字"); assert.equal(run(M.outdent, "字"), "字"); assert.equal(all(M.quote, "a\nb"), "> a\n> b"); assert.equal(all(M.quote, "> a\n> b"), "a\nb");
  const b = M.wrap("**"), i = M.wrap("*"); assert.deepEqual(b("我很好", 1, 3), { text: "我**很好**", s: 3, e: 5 }); assert.deepEqual(b("我**很好**", 3, 5), { text: "我很好", s: 1, e: 3 }); assert.deepEqual(b("", 0, 0), { text: "**文字**", s: 2, e: 4 }); assert.deepEqual(b("**好**", 3, 3), { text: "**好**", s: 5, e: 5 }); assert.equal(i("**好**", 3, 3).text, "**好*文字***"); assert.equal(all(b, "- a\n- b"), "- **a**\n- **b**"); assert.equal(all(b, "- **a**\n- **b**"), "- a\n- b");
  assert.deepEqual(i("", 0, 0), { text: "*文字*", s: 1, e: 3 }); assert.equal(i("很好", 0, 2).text, "*很好*"); assert.equal(i("*很好*", 1, 3).text, "很好"); assert.equal(i("*很好*", 0, 4).text, "很好");
  assert.equal(i("**好**", 2, 3).text, "***好***"); assert.equal(i("***好***", 3, 4).text, "**好**"); assert.equal(M.link("看这", 0, 2).text, "[看这]()"); assert.deepEqual(M.link("", 0, 0), { text: "[]()", s: 1, e: 1 });
  assert.deepEqual(M.listOp("ul")("ab\ncd", 4, 4), { text: "ab\n- cd", s: 6, e: 6 });
  assert.equal(run(M.bar, ""), "| "); assert.equal(run(M.bar, "| 名称"), "| 名称 | "); assert.deepEqual(M.rule("| 名称 | 价格", 9, 9), { text: "| 名称 | 价格 |\n| --- | --- |\n|    |    |\n", s: 28, e: 28 }); assert.equal(run(M.rule, "字\n甲 | 乙 |").startsWith("字\n\n| 甲 | 乙 |\n| --- | --- |\n"), true); assert.equal(run(M.rule, "字"), "字\n\n---\n\n");
  const x = "- [ ] a\n```\n- [ ] 代码\n```\n\t- [x] b\n1. [ ] c"; assert.equal(M.toggleTask(x, 0), x.replace("[ ] a", "[x] a")); assert.equal(M.toggleTask(x, 1), x.replace("[x] b", "[ ] b")); assert.equal(M.toggleTask(x, 2), x.replace("[ ] c", "[x] c"));
  assert.equal(F.parseDay(F.appendEntry("", E({ text: "　　缩进\n第二行" })))[0].text, "　　缩进\n第二行"); assert.equal(M.tidy("\n \n a \n"), "a");
});

test("别名：长的直接认，两个字的人名别名要确认，物品别名不用确认", () => {
  const no = () => false, yes = () => true, P = ["周小山", "我老同桌", "木头"];
  assert.deepEqual(N.called("李梅是我老同桌的同事", P, true, no), ["我老同桌"]); assert.deepEqual(N.called("锯了块木头", P, true, no), []); assert.deepEqual(N.called("听木头说", P, true, yes), ["木头"]);
  assert.deepEqual(N.called("大锅坏了", ["铸铁锅", "大锅"], false, no), ["大锅"]); assert.deepEqual(N.called("和小林吃饭", ["小林"], true, no), ["小林"]);
});

test("提到资料的判断，以及“相关”一行能存能读、不影响原文", () => {
  assert.ok(N.mentions("和小林吃饭", "小林")); assert.ok(!N.mentions("林", "林")); assert.ok(N.mentions("用 Cat 命令", "cat")); assert.ok(!N.mentions("category", "cat")); assert.ok(N.mentions("学 C++ 中", "C++"));
  const e = E({ text: "和小林吃饭", links: ["资料/人物/小林", "资料/物品/锅"] }), [r] = F.parseDay(F.appendEntry("", e)); assert.deepEqual(r.links, e.links); assert.equal(r.text, e.text);
});

import { readRepo, syncState } from "../src/sync.js";
test("同步检查：刚写的不算，超过 15 分钟没传才算漏传；没推送成功也算", async () => {
  const m = 60e3, now = 1e12, st = (o) => syncState({ head: "a", remote: "a", lastAt: now - 60 * m, files: [], now, ...o });
  assert.equal(st({}).bad, false); assert.equal(st({ files: [{ mtime: now - 5 * m }] }).bad, false); assert.equal(st({ files: [{ mtime: now - 20 * m }] }).bad, true);
  assert.equal(st({ files: [{ mtime: now - 60 * m + 5e3 }] }).bad, false); assert.equal(st({ head: "b" }).bad, true); assert.equal(st({ head: "b", lastAt: now - 5 * m }).bad, false); assert.equal(st({ remote: "" }).bad, false);
  const A = "a".repeat(40), f = { ".git/HEAD": "ref: refs/heads/main\n", ".git/packed-refs": `# pack\n${A} refs/remotes/origin/main\n`, ".git/refs/heads/main": A + "\n", ".git/logs/HEAD": `x y n <e> 1798003243 +0800\tcommit: 1\n${A} ${A} n <e> 1798004000 +0800\tpull\n` };
  const ad = { read: async (p) => { if (!(p in f)) throw 1; return f[p]; } }; assert.deepEqual(await readRepo(ad), { head: A, remote: A, lastAt: 1798004000000 });
  assert.equal(await readRepo({ read: async () => { throw 1; } }), null);
});


test("别名：两种写法都能读；AI 给的别名要真出现过；用户自己写的部分能挑出来", () => {
  assert.deepEqual(N.getAliases('---\n类型: 人物\naliases:\n  - 新春\n  - "老张"\n---\n'), ["新春", "老张"]); assert.deepEqual(N.getAliases("---\naliases: [新春, 老张]\n---\n"), ["新春", "老张"]); assert.deepEqual(N.getAliases("---\n类型: 人物\n---\naliases: x"), []);
  const p = (note, text, known = []) => parseAnalysis(JSON.stringify({ mood: "平静", note }), text, known).note;
  assert.deepEqual(p({ kind: "人物", title: "张新春", aliases: ["新春", "老王", "张新春", "春"] }, "新春就是张新春").aliases, ["新春"]);
  assert.equal(p({ kind: "人物", title: "张新春" }, "他属马", [{ title: "张新春", aliases: ["新春"] }]).title, "张新春");
});

const REC = (d, text, o = {}) => ({ day: "2026-12-" + d, time: "09:00", id: `log-202612${d}-090000`, text, images: [], private: false, ...o }), FM = "---\n类型: 人物\n---\n";
test("资料：第一次直接当正文，再说才排队；拆开再拼回去不变；特殊行不会拆乱", () => {
  let n = N.putRecord(N.splitNote(FM), REC(20, "在上海", { images: ["a.webp"] })); assert.equal(n.body, "在上海\n![[a.webp]]"); assert.equal(n.records.length, 0);
  const odd = "## 2026-01-01 08:00\n^log-20260101-080000\n![[x.png]]\n私密:: 是\n后面"; n = N.putRecord(N.putRecord(n, REC(21, odd)), REC(22, "秘密", { private: true })); n = N.putRecord(n, REC(21, odd)); n.conflicts = ["- 旧"];
  const c = N.joinNote(n), b = N.splitNote(c); assert.equal(N.joinNote(b), c); assert.deepEqual(b.records.map((r) => [r.text, r.private]), [[odd, false], ["秘密", true]]); assert.equal(b.body, n.body); assert.equal(c.split(N.BLOCK).length, 2); assert.deepEqual(N.waiting(b).length, 1);
  assert.equal(N.putRecord(N.splitNote(FM), REC(20, "秘密", { private: true })).body, "");
});
test("合并：只留最新内容和冲突日志；没覆盖到的旧内容补回；图片和私密的都在", () => {
  let n = N.splitNote(FM + "- 在上海做设计\n- 不吃香菜\n- 对花生过敏很严重\n![[a.webp]]\n"); n = N.putRecord(N.putRecord(n, REC(21, "搬到北京了", { images: ["b.webp"] })), REC(22, "秘密", { private: true }));
  const r = N.applyMerge(n, { facts: ["在北京做设计", "不吃香菜"], conflicts: [{ what: "所在城市", old: "上海", new: "北京" }] }), c = N.joinNote(r);
  assert.equal(r.body, "- 在北京做设计\n- 不吃香菜\n- 对花生过敏很严重\n\n![[a.webp]]\n![[b.webp]]"); assert.deepEqual(r.conflicts, ["- 2026-12-21 所在城市：上海 → 北京"]); assert.deepEqual(r.records.map((x) => x.text), ["秘密"]); assert.ok(!c.includes("搬到北京了")); assert.deepEqual(N.splitNote(c).conflicts, r.conflicts);
});

import { findTables, putTable, toMarkdown, trimTable } from "../src/table.js";
test("表格：能找到、改完再写回去不走样；特殊字符、缺格、代码块里的都对", () => {
  const md = "| 项目 | 金额 |\n| --- | --: |\n| a\\|b | 1<br>2 |\n| 只有一格 |", text = `前面\n\n${md}\n\n后面`, [t] = findTables(text);
  assert.deepEqual(t.rows, [["项目", "金额"], ["a|b", "1\n2"], ["只有一格", ""]]); assert.deepEqual(t.aligns, ["---", "--:"]);
  const back = putTable(text, toMarkdown(t.rows, t.aligns), t); assert.deepEqual(findTables(back)[0].rows, t.rows); assert.ok(back.startsWith("前面\n\n|") && back.endsWith("|\n\n后面"));
  assert.equal(putTable(text, "", t), "前面\n\n后面"); assert.equal(putTable("", "T", null), "T"); assert.equal(putTable("一\n二", "T", null, 1), "一\n\nT\n\n二");
  assert.equal(findTables("a | b\n说明 - 不是").length, 0); assert.equal(findTables("```\n" + md + "\n```").length, 0); assert.equal(findTables("|adf|asdf|ddd|\n|-|-|-|\n|阿道夫|ddd|fffff|")[0].rows[1][0], "阿道夫");
  const e = E({ text }); assert.equal(F.parseDay(F.appendEntry("", e))[0].text, text);
  assert.deepEqual(trimTable([["a", "", ""], ["", "", "x"], ["", " ", ""]], ["---", "--:", ":-:"]), { rows: [["a", ""], ["", "x"]], aligns: ["---", ":-:"] }); assert.equal(trimTable([["", ""], ["", " "]], ["---", "---"]), null);
});

import { hasWords, honestPrompt } from "../src/ai.js";
test("配图描述里的读数必须和原文一致，没给读数就不画带屏幕的仪器", () => {
  const p = "桌上一台血糖仪的特写，屏幕上显示数字“7.2”，旁边一杯水"; assert.equal(honestPrompt(p, "血糖7.2"), p); assert.equal(honestPrompt(p, "血糖7点2"), p); assert.ok(hasWords(p));
  assert.equal(honestPrompt(p, "血糖涨了8个数"), "旁边一杯水"); assert.equal(honestPrompt("一碗剩饭，旁边放着血糖仪，午后光线", "血糖涨了"), "一碗剩饭，午后光线"); assert.equal(honestPrompt("血糖仪特写", "血糖高"), "");
  assert.equal(honestPrompt("血糖仪屏幕显示数字“8”，旁边有一碗剩饭", "血糖居然涨了8个数"), "旁边有一碗剩饭"); assert.equal(honestPrompt("体重秤显示“68.5”", "68.5 公斤，瘦了 2 斤"), "体重秤显示“68.5”"); assert.equal(honestPrompt("体重秤显示“8”", "68.5 公斤"), "");
  assert.equal(honestPrompt("血糖仪显示“14.7”", "血糖14.7了,从6.3升上去的"), "血糖仪显示“14.7”"); assert.equal(honestPrompt("跑步机上显示距离5公里的屏幕特写", "跑了 5 公里"), "");
  assert.equal(honestPrompt("电子钟显示“8:00”", "8点起床"), "电子钟显示“8:00”"); assert.equal(honestPrompt("电子钟显示“6:40”", "六点四十醒的"), "电子钟显示“6:40”"); assert.equal(honestPrompt("三个苹果", "买了三个苹果"), "三个苹果"); assert.ok(!hasWords("三个苹果"));
  const c = "蛋糕上写着“生日快乐”，点着蜡烛"; assert.equal(honestPrompt(c, "蛋糕上写着生日快乐"), c); assert.equal(honestPrompt(c, "吃了蛋糕"), "点着蜡烛"); assert.equal(honestPrompt("便签写着“483920”，一支笔", "密码是 483920"), "一支笔"); assert.equal(honestPrompt("便签写着“4839”，一支笔", "密码是 4839"), "一支笔");
});

test("小结：周月年的区间、文件名都对，闰年和跨年也对", () => {
  assert.deepEqual(lastSpan("month", "2027-01-01"), { kind: "month", key: "2026-12", from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(lastSpan("month", "2027-03-31").to, "2027-02-28"); assert.equal(lastSpan("month", "2028-03-01").to, "2028-02-29"); assert.equal(lastSpan("month", "2026-12-24").to, "2026-11-30");
  assert.deepEqual(lastSpan("year", "2027-01-01"), { kind: "year", key: "2026", from: "2026-01-01", to: "2026-12-31" }); assert.equal(lastSpan("year", "2026-12-31").key, "2025");
  assert.deepEqual(lastSpan("week", "2027-01-04"), { kind: "week", key: "2026-12-28", from: "2026-12-28", to: "2027-01-03" }); assert.equal(spanOf("week", "2026-12-27").key, "2026-12-21");
  for (const k of ["week", "month", "year"]) { const s = lastSpan(k, "2027-01-05"); assert.equal(sumKey(`日志/2026/${sumPath(s)}`), s.key); }
  assert.equal(sumKey("日志/2026/2026-12-24.md"), null); assert.equal(sumKey("日志/2026/月小结/月小结-2026-12 副本.md"), null);
});
test("小结：私密的不给；太长时每段日子都留着；年小结用月小结，缺的月份用原文", () => {
  const days = new Map(), put = (day, ...t) => days.set(day, { day, entries: t.map((x) => ({ time: "08:00", text: x, private: x.startsWith("密") })) });
  for (let i = 1; i <= 30; i++) put(`2026-11-${String(i).padStart(2, "0")}`, `第${i}天` + "长".repeat(900), "密码");
  put("2026-10-31", "十月"); put("2026-12-01", "十二月的事"); put("2025-12-31", "前年");
  const m = sumLines(spanOf("month", "2026-11-05"), days, new Map()); assert.equal(m.n, 30); assert.equal(m.lines.length, 30); assert.ok(m.lines.join("\n").length <= 12000); assert.match(m.lines[29], /^30日 08:00 第30天/); assert.ok(!/密码|十月|十二月/.test(m.lines.join()));
  const y = sumLines(spanOf("year", "2026-05-05"), days, new Map([["2026-11", "十一月很忙"], ["2025-12", "别用"]])); assert.equal(y.n, 32); assert.deepEqual(y.lines, ["10月31日 十月", "11月：十一月很忙", "12月1日 十二月的事"]);
  const many = Array.from({ length: 5000 }, (_, i) => `${i} ` + "字".repeat(60)), f = fit(many, 12000); assert.ok(f.join("\n").length <= 12000 && f.length > 150); assert.ok(Number(f.at(-1).split(" ")[0]) > 4900);
});

test("兼容：源码里没有旧 iPhone 不支持的“往回看”正则", async () => {
  const fs = await import("node:fs"); for (const f of fs.readdirSync(new URL("../src/", import.meta.url))) assert.ok(!/\(\?<[=!]/.test(fs.readFileSync(new URL("../src/" + f, import.meta.url), "utf8")), f);
});

test("记完自动同步：停笔一分钟才传，等 AI，拉下来的文件不算，途中写的不漏，失败过一会儿再试", () => {
  const m = 60e3, T = 1e12, a = new AutoSync(), due = (now, jobs = 0) => a.due({ jobs, now });
  assert.equal(due(T), false); a.touch("日志/a.md", T); assert.equal(due(T + 30e3), false); a.touch("日志/a.md", T + 40e3); assert.equal(due(T + 70e3), false); assert.equal(due(T + 101e3), true);
  assert.equal(due(T + 5 * m, 1), false); assert.equal(due(T + 11 * m, 1), true);
  a.begin(); assert.equal(due(T + 20 * m), false); a.touch("日志/b.md", T); a.done(["日志/b.md"], T + 20 * m); a.touch("日志/b.md", T + 20 * m + 3e3); assert.equal(due(T + 60 * m), false, "拉下来的不算");
  a.touch("日志/b.md", T + 21 * m); assert.equal(due(T + 23 * m), true, "之后自己改的要算");
  a.begin(); a.touch("日志/c.md"); a.done(["日志/b.md"], T + 24 * m); assert.equal(due(T + 26 * m), true, "同步途中写的不漏");
  a.begin(); a.fail({ kind: "network", message: "连不上" }, T + 30 * m); assert.equal(a.error, "连不上"); assert.equal(due(T + 34 * m), false); assert.equal(due(T + 35 * m), true);
  a.begin(); a.fail({ kind: "conflict", message: "冲突" }, T + 40 * m); assert.equal(due(T + 60 * m), false); assert.equal(due(T + 70 * m), true); a.begin(); a.done([], T + 71 * m); assert.equal(a.error, ""); assert.equal(due(T + 99 * m), false);
  const c = new AutoSync(), L = (now, minutes = 10, wait = true) => c.look({ minutes, wait, now }); c.begin(T); assert.equal(L(T + 11 * m), false); c.done([], T); assert.equal(L(T + 9 * m), false); assert.equal(L(T + 10 * m), true); assert.equal(L(T + 10 * m, 30), false); assert.equal(L(T + 30 * m, 30), true); assert.equal(L(T + 5 * m, 5), true);
  c.touch("日志/x.md", T + 10 * m); assert.equal(L(T + 10 * m + 1), false, "有东西要传就等它"); assert.equal(L(T + 10 * m + 1, 10, false), true, "关了自动上传，就靠定时的传");
  const b = new AutoSync(); b.begin(); b.fail({ kind: "network", message: "x" }, T); assert.equal(b.due({ jobs: 0, now: T + 99 * m }), false, "本来没有改动，失败了也不用反复试");
});

test("日志文件夹改名：名字检查、只改链接不改正文、任务和撤销记录、认出别的设备改的名字", () => {
  for (const ok of ["随手记", "我的/日记", "Journal 2"]) assert.equal(badFolder(ok, "日志"), "", ok);
  for (const bad of ["", "a:b", "a//b", ".x", "x.", "资料", "资料/日志", "日志/新", "日志", "a[b"]) assert.ok(badFolder(bad, "日志"), bad); assert.ok(badFolder("我的", "我的/日志")); assert.ok(badFolder("journal", "Journal"));
  assert.equal(relinkText("看日志/2026 ![[日志/2026/附件/a.webp]] [[日志/2026/2026-12-24|昨天]] [[旧日志/x]]", "日志", "随手记"), "看日志/2026 ![[随手记/2026/附件/a.webp]] [[随手记/2026/2026-12-24|昨天]] [[旧日志/x]]");
  assert.deepEqual(relinkData({ path: "日志/2026/a.md", text: "日志/这是正文", images: ["日志/2026/附件/a.webp"], n: 1, before: "![[日志/b]]", z: null }, "日志", "记"), { path: "记/2026/a.md", text: "日志/这是正文", images: ["记/2026/附件/a.webp"], n: 1, before: "![[记/b]]", z: null });
  assert.deepEqual([...dayFolders(["记/2026/2026-12-24.md", "记/2026/2025-12-24.md", "a/b/2025/2025-01-01.md", "2026-12-24.md", "记/2026/附件/x.md"])], [["记", ["记/2026/2026-12-24.md"]], ["a/b", ["a/b/2025/2025-01-01.md"]]]);
});

test("搜索：资料只有文字，没有附件和标签，也能搜", () => {
  assert.equal(F.matches({ text: "张新春 属马\n人物 张新春" }, F.words("属马")), true); assert.equal(F.matches({ text: "张新春" }, F.words("李四")), false);
});

test("没魔粒和太忙分得开；配图没魔粒马上说，太忙先换模型，都不行才说；领完马上能再试", async () => {
  const busy = "An error occurred in model serving, error message is: [Too many requests.]";
  assert.equal(outOfCredits(429, busy), false); assert.equal(outOfCredits(429, ""), false); assert.equal(outOfCredits(401, "invalid credit token"), false); assert.equal(outOfCredits(400, "Model id : x , has no provider supported"), false);
  for (const [s, m] of [[429, "You have exceeded your current quota"], [403, "魔粒不足"], [400, "Insufficient magicubes"], [402, ""], [429, "daily usage reached"]]) { assert.equal(outOfCredits(s, m), true, m); assert.equal(classify(s, m), "limited", m); }
  assert.equal(classify(429, busy), "limited"); assert.equal(classify(403, "forbidden"), "token");
  const told = [], S = { t: 1e6 }, left = ["a"], q = new Queue({ jobs: [], pace: {}, ai: { book: { usable: () => left, fail: () => {} }, pollImage: async () => ({ failed: true, error: "魔粒不足", broke: true }) }, limited: (e, k) => told.push([!!e.broke, k]), notify: () => {}, persist: () => {}, changed: () => {} });
  q.now = () => S.t; const job = (kind, o) => ({ id: "x", kind, tries: 0, nextAt: 0, ...o }), lim = (broke) => new AIError("limited", "x", broke);
  let j = job("image"); q.failed(j, lim(false)); assert.deepEqual(told, []); assert.equal(j.nextAt, S.t + 60e3);
  q.failed(j, lim(true)); assert.deepEqual(told, [[true, "image"]]); assert.equal(j.nextAt, S.t + 30 * 60e3); left.length = 0; q.failed(j, lim(false)); assert.deepEqual(told[1], [false, "image"]); q.failed(job("analyze"), lim(false)); assert.deepEqual(told[2], [false, "analyze"]);
  j = job("image", { taskId: "t", prompt: "p" }); await assert.rejects(q.image(j, { images: [], text: "x" }), (e) => e.kind === "limited" && e.broke); assert.equal(j.taskId, undefined); assert.equal(j.fails, undefined);
  const d = { chat: [], image: [], records: { a: { state: "limited", until: 9e15 }, b: { state: "temp", until: 9e15 } } }; new ModelBook(d).unlimit(); assert.equal(d.records.a.until, 0); assert.equal(d.records.b.until, 9e15);
});

test("智能填充总开关：关掉后不排队、不调用；打开后原来没做完的接着做", async () => {
  const set = { smart: true }; let calls = 0;
  const q = new Queue({ jobs: [], pace: {}, settings: () => set, getEntry: async () => { calls++; return null; }, persist: () => {}, changed: () => {}, notify: () => {}, mergeNote: async () => { calls++; } });
  q.add({ id: "a", kind: "analyze" }); set.smart = false; q.add({ id: "b", kind: "analyze" }); q.add({ id: "b", kind: "image" }); q.add({ id: "n", kind: "merge" });
  assert.deepEqual(q.h.jobs.map((j) => j.id), ["a", "n"]); await q.tick(); assert.equal(calls, 0);
  set.smart = true; await q.tick(); assert.equal(calls, 2);
});

test("测试魔搭：好用返回空；token 错马上停；没魔粒说得清；一个模型不行换下一个", async () => {
  const run = async (answers) => {
    const book = new ModelBook({}), log = [], ai = new ModelScope({ book, token: () => "T", timeout: 200, request: async (r) => { if (/models$/.test(r.url)) return { status: 200, text: JSON.stringify({ data: [{ id: "deepseek-ai/DeepSeek-V3" }, { id: "Qwen/Qwen3-8B" }, { id: "Qwen/Qwen3-32B" }, { id: "Qwen/Qwen3-14B" }, { id: "Qwen/Qwen3-4B" }] }) }; log.push(r); const x = answers[Math.min(log.length, answers.length) - 1]; if (x === "断") throw new Error("断网"); return { status: x[0], text: JSON.stringify(x[1]) }; } });
    const e = await ai.test(); return [e && e.kind, !!e?.broke, log.length];
  };
  const good = [200, { choices: [{ message: { content: "好" } }] }], err = (s, m) => [s, { error: { message: m } }];
  assert.deepEqual(await run([good]), [null, false, 1]); assert.deepEqual(await run([err(500, "x"), good]), [null, false, 2]);
  assert.deepEqual(await run([err(401, "Authentication failed")]), ["token", false, 1]); assert.deepEqual(await run(["断"]), ["network", false, 1]);
  assert.deepEqual(await run([err(402, "no credits")]), ["limited", true, 1]); assert.deepEqual(await run([err(429, "Too many requests")]), ["limited", false, 3]);
});
test("天气按地点挑气象站：同名的不认错，没有自己的站就用附近的，山顶的不用", () => {
  const list = [["57494", "武汉", "中国", 1, 30.6, 114.05], ["57491", "黄陂", "中国", 3, 30.87, 114.37], ["54324", "朝阳", "中国", 2, 41.55, 120.43], ["54433", "朝阳", "中国", 3, 39.95, 116.5], ["58531", "屯溪", "中国", 2, 29.72, 118.28], ["58437", "黄山", "中国", 3, 30.13, 118.15]];
  const at = (p) => pickStation(list, findArea(p));
  assert.equal(at("武汉"), "57494"); assert.equal(at("武汉 洪山区"), "57494"); assert.equal(at("武汉 黄陂区"), "57491");
  assert.equal(at("朝阳"), "54324"); assert.equal(at("北京 朝阳区"), "54433"); assert.equal(at("黄山"), "58531"); assert.equal(at("拉萨"), null);
});
test("气象局的天气：白天晚上各用各的，日子对不上或数不对就不用", () => {
  const d = { now: { temperature: -0.4 }, daily: [{ date: "2026/12/28", high: -1, low: -5, dayText: "晴", nightText: "多云" }] };
  assert.deepEqual(readCma(d, new Date(2026, 11, 28, 9)), { text: "晴", temp: 0, high: 0, low: -5 });
  assert.equal(readCma(d, new Date(2026, 11, 28, 21)).text, "多云");
  assert.equal(readCma(d, new Date(2026, 11, 29, 9)), null);
  assert.equal(readCma({ ...d, now: { temperature: 9999 } }, new Date(2026, 11, 28, 9)), null); assert.equal(readCma({}, new Date()), null);
});
