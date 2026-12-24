# Life Crumbs · 生活日志

随手记下一天里的碎片，AI 自动补上心情、标签、人物和配图，再汇成一个好看的首页。所有内容都是笔记库里的普通 Markdown 文件，卸载插件后照样能看。

> **English:** Life Crumbs lets you jot down moments of your day; AI adds moods, tags, people and pictures, and everything is shown on a homepage. The interface, the prompts and the city list are **Chinese only**, and the AI features need a [ModelScope](https://modelscope.cn) account. See [Network use and privacy](#联网和隐私--network-use-and-privacy).

![手账风格的首页](docs/journal.jpg)

| 杂志 | 看板 | 手机 |
|---|---|---|
| ![杂志风格](docs/magazine.jpg) | ![看板风格](docs/board.jpg) | ![手机上的首页](docs/phone.jpg) |

## 能做什么

- **随手记**：写一句话、放几张照片，点“记下”就行。每天一个文件，存在 `日志/年份/日期.md`。
- **自动补全**：AI 判断心情、标签和提到的人；没放照片的记录可以自动画一张水彩插画。你写的原文不会被改动。
- **三种首页**：手账、杂志、看板，支持深色和手机。有全年心情图、最近七天、那年今日、日历和搜索。
- **资料**：介绍一个人、一件东西的内容，会整理到 `资料` 文件夹，并和提到它的日志互相链接。同一个再写一次，会合并成最新的一份。
- **小结**：每周、每月、每年过完后，各写一段小结。
- **私密**：去掉“智能填充”的勾，这一条就不会发给 AI。
- **git 同步（可选）**：笔记库本来就用 git 的话，手机上可以直接在 Obsidian 里同步，不用切到别的应用。

## 开始使用

1. 安装并启用插件。需要 Obsidian 1.11.4 或更新的版本。
2. 注册[魔搭](https://modelscope.cn)账号，按魔搭的要求绑定阿里云账号并完成实名认证。
3. 到魔搭的[访问令牌](https://modelscope.cn/my/myaccesstoken)页面复制令牌。
4. 打开 设置 → Life Crumbs →“基本”，填进“魔搭 token”。
5. 点左侧的本子图标打开首页，写下第一条。

不填 token 也能记日志，只是没有 AI 的部分。

还没有魔搭账号的话，可以用作者的邀请链接注册：[邀请注册](https://modelscope.cn/register?inviteCode=%E4%BD%90%E7%BA%B3&invitorName=zoanun)。**这是推荐链接，作者可能因此得到魔搭的奖励**；不想用的话，直接去[官网](https://modelscope.cn)注册，插件的功能完全一样。

### 免费额度够写多少

作者自己用的就是魔搭的免费额度，每天 250 魔粒（登录 200，绑定阿里云 50）。按作者的使用情况估算：

| 怎么记 | 每条大约用 | 250 魔粒大约够 |
|---|---|---|
| 只写字，不配图 | 2 魔粒 | 120 条 |
| 每条都配图 | 3～4 魔粒 | 60 条 |

自动配图默认每天最多 3 张，设置里可以调到 10 张。额度和扣减规则由魔搭决定，可能会变，以[魔搭的说明](https://modelscope.cn/docs/model-service/API-Inference/limits)为准。魔搭把这个接口定位为非商业、供开发者体验的服务，请只用自己的令牌，不要多人共用。

自动画的插图都是 AI 生成的，公开分享时请注明。

## 联网和隐私 · Network use and privacy

插件没有统计，也没有作者自己的服务器。它只会连接下面这些地方：

| 连接到 | 什么时候 | 发送什么 |
|---|---|---|
| 魔搭 `api-inference.modelscope.cn` | 填了 token，并且记录勾着“智能填充” | 这条记录的文字、已有的标签、资料的名称和别名；合并资料时还有那份资料原有的内容；写小结时是那段时间的非私密记录。照片不会发送 |
| 魔搭 `www.modelscope.cn` | 查找能用的生图模型 | 不含日志内容 |
| 魔搭返回的图片地址 | 画好配图后下载 | 无 |
| 天气 `open-meteo.com` | 选了常住城市 | 这个城市的坐标，不读取定位 |
| 你自己的 git 服务器 | 打开了同步按钮 | 笔记库里 git 管理的文件 |

- 魔搭 token 和 git 令牌存在 Obsidian 的本机密钥存储里，不写进笔记，也不会同步。
- 也可以在插件文件夹放一个 `config.json`（`{"modelscopeToken": "..."}`），让几台设备共用 token。它是明文，只适合私有仓库。
- 同步和整理功能会读写笔记库里的 `.git` 文件夹。不用这些功能时，只会读取它来判断有没有漏同步。

**English:** No telemetry and no server run by the author. The plugin talks to: **ModelScope** (`api-inference.modelscope.cn`; account and access token required for AI features; sends the text of entries that have 智能填充 checked, plus existing tags, note names and aliases, the current text of a note when merging into it, and non-private entries of the period for summaries; never photos), **`www.modelscope.cn`** (list of image models), the **image URLs ModelScope returns**, **Open-Meteo** (coordinates of the city you pick, only if you pick one), and **your own git remote** (only if you use the sync button). Sync and clean-up read and write the vault's `.git` folder. The invitation link above is a referral link.

## 同步功能的限制

- 只能同步已经是 git 仓库的笔记库，不会替你下载第一份，远端地址要是 http(s)。
- 两边改了同一天的日志，会两边都留下；别的文件改到同一处，会停下来请你处理，不会覆盖。
- 手机上默认只留最近 12 个月的 git 历史来省空间，现有文件一样不少，服务器上的历史也不受影响。可以在设置里改成全部保留。

## 自己构建

```bash
npm install
npm test        # 同步的测试需要本机装有 git
npm run build   # 生成 dist/
node scripts/notices.mjs   # 更新第三方声明
```

`theme/` 里是配套的“生活手账”主题，可选。把里面两个文件放进 `.obsidian/themes/生活手账/` 就能用。

## 许可

[MIT](LICENSE)。打包进来的第三方库见 [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES.txt)。天气数据来自 [Open-Meteo](https://open-meteo.com)（CC BY 4.0）；省市区县的名称和坐标由阿里云 DataV 的行政区划数据整理。
