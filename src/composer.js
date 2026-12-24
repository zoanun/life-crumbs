import { Notice, setIcon } from "obsidian";
import { tableTools } from "./tabletools.js";
import { toolbar } from "./toolbar.js";
import { richSwitch } from "./rich.js";

export function composer(parent, plugin, onSaved, scope) {
  const box = parent.createDiv("ll-comp");
  const bar = box.createDiv();
  const ta = box.createEl("textarea", { attr: { "aria-label": "记一条", placeholder: "刚刚发生了什么？", rows: "2" } });
  ta.value = plugin.draft || "";
  const prev = box.createDiv(), thumbs = box.createDiv("ll-thumbs"), row = box.createDiv("ll-row");
  const add = row.createEl("button", { cls: "ll-btn ll-up", attr: { "aria-label": "上传图片或文件" } });
  setIcon(add, "file-up");
  // 排版按钮平时收着，要用时点开；记住上次的选择
  const fmt = row.createEl("button", { cls: "ll-btn ll-up", attr: { "aria-label": "排版" } });
  setIcon(fmt, "baseline");
  const fold = () => { const on = !!plugin.settings.tools; bar.toggleClass("ll-shut", !on); fmt.setAttribute("aria-expanded", String(on)); };
  fmt.onclick = () => { plugin.settings.tools = !plugin.settings.tools; fold(); plugin.persist(); };
  const input = box.createEl("input", { type: "file", attr: { multiple: "", hidden: "" } });
  let rich = null;
  toolbar(bar, ta, () => rich);
  const table = tableTools(plugin.app, ta, bar, prev, () => rich);
  const label = row.createEl("label"), auto = label.createEl("input", { type: "checkbox" });
  label.appendText("智能填充");
  auto.checked = true;
  const hint = row.createSpan("ll-hint"), save = row.createEl("button", { text: "记下", cls: "ll-btn ll-main" });
  let files = [];
  // 勾着“智能填充”就让 AI 补心情、标签和配图；去掉勾选，这一条就不发给 AI（存成私密）
  const say = () => { const on = plugin.smart(); label.toggleClass("ll-off", !on); hint.empty(); if (on && !auto.checked) hint.setText("这条只记原文"); else if (on && !plugin.token()) { hint.setText("想自动补上心情和配图？"); const b = hint.createEl("button", { text: "去开启", cls: "ll-link", attr: { type: "button" } }); b.onclick = (ev) => { ev.preventDefault(); plugin.openSettings("ai"); }; } };
  const draw = () => {
    thumbs.querySelectorAll("img").forEach((i) => URL.revokeObjectURL(i.src));
    thumbs.empty();
    files.forEach((f, i) => {
      const b = thumbs.createEl("button", { attr: { "aria-label": `去掉 ${f.name}` } });
      if (f.type.startsWith("image/")) b.createEl("img", { attr: { src: URL.createObjectURL(f), alt: "" } });
      else { b.addClass("ll-chip"); setIcon(b.createSpan("ll-ic"), "paperclip"); b.createSpan({ text: f.name }); setIcon(b.createSpan("ll-ic"), "x"); }
      b.onclick = () => { files.splice(i, 1); draw(); };
    });
  };
  const take = (list) => { const add = [...(list || [])], big = add.find((f) => f.size > 50 * 1024 * 1024); files.push(...add); if (add.length) draw(); if (big) new Notice(`“${big.name}”有 ${Math.round(big.size / 1024 / 1024)} MB，放进来以后同步会很慢，点一下可以去掉。`, 8000); return add.length; };
  add.onclick = () => input.click();
  input.onchange = () => { take(input.files); input.value = ""; };
  ta.oninput = () => { plugin.draft = ta.value; };
  ta.onpaste = (e) => { if (!e.clipboardData?.getData("text/plain") && take(e.clipboardData?.files)) e.preventDefault(); };
  box.ondragover = (e) => e.preventDefault();
  box.ondrop = (e) => { if (take(e.dataTransfer?.files)) { e.preventDefault(); e.stopPropagation(); } };
  auto.onchange = say;
  const go = async () => {
    if (save.disabled) return;
    if (!ta.value.trim() && !files.length) return rich.focus();
    save.disabled = true;
    try {
      await plugin.addEntry({ text: ta.value, files, isPrivate: plugin.smart() && !auto.checked });
      ta.value = plugin.draft = ""; files = []; auto.checked = true; draw(); rich.sync(); table.draw(); say();
      onSaved?.();
    } catch (e) { console.error(e); new Notice(`没有存成功，内容还在输入框里：${e.message}`); } finally { save.disabled = false; }
  };
  save.onclick = go;
  const p = plugin.settings;
  rich = richSwitch(plugin.app, ta, bar, { on: () => p.rich, save: (v) => { p.rich = v; plugin.persist(); }, changed: () => table.draw(), onSubmit: go, onFiles: take, parent: scope });
  table.draw();
  fold();
  say();
  return { focus: () => rich.focus(), say, sync: () => { say(); if (!box.contains(box.ownerDocument.activeElement)) { ta.value = plugin.draft || ""; rich.sync(); table.draw(); } }, stop: () => { table.stop(); rich.stop(); } };
}
