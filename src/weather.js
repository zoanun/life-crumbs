import { requestUrl } from "obsidian";
import { findArea } from "./area.js";
import { pickStation, readCma } from "./station.js";
// WMO 天气代码：到这个数为止 → 名称、图标
const W = [[0, "晴", "sun"], [2, "少云", "cloud-sun"], [3, "阴", "cloud"], [48, "雾", "cloud-fog"], [57, "毛毛雨", "cloud-drizzle"], [67, "雨", "cloud-rain"], [77, "雪", "cloud-snow"], [82, "阵雨", "cloud-rain"], [86, "阵雪", "cloud-snow"], [99, "雷雨", "cloud-lightning"]];
// 气象局的说法更细，比如“雷阵雨”“小到中雪”“多云”
const MORE = [[/雷/, "cloud-lightning"], [/雪|冰/, "cloud-snow"], [/雨/, "cloud-rain"], [/雾|霾|沙|尘/, "cloud-fog"], [/多云/, "cloud-sun"], [/阴/, "cloud"], [/晴/, "sun"]];
export const iconOf = (text) => W.find((x) => x[1] === text)?.[2] || MORE.find(([r]) => r.test(text))?.[1] || "thermometer";
const get = async (url) => JSON.parse((await requestUrl({ url })).text);

const locate = (place) => { const a = findArea(place)?.at; return a ? [a.lat, a.lon] : null; };

// ---------- 中国气象局 ----------
const CMA = "https://weather.cma.cn/api";
async function fromCma(place, stations) {
  const area = findArea(place);
  if (!(place in stations)) {
    const id = pickStation((await get(`${CMA}/map/weather/1`)).data.city.filter((s) => s[2] === "中国"), area);
    if (!id) return null;
    stations[place] = id;
  }
  return readCma((await get(`${CMA}/weather/view?stationid=${stations[place]}`)).data, new Date());
}

// 先问中国气象局，问不到再用 Open-Meteo。stations 记住每个地点用哪个站
export async function fetchWeather(place, stations = {}) {
  const at = locate(place);
  if (!at) return null;
  const home = await fromCma(place, stations).catch(() => null);
  if (home) return home;
  const [a, b] = at;
  const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${a}&longitude=${b}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`);
  return { text: W.find(([n]) => j.current.weather_code <= n)?.[1] || "", temp: Math.round(j.current.temperature_2m), high: Math.round(j.daily.temperature_2m_max[0]), low: Math.round(j.daily.temperature_2m_min[0]) };
}

// 以前某一天的天气。近两个月用预报接口，更早的用历史库
export async function fetchPast(place, day) {
  const at = locate(place);
  if (!at) return null;
  const recent = Date.now() - new Date(`${day}T12:00:00`).getTime() < 60 * 86400e3;
  const base = recent ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive";
  const { daily: d } = await get(`${base}?latitude=${at[0]}&longitude=${at[1]}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&start_date=${day}&end_date=${day}`);
  if (d?.weather_code?.[0] == null || d.temperature_2m_max[0] == null) return null;
  return { text: W.find(([n]) => d.weather_code[0] <= n)?.[1] || "", high: Math.round(d.temperature_2m_max[0]), low: Math.round(d.temperature_2m_min[0]) };
}
