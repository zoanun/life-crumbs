import { Modal } from "obsidian";
import register from "../assets/guide/1-register.webp";
import aliyun from "../assets/guide/2-aliyun.webp";
import account from "../assets/guide/3-account.webp";
import fresh from "../assets/guide/4-new.webp";
import named from "../assets/guide/5-name.webp";
import copy from "../assets/guide/6-copy.webp";
import { Lightbox } from "./lightbox.js";

// 各种钥匙怎么申请。步骤照官方页面写，网站改版了要跟着改
const GIT_END = "复制生成的令牌，粘贴到插件设置的“git 令牌”里，点“测试”。";
const INVITE = "https://modelscope.cn/register?inviteCode=%E4%BD%90%E7%BA%B3&invitorName=zoanun"; // 和说明页里的是同一个
export const GUIDES = {
  modelscope: {
    name: "魔搭 token", open: ["打开访问令牌页面", "https://modelscope.cn/my/myaccesstoken"],
    top: "这是 2026 年 12 月 28 日的教程。魔搭官网以后可能会改，如果看到的和图里不一样，请按官网现在的教程来。",
    steps: [
      { say: ["用", ["邀请链接", INVITE], "注册魔搭，免费。这是作者的邀请链接，你和作者都会得到一些魔粒。已经有账号的，直接登录。"], pic: register },
      { say: "点右上角的头像，选“绑定阿里云账号”，照着页面做完。阿里云账号要实名认证过，不然 token 填对了也用不了。", pic: aliyun },
      { say: ["打开", ["账号基础信息", "https://modelscope.cn/my/settings/account"], "，填上邮箱并完成验证。两样都做好后，会显示“已实名”和“已验证”。"], pic: account },
      { say: "打开访问令牌页面（下面有按钮），点“新建访问令牌”，选“仅读权限令牌”。", pic: fresh },
      { say: "名称随便填，有效期选“长期使用”，免得过期后要重填。再点“新建令牌”。", pic: named },
      { say: "点令牌右边的复制图标，粘贴到插件设置的“魔搭 token”里，点“测试”。", pic: copy },
    ],
    notes: ["每天登录一次魔搭，才会发当天的免费魔粒。", "魔粒按次数扣，不按字数扣。"],
    more: ["绑定阿里云账号的官方教程", "https://modelscope.cn/docs/accounts/aliyun-binding-and-authorization"],
  },
  any: {
    name: "AnySearch 密钥", open: ["打开密钥页面", "https://www.anysearch.com/console/api-keys"],
    steps: ["用邮箱注册并登录 AnySearch（免费，网站是英文的）。", "打开密钥页面。列表里已经有一个叫 default 的，就直接用它；没有就点右上角的 Create New Key 新建。", "点密钥旁边的复制图标，粘贴到插件设置的“AnySearch 密钥”里，点“测试”。"],
    notes: ["不填也能用，每天能搜 20 次；填了每天 1000 次。查一份资料大约搜 2 次。", "次数每天早上 8 点恢复，用完当天就不能搜了，不会自动扣钱。"],
  },
  baidu: {
    name: "百度密钥", open: ["打开 API Key 页面", "https://console.bce.baidu.com/iam/#/iam/apikey/list"],
    steps: ["用百度账号登录百度智能云，打开 API Key 页面。", "点“创建 API Key”，名称随便填，权限选“自定义权限”。“IP 调用白名单”不要打开。", "“百度千帆-模型服务”里，勾上“默认APP(V2)”。", "再点“百度千帆-应用开发”，操作勾 UseApp，应用选“全部应用”，把“知识库权限”关掉。", "点“确定”，马上复制弹出来的密钥。关掉后再看，要重新验证身份。", "粘贴到插件设置的“百度密钥”里，点“测试”。"],
    notes: ["每天有免费次数，查一份资料大约搜 2 次。", "不想花钱，就不要开通“按量后付费”。没开通的话，次数用完只会搜不了，不会扣钱。"],
  },
  github: {
    name: "GitHub 令牌", open: ["打开新建令牌页面", "https://github.com/settings/personal-access-tokens/new"],
    steps: ["登录 GitHub，打开新建令牌页面。网站是英文的。", "Token name 随便填。Expiration 是有效期，到期后要重新建一个。", "Repository access 选 Only select repositories，再选放笔记的那个仓库。", "Permissions 里加上 Contents，改成 Read and write。", "点 Generate token。", GIT_END],
    notes: ["令牌只给这一个仓库用，丢了也不会影响别的仓库。"],
  },
  gitee: {
    name: "Gitee 令牌", open: ["打开私人令牌页面", "https://gitee.com/profile/personal_access_tokens"],
    steps: ["登录 Gitee，打开私人令牌页面。", "新建一个令牌，说明随便填，权限要包含读写仓库（projects）。", GIT_END],
    notes: ["建好后马上复制，先别关页面。"],
  },
  gitlab: {
    name: "GitLab 令牌", open: ["打开令牌页面", ""],
    steps: ["登录 GitLab，打开令牌页面（头像 → Edit profile → Access → Personal access tokens）。", "点 Generate token。如果让你选种类，选 Legacy token。", "Token name 随便填。Expiration date 是有效期，最长一年，到期后要重新建一个。", "勾上 read_repository 和 write_repository，点 Generate token。", GIT_END],
    notes: ["令牌只显示这一次，离开页面就看不到了，要马上复制。"],
  },
  git: {
    name: "git 令牌",
    steps: ["登录你放笔记的那个网站，打开个人设置。", "找到“访问令牌”。Gitea 在“设置 → 应用”里，别的网站可能叫 Access Token 或“私人令牌”。", "新建一个令牌，权限要能读写仓库。Gitea 是把 repository 选成“读写”。", GIT_END],
    notes: ["令牌多半只显示一次，建好后马上复制。", "不知道去哪里建，就问管理这个网站的人。"],
  },
};

export class GuideModal extends Modal {
  // url：自己搭的 GitLab，网址跟着仓库走
  constructor(app, key, url) { super(app); this.g = GUIDES[key]; this.url = url; }
  onOpen() {
    const { g, contentEl: el } = this, open = g.open && [g.open[0], this.url || g.open[1]];
    this.modalEl.addClass("ll-modal", "ll-guide");
    this.titleEl.setText(`怎么申请${/^[a-z]/i.test(g.name) ? " " : ""}${g.name}`);
    if (g.top) el.createDiv({ text: g.top, cls: "ll-gnote ll-gtop" });
    const ol = el.createEl("ol"), pics = g.steps.map((s) => s.pic).filter(Boolean);
    // 一步是一句话；要配图就写成 { say, pic }。话里带链接的写成数组，链接是 [文字, 网址]
    for (const s of g.steps) {
      const li = ol.createEl("li");
      for (const x of [s.say || s].flat(1)) if (Array.isArray(x)) li.createEl("a", { text: x[0], href: x[1] }); else li.appendText(x);
      if (s.pic) li.createEl("button", { cls: "ll-gpic", attr: { "aria-label": "放大看图" } }, (b) => { b.createEl("img", { attr: { src: s.pic, alt: "" } }); b.onclick = () => new Lightbox(this.app, pics, pics.indexOf(s.pic)).open(); });
    }
    const n = el.createDiv("ll-gnote");
    for (const s of [...g.notes, "它相当于一把钥匙，不要发给别人，也不要截图发出去。"]) n.createDiv({ text: s });
    if (g.more) el.createEl("p").createEl("a", { text: g.more[0], href: g.more[1] });
    const r = el.createDiv("ll-row ll-end");
    r.createEl("button", { text: "关闭" }).onclick = () => this.close();
    // 打开网页后弹窗留着，方便对着做
    if (open?.[1]) r.createEl("a", { text: open[0], cls: "ll-gopen", href: open[1] });
  }
  onClose() { this.contentEl.empty(); }
}
