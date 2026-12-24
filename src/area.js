import DATA from "./area-data.js";

const shortProv = (n) => n.replace(/(省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$/, "");
const shortCity = (n) => (n.length > 2 ? n.replace(/市$/, "") : n);
let tree, index;

// [{ name, whole, cities: [{ name, key, lat, lon, subs: [{ name, key, lat, lon }] }] }]
// whole：直辖市和港澳，第二级就是区，可以不选
export function areas() {
  if (tree) return tree;
  const item = (s) => { const [name, lat, lon] = s.split(","); return { name, lat: Number(lat), lon: Number(lon) }; };
  tree = DATA.split("\n").map((line) => {
    const [head, ...rest] = line.split("|"), p = item(head), name = shortProv(p.name);
    const whole = /(市|特别行政区)$/.test(p.name) ? { ...p, name, key: name } : null;
    const cities = rest.map((c) => {
      const [first, ...subs] = c.split(";").map(item), city = whole ? first.name : shortCity(first.name);
      return { ...first, name: city, key: whole ? `${name} ${city}` : city, subs: subs.map((x) => ({ ...x, name: shortCity(x.name), key: `${city} ${shortCity(x.name)}` })) };
    });
    return { name, whole, cities };
  });
  return tree;
}

// 按保存的地点名找回省、市、区县。手写的“大连市”“庄河”也尽量认；有重名就不猜
export function findArea(place) {
  if (!index) {
    index = new Map();
    const loose = new Map();
    const add = (k, v) => loose.set(k, loose.has(k) ? null : v);
    for (const p of areas()) {
      if (p.whole) index.set(p.whole.key, { prov: p, at: p.whole });
      for (const c of p.cities) {
        index.set(c.key, { prov: p, city: c, at: c });
        if (p.whole) add(c.name, { prov: p, city: c, at: c });
        for (const s of c.subs) { const v = { prov: p, city: c, sub: s, at: s }; index.set(s.key, v); add(s.name, v); }
      }
    }
    for (const [k, v] of loose) if (v && !index.has(k)) index.set(k, v);
  }
  const k = String(place || "").trim();
  return index.get(k) || index.get(shortCity(k)) || null;
}
