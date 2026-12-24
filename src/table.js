// Markdown 表格和格子之间互相转换
const SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (l) => {
  // 转义过的竖线先换成占位符。不用“往回看”的正则：iOS 16.4 以前不支持，整个插件会打不开
  const t = l.trim().replace(/\\\|/g, "\ue000").replace(/^\|/, "").replace(/\|$/, "");
  return t.split("|").map((c) => c.trim().replace(/\ue000/g, "|").replace(/<br\s*\/?>/gi, "\n"));
};

// 找出文字里的表格；start、end 是行号，aligns 是每列的对齐写法
export function findTables(text) {
  const lines = text.split("\n"), out = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { fence = !fence; continue; }
    if (fence || !lines[i].includes("|") || !lines[i + 1]?.includes("-") || !SEP.test(lines[i + 1])) continue;
    const head = cells(lines[i]), sep = cells(lines[i + 1]);
    if (head.length !== sep.length) continue;
    let end = i + 2;
    while (end < lines.length && lines[end].trim() && lines[end].includes("|")) end++;
    const rows = [head, ...lines.slice(i + 2, end).map(cells)].map((r) => head.map((_, k) => r[k] ?? ""));
    out.push({ start: i, end, rows, aligns: sep.map((s) => (/^:-+:$/.test(s) ? ":-:" : /-:$/.test(s) ? "--:" : /^:/.test(s) ? ":--" : "---")) });
    i = end - 1;
  }
  return out;
}

export function toMarkdown(rows, aligns = []) {
  const row = (r) => `| ${r.map((c) => c.trim().replace(/\|/g, "\\|").replace(/\n/g, "<br>")).join(" | ")} |`;
  return [row(rows[0]), `| ${rows[0].map((_, i) => aligns[i] || "---").join(" | ")} |`, ...rows.slice(1).map(row)].join("\n");
}

// 放回文字里：有 table 就替换那一张，没有就插到光标所在行后面。前后留空行，不然不会显示成表格
export function putTable(text, md, table, cursor = text.length) {
  const lines = text.split("\n");
  let a, b;
  if (table) [a, b] = [lines.slice(0, table.start), lines.slice(table.end)];
  else {
    const n = text.slice(0, cursor).split("\n").length, inside = findTables(text).find((t) => n > t.start && n <= t.end), at = inside ? inside.end : n;
    [a, b] = [lines.slice(0, at), lines.slice(at)];
  }
  const before = a.join("\n").replace(/\s+$/, ""), after = b.join("\n").replace(/^\s*\n/, "").replace(/\s+$/, "");
  return [before, md, after].filter(Boolean).join("\n\n");
}

// 去掉全空的行和列；什么都没填就返回 null。表头行一直保留
export function trimTable(rows, aligns) {
  const full = (c) => c.trim() !== "", keep = rows[0].map((_, i) => rows.some((r) => full(r[i])));
  if (!keep.some(Boolean)) return null;
  const pick = (r) => r.filter((_, i) => keep[i]);
  return { rows: rows.filter((r, i) => !i || r.some(full)).map(pick), aligns: pick(aligns) };
}
