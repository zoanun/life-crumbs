import { Modal } from "obsidian";
import { LEVELS, STATUS, WEIGHTS, below, blank, cleanRepeat, isOpen, oneLine } from "./todos.js";

const UNITS = { "": "不重复", day: "天", week: "周", month: "月", year: "年" }, WD = "日一二三四五六";

// 新建或修改待办。done 收到改好的各项
export class TodoModal extends Modal {
  constructor(app, { todo, list = [], done }) { super(app); this.todo = todo || blank(); this.list = list; this.done = done; }
  onOpen() {
    const el = this.contentEl, t = this.todo, r = t.repeat;
    this.modalEl.addClass("ll-modal", "ll-edit", "ll-todom");
    this.titleEl.setText(t.id ? "修改待办" : "加待办");
    const row = (label, cls = "") => { const x = el.createDiv(`ll-row ll-todor ${cls}`); x.createSpan({ text: label, cls: "ll-todol" }); return x; };
    const pick = (box, label, opts, value) => { const s = box.createEl("select", { cls: "dropdown", attr: { "aria-label": label } }); for (const [k, v] of opts) s.createEl("option", { text: v, value: k }); s.value = value; return s; };
    const text = row("内容").createEl("input", { type: "text", cls: "ll-name", attr: { placeholder: "要做什么", "aria-label": "内容" } });
    text.value = t.text;
    const status = pick(row("状态"), "状态", Object.entries(STATUS), t.status), two = row("优先级");
    const level = pick(two, "优先级", [["", "不设"], ...LEVELS.map((x) => [x, x])], t.level), weight = pick(two, "重不重要", [["", "重不重要"], ...WEIGHTS.map((x) => [x, x])], t.weight);
    // 日期和钟点分开选，钟点可以不填
    const time = (label, v) => {
      const x = row(label), d = x.createEl("input", { type: "date", attr: { "aria-label": `${label}日期` } }), c = x.createEl("input", { type: "time", attr: { "aria-label": `${label}钟点，可以不填` } });
      d.value = v.slice(0, 10); c.value = v.slice(11);
      const show = () => { c.disabled = !d.value; };
      d.addEventListener("input", show); show();
      return () => (d.value ? d.value + (c.value ? ` ${c.value.slice(0, 5)}` : "") : "");
    };
    // 实际开始的时间是自动记的，记了才显示出来，可以改
    const plan = time("计划", t.plan), due = time("结束", t.due), start = t.start ? time("开始", t.start) : () => "";
    const rep = row("重复"), pre = rep.createSpan({ text: "每" }), every = rep.createEl("input", { type: "number", cls: "ll-num", attr: { min: "1", max: "99", "aria-label": "隔多久一次" } });
    every.value = String(r?.every || 1);
    const unit = pick(rep, "重复", Object.entries(UNITS), r?.unit || "");
    const date = rep.createEl("input", { type: "number", cls: "ll-num", attr: { min: "1", max: "31", placeholder: "几号", "aria-label": "每月几号" } });
    date.value = r?.date ? String(r.date) : "";
    const dateEnd = rep.createSpan({ text: "号" });
    const days = rep.createDiv("ll-chips"), on = new Set(r?.days || []);
    for (const d of [1, 2, 3, 4, 5, 6, 0]) { const b = days.createEl("button", { text: WD[d], attr: { "aria-label": `周${WD[d]}`, "aria-pressed": String(on.has(d)) } }); b.onclick = () => { on.has(d) ? on.delete(d) : on.add(d); b.setAttribute("aria-pressed", String(on.has(d))); }; }
    const stop = row("重复到"), until = stop.createEl("input", { type: "date", attr: { "aria-label": "重复到哪天为止，可以不填" } });
    stop.createSpan({ text: "不填就一直重复", cls: "ll-sub" }); until.value = r?.until || "";
    const fit = () => { const u = unit.value; for (const x of [pre, every]) x.toggleClass("ll-off", !u); days.toggleClass("ll-off", u !== "week"); stop.toggleClass("ll-off", !u); for (const x of [date, dateEnd]) x.toggleClass("ll-off", u !== "month"); };
    unit.onchange = fit; fit();
    // 不能放到自己或自己的子任务下面
    const no = new Set(t.id ? [t.id, ...below(this.list, t.id).map((x) => x.id)] : []);
    const ups = this.list.filter((x) => !no.has(x.id) && (isOpen(x) || x.id === t.parent));
    const parent = ups.length ? pick(row("属于", "up"), "属于哪条待办", [["", "单独一条"], ...ups.map((x) => [x.id, x.text.slice(0, 30)])], t.parent) : null;
    const note = row("备注", "top").createEl("textarea", { cls: "ll-input", attr: { rows: "3", "aria-label": "备注" } });
    note.value = t.note;
    const end = el.createDiv("ll-row ll-end");
    end.createEl("button", { text: "取消" }).onclick = () => this.close();
    const ok = end.createEl("button", { text: "保存", cls: "mod-cta" }), check = () => { ok.disabled = !text.value.trim(); };
    text.oninput = check; check();
    const go = () => {
      if (ok.disabled) return;
      this.close();
      this.done({ text: oneLine(text.value, 500), status: status.value, level: level.value, weight: weight.value, start: start(), plan: plan(), due: due(), repeat: unit.value ? cleanRepeat({ unit: unit.value, every: every.value, days: [...on], date: date.value, until: until.value }) : null, parent: parent?.value || "", note: note.value.trim() });
    };
    ok.onclick = go;
    text.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } };
    text.focus();
  }
  onClose() { this.contentEl.empty(); }
}
