// 联网查资料：先找官网，没有再看别的网站，并把网页正文读回来。返回 [{ title, site, url, text, official }]
export const ENGINES = { any: "AnySearch（推荐）", baidu: "百度" };
export class SearchError extends Error {}

const WAIT = 12000, PAGE = 3500;
const ENT = { quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", amp: "&", middot: "·", mdash: "—", ndash: "–", hellip: "…", ldquo: "“", rdquo: "”", copy: "©" };
const code = (n) => { try { return String.fromCodePoint(n); } catch { return ""; } };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, h, d, n) => (h ? code(parseInt(h, 16)) : d ? code(+d) : ENT[n.toLowerCase()] ?? m));
const plain = (s) => decode(String(s || "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
export const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
// 只打开公网网址，不碰本机和局域网；维基百科内容旧、国内也打不开，一律不用
const usable = (u) => /^https?:\/\//i.test(u || "") && /\.[a-z][a-z0-9-]+$/.test(hostOf(u)) && !/(^|\.)(wikipedia|wikiwand)\.org$|(^|\.)wikiwand\.com$|\.(local|lan|internal|localhost)$/.test(hostOf(u));

// request({url,method,headers,body}) → {status, text, type}。没有自带超时，这里补上
async function call(request, r) {
  let timer;
  try { return await Promise.race([request(r), new Promise((_, no) => { timer = setTimeout(() => no(new Error("超时")), WAIT); })]); } catch { throw new SearchError("连不上搜索服务"); } finally { clearTimeout(timer); }
}
async function json(request, r) {
  const x = await call(request, r);
  let j = null;
  try { j = JSON.parse(x.text); } catch { /* 下面按状态码说 */ }
  return { status: x.status, j };
}
const tidy = (l) => l.filter((x) => usable(x.url)).map((x) => ({ title: plain(x.title), site: plain(x.site) || hostOf(x.url), url: x.url, text: plain(x.text).slice(0, 1500) })).filter((x) => x.title || x.text);

// 不填密钥每天 20 次，填了免费密钥每天 1000 次
export async function any(q, request, key = "") {
  const { status, j } = await json(request, { url: "https://api.anysearch.com/v1/search", method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ query: q, max_results: 8 }) });
  if (status === 402) throw new SearchError(key ? "今天的搜索次数用完了，明早 8 点恢复" : "今天免密钥的搜索次数用完了，明早 8 点恢复。在设置里填上免费密钥，每天能搜更多次");
  if (status === 401 || status === 403) throw new SearchError("AnySearch 密钥不对");
  if (status === 429) throw new SearchError("搜得太频繁了，等一会儿再试");
  if (status !== 200 || !Array.isArray(j?.data?.results)) throw new SearchError(`搜索出错了（${status}）`);
  return tidy(j.data.results.map((x) => ({ title: x.title, url: x.url, text: x.content || x.snippet })));
}

// 百度限 72 个字符，一个汉字算两个
export function fit72(q) { let n = 0, out = ""; for (const c of q.trim()) { n += c.charCodeAt(0) > 255 ? 2 : 1; if (n > 72) break; out += c; } return out; }
export async function baidu(q, request, key) {
  const { status, j } = await json(request, {
    url: "https://qianfan.baidubce.com/v2/ai_search/web_search", method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: fit72(q) }], search_source: "baidu_search_v2", resource_type_filter: [{ type: "web", top_k: 8 }] }),
  });
  if (Array.isArray(j?.references)) return tidy(j.references.map((x) => ({ title: x.title, site: x.website || x.web_anchor, url: x.url, text: x.content || x.snippet })));
  const c = String(j?.code ?? "");
  if (/QUOTA/.test(c)) throw new SearchError("今天的百度免费次数用完了");
  if (/BALANCE/.test(c)) throw new SearchError("百度账号欠费了");
  if (/QPS|RATE/.test(c) || status === 429) throw new SearchError("百度那边限制了次数，等一会儿再试");
  if (status === 401 || status === 403 || c === "216003") throw new SearchError("百度密钥不对");
  throw new SearchError(`百度搜索出错了（${c || status}）`);
}

// 选的那个用不了就换另一个，并说明原因。百度没填密钥就不能替
export async function webSearch(q, { request, engine = "any", keys = {} }) {
  const query = String(q || "").replace(/\s+/g, " ").trim(), why = [];
  if (!query) return { list: [], why: "" };
  const run = { any: () => any(query, request, keys.any), baidu: () => baidu(query, request, keys.baidu) };
  let fine = false;
  for (const k of engine === "baidu" ? ["baidu", "any"] : ["any", "baidu"]) {
    if (k === "baidu" && !keys.baidu) { if (engine === "baidu") why.push("还没有填百度密钥"); continue; }
    try { const list = await run[k](); fine = true; if (list.length) return { list, why: why.join("，") }; } catch (e) { why.push(e.message); }
  }
  if (!fine) throw new SearchError(why.join("，"));
  return { list: [], why: why.join("，") };
}

// 网页里的正文：去掉菜单、脚本这些，留下一行行的字
export function pageText(html) {
  const h = String(html || "").slice(0, 1500000), about = (h.match(/<meta\b[^>]*>/gi) || []).find((m) => /(?:name|property)\s*=\s*["']?(?:og:)?description/i.test(m)) || "";
  const body = h.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|svg|nav|footer|form|template|select|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const main = [...body.matchAll(/<(main|article)\b[\s\S]*?<\/\1\s*>/gi)].map((m) => m[0]).sort((a, b) => b.length - a.length)[0];
  const lines = (s) => { const seen = new Set(); return decode(s.replace(/<head\b[\s\S]*?<\/head\s*>/i, "").replace(/<(?:br|\/?(?:p|div|li|ul|ol|h[1-6]|tr|table|section|article|header|dd|dt|dl|blockquote))\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")).split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 1 && !seen.has(x) && seen.add(x)); };
  let l = main ? lines(main) : [];
  if (l.join("").length < 200) l = lines(body);
  const intro = plain((about.match(/content\s*=\s*"([^"]*)"/i) || about.match(/content\s*=\s*'([^']*)'/i) || [])[1]);
  return [intro, ...l.filter((x) => x !== intro)].filter(Boolean).join("\n").slice(0, PAGE);
}
export async function readPage(url, request) {
  if (!usable(url)) return "";
  try {
    const x = await call(request, { url, method: "GET", headers: { Accept: "text/html" } });
    if (x.status !== 200 || (x.type && !/html|text\/plain/i.test(x.type))) return "";
    const t = pageText(x.text);
    return t.length < 60 || /安全验证|安全校验|人机验证|Just a moment|enable JavaScript and cookies/i.test(t.slice(0, 200)) ? "" : t;
  } catch { return ""; }
}

// 像不像官网：网址就是它的英文名最可信（obsidian.md），其次是标题里写着官网的
const TALK = /(^|\.)(zhihu|weibo|douban|bilibili|youtube|reddit|quora|csdn|jianshu|sohu|163|qq|baidu|toutiao|x|twitter|facebook|instagram|tiktok|douyin|xiaohongshu|medium|taobao|tmall|jd|amazon)\.(com|net|cn)$/;
export function likeOfficial(x, q) {
  const host = hostOf(x.url), names = (q.toLowerCase().match(/[a-z0-9]{2,}/g) || []);
  if (names.some((n) => host.split(".").slice(0, -1).includes(n)) && !/^(github|gitlab)\./.test(host)) return 2;
  return !TALK.test(host) && /官网|官方网站|official (?:web)?site/i.test(`${x.title} ${x.text.slice(0, 200)}`) ? 1 : 0;
}

// 给小助手用的：第一次会专门找官网，官网排最前面，再同时打开几个网页，把正文读回来
export async function lookUp(q, { official = true, ...o }) {
  const query = String(q || "").replace(/官方网站|官网/g, " ").replace(/\s+/g, " ").trim(), got = await Promise.allSettled([official && webSearch(`${query} 官网`, o), webSearch(query, o)].filter(Boolean));
  const ok = got.filter((x) => x.status === "fulfilled").map((x) => x.value);
  if (!ok.length) throw got[0].reason;
  const all = new Map();
  for (const x of ok.flatMap((r) => r.list)) if (!all.has(x.url) && !(x.text.length > 60 && [...all.values()].some((y) => y.text === x.text))) all.set(x.url, { ...x, official: official ? likeOfficial(x, query) : 0 });
  const site = [...all.values()].filter((x) => x.official).sort((a, b) => b.official - a.official).slice(0, 3), rest = (ok.at(-1).list).filter((x) => all.has(x.url) && !site.some((y) => y.url === x.url)).map((x) => all.get(x.url));
  const list = [...site, ...rest].slice(0, 8);
  // 视频和要登录的网站读不到正文，跳过
  const read = [...site, ...rest.filter((x) => !/(youtube|bilibili|reddit|zhihu|douyin|xiaohongshu|weibo)\.com$/.test(hostOf(x.url)))].slice(0, 6);
  await Promise.all(read.map(async (x) => { const t = await readPage(x.url, o.request); if (t.length > x.text.length) x.text = t; x.read = !!t; }));
  return { list, why: ok.find((r) => r.why)?.why || "" };
}
