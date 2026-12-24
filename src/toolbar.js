import { setIcon } from "obsidian";
import { bar as pipe, heading, indent, link, listOp, outdent, quote, rule, wrap } from "./mdtools.js";

const TOOLS = [
  ["heading", "标题，再点换大小", heading], ["bold", "加粗", wrap("**")], ["italic", "斜体", wrap("*")], ["strikethrough", "删除线", wrap("~~")], ["highlighter", "高亮", wrap("==")], null,
  ["list", "列表", listOp("ul")], ["list-ordered", "编号列表", listOp("ol")], ["list-checks", "勾选框", listOp("task")], ["indent-decrease", "减少缩进", outdent], ["indent-increase", "增加缩进", indent], null,
  ["quote", "引用", quote], ["code", "代码", wrap("`")], ["link", "链接", link], null,
  ["|", "表格竖线", pipe], ["—", "表格横线（写完表头点一下）", rule],
];

export function iconButton(bar, icon, label, fn, cls = "") {
  const b = bar.createEl("button", { cls: `ll-tool ${cls}`, attr: { type: "button", "aria-label": label } });
  if (/^\w/.test(icon)) setIcon(b, icon); else b.setText(icon);
  b.onmousedown = (e) => e.preventDefault(); // 不抢走输入框的光标
  b.onclick = fn;
  return b;
}

// 排版工具栏，两种输入框通用；rich() 返回当前的编辑器
export function toolbar(bar, ta, rich) {
  bar.addClass("ll-tools");
  for (const t of TOOLS) {
    if (!t) { bar.createSpan("ll-sep"); continue; }
    iconButton(bar, t[0], t[1], () => {
      const r = rich()?.on ? rich() : null, old = ta.value, [s, e] = r ? r.range() : [ta.selectionStart, ta.selectionEnd], n = t[2](old, s, e);
      // 只替换变了的那一段，撤销时才能一步步退
      let a = 0, z = 0;
      while (a < old.length && a < n.text.length && old[a] === n.text[a]) a++;
      while (z < old.length - a && z < n.text.length - a && old.at(-1 - z) === n.text.at(-1 - z)) z++;
      const put = n.text.slice(a, n.text.length - z), to = old.length - z;
      if (r) return r.put(a, to, put, n.s, n.e);
      ta.focus();
      if (a < to || put) {
        ta.setSelectionRange(a, to);
        if (!ta.ownerDocument.execCommand(put ? "insertText" : "delete", false, put)) { ta.value = n.text; ta.dispatchEvent(new Event("input", { bubbles: true })); }
      }
      ta.setSelectionRange(n.s, n.e);
    });
  }
}
