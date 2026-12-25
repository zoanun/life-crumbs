import git from "isomorphic-git";
import diff3Merge from "diff3";
import { NOTE_DIR } from "./notes.js";
import { sortDay } from "./format.js";
import { isTodoPath, mergeTodos } from "./todos.js";

// 在 Obsidian 里直接同步笔记仓库，不用切到别的应用。
// 顺序：提交本机改动 → 拉取 → 合并 → 写入文件 → 最后才移动分支 → 推送。中途断了，下次再来不会丢东西。
export class SyncError extends Error { constructor(kind, message, why = "") { super(message); this.kind = kind; this.why = why; } } // why：技术原因，只写进控制台

const missing = (p) => Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" });
const clean = (p) => p.replace(/^\.?\/+/, "").replace(/\/+$/, "").replace(/\/{2,}/g, "/");
const exact = (u8) => (u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));

// Windows 版 git 默认取出时把换行变成两个字符，存回去时再变回来。这里读笔记时也变回来，免得每个文件都像改过
function toLf(u8) {
  let n = 0;
  for (let i = 0; i < u8.length; i++) { if (u8[i] === 0) return u8; if (u8[i] === 13 && u8[i + 1] === 10) n++; } // 有 0 的是图片之类，不动
  if (!n) return u8;
  const out = new Uint8Array(u8.length - n);
  for (let i = 0, k = 0; i < u8.length; i++) if (!(u8[i] === 13 && u8[i + 1] === 10)) out[k++] = u8[i];
  return out;
}

// 把 Obsidian 的文件接口包装成 git 库要的样子
export function gitFs(adapter, lf = false) {
  const stat = async (path) => {
    const p = clean(path), s = p ? await adapter.stat(p) : { type: "folder", ctime: 0, mtime: 0, size: 0 };
    if (!s) throw missing(p);
    const file = s.type === "file";
    return { type: file ? "file" : "dir", mode: file ? 0o100644 : 0o40000, size: s.size, ctimeMs: s.ctime, mtimeMs: s.mtime, dev: 0, ino: 0, uid: 0, gid: 0, isFile: () => file, isDirectory: () => !file, isSymbolicLink: () => false };
  };
  const no = async () => { throw new Error("不支持"); };
  return { promises: {
    stat, lstat: stat, readlink: no, symlink: no,
    async readFile(path, opt) {
      const p = clean(path), text = (opt?.encoding || opt) === "utf8";
      if (!(await adapter.exists(p))) throw missing(p);
      if (text) return adapter.read(p);
      const u8 = new Uint8Array(await adapter.readBinary(p));
      return lf && !p.startsWith(".git/") ? toLf(u8) : u8;
    },
    async writeFile(path, data) { const p = clean(path); return typeof data === "string" ? adapter.write(p, data) : adapter.writeBinary(p, exact(data)); },
    async unlink(path) { const p = clean(path); if (!(await adapter.exists(p))) throw missing(p); return adapter.remove(p); },
    async readdir(path) {
      const p = clean(path);
      if (p && (await stat(p)).isFile()) throw Object.assign(new Error(`ENOTDIR: ${p}`), { code: "ENOTDIR" });
      const l = await adapter.list(p || "/");
      return [...l.files, ...l.folders].map((x) => clean(x).split("/").pop());
    },
    async mkdir(path) { const p = clean(path); if (await adapter.exists(p)) throw Object.assign(new Error(`EEXIST: ${p}`), { code: "EEXIST" }); return adapter.mkdir(p); },
    async rmdir(path) {
      const p = clean(path), l = await adapter.list(p);
      if (l.files.length || l.folders.length) throw Object.assign(new Error(`ENOTEMPTY: ${p}`), { code: "ENOTEMPTY" });
      return adapter.rmdir(p, false);
    },
  } };
}

// request 就是 Obsidian 的 requestUrl，不受跨域限制
export function gitHttp(request, timeout = 60e3) {
  return { async request({ url, method = "GET", headers = {}, body }) {
    let data;
    if (body) {
      const parts = [];
      for await (const x of body) parts.push(x);
      data = new Uint8Array(parts.reduce((n, x) => n + x.byteLength, 0));
      let at = 0;
      for (const x of parts) { data.set(x, at); at += x.byteLength; }
    }
    let timer, r;
    try {
      r = await Promise.race([request({ url, method, headers, body: data && exact(data), throw: false }), new Promise((_, no) => { timer = window.setTimeout(() => no(new Error("超时")), timeout); })]);
    } catch (e) { throw new SyncError("network", "连不上 git 服务器", e.message); } finally { window.clearTimeout(timer); }
    return { url, method, statusCode: r.status, statusMessage: String(r.status), headers: Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), body: [new Uint8Array(r.arrayBuffer)] };
  } };
}

// 日志和资料两边都改了，就两边都留；别的文件只接受能自动合并的
export const unionMerge = (both, todos = () => false) => ({ contents: [base, ours, theirs], path }) => {
  if (todos(path)) return { cleanMerge: true, mergedText: mergeTodos(base, ours, theirs) }; // 待办按条合并，不能两边都留
  const cut = (s) => s.match(/[^\n]*\n|[^\n]+$/g) || [], end = (s) => (s && !s.endsWith("\n") ? s + "\n" : s), keep = both(path);
  let ok = true;
  const text = diff3Merge(cut(end(ours)), cut(end(base)), cut(end(theirs))).flatMap((x) => {
    if (x.ok) return x.ok;
    if (!keep) ok = false;
    return x.conflict.a.join("") === x.conflict.b.join("") ? x.conflict.a : [...x.conflict.a, ...x.conflict.b];
  }).join("");
  return { cleanMerge: ok, mergedText: keep && /(?:^|\/)\d{4}-\d{2}-\d{2}\.md$/.test(path) ? sortDay(text) : text };
};

const at = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

// 地址里的主机、仓库和用户名。user 是地址里写着的，没有就用仓库前面那一段
export function parseRemote(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const path = u.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  if (!/^https?:$/.test(u.protocol) || !path.includes("/")) return null;
  const named = !!u.username, user = named ? decodeURIComponent(u.username) : path.split("/")[0];
  const host = u.hostname, kind = host === "github.com" ? "github" : host === "gitee.com" ? "gitee" : /(^|\.)gitlab\./.test(host) ? "gitlab" : "";
  u.password = "";
  const keep = u.href; // 保存用：留着用户名，不留密码
  u.username = "";
  return { url: u.href, origin: u.origin, host, path, user, named, keep, kind }; // url 里不带用户名和密码，可以显示出来
}
const REMOTE = "remote.origin.url";
export async function getRemote(adapter) {
  if (!(await adapter.exists(".git/config"))) return "";
  return (await git.getConfig({ fs: gitFs(adapter), dir: "/", path: REMOTE })) || "";
}
export async function setRemote(adapter, url) {
  const o = { fs: gitFs(adapter), dir: "/" };
  if (!url) return git.deleteRemote({ ...o, remote: "origin" });
  const had = await git.getConfig({ ...o, path: REMOTE });
  if (had) return git.setConfig({ ...o, path: REMOTE, value: url });
  return git.addRemote({ ...o, remote: "origin", url });
}

// 令牌怎么递给服务器。各家看的都是令牌，用户名多半随便填：先用地址里的，不行再用通用的 oauth2 试一次
const authOf = (user, token) => { let name = user; return { onAuth: () => ({ username: name, password: token }), onAuthFailure: () => (name === "oauth2" ? { cancel: true } : { username: (name = "oauth2"), password: token }) }; };
// 设置里的“测试”：按上传的方式问一下服务器，地址、令牌和写入权限一次都能查到，不改任何东西
export async function testRemote({ request, url, token }) {
  const w = parseRemote(url || "");
  if (!w) throw new SyncError("repo", "还没有填 git 仓库地址，或者不是 https:// 开头的地址");
  if (!token) throw new SyncError("token", "还没有填 git 令牌");
  try { await git.getRemoteInfo({ http: gitHttp(request, 20e3), url: w.url, forPush: true, ...authOf(w.user, token) }); } catch (e) {
    throw e.code === "SmartHttpError" || e.code === "ParseError" ? new SyncError("repo", "这个地址不是 git 仓库，检查一下有没有写错") : explain(e);
  }
}
// lock(fn)：和插件自己的写入排队，只在动本地文件时用，联网时不占着
export async function syncRepo({ adapter, request, token, folder = "日志", lock = (f) => f(), say = () => {}, message = "手机同步", win = false }) {
  // 仓库自己写明不转换的，就不转换
  const lf = win && !/^(false|input)$/i.test(String((await adapter.exists(".git/config")) ? (await git.getConfig({ fs: gitFs(adapter), dir: "/", path: "core.autocrlf" })) ?? "" : ""));
  const fs = gitFs(adapter, lf), http = gitHttp(request), dir = "/", o = { fs, dir, cache: {} };
  if (!(await adapter.exists(".git/HEAD"))) throw new SyncError("repo", "这个笔记库还没有接上 git 仓库");
  if (await adapter.exists(".git/index.lock")) throw new SyncError("busy", "另一个程序正在同步，稍等再试");
  if (await adapter.exists(".git/MERGE_HEAD")) throw new SyncError("conflict", "上次的合并还没做完，请在电脑上用 git 软件处理好再同步");
  const branch = await git.currentBranch(o), url = await git.getConfig({ ...o, path: REMOTE }), where = parseRemote(url || "");
  if (!branch || !where) throw new SyncError("repo", "还没有填 git 仓库地址，或者不是 https:// 开头的地址。请到设置的“同步”里填");
  const owner = where.path.split("/")[0], mine = `refs/heads/${branch}`, theirs = `refs/remotes/origin/${branch}`;
  const author = { name: (await git.getConfig({ ...o, path: "user.name" })) || owner, email: (await git.getConfig({ ...o, path: "user.email" })) || `${owner}@localhost` };
  const auth = authOf(where.user, token);
  const head = () => git.resolveRef({ ...o, ref: mine });
  const both = (p) => p.endsWith(".md") && (p.startsWith(`${folder}/`) || p.startsWith(`${NOTE_DIR}/`));
  // git 库不写操作记录，自己补一行，检查有没有漏传要看它
  const note = async (from, to, what) => { const s = Math.floor(Date.now() / 1000), z = -new Date().getTimezoneOffset(), p = (n) => String(n).padStart(2, "0"); if (await adapter.exists(".git/logs/HEAD")) await adapter.append(".git/logs/HEAD", `${from} ${to} ${author.name} <${author.email}> ${s} ${z < 0 ? "-" : "+"}${p(Math.floor(Math.abs(z) / 60))}${p(Math.abs(z) % 60)}\t${what}\n`); };
  let sent = 0, got = 0, files = [];

  const commit = () => lock(async () => {
    const rows = (await git.statusMatrix({ ...o })).filter(([, h, w, s]) => !(h === 1 && w === 1 && s === 1) && !(h === 0 && w === 0 && s === 0));
    if (!rows.length) return;
    for (const [filepath, , w] of rows) await (w === 0 ? git.remove({ ...o, filepath }) : git.add({ ...o, filepath }));
    const changed = rows.filter(([, h, w]) => w !== h).length;
    if (!changed) return;
    const from = await head(), msg = `${message} ${at()}`, to = await git.commit({ ...o, message: msg, author });
    await note(from, to, `commit: ${msg}`);
  });
  const fetch = () => git.fetch({ ...o, http, remote: "origin", ref: branch, singleBranch: true, tags: false, ...auth });
  const merge = () => lock(async () => {
    const from = await head(), remote = await git.resolveRef({ ...o, ref: theirs });
    if (from === remote || (await git.isDescendent({ ...o, oid: from, ancestor: remote, depth: -1 }))) return;
    // git 库只告诉合并程序文件名，不给完整路径；先查出两边都改了哪些文件，同名的全在日志、资料里才两边都留
    const [base] = await git.findMergeBase({ ...o, oids: [from, remote] });
    const a = base ? await changes(o, base, from) : [], b = new Set(base ? await changes(o, base, remote) : []), twice = a.filter((p) => b.has(p));
    const keep = (name) => { const l = twice.filter((p) => p.split("/").pop() === name); return l.length > 0 && l.every(both); }, todos = (name) => { const l = twice.filter((p) => p.split("/").pop() === name); return l.length > 0 && l.every(isTodoPath); };
    const m = await git.merge({ ...o, ours: branch, theirs, noUpdateBranch: true, author, message: `合并同步 ${at()}`, mergeDriver: unionMerge(keep, todos) });
    const to = m.oid;
    if (!to || to === from) return;
    const came = await changes(o, from, to);
    got += came.length; files.push(...came);
    // 不带 force：等待期间又改过的文件会报错停下，不会被盖掉
    await git.checkout({ ...o, ref: to, noUpdateHead: true });
    await git.writeRef({ ...o, ref: mine, value: to, force: true });
    await note(from, to, m.fastForward ? "pull: Fast-forward" : "pull: 合并");
  });

  try {
    say("正在保存改动"); await commit();
    for (let i = 0; ; i++) {
      say("正在接收"); await fetch(); await commit(); await merge();
      if ((await head()) === (await git.resolveRef({ ...o, ref: theirs }))) break;
      say("正在上传");
      sent = (await changes(o, await git.resolveRef({ ...o, ref: theirs }), await head())).length; // 连同上次没传成的一起算
      try { await git.push({ ...o, http, remote: "origin", ref: branch, ...auth }); break; } catch (e) {
        if (i < 2 && (e.code === "PushRejectedError" || e.code === "GitPushError")) continue; // 刚好别的设备先传了，再拉一次
        throw e;
      }
    }
  } catch (e) { throw explain(e); }
  return { sent, got, files };
}

// ---------- 整理 .git ----------
const PACKS = ".git/objects/pack", BIG = 8 * 1024 * 1024, SMALL = BIG / 2; // 合成的包在 4～8 MB 之间，到了 4 MB 就算整理好的，不再反复合并
export const TIDY = { packs: 40, loose: 1000 }; // 超过这么多就提醒

// 数一数 .git 里的小文件：零散的对象，和每次拉取留下的小包
export async function gitClutter(adapter) {
  if (!(await adapter.exists(".git/objects"))) return null;
  const dirs = (await adapter.list(".git/objects")).folders.filter((d) => /\/[0-9a-f]{2}$/.test(d));
  const loose = (await Promise.all(dirs.map((d) => adapter.list(d)))).flatMap((l) => l.files).filter((f) => /\/[0-9a-f]{38}$/.test(f));
  const all = (await adapter.exists(PACKS)) ? (await adapter.list(PACKS)).files : [], packs = [];
  // 带 .keep 的是别的程序要留的，没有索引的是还没写完的，都不碰
  for (const f of all.filter((x) => x.endsWith(".pack") && all.includes(x.replace(/pack$/, "idx")) && !all.includes(x.replace(/pack$/, "keep")))) packs.push({ path: f, size: (await adapter.stat(f))?.size || 0 });
  const small = packs.filter((p) => p.size < SMALL);
  return { loose, small, packs, count: loose.length + small.length, need: small.length >= TIDY.packs || loose.length >= TIDY.loose };
}

// 手机上每次读写文件都要等一下，所以一批一批地同时做；全部停下来以后才报错
async function batch(list, fn, size = 32) {
  for (let i = 0; i < list.length; i += size) {
    const bad = (await Promise.allSettled(list.slice(i, i + size).map(fn))).find((x) => x.status === "rejected");
    if (bad) throw bad.reason;
  }
}

const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
// 索引文件里记着这个包有哪些对象
export function packOids(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf);
  if (v.getUint32(0) !== 0xff744f63 || v.getUint32(4) !== 2) throw new Error("看不懂的索引文件");
  const n = v.getUint32(8 + 255 * 4), at = 8 + 256 * 4;
  return Array.from({ length: n }, (_, i) => hex(u.subarray(at + i * 20, at + i * 20 + 20)));
}

// 算出只留 since（秒）之后的历史要保留哪些对象。返回 null 表示现在不能清或没有可清的
async function recent(o, adapter, since) {
  const files = async (d) => { if (!(await adapter.exists(d))) return []; const l = await adapter.list(d); return [...l.files, ...(await Promise.all(l.folders.map(files))).flat()]; };
  const refs = (await Promise.all((await files(".git/refs")).map((f) => adapter.read(f)))).map((x) => x.trim());
  if (await adapter.exists(".git/packed-refs")) refs.push(...(await adapter.read(".git/packed-refs")).split("\n").map((l) => l.replace(/^\^/, "").split(" ")[0]));
  const tips = [...new Set(refs.filter((x) => /^[0-9a-f]{40}$/.test(x)))], branch = await git.currentBranch(o);
  // 本机和服务器完全一致才清，没传上去的内容绝不动
  const head = await git.resolveRef({ ...o, ref: "HEAD" }), remote = await git.resolveRef({ ...o, ref: `refs/remotes/origin/${branch}` }).catch(() => "");
  if (!head || head !== remote || (await adapter.exists(".git/MERGE_HEAD"))) return null;
  const old = new Set((await adapter.exists(".git/shallow")) ? (await adapter.read(".git/shallow")).split("\n").filter(Boolean) : []);
  const info = new Map(), read = async (oid) => { if (!info.has(oid)) info.set(oid, (await git.readCommit({ ...o, oid })).commit); return info.get(oid); };
  const keep = new Set(), edge = new Set(), trees = [], todo = [];
  for (let t of tips) { let x = await git.readObject({ ...o, oid: t }); while (x.type === "tag") { keep.add(t); t = x.object.object; x = await git.readObject({ ...o, oid: t }); } if (x.type === "commit") todo.push(t); else trees.push(t); }
  while (todo.length) {
    const oid = todo.pop();
    if (keep.has(oid)) continue;
    keep.add(oid);
    const c = await read(oid);
    trees.push(c.tree);
    if (old.has(oid)) { edge.add(oid); continue; }
    // 上一代全都太旧，就在这里断开；只要有一个够新，就都留着
    const fresh = []; for (const p of c.parent) fresh.push((await read(p)).committer.timestamp >= since);
    if (c.parent.length && !fresh.some(Boolean)) edge.add(oid); else todo.push(...c.parent);
  }
  if (!edge.size) return null; // 历史还没那么长
  while (trees.length) {
    const oid = trees.pop();
    if (keep.has(oid)) continue;
    keep.add(oid);
    const x = await git.readObject({ ...o, oid });
    if (x.type === "tree") for (const e of x.object) if (e.type === "tree") trees.push(e.oid); else if (e.type === "blob") keep.add(e.oid);
  }
  await git.walk({ ...o, trees: [git.STAGE()], map: async (p, [e]) => { const id = p !== "." && (await e?.oid()); if (id) keep.add(id); } }); // 暂存还没提交的
  return { keep, edge };
}

// 操作记录里指向已清掉版本的行去掉，最后一行总要留着
async function trimLogs(adapter, keep) {
  const walk = async (d) => { if (!(await adapter.exists(d))) return []; const l = await adapter.list(d); return [...l.files, ...(await Promise.all(l.folders.map(walk))).flat()]; };
  for (const f of await walk(".git/logs")) {
    const was = await adapter.read(f), ok = (x) => /^0+$/.test(x) || keep.has(x);
    const now = was.split("\n").filter((l) => keep.has(l.slice(41, 81))).map((l) => (ok(l.slice(0, 40)) ? l : "0".repeat(40) + l.slice(40))).join("\n");
    if (now && now + "\n" !== was) await adapter.write(f, now + "\n");
  }
}

// 把小文件合并成几个大包，什么内容都不丢。每一组都是：写好新包 → 重算校验、核对齐全 → 才删旧的
// months > 0 时顺便只留最近几个月的历史：当前的笔记和图片一样不少，丢的是更早的旧版本
export async function tidyRepo({ adapter, say = () => {}, group = BIG, months = 0, now = Date.now() }) {
  if (await adapter.exists(".git/index.lock")) throw new SyncError("busy", "另一个程序正在同步，稍等再试");
  const c = await gitClutter(adapter);
  if (!c) return { before: 0, after: 0, freed: 0, cut: false };
  const fs = gitFs(adapter), o = { fs, dir: "/" }, src = [], d = new Date(now);
  d.setMonth(d.getMonth() - months);
  const r = months > 0 ? await recent({ ...o, cache: {} }, adapter, Math.floor(d / 1000)) : null;
  if (!r && c.count < 2) return { before: c.count, after: c.count, freed: 0, cut: false };
  // 先记下从哪里断开，这时旧对象都还在，后面随时断掉都是完好的
  if (r) { await adapter.write(".git/shallow", [...r.edge].join("\n") + "\n"); await trimLogs(adapter, r.keep); }
  const DAY = 86400e3, had = [...c.packs];
  await batch(c.loose, async (path) => { had.push({ path, ...(await adapter.stat(path)) }); });
  const total = had.reduce((n, x) => n + (x.size || 0), 0);
  const size = new Map(had.map((x) => [x.path, x]));
  for (const p of c.packs) {
    const all = packOids(await adapter.readBinary(p.path.replace(/pack$/, "idx"))), oids = r ? all.filter((x) => r.keep.has(x)) : all;
    if (p.size < SMALL || oids.length < all.length) src.push({ size: p.size * (oids.length / (all.length || 1)), drop: oids.length < all.length, oids, files: [p.path.replace(/pack$/, "idx"), p.path] });
  }
  for (const f of c.loose) {
    const oid = f.slice(-41, -39) + f.slice(-38), s = size.get(f), gone = r && !r.keep.has(oid) && now - (s.mtime || now) > DAY; // 刚写的可能是别的程序正在用，留着
    src.push({ size: gone ? 0 : s.size || 0, drop: gone, oids: gone ? [] : [oid], files: [f] });
  }
  // 旧文件：先删索引再删包
  const drop = (g, but) => batch(g.filter((s) => !s.files.includes(but)), async (s) => { for (const f of s.files) if (await adapter.exists(f)) await adapter.remove(f); });
  const loose = new Set(c.loose), groups = [];
  let n = Infinity;
  for (const s of src) { if (n + s.size > group) { groups.push([]); n = 0; } groups.at(-1).push(s); n += s.size; }
  for (const [i, g] of groups.entries()) {
    if (g.length < 2 && !g[0].drop) continue;
    say(`正在整理 ${i + 1}/${groups.length}`);
    const oids = [...new Set(g.flatMap((s) => s.oids))];
    if (!oids.length) { await drop(g); continue; }
    const ready = new Map(), want = g.filter((s) => s.oids.length && loose.has(s.files[0])).map((s) => s.files[0]);
    await batch(want, async (f) => { ready.set(f, await adapter.readBinary(f)); });
    const quick = gitFs({ exists: async (p) => ready.has(p) || (/objects\/[0-9a-f]{2}\//.test(p) && !loose.has(p) ? false : adapter.exists(p)), readBinary: async (p) => ready.get(p) || adapter.readBinary(p), read: (p) => adapter.read(p), stat: (p) => adapter.stat(p), list: (p) => adapter.list(p) });
    const { filename, packfile } = await git.packObjects({ ...o, fs: quick, cache: {}, oids, write: false });
    const pack = `${PACKS}/${filename}`, idx = pack.replace(/pack$/, "idx");
    // 上次写好新包、删旧文件时断掉了：核对无误就接着删，那个包本身要留下
    if ((await adapter.exists(pack)) && (await adapter.exists(idx))) {
      const a = new Uint8Array(await adapter.readBinary(pack)), have = new Set(packOids(await adapter.readBinary(idx)));
      if (a.length !== packfile.length || !a.every((x, k) => x === packfile[k]) || !oids.every((x) => have.has(x))) throw new SyncError("tidy", "整理没有做完，旧文件都还在：已有的包核对不上");
      await drop(g, pack);
      continue;
    }
    try {
      await adapter.writeBinary(pack, exact(packfile));
      await git.indexPack({ ...o, cache: {}, filepath: pack }); // 从磁盘读回来，重新计算每个对象的编号，内容坏了编号就对不上
      const have = new Set(packOids(await adapter.readBinary(idx)));
      if (have.size !== oids.length || !oids.every((x) => have.has(x))) throw new Error("新文件核对不上");
    } catch (e) {
      for (const f of [idx, pack]) if (await adapter.exists(f)) await adapter.remove(f);
      throw new SyncError("tidy", `整理没有做完，旧文件都还在：${e.message}`);
    }
    await drop(g);
  }
  const e = await gitClutter(adapter), left = [...e.packs, ...(await Promise.all(e.loose.map((f) => adapter.stat(f))))].reduce((n, x) => n + (x?.size || 0), 0);
  return { before: c.count, after: e.count, freed: Math.max(0, total - left), cut: src.some((s) => s.drop) };
}

async function changes(o, a, b) {
  return (await git.walk({ ...o, trees: [git.TREE({ ref: a }), git.TREE({ ref: b })], map: async (p, [x, y]) => {
    if (p === "." || (x && (await x.type()) === "tree") || (y && (await y.type()) === "tree")) return undefined;
    return (await x?.oid()) !== (await y?.oid()) ? p : undefined;
  } })).filter(Boolean);
}

function explain(e) {
  if (e instanceof SyncError) return e;
  if (e.code === "HttpError") { const s = e.data?.statusCode; return s === 401 || s === 403 ? new SyncError("token", "git 令牌不对，或者没有写入权限，换一个试试") : s === 404 ? new SyncError("repo", "找不到这个 git 仓库，检查地址有没有写错，令牌能不能打开它") : new SyncError("network", "git 服务器出了问题", `HTTP ${s}`); }
  if (e.code === "UserCanceledError") return new SyncError("token", "git 令牌不对，或者没有写入权限，换一个试试");
  if (e.code === "MergeConflictError" || e.code === "MergeNotSupportedError") return new SyncError("conflict", `两台设备都改了“${(e.data?.filepaths || []).slice(0, 3).join("、")}”，不知道该留哪份。把这里的改成和另一台一样，再同步一次就好`);
  if (e.code === "CheckoutConflictError") return new SyncError("again", "刚才笔记又有改动，再同步一次就好");
  return e;
}
