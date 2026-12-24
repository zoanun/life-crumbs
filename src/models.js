// 魔搭模型：排序、可用记录、出错后换下一个
export const IMAGE_MODELS = ["Tongyi-MAI/Z-Image-Turbo", "Qwen/Qwen-Image-2512", "Tongyi-MAI/Z-Image", "Qwen/Qwen-Image"];
const NOT_CHAT = /image|edit|sql|judge|ocr|embed|rerank|antangelmed|coder|audio|tts|video|0\.3b/i;
const HOUR = 3600e3, DAY = 24 * HOUR;

const vendor = (id) => (/^deepseek-ai\//i.test(id) ? 0 : /^qwen\//i.test(id) ? 1 : 2);
const light = (id) => (/flash|lite|mini|turbo|\b\d{1,2}b\b/i.test(id) ? 0 : 1);

export function rankChat(list) {
  return list.filter((m) => m?.id && !NOT_CHAT.test(m.id))
    .sort((a, b) => vendor(a.id) - vendor(b.id) || light(a.id) - light(b.id) || (b.created || 0) - (a.created || 0))
    .map((m) => m.id);
}

export class ModelBook {
  // data: { chat: [id], image: [id], listedAt, records: { id: {firstOk,lastOk,state,until,error} } }
  constructor(data = {}, now = Date.now) {
    this.d = Object.assign(data, { chat: data.chat || [], image: data.image || [...IMAGE_MODELS], listedAt: data.listedAt || 0, records: data.records || {} });
    this.now = now;
  }
  stale() { return this.now() - this.d.listedAt > DAY || !this.d.chat.length; }
  setChat(list) { this.d.chat = rankChat(list); this.d.listedAt = this.now(); }
  setImage(ids) { this.d.image = [...new Set([...IMAGE_MODELS, ...ids])]; }
  usable(kind) {
    return this.d[kind].filter((id) => !(this.d.records[id]?.until > this.now()));
  }
  // 刚去领了额度，限流的马上可以再试
  unlimit() { for (const r of Object.values(this.d.records)) if (r.state === "limited") r.until = 0; }
  limited(kind) { return this.d[kind].some((id) => this.d.records[id]?.state === "limited" && this.d.records[id].until > this.now()); }
  current(kind) { return this.usable(kind).find((id) => this.d.records[id]?.state === "ok") || null; }
  ok(id) {
    const r = (this.d.records[id] ||= {});
    Object.assign(r, { firstOk: r.firstOk || this.now(), lastOk: this.now(), state: "ok", until: 0, error: "" });
  }
  fail(id, kind, error = "") {
    const r = (this.d.records[id] ||= {});
    r.state = kind; r.error = error;
    r.until = this.now() + (kind === "gone" ? DAY : kind === "limited" ? HOUR : 10 * 60e3);
  }
  reset() { for (const r of Object.values(this.d.records)) r.until = 0; this.d.listedAt = 0; }
}

// 把错误分成：token（停下提示）、gone（下架，换）、limited（限流，换）、temp（临时故障）
export function classify(status, message = "") {
  if (status === 401 || status === 403) return "token";
  if (status === 429) return "limited";
  if (status === 404 || (status === 400 && /model|provider/i.test(message))) return "gone";
  return "temp";
}
