import { picsIn } from "./format.js";

// 后台任务：判断心情标签（analyze）和配图（image）。任务存盘，关掉 Obsidian 也不会丢
const MIN = 60e3;
export const IMAGE_GAP = MIN; // 两次提交生图至少隔这么久
export const MAX_IMAGE_TRIES = 3;

export class Queue {
  // host: { jobs, imageDays, pace: {imageAt}（上次提交生图的时间）, ai, getEntry(job), applyAnalysis(job,r), saveImage(job,url), tags(), settings(), persist(), changed(), notify(msg) }
  constructor(host, now = Date.now) { this.h = host; this.now = now; this.busy = { analyze: false, image: false, merge: false, agent: false }; }

  find(id, kind) { return this.h.jobs.find((j) => j.id === id && j.kind === kind); }
  on() { return this.h.settings?.().smart !== false; } // 智能填充的总开关
  add(job) {
    if (!this.on() && job.kind !== "merge") return; // 合并资料的先排着，打开后再做
    this.remove(job.id, job.kind);
    this.h.jobs.push({ tries: 0, nextAt: 0, ...job });
  }
  remove(id, kind) {
    const j = this.h.jobs;
    for (let i = j.length - 1; i >= 0; i--) if (j[i].id === id && (!kind || j[i].kind === kind)) j.splice(i, 1);
  }
  retryAll() { for (const j of this.h.jobs) j.nextAt = 0; }

  // 心情和配图各走一条线，配图慢不会拖住心情；每条线一次只做一个
  async tick() { await Promise.all([this.run("analyze"), this.run("image"), this.run("merge"), this.run("agent")]); }

  async run(kind) {
    if (this.busy[kind] || !this.on()) return;
    const due = this.h.jobs.filter((j) => j.kind === kind && j.nextAt <= this.now());
    // 已提交的图先取完，再提交下一张
    const flying = kind === "image" && this.h.jobs.find((j) => j.kind === "image" && j.taskId);
    const job = flying ? due.find((j) => j === flying) : due[0];
    if (!job) return;
    this.busy[kind] = true;
    try {
      if (kind === "merge") { await this.h.mergeNote(job); this.drop(job); return; }
      const entry = await this.h.getEntry(job);
      if (!entry || (entry.private && !job.manual)) this.drop(job);
      else await this[kind](job, entry);
    } catch (e) { this.failed(job, e); } finally {
      this.busy[kind] = false;
      await this.h.persist();
      this.h.changed();
    }
  }
  drop(job) { const i = this.h.jobs.indexOf(job); if (i >= 0) this.h.jobs.splice(i, 1); }
  alive(job) { return this.h.jobs.includes(job); }

  failed(job, e) {
    job.error = e.message;
    if (e.kind === "token") { job.nextAt = this.now() + 30 * MIN; this.h.notify(e.message); return; }
    if (e.kind === "limited") {
      // 还有没限流的生图模型就一分钟后换它，否则半小时后再看
      const other = job.kind === "image" && !e.broke && this.h.ai.book?.usable("image").length;
      if (!other) this.h.limited?.(e, job.kind); // 没魔粒了，或者几个模型都试过还不行
      job.nextAt = this.now() + (other ? IMAGE_GAP : 30 * MIN);
      return;
    }
    if (!e.kind) console.error("[生活日志]", e);
    job.tries++;
    job.nextAt = this.now() + Math.min(60, 2 ** Math.min(job.tries, 6)) * MIN / 2;
  }

  async analyze(job, entry) {
    if (!entry.text) return this.drop(job);
    const r = await this.h.ai.analyze(entry.text, this.h.tags(), this.h.titles?.(), this.h.todoNames?.());
    if (!this.alive(job)) return; // 等待期间原文被改过，已有新任务
    if (job.names) { await this.h.addPeople(job, r, entry.text); return this.drop(job); } // 只是回头认人名
    // 要查资料、要加待办的，另外排一个任务；同一条日志只处理一次
    const act = job.names || !this.h.runAgent || !this.h.canAct?.(job) ? [] : (r.act || []).filter((x) => x !== "todo" || this.h.settings().autoTodo);
    if (act.length) {
      this.add({ id: job.id, path: job.path, day: job.day, kind: "agent", want: act, find: r.find || "" });
      if (act.includes("fill") || !r.note?.force) r.note = null; // 说了待办的，日志要留着
    }
    // 纯介绍的内容搬到资料，用户明说是资料的不看开关；移回来过的（手动里有“日志”）不再搬
    if (r.note && (r.note.force || this.h.settings().autoNote) && !entry.manual.includes("日志") && (await this.h.toNote(job, r.note, entry.text))) { this.remove(job.id, "analyze"); this.remove(job.id, "image"); return; }
    await this.h.applyAnalysis(job, r, entry.text);
    this.drop(job);
    const s = this.h.settings(), day = job.day;
    // 用户确定修改后，按新内容重画；旧图留到新图画好再换
    if (job.redraw) { this.add({ id: job.id, path: job.path, day, kind: "image", prompt: r.prompt || entry.text.slice(0, 200), replace: true }); return; }
    // 直接在日志文件里改的，没有“确定”这一步，不自动配图
    if (s.autoImage && !job.noImage && !act.includes("fill") && !entry.images.length && !picsIn(entry.text).length && r.prompt && (this.h.imageDays[day] || 0) < s.maxImages && !this.find(job.id, "image")) {
      this.h.imageDays[day] = (this.h.imageDays[day] || 0) + 1;
      this.add({ id: job.id, path: job.path, day, kind: "image", prompt: r.prompt });
    }
  }

  async agent(job, entry) {
    if (!entry.text) return this.drop(job);
    await this.h.runAgent(job, entry);
    this.drop(job);
  }

  async image(job, entry) {
    if ((entry.images.length || picsIn(entry.text).length) && !job.replace) return this.drop(job);
    const free = this.h.pace.imageAt ? this.h.pace.imageAt + IMAGE_GAP : 0;
    if (!job.taskId && free > this.now()) { job.nextAt = free; return; }
    if (!job.prompt) {
      const r = await this.h.ai.analyze(entry.text, this.h.tags());
      job.prompt = r.prompt || entry.text.slice(0, 200);
    }
    if (!job.taskId) {
      let t;
      this.h.pace.imageAt = this.now();
      try { t = await this.h.ai.submitImage(job.prompt); } catch (e) {
        if (e.kind === "none") await this.h.ai.findImageModels().catch(() => {});
        throw e;
      }
      Object.assign(job, t, { submittedAt: this.now(), nextAt: this.now() + 5e3, error: "" });
      return;
    }
    let r;
    try { r = await this.h.ai.pollImage(job.taskId); } catch (e) {
      // 任务已过期才重新提交；断网和限流都继续等原任务，免得重复扣额度
      if (e.kind === "gone" || (e.kind === "temp" && /not found|expired/i.test(e.message))) return this.resubmit(job, e.message);
      if (e.kind === "token") throw e;
      job.nextAt = this.now() + 30e3;
      return;
    }
    if (r.failed && r.broke) { delete job.taskId; throw Object.assign(new Error(r.error), { kind: "limited", broke: true }); } // 不算失败次数，领了魔粒接着画
    if (r.failed) return this.resubmit(job, r.error);
    if (!r.done) {
      const waited = this.now() - job.submittedAt;
      if (waited > 24 * 60 * MIN) return this.resubmit(job, "等了一天还没生成");
      job.nextAt = this.now() + (waited > 2 * MIN ? 20e3 : 5e3);
      return;
    }
    if (!this.alive(job)) return;
    await this.h.saveImage(job, r.url);
    this.drop(job);
  }

  resubmit(job, error) {
    if (job.model) this.h.ai.book?.fail(job.model, "temp", error);
    job.fails = (job.fails || 0) + 1;
    delete job.taskId;
    if (job.fails >= MAX_IMAGE_TRIES) { this.drop(job); this.h.notify(`配图没有成功：${error}`); return; }
    job.error = error;
    job.nextAt = this.now() + 30e3;
  }
}
