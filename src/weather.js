import { requestUrl } from "obsidian";
import { findArea } from "./area.js";
// WMO 天气代码：到这个数为止 → 名称、图标
const W = [[0, "晴", "sun"], [2, "少云", "cloud-sun"], [3, "阴", "cloud"], [48, "雾", "cloud-fog"], [57, "毛毛雨", "cloud-drizzle"], [67, "雨", "cloud-rain"], [77, "雪", "cloud-snow"], [82, "阵雨", "cloud-rain"], [86, "阵雪", "cloud-snow"], [99, "雷雨", "cloud-lightning"]];
export const iconOf = (text) => W.find((x) => x[1] === text)?.[2] || "thermometer";
const get = async (url) => JSON.parse((await requestUrl({ url })).text);

const locate = (place) => { const a = findArea(place)?.at; return a ? [a.lat, a.lon] : null; };

export async function fetchWeather(place) {
  const at = locate(place);
  if (!at) return null;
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
