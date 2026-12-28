// 中国气象局的站点怎么挑、数据怎么读
// 建在山顶的站，比山下冷得多，不拿来代表城里
const PEAK = /^(华山|太华山|黄山|九华山|三清山|庐山|五台山|峨眉山|南岳|大潭山)$/;
const bare = (n) => (n.length > 2 ? n.replace(/(自治县|市|区|县)$/, "") : n);
const far = (at, s) => Math.hypot(at.lat - s[4], (at.lon - s[5]) * Math.cos((at.lat * Math.PI) / 180)) * 111;
// 先找同名的站，再找所在城市的站，都没有就用最近的。都要离得近，免得认到外省同名的地方
export function pickStation(list, area) {
  const near = list.map((s) => ({ s, km: far(area.at, s) })).filter((x) => x.km < 60 && !PEAK.test(x.s[1])).sort((a, b) => a.km - b.km);
  const named = (n) => n && near.find((x) => bare(x.s[1]) === bare(n.name));
  return (named(area.sub) || near.find((x) => x.km < 8) || named(area.city) || named(area.sub ? null : area.prov) || near.find((x) => x.km < 40))?.s[0] || null;
}
const okTemp = (n) => typeof n === "number" && Math.abs(n) < 70;
const round = (n) => Math.round(n) + 0; // 不留 -0
export function readCma(data, now) {
  const p = (n) => String(n).padStart(2, "0"), day = `${now.getFullYear()}/${p(now.getMonth() + 1)}/${p(now.getDate())}`;
  const d = data?.daily?.find((x) => x.date === day), t = data?.now?.temperature;
  const text = d && (now.getHours() >= 20 ? d.nightText : d.dayText);
  if (!text || !okTemp(t) || !okTemp(d.high) || !okTemp(d.low)) return null;
  // 实测偶尔会超出预报的高低温，跟着放宽，免得看着矛盾
  return { text, temp: round(t), high: round(Math.max(d.high, t)), low: round(Math.min(d.low, t)) };
}
