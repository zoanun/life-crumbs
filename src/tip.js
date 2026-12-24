import { setIcon } from "obsidian";

// 名字旁边的小叹号：鼠标移上去或点一下，弹出说明。设置可能在单独的窗口里，所以都用按钮所在的那个窗口
let close = null;
export const closeTip = () => close?.();

export function addTip(el, name, text) {
  const b = el.createEl("button", { cls: "ll-tip", attr: { type: "button", "aria-expanded": "false" } });
  setIcon(b.createSpan({ attr: { "aria-hidden": "true" } }), "alert-circle");
  b.createSpan({ cls: "ll-sr", text: `${name}的说明` }); // 不用 aria-label，不然 Obsidian 会再弹一个自己的提示
  let pinned = false, mine = null;
  const show = () => {
    if (mine) return;
    closeTip();
    const doc = b.ownerDocument, win = doc.defaultView, box = doc.body.createDiv({ cls: "ll-tipbox", attr: { role: "status" } });
    for (const line of [].concat(typeof text === "function" ? text() : text)) box.createDiv({ text: line });
    const r = b.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, gap = 6;
    box.style.left = `${Math.max(8, Math.min(r.left - 12, win.innerWidth - w - 8))}px`;
    box.style.top = `${r.bottom + gap + h > win.innerHeight - 8 && r.top - gap - h > 8 ? r.top - gap - h : r.bottom + gap}px`;
    const out = (e) => { if (!b.contains(e.target) && !box.contains(e.target)) mine?.(); };
    const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); mine?.(); } }; // 只关说明，不关设置
    const off = () => mine?.();
    doc.addEventListener("pointerdown", out, true); doc.addEventListener("scroll", off, true); win.addEventListener("keydown", esc, true); win.addEventListener("resize", off);
    b.setAttribute("aria-expanded", "true");
    close = mine = () => {
      doc.removeEventListener("pointerdown", out, true); doc.removeEventListener("scroll", off, true); win.removeEventListener("keydown", esc, true); win.removeEventListener("resize", off);
      box.remove(); b.setAttribute("aria-expanded", "false"); close = mine = null; pinned = false;
    };
  };
  b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") show(); });
  b.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) mine?.(); });
  b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); if (pinned) mine?.(); else { show(); pinned = true; } });
  return b;
}
