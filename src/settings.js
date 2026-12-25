import { Notice, Platform, PluginSettingTab, Setting } from "obsidian";
import { ENGINES } from "./search.js";
import { GuideModal } from "./guides.js";
import { ConfirmModal, ModelModal } from "./modals.js";
import { badFolder } from "./folder.js";
import { NOTE_DIR } from "./notes.js";
import { CityModal } from "./city.js";
import { parseRemote } from "./git.js";
import { SKINS } from "./view.js";
import { addTip, closeTip } from "./tip.js";

const TABS = { base: "基本", ai: "智能填充", look: "外观", sync: "同步" };

export class SettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; this.tab = "base"; }
  display() {
    const { containerEl: el } = this;
    this.badUrl = false;
    closeTip();
    el.empty();
    const bar = el.createDiv({ cls: "ll-tabs", attr: { role: "tablist" } });
    for (const [key, name] of Object.entries(TABS)) {
      const b = bar.createEl("button", { text: name, attr: { role: "tab", "aria-selected": String(key === this.tab) } });
      if (key === "ai" && this.plugin.smart() && !this.plugin.token()) { b.addClass("ll-dot1"); b.setAttribute("aria-label", "智能填充，还没填魔搭 token"); }
      b.onclick = () => { this.tab = key; this.display(); this.containerEl.querySelector(".ll-tabs [aria-selected=true]")?.focus(); };
    }
    this[this.tab](el.createDiv({ cls: "ll-set", attr: { role: "tabpanel" } }));
  }

  hide() { closeTip(); super.hide(); }
  // 一行设置。说明不直接写出来，放在名字旁边的小叹号里
  row(el, name, tip) {
    const x = new Setting(el).setName(name);
    if (tip) addTip(x.nameEl, name, tip);
    return x;
  }
  async save() { await this.plugin.persist(); this.plugin.refresh(); }
  toggle(el, name, tip, key) {
    const s = this.plugin.settings;
    return this.row(el, name, tip).addToggle((t) => t.setValue(s[key]).onChange((v) => { s[key] = v; this.save(); }));
  }

  base(el) {
    const p = this.plugin, s = p.settings;
    const city = this.row(el, "常住城市", "用来显示当地天气，不填也行。");
    city.addButton((b) => b.setButtonText(s.city || "选择城市").onClick(() => new CityModal(p, { place: s.city, done: async (c) => { b.setButtonText(c); await p.setCity(c); this.display(); } }).open()));
    if (s.city) city.addExtraButton((b) => b.setIcon("x").setTooltip("不显示天气").onClick(async () => { await p.setCity(""); this.display(); }));
    this.row(el, "日志文件夹", "日志存在这个文件夹里。改了名字，以前的日志会自动搬过去。").addText((t) => {
      t.setValue(s.folder);
      t.inputEl.setAttribute("aria-label", "日志文件夹");
      t.inputEl.addEventListener("change", () => {
        const v = t.getValue().trim().replace(/^\/+|\/+$/g, ""), old = s.folder;
        t.setValue(old); // 移好了才显示新名字
        if (v === old) return;
        const bad = badFolder(v, old, NOTE_DIR);
        if (bad) { new Notice(bad, 6000); return; }
        const n = this.app.vault.getFiles().filter((f) => f.path.startsWith(old + "/")).length;
        new ConfirmModal(this.app, `把“${old}”改成“${v}”？`, n ? `会移动 ${n} 个文件，并改好里面的链接。如果用 git 同步，先让别的设备都同步一次，免得它们没传的内容和这次改名冲突。` : "现在还没有日志，直接改名。", "移动", async () => {
          const e = await p.moveFolder(v);
          new Notice(e || `好了，日志已经在“${v}”里`, e ? 10000 : 4000);
          this.display();
        }).open();
      });
    });
  }

  look(el) {
    const s = this.plugin.settings;
    const skin = new Setting(el).setName("首页风格"), seg = skin.controlEl.createDiv({ cls: "ll-seg ll-segs", attr: { role: "group", "aria-label": "首页风格" } });
    for (const [k, name] of Object.entries(SKINS)) {
      const b = seg.createEl("button", { text: name, attr: { "aria-pressed": String(k === s.skin) } });
      b.onclick = () => { s.skin = k; for (const x of seg.children) x.setAttribute("aria-pressed", String(x === b)); this.plugin.dress(); this.save(); };
    }
    this.row(el, "图片大小", "图片平时显示多大。点一下图片可以放大看。").addSlider((x) => x.setLimits(120, 400, 20).setValue(s.imgSize).setDynamicTooltip().onChange((v) => { s.imgSize = v; this.save(); }));
    this.toggle(el, "启动时打开首页", "", "openOnStart");
  }

  ai(el) {
    const p = this.plugin, s = p.settings;
    this.row(el, "智能填充", ["管这些：心情、标签、配图、人物、资料整理、待办、小结。", "关掉后这些都停，已有的不会删。"]).addToggle((t) => t.setValue(p.smart()).onChange(async (v) => { s.smart = v; await this.save(); if (v) p.queue.retryAll(); this.display(); }));
    if (!p.smart()) return;
    const env = Platform.isDesktopApp && typeof process !== "undefined" && process.env?.MODELSCOPE_API_KEY;
    this.secret(el, "魔搭 token", { get: () => p.token(), set: (v) => p.setToken(v), tip: () => [
      (p.fileToken || env) && !p.hasOwnToken() ? "相当于一把钥匙，已经自动读到了，不用再填。在这里改，只影响这台设备。" : "相当于一把钥匙，填了就能智能填充，文字会交给魔搭处理。只存在这台设备上，每台各填一次。",
      "魔粒是魔搭的免费额度，每天登录一次魔搭才会发。",
    ], describe: (d) => {
      const ok = !!p.token();
      if (!ok) d.createDiv({ text: "必填，填了才能智能填充", cls: "ll-need" });
      const x = d.createDiv("ll-links");
      if (ok) p.creditLink(x, "去魔搭领魔粒");
      this.guide(x, "modelscope");
    } });
    this.tester(el, "真的用一次看看，会花一点点魔粒。", () => p.testAI());
    this.row(el, "模型", "看看现在用的是哪个。平时不用管。").addButton((b) => b.setButtonText("查看").onClick(() => new ModelModal(p).open()));
    new Setting(el).setName("配图").setHeading();
    this.toggle(el, "自动配图", "没有封面的日志，会帮你画一张。照片放在文字最前面，就用它当封面，不再画；放在中间或最后，照片留在原处，另外画一张当封面。", "autoImage");
    this.row(el, "每天最多自动配图", "画图比较费魔粒，画够这么多张，当天就不再自动画了。").addSlider((x) => x.setLimits(1, 10, 1).setValue(s.maxImages).setDynamicTooltip().onChange((v) => { s.maxImages = v; this.save(); }));
    new Setting(el).setName("资料").setHeading();
    this.toggle(el, "自动整理资料", "介绍某个人、某件东西的内容，会自动收进“资料”，方便以后查。收错了，30 天内可以移回来。", "autoNote");
    this.row(el, "搜索引擎", ["日志里写“帮我智能填充资料，内容是……”，会上网查好再存进资料。先看官网，没有官网再看别的网站。", "两个都填了密钥，一个用不了会自动换另一个。"]).addDropdown((d) => d.addOptions(ENGINES).setValue(ENGINES[s.engine] ? s.engine : "any").onChange(async (v) => { s.engine = v; await this.save(); this.display(); }));
    const engine = ENGINES[s.engine] ? s.engine : "any", tips = { any: ["不填也能用，每天大约能查 10 次资料。", "用邮箱注册一个免费密钥填上，每天能查几百次。"], baidu: ["每天有免费次数。不填就先用 AnySearch。"] };
    this.secret(el, `${engine === "any" ? "AnySearch " : "百度"}密钥`, { get: () => p.searchKey(engine), set: async (v) => p.setSearchKey(engine, v), tip: () => [...tips[engine], "只存在这台设备上，每台各填一次。"], describe: (d) => { if (engine === "any" && !p.searchKey(engine)) d.createDiv({ text: "可以不填，填了每天能搜更多次" }); this.guide(d.createDiv("ll-links"), engine); } });
    this.tester(el, "真的搜一次看看。", () => p.testSearch());
    new Setting(el).setName("待办").setHeading();
    this.toggle(el, "自动加待办", "日志里说到要做的事，会加到待办；说做完了、不做了，也会跟着改。日志原样留着。改错了可以撤销。", "autoTodo");
    this.row(el, "小结", "帮你回顾这段时间，显示在首页。记得太少就不写，没勾智能填充的不会用到。").setHeading();
    this.toggle(el, "每周小结", "每周一写上一周的。", "weekly");
    this.toggle(el, "每月小结", "每月 1 日写上个月的。", "monthly");
    this.toggle(el, "每年小结", "每年 1 月 1 日写去年的。", "yearly");
  }

  sync(el) {
    const p = this.plugin, s = p.settings;
    if (!p.hasRepo) this.row(el, "这个笔记库还没有用 git", "不用 git 的话，这一页不用管。");
    this.row(el, "git 同步", "让电脑和手机上的笔记保持一样。每台设备都要打开。").addToggle((t) => t.setValue(p.gitOn()).onChange(async (v) => { s.gitSync = v; await this.save(); this.display(); }));
    if (!p.gitOn()) return;
    new Setting(el).setName("git 仓库").setHeading();
    this.gitAccess(el);
    if (p.hasRepo) this.tester(el, "看看地址和令牌对不对，不会改动笔记。", async () => (this.badUrl ? { ok: false, text: "git 仓库地址不对，还没有保存" } : p.testGit()));
    new Setting(el).setName("自动同步").setHeading();
    this.toggle(el, "启动时同步一次", "", "syncOnStart");
    this.toggle(el, "记完自动上传", "写完等一会儿，会自动传上去。", "syncAfter");
    this.row(el, "定时同步", "隔一会儿看看别的设备有没有新内容，有就拿过来。").addToggle((t) => t.setValue(s.syncTimer).onChange(async (v) => { s.syncTimer = v; await this.save(); this.display(); }));
    if (s.syncTimer) new Setting(el).setName("多久同步一次").addDropdown((d) => d.addOptions({ 5: "5 分钟", 10: "10 分钟", 15: "15 分钟", 30: "30 分钟", 60: "1 小时" }).setValue(String(s.syncEvery)).onChange((v) => { s.syncEvery = Number(v); this.save(); }));
    new Setting(el).setName("手动同步").setHeading();
    this.row(el, "现在同步", "想马上同步，就点这个。").addButton((b) => b.setButtonText("同步").onClick(() => p.syncNow()));
    this.row(el, "首页显示同步按钮", "不显示按钮，也照样自动同步。").addToggle((t) => t.setValue(p.showSync()).onChange((v) => { s.syncButton = v; this.save(); }));
    new Setting(el).setName("清理空间").setHeading();
    this.toggle(el, "自动整理 .git", "同步用久了会攒下很多小文件，自动收拾一下，同步更快。笔记和图片不受影响。", "autoTidy");
    this.row(el, "整理 .git", "想马上收拾，就点这个。").addButton((b) => b.setButtonText("现在整理").onClick(() => p.tidyGit()));
    if (Platform.isMobile) this.row(el, "手机保留多久的历史", "更早的修改记录会从手机上清掉，省点空间。笔记和图片一样不少。").addDropdown((d) => d.addOptions({ 3: "3 个月", 6: "6 个月", 12: "12 个月", 24: "24 个月", 0: "全部保留" }).setValue(String(s.keepMonths)).onChange((v) => { s.keepMonths = Number(v); this.save(); }));
  }
  // 连哪个仓库。令牌去哪里建由地址决定
  gitAccess(el) {
    const p = this.plugin, box = el.createDiv();
    const draw = () => {
      closeTip(); box.empty();
      const w = p.where(), a = this.row(box, "git 仓库地址", ["笔记在网上存放的地方。", "删掉地址就不再同步，笔记都还在。"]);
      const say = (text, cls) => { a.descEl.empty(); a.descEl.createDiv({ text, cls }); };
      if (w) a.descEl.empty();
      else if (!p.hasRepo) say("这个笔记库还没有用 git，要先在电脑上建好仓库", "ll-need");
      else say(p.remote ? "现在不是 https:// 开头的地址，同步不了" : "必填，填了才能同步", "ll-need");
      const shown = w?.url || p.remote || "";
      let input;
      a.addText((t) => {
        input = t.setPlaceholder("https://github.com/名字/仓库.git").setValue(shown).setDisabled(!p.hasRepo).inputEl;
        Object.assign(input, { autocomplete: "off", spellcheck: false });
        input.setAttribute("aria-label", "git 仓库地址");
        const save = async () => {
          const v = input.value.trim(), n = parseRemote(v);
          this.badUrl = !!v && !n;
          if (v === shown) return;
          if (!v) {
            await p.setRemote("");
            draw();
            return;
          }
          if (!n) { say("地址要像 https://github.com/名字/仓库.git 这样，没有保存", "ll-need"); return; }
          await p.setRemote(n.named ? n.keep : v);
          draw();
        };
        input.addEventListener("change", () => { this.saving = save(); });
      });
      this.eye(a, input);
      a.settingEl.addClass("ll-secret");
      this.gitToken(box, w);
    };
    draw();
  }
  gitToken(el, w) {
    const p = this.plugin;
    this.secret(el, "git 令牌", { get: () => p.gitToken(), set: (v) => p.setGitToken(v), tip: "相当于一把钥匙，有了它才能同步。不是登录密码，只存在这台设备上。", describe: (d) => {
      const ok = p.hasGitToken();
      if (!ok) d.createDiv({ text: "必填，填了才能同步", cls: "ll-need" });
      this.guide(d.createDiv("ll-links"), w?.kind || "git", w?.kind === "gitlab" ? `${w.origin}/-/user_settings/personal_access_tokens` : "");
    } });
  }
  // “怎么申请”：点开看一步步的说明
  guide(el, key, url) { const b = el.createEl("button", { text: "怎么申请", cls: "ll-how", attr: { type: "button" } }); b.onclick = () => new GuideModal(this.app, key, url).open(); }
  // “测试”按钮，结果写在名字下面
  tester(el, tip, run) {
    const x = this.row(el, "测试一下", tip);
    x.descEl.setAttribute("role", "status");
    x.addButton((b) => b.setButtonText("测试").onClick(async () => {
      const say = (text, cls = "") => { x.descEl.empty(); x.descEl.createDiv({ text, cls }); };
      b.setDisabled(true).setButtonText("测试中…"); say("");
      try {
        await this.saving; // 刚改完就点的，等它存好再测
        const r = await run();
        say(r.text, r.ok ? "ll-ok" : "ll-need");
      } finally { b.setDisabled(false).setButtonText("测试"); }
    }));
  }
  // 平时显示成圆点，点眼睛才看得到
  eye(setting, input) {
    setting.addExtraButton((b) => {
      const show = (on) => { input.type = on ? "text" : "password"; b.setIcon(on ? "eye-off" : "eye").setTooltip(on ? "隐藏" : "显示"); };
      show(false);
      b.onClick(() => show(input.type === "password"));
    });
  }
  // 令牌输入框。停笔一秒或离开输入框就保存，不用点按钮
  secret(el, name, { get, set, tip, describe }) {
    const x = this.row(el, name, tip), state = () => { x.descEl.empty(); describe(x.descEl); };
    let input, timer;
    const save = async () => { window.clearTimeout(timer); const v = input.value.trim(); if (v !== get()) { await set(v); state(); } };
    state();
    x.addText((t) => {
      input = t.setPlaceholder("粘贴到这里").setValue(get()).inputEl;
      Object.assign(input, { type: "password", autocomplete: "off", spellcheck: false });
      input.setAttribute("aria-label", name);
      input.addEventListener("input", () => { window.clearTimeout(timer); timer = window.setTimeout(save, 1000); });
      input.addEventListener("change", () => { this.saving = save().then(() => { input.value = get(); }); });
    });
    this.eye(x, input);
    x.settingEl.addClass("ll-secret");
  }
}
