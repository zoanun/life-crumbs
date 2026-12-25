import { Platform, Scope, setIcon } from "obsidian";
import { iconButton } from "./toolbar.js";

// 把 Obsidian 自己的编辑器（实时预览）嵌进输入框。用的是没公开的接口，
// 任何一步出错都返回 null，调用方继续用普通输入框。内容始终同步到原来的 textarea
let Base;
function editorClass(app) {
  if (Base) return Base;
  const w = app.embedRegistry.embedByExtension.md({ app, containerEl: createDiv() }, null, "");
  w.load?.();
  w.editable = true;
  w.showEditor();
  Base = Object.getPrototypeOf(Object.getPrototypeOf(w.editMode)).constructor;
  w.unload();
  return Base;
}

export function richEditor(app, ta, { onFiles } = {}) {
  const box = createDiv("ll-rich");
  let ed = null, busy = false;
  try {
    const B = editorClass(app);
    ta.after(box);
    class Ed extends B {
      constructor() {
        super(app, box, { app, onMarkdownScroll() {}, getMode: () => "source" });
        this.owner.editMode = this;
        this.owner.editor = this.editor;
        // 手机上 Obsidian 见编辑器有焦点，就在键盘上面弹一排自己的工具栏，会盖住“记下”这排按钮。插件有自己的排版按钮，不让它弹
        if (Platform.isMobile) this.editor.hasFocus = () => false;
      }
      onUpdate(u, changed) {
        super.onUpdate(u, changed);
        if (!changed || busy) return;
        ta.value = this.editor.getValue();
        mark();
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    const mark = () => box.toggleClass("empty", !ta.value);
    ed = new Ed();
    ed.load?.();
    box.dataset.hint = ta.placeholder || "";
    const sync = () => {
      if (ed.editor.getValue() === ta.value) return mark();
      busy = true;
      try { ed.set(ta.value, true); } finally { busy = false; }
      mark();
    };
    ed.set(ta.value, true);
    mark();
    if (ed.editor.getValue() !== ta.value) throw new Error("内容没有放进编辑器");
    const own = (e) => { e.preventDefault(); e.stopPropagation(); };
    box.addEventListener("paste", (e) => { if (onFiles && !e.clipboardData?.getData("text/plain") && onFiles(e.clipboardData?.files)) own(e); }, true);
    box.addEventListener("drop", (e) => { if (onFiles?.(e.dataTransfer?.files)) own(e); }, true);
    // 让加粗之类的快捷键作用在这个编辑器上
    const typing = (on) => box.ownerDocument.body.toggleClass("ll-typing", on);
    box.addEventListener("focusin", () => { app.workspace.activeEditor = ed.owner; typing(true); });
    box.addEventListener("focusout", () => { typing(false); if (app.workspace.activeEditor === ed.owner) app.workspace.activeEditor = null; });
    box.addEventListener("mousedown", (e) => { if (e.target === box) { e.preventDefault(); ed.editor.focus(); } });
    ta.hidden = true;
    return {
      sync, focus: () => { ed.editor.focus(); ed.editor.setCursor(ed.editor.lastLine(), ed.editor.getLine(ed.editor.lastLine()).length); },
      cursor: () => ed.editor.posToOffset(ed.editor.getCursor()), has: (el) => box.contains(el),
      range: () => ["from", "to"].map((x) => ed.editor.posToOffset(ed.editor.getCursor(x))),
      // 改文字和放光标一步完成，撤销时也是一步
      put: (a, b, str, s, e) => { ed.editor.focus(); ed.editor.cm.dispatch({ changes: { from: a, to: b, insert: str }, selection: { anchor: s, head: e }, scrollIntoView: true, userEvent: "input" }); },
      destroy() { typing(false); if (app.workspace.activeEditor === ed.owner) app.workspace.activeEditor = null; try { ed.unload?.(); ed.destroy?.(); } catch (e) { console.warn("[生活日志] 编辑器关闭时出错", e.message); } box.remove(); ta.hidden = false; },
    };
  } catch (e) {
    console.warn("[生活日志] 用不了 Obsidian 编辑器，改用普通输入框：", e.message);
    try { ed?.unload?.(); } catch { /* 已经没用了 */ }
    box.remove(); ta.hidden = false;
    return null;
  }
}

// 带切换按钮的版本：on() 读设置，save(v) 存设置
export function richSwitch(app, ta, bar, { on, save, changed, parent, ...opt }) {
  let r = null;
  const btn = iconButton(bar, "type", "", null, "ll-rb");
  const show = () => { setIcon(btn, r ? "type" : "pencil-ruler"); btn.setAttribute("aria-label", r ? "换成纯文字输入框" : "换成 Obsidian 编辑器，边写边显示效果"); changed?.(!!r); };
  btn.onclick = () => { const v = !r; if (r) { r.destroy(); r = null; } else r = richEditor(app, ta, opt); save(v); show(); (r || ta).focus(); };
  // Ctrl+回车：Obsidian 会先处理快捷键，所以要在它那里登记；离开输入框就撤掉
  const scope = new Scope(parent || app.scope), host = ta.parentElement;
  let pushed = false;
  scope.register(["Mod"], "Enter", (e) => { if (!e.isComposing) opt.onSubmit?.(); return false; });
  const pop = () => { if (pushed) { app.keymap.popScope(scope); pushed = false; } };
  const mine = (el) => el === ta || !!r?.has(el);
  const into = (e) => { if (mine(e.target) && !pushed) { app.keymap.pushScope(scope); pushed = true; } };
  const out = (e) => { if (!e.relatedTarget || !mine(e.relatedTarget)) pop(); };
  host.addEventListener("focusin", into); host.addEventListener("focusout", out);
  if (on()) r = richEditor(app, ta, opt);
  show();
  return { get on() { return !!r; }, sync: () => r?.sync(), focus: () => (r || ta).focus(), cursor: () => (r ? r.cursor() : ta.selectionStart), range: () => r.range(), put: (...a) => r.put(...a), stop: () => { pop(); host.removeEventListener("focusin", into); host.removeEventListener("focusout", out); r?.destroy(); r = null; } };
}
