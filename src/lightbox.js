import { Modal, setIcon } from "obsidian";

// 全屏看图：点图片切换原尺寸，点旁边、Esc 或手机返回键关闭，多张可左右翻
export class Lightbox extends Modal {
  constructor(app, srcs, at = 0) { super(app); this.srcs = srcs; this.at = at; }
  onOpen() {
    this.containerEl.addClass("ll-boxc");
    this.modalEl.addClass("ll-box");
    const el = this.contentEl, img = el.createEl("img", { attr: { alt: "图片" } });
    this.show = (i) => { this.at = (i + this.srcs.length) % this.srcs.length; this.modalEl.removeClass("full"); img.src = this.srcs[this.at]; };
    el.onclick = (e) => { if (e.target === el) this.close(); };
    img.onclick = () => this.modalEl.toggleClass("full", !this.modalEl.hasClass("full"));
    if (this.srcs.length > 1) {
      for (const [icon, label, d] of [["chevron-left", "上一张", -1], ["chevron-right", "下一张", 1]]) {
        const b = this.modalEl.createEl("button", { cls: `ll-bn ${d < 0 ? "prev" : "next"}`, attr: { "aria-label": label } });
        setIcon(b, icon); b.onclick = () => this.show(this.at + d);
      }
      this.scope.register([], "ArrowLeft", () => { this.show(this.at - 1); return false; });
      this.scope.register([], "ArrowRight", () => { this.show(this.at + 1); return false; });
    }
    this.show(this.at);
  }
  onClose() { this.contentEl.empty(); }
}
