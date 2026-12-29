import { setIcon } from "obsidian";

// 从首页或资料里点开的文件，都在新标签页里打开；这里记住它从哪个标签页来，顶上放一个“返回”。
// 按标签页的编号记在这台设备上，Obsidian 被系统关掉再打开也还在。
const KEY = "life-crumbs-back";

export class Back {
  constructor(app, home) { this.app = app; this.home = home; this.map = app.loadLocalStorage(KEY) || {}; }
  // 回调返回真值会让遍历提前停下，所以要加大括号
  leaves() { const all = []; this.app.workspace.iterateAllLeaves((l) => { all.push(l); }); return all; }
  save() {
    const ids = new Set(this.leaves().map((l) => l.id));
    for (const id of Object.keys(this.map)) if (!ids.has(id)) delete this.map[id];
    this.app.saveLocalStorage(KEY, this.map);
  }
  async open(link, source = "", state) {
    const { workspace, metadataCache } = this.app, from = workspace.getMostRecentLeaf();
    const [path] = link.split("#"), file = metadataCache.getFirstLinkpathDest(path, source);
    // 还没有这个文件，或者只是要新建，交给 Obsidian 处理
    if (!file) return workspace.openLinkText(link, source, "tab", state && { state });
    const leaf = workspace.getLeaf("tab");
    this.map[leaf.id] = { from: from?.id, path: file.path };
    this.save();
    await leaf.openFile(file, { active: true, ...(state && { state }), ...(link.includes("#") && { eState: { subpath: link.slice(link.indexOf("#")) } }) });
    this.draw();
  }
  async go(leaf) {
    const at = this.map[leaf.id], past = leaf.history?.backHistory;
    // 在这个标签页里又点去了别的文件，先退回上一个文件
    if (at && past?.length && leaf.view.file?.path !== at.path) return leaf.history.back();
    const to = this.leaves().find((l) => l.id === at?.from && l !== leaf);
    if (to) await this.app.workspace.revealLeaf(to); else await this.home();
    if (to) this.app.workspace.setActiveLeaf(to, { focus: true });
    leaf.detach();
    this.save();
  }
  // 给该有的标签页补上返回条，不该有的去掉
  draw(skin = this.skin) {
    this.skin = skin;
    for (const leaf of this.leaves()) {
      const box = leaf.view.containerEl, old = box.querySelector(":scope > .ll-return");
      if (!this.map[leaf.id] || !leaf.view.file) { old?.remove(); continue; }
      const bar = old || box.createDiv("ll-doc ll-return");
      bar.dataset.skin = skin;
      if (old) continue;
      const b = bar.createEl("button", { attr: { "aria-label": "关掉这一页，回到刚才的地方" } });
      setIcon(b.createSpan(), "arrow-left"); b.createSpan({ text: "返回" });
      b.onclick = () => this.go(leaf);
      box.insertBefore(bar, leaf.view.contentEl);
    }
  }
  clear() { for (const l of this.leaves()) l.view.containerEl.querySelector(":scope > .ll-return")?.remove(); }
}
