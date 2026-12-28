# Life Crumbs

[中文说明](README.zh-CN.md)

Jot down small moments of your day. Smart fill adds moods, tags, people and pictures, and everything comes together on a homepage. All of it is stored as plain Markdown files in your vault, so your journal stays readable without the plugin.

> **Before you install:** the interface, the AI prompts and the city list are in **Chinese only**. Smart fill is optional and needs a free [ModelScope](https://modelscope.cn) account, which requires linking a verified Alibaba Cloud account.

![The homepage in the journal style](docs/journal.jpg)

| Magazine | Board | Phone |
|---|---|---|
| ![Magazine style](docs/magazine.jpg) | ![Board style](docs/board.jpg) | ![Homepage on a phone](docs/phone.jpg) |

## Features

- **Quick capture:** write a sentence, add a few photos and save. Each day is one file, `日志/<year>/<date>.md`.
- **Smart fill (智能填充):** the mood, tags and people are filled in for you. A photo at the very start becomes the cover; entries without a cover can get a watercolor illustration. Your own text is never changed.
- **Three homepage styles:** journal, magazine and board, with dark mode and phone layouts. Includes a mood map of the year, the last seven days, "on this day", a calendar and search.
- **Notes:** entries that describe a person, a thing or an idea are moved to the `资料` folder and linked with the entries that mention them. The wording is tidied first: filler words and self-corrections are removed. You can move a note back within 30 days to get your original text.
- **Look things up:** write something like “帮我智能填充资料，内容是 Obsidian” in an entry and it searches the web, then saves a sourced note.
- **Tidy your notes:** write something like “把物品里的团团和人物里的团团合并” (merge two notes) or “团团是宠物，不是物品” (move a note to another category) in an entry. It asks before changing anything, and you can undo it. An entry that is only such a request is removed from the journal once it is done. Notes are sorted into people, pets, things and ideas by default; add your own category by writing “把海底捞放到餐厅类” or by creating a folder under `资料`.
- **To-dos:** things you say you need to do are added to a to-do list, and later entries can start, finish or drop them. You can also type a sentence on the to-do page and it is split into tasks with dates and priorities. Subtasks, dates, repeats, priorities and combinable filters are supported. They live in `待办/待办.md` as plain Markdown tasks and move to `待办/归档` a week after they are closed.
- **Summaries:** written automatically every Monday for the past week, on the 1st for the past month, and on January 1 for the past year. If Obsidian isn't open that day, the summary is written the next time you open it.
- **Fill in only what you want:** clear the 智能填充 checkbox to keep an entry exactly as you wrote it. You can fill it in later. You can also turn it off completely in the settings; the homepage then shows just your journal.
- **Git sync (optional):** if your vault is already a Git repository, you can sync it from inside Obsidian on your phone. New entries are synced automatically.

## Get started

1. Install and enable the plugin. It needs Obsidian 1.11.4 or later.
2. Select the notebook icon in the ribbon to open the homepage, then write your first entry.

That's all you need. No account is required.

### Turn on smart fill (optional)

To have moods, tags and pictures filled in for you, set up smart fill (智能填充). It uses ModelScope's free service:

1. Use the [invitation link](https://modelscope.cn/register?inviteCode=%E4%BD%90%E7%BA%B3&invitorName=zoanun) to sign up for ModelScope. This is the author's invitation link. Under ModelScope's policy as of December 24, 2026, you get a bonus of 50 credits (魔粒), and the author gets 20. If you'd rather not use it, sign up on the [ModelScope website](https://modelscope.cn) instead. Then verify your email address, link an Alibaba Cloud account and complete identity verification, as ModelScope requires.
2. Copy your token from the [access token](https://modelscope.cn/my/myaccesstoken) page.
3. Open **Settings → Life Crumbs → 智能填充** and paste it into **魔搭 token**.

**ModelScope only grants the daily credits when you sign in to [its website](https://modelscope.cn) that day**, and they expire after 24 hours. If smart fill stops working, sign in there first.

### How far the free quota goes

The author uses ModelScope's free daily quota of 250 credits (200 for signing in each day, plus 50 once Alibaba Cloud is linked). You have to sign in to the ModelScope website that day to get them, and they expire after 24 hours. See [the credit rules](https://modelscope.cn/docs/magicube/intro). Estimates based on the author's own use:

| Entries | Credits per entry | Entries per day |
|---|---|---|
| Text only | about 2 | about 120 |
| Every entry with a picture | about 3 to 4 | about 60 |

By default, at most 3 pictures a day are created automatically. You can raise this to 10 in the settings. ModelScope sets the quota and may change it; see [its limits](https://modelscope.cn/docs/model-service/API-Inference/limits). It offers this API for non-commercial use by developers, so use your own token and don't share it.

The illustrations are AI-generated. Please say so if you share them publicly.

## Network use and privacy

There is no telemetry, and the author runs no server. The plugin only connects to:

| Service | When | What is sent |
|---|---|---|
| ModelScope, `api-inference.modelscope.cn` | A token is set and the entry has 智能填充 checked | The text of the entry, your existing tags, and the names, aliases and categories of your notes. With automatic to-dos on, or when you type a sentence on the to-do page, also your open to-dos. When you ask it to look something up, also the web pages it found. When an entry is merged into a note, the current text of that note. When you ask it to tidy notes, the beginning of the notes you mention. For summaries, the entries of that period that had 智能填充 checked. Photos are never sent. |
| ModelScope, `www.modelscope.cn` | Looking for available image models | Nothing from your journal |
| AnySearch, `api.anysearch.com` | An entry asks for something to be looked up, or you press the search test button. If Baidu is chosen, only when Baidu is unavailable | The search words, and your AnySearch key if you set one |
| Web pages found by the search, official sites first | An entry asks for something to be looked up | Nothing from your journal; it only opens the page |
| Baidu, `qianfan.baidubce.com` | A Baidu key is set, and either Baidu is the chosen search engine or AnySearch is unavailable; same occasions as above | The search words and your Baidu key |
| Image addresses returned by ModelScope | Downloading a finished picture | Nothing |
| Weather, `weather.cma.cn` (China Meteorological Administration) | You have chosen a city | The number of the weather station nearest to that city. Your location is never read. |
| Weather, `open-meteo.com` | You look at the weather of a past day, or the service above is unavailable | The coordinates of that city |
| Your own Git server | **git 同步** is turned on: at startup, about a minute after you stop writing, at the interval you choose, and when you sync manually | The files Git tracks in your vault |

- The ModelScope token and the Git token are kept in Obsidian's secret storage on each device. They are not written to your notes or synced.
- You can instead put a `config.json` with `{"modelscopeToken": "..."}` in the plugin folder to share the token between devices. It is plain text, so only do this in a private repository.
- Sync and clean-up read and write the `.git` folder in your vault. With **git 同步** turned off, the plugin doesn't sync or write to that folder. It only checks at startup whether the vault is a Git repository and which address it uses.
- The plugin lists the Markdown files in your vault to find journal entries and notes.

## Recommended theme: Crumbs Journal

We recommend using the plugin with [Crumbs Journal](https://github.com/zoanun/crumbs-journal), a theme designed to go with it:

- **The whole app matches.** The plugin only styles its own homepage, journal entries and notes. The theme brings the same colors, fonts and paper to the sidebar, settings, menus and every other note.
- **They switch together.** When you change the homepage style between journal, magazine and board, the theme changes with it.

The theme is optional. Every feature works the same with any other theme.

## Limits of Git sync

- It only syncs a vault that is already a Git repository with an HTTP(S) remote. It doesn't clone one for you.
- If the same day's journal was changed on two devices, both versions are kept. If another file was changed in the same place, sync stops and asks you to resolve it. Nothing is overwritten.
- Phones keep the last 12 months of Git history by default, to save space. Your current files and the history on the server are not affected. You can choose to keep everything in the settings.

## Build it yourself

```bash
npm install
npm test        # The sync tests need Git
npm run build   # Writes to dist/
node scripts/notices.mjs   # Updates the third-party notices
```

## License

[MIT](LICENSE). See [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES.txt) for the bundled libraries. Weather data by the [China Meteorological Administration](https://weather.cma.cn) and [Open-Meteo](https://open-meteo.com) (CC BY 4.0). Names and coordinates of Chinese administrative divisions were compiled from Alibaba Cloud DataV data.
