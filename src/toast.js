import { setIcon } from "obsidian";

// 屏幕下方的进度小框：同一个框里换文字，成功后自己消失，失败停久一点，点一下就关
export function toast() {
  let el = null, timer;
  const hide = () => { window.clearTimeout(timer); el?.remove(); el = null; };
  const show = (kind, text, icon, ms, buttons = []) => {
    window.clearTimeout(timer);
    if (!el) el = activeDocument.body.createDiv({ cls: "ll-toast", attr: { role: "status", "aria-live": "polite" } });
    el.onclick = kind === "ask" ? null : hide;
    el.dataset.kind = kind;
    el.empty();
    setIcon(el.createSpan(), icon);
    const d = el.createDiv({ text });
    if (buttons.length) { const r = d.createDiv("ll-tb"); for (const [name, fn] of buttons) r.createEl("button", { text: name }).onclick = (e) => { e.stopPropagation(); hide(); fn(); }; }
    if (ms) timer = window.setTimeout(hide, ms);
  };
  return { busy: (x) => show("busy", x + "…", "loader-2"), done: (x) => show("done", x, "check", 3500), fail: (x, ms = 12000) => show("fail", x, "alert-circle", ms), ask: (x, buttons) => show("ask", x, "info", 0, buttons), remove: hide };
}
