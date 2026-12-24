import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { getRemote, gitClutter, packOids, parseRemote, setRemote, syncRepo, tidyRepo, unionMerge, testRemote } from "../src/git.js";

// 用真的 git 服务和真的仓库测；文件接口按 Obsidian 的样子模拟
const G = (cwd, ...a) => execFileSync("git", ["-c", "core.quotepath=false", "-c", "core.autocrlf=false", "-c", "user.name=pc", "-c", "user.email=pc@x", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const adapterOf = (root) => { const f = (p) => path.join(root, p), P = fs.promises; return {
  exists: async (p) => fs.existsSync(f(p)), read: (p) => P.readFile(f(p), "utf8"), readBinary: async (p) => { const b = await P.readFile(f(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  write: (p, s) => P.writeFile(f(p), s), writeBinary: (p, b) => { assert.ok(b instanceof ArrayBuffer); return P.writeFile(f(p), Buffer.from(b)); }, append: (p, s) => P.appendFile(f(p), s), remove: (p) => P.unlink(f(p)),
  mkdir: (p) => P.mkdir(f(p), { recursive: true }), rmdir: (p) => P.rmdir(f(p)), stat: async (p) => { try { const s = await P.stat(f(p)); return { type: s.isFile() ? "file" : "folder", size: s.size, ctime: Math.floor(s.ctimeMs), mtime: Math.floor(s.mtimeMs) }; } catch { return null; } },
  list: async (p) => { const d = await P.readdir(f(p), { withFileTypes: true }), q = p === "/" ? "" : p + "/"; return { files: d.filter((x) => x.isFile()).map((x) => q + x.name), folders: d.filter((x) => x.isDirectory()).map((x) => q + x.name) }; },
}; };

function serve(root) {
  const s = http.createServer((q, r) => {
    if (q.headers.authorization !== "Basic " + Buffer.from("me:good").toString("base64")) { r.writeHead(401, { "WWW-Authenticate": "Basic" }); return r.end(); }
    const u = new URL(q.url, "http://x"), c = spawn("git", ["-c", "http.receivepack=true", "http-backend"], { env: { ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: "1", PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method, CONTENT_TYPE: q.headers["content-type"] || "", REMOTE_USER: "me", CONTENT_LENGTH: q.headers["content-length"] || "" } }), out = [];
    q.pipe(c.stdin); c.stdin.on("error", () => {}); c.stdout.on("data", (d) => out.push(d));
    c.on("close", () => { const b = Buffer.concat(out), i = b.indexOf("\r\n\r\n"), h = Object.fromEntries(b.subarray(0, i).toString().split("\r\n").map((l) => l.split(/:\s*/, 2))); const st = parseInt(h.Status) || 200; delete h.Status; r.writeHead(st, h); r.end(b.subarray(i + 4)); });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s)));
}
const request = async ({ url, method, headers, body }) => { const r = await fetch(url, { method, headers, body }); return { status: r.status, headers: Object.fromEntries(r.headers), arrayBuffer: await r.arrayBuffer() }; };

async function world(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ll-git-")), s = await serve(root), bare = path.join(root, "me/notes.git"), pc = path.join(root, "pc"), ph = path.join(root, "phone");
  try {
    fs.mkdirSync(bare, { recursive: true }); G(bare, "init", "--bare", "-b", "main"); G(root, "init", "-b", "main", pc); G(pc, "remote", "add", "origin", bare);
    const W = (d) => (p, c) => { fs.mkdirSync(path.dirname(path.join(d, p)), { recursive: true }); fs.writeFileSync(path.join(d, p), c); };
    const wp = W(pc), wh = W(ph), rd = (d, p) => fs.readFileSync(path.join(d, p), "utf8"), up = (m) => { G(pc, "add", "-A"); G(pc, "commit", "-m", m); G(pc, "push", "origin", "main"); };
    wp(".gitignore", ".obsidian/*\n!.obsidian/plugins/\n.obsidian/plugins/*\n!.obsidian/plugins/life-log/\n.obsidian/plugins/life-log/data.json\n!.obsidian/themes/\n.obsidian/themes/*\n!.obsidian/themes/生活手账/\n.trash/\n"); wp(".gitattributes", "日志/**/*.md merge=union\n");
    wp("日志/2026/2026-12-24.md", "---\n日期: 2026-12-24\n---\n\n## 06:50\n早上\n^log-1\n"); wp("备忘/购物.md", "一\n二\n三\n"); wp("日志/2026/附件/图.webp", Buffer.from([0, 255, 13, 10, 7])); wp("旧的.md", "旧\n"); up("开始");
    G(root, "clone", "-q", bare, ph); G(ph, "remote", "set-url", "origin", `http://127.0.0.1:${s.address().port}/me/notes.git`); G(ph, "config", "user.name", "writer"); G(ph, "config", "user.email", "z@x"); G(ph, "config", "core.filemode", "false"); G(ph, "config", "core.autocrlf", "false");
    const go = (o = {}) => syncRepo({ adapter: adapterOf(ph), request, token: "good", ...o });
    const same = () => { assert.equal(G(ph, "status", "--porcelain"), ""); G(ph, "fsck", "--strict"); assert.equal(G(ph, "rev-parse", "HEAD"), G(bare, "rev-parse", "main")); G(pc, "pull", "-q", "--no-rebase", "origin", "main"); assert.equal(G(ph, "rev-parse", "HEAD^{tree}"), G(pc, "rev-parse", "HEAD^{tree}")); };
    await fn({ pc, ph, bare, wp, wh, rd, up, go, same });
  } finally { s.closeAllConnections(); s.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
}

globalThis.window ??= globalThis; // 源码按 Obsidian 的要求用 window.setTimeout

test("同步：没有改动、只上传、只下载，忽略规则和真 git 一致", { concurrency: true }, () => world(async ({ pc, ph, wp, wh, rd, up, go, same }) => {
  assert.deepEqual(await go(), { sent: 0, got: 0, files: [] }); same();
  wh("日志/2026/2026-12-24.md", rd(ph, "日志/2026/2026-12-24.md") + "\n## 08:00\n手机写的\n^log-2\n"); wh("日志/2026/附件/新图.webp", Buffer.from([1, 0, 200])); fs.unlinkSync(path.join(ph, "旧的.md"));
  wh(".obsidian/app.json", "{}"); wh(".obsidian/plugins/别的/main.js", "x"); wh(".obsidian/plugins/life-log/data.json", "秘密"); wh(".trash/废.md", "x");
  assert.equal((await go()).sent, 3); same();
  wp(".obsidian/plugins/life-log/main.js", "新版"); up("插件新版"); assert.equal((await go()).got, 1); same(); assert.equal(rd(ph, ".obsidian/plugins/life-log/main.js"), "新版"); assert.equal(rd(ph, ".obsidian/plugins/life-log/data.json"), "秘密");
  const f = G(pc, "ls-files"); assert.ok(!/data\.json|app\.json|别的|废|旧的/.test(f)); assert.match(G(ph, "log", "-1", "--skip=1", "--format=%an %s"), /^writer 手机同步 \d{4}-/); assert.match(G(ph, "reflog"), /手机同步/);
  wp("备忘/购物.md", "一\n二\n三\n四\n"); fs.unlinkSync(path.join(pc, "日志/2026/附件/图.webp")); wp("日志/2026/附件/图-2.webp", Buffer.from([0, 9, 13, 10])); up("电脑改");
  { const { files, ...n } = await go(); assert.deepEqual(n, { sent: 0, got: 3 }); assert.ok(files.includes("备忘/购物.md")); } same(); assert.ok(!fs.existsSync(path.join(ph, "日志/2026/附件/图.webp"))); assert.deepEqual([...fs.readFileSync(path.join(ph, "日志/2026/附件/图-2.webp"))], [0, 9, 13, 10]);
}));

test("同步：两边都写了同一天的日志，两边都留下", { concurrency: true }, () => world(async ({ ph, wp, wh, rd, up, go, same }) => {
  const d = "日志/2026/2026-12-24.md", o = rd(ph, d);
  wp(d, o + "\n## 09:00\n电脑写的\n^log-3\n"); wp("备忘/购物.md", "零\n一\n二\n三\n"); up("电脑"); wh(d, o + "\n## 09:01\n手机写的\n^log-4\n"); wh("备忘/购物.md", "一\n二\n三\n四\n");
  await go(); same(); const t = rd(ph, d); for (const x of ["早上", "电脑写的", "手机写的", "^log-3", "^log-4"]) assert.equal(t.split(x).length, 2, x); assert.equal(rd(ph, "备忘/购物.md"), "零\n一\n二\n三\n四\n"); assert.equal(G(ph, "log", "-1", "--format=%P").split(" ").length, 2);
}));

test("同步：别的文件冲突就停下，本机内容和仓库都不动；处理好以后能继续", { concurrency: true }, () => world(async ({ pc, ph, wp, wh, rd, up, go, same }) => {
  wp("备忘/购物.md", "一\n电脑\n三\n"); up("电脑"); wh("备忘/购物.md", "一\n手机\n三\n");
  await assert.rejects(go(), (e) => e.kind === "conflict" && /购物/.test(e.message)); assert.equal(rd(ph, "备忘/购物.md"), "一\n手机\n三\n"); assert.equal(G(ph, "status", "--porcelain"), ""); assert.equal(G(ph, "log", "-1", "--format=%s").slice(0, 4), "手机同步");
  await assert.rejects(go(), (e) => e.kind === "conflict"); assert.equal(rd(ph, "备忘/购物.md"), "一\n手机\n三\n");
  wp("备忘/购物.md", "一\n手机\n三\n"); up("电脑让步"); await go(); same();
}));

test("同步：拉取途中本机又写了东西，不会被盖掉", { concurrency: true }, () => world(async ({ ph, wp, wh, rd, up, go, same }) => {
  const d = "日志/2026/2026-12-24.md", o = rd(ph, d); wp(d, o + "\n## 09:00\n电脑写的\n^log-3\n"); up("电脑");
  let n = 0; await go({ request: async (q) => { const r = await request(q); if (/upload-pack$/.test(q.url) && q.method === "POST" && !n++) wh(d, o + "\n## 09:01\n途中写的\n^log-5\n"); return r; } });
  assert.equal(n, 1); same(); assert.match(rd(ph, d), /途中写的/); assert.match(rd(ph, d), /电脑写的/);
}));

test("同步：写文件中途断掉，再同步能接上，电脑的改动不会被撤掉", { concurrency: true }, () => world(async ({ ph, wp, up, rd, go, same }) => {
  wp("a.md", "甲\n"); wp("b.md", "乙\n"); wp("备忘/购物.md", "一\n二\n三\n新\n"); fs.rmSync(path.join(ph, ".git/x"), { force: true }); up("电脑三个文件");
  const a = adapterOf(ph), was = G(ph, "rev-parse", "HEAD"), wb = a.writeBinary; let k = 0; a.writeBinary = (p, b) => { if (!p.startsWith(".git") && ++k >= 2) throw new Error("断电"); return wb(p, b); };
  await assert.rejects(syncRepo({ adapter: a, request, token: "good" })); assert.equal(G(ph, "rev-parse", "HEAD"), was);
  await go(); same(); assert.equal(rd(ph, "a.md"), "甲\n"); assert.equal(rd(ph, "b.md"), "乙\n"); assert.match(rd(ph, "备忘/购物.md"), /新/);
}));

test("同步：上传时别的设备抢先，自动再拉一次；令牌错、连不上、正在同步都说清楚", { concurrency: true }, () => world(async ({ ph, wp, wh, up, rd, go, same }) => {
  await assert.rejects(go({ token: "bad" }), (e) => e.kind === "token"); await assert.rejects(go({ request: async () => { throw new Error("断网"); } }), (e) => e.kind === "network");
  fs.writeFileSync(path.join(ph, ".git/index.lock"), ""); await assert.rejects(go(), (e) => e.kind === "busy"); fs.unlinkSync(path.join(ph, ".git/index.lock"));
  wh("手机.md", "机\n"); let n = 0; const steps = []; await go({ say: (s) => steps.push(s), request: async (q) => { if (/service=git-receive-pack/.test(q.url) && !n++) { wp("抢先.md", "先\n"); up("抢先"); } return request(q); } });
  same(); assert.equal(rd(ph, "抢先.md"), "先\n"); assert.ok(steps.includes("正在上传"));
}));

test("同步：上次提交了没传成，再同步时数量也说对", { concurrency: true }, () => world(async ({ wh, bare, go, same }) => {
  wh("断网一.md", "1\n"); await assert.rejects(go({ request: async (q) => { if (/git-receive-pack/.test(q.url)) throw new Error("断网"); return request(q); } }), (e) => e.kind === "network");
  wh("断网二.md", "2\n"); const r = await go(); assert.equal(r.sent, 2); same(); assert.equal(G(bare, "show", "main:断网一.md"), "1"); assert.equal((await go()).sent, 0);
}));

test("仓库地址：认得出是哪家，不显示密码；能改，改完用填的用户名同步", { concurrency: true }, () => world(async ({ ph, wh, go, same }) => {
  const k = (u) => { const x = parseRemote(u); return x && [x.host, x.path, x.user, x.kind]; };
  assert.deepEqual(k("https://github.com/me/notes.git"), ["github.com", "me/notes", "me", "github"]); assert.deepEqual(k("https://gitee.com/team/notes"), ["gitee.com", "team/notes", "team", "gitee"]); assert.deepEqual(k("https://gitlab.example.com/a/b/c.git"), ["gitlab.example.com", "a/b/c", "a", "gitlab"]);
  assert.deepEqual(k("https://bob:pa%40ss@git.example.com:8443/team/n.git"), ["git.example.com", "team/n", "bob", ""]); assert.equal(parseRemote("https://bob:pw@git.example.com:8443/team/n.git").url, "https://git.example.com:8443/team/n.git");
  for (const bad of ["", "git@github.com:me/notes.git", "ssh://git@x/me/n", "github.com/me/notes", "https://github.com/me"]) assert.equal(parseRemote(bad), null, bad);
  const a = adapterOf(ph), was = await getRemote(a); assert.equal(was, G(ph, "remote", "get-url", "origin"));
  await setRemote(a, "https://gitee.com/x/y.git"); assert.equal(G(ph, "remote", "get-url", "origin"), "https://gitee.com/x/y.git"); assert.match(G(ph, "config", "--get-all", "remote.origin.fetch"), /refs\/heads/);
  await setRemote(a, ""); assert.equal(G(ph, "remote"), ""); assert.equal(await getRemote(a), ""); await assert.rejects(go(), (e) => e.kind === "repo" && /仓库地址/.test(e.message));
  assert.equal(parseRemote("https://bob:pw@git.example.com/team/n.git").keep, "https://bob@git.example.com/team/n.git");
  // 服务器只认某个用户名时：先用地址里的，再自动换 oauth2；都不对才说令牌不对
  const only = (name, seen) => async (q) => { const h = q.headers?.Authorization || q.headers?.authorization, n = h && atob(h.slice(6)).split(":")[0]; if (n) seen.add(n); if (n && n !== name) return { status: 401, headers: {}, arrayBuffer: new ArrayBuffer(0) }; if (h) q = { ...q, headers: { ...q.headers, Authorization: "Basic " + btoa("me:" + atob(h.slice(6)).split(":")[1]) } }; return request(q); };
  await setRemote(a, was); let seen = new Set(); wh("甲.md", "1\n"); await go({ request: only("me", seen) }); assert.deepEqual([...seen], ["me"]); same();
  seen = new Set(); wh("乙.md", "2\n"); await go({ request: only("oauth2", seen) }); assert.deepEqual([...seen], ["me", "oauth2"]); same();
  await assert.rejects(go({ request: only("谁", new Set()) }), (e) => e.kind === "token");
}));

test("Windows 默认的换行转换：没改的不算改动，改了的存成原来的换行，图片不动", { concurrency: true }, () => world(async ({ ph, bare, wh, wp, rd, up, go }) => {
  const C = (...x) => execFileSync("git", ["-c", "core.quotepath=false", "-c", "core.autocrlf=true", ...x], { cwd: ph, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  G(ph, "config", "--unset", "core.autocrlf"); for (const f of ["备忘/购物.md", "旧的.md", "日志/2026/2026-12-24.md"]) fs.rmSync(path.join(ph, f)); C("checkout", "-q", "--", "."); assert.match(rd(ph, "备忘/购物.md"), /一\r\n/);
  const r0 = await go({ win: true }); assert.equal(r0.sent, 0); assert.equal(G(ph, "rev-parse", "HEAD"), G(bare, "rev-parse", "main")); assert.equal(C("status", "--porcelain"), "");
  wh("备忘/购物.md", "一\r\n二\r\n三\r\n四\r\n"); const r1 = await go({ win: true }); assert.equal(r1.sent, 1); assert.equal(execFileSync("git", ["show", "main:备忘/购物.md"], { cwd: bare, encoding: "utf8" }), "一\n二\n三\n四\n"); assert.equal(C("status", "--porcelain"), "");
  G(path.join(ph, "../pc"), "pull", "-q", "origin", "main"); wp("旧的.md", "电脑改\n"); up("改"); assert.equal((await go({ win: true })).got, 1); assert.equal(rd(ph, "旧的.md"), "电脑改\n"); assert.equal(C("status", "--porcelain"), "");
  const pic = Buffer.from([0, 13, 10, 255, 13, 10]); wh("图二.webp", pic); await go({ win: true }); assert.deepEqual(execFileSync("git", ["show", "main:图二.webp"], { cwd: bare }), pic);
}));

test("两边都留的合并只用在日志和资料", () => {
  const m = unionMerge((p) => p.startsWith("日志/")), c = ["a\nb\n", "a\n手机\n", "a\n电脑\n"]; assert.deepEqual(m({ contents: c, path: "日志/x.md" }), { cleanMerge: true, mergedText: "a\n手机\n电脑\n" }); assert.equal(m({ contents: c, path: "别的.md" }).cleanMerge, false);
});

test("整理：很多小文件合成几个，历史一样不少，整理完照常同步", { concurrency: true }, () => world(async ({ pc, ph, wp, wh, rd, up, go, same }) => {
  for (let i = 0; i < 5; i++) { wp(`日志/2026/附件/电${i}.webp`, Buffer.from(Array.from({ length: 3000 }, (_, k) => (k * 7 + i * 31) % 256))); up("电" + i); wh(`手${i}.md`, `第 ${i} 篇\n`); await go(); G(pc, "pull", "-q", "origin", "main"); }
  wh("没提交.md", "暂存\n"); G(ph, "add", "没提交.md"); // 暂存但没提交的内容也不能丢
  const a = adapterOf(ph), rm = a.remove; a.remove = async (p) => { fs.chmodSync(path.join(ph, p), 0o666); return rm(p); };
  const all = () => G(ph, "cat-file", "--batch-all-objects", "--batch-check").split("\n").sort(), was = all(), c = await gitClutter(a); assert.ok(c.small.length >= 4 && c.loose.length > 10); assert.equal(c.need, false);
  // 整理到一半断掉：什么都不少
  const r0 = a.remove; let k = 0; a.remove = (p) => { if (++k > 3) throw new Error("断电"); return r0(p); }; await assert.rejects(tidyRepo({ adapter: a })); a.remove = r0; assert.deepEqual(all(), was); G(ph, "fsck", "--strict");
  // 新包写坏了：放弃，旧文件都在
  const wb = a.writeBinary; a.writeBinary = (p, b) => { if (p.endsWith(".pack")) { const u = new Uint8Array(b.slice(0)); u[Math.floor(u.length / 2)] ^= 255; return wb(p, u.buffer); } return wb(p, b); }; await assert.rejects(tidyRepo({ adapter: a })); a.writeBinary = wb;
  assert.deepEqual(all(), was); G(ph, "fsck", "--strict");
  const steps = [], r = await tidyRepo({ adapter: a, say: (x) => steps.push(x), group: 12000 }); assert.ok(r.after < r.before / 4 && r.after >= 2 && steps.length >= 1, JSON.stringify([r, steps])); assert.deepEqual(all(), was); G(ph, "fsck", "--strict");
  assert.equal(rd(ph, "没提交.md"), "暂存\n"); assert.equal(G(ph, "show", ":没提交.md"), "暂存"); wp("后来.md", "新\n"); up("后来"); await go(); same(); assert.equal(rd(ph, "后来.md"), "新\n");
}));

test("整理：删旧文件时断掉，再整理能接着删完；合好的大包不再算小包", { concurrency: true }, () => world(async ({ ph, wh }) => {
  for (let i = 0; i < 6; i++) { wh(`断${i}.md`, "内容" + i); G(ph, "add", "-A"); G(ph, "commit", "-qm", "断" + i); }
  const a = adapterOf(ph), rm = a.remove, all = () => G(ph, "cat-file", "--batch-all-objects", "--batch-check").split("\n").sort(), was = all(); a.remove = async (p) => { fs.chmodSync(path.join(ph, p), 0o666); return rm(p); };
  // 反复断在不同位置，每次都要有进展；最后一次不断，必须只剩一个包
  for (const stop of [0, 1, 5]) { const r0 = a.remove; let k = 0; a.remove = (p) => { if (k++ >= stop) throw new Error("断电"); return r0(p); }; await assert.rejects(tidyRepo({ adapter: a })); a.remove = r0; assert.deepEqual(all(), was); }
  await tidyRepo({ adapter: a }); assert.equal((await gitClutter(a)).count, 1); assert.deepEqual(all(), was); G(ph, "fsck", "--strict");
  // 上次的包已经写好、旧文件一个没删：同样的内容再合一次会得到同名的包
  const p = path.join(ph, ".git/objects/pack"), one = fs.readdirSync(p).find((x) => x.endsWith(".pack")); execFileSync("git", ["unpack-objects", "-q"], { cwd: (G(ph, "init", "-q", path.join(ph, ".git/tmp-x")), path.join(ph, ".git/tmp-x")), input: fs.readFileSync(path.join(p, one)) });
  fs.cpSync(path.join(ph, ".git/tmp-x/.git/objects"), path.join(ph, ".git/objects"), { recursive: true }); fs.rmSync(path.join(ph, ".git/tmp-x"), { recursive: true, force: true }); assert.ok((await gitClutter(a)).loose.length > 10);
  await tidyRepo({ adapter: a }); assert.equal((await gitClutter(a)).count, 1); assert.deepEqual(all(), was); G(ph, "fsck", "--strict");
  const s = a.stat, size = (mb) => { a.stat = async (x) => ({ ...(await s(x)), size: mb * 1048576 }); }; size(5); assert.equal((await gitClutter(a)).small.length, 0); size(3); assert.equal((await gitClutter(a)).small.length, 1);
}));

test("只留最近历史：当前文件一样不少，旧版本清掉；之后上传、下载、合并都正常", { concurrency: true }, () => world(async ({ pc, ph, bare, wp, wh, rd, up, go, same }) => {
  const mon = (n) => new Date(Date.now() - n * 30.5 * 86400e3).toISOString(), at = (n, m) => { G(pc, "add", "-A"); execFileSync("git", ["-c", "user.name=pc", "-c", "user.email=p@x", "commit", "-qm", m], { cwd: pc, env: { ...process.env, GIT_COMMITTER_DATE: mon(n), GIT_AUTHOR_DATE: mon(n) } }); };
  const pic = (k) => Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * i * 13 + k * 97) % 256));
  G(pc, "checkout", "-q", "--orphan", "new"); at(20, "很早"); wp("图.webp", pic(1)); wp("一直没动.md", "老内容\n"); at(18, "旧图"); wp("图.webp", pic(2)); at(15, "换图"); wp("图.webp", pic(3)); at(6, "再换图"); wp("近.md", "近\n"); at(1, "最近"); G(pc, "branch", "-M", "main"); G(pc, "push", "-qf", "origin", "main");
  const old = G(pc, "rev-parse", "HEAD~3:图.webp"), kept = G(pc, "rev-parse", "HEAD:图.webp"); fs.rmSync(path.join(ph, ".git/logs"), { recursive: true }); G(ph, "fetch", "-q", bare, "+main:refs/remotes/origin/main"); G(ph, "reset", "-q", "--hard", "origin/main"); G(ph, "reflog", "expire", "--expire=now", "--all"); fs.rmSync(path.join(ph, ".git/ORIG_HEAD"), { force: true }); await go(); same();
  const a = adapterOf(ph), rm = a.remove; a.remove = async (p) => { fs.chmodSync(path.join(ph, p), 0o666); return rm(p); };
  const has = (x) => { try { G(ph, "cat-file", "-e", x); return true; } catch { return false; } }, tomorrow = Date.now() + 2 * 86400e3, o = { adapter: a, months: 12, now: tomorrow };
  // 有没传上去的内容：不清历史
  wh("手机新.md", "机\n"); G(ph, "add", "-A"); G(ph, "commit", "-qm", "还没传"); assert.equal((await tidyRepo(o)).cut, false); assert.ok(has(old)); await go(); same();
  // 清到一半断掉，仓库还是好的
  let k = 0; const r0 = a.remove; a.remove = (p) => { if (++k > 1) throw new Error("断电"); return r0(p); }; await assert.rejects(tidyRepo(o)); a.remove = r0; assert.equal(G(ph, "status", "--porcelain"), ""); G(ph, "fsck", "--strict"); assert.ok(has(kept));
  const before = G(ph, "ls-tree", "-r", "HEAD"); await tidyRepo(o); assert.ok(!has(old), "旧图该清掉"); assert.ok(has(kept)); G(ph, "fsck", "--strict"); assert.equal(G(ph, "ls-tree", "-r", "HEAD"), before); assert.equal(G(ph, "status", "--porcelain"), ""); assert.equal(rd(ph, "一直没动.md"), "老内容\n");
  assert.ok(!/很早|旧图|换图$/m.test(G(ph, "log", "--format=%s").replace("再换图", ""))); assert.match(G(ph, "log", "--format=%s"), /再换图/); assert.match(G(bare, "log", "--format=%s", "main"), /很早/); G(ph, "checkout", "-q", "--", "."); assert.equal((await tidyRepo(o)).cut, false, "没有新的可清");
  // 之后照常：只传、只拉、两边都改
  wh("后来手机.md", "1\n"); await go(); same(); wp("后来电脑.md", "2\n"); up("后来电脑"); await go(); same(); const d = "日志/2026/2026-12-24.md", t = rd(ph, d); wp(d, t + "\n## 10:00\n电脑又写\n"); up("电脑又写"); wh(d, t + "\n## 10:01\n手机又写\n"); await go(); same(); assert.match(rd(ph, d), /电脑又写[\s\S]*手机又写|手机又写[\s\S]*电脑又写/);
  assert.match(G(bare, "log", "--format=%s", "main"), /很早/); G(bare, "fsck", "--strict"); assert.ok(G(ph, "reflog").length > 0);
}));

test("测试 git：好用就通过，不改任何东西；令牌、地址、断网、服务器出错分得清", async () => {
  const st = (status, text = "") => async () => ({ status, headers: {}, arrayBuffer: new TextEncoder().encode(text).buffer }), url = "https://git.example.com/me/notes.git", kind = (o) => testRemote({ url, token: "t", ...o }).then(() => "好", (e) => e.kind + "：" + e.message);
  const ok = "001f# service=git-receive-pack\n0000", line = "a".repeat(40) + " refs/heads/main\0report-status\n", body = ok + (line.length + 4).toString(16).padStart(4, "0") + line + "0000", seen = [];
  assert.equal(await kind({ request: async (q) => { seen.push([q.method, q.url]); return (await st(200, body))(); } }), "好"); assert.deepEqual(seen, [["GET", url + "/info/refs?service=git-receive-pack"]]);
  assert.match(await kind({ request: st(401) }), /^token/); assert.match(await kind({ request: st(403) }), /^token.*写入权限/); assert.match(await kind({ request: st(404) }), /^repo：找不到/); assert.match(await kind({ request: st(500) }), /^network：git 服务器出了问题/);
  assert.match(await kind({ request: st(200, "<html>你好</html>") }), /^repo：这个地址不是/); assert.match(await kind({ request: async () => { throw new Error("断网"); } }), /^network：连不上/); assert.match(await kind({ url: "" }), /^repo/); assert.match(await kind({ token: "" }), /^token：还没有填/);
});
