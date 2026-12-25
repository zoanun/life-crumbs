// 日志文件夹改名：检查名字、改链接、认出别的设备改过的名字
export function badFolder(name, old, notes = "资料") {
  if (!name) return "名字不能空着";
  if (/[\\:*?"<>|#^[\]]/.test(name) || name.split("/").some((x) => !x.trim() || x !== x.trim() || x.startsWith(".") || x.endsWith("."))) return "名字里不能有 \\ : * ? \" < > | # ^ [ ] 这些符号，也不能用点开头或结尾";
  const inside = (a, b) => a.toLowerCase() === b.toLowerCase() || a.toLowerCase().startsWith(b.toLowerCase() + "/");
  if (inside(name, notes) || inside(notes, name)) return `“${notes}”文件夹是放资料的，请换一个名字`;
  if (inside(name, "待办") || inside("待办", name)) return "“待办”文件夹是放待办的，请换一个名字";
  if (inside(name, old) || inside(old, name)) return "新旧文件夹不能一个套着另一个，也不能只改大小写";
  return "";
}
// 只改链接里的路径，正文提到这个名字的不动
export const relinkText = (s, old, now) => s.split(`[[${old}/`).join(`[[${now}/`);
// 任务和撤销记录里：路径直接换开头，整段正文只换链接
export function relinkData(x, old, now) {
  if (typeof x === "string") return x.startsWith(old + "/") ? now + x.slice(old.length) : relinkText(x, old, now);
  if (Array.isArray(x)) return x.map((v) => relinkData(v, old, now));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "text" && typeof v === "string" ? relinkText(v, old, now) : relinkData(v, old, now)]));
  return x;
}
// 哪些文件夹里有“年份/日期.md”
export function dayFolders(paths) {
  const m = new Map();
  for (const p of paths) { const x = p.match(/^(.+)\/(\d{4})\/\2-\d{2}-\d{2}\.md$/); if (x) m.set(x[1], [...(m.get(x[1]) || []), p]); }
  return m;
}
