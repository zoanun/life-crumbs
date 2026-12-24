// 工具栏的文字处理：输入全文和选区，返回新的全文和选区
const MARK = /^([ \t]*)(?:([-*+]) \[.\] |([-*+]) |(\d+)[.)] )/;
const TASK = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[(.)\](?=[ \t])/;
const kindOf = (l) => { const m = l.match(MARK); return m ? (m[2] ? "task" : m[3] ? "ul" : "ol") : ""; };

// 对选中的每一行做处理；没选中就是光标所在的行，光标跟着文字走
function lines(text, s, e, fn) {
  const a = text.lastIndexOf("\n", s - 1) + 1, end = text.indexOf("\n", e > s && text[e - 1] === "\n" ? e - 1 : e), b = end < 0 ? text.length : end;
  const old = text.slice(a, b), list = old.split("\n"), one = list.length === 1;
  const out = fn(one ? list : list.map((l) => l), one).join("\n"), next = text.slice(0, a) + out + text.slice(b);
  if (one) { const move = (p) => Math.max(a, Math.min(a + out.length, p + out.length - old.length)); return { text: next, s: move(s), e: move(e) }; }
  return { text: next, s: a, e: a + out.length };
}
// 处理有字的行；只有一行时空行也处理
const each = (fn) => (list, one) => { let n = 0; return list.map((l) => (l.trim() || one ? fn(l, n++) : l)); };

export function listOp(kind) {
  return (t, s, e) => lines(t, s, e, (list, one) => {
    const off = list.filter((l) => l.trim() || one).every((l) => kindOf(l) === kind);
    return each((l, i) => {
      const m = l.match(MARK), pad = m ? m[1] : l.match(/^[ \t]*/)[0], rest = l.slice(m ? m[0].length : pad.length);
      return pad + (off ? "" : kind === "ul" ? "- " : kind === "ol" ? `${i + 1}. ` : "- [ ] ") + rest;
    })(list, one);
  });
}
// 标题：没有 → 一级 → 二级 → 三级 → 没有
export const heading = (t, s, e) => lines(t, s, e, (list, one) => {
  const n = ((list.find((l) => l.trim()) || "").match(/^(#{1,6}) /)?.[1].length || 0) + 1;
  return each((l) => (n > 3 ? "" : "#".repeat(n) + " ") + l.replace(/^#{1,6} /, ""))(list, one);
});
export const quote = (t, s, e) => lines(t, s, e, (list, one) => {
  const off = list.filter((l) => l.trim() || one).every((l) => /^> ?/.test(l));
  return list.map((l) => (off ? l.replace(/^> ?/, "") : "> " + l));
});
// 列表用制表符缩进；普通文字用两个全角空格，因为制表符会被当成代码块
export const indent = (t, s, e) => lines(t, s, e, each((l) => (MARK.test(l) ? "\t" : "\u3000\u3000") + l));
export const outdent = (t, s, e) => lines(t, s, e, each((l) => l.replace(/^(?:\t|\u3000{1,2}| {1,4})/, "")));

// 加粗之类：选中的文字两边加记号，已经有就去掉；跨行时每行各加
export function wrap(mark) {
  const n = mark.length;
  // “*”要避开“**”：两边的星号是单数个才算斜体
  const has = (x) => x.length > 2 * n && x.startsWith(mark) && x.endsWith(mark) && (mark !== "*" || (x.match(/^\*+/)[0].length % 2 === 1 && x.match(/\*+$/)[0].length % 2 === 1));
  return (t, s, e) => {
    while (s < e && /\s/.test(t[s])) s++;
    while (e > s && /\s/.test(t[e - 1])) e--;
    const sel = t.slice(s, e);
    if (sel.includes("\n")) {
      const parts = sel.split("\n").map((l) => { const p = l.match(MARK)?.[0] || l.match(/^(?:#{1,6} |> |\s*)/)[0]; return [p, l.slice(p.length)]; });
      const off = parts.every(([, x]) => !x.trim() || has(x)), out = parts.map(([p, x]) => p + (!x.trim() ? x : off ? x.slice(n, -n) : has(x) ? x : mark + x + mark)).join("\n");
      return { text: t.slice(0, s) + out + t.slice(e), s, e: s + out.length };
    }
    if (has(sel)) return { text: t.slice(0, s) + sel.slice(n, -n) + t.slice(e), s, e: e - 2 * n };
    const l = t.slice(0, s).match(mark === "*" ? /\**$/ : /$/)[0].length;
    if (t.slice(s - n, s) === mark && t.slice(e, e + n) === mark && s >= n && (mark !== "*" || l % 2 === 1)) return { text: t.slice(0, s - n) + sel + t.slice(e + n), s: s - n, e: e - n };
    if (!sel) {
      // 光标在记号里面的末尾：跳出来，接着写普通文字
      const run = t.slice(e).match(/^\**/)[0].length, line = t.slice(t.lastIndexOf("\n", s - 1) + 1, s);
      if (t.startsWith(mark, e) && line.includes(mark) && !line.endsWith(mark) && (mark !== "*" || run % 2 === 1)) return { text: t, s: s + n, e: s + n };
      // 放两个字并选中，打字就替换。空着的 **** 会被当成分隔线，光标会乱跑
      return { text: t.slice(0, s) + mark + "文字" + mark + t.slice(e), s: s + n, e: s + n + 2 };
    }
    return { text: t.slice(0, s) + mark + sel + mark + t.slice(e), s: s + n, e: e + n };
  };
}
export function link(t, s, e) {
  const sel = t.slice(s, e), url = /^https?:\/\/\S+$/.test(sel), out = url ? `[](${sel})` : `[${sel}]()`, at = s + (url || !sel ? 1 : out.length - 1);
  return { text: t.slice(0, s) + out + t.slice(e), s: at, e: at };
}

// 竖线：两边自动留空格
export function bar(t, s, e) {
  const before = t.slice(t.lastIndexOf("\n", s - 1) + 1, s), out = (before && !/\s$/.test(before) ? " " : "") + "| ";
  return { text: t.slice(0, s) + out + t.slice(e), s: s + out.length, e: s + out.length };
}
// 横线：光标在表头那行，就补齐整行分隔线和一行空格子；别处就插一条分隔线
export function rule(t, s, e) {
  const a = t.lastIndexOf("\n", s - 1) + 1, z = t.indexOf("\n", e), b = z < 0 ? t.length : z, line = t.slice(a, b).trim();
  if (!line.includes("|")) {
    const head = t.slice(0, b).replace(/\s+$/, ""), out = (head ? head + "\n\n" : "") + "---\n\n", rest = t.slice(b).replace(/^\n+/, "");
    return { text: out + rest, s: out.length, e: out.length };
  }
  const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()), prev = t.slice(0, a);
  const gap = prev.trim() && !/\n\n$/.test(prev) ? "\n" : "", row = (f) => `| ${cells.map(f).join(" | ")} |`;
  const top = `${prev}${gap}${row((c) => c)}\n${row(() => "---")}\n`;
  return { text: top + row(() => "  ") + (t.slice(b) || "\n"), s: top.length + 2, e: top.length + 2 };
}

// 把第 n 个勾选框打勾或取消，代码块里的不算
export function toggleTask(text, n) {
  let fence = "", i = -1;
  return text.split("\n").map((l) => {
    const f = l.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ""; return l; }
    const m = !fence && l.match(TASK);
    if (!m || ++i !== n) return l;
    return m[0].slice(0, -2) + (m[1] === " " ? "x" : " ") + "]" + l.slice(m[0].length);
  }).join("\n");
}
// 去掉首尾空白，但保留第一行的全角空格缩进
export const tidy = (s) => s.replace(/^(?:[ \t\r\u3000]*\n)+/, "").replace(/^[ \t]+/, "").replace(/\s+$/, "");
