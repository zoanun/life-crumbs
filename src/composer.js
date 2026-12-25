import { Menu, Notice, Platform, setIcon } from "obsidian";
import { tableTools } from "./tabletools.js";
import { dropPics, picsIn } from "./format.js";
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
  // 手机上分开三个入口：直接拍、相册里挑、别的文件；后两个都能一次选好几个
  const chooser = (attr) => { const i = box.createEl("input", { type: "file", attr: { ...attr, hidden: "" } }); i.onchange = () => { take(i.files); i.value = ""; }; return i; };
  const camera = chooser({ accept: "image/*", capture: "environment" }), album = chooser({ accept: "image/*", multiple: "" }), any = chooser({ multiple: "" });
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
  let busy = 0, touched = false;
  // 图片直接放进正文。Obsidian 编辑器里看得见；普通输入框里只有一行字，所以在下面摆缩略图，点一下去掉
  const draw = () => {
    thumbs.empty();
    if (!rich?.on) for (const path of picsIn(ta.value)) {
      const f = plugin.app.vault.getFileByPath(path);
      if (!f) continue;
      const b = thumbs.createEl("button", { attr: { "aria-label": "去掉这张图片" } });
      b.createEl("img", { attr: { src: plugin.app.vault.getResourcePath(f), alt: "" } });
      b.onclick = () => { ta.value = dropPics(ta.value, (p) => p === path); ta.dispatchEvent(new Event("input", { bubbles: true })); };
    }
    files.forEach((f, i) => {
      const b = thumbs.createEl("button", { cls: "ll-chip", attr: { "aria-label": `去掉 ${f.name}` } });
      setIcon(b.createSpan("ll-ic"), "paperclip"); b.createSpan({ text: f.name }); setIcon(b.createSpan("ll-ic"), "x");
      b.onclick = () => { files.splice(i, 1); draw(); };
    });
  };
  // 插到光标处，前后各自成行；还没点过输入框就放在最后
  const insert = (paths) => {
    const v = ta.value, [a, b] = !touched ? [v.length, v.length] : rich?.on ? rich.range() : [ta.selectionStart, ta.selectionEnd];
    const head = v.slice(0, a), tail = v.slice(b), str = (head && !head.endsWith("\n") ? "\n" : "") + paths.map((p) => `![[${p}]]`).join("\n") + (tail.startsWith("\n") ? "" : "\n"), at = a + str.length + (tail.startsWith("\n") ? 1 : 0);
    if (rich?.on) rich.put(a, b, str, Math.min(at, a + str.length), Math.min(at, a + str.length));
    else { ta.setRangeText(str, a, b, "end"); ta.dispatchEvent(new Event("input", { bubbles: true })); }
    touched = true;
  };
  const take = (list) => {
    const add = [...(list || [])], big = add.find((f) => f.size > 50 * 1024 * 1024);
    if (!add.length) return 0;
    if (big) new Notice(`“${big.name}”有 ${Math.round(big.size / 1024 / 1024)} MB，放进来以后同步会很慢，点一下可以去掉。`, 8000);
    (async () => {
      busy++; save.disabled = true;
      try {
        const paths = [];
        for (const f of add) { const p = f.type.startsWith("image/") ? await plugin.stash(f) : null; if (p) paths.push(p); else files.push(f); }
        if (paths.length) insert(paths);
      } catch (e) { console.error(e); new Notice(`没有放进来：${e.message}`); } finally { busy--; save.disabled = busy > 0; draw(); }
    })();
    return add.length;
  };
  add.onclick = (ev) => {
    if (!Platform.isMobile) return any.click();
    const m = new Menu();
    m.addItem((i) => i.setTitle("拍照").setIcon("camera").onClick(() => camera.click()));
    m.addItem((i) => i.setTitle("从相册选图片").setIcon("images").onClick(() => album.click()));
    m.addItem((i) => i.setTitle("选文件").setIcon("paperclip").onClick(() => any.click()));
    m.showAtMouseEvent(ev);
  };
  box.addEventListener("focusin", (e) => { if (e.target === ta || e.target.closest?.(".ll-rich")) touched = true; });
  ta.oninput = () => { plugin.draft = ta.value; draw(); };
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
      ta.value = plugin.draft = ""; files = []; touched = false; auto.checked = true; draw(); rich.sync(); table.draw(); say();
      onSaved?.();
    } catch (e) { console.error(e); new Notice(`没有存成功，内容还在输入框里：${e.message}`); } finally { save.disabled = false; }
  };
  save.onclick = go;
  const p = plugin.settings;
  rich = richSwitch(plugin.app, ta, bar, { on: () => p.rich, save: (v) => { p.rich = v; plugin.persist(); }, changed: () => { table.draw(); draw(); }, onSubmit: go, onFiles: take, parent: scope });
  table.draw();
  draw();
  fold();
  say();
  return { focus: () => rich.focus(), say, sync: () => { say(); if (!box.contains(box.ownerDocument.activeElement)) { ta.value = plugin.draft || ""; rich.sync(); table.draw(); draw(); } }, stop: () => { table.stop(); rich.stop(); } };
}
