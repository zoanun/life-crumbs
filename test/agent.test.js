import test from "node:test";
import assert from "node:assert/strict";
import { honest, runAgent } from "../src/agent.js";
import { addTodo, blank } from "../src/todos.js";
import { any, baidu, fit72, likeOfficial, lookUp, pageText, readPage, webSearch } from "../src/search.js";
import { parseAnalysis } from "../src/ai.js";
import { fromWeb, leftOut, noMarks, noteItems, putRecord, splitNote, joinNote, applyMerge, dropFix, isKin, kinOf, properName, namedKind, planText, polished } from "../src/notes.js";
import { unionMerge } from "../src/git.js";
import { Queue } from "../src/queue.js";
import * as F from "../src/format.js";

const NOW = new Date(2026, 11, 25, 10), call = (name, a, id = name) => ({ id, type: "function", function: { name, arguments: typeof a === "string" ? a : JSON.stringify(a) } });
// 按顺序回放魔搭的回答，记下每次发过去的内容
const play = (...turns) => { const sent = []; return { sent, ask: async (m) => { sent.push(structuredClone(m)); const t = turns.shift(); return { role: "assistant", content: typeof t === "string" ? t : "", tool_calls: Array.isArray(t) ? t : undefined }; } }; };
const page = { title: "Obsidian", site: "obsidian.md", url: "https://obsidian.md/", text: "Obsidian 是闭源笔记软件，2020年发布，使用 Markdown。又名黑曜石笔记" };
const go = (o) => runAgent({ now: NOW, source: "日志/a#^log-1", search: async () => ({ list: [page], why: "" }), ...o });
const todos = [blank({ id: "td-1", text: "写周报" }), blank({ id: "td-2", text: "写月报" })];

test("查资料：先查再存，编的数字去掉，附上来源；没查就存不让过", async () => {
  const p = play([call("save_note", { kind: "物品", title: "Obsidian", facts: ["瞎编"], used: [1], whole: true })], [call("search_web", { query: "obsidian" })], [call("save_note", { kind: "物品", title: "Obsidian", aliases: ["黑曜石笔记", "没提过"], facts: ["闭源笔记软件", "2020年发布", "有 500 万用户"], used: [1, 9], whole: true })]);
  const r = await go({ text: "帮我智能填充资料，内容是obsidian", want: ["fill"], ask: p.ask });
  assert.equal(r.note.title, "Obsidian"); assert.deepEqual(r.note.aliases, ["黑曜石笔记"]); assert.ok(r.whole); assert.equal(p.sent.length, 3);
  assert.equal(r.note.text, "- 闭源笔记软件\u2063\n- 2020年发布\u2063\n- 来源：[Obsidian](https://obsidian.md/)");
  assert.ok(honest("卖了1,000台", "共 1000 台") && !honest("卖了 20 台", "共 1000 台"));
});
test("查资料：搜索词已经有了，就先搜好打包成 JSON，只问魔搭一次；搜索用不了一次都不问", async () => {
  const p = play([call("save_note", { kind: "物品", title: "Obsidian", facts: ["2020年发布"], used: [1], whole: true })]), q = [];
  const r = await go({ text: "帮我填obsidian", want: ["fill"], find: "Obsidian 笔记软件", ask: p.ask, search: async (x, first) => { q.push(x, first); return { list: [{ ...page, official: 2, read: true }, { ...page, url: "https://a.cn/", text: "长".repeat(30000) }], why: "" }; } });
  assert.equal(p.sent.length, 1); assert.deepEqual(q, ["Obsidian 笔记软件", true]); assert.match(r.note.text, /2020年/);
  const j = JSON.parse(p.sent[0].at(-1).content.split("\n").slice(1).join("\n")); assert.equal(j[0].编号, 1); assert.ok(j[0].可能是官网 && j[0].正文); assert.ok(j[1].摘要.length < 24001);
  const none = play(); assert.equal((await go({ text: "查", want: ["fill"], find: "甲", ask: none.ask, search: async () => { throw new Error("次数用完"); } })).sorry, "次数用完"); assert.equal(none.sent.length, 0);
  assert.equal(parseAnalysis('{"moods":["平静"],"act":["fill"],"find":" 苏轼  生平 "}', "x").find, "苏轼 生平");
});
test("查资料：查不到、连不上、一直不用工具，都说清楚，不会没完没了", async () => {
  assert.equal((await go({ text: "查一下甲", want: ["fill"], ...play([call("search_web", { query: "甲" })], [call("not_found", { reason: "没有可靠内容" })]) })).sorry, "没有可靠内容");
  const dead = play([call("search_web", { query: "甲" })], "不该再问"); await go({ text: "查一下甲", want: ["fill"], ask: dead.ask, search: async () => { throw new Error("次数用完"); } }); assert.equal(dead.sent.length, 1);
  const off = await go({ text: "查一下甲", want: ["fill"], search: async () => { throw new Error("连不上搜索服务"); }, ...play([call("search_web", { query: "甲" })], "我来说说……", "还是我来说……") }); assert.equal(off.note, null); assert.equal(off.sorry, "连不上搜索服务");
  const p = play(...Array.from({ length: 20 }, () => [call("search_web", { query: "甲" })])); let n = 0; await go({ text: "查一下甲", want: ["fill"], ask: p.ask, search: async () => { n++; return { list: [page], why: "" }; } }); assert.equal(p.sent.length, 6); assert.equal(n, 4);
});
test("待办：新建带子任务和时间，记下来自哪条日志；一轮做完就不再多问", async () => {
  const p = play([call("add_todo", { quote: "下周一交报告", text: "交报告", due: "2026-12-28", children: [{ text: "列提纲" }, { text: "写正文", due: "乱写" }] })]);
  const r = await go({ text: "下周一交报告，先列提纲再写正文", want: ["todo"], ask: p.ask }), l = r.ops.reduce((x, op) => op(x, NOW), []);
  assert.equal(p.sent.length, 1); assert.deepEqual(l.map((t) => [t.text, t.due, t.source]), [["交报告", "2026-12-28", "日志/a#^log-1"], ["列提纲", "", "日志/a#^log-1"], ["写正文", "", "日志/a#^log-1"]]); assert.equal(l[1].parent, l[0].id);
});
test("待办：加到已有的下面、改状态、改时间；原文没说的、编号不对的、重复的都不做", async () => {
  const run = async (text, c) => { const r = await go({ text, todos, want: ["todo"], ...play([c], "无") }); return { r, l: r.ops.reduce((x, op) => op(x, NOW), todos) }; };
  assert.equal((await run("周报还要补上数据", call("add_todo", { quote: "补上数据", text: "补数据", parent_id: "td-1" }))).l[2].parent, "td-1");
  assert.equal((await run("周报写完了", call("set_todo", { quote: "周报写完了", id: "td-1", status: "done" }))).l[0].status, "done");
  assert.equal((await run("月报改到周日", call("edit_todo", { quote: "月报改到周日", id: "td-2", due: "2026-12-27" }))).l[1].due, "2026-12-27");
  for (const c of [call("add_todo", { quote: "明天去爬山", text: "爬山" }), call("set_todo", { quote: "周报写完了", id: "td-9", status: "done" }), call("add_todo", { quote: "写周报", text: "写周报。" }), call("search_web", { query: "x" }), call("add_todo", "{坏的")]) assert.equal((await run("周报写完了，写周报真累", c)).r.ops.length, 0);
});
test("待办：循环的只是这次不做，就跳过；不是循环的不能跳过", async () => {
  const list = [blank({ id: "td-1", text: "跑步", plan: "2026-12-25", repeat: { every: 1, unit: "day" } }), blank({ id: "td-2", text: "写月报" })], run = (id) => go({ text: "今天不跑步了", todos: list, want: ["todo"], ...play([call("set_todo", { quote: "今天不跑步了", id, status: "skip" })], "无") });
  const l = (await run("td-1")).ops.reduce((x, op) => op(x, NOW), list); assert.deepEqual(l.map((t) => [t.status, t.plan]), [["todo", "2026-12-26"], ["todo", ""], ["dropped", "2026-12-25"]]); assert.equal((await run("td-2")).ops.length, 0);
});
test("待办：分不清是哪条就让用户选，不自己猜", async () => {
  const r = await go({ text: "报告写完了", todos, want: ["todo"], ...play([call("ask_which", { quote: "报告写完了", ids: ["td-1", "td-2", "td-x"], status: "done" })]) });
  assert.equal(r.ops.length, 0); assert.deepEqual(r.asks, [{ quote: "报告写完了", ids: ["td-1", "td-2"], status: "done" }]);
});
test("排队：说了待办的日志不搬走；要查资料的不配图；同一条只处理一次；关了开关不处理", async () => {
  const run = async (act, set = {}, can = true, note = { kind: "概念", title: "甲" }) => {
    const did = [], jobs = [], h = { jobs, imageDays: {}, pace: {}, tags: () => [], settings: () => ({ autoImage: true, maxImages: 3, autoNote: true, autoTodo: true, ...set }), persist: async () => {}, changed() {}, notify() {}, getEntry: async () => F.blankEntry({ id: "log-1", text: "甲" }), applyAnalysis: async () => did.push("mood"), toNote: async () => { did.push("note"); return true; }, canAct: () => can, runAgent: async (j) => did.push(j.want.join()), ai: { analyze: async () => ({ act, note, prompt: "一只猫" }) } };
    const q = new Queue(h, () => 1e9); q.add({ id: "log-1", day: "2026-12-25", kind: "analyze", act: true }); await q.run("analyze"); await q.run("agent"); return [did.join(), jobs.map((j) => j.kind).join()];
  };
  assert.deepEqual(await run(["todo"]), ["mood,todo", "image"]); assert.deepEqual(await run(["fill"]), ["mood,fill", ""]);
  assert.deepEqual(await run([]), ["note", ""]); assert.deepEqual(await run(["todo"], { autoTodo: false }), ["note", ""]); assert.deepEqual(await run(["fill"], {}, false, null), ["mood", "image"]);
  assert.deepEqual(parseAnalysis('{"moods":["平静"],"act":["todo","删库"]}', "x").act, ["todo"]);
});
test("搜索：百度的结果和各种出错；不好用时换 AnySearch 并说明，不用维基百科", async () => {
  const say = (status, j) => async () => ({ status, text: JSON.stringify(j) });
  assert.deepEqual(await baidu("甲", say(200, { references: [{ title: "<b>甲</b>", url: "https://a.cn", content: "内容", website: "某站" }, { title: "坏", url: "javascript:1", content: "x" }] }), "k"), [{ title: "甲", site: "某站", url: "https://a.cn", text: "内容" }]);
  await assert.rejects(baidu("甲", say(429, { code: "QUOTA_USER_DAILY_FREE" }), "k"), /次数用完/); await assert.rejects(baidu("甲", say(401, { code: 216003 }), "k"), /密钥不对/);
  assert.equal(fit72("汉".repeat(50)).length, 36);
  const hits = { data: { results: [{ title: "旧", url: "https://zh.wikipedia.org/wiki/a", content: "x" }, { title: "内网", url: "http://192.168.1.1/", content: "x" }, { title: "Obsidian", url: "https://obsidian.md/", content: "软件" }] } };
  const w = await webSearch("obsidian", { engine: "baidu", keys: {}, request: say(200, hits) }); assert.match(w.why, /没有填/); assert.deepEqual(w.list.map((x) => x.url), ["https://obsidian.md/"]);
  await assert.rejects(any("甲", say(429, {})), /频繁/); await assert.rejects(any("甲", say(402, {})), /填上免费密钥/); await assert.rejects(any("甲", say(402, {}), "k"), /明早/); await assert.rejects(any("甲", say(403, {}), "k"), /密钥不对/);
  const swap = await webSearch("甲", { engine: "any", keys: { baidu: "k" }, request: async ({ url }) => (url.includes("anysearch") ? { status: 402, text: "{}" } : { status: 200, text: JSON.stringify({ references: [{ title: "甲", url: "https://a.cn", content: "内容" }] }) }) }); assert.equal(swap.list[0].url, "https://a.cn"); assert.match(swap.why, /次数用完/);
  await assert.rejects(webSearch("甲", { engine: "any", request: say(402, {}) }), /次数用完/);
  let sent; await any("甲", async (x) => { sent = x.headers; return { status: 200, text: JSON.stringify(hits) }; }, "k"); assert.equal(sent.Authorization, "Bearer k"); await assert.rejects(any("甲", async () => { throw new Error("x"); }), /连不上/);
});
test("查资料：官网排最前并读正文，读不到就留摘要；以后几次不再专门找官网", async () => {
  const asked = [], opened = [], r = (o) => ({ title: "", content: "摘要", ...o });
  const request = async ({ url, body }) => {
    if (body) { const { query } = JSON.parse(body); asked.push(query); return { status: 200, text: JSON.stringify({ data: { results: /官网/.test(query) ? [r({ title: "黑曜石官网", url: "https://obsidianso.com/" }), r({ title: "Obsidian", url: "https://obsidian.md/" })] : [r({ title: "知乎", url: "https://www.zhihu.com/1" }), r({ title: "介绍", url: "https://a.cn/1" })] } }) }; }
    opened.push(url); return url.includes("obsidian.md") ? { status: 200, type: "text/html", text: `<main><p>${"笔记软件。".repeat(30)}</p></main>` } : { status: 403, text: "" };
  };
  const a = await lookUp("Obsidian 官网", { request }); assert.deepEqual(asked, ["Obsidian 官网", "Obsidian"]);
  assert.deepEqual(a.list.map((x) => x.url), ["https://obsidian.md/", "https://obsidianso.com/", "https://www.zhihu.com/1", "https://a.cn/1"]); assert.match(a.list[0].text, /笔记软件/); assert.equal(a.list[3].text, "摘要"); assert.ok(!opened.some((u) => u.includes("zhihu")));
  const same = "同样的内容".repeat(20), twice = await lookUp("甲", { request: async ({ body }) => (body ? { status: 200, text: JSON.stringify({ data: { results: [r({ url: "https://b.cn/", content: same }), r({ url: "https://s1.b.cn/", content: same })] } }) } : { status: 403, text: "" }) }); assert.deepEqual(twice.list.map((x) => x.url), ["https://b.cn/"]);
  asked.length = 0; await lookUp("Obsidian", { request, official: false }); assert.deepEqual(asked, ["Obsidian"]);
  assert.equal(likeOfficial({ title: "苏轼官网", url: "https://www.zhihu.com/2", text: "" }, "苏轼"), 0);
});
test("读网页：只留正文；验证页、文件、内网地址都不要", async () => {
  const t = pageText('<head><title>x</title><meta name="description" content="一句&amp;介绍"></head><nav>菜单</nav><script>坏()</script><div>第一段&#39;s</div><p>第二段</p><p>第二段</p><footer>版权</footer>'); assert.equal(t, "一句&介绍\n第一段's\n第二段");
  const say = (x) => async () => ({ status: 200, type: "text/html", text: "", ...x }), long = "正文".repeat(60);
  assert.equal(await readPage("https://a.cn", say({ text: long })), long); assert.equal(await readPage("https://a.cn", say({ text: "安全验证" + long })), ""); assert.equal(await readPage("https://a.cn", say({ type: "application/pdf", text: long })), "");
  for (const u of ["http://127.0.0.1/", "http://localhost/", "http://nas.local/", "file:///c:/a", "http://[::1]/"]) assert.equal(await readPage(u, say({ text: long })), "");
});
test("查资料：可以再打开一条材料读正文，数字以读到的为准", async () => {
  const p = play([call("search_web", { query: "obsidian" })], [call("read_page", { n: 1 }), call("read_page", { n: 7 }, "b")], [call("save_note", { kind: "物品", title: "Obsidian", facts: ["支持 5 个平台"], used: [1], whole: true })]), first = [];
  const r = await go({ text: "查一下obsidian", want: ["fill"], ask: p.ask, search: async (q, f) => { first.push(f); return { list: [{ ...page }], why: "" }; }, read: async () => "支持 5 个平台" });
  assert.match(r.note.text, /5 个平台/); assert.deepEqual(first, [true]); assert.match(p.sent[2].at(-1).content, /没有这个编号/);
});
test("正文里的图片：夹在中间的留在原处，末尾的照旧；存了再读不变，也不会当成搜索内容", () => {
  const a = "![[日志/2026/附件/1.webp]]", b = "![[日志/2026/附件/2.webp]]", text = `早上\n${a}\n晚上`, c = F.splitTail(`${text}\n${b}\n`);
  assert.equal(c.text, text); assert.deepEqual(c.images, ["日志/2026/附件/2.webp"]);
  const s = F.appendEntry("", F.blankEntry({ id: "log-20261225-100000", time: "10:00", ...c })), [e] = F.parseDay(s);
  assert.equal(e.text, text); assert.deepEqual(e.images, c.images); assert.ok(s.includes(`\n${a}\n`)); assert.deepEqual(F.picsIn(e.text), ["日志/2026/附件/1.webp"]); assert.equal(F.dropPics(e.text), "早上\n晚上");
  assert.ok(!F.matches(e, ["附件"])); assert.deepEqual(F.splitTail(a), { text: "", images: ["日志/2026/附件/1.webp"] });
});
test("存资料前整理成书面语：多了数字、丢了网址、删太多的都不用，照原话存", () => {
  assert.equal(polished("小林属龙。", "小林属兔，哦不对，属龙哈"), "小林属龙。"); assert.equal(polished("生于1990年", "小林属兔"), ""); assert.equal(polished("官网可查", "看 https://a.cn/x 就行"), "");
  assert.equal(polished("看 https://b.cn", "看官网"), ""); assert.equal(polished("短", "很长的话".repeat(30)), ""); assert.equal(polished("甲", "| a | b |"), ""); assert.equal(polished(null, "甲"), "");
  const a = (text) => parseAnalysis(JSON.stringify({ moods: ["平静"], note: { kind: "人物", title: "小林", text } }), "小林属兔，哦不对，属龙哈").note; assert.equal(a("小林属龙。").clean, "小林属龙。"); assert.equal(a("小林 30 岁").clean, undefined);
});
test("称呼和真名都写了：用真名当名称，称呼当别名", () => {
  const t = "我妈妈林秀今年6月查出高血压，不知道怎么办";
  assert.deepEqual(properName(t, ["妈妈", "林秀"]), { title: "林秀", aliases: ["妈妈"] });
  assert.deepEqual(properName("今天陪妈妈和林秀吃饭", ["妈妈", "林秀"]), { title: "妈妈", aliases: [] });
  assert.deepEqual(properName("我爸爸林山和妈妈都来了", ["妈妈", "林山"]), { title: "妈妈", aliases: [] });
  assert.deepEqual(properName("没提到人", []), { title: "", aliases: [] });
  const n = parseAnalysis('{"moods":["焦虑"],"people":["妈妈","林秀"],"note":{"kind":"人物","title":"妈妈","aliases":["林秀"],"text":""}}', t).note;
  assert.deepEqual([n.title, n.aliases], ["林秀", ["妈妈"]]);
});
test("家人的称呼当别名：我姐姐是谁、谁是我姐都认；别人的家人、同学同事不算", () => {
  for (const x of ["我姐姐是林雪", "林雪是我姐", "我姐林雪，属兔", "嗯，我的姐姐叫林雪", "我姐姐的名字叫林雪"]) assert.equal(kinOf(x, "林雪"), "姐姐", x);
  assert.equal(kinOf("我二姐是林雪", "林雪"), "二姐"); assert.equal(kinOf("林雪是我妈", "林雪"), "妈妈");
  for (const x of ["小王的姐姐是林雪", "林雪是我大学同学", "林雪是我姐姐的同事", "今天和姐姐去找林雪"]) assert.equal(kinOf(x, "林雪"), "", x);
  assert.ok(isKin("姐姐") && isKin("大哥") && !isKin("小林"));
  const n = parseAnalysis('{"moods":["平静"],"note":{"kind":"人物","title":"林雪","aliases":[],"text":"林雪是我的姐姐。"}}', "我姐姐是林雪").note; assert.deepEqual([n.title, n.aliases, n.clean], ["林雪", ["姐姐"], "林雪是我的姐姐。"]);
});
test("首页摆图：每张只出现一次，用户放的图不挪位置；上面只放配图、单独发的图和正文开头的图", () => {
  const D = "日志/2026/附件/20261225-1203", a = D + "03-p.webp", b = D + "17-p-2.webp", c = D + "19-p.webp", ai = D + "18-ai.webp", old = D + "18-p2.webp", m = (p) => `![[${p}]]`, E = (text, images = []) => F.blankEntry({ text, images }), L = (...x) => { const r = F.layout(...x); return [r.top, r.text]; };
  assert.deepEqual(L(E("哈")), [[], "哈"]); assert.deepEqual(L(E("哈", [ai])), [[ai], "哈"]); assert.deepEqual(L(E("", [b, a])), [[b, a], ""]); assert.deepEqual(L(E("哈", [old])), [[old], "哈"]);
  assert.deepEqual(L(E("哈", [a, b])), [[], `哈\n${m(a)}\n${m(b)}`]); assert.deepEqual(L(E(`哈\n${m(a)}\n哥`, [b])), [[], `哈\n${m(a)}\n哥\n${m(b)}`]);
  assert.deepEqual(L(E(`${m(a)}\n${m(b)}\n哈`, [c])), [[a, b], `哈\n${m(c)}`]); assert.deepEqual(L(E(`${m(a)}\n哈`), () => false), [[], `${m(a)}\n哈`]);
  assert.deepEqual(L(E(`${m(a)}\n哈`, [b, ai])), [[ai], `${m(a)}\n哈\n${m(b)}`]); assert.deepEqual(F.splitTail(F.fullText(E(`哈\n${m(a)}\n哥`, [b]))), { text: `哈\n${m(a)}\n哥`, images: [b] });
});
test("自动配图：去掉开头的空白再看，图在最前面就不配，在中间或最后就配；同一行有字的图也算用到了", async () => {
  const D = "日志/2026/附件/20261225-1203", a = D + "03-p.webp", b = D + "17-p.webp", m = (p) => `![[${p}]]`, E = (text, images = []) => F.blankEntry({ id: "log-1", text, images });
  for (const x of [`${m(a)}\n哈`, `  ${m(a)}\n哈`, `\n\n\u3000 ${m(a)}\n哈`, `\u200b\n${m(a)}哈`, `\ufeff${m(a)}\n\n${m(b)}\n哈`]) assert.equal(F.bare(E(x)), false, JSON.stringify(x));
  for (const e of [E("哈"), E("哈", [a]), E(`哈\n${m(a)}\n哥`, [b]), E(`。${m(a)}`)]) assert.equal(F.bare(e), true, e.text);
  assert.equal(F.bare(E("", [a])), false); assert.equal(F.bare(E("哈", [D + "18-ai.webp"])), false); assert.deepEqual(F.layout(E(`\n ${m(a)} 哈`)), { top: [a], text: "哈" });
  assert.deepEqual(F.picsIn(`看${m(a)}这个 ![[x.pdf]]`), [a]); assert.equal(F.dropPics(`看${m(a)}这个\n${m(b)}`), "看这个");
  const run = async (entry) => { const jobs = [], h = { jobs, imageDays: {}, pace: {}, tags: () => [], settings: () => ({ autoImage: true, maxImages: 3 }), persist: async () => {}, changed() {}, notify() {}, getEntry: async () => entry, applyAnalysis: async () => {}, ai: { analyze: async () => ({ act: [], note: null, prompt: "一只猫" }) } }, q = new Queue(h, () => 1e9); q.add({ id: "log-1", day: "2026-12-25", kind: "analyze" }); await q.run("analyze"); return jobs.map((j) => j.kind).join(); };
  assert.equal(await run(E(`哈\n${m(a)}\n哥`, [b])), "image"); assert.equal(await run(E(` \n${m(a)}\n哈`)), ""); assert.equal(await run(E("", [a])), "");
});
const cats = [{ id: "资料/物品/团团.md", kind: "物品", title: "团团", aliases: [], body: "团团是一只橘猫" }, { id: "资料/人物/团团.md", kind: "人物", title: "团团", aliases: [], body: "团团是我的宠物" }, { id: "资料/人物/小林.md", kind: "人物", title: "小林", aliases: ["阿林"], body: "属兔" }];
test("整理资料：合并、换分类、改名、加别名都先列成打算；只看原文提到的，没提到的不给看也不能动", async () => {
  const run = async (text, a) => { const p = play([call("tidy_notes", { quote: text.slice(0, 6), ...a })], "无"), r = await go({ text, notes: cats, want: ["sort"], ask: p.ask }); return { r, sent: p.sent }; };
  const say = "呼叫智能填充，你合并一下物品里的团团和人物里的团团", m = await run(say, { ids: ["n1", "n2"], kind: "宠物", title: "团团" });
  assert.deepEqual(m.r.plans, [{ ids: [cats[0].id, cats[1].id], kind: "宠物", title: "团团", aliases: [], whole: false }]); assert.equal(m.sent.length, 1); assert.match(m.sent[0][0].content, /橘猫/); assert.ok(!m.sent[0][0].content.includes("属兔"));
  assert.deepEqual((await run("把小林改名叫林雪，也叫雪儿", { ids: ["n1"], kind: "人物", title: "林雪", aliases: ["雪儿", "编的"] })).r.plans[0], { ids: [cats[2].id], kind: "人物", title: "林雪", aliases: ["雪儿"], whole: false });
  for (const a of [{ ids: ["n9"], kind: "宠物", title: "团团" }, { ids: ["n1"], kind: "宠物", title: "编的名字" }, { ids: ["n1"], kind: "人物", title: "团团" }, { ids: ["n1"], kind: "物品", title: "团团" }, { quote: "没说过的话", ids: ["n1"], kind: "宠物", title: "团团" }]) { const { r } = await run("团团是宠物，不是物品", a); assert.equal(r.plans.length, 0); assert.ok(r.missed); }
  const none = play(); assert.equal((await go({ text: "合并甲和乙", notes: cats, want: ["sort"], ask: none.ask })).missed, "没看出说的是哪一份，把资料的名称写上再说一次"); assert.equal(none.sent.length, 0);
});
test("整理资料：分析时认得出来，不另存资料；光喊智能填充不去查；问用户的话说得清楚", () => {
  const act = (o) => parseAnalysis(JSON.stringify({ moods: ["平静"], ...o }), "x").act;
  assert.deepEqual(act({ act: ["fill", "sort"], find: "" }), ["sort"]); assert.deepEqual(act({ act: ["sort", "fill"], find: "苏轼" }), ["fill", "sort"]);
  assert.match(planText({ ids: [cats[0].id, cats[1].id], kind: "宠物", title: "团团" }).title, /物品\/团团、人物\/团团 并成一份/);
  assert.match(planText({ ids: [cats[2].id], kind: "人物", title: "林雪", aliases: ["雪儿"] }).text, /^改名为“林雪”.*别名“雪儿”/); assert.match(planText({ ids: [cats[0].id], kind: "宠物", title: "团团" }).text, /从“物品”挪到“宠物”/);
});
test("待办：几件独立的事分开建，硬凑的总的那条不要；真有大事的还是子任务", async () => {
  const run = async (text, a, had = []) => { const r = await go({ text, todos: had, want: ["todo"], ...play([call("add_todo", { quote: text.slice(0, 4), ...a })], "无") }); return r.ops.reduce((x, op) => op(x, NOW), had).map((t) => [t.text, t.note, t.plan, t.parent ? "子" : ""]); };
  const kids = ["取团购", "取快递", "买豆腐", "买豆腐乳"].map((text) => ({ text })), text = "取团购是巧克力，然后再取快递，再买豆腐，再买豆腐乳";
  assert.deepEqual(await run(text, { text: "取团购、取快递，买豆腐、豆腐乳", note: "巧克力", plan: "2026-12-25", children: kids }), [["取团购", "巧克力", "2026-12-25", ""], ["取快递", "", "2026-12-25", ""], ["买豆腐", "", "2026-12-25", ""], ["买豆腐乳", "", "2026-12-25", ""]]);
  assert.deepEqual((await run(text, { text: "取团购、取快递", children: kids.slice(0, 2) }, [blank({ id: "td-1", text: "取快递" })])).map((x) => x[0]), ["取快递", "取团购"]);
  assert.deepEqual((await run("准备搬家，打包、叫车", { text: "准备搬家", children: [{ text: "打包" }, { text: "叫车" }] })).map((x) => x[3]), ["", "子", "子"]);
});
test("合并后按时间排好；有没编号的就不动；已经排好的一个字不改", () => {
  const e = (t, id) => `## ${t}\n${t}的事\n心情:: 平静\n^log-20261225-${id}`, head = "---\n日期: 2026-12-25\n---", bad = `${head}\n\n${e("12:41", "124100")}\n\n${e("17:15", "171500")}\n${e("14:11", "141100")}\n`;
  assert.equal(F.sortDay(bad), `${head}\n\n${e("12:41", "124100")}\n\n${e("14:11", "141100")}\n\n${e("17:15", "171500")}\n`); assert.equal(F.sortDay(F.sortDay(bad)), F.sortDay(bad));
  const own = `${bad}\n## 09:00\n自己写的\n`; assert.equal(F.sortDay(own), own);
  const m = unionMerge(() => true)({ contents: [`${head}\n`, `${head}\n\n${e("17:15", "171500")}\n`, `${head}\n\n${e("14:11", "141100")}\n`], path: "2026-12-25.md" }); assert.ok(m.cleanMerge); assert.deepEqual(F.parseDay(m.mergedText).map((x) => x.time), ["14:11", "17:15"]);
});
test("资料：纠正分类的话不写进去，也不会被“旧内容不能丢”补回来；真内容和只剩这一句时都留着", () => {
  const rec = (text) => ({ id: "log-1", day: "2026-12-25", time: "10:00", text, images: [], private: false }), go = (body, facts, kind = "宠物", names = ["团团"]) => applyMerge({ fm: "", body, conflicts: [], records: [rec("新")] }, { facts, conflicts: [] }, { kind, names }).body;
  assert.equal(go("- 团团是我的宠物，不是物体。", ["团团是一只橘猫。", "团团于2020年3月1日出生。"]), "- 团团是一只橘猫。\n- 团团于2020年3月1日出生。"); assert.equal(go("", ["团团是一只橘猫。", "团团是我的宠物，不是物体。"]), "- 团团是一只橘猫。");
  assert.equal(go("", ["团团是我的宠物，不是物体。"]), "- 团团是我的宠物。"); assert.equal(go("", ["团团是猫，不是物品。", "爱晒太阳"]), "- 团团是猫。\n- 爱晒太阳");
  for (const s of ["小林是北京人，不是上海人", "他真不是人", "耳机不是东西太差，是没电了", "小林的宠物是一只狗"]) assert.equal(dropFix(s), s); assert.equal(go("", ["小林的宠物是一只狗", "属兔"], "宠物", ["小林"]), "- 小林的宠物是一只狗\n- 属兔");
});
test("分类：用户点名要的才新建，魔搭自己发明的不要；自己建的文件夹也能用", async () => {
  for (const t of ["把海底捞放到餐厅类", "海底捞归到“餐厅”", "新建一个分类叫餐厅，把海底捞放进去", "海底捞挪到餐厅"]) assert.equal(namedKind(t, "餐厅"), "餐厅", t);
  for (const t of ["海底捞是一家餐厅", "整理一下海底捞", "昨天去餐厅吃了海底捞"]) assert.equal(namedKind(t, "餐厅"), "", t); assert.equal(namedKind("放到附件类", "附件"), "");
  const notes = [{ id: "资料/物品/海底捞.md", kind: "物品", title: "海底捞", aliases: [], body: "火锅" }], run = async (text, kind, kinds) => (await go({ text, notes, kinds, want: ["sort"], ...play([call("tidy_notes", { quote: text.slice(0, 5), ids: ["n1"], kind, title: "海底捞", whole: true })], "无") })).plans.map((p) => [p.kind, p.whole]);
  assert.deepEqual(await run("把海底捞放到餐厅类", "餐厅"), [["餐厅", true]]); assert.deepEqual(await run("海底捞不是物品，换个分类", "美食"), []); assert.deepEqual(await run("海底捞不是物品，换个分类", "美食", ["物品", "美食"]), [["美食", true]]);
  const an = (text, kind, kinds) => parseAnalysis(JSON.stringify({ moods: ["平静"], note: { kind, title: "海底捞" } }), text, [], false, kinds).note;
  assert.equal(an("海底捞是火锅店", "餐厅", ["概念", "餐厅"]).kind, "餐厅"); assert.equal(an("海底捞是火锅店", "餐厅"), null); const n = an("海底捞是火锅店，放到餐厅类", "餐厅"); assert.deepEqual([n.kind, n.newKind], ["概念", "餐厅"]);
  assert.match(planText({ ids: [notes[0].id], kind: "餐厅", title: "海底捞", whole: true }, true).text, /新分类，会一起建好.*从日志里拿掉/);
});
test("整理资料：还办了待办的，日志留着", async () => {
  const text = "把小林改名叫林雪，明天去取快递", r = await go({ text, notes: cats, want: ["sort", "todo"], ...play([call("tidy_notes", { quote: "把小林改名叫林雪", ids: ["n1"], kind: "人物", title: "林雪", whole: true }), call("add_todo", { quote: "明天去取快递", text: "取快递" })]) });
  assert.equal(r.ops.length, 1); assert.equal(r.plans[0].whole, false);
});
test("待办框里说一句话：几件事各带各的时间和重要性，来源是空的；规则换成“都要处理”", async () => {
  const text = "明天下午三点去银行换卡，挺重要的，再买点豆腐", p = play([call("add_todo", { quote: "明天下午三点去银行换卡", text: "去银行换卡", plan: "2026-12-26 15:00", weight: "重要" }, "a"), call("add_todo", { quote: "买点豆腐", text: "买豆腐" }, "b")]);
  const r = await runAgent({ text, want: ["todo"], direct: true, now: NOW, ask: p.ask }), l = r.ops.reduce((x, op) => op(x, NOW), []);
  assert.deepEqual(l.map((t) => [t.text, t.plan, t.weight, t.source]), [["去银行换卡", "2026-12-26 15:00", "重要", ""], ["买豆腐", "", "", ""]]); assert.equal(p.sent.length, 1); assert.match(p.sent[0][0].content, /都要处理/); assert.ok(!p.sent[0][0].content.includes("宁可漏掉"));
  const log = play("无"); await go({ text, want: ["todo"], ask: log.ask }); assert.match(log.sent[0][0].content, /宁可漏掉/);
});
const U = "https://a.cn/x", SRCL = `- 来源：[甲网](${U})`, W = (t) => `- ${fromWeb(t)}`, NR = (text, id = "log-20261229-100000") => ({ id, day: "2026-12-29", time: "10:00", text, images: [], private: false });
test("查资料：用户自己也写了内容，要一起存；漏了就再问一次，还漏就留着日志", async () => {
  const text = "Obsidian我用了3年，每天写日记都靠它。帮我查一下它的资料", a = { kind: "物品", title: "Obsidian", facts: [{ text: "2020年发布", n: 1 }], used: [1], whole: true }, full = { ...a, own: ["Obsidian 我用了3年", "每天写日记都靠 Obsidian"] };
  let p = play([call("search_web", { query: "obsidian" })], [call("save_note", full)]), r = await go({ text, want: ["fill"], ask: p.ask });
  assert.ok(r.whole); assert.equal(r.note.text.split("\n")[0], "- Obsidian 我用了3年"); assert.match(r.note.text, /2020年发布\u2063\n/); assert.equal(p.sent.length, 2);
  p = play([call("search_web", { query: "obsidian" })], [call("save_note", a)], [call("save_note", full)]); r = await go({ text, want: ["fill"], ask: p.ask }); assert.ok(r.whole); assert.match(r.note.text, /用了3年/); assert.match(p.sent[2].at(-1).content, /用了3年/);
  p = play([call("search_web", { query: "obsidian" })], [call("save_note", a)], [call("save_note", a)]); r = await go({ text, want: ["fill"], ask: p.ask }); assert.equal(r.whole, false); assert.ok(r.note);
  p = play([call("search_web", { query: "obsidian" })], [call("save_note", { ...full, own: [...full.own, "Obsidian 是闭源笔记软件", "我用了5年"] })]); r = await go({ text, want: ["fill"], ask: p.ask }); assert.ok(!/闭源|5年/.test(r.note.text)); // 查到的、编的不能算成用户说的
});
test("查资料：只是叫去查的话不算漏，带了内容的才算", () => {
  for (const [t, n] of [["帮我智能填充资料，内容是obsidian", ["Obsidian"]], ["查一下机会成本存到资料", ["机会成本"]], ["帮我补全苏轼的介绍", ["苏轼"]], ["呼叫智能填充，帮我上网查查苏轼，然后存到资料里", ["苏轼"]]]) assert.deepEqual(leftOut(t, [], n), [], t);
  assert.deepEqual(leftOut("老周给我看病十年了，帮我查一下他", [], ["老周"]), ["老周给我看病十年了"]); assert.deepEqual(leftOut("老周给我看病十年了，帮我查一下他", ["老周给我看病十年了"], ["老周"]), []);
});
test("存资料：自己说的先当正文，网上的等合并；拆开再拼回去不变", () => {
  const n = putRecord(splitNote(""), { ...NR(`- 老周给我看病十年了\n${W("1986年毕业")}\n${SRCL}`), images: ["a.webp"] });
  assert.equal(n.body, "- 老周给我看病十年了\n![[a.webp]]"); assert.equal(n.records[0].text, `${W("1986年毕业")}\n${SRCL}`); assert.deepEqual(noteItems(splitNote(joinNote(n))).map((x) => [x.n, x.who, x.text]), [[1, "我说的", "老周给我看病十年了"], [2, "网上", "1986年毕业"]]);
  assert.equal(putRecord(splitNote(""), NR(`${W("1986年毕业")}\n${SRCL}`)).records.length, 0); assert.equal(noMarks(`${W("1986年毕业")}\n${SRCL}`), "- 1986年毕业");
});
test("合并：网上的不冲掉自己说的；说法不同两种都记，写明来源", () => {
  const n = putRecord({ ...splitNote(""), body: "- 老周1985年毕业\n- 老周看病很仔细\n- 老周给我看病十年了" }, NR(`${W("老周1986年毕业于山东医科大学")}\n${W("老周是主任医师")}\n${SRCL}`));
  const good = applyMerge(n, { facts: [{ text: "老周看病很仔细", from: [2] }, { text: "老周给我看病十年了", from: [3] }, { text: "老周毕业于山东医科大学", from: [4] }, { text: "老周是主任医师", from: [5] }], conflicts: [{ what: "毕业时间", old: "1985年", new: "1986年", a: 1, b: 4 }] });
  assert.equal(good.body, `- 老周看病很仔细\n- 老周给我看病十年了\n${W("老周毕业于山东医科大学")}\n${W("老周是主任医师")}\n- 毕业时间有不同说法：我说的是“1985年”；网上查到的是“1986年”（[来源](${U})）\n${SRCL}`); assert.deepEqual(good.conflicts, []); assert.equal(good.records.length, 0);
  // 魔搭只写了网上的、也没报冲突：自己说的由程序补回来
  const bad = applyMerge(n, { facts: [{ text: "老周1986年毕业于山东医科大学", from: [4] }, { text: "老周是主任医师", from: [5] }], conflicts: [] }).body;
  for (const x of ["- 老周1985年毕业\n", "- 老周看病很仔细\n", "- 老周给我看病十年了\n"]) assert.ok(`${bad}\n`.includes(x), x);
  // 硬说是出自我说的那条，数字却换成了网上的，也补回来
  assert.ok(applyMerge(n, { facts: [{ text: "老周1986年毕业", from: [1] }, { text: "老周看病很仔细", from: [2] }, { text: "老周给我看病十年了", from: [3] }], conflicts: [] }).body.includes("- 老周1985年毕业"));
  const twice = applyMerge(putRecord(good, NR("老周养了一只猫", "log-20261229-110000")), { facts: [{ text: "老周养了一只猫", from: [6] }], conflicts: [{ what: "毕业时间", old: "1985年", new: "1986年", a: 5, b: 5 }] }); assert.deepEqual(twice.conflicts, []); assert.ok(twice.body.includes("毕业时间有不同说法"));
  // 再合并一次，两种说法、来源都还在；魔搭没写也补回来
  const again = applyMerge(putRecord(good, NR("老周养了一只猫", "log-20261229-110000")), { facts: [{ text: "老周养了一只猫", from: [6] }], conflicts: [] }).body;
  for (const x of good.body.split("\n")) assert.ok(again.includes(x), x); assert.ok(again.includes("- 老周养了一只猫"));
});
test("合并：先查过、后来自己说的不一样，也是两种都记；都是自己说的才以新的为准；新说的漏了补回来", () => {
  const web = { ...splitNote(""), body: `${W("老周在一院上班")}\n${SRCL}` }, r = applyMerge(putRecord(web, NR("老周在二院上班")), { facts: [], conflicts: [{ what: "单位", old: "一院", new: "二院", a: 1, b: 2 }] });
  assert.match(r.body, /单位有不同说法：我说的是“二院”；网上查到的是“一院”（\[来源\]/);
  const own = applyMerge(putRecord({ ...splitNote(""), body: "- 老周在一院上班" }, NR("老周调到二院了")), { facts: [{ text: "老周在二院上班", from: [2] }], conflicts: [{ what: "单位", old: "一院", new: "二院", a: 1, b: 2 }] });
  assert.equal(own.body, "- 老周在二院上班"); assert.deepEqual(own.conflicts, ["- 2026-12-29 单位：一院 → 二院"]);
  assert.ok(applyMerge(putRecord(web, NR("老周爱钓鱼")), { facts: [{ text: "老周在一院上班", from: [1] }], conflicts: [] }).body.includes("- 老周爱钓鱼"));
  // 以前查的没逐条标来源，不能说成是用户说的
  assert.equal(noteItems({ ...web, body: `- 老周在一院上班\n${SRCL}` })[0].who, "原有");
});

test("来源：平常的内容看不出标记，只有说法不同的才写谁说的；几个网页各对各的；1.1.7 留下的“（网上）”合并后去掉", () => {
  const V = "https://b.cn/y", two = `- ${fromWeb("老周是主任医师")}\n- ${fromWeb("老周1986年毕业", 1)}\n- 来源：[甲网](${U})、[乙网](${V})`;
  assert.deepEqual(noteItems({ ...splitNote(""), body: two }).map((x) => [x.who, x.url]), [["网上", U], ["网上", V]]);
  // 新来的网页排在原有来源后面，记号跟着改
  const n = putRecord({ ...splitNote(""), body: `- 老周1985年毕业\n- 老周在一院上班（[网上](https://c.cn/z)）\n- 来源：[丙网](https://c.cn/z)` }, NR(two));
  const r = applyMerge(n, { facts: [{ text: "老周在一院上班", from: [2] }, { text: "老周是主任医师", from: [3] }], conflicts: [{ what: "毕业时间", old: "1985年", new: "1986年", a: 1, b: 4 }] });
  assert.equal(r.body.replace(/\u2063/g, ""), `- 老周在一院上班\n- 老周是主任医师\n- 毕业时间有不同说法：我说的是“1985年”；网上查到的是“1986年”（[来源](${V})）\n- 来源：[丙网](https://c.cn/z)、[甲网](${U})、[乙网](${V})`);
  assert.deepEqual(noteItems(splitNote(joinNote(r))).map((x) => [x.who, x.url]), [["网上", "https://c.cn/z"], ["网上", U], ["两种说法", V]]);
});
