// 每周、每月、每年小结：算时间区间、文件名，挑出要给 AI 的内容
const two = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const at = (day) => new Date(`${day}T12:00:00`);

export function mondayOf(day) { const d = at(day); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); }
export function addDays(day, n) { const d = at(day); d.setDate(d.getDate() + n); return iso(d); }

// 某一天所在的区间。周一到周日；每月 1 日到最后一天；1 月 1 日到 12 月 31 日
export function spanOf(kind, day) {
  const y = day.slice(0, 4), m = day.slice(0, 7);
  if (kind === "week") { const from = mondayOf(day); return { kind, key: from, from, to: addDays(from, 6) }; }
  if (kind === "month") return { kind, key: m, from: `${m}-01`, to: `${m}-${two(new Date(Number(y), Number(m.slice(5)), 0).getDate())}` };
  return { kind, key: y, from: `${y}-01-01`, to: `${y}-12-31` };
}
// 刚过去的那一周、那个月、那一年
export const lastSpan = (kind, today) => spanOf(kind, addDays(spanOf(kind, today).from, -1));

// 每年的文件夹里：周小结/周小结-2026-12-21.md、月小结/月小结-2026-12.md、年小结-2026.md
export function sumPath({ kind, key }) { return kind === "week" ? `周小结/周小结-${key}.md` : kind === "month" ? `月小结/月小结-${key}.md` : `年小结-${key}.md`; }
export function sumKey(path) { const m = path.match(/\/(?:周小结-(\d{4}-\d{2}-\d{2})|月小结-(\d{4}-\d{2})|年小结-(\d{4}))\.md$/); return m ? m[1] || m[2] || m[3] : null; }

// 太长时每条都缩短一些，还不行就均匀地抽着留，不能只留前面几天
export function fit(lines, max) {
  const size = (a) => a.reduce((n, x) => n + x.length + 1, 0);
  if (size(lines) <= max) return lines;
  let a = lines;
  for (const n of [300, 200, 120, 80, 50]) { a = lines.map((x) => (x.length > n ? x.slice(0, n) + "…" : x)); if (size(a) <= max) return a; }
  const keep = Math.max(1, Math.floor((a.length * max) / size(a)) - 1), step = a.length / keep;
  a = Array.from({ length: keep }, (_, i) => a[Math.floor(i * step)]);
  while (a.length > 1 && size(a) > max) a = a.filter((_, i) => i % 10 !== 9 || a.length < 10).slice(0, a.length < 10 ? -1 : undefined);
  return a;
}

// 给 AI 的内容，n 是用到的记录条数。私密的不用；年小结优先用已经写好的月小结，没有的月份用原文
export function sumLines(span, days, sums, max = 12000) {
  const recs = [...days.values()].filter((r) => r.day >= span.from && r.day <= span.to).sort((a, b) => (a.day < b.day ? -1 : 1));
  const open = (r) => r.entries.filter((e) => !e.private && e.text), text = (e) => e.text.replace(/\s+/g, " ");
  const n = recs.reduce((k, r) => k + open(r).length, 0), d = (r) => Number(r.day.slice(8));
  if (span.kind === "week") return { n, lines: fit(recs.flatMap((r) => open(r).map((e) => `${"日一二三四五六"[at(r.day).getDay()]} ${e.time} ${text(e)}`)), max) };
  if (span.kind === "month") return { n, lines: fit(recs.flatMap((r) => open(r).map((e) => `${d(r)}日 ${e.time} ${text(e)}`)), max) };
  const lines = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${span.key}-${two(m)}`, done = sums.get(key);
    if (done) lines.push(`${m}月：${done.replace(/\s+/g, " ").slice(0, 600)}`);
    else lines.push(...fit(recs.filter((r) => r.day.startsWith(key)).flatMap((r) => open(r).map((e) => `${m}月${d(r)}日 ${text(e)}`)), Math.floor(max / 12)));
  }
  return { n, lines };
}
