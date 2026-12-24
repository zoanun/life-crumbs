import { Component, MarkdownRenderer, Modal } from "obsidian";
import { iconButton } from "./toolbar.js";
import { findTables, putTable, toMarkdown, trimTable } from "./table.js";

// 用格子填表格：回车到下一行，最后一行回车会自动加行
class TableModal extends Modal {
  constructor(app, table, done) {
    super(app);
    this.rows = table ? table.rows.map((r) => [...r]) : [["", "", ""], ["", "", ""], ["", "", ""]];
    this.aligns = table ? [...table.aligns] : ["---", "---", "---"];
    this.done = done; this.isNew = !table;
  }
  onOpen() {
    this.modalEl.addClass("ll-modal", "ll-tablep");
    this.titleEl.setText("表格");
    this.box = this.contentEl.createDiv("ll-grid2");
    const row = this.contentEl.createDiv("ll-row");
    row.createEl("button", { text: "加一行" }).onclick = () => { this.rows.push(this.rows[0].map(() => "")); this.draw(this.rows.length - 1, 0); };
    row.createEl("button", { text: "加一列" }).onclick = () => { this.rows.forEach((r) => r.push("")); this.aligns.push("---"); this.draw(0, this.rows[0].length - 1); };
    if (!this.isNew) row.createEl("button", { text: "删掉表格" }).onclick = () => { this.close(); this.done(""); };
    const ok = row.createEl("button", { text: "确定", cls: "mod-cta ll-right" });
    ok.onclick = () => {
      this.close();
      const t = trimTable(this.rows, this.aligns);
      if (t) this.done(toMarkdown(t.rows, t.aligns));
    };
    this.draw(0, 0);
  }
  draw(fr, fc) {
    this.box.empty();
    const t = this.box.createEl("table"), top = t.createEl("tr");
    this.rows[0].forEach((_, c) => {
      const b = top.createEl("td", { cls: "x" }).createEl("button", { text: "×", attr: { "aria-label": `删掉第 ${c + 1} 列` } });
      b.disabled = this.rows[0].length < 2;
      b.onclick = () => { this.rows.forEach((r) => r.splice(c, 1)); this.aligns.splice(c, 1); this.draw(0, Math.max(0, c - 1)); };
    });
    top.createEl("td", { cls: "x" });
    this.rows.forEach((r, i) => {
      const tr = t.createEl("tr", { cls: i ? "" : "head" });
      r.forEach((v, c) => {
        const el = tr.createEl("td").createEl("textarea", { attr: { rows: "1", "aria-label": `${i ? `第 ${i} 行` : "表头"}第 ${c + 1} 列`, placeholder: i ? "" : "表头" } });
        el.value = v;
        el.oninput = () => { this.rows[i][c] = el.value; };
        el.onkeydown = (e) => {
          if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
          e.preventDefault();
          if (i === this.rows.length - 1) { this.rows.push(r.map(() => "")); this.draw(i + 1, c); } else this.cell(i + 1, c)?.focus();
        };
      });
      const b = tr.createEl("td", { cls: "x" }).createEl("button", { text: "×", attr: { "aria-label": i ? `删掉第 ${i} 行` : "删掉表头行" } });
      b.disabled = this.rows.length < 2;
      b.onclick = () => { this.rows.splice(i, 1); this.draw(Math.max(0, i - 1), 0); };
    });
    this.cell(fr, fc)?.focus();
  }
  cell(r, c) { return this.box.querySelectorAll("tr")[r + 1]?.querySelectorAll("textarea")[c]; }
  onClose() { this.contentEl.empty(); }
}

// 给输入框配上“表格”按钮和表格预览；host 放预览，bar 放按钮
export function tableTools(app, ta, bar, host, rich) {
  const btn = iconButton(bar, "table", "表格");
  const view = host.createDiv("ll-tview");
  view.hidden = true;
  let comp = null, timer = 0, shown = null;
  const set = (v) => { ta.value = v; ta.dispatchEvent(new Event("input", { bubbles: true })); rich()?.sync(); draw(); };
  const edit = (i) => { const t = findTables(ta.value)[i], at = rich()?.on ? rich().cursor() : ta.selectionStart; new TableModal(app, t, (md) => { set(putTable(ta.value, md, t, at)); (rich() || ta).focus(); }).open(); };
  const draw = () => {
    // Obsidian 编辑器里本来就显示成表格，不用再预览
    const list = rich()?.on ? [] : findTables(ta.value), key = list.map((t) => toMarkdown(t.rows, t.aligns)).join("\n\n");
    if (key === shown) return;
    shown = key;
    comp?.unload(); view.empty();
    view.hidden = !list.length;
    if (!list.length) { comp = null; return; }
    comp = new Component(); comp.load();
    view.createDiv({ text: "点表格就能改", cls: "ll-sub" });
    list.forEach((t, i) => {
      const b = view.createDiv({ cls: "ll-text ll-tv", attr: { role: "button", tabindex: "0", "aria-label": "编辑这张表格" } });
      MarkdownRenderer.render(app, toMarkdown(t.rows, t.aligns), b, "", comp);
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); edit(i); };
      b.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); edit(i); } };
    });
  };
  btn.onclick = () => edit(-1);
  ta.addEventListener("input", () => { window.clearTimeout(timer); timer = window.setTimeout(draw, 250); });
  draw();
  return { draw, stop: () => { window.clearTimeout(timer); comp?.unload(); } };
}
