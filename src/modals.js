import { Modal, Notice } from "obsidian";
import { composer } from "./composer.js";
import { tableTools } from "./tabletools.js";
import { toolbar } from "./toolbar.js";
import { richSwitch } from "./rich.js";
import { IMAGE_MODELS } from "./models.js";
import { cleanTitle } from "./notes.js";
import { MOODS, dayOf, timeOf } from "./format.js";

export class CaptureModal extends Modal {
  constructor(plugin, saved) { super(plugin.app); this.plugin = plugin; this.saved = saved; }
  onOpen() {
    this.modalEl.addClass("ll-modal", "ll-edit");
    this.titleEl.setText("记一条");
    this.comp = composer(this.contentEl, this.plugin, () => { this.close(); this.saved?.(); }, this.scope);
    this.comp.focus();
  }
  onClose() { this.comp?.stop(); this.contentEl.empty(); this.plugin.refresh(); }
}

export class InputModal extends Modal {
  constructor(app, { title, value = "", hint = "", long = false, ok = "保存", done, extra, plugin, secret }) { super(app); Object.assign(this, { title, value, hint, long, ok, done, extra, plugin, secret }); }
  onOpen() {
    this.modalEl.addClass("ll-modal");
    if (this.long) this.modalEl.addClass("ll-edit");
    this.titleEl.setText(this.title);
    if (this.hint) this.contentEl.createEl("p", { text: this.hint, cls: "ll-sub" });
    const bar = this.long && this.contentEl.createDiv();
    const i = this.contentEl.createEl(this.long ? "textarea" : "input", { cls: "ll-input", attr: { ...(this.long ? {} : { type: "text" }), "aria-label": this.title } });
    if (this.secret) { i.type = "password"; i.autocomplete = "off"; }
    i.value = this.value;
    if (this.long) i.rows = 8;
    const go = () => { this.close(); this.done(i.value); };
    i.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing && !this.long) { e.preventDefault(); go(); } };
    const prev = this.long && this.contentEl.createDiv(), row = this.contentEl.createDiv("ll-row ll-end");
    if (this.long) {
      toolbar(bar, i, () => this.rich);
      this.tools = tableTools(this.app, i, bar, prev, () => this.rich);
      const p = this.plugin;
      this.rich = richSwitch(this.app, i, bar, { on: () => p.settings.rich, save: (v) => { p.settings.rich = v; p.persist(); }, changed: () => this.tools.draw(), onSubmit: go, parent: this.scope });
      this.tools.draw();
    }
    if (this.extra) row.createEl("button", { text: this.extra.text }).onclick = () => { this.close(); this.extra.done(i.value); };
    row.createEl("button", { text: this.ok, cls: "mod-cta" }).onclick = go;
    (this.rich || i).focus();
  }
  onClose() { this.tools?.stop(); this.rich?.stop(); this.contentEl.empty(); }
}

// 手动存到资料：选类别、写名称
export class NoteModal extends Modal {
  constructor(app, kinds, { title, aliases }, done) { super(app); this.kinds = kinds; this.name = title; this.also = aliases; this.done = done; }
  onOpen() {
    this.modalEl.addClass("ll-modal", "ll-moodp");
    this.titleEl.setText("存到资料");
    const row = this.contentEl.createDiv("ll-row"), kind = row.createEl("select", { cls: "dropdown", attr: { "aria-label": "类别" } });
    for (const k of this.kinds) kind.createEl("option", { text: k, value: k });
    const name = row.createEl("input", { type: "text", cls: "ll-name", attr: { placeholder: "名称，例如 小林", "aria-label": "名称" } });
    name.value = this.name;
    const row2 = this.contentEl.createDiv("ll-row ll-also");
    row2.createSpan({ text: "又叫" });
    const also = row2.createEl("input", { type: "text", cls: "ll-name", attr: { placeholder: "例如 妈妈，可以不填", "aria-label": "又叫什么" } });
    also.value = this.also.join(" ");
    const end = this.contentEl.createDiv("ll-row ll-end");
    const ok = end.createEl("button", { text: "确定", cls: "mod-cta" });
    const check = () => { ok.disabled = !cleanTitle(name.value); };
    const go = () => { if (ok.disabled) return; this.close(); this.done({ kind: kind.value, title: name.value, aliases: [...new Set(also.value.split(/[\s、，,]+/).map(cleanTitle))].filter((a) => a.length > 1 && a !== cleanTitle(name.value)) }); };
    name.oninput = check; ok.onclick = go;
    name.onkeydown = also.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } };
    check(); name.focus();
  }
  onClose() { this.contentEl.empty(); }
}

// 点选心情，最多两个；点第三个时顶掉最早选的
export class MoodModal extends Modal {
  constructor(app, moods, done) { super(app); this.sel = [...moods]; this.done = done; }
  onOpen() {
    this.modalEl.addClass("ll-modal", "ll-moodp");
    this.titleEl.setText("心情，最多选两个");
    const box = this.contentEl.createDiv("ll-moods"), all = [];
    const draw = () => { for (const [k, b] of all) b.setAttribute("aria-pressed", this.sel.includes(k)); ok.disabled = !this.sel.length; };
    for (const [k, color] of Object.entries(MOODS)) {
      const b = box.createEl("button");
      b.createSpan("ll-dot").style.background = color; b.appendText(k);
      b.onclick = () => { this.sel = this.sel.includes(k) ? this.sel.filter((x) => x !== k) : [...this.sel, k].slice(-2); draw(); };
      all.push([k, b]);
    }
    const ok = this.contentEl.createDiv("ll-row ll-end").createEl("button", { text: "确定", cls: "mod-cta" });
    ok.onclick = () => { this.close(); this.done(this.sel.join("、")); };
    draw();
  }
  onClose() { this.contentEl.empty(); }
}

export class ConfirmModal extends Modal {
  constructor(app, title, text, ok, done) { super(app); Object.assign(this, { title, text, ok, done }); }
  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.createEl("p", { text: this.text });
    const r = this.contentEl.createDiv("ll-row ll-end");
    r.createEl("button", { text: "取消" }).onclick = () => this.close();
    r.createEl("button", { text: this.ok, cls: "mod-warning" }).onclick = () => { this.close(); this.done(); };
  }
}

// 动资料之前问一声。关掉、按 Esc 都算不做
export class AskModal extends Modal {
  constructor(app, { title, text, ok }, done) { super(app); Object.assign(this, { title, text, ok, done, yes: false }); }
  onOpen() {
    this.modalEl.addClass("ll-modal");
    this.titleEl.setText(this.title);
    this.contentEl.createEl("p", { text: this.text });
    const r = this.contentEl.createDiv("ll-row ll-end");
    r.createEl("button", { text: "不用了" }).onclick = () => this.close();
    r.createEl("button", { text: this.ok, cls: "mod-cta" }).onclick = () => { this.yes = true; this.close(); };
  }
  onClose() { this.contentEl.empty(); this.done(this.yes); }
}

// 今天 11:40、昨天 08:05、12月20日 09:30；不是今年的带上年份
function when(ms) {
  if (!ms) return "还没用过";
  const d = new Date(ms), now = new Date(), y = new Date(now);
  y.setDate(now.getDate() - 1);
  const day = dayOf(d), [Y, M, D] = day.split("-").map(Number);
  return `${day === dayOf(now) ? "今天" : day === dayOf(y) ? "昨天" : `${Y === now.getFullYear() ? "" : Y + "年"}${M}月${D}日`} ${timeOf(d)}`;
}

export class ModelModal extends Modal {
  constructor(plugin) { super(plugin.app); this.plugin = plugin; }
  onOpen() { this.modalEl.addClass("ll-modal", "ll-wide"); this.titleEl.setText("模型"); this.draw(); }
  draw(status = "") {
    const { contentEl: el, plugin: p } = this, { book } = p, rec = book.d.records;
    el.empty();
    el.createEl("p", { text: "优先用 DeepSeek，其次 Qwen，再用魔搭上的其他模型。当前模型不能用时会自动换下一个。" });
    if (!p.token()) el.createEl("p", { text: "还没有填写魔搭 token。", cls: "ll-warn" });
    const t = el.createDiv("ll-tbl").createEl("table"), h = t.createEl("thead").createEl("tr");
    for (const x of ["模型", "用途", "上次使用", "状态"]) h.createEl("th", { text: x });
    const b = t.createEl("tbody");
    for (const kind of ["chat", "image"]) {
      const ids = book.d[kind], cur = book.current(kind);
      // 不可用的不列出来；偶尔出错但以前成功过的还留着
      const show = ids.filter((id, i) => { const x = rec[id]; return x?.state ? x.state !== "gone" && (x.state !== "temp" || x.firstOk) : i < (kind === "chat" ? 8 : IMAGE_MODELS.length); });
      if (!show.length) b.createEl("tr").createEl("td", { text: kind === "chat" ? "现在没有能用的文字模型，会自动再找" : "现在没有能用的配图模型，会自动再找", attr: { colspan: "4" } });
      for (const id of show) {
        const r = rec[id] || {};
        const state = id === cur ? "使用中" : (r.until > Date.now() && { limited: "限流", temp: "出错" }[r.state]) || "备用";
        const tr = b.createEl("tr");
        for (const x of [id.split("/")[1], kind === "chat" ? "心情、标签" : "配图", when(r.lastOk), state]) tr.createEl("td", { text: x });
        if (r.error) tr.title = r.error;
      }
    }
    const row = el.createDiv("ll-row ll-end");
    this.plugin.creditLink(row, "去魔搭领魔粒").addClass("ll-left0");
    row.createSpan({ text: status, cls: "ll-hint" });
    const go = row.createEl("button", { text: "重新查找", cls: "mod-cta" });
    go.disabled = this.busy || !p.token();
    go.onclick = () => this.search();
  }
  async search() {
    const { ai, book } = this.plugin;
    this.busy = true;
    try {
      book.reset();
      this.draw("正在获取模型列表…");
      await ai.refresh();
      const list = book.d.chat.slice(0, 10), began = Date.now();
      for (const [i, id] of list.entries()) {
        this.draw(`正在试 ${i + 1}/${list.length}`);
        const stop = await ai.probe(id);
        if (stop) throw stop;
        // 每试一个都要扣魔粒，有 3 个能用就够了
        if (list.filter((x) => book.d.records[x]?.state === "ok" && !(book.d.records[x].until > Date.now()) && book.d.records[x].lastOk >= began).length >= 3) break;
      }
      this.plugin.queue.retryAll();
      this.busy = false;
      this.draw(`试完了，${list.filter((id) => book.d.records[id]?.state === "ok" && book.d.records[id].lastOk >= began).length} 个能用`);
    } catch (e) { this.busy = false; this.draw("没有查完"); new Notice(e.message); }
    await this.plugin.persist();
  }
  onClose() { this.contentEl.empty(); }
}
