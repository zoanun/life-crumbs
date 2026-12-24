import { Modal } from "obsidian";
import { areas, findArea } from "./area.js";

// 级联选择：左边省份，右边依次是城市、区县，点到最后一级就生效
export class CityModal extends Modal {
  constructor(plugin, { place = "", hint = "", done }) { super(plugin.app); Object.assign(this, { plugin, place, hint, done }); }
  onOpen() {
    // 连点时只留一个
    this.plugin.cityModal?.close();
    this.plugin.cityModal = this;
    this.modalEl.addClass("ll-modal", "ll-cityp");
    this.titleEl.setText("选择城市");
    if (this.hint) this.contentEl.createEl("p", { text: this.hint, cls: "ll-sub" });
    this.box = this.contentEl.createDiv("ll-cas");
    // 固定三列，没有内容的空着，面板宽度不变
    this.cols = [0, 1, 2].map(() => this.box.createDiv("ll-cc"));
    this.box.onkeydown = (e) => this.keys(e);
    const now = findArea(this.place), path = now ? [now.prov, now.city || now.at, now.sub || now.at] : [];
    this.column(0, areas().map((p) => ({ name: p.name, item: p, next: () => this.cities(p) })), path);
    (this.box.querySelector(".on") || this.box.querySelector("button"))?.focus({ preventScroll: true });
  }
  cities(p) {
    const list = p.cities.map((c) => ({ name: c.name, item: c, next: c.subs.length ? () => this.subs(c) : null }));
    return p.whole ? [{ name: `整个${p.name}`, item: p.whole }, ...list] : list;
  }
  subs(c) { return [{ name: `整个${c.name}`, item: c }, ...c.subs.map((s) => ({ name: s.name, item: s }))]; }
  column(level, options, path = []) {
    for (const c of this.cols.slice(level)) { c.empty(); c.scrollTop = 0; }
    const col = this.cols[level];
    let on = null;
    for (const o of options) {
      const b = col.createEl("button", { text: o.name, cls: o.next ? "more" : "" });
      b.onclick = () => {
        if (!o.next) { this.close(); this.done(o.item.key); return; }
        col.querySelectorAll(".on").forEach((x) => x.removeClass("on"));
        b.addClass("on");
        this.column(level + 1, o.next());
      };
      if (o.item === path[level]) { on = b; b.addClass("on"); if (o.next) this.column(level + 1, o.next(), path); }
    }
    if (on) col.scrollTop = on.offsetTop - col.clientHeight / 2 + on.offsetHeight / 2;
  }
  keys(e) {
    const b = e.target.closest("button"), col = b?.parentElement;
    if (!b) return;
    const to = { ArrowDown: b.nextElementSibling, ArrowUp: b.previousElementSibling, ArrowLeft: col.previousElementSibling?.querySelector(".on") }[e.key];
    if (e.key === "ArrowRight" && b.hasClass("more")) { b.click(); col.nextElementSibling?.querySelector("button")?.focus(); e.preventDefault(); }
    else if (to) { to.focus(); e.preventDefault(); }
  }
  onClose() { this.contentEl.empty(); if (this.plugin.cityModal === this) this.plugin.cityModal = null; }
}
