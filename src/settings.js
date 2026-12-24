import { Notice, Platform, PluginSettingTab, Setting } from "obsidian";
import { ConfirmModal, ModelModal } from "./modals.js";
import { badFolder } from "./folder.js";
import { NOTE_DIR } from "./notes.js";
import { CityModal } from "./city.js";
import { parseRemote } from "./git.js";
import { SKINS } from "./view.js";

const TOKEN_URL = "https://modelscope.cn/my/myaccesstoken";
const TABS = { base: "基本", ai: "智能填充", look: "外观", sync: "同步" };

export class SettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; this.tab = "base"; }
  display() {
    const { containerEl: el } = this;
    el.empty();
    const bar = el.createDiv({ cls: "ll-tabs", attr: { role: "tablist" } });
    for (const [key, name] of Object.entries(TABS)) {
      const b = bar.createEl("button", { text: name, attr: { role: "tab", "aria-selected": String(key === this.tab) } });
      if (key === "ai" && this.plugin.smart() && !this.plugin.token()) { b.addClass("ll-dot1"); b.setAttribute("aria-label", "智能填充，还没填魔搭 token"); }
      b.onclick = () => { this.tab = key; this.display(); this.containerEl.querySelector(".ll-tabs [aria-selected=true]")?.focus(); };
    }
    this[this.tab](el.createDiv({ attr: { role: "tabpanel" } }));
  }

  async save() { await this.plugin.persist(); this.plugin.refresh(); }
  toggle(el, name, desc, key) {
    const s = this.plugin.settings;
    return new Setting(el).setName(name).setDesc(desc).addToggle((t) => t.setValue(s[key]).onChange((v) => { s[key] = v; this.save(); }));
  }

  base(el) {
    const p = this.plugin, s = p.settings;
    const city = new Setting(el).setName("常住城市").setDesc("选填，用来显示天气，只会发送这个地方的坐标。");
    city.addButton((b) => b.setButtonText(s.city || "选择城市").onClick(() => new CityModal(p, { place: s.city, done: async (c) => { b.setButtonText(c); await p.setCity(c); this.display(); } }).open()));
    if (s.city) city.addExtraButton((b) => b.setIcon("x").setTooltip("不显示天气").onClick(async () => { await p.setCity(""); this.display(); }));
    new Setting(el).setName("日志文件夹").setDesc("改名后，旧日志和图片会自动移过去，链接一起改好。别的设备同步后自动跟着改。").addText((t) => {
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
    new Setting(el).setName("图片大小").setDesc("图片平时显示多高（像素），点一下会放大。笔记里的图片是这个数的 1.6 倍。").addSlider((x) => x.setLimits(120, 400, 20).setValue(s.imgSize).setDynamicTooltip().onChange((v) => { s.imgSize = v; this.save(); }));
    this.toggle(el, "启动时打开首页", "", "openOnStart");
  }

  ai(el) {
    const p = this.plugin, s = p.settings;
    new Setting(el).setName("智能填充").setDesc("记一句话，AI 帮你补上心情、标签、人物和配图，还会写小结、整理资料。关掉后什么都不发给 AI，首页也不再显示心情和标签；已有的不会删，打开就回来。").addToggle((t) => t.setValue(p.smart()).onChange(async (v) => { s.smart = v; await this.save(); if (v) p.queue.retryAll(); this.display(); }));
    if (!p.smart()) return;
    const env = Platform.isDesktopApp && typeof process !== "undefined" && process.env?.MODELSCOPE_API_KEY;
    this.secret(el, "魔搭 token", { get: () => p.token(), set: (v) => p.setToken(v), describe: (d) => {
      const ok = !!p.token(), own = p.hasOwnToken();
      d.createDiv({ text: ok ? "已填好" : "必填，填了 AI 才能用", cls: ok ? "ll-ok" : "ll-need" });
      if (p.fileToken && !own) d.createDiv({ text: "正在用插件文件夹里 config.json 的 token。在这里改，只影响这台设备。" });
      else if (env && !own) d.createDiv({ text: "正在用这台电脑的环境变量 MODELSCOPE_API_KEY。在这里改，会优先用这里的。" });
      else d.createDiv({ text: "存在本机的密钥存储里，不写进笔记，也不会同步。每台设备各填一次。" });
      if (!ok) { const x = d.createDiv({ text: "免费，用魔搭账号到 " }); x.createEl("a", { text: "modelscope.cn", href: TOKEN_URL }); x.appendText(" 的“访问令牌”页面复制。"); }
      else { const x = d.createDiv({ text: "每天登录一次魔搭，才会发当天的免费魔粒：" }); p.creditLink(x, "去魔搭领魔粒"); }
    } });
    new Setting(el).setName("AI 模型").setDesc("查看正在用的模型，或重新查找。").addButton((b) => b.setButtonText("查看").onClick(() => new ModelModal(p).open()));
    new Setting(el).setName("配图").setHeading();
    this.toggle(el, "自动配图", "没放照片的记录，会在后台生成一张。修改原文并点确定后，会按新内容重画。两张之间至少隔一分钟，遇到限流会换模型或稍后再试。", "autoImage");
    new Setting(el).setName("每天最多自动配图").setDesc("超过的记录照样有心情和标签，只是不画图。").addSlider((x) => x.setLimits(1, 10, 1).setValue(s.maxImages).setDynamicTooltip().onChange((v) => { s.maxImages = v; this.save(); }));
    new Setting(el).setName("资料").setHeading();
    this.toggle(el, "自动整理资料", "整条内容纯粹在介绍一个人、一件物品或一个概念时，搬到“资料”文件夹，按类别保存。写明“这个是资料”的，不管内容是什么都会搬，关掉这个开关也一样。同一个再介绍一次，会合并成最新的一份，冲突的以新的为准，并记进冲突日志。日志里留一行链接，30 天内可以移回来。", "autoNote");
    new Setting(el).setName("小结").setDesc("到日子自动写，显示在首页。当天没打开 Obsidian，就在下次打开时补上。那段时间记了 3 条以上才写，私密记录不会用到。").setHeading();
    this.toggle(el, "每周小结", "每周一做上一周的小结。", "weekly");
    this.toggle(el, "每月小结", "每月 1 日做上个月的小结。", "monthly");
    this.toggle(el, "每年小结", "每年 1 月 1 日做去年的小结。", "yearly");
  }

  sync(el) {
    const p = this.plugin, s = p.settings;
    if (!p.hasRepo) new Setting(el).setName("这个笔记库还没有用 git").setDesc("下面的功能只给已经用 git 同步的笔记库用。用别的方式同步的话，不用管这一页。");
    new Setting(el).setName("git 同步").setDesc("用 git 在几台设备之间同步笔记，直接在 Obsidian 里完成。关掉后这里的功能都停，也不提醒。每台设备各设各的；电脑上如果也装了 Git 插件，只开一个就行。").addToggle((t) => t.setValue(p.gitOn()).onChange(async (v) => { s.gitSync = v; await this.save(); this.display(); }));
    if (!p.gitOn()) return;
    this.gitAccess(el);
    new Setting(el).setName("现在同步").setDesc("手动同步一次。也可以用命令“同步笔记”。").addButton((b) => b.setButtonText("同步").onClick(() => p.syncNow()));
    new Setting(el).setName("首页显示同步按钮").setDesc("藏起来也照常自动同步。").addToggle((t) => t.setValue(p.showSync()).onChange((v) => { s.syncButton = v; this.save(); }));
    this.toggle(el, "启动时同步一次", "打开 Obsidian 时自动同步。", "syncOnStart");
    this.toggle(el, "记完自动上传", "停笔一分钟后自动传上去；AI 还在补心情和配图时，会等它补完。", "syncAfter");
    new Setting(el).setName("定时同步").setDesc("每隔一段时间同步一次，拿到别的设备传来的新内容。没有新内容时不会弹提示。电脑上 Obsidian 开着就行，手机要在前台。").addToggle((t) => t.setValue(s.syncTimer).onChange(async (v) => { s.syncTimer = v; await this.save(); this.display(); }));
    if (s.syncTimer) new Setting(el).setName("多久同步一次").addDropdown((d) => d.addOptions({ 5: "5 分钟", 10: "10 分钟", 15: "15 分钟", 30: "30 分钟", 60: "1 小时" }).setValue(String(s.syncEvery)).onChange((v) => { s.syncEvery = Number(v); this.save(); }));
    this.toggle(el, "没同步时提醒", "日志或资料有改动，超过 15 分钟还没同步，就弹出提醒。打开了“记完自动上传”的话，只有真的没传上去才提醒。", "syncAlert");
    new Setting(el).setName("清理空间").setHeading();
    this.toggle(el, "自动整理 .git", "同步后检查，小文件攒多了就自动合并，笔记和图片不受影响。关掉的话只提醒，由你点。", "autoTidy");
    new Setting(el).setName("整理 .git").setDesc("不想等自动整理，可以现在就做。").addButton((b) => b.setButtonText("现在整理").onClick(() => p.tidyGit()));
    if (Platform.isMobile) new Setting(el).setName("手机保留多久的历史").setDesc("整理时，把更早的旧版本从手机上清掉，省空间。现有的笔记和图片一样不少；电脑和服务器上的历史不受影响。还有内容没传上去时不会清。").addDropdown((d) => d.addOptions({ 3: "3 个月", 6: "6 个月", 12: "12 个月", 24: "24 个月", 0: "全部保留" }).setValue(String(s.keepMonths)).onChange((v) => { s.keepMonths = Number(v); this.save(); }));
  }
  // 连哪个仓库。令牌去哪里建由地址决定
  gitAccess(el) {
    const p = this.plugin, box = el.createDiv();
    const draw = () => {
      box.empty();
      const w = p.where(), a = new Setting(box).setName("仓库地址");
      const say = (text, cls) => { a.descEl.empty(); a.descEl.createDiv({ text, cls }); a.descEl.createDiv({ text: "笔记库同步到哪个仓库，GitHub、Gitee、GitLab 或自己搭的都行。清空就是断开，不再同步；笔记和历史都还在，重新填上就能接着用。" }); };
      if (w) say(w.kind ? `已填好，${{ github: "GitHub", gitee: "Gitee", gitlab: "GitLab" }[w.kind]}` : "已填好", "ll-ok");
      else if (!p.hasRepo) say("这个笔记库还没有用 git，要先在电脑上建好仓库", "ll-need");
      else say(p.remote ? "现在不是 https:// 开头的地址，同步不了" : "必填，填了才能同步", "ll-need");
      const shown = w?.url || p.remote || "";
      let input;
      a.addText((t) => {
        input = t.setPlaceholder("https://github.com/名字/仓库.git").setValue(shown).setDisabled(!p.hasRepo).inputEl;
        Object.assign(input, { autocomplete: "off", spellcheck: false });
        input.setAttribute("aria-label", "仓库地址");
        input.addEventListener("change", async () => {
          const v = input.value.trim(), n = parseRemote(v);
          if (v === shown) return;
          if (!v) {
            await p.setRemote("");
            draw();
            return;
          }
          if (!n) { say("地址要像 https://github.com/名字/仓库.git 这样，没有保存", "ll-need"); return; }
          await p.setRemote(n.named ? n.keep : v);
          draw();
        });
      });
      this.eye(a, input);
      a.settingEl.addClass("ll-secret");
      this.gitToken(box, w);
    };
    draw();
  }
  gitToken(el, w) {
    const p = this.plugin;
    this.secret(el, "git 令牌", { get: () => p.gitToken(), set: (v) => p.setGitToken(v), describe: (d) => {
      const ok = p.hasGitToken();
      d.createDiv({ text: ok ? "已填好" : "必填，填了才能同步", cls: ok ? "ll-ok" : "ll-need" });
      if (!ok) {
        const how = { github: ["GitHub", "https://github.com/settings/tokens", "，勾上 repo"], gitee: ["Gitee", "https://gitee.com/profile/personal_access_tokens", "，要能读写仓库"], gitlab: ["GitLab", `${w?.origin}/-/user_settings/personal_access_tokens`, "，勾上 write_repository"] }[w?.kind];
        const x = d.createDiv({ text: how ? "在 " : "在仓库所在网站的设置里新建访问令牌，要能读写仓库。" }); // 自己搭的不写出网址，免得截图时带出去
        if (how) { x.createEl("a", { text: `${how[0]} 的令牌页面`, href: how[1] }); x.appendText(`新建${how[2]}。`); }
      }
      d.createDiv({ text: "不是登录密码。只存在这台设备上，不会同步。" });
    } });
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
  secret(el, name, { get, set, describe }) {
    const x = new Setting(el).setName(name), state = () => { x.descEl.empty(); describe(x.descEl); };
    let input, timer;
    const save = async () => { window.clearTimeout(timer); const v = input.value.trim(); if (v !== get()) { await set(v); state(); } };
    state();
    x.addText((t) => {
      input = t.setPlaceholder("粘贴到这里").setValue(get()).inputEl;
      Object.assign(input, { type: "password", autocomplete: "off", spellcheck: false });
      input.setAttribute("aria-label", name);
      input.addEventListener("input", () => { window.clearTimeout(timer); timer = window.setTimeout(save, 1000); });
      input.addEventListener("change", async () => { await save(); input.value = get(); });
    });
    this.eye(x, input);
    x.settingEl.addClass("ll-secret");
  }
}
