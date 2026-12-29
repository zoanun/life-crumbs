import { Back } from "./back.js";
import { MarkdownRenderChild, MarkdownView, Plugin, Notice, Platform, TFile, normalizePath, requestUrl } from "obsidian";
import { bare, appendEntry, sortDay, blankEntry, dayOf, hash, isPic, newId, parseDay, timeOf, updateEntry, dropPics, picsIn, splitTail, tailPics } from "./format.js";
import { ModelBook } from "./models.js";
import { ModelScope } from "./ai.js";
import { Queue } from "./queue.js";
import { fetchPast, fetchWeather } from "./weather.js";
import { shrink } from "./image.js";
import { tidy, toggleTask } from "./mdtools.js";
import { safeTitle } from "./secret.js";
import { HomeView, VIEW, linkUp } from "./view.js";
import { Lightbox } from "./lightbox.js";
import { readRepo, syncState } from "./sync.js";
import { dayFolders, relinkData, relinkText } from "./folder.js";
import { AutoSync } from "./autosync.js";
import { lastSpan, sumKey, sumLines, sumPath } from "./sums.js";
import { getRemote, gitClutter, parseRemote, setRemote, syncRepo, tidyRepo, testRemote } from "./git.js";
import { toast } from "./toast.js";
import { KINDS, NOTE_DIR, applyMerge, noteItems, called, cleanTitle, declared, dropFix, getAliases, isKin, isMedia, joinNote, mentions, planText, putRecord, shortAlias, splitNote, stripDeclare, waiting } from "./notes.js";
import { AskModal, CaptureModal, ConfirmModal, InputModal } from "./modals.js";
import { runAgent } from "./agent.js";
import { lookUp, readPage, webSearch } from "./search.js";
import { STATUS, TODO_FILE, addTodo, archiveOf, blank as blankTodo, editTodo, isOpen, isTodoPath, mergeTodos, newest, parseTodos, removeTodo, skipTodo, setStatus, split, writeTodos } from "./todos.js";
import { TodoModal } from "./todomodal.js";
import { SettingTab } from "./settings.js";

const DEFAULTS = { folder: "日志", city: "", skin: "journal", openOnStart: true, smart: true, autoImage: true, maxImages: 3, weekly: true, monthly: true, yearly: true, autoNote: true, autoTodo: true, imgSize: 200, syncOnStart: true, syncAfter: true, syncTimer: true, syncEvery: 10, autoTidy: true, keepMonths: 12, rich: true, tools: false, secret: "", engine: "any" };
const DAY_MS = 86400e3;
export const CREDITS = "https://modelscope.cn/magicube/usage"; // 魔搭“我的魔粒”，没登录会先让登录
const TOKEN_KEY = "life-crumbs-modelscope"; // 魔搭 token 在本机密钥存储里的名字
const SEARCH_KEY = { any: "life-crumbs-anysearch", baidu: "life-crumbs-baidu" }; // 搜索密钥在本机密钥存储里的名字
const GIT_KEY = "life-log-git"; // git 令牌在本机密钥存储里的名字

export default class LifeLog extends Plugin {
  async onload() {
    const mine = await this.loadData(), d = mine || (await this.oldData()) || {};
    this.data = { jobs: [], imageDays: {}, models: {}, hashes: {}, pace: {}, past: {}, undo: {}, asks: [], plans: [], saying: [], acted: {}, loose: [], ...d, settings: { ...DEFAULTS, ...d.settings } };
    this.settings = this.data.settings;
    // 以前只有“显示同步按钮”一个开关，按钮和功能是一回事；现在分成两个，原来的状态带过来
    if (this.settings.gitSync === undefined && this.settings.syncButton !== undefined) { this.settings.gitSync = this.settings.syncButton; delete this.settings.syncButton; }
    if (!mine && Object.keys(d).length) await this.persist();
    this.days = new Map(); // 日期 → { path, entries, meta }
    this.sums = new Map(); // 周一日期、月份或年份 → 小结
    this.todoFiles = new Map(); // 待办文件路径 → { head, list }
    this.notes = new Map(); // 资料文件路径 → 各段内容
    this.lock = Promise.resolve();
    this.auto = new AutoSync();
    this.book = new ModelBook(this.data.models);
    this.ai = new ModelScope({
      book: this.book, token: () => this.token(),
      request: async (r) => { const x = await requestUrl({ ...r, throw: false }); return { status: x.status, text: x.text }; },
    });
    this.queue = new Queue({
      jobs: this.data.jobs, imageDays: this.data.imageDays, pace: this.data.pace, ai: this.ai,
      settings: () => this.settings, tags: () => this.knownTags(), titles: () => this.noteTitles(), kinds: () => this.kinds(), todoNames: () => (this.settings.autoTodo ? this.todos().filter(isOpen).slice(0, 60).map((t) => t.text) : []),
      canAct: (j) => j.act && !this.data.acted[j.id], runAgent: (j, e) => this.runAgent(j, e), toNote: (j, n, text) => this.toNote(j, n, text), mergeNote: (j) => this.mergeNote(j), addPeople: (j, r, text) => this.addPeople(j, r, text),
      getEntry: (j) => this.readEntry(j), applyAnalysis: (j, r, text) => this.applyAnalysis(j, r, text),
      saveImage: (j, url) => this.saveImage(j, url), persist: () => this.persist(), changed: () => this.refresh(),
      notify: (m) => this.tell(m), limited: (e) => this.tellLimited(e),
    });

    this.hasRepo = await this.app.vault.adapter.exists(".git/HEAD").catch(() => false);
    this.remote = await getRemote(this.app.vault.adapter).catch(() => "");
    await this.readConfig();
    this.back = new Back(this.app, () => this.openHome());
    this.register(() => this.back.clear());
    this.registerView(VIEW, (leaf) => new HomeView(leaf, this));
    this.addRibbonIcon("book-heart", "生活日志", () => this.openHome());
    this.addCommand({ id: "home", name: "打开首页", callback: () => this.openHome() });
    this.addCommand({ id: "capture", name: "记一条", callback: () => new CaptureModal(this).open() });
    this.addCommand({ id: "todo", name: "加一条待办", callback: () => this.newTodo() });
    this.addCommand({ id: "todos", name: "看待办", callback: async () => { await this.openHome(); this.app.workspace.getLeavesOfType(VIEW)[0]?.view.showTodos?.(); } });
    this.addCommand({ id: "search", name: "搜索日志", callback: async () => { await this.openHome(); const v = this.app.workspace.getLeavesOfType(VIEW)[0]?.view; if (!v?.find) return; if (v.shelf || v.todoPage) { v.shelf = v.todoPage = false; v.refresh(); } v.find.focus(); } });
    this.addCommand({ id: "sync", name: "同步笔记", checkCallback: (look) => { if (!this.gitOn()) return false; if (!look) this.syncNow(); return true; } });
    this.blocks = new Set();
    this.registerMarkdownCodeBlockProcessor("life-log", (_src, el, ctx) => {
      const child = new MarkdownRenderChild(el), draw = () => this.drawRelated(el, ctx.sourcePath);
      child.onload = () => { this.blocks.add(draw); draw(); };
      child.onunload = () => this.blocks.delete(draw);
      ctx.addChild(child);
    });
    // 资料里提到别的资料，显示成可点的链接，不改原文
    this.registerMarkdownPostProcessor((el, ctx) => {
      if (this.isNote(ctx.sourcePath)) linkUp(el, this.linksIn(ctx.sourcePath), this, "a", ctx.sourcePath);
    });
    this.addSettingTab((this.tab = new SettingTab(this.app, this)));

    this.app.workspace.onLayoutReady(async () => {
      await this.reindex();
      await this.moveOldTodos();
      await this.lateTodos();
      await this.dropLoose();
      await this.fixOldGeo();
      this.weather().catch(() => {});
      const { vault } = this.app;
      this.registerEvent(vault.on("create", (f) => { this.auto.touch(f.path); this.onFile(f); }));
      this.registerEvent(vault.on("modify", (f) => { this.auto.touch(f.path); this.onFile(f); }));
      this.registerEvent(vault.on("delete", (f) => { this.auto.touch(f.path); if (isTodoPath(f.path)) { this.todoFiles.delete(f.path); this.refresh(); } else this.reindexSoon(this.isNote(f.path)); }));
      this.registerEvent(vault.on("rename", (f, old) => { this.auto.touch(f.path); this.reindexSoon(this.isNote(f.path) || this.isNote(old)); }));
      const { workspace } = this.app;
      this.registerEvent(workspace.on("file-open", () => { this.dress(); this.readFirst(); }));
      this.registerEvent(workspace.on("layout-change", () => { this.dress(); this.readFirst(); }));
      this.register(() => workspace.iterateAllLeaves((l) => l.view.contentEl?.removeClass("ll-doc")));
      this.register(() => { for (const { body } of this.docs()) { delete body.dataset.llSkin; body.style.removeProperty("--ll-img"); } });
      this.registerDomEvent(window, "focus", () => this.backIn());
      this.registerDomEvent(window, "online", () => this.queue.retryAll());
      // 笔记里的图片点一下放大；带链接的、画板和编辑按钮不管
      const main = workspace.containerEl.ownerDocument;
      const zoom = (e) => {
        const img = e.target;
        if (!(img instanceof HTMLImageElement) || e.defaultPrevented || !img.closest(".image-embed, .markdown-rendered") || img.closest("a, button, .ll-box, .canvas-node, .lifelog")) return;
        const root = img.closest(".markdown-preview-view, .cm-content") || img.parentElement, all = [...root.querySelectorAll("img")].filter((x) => x.closest(".image-embed, .markdown-rendered") && !x.closest("a"));
        e.preventDefault(); e.stopPropagation();
        new Lightbox(this.app, all.map((x) => x.src), Math.max(0, all.indexOf(img))).open();
      };
      this.registerDomEvent(main, "click", zoom, true);
      this.registerEvent(workspace.on("window-open", (w) => { this.registerDomEvent(w.doc, "click", zoom, true); this.dress(); }));
      // 切回 Obsidian 时过几秒查一次同步，平时每 5 分钟查一次
      this.registerDomEvent(main, "visibilitychange", () => { this.backIn(); if (!main.hidden) window.setTimeout(() => this.checkSync(), 8000); });
      this.registerInterval(window.setInterval(() => this.checkSync(), 5 * 60e3));
      this.today = dayOf(new Date());
      this.registerInterval(window.setInterval(() => this.beat(), 5000));
      // 等开机同步先完成，免得两台设备各写一份小结
      const t = window.setTimeout(() => this.summaries(), 60e3);
      this.register(() => window.clearTimeout(t));
      if (this.settings.openOnStart) await this.openHome();
      this.askPlans(); // 上次没来得及问的
      // 打开时先同步一次。没填过令牌就不打扰
      if (this.gitOn() && this.settings.syncOnStart && this.hasGitToken()) this.syncNow(true);
    });
  }

  openSettings(tab) { this.tab.tab = tab; this.app.setting.open(); this.app.setting.openTabById(this.manifest.id); }
  onunload() { this.toast?.remove(); }
  box() { return (this.toast ||= toast(this.app.workspace.containerEl.ownerDocument)); }
  beat() {
    this.queue.tick();
    this.weather().catch(() => {});
    // 同步下来新的 config.json 后，一分钟内生效
    if (Date.now() > (this.configNext || 0)) { this.configNext = Date.now() + 60e3; this.readConfig(); }
    // 手机切到后台会被系统暂停，不在那时同步；电脑上被别的窗口挡住也算“看不见”，照样要同步
    if (this.gitOn() && this.hasGitToken() && navigator.onLine && !(Platform.isMobile && activeDocument.hidden)) {
      const { syncAfter, syncTimer, syncEvery } = this.settings;
      if (syncAfter && this.auto.due({ jobs: this.pending() })) this.syncNow(true);
      else if (syncTimer && this.auto.look({ minutes: syncEvery, wait: syncAfter })) this.syncNow(true);
    }
    const d = dayOf(new Date());
    if (d !== this.today) { this.today = d; this.refresh(); this.summaries(); }
    else if (this.sumNext && Date.now() > this.sumNext) this.summaries();
  }
  // 插件编号以前叫 life-log：第一次用新编号时，把这台设备上的设置和没做完的任务搬过来。旧文件不动
  async oldData() {
    try {
      const p = `${this.app.vault.configDir}/plugins/life-log/data.json`, { adapter } = this.app.vault;
      const d = (await adapter.exists(p)) ? JSON.parse(await adapter.read(p)) : null;
      return d?.settings && Array.isArray(d.jobs) ? d : null; // 市场里有个同编号的别人的插件，不是我们的就不要
    } catch (e) { console.warn("[生活日志] 旧设置读不了", e.message); return null; }
  }
  // 插件文件夹里的 config.json 会随 git 同步，几台设备共用一个 token
  async readConfig() {
    let t = "";
    try {
      const p = `${this.manifest.dir}/config.json`, { adapter } = this.app.vault;
      if (await adapter.exists(p)) t = String(JSON.parse(await adapter.read(p)).modelscopeToken || "").trim();
    } catch (e) { console.warn("[生活日志] config.json 读不了", e.message); }
    if (t === this.fileToken) return;
    this.fileToken = t;
    if (t) { this.queue.retryAll(); this.refresh(); }
  }
  hasOwnToken() { return !!(this.settings.secret && this.app.secretStorage?.getSecret(this.settings.secret)?.trim()); }
  async setToken(v) {
    if (v) { this.app.secretStorage.setSecret(TOKEN_KEY, v); this.settings.secret = TOKEN_KEY; }
    else { if (this.settings.secret === TOKEN_KEY) this.app.secretStorage.setSecret(TOKEN_KEY, ""); this.settings.secret = ""; } // 以前自己起名存的密钥可能别的插件也在用，只是不再引用
    if (v) this.queue.retryAll();
    await this.persist(); this.refresh();
  }
  searchKey(engine) { return this.app.secretStorage?.getSecret(SEARCH_KEY[engine])?.trim() || ""; }
  setSearchKey(engine, v) { this.app.secretStorage.setSecret(SEARCH_KEY[engine], v); }
  // 搜索和读网页用。老网站有的不是 UTF-8，按它写明的编码来读
  searchOpts() {
    return { engine: this.settings.engine, keys: { any: this.searchKey("any"), baidu: this.searchKey("baidu") }, request: async (x) => {
      const y = await requestUrl({ ...x, throw: false }), type = Object.entries(y.headers || {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] || "";
      let text = "";
      if (!type || /html|text|json/i.test(type)) {
        const set = (type.match(/charset=["']?([\w-]+)/i) || new TextDecoder("latin1").decode(y.arrayBuffer.slice(0, 2048)).match(/<meta[^>]*charset=["']?([\w-]+)/i) || [])[1] || "utf-8";
        try { text = new TextDecoder(set).decode(y.arrayBuffer); } catch { text = y.text; }
      }
      return { status: y.status, type, text };
    } };
  }
  // 设置里的“测试”：真的搜一次
  async testSearch() {
    try { const { list, why } = await webSearch("苏轼", this.searchOpts()); return why ? { ok: false, text: `${why}，会先用${this.settings.engine === "baidu" ? " AnySearch " : "百度"}代替` } : list.length ? { ok: true, text: "好用" } : { ok: false, text: "没有搜到东西" }; } catch (e) { return { ok: false, text: e.message }; }
  }
  // 智能填充的总开关。关掉以后拿不到 token，任何内容都发不出去
  smart() { return this.settings.smart !== false; }
  pending() { return this.smart() ? this.queue.h.jobs.length : 0; }
  token() {
    if (!this.smart()) return "";
    const s = this.settings.secret && this.app.secretStorage?.getSecret(this.settings.secret);
    if (s) return s.trim();
    if (this.fileToken) return this.fileToken;
    return (Platform.isDesktopApp && typeof process !== "undefined" && process.env?.MODELSCOPE_API_KEY) || "";
  }
  // 魔粒要当天登录魔搭才发。点了链接去领，回到 Obsidian 就接着处理没做完的
  creditLink(el, text) {
    const a = el.createEl("a", { text, href: CREDITS });
    a.addEventListener("click", () => { this.wentOut = true; });
    return a;
  }
  backIn() {
    if (!this.wentOut || activeDocument.hidden) return;
    this.wentOut = false;
    this.book.unlimit(); this.queue.retryAll(); this.refresh();
    if (this.sumNext) this.summaries();
  }
  tellLimited(e) {
    const d = dayOf(new Date());
    this.data.limitError = e?.message || ""; // 只留在本机，以后好把“没魔粒”和“太忙”分得更准
    if (this.data.limitDay === d) return; // 一天只说一次
    this.data.limitDay = d; this.persist();
    const f = createFragment(), x = f.createDiv({ text: e?.broke ? "魔粒已耗光，请" : "魔粒可能已耗光，请", cls: "ll-nline" });
    this.creditLink(x, "登录").addClass("ll-nlink");
    x.appendText("领取今日免费魔粒");
    new Notice(f, 5000);
    x.closest(".notice")?.addClass("ll-low");
  }
  tell(m) {
    if (this.told === m && Date.now() - this.toldAt < 30 * 60e3) return;
    this.told = m; this.toldAt = Date.now();
    new Notice(`生活日志：${m}`, 8000);
  }
  // 日志、资料有改动迟迟没传上去（比如刚写完就关了 Obsidian），就补一次自动上传。不弹提醒
  async checkSync() {
    if (!this.canAuto()) return null;
    const repo = await readRepo(this.app.vault.adapter), now = Date.now();
    if (!repo) return null;
    const mine = [`${normalizePath(this.settings.folder)}/`, `${NOTE_DIR}/`];
    const files = this.app.vault.getFiles().filter((f) => mine.some((d) => f.path.startsWith(d))).map((f) => ({ path: f.path, mtime: f.stat.mtime }));
    // 文件动过但内容没变时，同步不会留下新记录，所以也看上次同步成功的时间
    const s = syncState({ ...repo, lastAt: Math.max(repo.lastAt, this.data.syncedAt || 0), files, now });
    if (s.bad) this.auto.dirtyAt ||= now;
    return s;
  }
  // 用不用 git 的总开关。笔记库用了 git 时，手机默认打开；电脑上一般有 Git 插件，默认关闭。每台设备各存各的
  gitOn() { return this.settings.gitSync ?? (Platform.isMobile && this.hasRepo); }
  // 按钮只管显不显示，藏起来也照常自动同步
  showSync() { return this.gitOn() && this.settings.syncButton !== false; }
  gitToken() { return this.app.secretStorage?.getSecret(GIT_KEY) || ""; }
  setGitToken(v) { this.app.secretStorage.setSecret(GIT_KEY, v); }
  // 设置里的“测试”。返回 { ok, text }，text 说清是哪边的问题、该怎么办
  async testGit() {
    try { await testRemote({ request: requestUrl, url: this.remote, token: this.gitToken() }); return { ok: true, text: "好用，可以同步" }; } catch (e) {
      if (!e.kind || e.why) console.error("[生活日志] 测试 git", e.why || e);
      return { ok: false, text: e.kind ? `${e.message}${e.kind === "network" ? "，过会儿再试" : ""}` : "没有测成，检查一下地址" };
    }
  }
  async testAI() {
    if (!this.token()) return { ok: false, text: "还没有填魔搭 token" };
    const e = await this.ai.test();
    if (!e) this.queue.retryAll();
    await this.persist(); this.refresh();
    if (!e) return { ok: true, text: "好用，可以智能填充" };
    console.error("[生活日志] 测试魔搭", e.message);
    return { ok: false, text: e.broke ? "token 没问题，魔粒用完了，先登录魔搭领取" : { token: "token 不对，或者魔搭账号还没绑定阿里云、没实名", limited: "魔搭限流了，过会儿再试", network: "连不上魔搭，检查一下网络" }[e.kind] || "魔搭那边出了问题，过会儿再试" };
  }
  async setRemote(v) { await setRemote(this.app.vault.adapter, v); this.remote = v; }
  where() { return parseRemote(this.remote || ""); }
  hasGitToken() { return !!this.gitToken(); }
  askGitToken() {
    new InputModal(this.app, { title: "填写 git 令牌", secret: true, hint: "在你的 git 网站的设置里新建一个访问令牌，要能读写笔记仓库。只存在这台设备的密钥存储里，不写进笔记，也不会同步。", ok: "保存并同步", done: (v) => {
      if (!v.trim()) return;
      this.app.secretStorage.setSecret(GIT_KEY, v.trim());
      this.syncNow();
    } }).open();
  }
  // 在 Obsidian 里直接同步，屏幕下方显示进度
  // 记完自动上传：git 同步开着、填了令牌、没关掉开关
  canAuto() { return this.gitOn() && this.settings.syncAfter && this.hasGitToken(); }
  // auto：打开时、记完、定时的自动同步，不弹进度，按钮也不转；只有手动点的才显示（loud）
  async syncNow(auto) {
    if (!this.gitOn()) return;
    if (this.syncing) {
      // 后台正悄悄忙着时点了按钮：正在同步就把进度亮出来，正在整理就排在后面
      if (!auto && !this.loud) { this.loud = true; this.syncNext = this.syncing === "tidy"; this.box().busy(this.step || "正在同步"); this.refresh(); }
      return;
    }
    const token = this.app.secretStorage?.getSecret(GIT_KEY);
    if (!token) return this.askGitToken();
    this.syncing = "sync"; this.loud = !auto; this.step = ""; if (this.loud) this.refresh();
    const t = this.box(), was = this.auto.error;
    let ok = false;
    const began = Date.now();
    this.auto.begin();
    try {
      const r = await syncRepo({ adapter: this.app.vault.adapter, request: requestUrl, token, win: Platform.isWin, folder: normalizePath(this.settings.folder), lock: (f) => this.serial(f), say: (x) => { this.step = x; if (this.loud) t.busy(x); }, message: Platform.isMobile ? "手机同步" : "电脑同步" });
      const what = [r.sent && `传上去 ${r.sent} 个文件`, r.got && `收到 ${r.got} 个文件`].filter(Boolean).join("，"), left = this.pending();
      if (this.loud) t.done(`同步完成${what ? "，" + what : "，没有新内容"}${left ? (this.canAuto() ? "。还有内容在智能填充，好了会自动再传" : "。还有内容在智能填充，好了再同步一次") : ""}`);
      ok = true;
      this.auto.done(r.files); this.data.syncedAt = began; this.persist();
      if (r.got) this.reindexSoon(false);
      if (r.files.some((f) => f.startsWith(`${this.manifest.dir}/`) && /\.(js|css)$/.test(f))) new Notice("生活日志插件有新版本，关掉 Obsidian 再打开就生效。", 10000);
    } catch (e) {
      this.auto.fail(e);
      if (!e.kind || e.kind === "network") console.error("[生活日志] 同步", e.why || e); // 技术原因留在控制台，界面上只说要不要动手
      // 自动同步没成也不出声；只有要人动手的（令牌、冲突、仓库）说一次，同样的话不重复
      if (this.loud || (["token", "conflict", "repo"].includes(e.kind) && e.message !== was)) t.fail(`${e.message}${e.kind === "network" ? `，笔记都在，${this.canAuto() || this.settings.syncTimer ? "稍后会自动再试" : "过会儿再同步一次"}` : ""}`);
      if (e.kind === "token" && this.loud) this.askGitToken();
    } finally { auto = !this.loud; this.syncing = this.loud = false; this.refresh(); this.checkSync(); }
    if (ok) window.setTimeout(() => this.checkGit(auto).catch((e) => console.warn("[生活日志] 检查 .git", e.message)), 4000);
  }
  // 每次同步后数一下 .git 里的小文件，多了就自动整理；关掉自动的话只提醒，点“以后再说”三天内不再提
  async checkGit(auto) {
    if (this.syncing || Date.now() < (this.data.tidyNext || 0)) return;
    const c = await gitClutter(this.app.vault.adapter);
    if (!c?.need || this.syncing) return;
    if (this.settings.autoTidy) return this.tidyGit(true);
    if (auto) return; // 自动同步后不弹出来问，等手动同步时再问
    this.box().ask(`.git 里攒了 ${c.count} 个小文件，整理一下，同步会快一些。现有的笔记和图片都不会删${this.keepMonths() ? `，只清掉手机上 ${this.keepMonths()} 个月以前的旧版本` : ""}。`, [["以后再说", () => { this.data.tidyNext = Date.now() + 3 * DAY_MS; this.persist(); }], ["整理", () => this.tidyGit()]]);
  }
  // 只有手机会清旧历史，电脑和服务器一直留着全部
  keepMonths() { return Platform.isMobile ? Number(this.settings.keepMonths) || 0 : 0; }
  async tidyGit(auto) {
    if (this.syncing) { new Notice("正在同步，稍等再整理"); return; }
    this.syncing = "tidy"; this.loud = !auto; this.step = "正在整理，好了就同步"; if (this.loud) this.refresh();
    const t = this.box();
    try {
      if (!auto) t.busy("正在检查");
      const r = await tidyRepo({ adapter: this.app.vault.adapter, months: this.keepMonths(), say: (x) => auto || t.busy(x) });
      const mb = r.freed / 1048576;
      if (auto && (await gitClutter(this.app.vault.adapter))?.need) { this.data.tidyNext = Date.now() + DAY_MS; this.persist(); } // 没整理干净也别每次同步都重来
      if (!auto) t.done(r.after < r.before || r.cut ? `整理好了，小文件从 ${r.before} 个变成 ${r.after} 个${r.cut ? `，清掉了 ${this.keepMonths()} 个月以前的旧版本${mb >= 0.1 ? `，腾出 ${mb.toFixed(1)} MB` : ""}` : ""}` : "已经很整齐，不用整理");
    } catch (e) {
      if (!e.kind) console.error("[生活日志] 整理", e);
      // 自动整理没成：别的程序正在同步就下次再说，其他原因隔一天再试
      if (!auto) t.fail(e.message);
      else if (e.kind !== "busy") { this.data.tidyNext = Date.now() + DAY_MS; this.persist(); }
    } finally {
      const next = this.syncNext;
      this.syncing = this.loud = this.syncNext = false; this.refresh();
      if (next) this.syncNow();
    }
  }
  persist() {
    const old = dayOf(new Date(Date.now() - 14 * DAY_MS));
    for (const k of Object.keys(this.data.imageDays)) if (k < old) delete this.data.imageDays[k];
    for (const [k, u] of Object.entries(this.data.undo)) if (Date.now() - u.at > 30 * DAY_MS) delete this.data.undo[k];
    return this.saveData(this.data);
  }

  async openHome() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      const cur = workspace.getMostRecentLeaf();
      leaf = cur?.view?.getViewType() === "empty" ? cur : workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await workspace.revealLeaf(leaf);
  }
  refresh() {
    window.clearTimeout(this.rt);
    this.rt = window.setTimeout(() => { this.dress(); for (const b of this.blocks) b(); this.redrawNotes(); for (const l of this.app.workspace.getLeavesOfType(VIEW)) l.view.refresh?.(); }, 60);
  }

  // ---------- 索引 ----------
  dirOf(day) { return normalizePath(`${this.settings.folder}/${day.slice(0, 4)}`); }
  pathOf(day) { return `${this.dirOf(day)}/${day}.md`; }
  dayFromPath(p) { const m = p.match(/^(.*)\/\d{4}\/(\d{4}-\d{2}-\d{2})\.md$/); return m && m[1] === normalizePath(this.settings.folder) ? m[2] : null; }
  sumFromPath(p) { return p.startsWith(normalizePath(this.settings.folder) + "/") ? sumKey(p) : null; }

  async reindex() {
    this.days.clear(); this.sums.clear(); this.notes.clear(); this.todoFiles.clear();
    await Promise.all(this.app.vault.getMarkdownFiles().map((f) => this.loadDay(f)));
    if (!this.days.size && !this.moving && (await this.followFolder())) return this.reindex();
    this.refresh();
  }
  reindexSoon(links) {
    this.linksDirty ||= links;
    window.clearTimeout(this.it);
    this.it = window.setTimeout(async () => { await this.reindex(); if (this.linksDirty) { this.linksDirty = false; await this.serial(async () => { await this.reindex(); await this.relink(); }); } }, 300);
  }

  async loadDay(file) {
    if (this.isNote(file.path)) { const c = await this.app.vault.cachedRead(file); this.notes.set(file.path, { ...splitNote(c), aliases: getAliases(c), at: file.stat.mtime }); return null; }
    if (isTodoPath(file.path)) { this.todoFiles.set(file.path, parseTodos(await this.app.vault.cachedRead(file))); return null; }
    const day = this.dayFromPath(file.path), sum = !day && this.sumFromPath(file.path);
    if (!day && !sum) return null;
    const c = await this.app.vault.cachedRead(file);
    const fm = c.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    if (sum) { this.sums.set(sum, c.replace(/^---[\s\S]*?\n---\r?\n/, "").trim()); return null; }
    const meta = Object.fromEntries(fm.split(/\r?\n/).map((l) => l.match(/^([^:]+):\s*(.*)$/)).filter(Boolean).map((m) => [m[1].trim(), m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]));
    const rec = { day, path: file.path, entries: parseDay(c), meta };
    this.days.set(day, rec);
    return rec;
  }
  async onFile(f) {
    if (!(f instanceof TFile) || f.extension !== "md") return;
    const was = this.notes.get(f.path)?.aliases.join("\n"), rec = await this.loadDay(f);
    // 直接在资料属性里改了别名，停笔几秒后重新扫描
    if (was !== undefined && was !== this.notes.get(f.path)?.aliases.join("\n")) { window.clearTimeout(this.at); this.at = window.setTimeout(() => this.serial(async () => { await this.relink(); await this.recheck(f.path); }), 3000); }
    if (rec) this.noticeEdits(rec);
    if (rec || this.sumFromPath(f.path) || this.isNote(f.path) || isTodoPath(f.path)) this.refresh();
  }
  // 本机写的记录后来改了原文，停笔 30 秒后重新判断
  noticeEdits(rec) {
    let dirty = false;
    for (const e of rec.entries) {
      const old = e.id && this.data.hashes[e.id];
      if (!old || old === hash(e.text)) continue;
      this.data.hashes[e.id] = hash(e.text);
      dirty = true;
      const first = this.queue.find(e.id, "analyze"), art = this.queue.find(e.id, "image");
      if (art && !art.taskId) delete art.prompt; // 还没提交的配图，按新内容重写描述
      if (!e.private && e.text) this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "analyze", noImage: first ? first.noImage : true, nextAt: Date.now() + 30e3 });
    }
    if (dirty) { this.persist(); this.serial(() => this.relink([rec])); }
  }

  all() { return [...this.days.values()].sort((a, b) => b.day.localeCompare(a.day)); }
  count(key) {
    const n = new Map();
    for (const d of this.days.values()) for (const e of d.entries) if (!e.private) for (const t of new Set(key === "people" ? e.people.map((x) => this.person(x)) : e[key])) n.set(t, (n.get(t) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }
  knownTags() { return this.count("tags").slice(0, 40).map((x) => x[0]); }

  // ---------- 写入 ----------
  serial(fn) { const p = this.lock.then(() => this.linksDone()).then(fn); this.lock = p.catch(() => {}); return p; }
  // 用户给文件改名后，Obsidian 先记下每个链接的位置，再弹框问要不要更新，点了才写。这期间动了日志，它就会写错地方，把编号写坏，所以等它写完
  async linksDone() {
    const q = this.app.fileManager.updateQueue; // 没有公开的接口，哪天没了就不等
    if (typeof q?.queue !== "function") return;
    let done = false;
    const p = Promise.resolve(q.queue(async () => {})).catch(() => {}).then(() => { done = true; });
    // 框一直开着就一直等；没有框还等了 20 秒，多半是别的原因卡住了，不再等
    for (let n = 0; !done && n < 40;) { await Promise.race([p, new Promise((r) => window.setTimeout(r, 500))]); n = this.app.workspace.containerEl.ownerDocument.querySelector(".modal-container") ? 0 : n + 1; }
  }
  // 日志文件夹改名：文件整个移过去，链接、待处理任务和撤销记录一起改。返回空字符串表示成功，否则是原因
  moveFolder(to) {
    return this.serial(async () => {
      const { vault } = this.app, old = normalizePath(this.settings.folder), src = vault.getFolderByPath(old), all = vault.getFiles().filter((f) => f.path.startsWith(old + "/"));
      this.moving = true;
      try {
        if (src && all.length) {
          const same = all.find((f) => vault.getAbstractFileByPath(to + f.path.slice(old.length)));
          if (same) return `“${to}”里已经有 ${same.path.slice(old.length + 1)}，没有移动`;
          if (!vault.getAbstractFileByPath(to)) { if (to.includes("/")) await this.folder(to.slice(0, to.lastIndexOf("/"))); await vault.rename(src, to); }
          else for (const f of all) { const p = to + f.path.slice(old.length); await this.folder(p.slice(0, p.lastIndexOf("/"))); await vault.rename(f, p); }
        }
        this.settings.folder = to;
        const { jobs, undo } = this.data;
        for (const j of jobs) Object.assign(j, relinkData(j, old, to)); // 队列里正拿着这些对象，就地改
        for (const k of Object.keys(undo)) undo[k] = relinkData(undo[k], old, to);
        await this.persist();
        for (const f of vault.getMarkdownFiles()) {
          const was = await vault.read(f), now = relinkText(was, old, to);
          if (now === was) continue;
          await vault.process(f, (c) => relinkText(c, old, to));
          for (const u of Object.values(undo)) if (u.path === f.path && u.after === hash(was)) u.after = hash(now);
        }
        await this.persist();
        return "";
      } catch (e) { console.error("[生活日志] 移动日志文件夹", e); return `没有移完：${e.message}。再改一次名字会接着移`; } finally { this.moving = false; await this.reindex(); }
    });
  }
  // 别的设备改了日志文件夹的名字，同步过来后跟着改。只认有我们编号的日志
  async followFolder() {
    const { vault } = this.app, found = [];
    for (const [dir, paths] of dayFolders(vault.getMarkdownFiles().map((f) => f.path))) {
      const f = vault.getFileByPath(paths[0]);
      if (f && /^\^log-/m.test(await vault.cachedRead(f))) found.push(dir);
    }
    if (found.length !== 1 || found[0] === normalizePath(this.settings.folder)) return false;
    const old = normalizePath(this.settings.folder);
    this.settings.folder = found[0];
    for (const j of this.data.jobs) Object.assign(j, relinkData(j, old, found[0]));
    for (const k of Object.keys(this.data.undo)) this.data.undo[k] = relinkData(this.data.undo[k], old, found[0]);
    await this.persist();
    new Notice(`日志文件夹跟着改成了“${found[0]}”`);
    return true;
  }
  async folder(path) {
    let cur = "";
    for (const part of path.split("/")) {
      cur = cur ? `${cur}/${part}` : part;
      if (!(await this.app.vault.adapter.exists(cur))) await this.app.vault.createFolder(cur);
    }
  }
  async dayFile(day) {
    const path = this.pathOf(day), f = this.app.vault.getFileByPath(path);
    if (f) return f;
    await this.folder(this.dirOf(day));
    const city = this.settings.city ? `地点: ${JSON.stringify(this.settings.city)}\n` : "";
    return this.app.vault.create(path, `---\n日期: ${day}\n${city}---\n`);
  }

  // 私密又明说是资料：不经过 AI，直接在本机存
  fileSecret(job, text) {
    const hit = this.linksFor(text)[0]?.split("/");
    return this.toNote(job, hit?.length === 3 ? { kind: hit[1], title: hit[2] } : { kind: "概念", title: safeTitle(stripDeclare(text)) }, text, true);
  }
  async addEntry({ text, files = [], isPrivate = false }) {
    const job = await this.serial(async () => {
      const now = new Date(), day = dayOf(now), file = await this.dayFile(day);
      const taken = new Set(parseDay(await this.app.vault.read(file)).map((e) => e.id));
      const id = newId(now, taken), images = [], others = [];
      for (const [i, f] of files.entries()) {
        const no = `${id.slice(4)}${i ? "-p" + (i + 1) : ""}`, path = f.type.startsWith("image/") ? await this.putImage(day, no, f, 1600) : await this.putFile(day, no, f);
        (isPic(path) ? images : others).push(path);
      }
      const cut = splitTail(tidy(text));
      const e = blankEntry({ id, time: timeOf(now), text: tidy(cut.text), images: [...cut.images, ...images], files: others, private: isPrivate, links: this.linksFor(text) });
      this.data.hashes[id] = hash(e.text);
      if (e.text && !isPrivate) this.queue.add({ id, path: file.path, day, kind: "analyze", act: true });
      await this.app.vault.process(file, (c) => appendEntry(c, e));
      await this.persist();
      await this.loadDay(file);
      this.refresh();
      this.queue.tick();
      this.weather().catch(() => {});
      return { id, path: file.path, day };
    });
    if ((isPrivate || !this.smart()) && declared(text)) await this.fileSecret(job, tidy(splitTail(tidy(text)).text));
    await this.dropLoose(text);
    return job.id;
  }
  // 附件原样保存，保留原来的文件名
  async putFile(day, no, f) {
    const dir = `${this.dirOf(day)}/附件`, m = f.name.match(/^(.*?)(\.\w{1,10})?$/s);
    await this.folder(dir);
    const path = `${dir}/${no}-${cleanTitle(m[1]) || "文件"}${m[2] || ""}`;
    await this.app.vault.createBinary(path, await f.arrayBuffer());
    return path;
  }
  // 写日志时选的图片马上存好，正文里才看得见。读不了的格式返回 null，当附件处理
  async stash(f) {
    const now = new Date(), path = await this.putImage(dayOf(now), `${newId(now).slice(4)}-p`, f, 1600);
    if (!isPic(path)) { await this.trash([path]); return null; }
    this.data.loose.push(path);
    await this.persist();
    return path;
  }
  // 选了又去掉的、没写完就关掉的图片，没有哪条日志用到就清掉
  async dropLoose(text = "") {
    const all = this.data.loose;
    if (!all.length) return;
    // 别的输入框里放了图、还没发出去的，不能清
    const drafts = [...new Set([document, activeDocument])].flatMap((d) => [...d.querySelectorAll(".ll-comp textarea, .ll-modal textarea")].map((x) => x.value)).join("\n");
    const used = new Set([...picsIn(text), ...picsIn(drafts), ...this.all().flatMap((r) => r.entries.flatMap((e) => [...e.images, ...picsIn(e.text)]))]), inNotes = [...this.notes.values()].map((n) => [n.body, ...n.records.flatMap((r) => [r.text, ...r.images])].join("\n")).join("\n");
    this.data.loose = [];
    await this.trash(all.filter((p) => !used.has(p) && !inNotes.includes(p)));
    await this.persist();
  }
  async putImage(day, name, blob, max) {
    const dir = `${this.dirOf(day)}/附件`;
    await this.folder(dir);
    const { data, ext } = await shrink(blob, max);
    let path = `${dir}/${name}.${ext}`;
    for (let i = 2; await this.app.vault.adapter.exists(path); i++) path = `${dir}/${name}-${i}.${ext}`;
    await this.app.vault.createBinary(path, data);
    return path;
  }
  async change(path, id, fn) {
    const f = this.app.vault.getFileByPath(path);
    if (!f) return;
    await this.linksDone();
    await this.app.vault.process(f, (c) => updateEntry(c, id, fn));
    await this.loadDay(f);
    this.refresh();
  }
  async readEntry(job) {
    const f = this.app.vault.getFileByPath(job.path);
    return f ? parseDay(await this.app.vault.read(f)).find((e) => e.id === job.id) : null;
  }
  applyAnalysis(job, r, text) {
    return this.change(job.path, job.id, (e) => {
      if (e.private || e.text !== text) return undefined;
      if (!e.manual.includes("心情")) e.mood = r.mood;
      if (!e.manual.includes("标签")) e.tags = r.tags;
      e.people = r.people;
      e.links = this.linksFor(e.text, e.people);
      return e;
    });
  }
  async saveImage(job, url) {
    const x = await requestUrl({ url, throw: false });
    if (x.status !== 200) throw new Error(`下载配图失败 ${x.status}`);
    const before = await this.readEntry(job);
    if (!before || (before.private && !job.manual)) return;
    const path = await this.putImage(job.day, `${job.id.slice(4)}-ai`, new Blob([x.arrayBuffer]), 1024);
    let used = false;
    await this.change(job.path, job.id, (e) => {
      const photos = e.images.filter((p) => !isAI(p));
      if (!bare(e) && !job.replace) return undefined;
      used = true;
      return { ...e, images: [...photos, path] };
    });
    if (!used) return this.trash([path]);
    if (job.replace) await this.trash(before.images.filter(isAI));
  }
  async trash(paths) {
    for (const p of paths) { const f = this.app.vault.getFileByPath(p); if (f) await this.app.fileManager.trashFile(f); }
  }

  // ---------- 待办 ----------
  // 所有待办，当前的和归档的都在；几份里有同一条时留最后改过的
  todos() { return [...newest([...this.todoFiles].sort(([a], [b]) => (a === TODO_FILE ? -1 : b === TODO_FILE ? 1 : a.localeCompare(b))).map(([f, x]) => [f, x.list])).values()].flat(); }
  // fn(全部待办, 现在) → 改好的全部待办。改完按规则分到当前文件和各年归档，只写有变化的文件
  changeTodos(fn) {
    return this.serial(async () => {
      const { vault } = this.app, now = new Date(), was = new Map();
      for (const f of vault.getMarkdownFiles().filter((x) => isTodoPath(x.path))) { const c = await vault.read(f); was.set(f.path, c); this.todoFiles.set(f.path, parseTodos(c)); }
      const before = this.todos(), after = fn(before, now), { keep, move } = split(after, now);
      const want = new Map([...move].map(([y, l]) => [archiveOf(y), l]));
      for (const p of was.keys()) if (!want.has(p)) want.set(p, []);
      want.delete(TODO_FILE); want.set(TODO_FILE, keep); // 先写归档，再从当前文件里拿掉，中途断了也不会丢
      for (const [p, list] of want) {
        const head = this.todoFiles.get(p)?.head ?? (p === TODO_FILE ? "# 待办" : `# ${p.slice(-7, -3)} 年结束的待办`), old = was.get(p), text = writeTodos({ head, list });
        if (old === undefined ? !list.length : JSON.stringify(parseTodos(old).list) === JSON.stringify(list) && list.every((t) => old.includes(`^${t.id}`))) continue;
        let f = vault.getFileByPath(p);
        if (!f) { await this.folder(p.slice(0, p.lastIndexOf("/"))); f = await vault.create(p, text); } else await vault.process(f, (c) => (c === old ? text : mergeTodos(old, text, c))); // 这一瞬间又被改过，就合起来
        this.todoFiles.set(p, parseTodos(await vault.read(f)));
      }
      this.refresh();
      return { before, after };
    });
  }
  addTodo(o) { return this.changeTodos((l, now) => addTodo(l, o, now)); }
  setTodo(id, status) { return this.changeTodos((l, now) => setStatus(l, id, status, now)); }
  skipTodo(id) { return this.changeTodos((l, now) => skipTodo(l, id, now)); }
  removeTodo(id) { return this.changeTodos((l) => removeTodo(l, id)); }
  newTodo(parent = "") { new TodoModal(this.app, { todo: blankTodo({ parent }), list: this.todos(), done: (o) => this.addTodo(o) }).open(); }
  editTodo(id) {
    const todo = this.todos().find((x) => x.id === id);
    // 状态单独改，重复的、带子任务的才会按规则走
    if (todo) new TodoModal(this.app, { todo, list: this.todos(), done: ({ status, ...o }) => this.changeTodos((l, now) => setStatus(editTodo(l, id, o, now), id, status, now)) }).open();
  }
  async openTodoFile() { if (!this.app.vault.getFileByPath(TODO_FILE)) { await this.folder("待办"); await this.app.vault.create(TODO_FILE, writeTodos({ head: "# 待办", list: [] })); } return this.back.open(TODO_FILE); }
  openSource(source) { const [path, id] = source.split("#^"), day = this.dayFromPath(`${path}.md`); if (day && this.days.get(day)?.entries.some((e) => e.id === id)) this.showEntry(day, id); else new Notice("原来的日志已经不在了"); }
  // 把几条待办变回 before 里的样子
  undoTodos(before, ids) { return this.changeTodos((l) => { const old = new Map(before.filter((t) => ids.includes(t.id)).map((t) => [t.id, t])), left = l.filter((t) => !ids.includes(t.id) || old.has(t.id)).map((t) => old.get(t.id) || t); return [...left, ...[...old.values()].filter((t) => !left.some((x) => x.id === t.id))]; }); }
  async answerAsk(a, id) {
    this.data.asks = this.data.asks.filter((x) => x !== a);
    await this.persist();
    if (id) await this.setTodo(id, a.status); else this.refresh();
  }
  // 早期试用版把待办存在插件数据里，搬到文件
  async moveOldTodos() {
    const old = this.data.todos;
    if (!old) return;
    if (old.length) await this.changeTodos((l, now) => old.filter((t) => t.text && !l.some((x) => x.id === t.id)).reduce((x, t) => addTodo(x, { id: t.id, text: t.text, status: STATUS[t.status] ? t.status : "todo", plan: t.start, due: t.end, repeat: t.repeat, closedAt: t.status === "done" ? String(t.doneAt || now.toISOString()).slice(0, 16).replace("T", " ") : "" }, now), l));
    delete this.data.todos;
    await this.persist();
  }
  // 小助手处理一条日志：查资料、加待办、改待办
  async runAgent(job, entry) {
    const r = await runAgent({
      text: dropPics(entry.text), want: job.want, find: job.find, now: new Date(`${job.day}T${entry.time}:00`), // “明天”从写日志那天算起
      todos: this.todos(), titles: this.noteTitles().map((t) => t.title), kinds: this.kinds(), notes: [...this.notes].filter(([p]) => p.split("/").length === 3).map(([p, n]) => ({ id: p, kind: p.split("/")[1], title: titleOf(p), aliases: n.aliases, body: n.body.split("\n").filter((l) => !isMedia(l)).join(" ") })), source: `${job.path.slice(0, -3)}#^${job.id}`,
      ask: (m, t) => this.ai.step(m, t),
      search: (q, first) => lookUp(q, { ...this.searchOpts(), official: first }),
      read: (url) => readPage(url, this.searchOpts().request),
    });
    const now = await this.readEntry(job);
    if (!this.queue.alive(job) || !now || now.private || now.text !== entry.text || this.data.acted[job.id]) return; // 等的时候改过或删了
    this.data.acted[job.id] = Date.now();
    await this.persist();
    await this.applyOps(r);
    if (r.asks.length) new Notice("有一条日志说到了待办的进展，拿不准是哪条，到“待办”里选一下。", 8000);
    if (r.note) {
      const names = new Set([...this.notes.keys()].flatMap((p) => this.namesOf(p)).map((x) => x.toLowerCase())), note = { ...r.note, aliases: r.note.aliases.filter((x) => !names.has(x.toLowerCase())) }; // 别名撞上别的资料时不要，免得把两份并到一起
      // 整条都是这个请求才换成一行链接；还写了别的事的，日志原样留着
      await this.toNote(job, note, entry.text, false, { text: r.note.text, keep: !r.whole || !!r.ops.length || !!r.asks.length });
    } else if (r.sorry) new Notice(`没有填成资料：${r.sorry}`, 8000);
    if (r.missed) new Notice(`没有整理资料：${r.missed}`, 8000);
    if (r.plans.length) { this.data.plans.push(...r.plans.map((p) => ({ ...p, log: { path: job.path, id: job.id, text: entry.text } }))); await this.persist(); this.askPlans(); }
  }
  // 整理资料前一件一件地问，点了确定才动。没来得及回答就关了 Obsidian，下次打开再问
  askPlans() {
    const { plans } = this.data;
    while (plans.length && !plans[0].ids.every((p) => this.app.vault.getFileByPath(p))) plans.shift(); // 问之前资料已经变了
    if (this.asking || !plans.length) return;
    this.asking = true;
    const plan = plans[0];
    new AskModal(this.app, planText(plan, !this.kinds().includes(plan.kind)), async (yes) => {
      plans.splice(plans.indexOf(plan), 1);
      await this.persist();
      // 一条日志吩咐了几件：都办成了，办最后一件时才把日志拿掉；有一件没办，就留着
      const more = plans.filter((p) => plan.log && p.log?.id === plan.log.id);
      if (!(yes && (await this.tidyNotes({ ...plan, whole: plan.whole && !more.length })))) for (const p of more) p.whole = false;
      this.asking = false;
      this.askPlans();
    }).open();
  }
  // 把小助手想好的待办改动写进文件，给个撤销
  async applyOps(r) {
    if (r.ops.length) {
      const { before, after } = await this.changeTodos((l, at) => r.ops.reduce((x, op) => op(x, at), l)), old = new Map(before.map((t) => [t.id, JSON.stringify(t)]));
      const ids = after.filter((t) => old.get(t.id) !== JSON.stringify(t)).map((t) => t.id);
      this.tellUndo(r.did.join("\n"), () => this.undoTodos(before, ids));
    }
    if (r.asks.length) { this.data.asks.push(...r.asks); await this.persist(); this.refresh(); }
  }
  // 待办框里说一句话，自动拆好。一句一句按顺序来；没连上、太慢就照原话加，不会丢
  async sayTodo(text) {
    if (!this.smart() || !this.token()) return this.addTodo({ text });
    const one = { text };
    this.data.saying.push(one);
    await this.persist(); this.refresh();
    this.talk = (this.talk || Promise.resolve()).then(() => this.sayOne(one)).catch((e) => console.error("[生活日志] 加待办", e));
    return this.talk;
  }
  async sayOne(one) {
    let r = null, timer;
    try {
      r = await Promise.race([runAgent({ text: one.text, want: ["todo"], direct: true, todos: this.todos(), ask: (m, t) => this.ai.step(m, t) }), new Promise((_, no) => { timer = window.setTimeout(() => no(new Error("等太久了")), 45e3); })]);
    } catch (e) { console.warn("[生活日志] 待办没拆成，照原话加", e.message); } finally { window.clearTimeout(timer); }
    if (!r) { await this.addTodo({ text: one.text }); new Notice("这次没能自动拆，先照原话加上了。点右边的“…”可以改。", 8000); }
    else if (r.ops.length || r.asks.length) await this.applyOps(r);
    else this.tellUndo(`没有对得上的待办：${one.text}`, () => this.addTodo({ text: one.text }), "当成新的加上");
    this.data.saying = this.data.saying.filter((x) => x !== one);
    await this.persist(); this.refresh();
  }
  // 上次说了还没拆完就关了 Obsidian 的，照原话加上
  async lateTodos() {
    const { saying } = this.data;
    if (!saying.length) return;
    this.data.saying = [];
    for (const x of saying) await this.addTodo({ text: x.text });
    await this.persist();
  }
  tellUndo(text, undo, label = "撤销") {
    const n = new Notice("", 10000), el = n.messageEl || n.noticeEl;
    el.createDiv({ text, cls: "ll-pre" });
    el.createEl("button", { text: label }).onclick = async () => { n.hide(); if ((await undo()) !== false && label === "撤销") new Notice("已撤销"); };
  }

  // ---------- 资料 ----------
  // 默认四类，加上“资料”下面用户自己建的文件夹
  kinds() { return [...new Set([...KINDS, ...(this.app.vault.getFolderByPath(NOTE_DIR)?.children || []).filter((x) => x.children && x.name !== "附件").map((x) => x.name).sort((a, b) => a.localeCompare(b, "zh"))])]; }
  isNote(p) { return p.startsWith(`${NOTE_DIR}/`) && p.endsWith(".md"); }
  noteTitles() { return [...this.notes].filter(([, l]) => l.body || waiting(l).length).map(([p, l]) => ({ title: titleOf(p), aliases: l.aliases })).slice(-80); }
  // 这份资料的所有叫法，第一个是正式名称
  namesOf(path) { const p = path.replace(/\.md$/, "") + ".md"; return [titleOf(p), ...(this.notes.get(p)?.aliases || [])]; }
  // 把别名换成正式名称，用来合并统计
  person(name) { for (const p of this.notes.keys()) if (p.startsWith(`${NOTE_DIR}/人物/`) && this.namesOf(p).includes(name)) return titleOf(p); return name; }
  // 先写进资料，再把日志里的那条换成一行链接；中途原文变了就撤回
  // fill：{ text 查来的内容, keep 日志原样留着 }，没有就是把日志原文存进去
  async toNote(job, { kind, title, aliases = [], clean = "", newKind = "" }, text, manual, fill) {
    let from = text;
    // 手动存的没经过分析，存之前让魔搭整理一下；私密的不发出去，整理不成就照原话存
    if (manual && !fill && this.token()) {
      const e = await this.readEntry(job);
      if (e?.text && !e.private) {
        from = e.text;
        const n = new Notice("正在整理…", 0);
        try { clean = await this.ai.tidy(dropPics(stripDeclare(e.text))); } catch (x) { console.warn("[生活日志] 没整理成，照原话存", x.message); } finally { n.hide(); }
      }
    }
    return this.serial(async () => {
      const e = await this.readEntry(job), { vault } = this.app, name = cleanTitle(title);
      if (!e || !name || !e.text || e.note || (text !== undefined && e.text !== text) || (e.private && !manual)) return false;
      // 称呼已经是别人的别名（比如有两个姐姐），就不再加，免得把两个人并成一份
      const taken = aliases.map((a) => [a, isKin(a) && [...this.notes.keys()].find((p) => p.startsWith(`${NOTE_DIR}/人物/`) && titleOf(p) !== a && titleOf(p) !== name && this.namesOf(p).includes(a))]).filter(([, p]) => p);
      if (taken.length) { aliases = aliases.filter((a) => !taken.some(([x]) => x === a)); new Notice(taken.map(([a, p]) => `“${a}”已经是${titleOf(p)}的别名，没有给${name}加上`).join("\n"), 8000); }
      const neat = !!clean && e.text === from && !e.private;
      const dir = `${NOTE_DIR}/${kind}`, names = [name, ...aliases.map(cleanTitle).filter(Boolean)];
      // 说的是别名就存进原来那份；明说两个名字是同一个，就以更完整的名称为准并合并
      const hits = [...this.notes.keys()].filter((p) => p.startsWith(dir + "/") && this.namesOf(p).some((x) => names.some((y) => x.toLowerCase() === y.toLowerCase())));
      // 自动存的时候，别的类别里已经有同名的，就存进那份，不再另建一份
      const same = manual || hits.length ? [] : [...this.notes.keys()].filter((p) => p.split("/").length === 3 && this.namesOf(p).some((x) => x.toLowerCase() === name.toLowerCase())), away = same.length === 1 ? same[0] : "";
      const want = away || (!aliases.length && hits.length ? hits[0] : hits.find((p) => titleOf(p).toLowerCase() === name.toLowerCase()) || `${dir}/${name}.md`);
      if (!away) await this.folder(dir);
      const had = vault.getFiles().find((f) => f.path.toLowerCase() === want.toLowerCase()), file = had || (await vault.create(want, `---\n类型: ${kind}\n---\n`));
      const before = had ? await vault.read(had) : null;
      await vault.process(file, (c) => joinNote(putRecord(splitNote(c), { day: job.day, time: e.time, id: e.id, text: fill?.text ?? (neat ? dropFix(clean) : stripDeclare(e.text)), images: fill?.keep ? [] : [...(neat || fill ? picsIn(e.text) : []), ...e.images, ...e.files], private: e.private })));
      if (!fill?.keep) { this.queue.remove(e.id, "image"); this.data.hashes[e.id] = hash(""); }
      let moved = !!fill?.keep;
      if (!moved) await this.change(job.path, e.id, (x) => {
        if (x.text !== e.text) return undefined;
        moved = true;
        return { ...x, text: "", images: [], files: [], mood: "", tags: [], people: [], manual: [], links: [], note: file.path.slice(0, -3) };
      });
      if (!moved) { if (had) await vault.modify(file, before); else await this.app.fileManager.trashFile(file); return false; }
      await this.loadDay(file);
      if (aliases.length) await this.unite(file, names, hits);
      // 原话留 30 天，供“移回来”用；只存在本机插件数据里
      if (!fill?.keep) this.data.undo[e.id] = { path: file.path, text: e.text, images: [...e.images, ...e.files], before, after: hash(await vault.read(file)), at: Date.now() };
      this.askMerge(file.path);
      const n = await this.relink();
      await this.persist();
      const into = file.path.split("/")[1], said = `已存到资料：${into} / ${file.basename}${n ? `，${n} 条日志加上了链接` : ""}`;
      if (newKind && newKind !== into) { new Notice(said); this.data.plans.push({ ids: [file.path], kind: newKind, title: file.basename, aliases: [] }); await this.persist(); window.setTimeout(() => this.askPlans(), 0); }
      else if (away) this.tellUndo(`${said}。这次说的像是“${kind}”，要不要挪过去？`, () => this.tidyNotes({ ids: [file.path], kind, title: file.basename, aliases: [] }), `挪到${kind}`);
      else new Notice(said);
      this.refresh();
      return true;
    });
  }
  // 这段原文提到了哪些资料
  linksFor(text, people = []) {
    text = dropPics(text);
    return [...this.notes.keys()].filter((p) => called(text, this.namesOf(p), isPerson(p), (n) => people.includes(n)).length).map((p) => p.slice(0, -3)).sort();
  }
  // 一份资料里提到了哪些别的资料。人物资料里出现的短别名当作指人
  linksIn(path) {
    const n = this.notes.get(path), text = n ? [n.body, ...n.conflicts, ...n.records.map((r) => r.text)].join("\n") : "";
    return [...this.notes.keys()].filter((p) => p !== path && called(text, this.namesOf(p), isPerson(p), () => isPerson(path)).length).map((p) => p.slice(0, -3)).sort();
  }
  // 名称或别名变了，打开着的资料重新显示一遍
  redrawNotes() {
    const now = JSON.stringify([...this.notes.keys()].sort().map((p) => this.namesOf(p)));
    if (now === this.namesNow) return;
    this.namesNow = now;
    this.app.workspace.iterateAllLeaves(({ view: v }) => { if (v instanceof MarkdownView && this.isNote(v.file?.path || "") && v.getMode() === "preview") v.previewMode.rerender(true); });
  }
  // 旧日志里有短别名、又没认过是不是指人的，排队让 AI 认一遍；只补人物，不动心情和标签
  async recheck(path) {
    if (!isPerson(path) || !this.token()) return 0;
    const names = this.namesOf(path).filter((n, i) => shortAlias(n, i, true));
    const list = this.all().flatMap((rec) => rec.entries.filter((e) => e.id && e.text && !e.private && !e.note && !e.links.includes(path.slice(0, -3)) && names.some((n) => mentions(e.text, n) && !e.people.includes(n)) && !this.queue.find(e.id, "analyze")).map((e) => ({ rec, e }))).slice(0, 30);
    for (const { rec, e } of list) this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "analyze", names });
    if (list.length) { await this.persist(); this.queue.tick(); }
    return list.length;
  }
  addPeople(job, r, text) {
    return this.change(job.path, job.id, (e) => {
      const more = r.people.filter((x) => job.names.includes(x) && !e.people.includes(x));
      if (e.private || e.text !== text || !more.length) return undefined;
      const people = [...e.people, ...more];
      return { ...e, people, links: this.linksFor(e.text, people) };
    });
  }
  // 给提到资料的日志加上链接，资料没了就去掉。只改“相关”这一行；没变化的文件不写
  async relink(recs = [...this.days.values()]) {
    let n = 0;
    // 在 Obsidian 里给资料改名后，“存到资料”那行的链接会只剩名字，补成完整的
    const full = (e) => { const l = e.note.includes("/") ? [] : [...this.notes.keys()].filter((p) => titleOf(p) === e.note); return l.length === 1 ? l[0].slice(0, -3) : e.note; };
    for (const rec of recs) {
      for (const e of rec.entries.filter((x) => x.id && x.note && full(x) !== x.note)) await this.change(rec.path, e.id, (x) => ({ ...x, note: full(x) }));
      const todo = rec.entries.filter((e) => e.id && !e.note && this.linksFor(e.text, e.people).join() !== [...e.links].sort().join());
      const f = todo.length && this.app.vault.getFileByPath(rec.path);
      if (!f) continue;
      await this.app.vault.process(f, (c) => todo.reduce((t, e) => updateEntry(t, e.id, (x) => ({ ...x, links: this.linksFor(x.text, x.people) })), c));
      await this.loadDay(f);
      n += todo.length;
    }
    if (n) this.refresh();
    return n;
  }
  openNote(path, from = "") { return this.back.open(path, from, { mode: "preview" }); }
  // 主窗口和拖出去的独立窗口
  docs() { const { workspace } = this.app, all = new Set([workspace.containerEl.ownerDocument]); workspace.iterateAllLeaves((l) => { all.add(l.view.containerEl.ownerDocument); }); return all; }
  // 资料和日志文件也用首页的样式
  dress() {
    this.back.draw(this.settings.skin);
    for (const { body } of this.docs()) { body.style.setProperty("--ll-img", `${this.settings.imgSize}px`); body.dataset.llSkin = this.settings.skin; } // “生活手账”主题靠它切换风格
    this.app.workspace.iterateAllLeaves(({ view: v }) => {
      if (!(v instanceof MarkdownView)) return;
      const p = v.file?.path || "", on = this.isNote(p) || !!this.dayFromPath(p) || !!this.sumFromPath(p);
      v.contentEl.toggleClass("ll-doc", on);
      if (on) v.contentEl.dataset.skin = this.settings.skin; else delete v.contentEl.dataset.skin;
    });
  }
  // 资料刚打开时用阅读模式；之后点铅笔照常编辑
  readFirst() {
    this.seen ||= new WeakMap();
    this.app.workspace.iterateAllLeaves(({ view: v }) => {
      if (!(v instanceof MarkdownView) || !v.file || this.seen.get(v) === v.file.path) return;
      this.seen.set(v, v.file.path);
      if (this.isNote(v.file.path) && v.getMode() === "source") v.setState({ ...v.getState(), mode: "preview" }, { history: false });
    });
  }
  related(path) {
    const key = path.replace(/\.md$/, "");
    return this.all().flatMap((rec) => [...rec.entries].sort((a, b) => b.time.localeCompare(a.time)).filter((e) => e.links.includes(key)).map((e) => ({ rec, e })));
  }
  drawRelated(el, path) {
    const list = this.related(path);
    el.empty();
    el.addClass("ll-rel");
    if (this.isNote(path)) {
      const a = el.createDiv("ll-alias"), names = this.namesOf(path).slice(1);
      if (names.length) a.createSpan({ text: "又叫", cls: "ll-sub" });
      for (const n of names) { const b = a.createEl("button", { text: n, attr: { "aria-label": `去掉别名 ${n}` } }); b.onclick = () => new ConfirmModal(this.app, `去掉别名“${n}”？`, "以后说这个名字，不再算成同一个。已经合并的内容不会拆开。", "去掉", () => this.dropAlias(path, n)).open(); }
      const b = a.createEl("button", { text: "加别名", cls: "add" });
      b.onclick = () => new InputModal(this.app, { title: `“${titleOf(path)}”还叫什么`, hint: "这个名字如果已经有一份资料，会合并到这里，原来那份移到回收站。", ok: "确定", done: (v) => v.trim() && this.addAlias(path, v) }).open();
    }
    const from = [...this.notes.keys()].filter((p) => p !== path && this.linksIn(p).includes(path.slice(0, -3)));
    if (this.isNote(path) && from.length) {
      el.createDiv({ text: `提到它的资料，${from.length} 份`, cls: "ll-relh" });
      for (const p of from) { const b = el.createEl("button", { text: titleOf(p) }); b.onclick = () => this.openNote(p); }
    }
    el.createDiv({ text: list.length ? `提到它的日志，${list.length} 条` : "还没有日志提到它", cls: "ll-relh" });
    for (const { rec, e } of list.slice(0, 50)) {
      const b = el.createEl("button");
      b.createSpan({ text: `${rec.day} ${e.time}`, cls: "ll-sub" });
      b.createSpan({ text: dropPics(e.text).replace(/\s+/g, " ").slice(0, 60) });
      b.onclick = () => this.showEntry(rec.day, e.id);
    }
  }
  async showEntry(day, id) {
    await this.openHome();
    this.app.workspace.getLeavesOfType(VIEW)[0]?.view.showEntry?.(day, id);
  }
  // 记下别名，并把 others 里的几份资料并进 file
  async unite(file, names, others = []) {
    const { vault, fileManager } = this.app, all = new Set([...this.namesOf(file.path), ...names]);
    for (const p of others.filter((x) => x !== file.path)) {
      const f = vault.getFileByPath(p);
      if (!f) continue;
      const o = splitNote(await vault.read(f)), t0 = splitNote(await vault.read(file)), d = new Date();
      this.namesOf(p).forEach((x) => all.add(x));
      // 两份正文里，后改的那份算新内容
      const newer = f.stat.mtime >= file.stat.mtime || !t0.body, base = newer ? t0.body || o.body : o.body, fresh = newer ? (t0.body ? o.body : "") : t0.body;
      const ids = new Set([...o.records, ...t0.records].map((x) => x.id));
      const add = fresh ? [{ day: dayOf(d), time: timeOf(d), id: newId(d, ids), text: fresh, images: [], private: false }] : [];
      const next = { ...t0, body: base || fresh, conflicts: [...new Set([...o.conflicts, ...t0.conflicts])], records: [...add, ...o.records, ...t0.records.filter((x) => !o.records.some((y) => y.id === x.id))] };
      await vault.process(file, () => joinNote(next));
      // 确认内容都到了新文件，才把旧文件移到回收站
      const now = await vault.read(file), s = splitNote(now);
      if ((o.body && s.body !== o.body && !s.records.some((x) => x.text === o.body)) || !o.records.every((x) => s.records.some((y) => y.id === x.id))) throw new Error("合并资料时有内容没搬过去，旧文件已保留");
      const from = p.slice(0, -3), to = file.path.slice(0, -3);
      for (const rec of [...this.days.values()]) for (const e of rec.entries.filter((x) => x.note === from)) await this.change(rec.path, e.id, (x) => ({ ...x, note: to }));
      this.notes.delete(p);
      await fileManager.trashFile(f);
    }
    all.delete(file.basename);
    await fileManager.processFrontMatter(file, (fm) => { if (all.size) fm.aliases = [...all]; else delete fm.aliases; });
    await this.loadDay(file);
  }
  // 按打算整理资料：合并、换分类、改名、加别名，日志和笔记里的链接一起改。能撤销
  // whole：log 那条日志只是在吩咐这件事，办完从日志里拿掉
  tidyNotes({ ids, kind, title, aliases = [], whole, log }) {
    return this.serial(async () => {
      const { vault, fileManager, metadataCache } = this.app, src = ids.map((p) => vault.getFileByPath(p)), dir = `${NOTE_DIR}/${kind}`, want = `${dir}/${title}.md`, to = want.slice(0, -3);
      if (src.includes(null)) { new Notice("资料刚才变过了，没有整理"); return false; }
      const there = vault.getFiles().find((f) => f.path.toLowerCase() === want.toLowerCase());
      if (there && !src.includes(there)) { new Notice(`“${kind}”里已经有“${title}”了，没有动`); return false; }
      const keep = there || src[0], home = keep.path, others = src.filter((f) => f !== keep).map((f) => f.path), names = [...src.flatMap((f) => this.namesOf(f.path)), ...aliases];
      // 链接有带路径的，也有用户自己写的只有名字的
      const pairs = src.flatMap((f) => { const old = f.path.slice(0, -3); return [...(old === to ? [] : [[old, to]]), ...(f.basename !== title && metadataCache.getFirstLinkpathDest(f.basename, "") === f ? [[f.basename, title]] : [])]; });
      const relinked = (c, list) => list.reduce((t, [a, b]) => ["]]", "|", "#"].reduce((x, end) => x.split(`[[${a}${end}`).join(`[[${b}${end}`), t), c);
      const was = new Map(), touched = new Map();
      for (const f of src) was.set(f.path, await vault.read(f));
      for (const f of vault.getMarkdownFiles()) if (!src.includes(f)) { const c = await vault.cachedRead(f); if (relinked(c, pairs) !== c) touched.set(f.path, { before: await vault.read(f) }); }
      const order = whole && log ? await this.readEntry(log) : null, gone = order && order.text === log.text && !order.images.length && !order.files.length ? { ...log, e: order } : null;
      if (gone && !touched.has(log.path)) touched.set(log.path, { before: await vault.read(vault.getFileByPath(log.path)) });
      try {
        await this.folder(dir);
        if (home !== want) { await vault.rename(keep, want); this.notes.delete(home); await this.loadDay(keep); }
        await this.unite(keep, names, others);
        await fileManager.processFrontMatter(keep, (fm) => { fm.类型 = kind; });
        for (const p of touched.keys()) { const f = vault.getFileByPath(p); await vault.process(f, (c) => relinked(c, pairs)); await this.loadDay(f); }
        for (const p of ids) this.queue.remove(p, "merge");
        await this.loadDay(keep);
        await this.relink();
        if (gone) { this.queue.remove(gone.id); delete this.data.hashes[gone.id]; await this.change(gone.path, gone.id, () => null); }
        for (const [p, x] of touched) x.after = await vault.read(vault.getFileByPath(p));
      } catch (e) {
        console.error("[生活日志] 整理资料", e);
        new Notice(`没有整理完：${e.message}。内容都还在，可以再说一次`, 10000);
        this.reindexSoon(true);
        return false;
      }
      const known = new Set(this.notes.get(want).records.map((r) => r.id));
      this.askMerge(want);
      await this.persist(); this.refresh();
      this.tellUndo(`整理好了：${kind} / ${title}${gone ? "。吩咐的那条已经从日志里拿掉" : ""}`, () => this.untidyNotes({ gone, want, home, was, touched, known, back: (c) => relinked(c, [[to, home.slice(0, -3)]]) }));
      return true;
    });
  }
  // 撤销整理：几份资料恢复成原来的样子，链接改回去
  untidyNotes({ gone, want, home, was, touched, known, back }) {
    return this.serial(async () => {
      const { vault } = this.app, f = vault.getFileByPath(want);
      if (!f || splitNote(await vault.read(f)).records.some((r) => !known.has(r.id))) { new Notice("资料后来又有新内容，没有撤销", 6000); return false; }
      this.queue.remove(want, "merge");
      if (home !== want) { await this.folder(home.slice(0, home.lastIndexOf("/"))); await vault.rename(f, home); this.notes.delete(want); }
      for (const [p, c] of was) { const x = vault.getFileByPath(p); if (x) await vault.modify(x, c); else await vault.create(p, c); await this.loadDay(vault.getFileByPath(p)); }
      for (const [p, x] of touched) { const t = vault.getFileByPath(p); if (t) { await vault.process(t, (c) => (c === x.after ? x.before : back(c))); await this.loadDay(t); } }
      if (gone) {
        const t = vault.getFileByPath(gone.path);
        this.data.hashes[gone.id] = hash(gone.text);
        if (t && !(await this.readEntry(gone))) { await vault.process(t, (c) => sortDay(appendEntry(c, gone.e))); await this.loadDay(t); } // 这天后来又写了别的，就把那条补回去
      }
      await this.relink(); await this.persist(); this.refresh();
      for (const p of was.keys()) this.askMerge(p);
      return true;
    });
  }
  // 在资料页面上加别名；这个名字已有资料就并过来
  addAlias(path, raw) {
    return this.serial(async () => {
      const name = cleanTitle(raw), file = this.app.vault.getFileByPath(path);
      if (!file || name.length < 2) { new Notice("别名至少两个字"); return; }
      const dir = path.slice(0, path.lastIndexOf("/") + 1), hits = [...this.notes.keys()].filter((p) => p !== path && p.startsWith(dir) && this.namesOf(p).includes(name));
      await this.unite(file, [name], hits);
      this.askMerge(path);
      const n = await this.relink(), ask = await this.recheck(path);
      await this.persist();
      new Notice((hits.length ? `“${name}”已合并到“${file.basename}”` : `已记下：${name} 就是 ${file.basename}`) + (n ? `，${n} 条日志加上了链接` : "") + (ask ? `，还有 ${ask} 条正在确认是不是指这个人` : ""));
      this.refresh();
    });
  }
  dropAlias(path, name) {
    return this.serial(async () => {
      const file = this.app.vault.getFileByPath(path);
      await this.app.fileManager.processFrontMatter(file, (fm) => { fm.aliases = this.notes.get(path).aliases.filter((x) => x !== name); if (!fm.aliases.length) delete fm.aliases; });
      await this.loadDay(file); await this.relink(); this.refresh();
    });
  }
  // 有等待合并的新内容就排队；私密的不发给 AI
  askMerge(path) {
    if (!waiting(this.notes.get(path) || { records: [] }).length) return;
    this.queue.add({ id: path, path, day: dayOf(new Date()), kind: "merge" });
    this.persist().then(() => this.queue.tick());
  }
  async mergeNote(job) {
    const f = this.app.vault.getFileByPath(job.path);
    if (!f) return;
    const key = (n) => JSON.stringify([n.body, waiting(n).map((r) => [r.id, r.text])]), n = splitNote(await this.app.vault.read(f)), recs = waiting(n);
    if (!recs.length) return;
    // 全是新内容、又是同一个来源的，不用问魔搭
    const items = noteItems(n), res = items.some((x) => !x.day) || new Set(items.map((x) => x.who)).size > 1 ? await this.ai.merge(f.path.split("/")[1], f.basename, items, this.namesOf(f.path).slice(1)) : { facts: items.map((x) => ({ text: x.text, from: [x.n] })), conflicts: [] };
    let moved = false;
    await this.app.vault.process(f, (c) => {
      const now = splitNote(c);
      if (key(now) !== key(n)) { moved = true; return c; } // 等 AI 的时候又变了，重新来
      return joinNote(applyMerge(now, res, { kind: f.path.split("/")[1], names: this.namesOf(f.path) }));
    });
    if (moved) { const e = new Error("资料刚被改过"); e.kind = "temp"; throw e; }
    const after = hash(await this.app.vault.read(f));
    for (const r of recs) if (this.data.undo[r.id]) this.data.undo[r.id].after = recs.length === 1 ? after : "";
    await this.loadDay(f);
    if (res.conflicts.length) new Notice(`${f.basename} 的资料里，有几处说法不一样，都记下来了：\n${res.conflicts.map((x) => `${x.what}：${x.old} / ${x.new}`).join("\n")}`, 8000);
    this.refresh();
  }
  noteFile(rec, e) { return this.app.metadataCache.getFirstLinkpathDest(e.note, rec.path) || this.app.vault.getFileByPath(`${e.note}.md`); }
  canBack(e) { return !!this.data.undo[e.id] || [...this.notes.values()].some((n) => n.records.some((r) => r.id === e.id)); }
  // 移回日志。资料之后没再变过就一起还原，变过就只还原日志，资料留给用户自己改
  async fromNote(rec, e) {
    const u = this.data.undo[e.id], file = this.noteFile(rec, e), { vault, fileManager } = this.app;
    const c = file ? await vault.read(file) : "", n = splitNote(c), r = n.records.find((x) => x.id === e.id), src = u || r;
    if (!src) { new Notice("原话不在这台设备上，移不回来"); return; }
    this.data.hashes[e.id] = hash(src.text);
    await this.change(rec.path, e.id, (x) => ({ ...x, note: "", text: src.text, images: src.images.filter(isPic), files: src.images.filter((p) => !isPic(p)), manual: ["日志"] }));
    let kept = false;
    if (r) await vault.process(file, (t) => { const s = splitNote(t); return joinNote({ ...s, records: s.records.filter((x) => x.id !== e.id) }); });
    else if (file && hash(c) === u.after) { if (u.before === null) { this.notes.delete(file.path); await fileManager.trashFile(file); } else await vault.modify(file, u.before); }
    else kept = !!file;
    delete this.data.undo[e.id];
    if (file && this.notes.has(file.path)) await this.loadDay(file);
    if (kept) new Notice("已移回日志。资料后来又更新过，里面的内容没有撤掉，需要的话请自己改。", 8000);
    await this.serial(() => this.relink());
    if (!e.private) this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "analyze", noImage: true });
    await this.persist(); this.refresh(); this.queue.tick();
  }

  // ---------- 首页上的操作 ----------
  setMood(rec, e, mood) { return this.change(rec.path, e.id, (x) => ({ ...x, mood, manual: [...new Set([...x.manual, "心情"])] })); }
  setTags(rec, e, tags) { return this.change(rec.path, e.id, (x) => ({ ...x, tags, manual: [...new Set([...x.manual, "标签"])] })); }
  // 确定修改：文字立刻保存，心情和标签马上重新判断；image 为真时图也按新内容重画
  async confirmEdit(rec, e, value, image) {
    const old = e.text, tail = tailPics(e), swap = (l) => [...cut.images, ...l.filter((p) => !tail.includes(p) && !cut.images.includes(p))];
    const cut = splitTail(tidy(value)), text = tidy(cut.text);
    e = { ...e, images: swap(e.images) };
    // 把自己的图挪到最前面了，它就是封面，原来自动画的不要了
    const mine = !!text && e.images.some(isAI) && !bare({ ...e, text, images: e.images.filter((p) => !isAI(p)) }), art = mine ? e.images.filter(isAI) : [], keep = (l) => swap(l).filter((p) => !art.includes(p));
    if (mine) image = false;
    if ((text === e.text && cut.images.join() === tail.join()) || (!text && !e.images.length && !e.files.length)) return;
    this.data.hashes[e.id] = hash(text);
    this.queue.remove(e.id);
    await this.change(rec.path, e.id, (x) => ({ ...x, text, images: keep(x.images), links: this.linksFor(text, x.people), manual: declared(text) && !declared(e.text) ? x.manual.filter((m) => m !== "日志") : x.manual }));
    // 原来有生成的图就重画；没有图就按平时的规则决定配不配
    if (text && !e.private) this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "analyze", redraw: image && e.images.some(isAI), noImage: !image, act: rec.day === dayOf(new Date()) });
    if (art.length) await this.trash(art);
    await this.dropUnused(rec, [...picsIn(old), ...tail], [...picsIn(text), ...cut.images]);
    await this.persist(); this.refresh(); this.queue.tick();
  }
  // 正文里去掉的图片，文件也一起清掉
  async dropUnused(rec, was, now) { await this.trash(was.filter((p) => !now.includes(p) && p.startsWith(`${this.dirOf(rec.day)}/附件/`) && !this.all().some((r) => r.entries.some((e) => e.images.includes(p) || picsIn(e.text).includes(p))))); }
  // 在首页点勾选框：直接写回原文，不用重新判断心情
  async tick(rec, e, n) {
    await this.change(rec.path, e.id, (x) => { const text = toggleTask(x.text, n); this.data.hashes[e.id] = hash(text); return { ...x, text }; });
    await this.persist(); this.refresh();
  }
  async setPrivate(rec, e, on) {
    if (on) this.queue.remove(e.id);
    await this.change(rec.path, e.id, (x) => ({ ...x, private: on }));
    if (!on) await this.reanalyze(rec, e, true);
  }
  async reanalyze(rec, e, act = false) {
    await this.change(rec.path, e.id, (x) => ({ ...x, manual: [] }));
    this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "analyze", noImage: true, act });
    await this.persist(); this.refresh(); this.queue.tick();
  }
  async makeImage(rec, e) {
    this.queue.add({ id: e.id, path: rec.path, day: rec.day, kind: "image", replace: true });
    await this.persist(); this.refresh(); this.queue.tick();
  }
  async dropImage(rec, e) {
    this.queue.remove(e.id, "image");
    await this.change(rec.path, e.id, (x) => ({ ...x, images: x.images.filter((p) => !isAI(p)) }));
    await this.trash(e.images.filter(isAI));
  }
  async removeEntry(rec, e) {
    this.queue.remove(e.id);
    delete this.data.hashes[e.id];
    await this.change(rec.path, e.id, () => null);
    await this.trash([...e.images, ...picsIn(e.text), ...e.files].filter((p) => p.startsWith(`${this.dirOf(rec.day)}/附件/`)));
    await this.persist();
  }

  // ---------- 天气和小结 ----------
  placeOf(day) { return this.days.get(day)?.meta.地点 || this.settings.city; }
  // 首页要显示的天气：今天用刚查的，以前的日子用当天文件里记下的
  weatherOf(day) {
    const l = this.data.live, m = this.days.get(day)?.meta || {}, place = this.placeOf(day);
    if (day === dayOf(new Date()) && l?.day === day && l.place === place) return l;
    if (m.天气) return { text: m.天气, temp: m.气温, high: m.最高, low: m.最低, place };
    return this.data.past[`${day} ${place}`] || null;
  }
  // 点开以前的日子时补查，结果只存在插件数据里，不改旧日志文件
  async lookPast(day) {
    const place = this.placeOf(day), key = `${day} ${place}`;
    this.looked ||= new Map();
    if (!place || Date.now() < (this.looked.get(key) || 0)) return;
    this.looked.set(key, Date.now() + 600e3);
    const w = await fetchPast(place, day).catch(() => null);
    if (w) { this.data.past[key] = w; await this.persist(); }
    else this.looked.set(key + " 没有", 1);
    this.refresh();
  }
  noPast(day) { return !!this.looked?.has(`${day} ${this.placeOf(day)} 没有`); }
  noPlace(name) { new Notice(`没有查到“${name}”的天气，稍后会再试；也可以点地点重新选。`, 8000); }
  // 0.1.0 早期版本会把城市认成同名的村子：清掉旧坐标，今天写错的天气重新查
  async fixOldGeo() {
    if (!this.data.geo) return;
    const bad = Object.keys(this.data.geo);
    delete this.data.geo;
    delete this.data.live;
    this.data.past = {};
    const rec = this.days.get(dayOf(new Date())), f = rec?.meta.天气 && bad.includes(this.placeOf(rec.day)) && this.app.vault.getFileByPath(rec.path);
    if (f) {
      await this.linksDone();
      await this.app.fileManager.processFrontMatter(f, (m) => { for (const k of ["天气", "气温", "最高", "最低"]) delete m[k]; });
      await this.loadDay(f);
    }
    await this.persist();
  }
  async setCity(city) {
    const old = this.settings.city, day = dayOf(new Date()), rec = this.days.get(day);
    this.settings.city = city;
    await this.persist();
    // 今天的地点原本就是旧的常住城市，跟着一起换；单独改过的不动
    if (city && rec?.meta.地点 && rec.meta.地点 === old && old !== city) return this.setPlace(day, city);
    this.refresh();
    if (city && !(await this.weather(true))) this.noPlace(city);
  }
  async setPlace(day, place) {
    const f = await this.serial(() => this.dayFile(day));
    await this.linksDone();
    await this.app.fileManager.processFrontMatter(f, (m) => { m.地点 = place; for (const k of ["天气", "气温", "最高", "最低"]) delete m[k]; });
    await this.loadDay(f);
    this.refresh();
    if (day === dayOf(new Date()) && !(await this.weather(true))) this.noPlace(place);
  }
  // 每小时查一次；失败后十分钟再试。当天有记录时，把天气写进当天文件
  async weather(force) {
    const day = dayOf(new Date()), place = this.placeOf(day), now = Date.now();
    if (!place) return true;
    let l = this.data.live;
    if (force || !l || l.day !== day || l.place !== place || now - l.at > 3600e3) {
      if (!force && (this.weatherBusy || now < (this.weatherNext || 0))) return true;
      this.weatherBusy = true;
      try {
        const w = await fetchWeather(place, (this.data.stations ||= {}));
        if (!w) { this.weatherNext = now + 3600e3; return false; }
        l = this.data.live = { ...w, day, place, at: now };
        await this.persist();
        this.refresh();
      } catch { this.weatherNext = now + 600e3; return false; } finally { this.weatherBusy = false; }
    }
    const rec = this.days.get(day), f = rec && !rec.meta.天气 && this.app.vault.getFileByPath(rec.path);
    if (f && this.placeOf(day) === l.place) {
      await this.linksDone();
      await this.app.fileManager.processFrontMatter(f, (m) => { m.地点 ||= place; m.天气 = l.text; m.气温 = l.temp; m.最高 = l.high; m.最低 = l.low; });
      await this.loadDay(f);
      this.refresh();
    }
    return true;
  }
  // 该写还没写的：首页给个“现在写”
  sumDue(kind) { const span = lastSpan(kind, dayOf(new Date())); return !!this.token() && this.settings[{ week: "weekly", month: "monthly", year: "yearly" }[kind]] && !this.sums.has(span.key) && sumLines(span, this.days, this.sums).n >= 3; }
  // 过完一周、一个月、一年，各写一段小结；已经有了就不再写。先月后年，年小结要用到月小结
  // 没写成的半小时后再试，首页上说明原因
  async summaries() {
    if (this.summing || !this.smart() || !this.token()) return;
    this.summing = true; this.sumNext = 0; this.sumWhy = {};
    this.refresh();
    try {
      for (const [kind, on] of [["week", "weekly"], ["month", "monthly"], ["year", "yearly"]]) {
        const span = lastSpan(kind, dayOf(new Date()));
        if (!this.settings[on] || this.sums.has(span.key)) continue;
        const { n, lines } = sumLines(span, this.days, this.sums);
        if (n < 3) continue;
        try {
          const text = await this.ai.summarize(lines, kind), path = `${this.dirOf(span.from)}/${sumPath(span)}`;
          await this.folder(path.slice(0, path.lastIndexOf("/")));
          if (!(await this.app.vault.adapter.exists(path))) { await this.app.vault.create(path, text + "\n"); this.sums.set(span.key, text); }
          await this.persist();
        } catch (e) { console.warn("[生活日志] 小结稍后再试", kind, e.message); this.sumWhy[kind] = e.kind || "temp"; this.sumNext = Date.now() + 30 * 60e3; }
      }
    } finally { this.summing = false; this.refresh(); }
  }
}

const isPerson = (p) => p.startsWith(`${NOTE_DIR}/人物/`);
const titleOf = (p) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/, "");
export const isAI = (p) => /-ai(-\d+)?\.\w+$/.test(p);
