// 记完自动同步：只管“什么时候该同步”，真正的同步在 git.js
const MIN = 60e3;
export const QUIET = MIN, WAIT_AI = 10 * MIN, RETRY = 5 * MIN, RETRY_HAND = 30 * MIN;

export class AutoSync {
  dirtyAt = 0; // 最近一次有内容变化的时间，0 表示都传上去了
  nextAt = 0; // 失败后到这个时间才再试
  lastAt = 0; // 上次同步的时间，不管成没成
  error = ""; // 最近一次失败的原因
  during = new Set(); pulled = new Set(); graceUntil = 0; running = false;

  // 有文件变了。拉下来的文件也会触发变化，那些不算
  touch(path, now = Date.now()) {
    if (this.running) this.during.add(path);
    else if (!(now < this.graceUntil && this.pulled.has(path))) this.dirtyAt = now;
  }
  begin(now = Date.now()) { this.running = true; this.lastAt = now; this.during.clear(); this.before = this.dirtyAt; this.dirtyAt = 0; }
  done(files, now = Date.now()) {
    this.running = false; this.error = ""; this.nextAt = 0;
    this.pulled = new Set(files); this.graceUntil = now + 10e3;
    if ([...this.during].some((p) => !this.pulled.has(p))) this.dirtyAt = now; // 同步途中又写了东西
  }
  fail(e, now = Date.now()) {
    this.running = false; this.error = e.message;
    this.dirtyAt = this.before || (this.during.size ? now : 0);
    this.nextAt = now + (e.kind === "conflict" || e.kind === "token" || e.kind === "repo" ? RETRY_HAND : RETRY); // 要人处理的，别老试
  }
  // 定时同步。会自动上传的设备，自己有东西要传时就等它一起
  look({ minutes, wait = true, now = Date.now() }) { return !this.running && !(wait && this.dirtyAt) && now >= this.nextAt && now - this.lastAt >= minutes * MIN; }
  // 停笔一分钟后才传；AI 还在补心情和配图就等它，最多等十分钟
  due({ jobs, now = Date.now() }) {
    return !this.running && !!this.dirtyAt && now >= this.nextAt && now - this.dirtyAt >= (jobs ? WAIT_AI : QUIET);
  }
}
