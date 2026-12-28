import { Component, ItemView, MarkdownRenderer, Menu, Notice, setIcon } from "obsidian";
import { lastSpan, spanOf } from "./sums.js";
import { picsIn, layout, fullText, MOODS, blankEntry, cleanTag, dayMoods, dayOf, fileName, matches, moodPaint, moodsOf, timeOf, words } from "./format.js";
import { composer } from "./composer.js";
import { CaptureModal, ConfirmModal, InputModal, MoodModal, NoteModal } from "./modals.js";
import { todoPage, todoWidget } from "./todoview.js";
import { noteSide, todoSide } from "./side.js";
import { isAI } from "./main.js";
import { iconOf } from "./weather.js";
import { Lightbox } from "./lightbox.js";
import { properName, waiting } from "./notes.js";
import { CityModal } from "./city.js";

export const VIEW = "life-log-home";
export const SKINS = { journal: "手账", magazine: "杂志", board: "看板" };
const WD = "日一二三四五六";
const toDate = (s) => new Date(`${s}T12:00:00`);
const human = (s) => { const d = toDate(s); return `${d.getMonth() + 1}月${d.getDate()}日`; };

// 把匹配到的文字换成元素
function swap(el, re, make, skip) {
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
  while (walk.nextNode()) if (!skip || !walk.currentNode.parentElement.closest(skip)) nodes.push(walk.currentNode);
  for (const n of nodes) {
    const parts = [];
    let at = 0;
    for (const m of n.data.matchAll(re)) { parts.push(n.data.slice(at, m.index), make(m[0])); at = m.index + m[0].length; }
    if (parts.length) n.replaceWith(...parts, n.data.slice(at));
  }
}

// 给搜到的词加底色
export function mark(el, ws) {
  const re = new RegExp([...ws].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  swap(el, re, (s) => createEl("mark", { text: s, cls: "ll-mark" }));
}

// 把原文里提到的资料名变成可点的链接（只是显示，不改原文）
export function linkUp(el, links, plugin, tag = "button", from = "") {
  const names = links.flatMap((path) => plugin.namesOf(path).map((name) => ({ path, name }))).sort((a, b) => b.name.length - a.name.length);
  if (!names.length) return;
  const re = new RegExp(names.map((x) => x.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  swap(el, re, (s) => {
    const { path } = names.find((x) => x.name.toLowerCase() === s.toLowerCase());
    const a = createEl(tag, tag === "a" ? { text: s, cls: "internal-link ll-ref", href: path, attr: { "data-href": path } } : { text: s, cls: "ll-link ll-ref" });
    a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); plugin.openNote(path, from); };
    return a;
  }, "a, code, pre, button, .ll-rel, .metadata-container");
}

export class HomeView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.day = null; this.filter = null; }
  getViewType() { return VIEW; }
  getDisplayText() { return "生活日志"; }
  getIcon() { return "book-heart"; }

  async onOpen() {
    const el = this.contentEl;
    el.empty(); el.addClass("lifelog");
    const scroll = el.createDiv("ll-scroll"), page = scroll.createDiv("ll-page");
    const bar = page.createDiv("ll-bar");
    const find = (this.find = bar.createEl("input", { type: "search", cls: "ll-find", attr: { placeholder: "搜索日志", "aria-label": "搜索日志", enterkeyhint: "search" } }));
    const run = () => { window.clearTimeout(this.ft); this.ft = window.setTimeout(() => this.search(find.value), 200); };
    find.oninput = (e) => { if (!e.isComposing) run(); };
    find.addEventListener("compositionend", run);
    find.onkeydown = (e) => { if (e.isComposing) return; if (e.key === "Escape" && find.value) { e.stopPropagation(); find.value = ""; this.search(""); } else if (e.key === "Enter") this.search(find.value); };
    this.seg = bar.createDiv("ll-seg");
    for (const [k, name] of Object.entries(SKINS)) this.seg.createEl("button", { text: name, attr: { "data-s": k } }).onclick = () => { this.plugin.settings.skin = k; this.plugin.persist(); this.plugin.dress(); this.refresh(); };
    // 日志、资料、待办三页来回切换。回到日志时停在刚才看的那一天
    this.tabs = bar.createDiv({ cls: "ll-seg ll-pages", attr: { role: "group", "aria-label": "看哪一页" } });
    for (const [k, name] of [["log", "日志"], ["notes", "资料"], ["todos", "待办"]]) this.tabs.createEl("button", { text: name, attr: { "data-p": k } }).onclick = () => { this.closeCal(); this.shelf = k === "notes"; this.todoPage = k === "todos"; this.filter = null; this.find.value = ""; this.refresh(); };
    this.sb = bar.createEl("button", { cls: "ll-btn ll-sync", attr: { "aria-label": "同步笔记" } });
    setIcon(this.sb.createSpan(), "refresh-cw"); this.sb.createSpan({ text: "同步" });
    this.sb.onclick = () => this.plugin.syncNow();
    const main = page.createDiv("ll-body");
    this.hd = main.createDiv("ll-hd");
    this.comp = composer(main, this.plugin);
    const grid = main.createDiv("ll-grid");
    this.left = grid.createDiv("ll-left"); this.side = grid.createDiv("ll-side");
    const fab = el.createEl("button", { cls: "ll-fab", attr: { "aria-label": "记一条" } });
    setIcon(fab, "plus");
    fab.onclick = () => this.todoPage ? this.plugin.newTodo() : new CaptureModal(this.plugin, () => this.go(null)).open();
    this.ro = new ResizeObserver(() => this.lay());
    this.registerDomEvent(el, "click", (e) => {
      if (this.cal) this.closeCal();
      const a = e.target.closest?.("a.internal-link");
      if (a) { e.preventDefault(); this.app.workspace.openLinkText(a.dataset.href || a.getAttribute("href"), "", e.ctrlKey || e.metaKey); }
    });
    this.refresh();
  }
  async onClose() { this.comp?.stop(); this.ro?.disconnect(); this.md?.unload(); }

  refresh() {
    if (!this.left) return;
    const { plugin: p } = this, today = dayOf(new Date()), day = this.day || today, rec = p.days.get(day);
    this.contentEl.dataset.skin = SKINS[p.settings.skin] ? p.settings.skin : "journal";
    this.seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.s === this.contentEl.dataset.skin));
    this.comp.say(); this.comp.sync();
    this.sb.toggleClass("ll-off", !p.showSync()); this.sb.toggleClass("on", !!p.loud); this.sb.disabled = !!p.loud;
    if (!p.smart() && this.filter && this.filter.key !== "search") this.filter = null;
    const sf = this.filter?.key === "search";
    this.contentEl.toggleClass("ll-searching", sf);
    // 搜索框跟着当前页走：在哪页就搜哪页，换页就清空
    const page = this.todoPage ? "todos" : this.shelf ? "notes" : "log", hint = { log: "搜索日志", notes: "搜索资料", todos: "搜索待办" }[page];
    if (page !== this.page) { this.page = page; this.pageWords = ""; this.noteKind = ""; if (!sf) this.find.value = ""; }
    this.find.placeholder = hint; this.find.setAttribute("aria-label", hint);
    if (!sf && this.find.ownerDocument.activeElement !== this.find) this.find.value = this.pageWords;
    this.md?.unload(); this.md = new Component(); this.md.load();
    this.contentEl.toggleClass("ll-past", day !== today);
    if (this.cal) this.stale = true; else this.header(day, today, rec);
    this.contentEl.toggleClass("ll-shelf", !!this.shelf || !!this.todoPage);
    this.tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === page)));
    this.contentEl.querySelector(".ll-fab").setAttribute("aria-label", this.todoPage ? "加一条待办" : "记一条");
    if (this.todoPage) { this.ro.disconnect(); this.st = null; todoPage(this); } else if (this.shelf) this.notesPage(); else this.stream(day, today, rec);
    this.widgets(day, today);
    this.lay();
  }

  header(day, today, rec) {
    const el = this.hd, d = toDate(day), n = rec?.entries.filter((e) => !e.note).length || 0, isToday = day === today;
    el.empty();
    const nav = el.createDiv("ll-nav");
    nav.createEl("h1", { text: human(day) });
    const btn = (icon, label, fn, off) => { const b = nav.createEl("button", { cls: "ll-nb", attr: { "aria-label": label } }); setIcon(b, icon); b.disabled = !!off; b.onclick = fn; return b; };
    const step = (k) => { const x = toDate(day); x.setDate(x.getDate() + k); this.go(dayOf(x)); };
    btn("chevron-left", "前一天", () => step(-1));
    btn("chevron-right", "后一天", () => step(1), isToday);
    const open = btn("calendar-days", "选日期", (ev) => { ev.stopPropagation(); this.cal ? this.closeCal() : this.openCal(nav, open, day, today); });
    this.cal = null;
    const box = el.createDiv("ll-meta");
    box.createDiv({ text: `${day.slice(0, 4) === today.slice(0, 4) ? "" : day.slice(0, 4) + "年，"}星期${WD[d.getDay()]}` });
    const b = box.createDiv({ text: n ? `${isToday ? "今天" : "这天"}记了 ${n} 条` : isToday ? "今天还没有记" : "这天没有记" });
    if (!isToday) { b.appendText("，"); b.createEl("button", { text: "回到今天", cls: "ll-link" }).onclick = () => this.go(null); }
    this.weather(el, day, isToday);
  }
  // 日历：翻月翻年，有记录的日子按心情上色
  openCal(nav, opener, day, today) {
    const box = (this.cal = nav.createDiv({ cls: "ll-cal", attr: { role: "dialog", "aria-label": "选日期" } }));
    this.calOpener = opener;
    box.onclick = (ev) => ev.stopPropagation();
    box.onkeydown = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); this.closeCal(); opener.focus(); } };
    const [ty, tm] = today.split("-").map(Number);
    let [y, m] = day.split("-").map(Number);
    const draw = (focus) => {
      box.empty();
      const top = box.createDiv("ll-ch");
      const nb = (icon, label, dy, dm) => {
        const n = new Date(y + dy, m - 1 + dm, 1, 12), b = top.createEl("button", { cls: "ll-nb", attr: { "aria-label": label } });
        setIcon(b, icon);
        // 下一年超过本月时，停在本月
        b.disabled = dy + dm > 0 && y === ty && m === tm;
        b.onclick = () => { y = n.getFullYear(); m = n.getMonth() + 1; if (y > ty || (y === ty && m > tm)) { y = ty; m = tm; } draw(label); };
        if (focus === label && !b.disabled) b.focus();
      };
      nb("chevrons-left", "上一年", -1, 0); nb("chevron-left", "上个月", 0, -1);
      top.createDiv({ text: `${y}年${m}月`, cls: "ll-ct" });
      nb("chevron-right", "下个月", 0, 1); nb("chevrons-right", "下一年", 1, 0);
      const g = box.createDiv("ll-cg");
      for (const x of "一二三四五六日") g.createSpan({ text: x, cls: "ll-cw" });
      for (let i = (new Date(y, m - 1, 1, 12).getDay() + 6) % 7; i > 0; i--) g.createSpan();
      for (let n = 1, last = new Date(y, m, 0).getDate(); n <= last; n++) {
        const k = dayOf(new Date(y, m - 1, n, 12)), es = this.plugin.days.get(k)?.entries || [], ms = this.plugin.smart() ? dayMoods(es) : [], mood = ms.map((x) => x.mood).join("、");
        const b = g.createEl("button", { text: String(n), attr: { "aria-label": `${human(k)}${es.length ? `，${es.length} 条${mood ? "，" + mood : ""}` : ""}` } });
        b.disabled = k > today;
        if (es.length) { b.addClass("has"); b.style.setProperty("--dot", moodPaint(ms) || "var(--sub)"); }
        if (k === day) b.addClass("cur");
        b.onclick = () => this.go(k);
      }
      const f = box.createDiv("ll-cf");
      const cnt = [...this.plugin.days.values()].filter((r) => r.entries.length && r.day.startsWith(`${y}-${String(m).padStart(2, "0")}`)).length;
      f.createSpan({ text: cnt ? `这个月有 ${cnt} 天记录` : "这个月没有记录", cls: "ll-sub" });
      f.createEl("button", { text: "今天", cls: "ll-link" }).onclick = () => this.go(null);
    };
    draw("上个月");
  }
  closeCal() { this.cal?.remove(); this.cal = null; if (this.stale) { this.stale = false; this.refresh(); } }

  weather(el, day, isToday) {
    const p = this.plugin, w = p.weatherOf(day), place = p.placeOf(day);
    const box = el.createDiv("ll-weather");
    if (!w && !isToday && place) p.lookPast(day);
    if (!place) {
      setIcon(box.createSpan("ll-wi"), "cloud-sun");
      box.createEl("button", { text: "设置城市，显示天气", cls: "ll-link" }).onclick = () => new CityModal(p, { hint: "选你平时在的城市", done: (c) => p.setCity(c) }).open();
      return;
    }
    setIcon(box.createSpan("ll-wi"), w ? iconOf(w.text) : "cloud-sun");
    const range = w && w.high !== undefined && w.low !== undefined, now = w && w.temp !== undefined;
    if (now) box.createSpan({ text: `${w.temp}℃`, cls: "ll-wt" });
    const t = box.createDiv("ll-wd");
    t.createDiv({ text: w ? `${w.text}${range ? `，${w.low} 到 ${w.high}℃` : ""}` : isToday || p.noPast(day) ? "还没有查到天气" : "正在查天气…" });
    if (!isToday && !p.days.has(day)) { t.createDiv({ text: place, cls: "ll-sub" }); return; }
    t.createEl("button", { text: place, cls: "ll-link", attr: { "aria-label": `${place}，点一下修改` } }).onclick = () =>
      new CityModal(p, { place, hint: `只改${isToday ? "今天" : human(day)}，常住城市在插件设置里改`, done: (c) => p.setPlace(day, c) }).open();
  }
  search(q) {
    window.clearTimeout(this.ft);
    if (this.shelf || this.todoPage) { this.pageWords = q; if (this.shelf) this.notesPage(); else todoPage(this); return; }
    const ws = words(q);
    if (!ws.length && this.filter?.key !== "search") return;
    this.filter = ws.length ? { key: "search", value: q.trim(), words: ws } : null;
    this.refresh();
    this.contentEl.querySelector(".ll-scroll").scrollTop = 0;
  }
  // 资料总览：按类别列出每份资料
  notesPage() {
    const el = this.left, groups = new Map(this.plugin.kinds().map((k) => [k, []]));
    el.empty(); this.ro.disconnect(); this.st = null;
    for (const [path, l] of this.plugin.notes) { const k = path.split("/")[1]; if (path.split("/").length > 2) groups.set(k, [...(groups.get(k) || []), { path, l }]); }
    const ws = words(this.pageWords || ""), plain = (l) => [l.body.replace(/^- /gm, "").replace(/!\[\[[^\]]+\]\]|\[\[[^\]|]*\/附件\/[^\]|]+\|([^\]]*)\]\]/g, "$1"), ...l.records.map((x) => x.text)].join(" ").replace(/\s+/g, " ").trim();
    // 名称、别名、类别、内容里都有这些词才算
    const hit = (k, { path, l }) => { const hay = [k, path.slice(path.lastIndexOf("/") + 1, -3), ...l.aliases, plain(l)].join("\n").toLowerCase(); return ws.every((w) => hay.includes(w)); };
    for (const [k, all] of groups) {
      if (this.noteKind && k !== this.noteKind) continue;
      const list = all.filter((x) => hit(k, x));
      if (!list.length) continue;
      el.createEl("h2", { text: k, cls: "ll-sec" });
      const g = el.createDiv("ll-books");
      for (const { path, l } of list.sort((a, b) => a.path.localeCompare(b.path, "zh"))) {
        const b = g.createEl("button", { cls: "ll-e ll-book" }), n = this.plugin.related(path).length;
        b.createEl("strong", { text: path.slice(path.lastIndexOf("/") + 1, -3) });
        // 搜到的词在后面时，从它附近开始显示，看得出为什么搜到
        const text = plain(l), at = Math.min(...ws.map((w) => text.toLowerCase().indexOf(w)).filter((x) => x >= 0)), from = at > 45 && at < Infinity ? at - 20 : 0;
        b.createSpan({ text: (from ? "…" : "") + text.slice(from, from + 60) });
        b.createSpan({ text: [l.aliases.length ? `又叫 ${l.aliases.join("、")}` : "", n ? `${n} 条日志提到` : "", waiting(l).length ? "正在合并" : ""].filter(Boolean).join("，"), cls: "ll-sub" });
        if (ws.length) mark(b, ws);
        b.onclick = () => this.plugin.openNote(path);
      }
    }
    if (!el.querySelector(".ll-books")) el.createEl("p", { text: ws.length ? "没有找到，换个词试试。" : "介绍某个人、某件东西的内容，会收在这里。", cls: "ll-empty" });
  }
  showTodos() { this.closeCal(); this.todoPage = true; this.shelf = false; this.filter = null; this.find.value = ""; this.refresh(); this.contentEl.querySelector(".ll-scroll").scrollTop = 0; }
  // 跳到某天的某一条，并闪一下
  showEntry(day, id) {
    this.shelf = false;
    this.todoPage = false;
    this.find.value = "";
    this.go(day);
    window.setTimeout(() => { const c = this.st?.querySelector(`[data-id="${id}"]`); if (c) { c.scrollIntoView({ block: "center" }); c.addClass("flash"); window.setTimeout(() => c.removeClass("flash"), 1800); } }, 150);
  }
  // 标签和人名：点一下只看它，再点一下取消；正在看的那个高亮
  picker(b, key, value) {
    const on = this.filter?.key === key && this.filter.value === value;
    b.setAttribute("aria-pressed", String(on));
    if (on) b.setAttribute("aria-label", "再点一次取消筛选");
    b.onclick = () => {
      if (on) return this.unpick();
      const s = this.contentEl.querySelector(".ll-scroll");
      if (!this.filter) this.back = s.scrollTop; // 取消后回到原来看的地方
      this.filter = { key, value }; this.find.value = ""; this.refresh();
      if (this.left.getBoundingClientRect().top < s.getBoundingClientRect().top) this.left.scrollIntoView({ block: "start" });
    };
  }
  unpick() {
    const at = this.filter?.key === "search" ? null : this.back;
    this.filter = null; this.back = null; this.find.value = ""; this.refresh();
    if (at != null) this.contentEl.querySelector(".ll-scroll").scrollTop = at;
  }
  go(day) { this.closeCal(); this.shelf = false; this.todoPage = false; this.day = day === dayOf(new Date()) ? null : day; this.filter = null; this.refresh(); this.contentEl.querySelector(".ll-scroll").scrollTop = 0; }

  stream(day, today, rec) {
    const el = this.left, f = this.filter;
    el.empty(); this.ro.disconnect();
    let list = (rec?.entries || []).map((e) => ({ rec, e })), total = 0;
    if (f) {
      list = this.plugin.all().flatMap((r) => [...r.entries].sort((a, b) => b.time.localeCompare(a.time)).map((e) => ({ rec: r, e }))).filter(({ e }) => (f.key === "search" ? matches(e, f.words) : f.key === "people" ? e.people.some((x) => this.plugin.person(x) === f.value) : e[f.key].includes(f.value)));
      if (f.key === "search") {
        // 资料里的内容也一起搜，名称也算
        for (const [path, n] of this.plugin.notes) {
          const [, kind, title] = path.slice(0, -3).split("/"), text = [n.body, ...n.records.map((r) => r.text)].filter(Boolean).join("\n"), d = new Date(n.at);
          if (matches({ text: `${text}\n${kind} ${title || ""} ${n.aliases.join(" ")}`, tags: [], people: [], mood: "" }, f.words)) list.push({ rec: { path, day: dayOf(d) }, e: blankEntry({ time: timeOf(d), text }), from: path });
        }
        list.sort((a, b) => (b.rec.day + b.e.time).localeCompare(a.rec.day + a.e.time));
      }
      total = list.length; list = list.slice(0, 60);
    } else list.reverse().sort((a, b) => b.e.time.localeCompare(a.e.time));
    el.createEl("h2", { text: f ? (f.key === "search" ? `搜索“${f.value}”` : f.key === "tags" ? `#${f.value}` : f.value) : day === today ? "今天" : human(day), cls: "ll-sec" });
    if (f) {
      const p = el.createDiv({ text: !total ? "没有找到，换个词试试。" : total > 60 ? `共 ${total} 条，显示最近 60 条。` : `共 ${total} 条。`, cls: "ll-filter" });
      const b = p.createEl("button", { cls: "ll-btn ll-unf" });
      setIcon(b.createSpan("ll-ic"), "x"); b.createSpan({ text: f.key === "search" ? "清空搜索" : "取消筛选" });
      b.onclick = () => this.unpick();
    }
    this.st = el.createDiv("ll-stream");
    if (!list.length && !f) this.st.createEl("p", { text: day === today ? "写一句刚刚发生的事，就从这里开始。" : "这天没有记录。", cls: "ll-empty" });
    const lead = Math.max(0, list.findIndex(({ rec: r, e }) => !e.note && layout(e, (x) => this.src(x, r.path)).top.some((x) => this.src(x, r.path)))); // 杂志风格的头条
    list.forEach(({ rec: r, e, from }, i) => (e.note ? this.stub(r, e) : this.card(r, e, i === lead, !!f, from)));
    this.ro.observe(this.st);
    for (const c of this.st.children) this.ro.observe(c);
  }

  src(path, from) {
    const f = this.app.vault.getFileByPath(path) || this.app.metadataCache.getFirstLinkpathDest(path, from);
    return f && this.app.vault.getResourcePath(f);
  }

  noteLink(el, path, from) {
    const [, kind, ...name] = path.replace(/\.md$/, "").split("/");
    el.createEl("button", { text: `${kind} / ${name.join("/")}`, cls: "ll-link" }).onclick = () => this.plugin.openNote(path, from);
  }
  // 已搬到资料的记录，只占一行
  stub(rec, e) {
    const c = this.st.createDiv("ll-stub"), p = this.plugin, file = p.noteFile(rec, e);
    c.createEl("time", { text: e.time });
    c.createSpan({ text: "存到资料：" });
    this.noteLink(c, file?.path || e.note, rec.path);
    if (p.canBack(e)) c.createEl("button", { text: "移回来", cls: "ll-link ll-back" }).onclick = () => p.fromNote(rec, e);
  }

  card(rec, e, lead, showDay, from) {
    const p = this.plugin, c = this.st.createEl("article", { cls: "ll-e" });
    if (lead) c.addClass("lead");
    if (e.id) c.dataset.id = e.id;
    const { top: cover, text } = layout(e, (x) => this.src(x, rec.path)), pics = cover.map((x) => [x, this.src(x, rec.path)]).filter((x) => x[1]);
    // 从哪张点开都能翻完这条日志的所有图：先是配图，再按正文里的顺序
    const all = [...new Set([...(e.text ? cover.filter((x) => !picsIn(fullText(e)).includes(x)) : cover), ...picsIn(fullText(e))])].map((x) => this.src(x, rec.path)).filter(Boolean);
    const zoom = (src) => new Lightbox(this.app, all, Math.max(0, all.indexOf(src))).open();
    if (pics.length) {
      c.addClass("has");
      const g = c.createDiv("ll-pics");
      if (pics.length > 1) g.addClass("many");
      for (const [, src] of pics) {
        const b = g.createEl("button", { cls: "ll-pic", attr: { "aria-label": "放大看图" } });
        b.createEl("img", { attr: { src, alt: "图片", loading: "lazy" } });
        b.onclick = () => zoom(src);
      }
    }
    const x = c.createDiv("ll-tx"), top = x.createDiv("ll-top");
    if (showDay) top.createEl("button", { text: rec.day.slice(0, 4) === String(new Date().getFullYear()) ? human(rec.day) : rec.day, cls: "ll-link" }).onclick = () => this.go(rec.day);
    top.createEl("time", { text: e.time });
    if (from) this.noteLink(top, from, from);
    const on = e.id && p.smart(), job = on && p.queue.find(e.id, "analyze"), art = on && p.queue.find(e.id, "image");
    if (!p.smart()) { /* 智能填充关掉时，只显示时间和内容 */ } else if (e.id) {
      const wait = !e.mood && job, b = top.createEl("button", { cls: "ll-mood", attr: { "aria-label": "修改心情" } });
      const ms = moodsOf(e);
      for (const m of ms) { b.createSpan("ll-dot").style.background = MOODS[m]; b.appendText(m); }
      if (!ms.length) b.appendText(e.mood || (wait ? (job.error ? "待处理" : "正在判断…") : "选心情"));
      if (wait && job.error) b.title = job.error;
      b.onclick = () => new MoodModal(this.app, ms, (v) => p.setMood(rec, e, v)).open();
    } else if (e.mood) top.createSpan({ text: e.mood });
    if (e.id) {
      const b = top.createEl("button", { cls: "ll-more", attr: { "aria-label": "更多" } });
      setIcon(b, "more-horizontal");
      b.onclick = (ev) => this.menu(ev, rec, e);
    }
    if (e.text) {
      const t = x.createDiv("ll-text"), ws = this.filter?.words;
      MarkdownRenderer.render(this.app, text, t, rec.path, this.md).then(() => { linkUp(t, e.links, p); t.querySelectorAll("input.task-list-item-checkbox").forEach((b, n) => { b.disabled = !e.id; b.onclick = (ev) => { ev.stopPropagation(); p.tick(rec, e, n); }; }); if (ws) mark(t, ws); });
      // 夹在正文里的图片，点一下放大
      t.addEventListener("click", (ev) => { if (ev.target.matches?.(".image-embed img")) { ev.stopPropagation(); zoom(ev.target.src); } });
    }
    if (e.files.length) {
      const f = x.createDiv("ll-files");
      for (const path of e.files) {
        const b = f.createEl("button", { cls: "ll-link", attr: { "aria-label": `打开 ${fileName(path)}` } });
        setIcon(b.createSpan("ll-ic"), "paperclip"); b.createSpan({ text: fileName(path) });
        b.onclick = () => (p.app.vault.getFileByPath(path) ? this.app.workspace.openLinkText(path, rec.path, "tab") : new Notice("这个附件还没同步到这台设备"));
      }
    }
    const g = x.createDiv("ll-tags");
    if (p.smart()) for (const t of e.tags) this.picker(g.createEl("button", { text: `#${t}`, cls: "ll-link" }), "tags", t);
    const src = art ? (art.taskId ? "配图中…" : "配图排队中") : "";
    if (src) g.createSpan({ text: src, cls: "ll-src", attr: art?.error ? { title: art.error } : {} });
    const todo = on && p.queue.find(e.id, "agent");
    if (todo) g.createSpan({ text: todo.want.includes("fill") ? "正在查资料…" : todo.want.includes("sort") ? "正在整理资料…" : "正在整理待办…", cls: "ll-src", attr: todo.error ? { title: todo.error } : {} });
    const mine = e.id ? p.todos().filter((x) => x.source.endsWith(`#^${e.id}`)) : [];
    if (mine.length) g.createEl("button", { text: `待办 ${mine.filter((x) => x.status === "done").length}/${mine.length}`, cls: "ll-link", attr: { "aria-label": `这条日志加了 ${mine.length} 条待办，去看看` } }).onclick = () => this.showTodos();
    if (!g.childElementCount) g.remove();
  }

  menu(ev, rec, e) {
    const p = this.plugin, m = new Menu(), hasAI = e.images.some(isAI);
    const add = (t, icon, fn) => m.addItem((i) => i.setTitle(t).setIcon(icon).onClick(fn));
    add("编辑原文", "pencil", () => new InputModal(this.app, { title: "编辑原文", plugin: p, value: fullText(e), long: true, ok: "确定修改", done: (v) => p.confirmEdit(rec, e, v, true),
      hint: e.private || !p.smart() ? "" : hasAI ? "确定后会重新判断心情和标签，并按新内容重画配图。" : "确定后会重新判断心情和标签。",
      extra: hasAI && !e.private && p.smart() ? { text: "只改文字，不换图", done: (v) => p.confirmEdit(rec, e, v, false) } : null }).open());
    if (p.smart()) add("修改标签", "tags", () => new InputModal(this.app, { title: "修改标签", value: e.tags.join(" "), hint: "用空格隔开。", done: (v) => p.setTags(rec, e, [...new Set(v.split(/\s+/).map(cleanTag).filter(Boolean))]) }).open());
    if (e.text && !e.private && p.smart()) {
      add("重新判断心情和标签", "refresh-cw", () => p.reanalyze(rec, e));
      add(hasAI ? "换一张配图" : "生成配图", "image", () => p.makeImage(rec, e));
    }
    if (e.text) add("存到资料", "folder-input", () => new NoteModal(this.app, p.kinds(), properName(e.text, e.people), (n) => p.toNote({ id: e.id, path: rec.path, day: rec.day }, n, undefined, true)).open());
    if (hasAI) add("去掉配图", "image-off", () => p.dropImage(rec, e));
    // 当时没勾智能填充的，以后想补就点这个
    if (e.private && p.smart()) add("智能填充", "wand-2", () => p.setPrivate(rec, e, false));
    m.addSeparator();
    add("打开当天文件", "file-text", () => this.app.workspace.openLinkText(rec.path, "", "tab"));
    add("删除", "trash-2", () => new ConfirmModal(this.app, "删除这条记录？", "它的照片、附件和配图会一起移到回收站。", "删除", () => p.removeEntry(rec, e)).open());
    m.showAtMouseEvent(ev);
  }

  widgets(day, today) {
    const el = this.side, p = this.plugin;
    el.empty();
    const box = (title, cls = "") => { const w = el.createDiv(`ll-w ${cls}`); w.createEl("h2", { text: title }); return w; };
    // 资料和待办页只放自己的，不放心情、小结这些日志的内容
    if (this.shelf || this.todoPage) { (this.shelf ? noteSide : todoSide)(box, this); this.contentEl.toggleClass("ll-noside", !el.childElementCount); return; }
    todoWidget(box, this);
    // 心情、小结、人物都是智能填充给的，关掉就不显示
    // 还一条都没有时不摆空图表
    if (p.smart() && p.all().some((r) => r.entries.length)) {
      // 一年
      const y = Number(day.slice(0, 4)), yr = box(y === Number(today.slice(0, 4)) ? "这一年的心情" : `${y}年的心情`, "year"), heat = yr.createDiv("ll-heat");
      const first = new Date(y, 0, 1, 12);
      for (let i = (first.getDay() + 6) % 7; i > 0; i--) heat.createSpan("off");
      for (let d = first; d.getFullYear() === y; d = new Date(y, d.getMonth(), d.getDate() + 1, 12)) {
        const k = dayOf(d), r = p.days.get(k), n = r?.entries.length, ms = dayMoods(r?.entries || []);
        const c = heat.createEl(k <= today ? "button" : "span", { attr: { title: `${human(k)}${n ? `，${n} 条${ms.length ? "，" + ms.map((x) => x.mood).join("、") : ""}` : ""}` } });
        if (n) { c.addClass("on"); c.style.background = moodPaint(ms, "135deg"); }
        if (k <= today) { c.setAttribute("aria-label", c.title); c.onclick = () => this.go(k); }
        if (k === day) c.addClass("cur");
      }
      const lg = yr.createDiv("ll-lg");
      for (const [k, v] of Object.entries(MOODS)) { const s = lg.createSpan(); s.createSpan("ll-dot").style.background = v; s.appendText(k); }
      // 从今天往回，每七天一排；在同一排里点来点去格子不动，只移动高亮
      const back = Math.max(0, Math.floor(Math.round((toDate(today) - toDate(day)) / 864e5) / 7)) * 7;
      const at = (n) => { const d = toDate(today); d.setDate(d.getDate() - back - n); return d; };
      const wk = box(back ? `${human(dayOf(at(6)))}到${human(dayOf(at(0)))}的心情` : "最近七天").createDiv("ll-week");
      for (let i = 6; i >= 0; i--) {
        const d = at(i), k = dayOf(d), ms = dayMoods(p.days.get(k)?.entries || []), c = wk.createEl("button", { attr: { "aria-label": human(k) } });
        c.onclick = () => this.go(k);
        if (k === day) { c.addClass("cur"); c.setAttribute("aria-current", "date"); }
        c.createEl("b").style.background = moodPaint(ms);
        c.createDiv({ text: k === today ? "今天" : WD[d.getDay()] }); for (const x of ms) c.createDiv({ text: x.mood });
      }
    }
    // 那年今日
    const past = p.all().filter((r) => r.day.slice(5) === day.slice(5) && r.day < day && r.entries.length).slice(0, 3);
    if (past.length) {
      const w = box("那年今日", "note");
      for (const r of past) {
        w.createEl("button", { text: `${r.day.slice(0, 4)}年${human(r.day)}`, cls: "ll-link" }).onclick = () => this.go(r.day);
        const t = r.entries.filter((e) => e.text && !e.private).sort((a, b) => b.text.length - a.text.length)[0]?.text;
        w.createEl("p", { text: t ? (t.length > 90 ? t.slice(0, 90) + "…" : t) : `记了 ${r.entries.length} 条` });
      }
    }
    if (p.smart()) {
      // 今天看刚过去的，别的日子看它所在的。去年的小结在一月里一直显示，之后翻到去年的日子就能看到
      for (const [kind, now, then] of [["week", "上周小结", "那一周的小结"], ["month", "上月小结", `${Number(day.slice(5, 7))}月小结`], ["year", "去年小结", `${day.slice(0, 4)}年小结`]]) {
        if (day === today && kind === "year" && day.slice(5, 7) !== "01") continue;
        const sum = p.sums.get((day === today ? lastSpan : spanOf)(kind, day).key);
        if (sum) box(day === today ? now : then).createEl("p", { text: sum });
        else if (day === today && p.sumDue(kind)) {
          const w = box(now), why = p.sumWhy?.[kind];
          const t = w.createEl("p", { text: p.summing ? "正在写…" : !why ? "还没写，打开一分钟后会自动写。" : why === "limited" ? "没有写成，今天的魔粒可能还没领或用完了。" : why === "token" ? "没有写成，魔搭 token 用不了，请到设置里检查。" : "没有写成，没连上魔搭，半小时后会再试。", cls: "ll-sub" });
          if (!p.summing && why === "limited") p.creditLink(t, "去魔搭领魔粒");
          if (!p.summing) w.createEl("button", { text: "现在写", cls: "ll-link" }).onclick = () => p.summaries();
        }
      }
      const ppl = p.count("people").slice(0, 10);
      if (ppl.length) {
        const w = box("常出现的人").createDiv("ll-ppl");
        for (const [n, c] of ppl) this.picker(w.createEl("button", { text: `${n} ${c}`, cls: "ll-link" }), "people", n);
      }
    }
    this.contentEl.toggleClass("ll-noside", !el.childElementCount);
  }

  // 手账和杂志用错落两列，按每张卡片的实际高度排
  lay() {
    const s = this.st;
    if (!s?.isConnected) return;
    const on = this.contentEl.dataset.skin !== "board" && this.contentEl.clientWidth > 760 && s.children.length > 1;
    s.toggleClass("mas", on);
    const a = [...s.children], h = on ? a.map((c) => { const t = getComputedStyle(c); return c.offsetHeight + parseFloat(t.marginTop) + parseFloat(t.marginBottom); }) : [];
    a.forEach((c, i) => { const v = on ? `span ${Math.max(1, Math.ceil(h[i]))}` : ""; if (c.style.gridRowEnd !== v) c.style.gridRowEnd = v; });
  }
}
