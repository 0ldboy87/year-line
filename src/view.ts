import { ItemView, Keymap, Menu, Notice, Platform, setIcon, TFile, type HoverPopover, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { CategoryModal } from "./categories.ts";
import { NO_CATEGORY, type Category, type Kind } from "./config.ts";
import { addDays, daysInMonth, diffDays, isWeekend, iso, parts, today, type IsoDate } from "./dates.ts";
import { inFolder, type Entry } from "./entry.ts";
import { fitScale, layoutMonth, MARKER, type Bar } from "./layout.ts";
import type YearLinePlugin from "./main.ts";
import { moment } from "./moment.ts";
import { isProject, ProjectModal, projectChoices } from "./projectModal.ts";
import { CreateModal, DatesModal, DeleteModal, IssuesModal } from "./modals.ts";

export const VIEW_TYPE = "year-line";

const LABEL_COL = 52;
const SOMETIME_COL = 156;
const MIN_COL = 22;
const HEAD = 24;
const LANE = 21;
/** Height of one line in the "sometime" column, with its gap. */
const IDEA = 23;
/** Width at which a day has room for text at normal size. */
const COMFORTABLE = LABEL_COL + SOMETIME_COL + 31 * 40;
const BOTTOM = 8;
const DRAG_THRESHOLD = 4;

type Mode = "create" | "move" | "start" | "end" | "schedule";
type Target = { day: IsoDate } | { month: string } | null;

interface Drag {
  mode: Mode;
  entry: Entry | null;
  from: IsoDate | null;
  x: number;
  y: number;
  pointerId: number;
  moved: boolean;
  target: Target;
}

export class YearView extends ItemView {
  hoverPopover: HoverPopover | null = null;
  private readonly plugin: YearLinePlugin;
  private year = parts(today()).y;
  private shownToday = today();
  private toolbar!: HTMLElement;
  private scroller!: HTMLElement;
  private grid!: HTMLElement;
  private hint!: HTMLElement;
  private drag: Drag | null = null;
  private stale = false;
  /** Drawing again while a button is held would replace it and lose the click. */
  private pressed = false;
  /** The entry just dropped. Its preview would cover the rows below it. */
  private dropped: string | null = null;
  /** Where a note was just opened. No previews until the mouse moves, also when the calendar shifts under it. */
  private clicked: { x: number; y: number } | null = null;
  private width = 0;
  private height = 0;
  private scale = 1;
  private readonly byPath = new Map<string, Entry>();

  constructor(leaf: WorkspaceLeaf, plugin: YearLinePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = true;
  }

  override getViewType(): string { return VIEW_TYPE; }
  override getDisplayText(): string { return "Year calendar"; }
  override getIcon(): string { return "calendar-range"; }
  override getState(): Record<string, unknown> { return { ...super.getState(), year: this.year }; }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const year = (state as { year?: unknown } | null)?.year;
    if (typeof year === "number" && Number.isInteger(year) && year > 0 && year < 9999) this.year = year;
    await super.setState(state, result);
    this.render();
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("year-line");
    this.toolbar = this.contentEl.createDiv({ cls: "year-line-toolbar" });
    this.scroller = this.contentEl.createDiv({ cls: "year-line-scroller" });
    this.grid = this.scroller.createDiv({ cls: "year-line-grid" });
    this.hint = this.contentEl.createDiv({ cls: "year-line-hint" });

    this.register(this.plugin.store.onChange(() => this.render()));
    const observer = new ResizeObserver(() => {
      if (this.scroller.clientWidth !== this.width || this.scroller.clientHeight !== this.height) this.render();
    });
    observer.observe(this.scroller);
    this.register(() => observer.disconnect());
    this.registerEvent(this.app.workspace.on("css-change", () => this.render()));
    this.registerInterval(window.setInterval(() => {
      if (this.shownToday !== today()) this.render();
    }, 60_000));

    this.registerDomEvent(this.contentEl, "pointerdown", () => { this.pressed = true; }, { capture: true });
    for (const type of ["pointerup", "pointercancel"] as const)
      this.registerDomEvent(this.contentEl.ownerDocument, type, () => {
        this.pressed = false;
        // The click itself comes right after this event.
        window.setTimeout(() => { if (this.stale) this.render(); });
      }, { capture: true });
    this.registerDomEvent(this.grid, "pointerdown", (e) => this.onDown(e));
    this.registerDomEvent(this.grid, "pointermove", (e) => this.onMove(e));
    this.registerDomEvent(this.grid, "pointerup", (e) => this.onUp(e));
    this.registerDomEvent(this.grid, "pointercancel", () => this.endDrag());
    this.registerDomEvent(this.grid, "keydown", (e) => this.onKey(e));
    this.registerDomEvent(this.contentEl.ownerDocument, "keydown", (e) => {
      if (e.key !== "Escape" || !this.drag) return;
      e.preventDefault();
      e.stopPropagation();
      this.endDrag();
    }, { capture: true });
    this.registerDomEvent(this.grid, "contextmenu", (e) => {
      const entry = this.entryAt(e.target);
      if (!entry) return;
      e.preventDefault();
      this.menu(entry).showAtMouseEvent(e);
    });
    this.registerDomEvent(this.grid, "auxclick", (e) => {
      const entry = this.entryAt(e.target);
      if (entry && e.button === 1) void this.openNote(entry.path, true);
    });
    this.registerDomEvent(this.grid, "mouseover", (event) => {
      const entry = this.entryAt(event.target);
      const targetEl = (event.target as HTMLElement).closest<HTMLElement>("[data-path]");
      if (this.drag || this.clicked) return;
      if (entry?.path !== this.dropped) this.dropped = null;
      if (!entry || !targetEl || this.dropped) return;
      this.app.workspace.trigger("hover-link", {
        event, source: VIEW_TYPE, hoverParent: this, targetEl, linktext: entry.path, sourcePath: "",
      });
    });
    this.render();
  }

  addToday(): void {
    const day = today();
    this.openCreate(day, day);
  }

  // Rendering

  private render(): void {
    if (!this.grid) return;
    if (this.drag || this.pressed) {
      this.stale = true;
      return;
    }
    this.stale = false;
    this.width = this.scroller.clientWidth;
    this.height = this.scroller.clientHeight;
    if (!this.width) return;
    this.shownToday = today();

    const { settings, store } = this.plugin;
    this.byPath.clear();
    const hidden = new Set(settings.hiddenCategories);
    const entries = store.entries.filter((e) => !hidden.has(e.category) && !settings.hiddenKinds.includes(e.kind));
    for (const e of entries) this.byPath.set(e.path, e);

    this.renderToolbar();
    const focused = (this.grid.ownerDocument.activeElement as HTMLElement | null)?.closest<HTMLElement>(".year-line-grid [data-path]")?.dataset["path"];
    this.grid.empty();
    // Everything is laid out at normal size and then multiplied by the scale.
    this.grid.setCssProps({ "--yl-s": "1" });
    const measure = this.measurer();
    const layoutAt = (scale: number) => {
      const col = Math.max(MIN_COL, (this.width / scale - LABEL_COL - SOMETIME_COL) / 31);
      const months = Array.from({ length: 12 }, (_, i) => {
        const { bars, lanes } = layoutMonth(entries, this.year, i + 1, col, measure);
        const key = iso(this.year, i + 1, 1).slice(0, 7);
        const ideas = entries.filter((e) => e.sometime === key);
        const height = Math.max(HEAD + Math.max(1, lanes) * LANE + 6, (ideas.length + 1) * IDEA + 3);
        return { key, bars, ideas, height: Math.ceil(height * scale) };
      });
      return { col, months };
    };
    const { scale, extra } = fitScale(this.width, this.height - BOTTOM, COMFORTABLE, (s) =>
      layoutAt(s).months.reduce((sum, m) => sum + m.height + 1, 0));
    this.scale = scale;
    const { col, months } = layoutAt(scale);
    this.grid.setCssProps({
      "--yl-s": String(scale), "--yl-col": `${col * scale}px`, "--yl-label": `${LABEL_COL * scale}px`,
      "--yl-sometime": `${SOMETIME_COL * scale}px`, "--yl-lane": `${LANE * scale}px`, "--yl-marker": `${MARKER * scale}px`,
    });
    const names = moment.monthsShort();
    months.forEach((m, i) => this.renderMonth(i + 1, names[i]!, { ...m, height: m.height + extra }));
    if (focused)
      this.grid.querySelector<HTMLElement>(`[data-path="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  private renderToolbar(): void {
    const bar = this.toolbar;
    const { settings, store, writer } = this.plugin;
    const focus = (bar.ownerDocument.activeElement as HTMLElement | null)?.closest<HTMLElement>(".year-line-toolbar [data-id]")?.dataset["id"];
    bar.empty();

    const button = (parent: HTMLElement, id: string, label: string, icon: string, run: () => void) => {
      const el = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, "data-id": id } });
      setIcon(el, icon);
      el.addEventListener("click", run);
      return el;
    };
    const nav = bar.createDiv({ cls: "year-line-nav" });
    button(nav, "prev", "Previous year", "chevron-left", () => this.goTo(this.year - 1));
    nav.createSpan({ cls: "year-line-year", text: String(this.year) });
    button(nav, "next", "Next year", "chevron-right", () => this.goTo(this.year + 1));
    const now = nav.createEl("button", { text: "Today", attr: { "data-id": "today" } });
    now.addEventListener("click", () => {
      this.goTo(parts(today()).y);
      this.grid.querySelector(".is-today")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });

    const focusButton = nav.createEl("button", {
      cls: "year-line-focus",
      attr: { "aria-pressed": String(settings.focus), "aria-label": "Fade projects that are not active", "data-id": "focus" },
    });
    setIcon(focusButton.createSpan(), "target");
    focusButton.createSpan({ text: "Focus" });
    focusButton.addEventListener("click", () => {
      settings.focus = !settings.focus;
      this.plugin.saveSoon();
      this.render();
    });

    const chips = bar.createDiv({ cls: "year-line-chips" });
    const chip = (id: string, label: string, on: boolean, toggle: () => void) => {
      const el = chips.createEl("button", { cls: "year-line-chip", attr: { "aria-pressed": String(on), "data-id": id } });
      el.toggleClass("is-off", !on);
      el.addEventListener("click", () => {
        toggle();
        this.plugin.saveSoon();
        this.render();
      });
      return { el, label };
    };
    const flip = <T>(list: T[], value: T): T[] => list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    for (const [kind, label] of [["project", "Projects"], ["event", "Events"]] as [Kind, string][]) {
      const c = chip(`kind-${kind}`, label, !settings.hiddenKinds.includes(kind), () => {
        settings.hiddenKinds = flip(settings.hiddenKinds, kind);
      });
      this.marker(c.el, undefined, kind);
      c.el.createSpan({ text: label });
    }
    chips.createDiv({ cls: "year-line-divider" });
    for (const category of [...settings.categories, undefined]) {
      const name = category?.name ?? NO_CATEGORY;
      const c = chip(`cat-${name}`, category?.name ?? "No category", !settings.hiddenCategories.includes(name), () => {
        settings.hiddenCategories = flip(settings.hiddenCategories, name);
      });
      this.marker(c.el, category, "project");
      c.el.createSpan({ text: c.label });
      if (!category) continue;
      c.el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        new Menu().addItem((i) => i.setTitle("Edit category…").setIcon("pencil").onClick(() =>
          new CategoryModal(this.plugin, category).open())).showAtMouseEvent(e);
      });
    }
    button(chips, "add-category", "Add category", "plus", () => new CategoryModal(this.plugin, null).open());

    const actions = bar.createDiv({ cls: "year-line-actions" });
    const { issues } = store;
    if (issues.length) {
      const el = button(actions, "issues", "Notes that need a fix", "alert-triangle", () =>
        new IssuesModal(this.app, issues, (path) => void this.openNote(path), (path) => this.editProject(path)).open());
      el.addClass("year-line-issues");
      el.createSpan({ text: String(issues.length) });
    }
    button(actions, "undo", "Undo last change", "undo-2", () => void this.guard(writer.undo()));
    button(actions, "add", "Add to calendar", "plus", () => this.addToday());
    if (focus) bar.querySelector<HTMLElement>(`[data-id="${CSS.escape(focus)}"]`)?.focus();
  }

  private renderMonth(
    month: number, name: string, { key, bars, ideas, height }: { key: string; bars: Bar[]; ideas: Entry[]; height: number },
  ): void {
    const days = daysInMonth(this.year, month);

    const row = this.grid.createDiv({ cls: "year-line-row", attr: { "data-month": key } });
    row.createDiv({ cls: "year-line-month", text: name });
    const area = row.createDiv({ cls: "year-line-days" });
    area.style.minHeight = `${height}px`;
    for (let d = 1; d <= 31; d++) {
      const cell = area.createDiv({ cls: "year-line-day" });
      if (d > days) {
        cell.addClass("is-void");
        continue;
      }
      const date = iso(this.year, month, d);
      cell.dataset["date"] = date;
      if (isWeekend(this.year, month, d)) cell.addClass("is-weekend");
      if (date === this.shownToday) cell.addClass("is-today");
      cell.createSpan({ text: String(d) });
    }
    for (const bar of bars) this.renderBar(area, bar);

    const side = row.createDiv({ cls: "year-line-sometime" });
    for (const entry of ideas.sort((a, b) => a.title.localeCompare(b.title))) {
      const el = side.createDiv({ cls: "year-line-chip year-line-idea" });
      this.decorate(el, entry, `${entry.title}, sometime in ${name}`);
      el.dataset["mode"] = "schedule";
      this.marker(el, this.category(entry), entry.kind);
      el.createSpan({ text: entry.title });
    }
    const add = side.createEl("button", { cls: "year-line-add", text: "+ Sometime", attr: { "aria-label": `Add sometime in ${name}` } });
    add.addEventListener("click", () => this.openCreate(null, null, key));
  }

  private renderBar(area: HTMLElement, bar: Bar): void {
    const { entry, x0, x1 } = bar;
    const px = (n: number) => `${n * this.scale}px`;
    const category = this.category(entry);
    const el = area.createDiv({ cls: `year-line-bar is-${entry.kind}` });
    this.decorate(el, entry, `${entry.title}, ${this.rangeText(entry.start!, entry.end)}`);
    el.style.left = px(x0 - (bar.label === "before" ? bar.labelWidth : 0));
    el.style.top = px(HEAD + bar.lane * LANE);
    if (category) el.style.setProperty("--yl-color", category.color);

    const label = () => {
      const text = el.createSpan({ cls: "year-line-label", text: entry.title });
      text.toggleClass("is-continued", !bar.startsHere);
      text.style.width = px(bar.labelWidth);
    };
    if (bar.label === "before") label();
    const span = el.createDiv({ cls: "year-line-span" });
    span.style.width = px(x1 - x0);
    const point = entry.end === null || entry.start === entry.end;
    if (bar.startsHere) {
      const marker = this.marker(span, category, entry.kind);
      if (!point) marker.dataset["mode"] = "start";
    } else span.createDiv({ cls: "year-line-stub" });
    if (!point) {
      if (bar.label === "inside") {
        const text = span.createSpan({ cls: "year-line-label", text: entry.title });
        text.toggleClass("is-continued", !bar.startsHere);
      }
      span.createDiv({ cls: "year-line-line" });
      if (bar.endsHere) this.marker(span, category, entry.kind).dataset["mode"] = "end";
    }
    if (bar.label === "after") label();
    if (bar.tail) el.createDiv({ cls: "year-line-tail" }).style.width = px(bar.tail);
    if (point) el.createDiv({ cls: "year-line-grip", attr: { "data-mode": "end" } });
  }

  private decorate(el: HTMLElement, entry: Entry, label: string): void {
    el.dataset["path"] = entry.path;
    el.setAttrs({ role: "button", tabindex: "0", "aria-label": label, "data-tooltip-position": "top" });
    el.toggleClass("is-dimmed", entry.dimmed);
    el.toggleClass("is-faded", this.plugin.settings.focus && entry.kind === "project" && !entry.active);
  }

  private marker(parent: HTMLElement, category: Category | undefined, kind: Kind): HTMLElement {
    const el = parent.createDiv({ cls: `year-line-marker is-${category?.shape ?? "circle"} is-${kind}` });
    if (category) el.style.setProperty("--yl-color", category.color);
    return el;
  }

  private measurer(): (e: Entry) => number {
    const probe = this.grid.createSpan({ cls: "year-line-label" });
    const { fontStyle, fontWeight, fontSize, fontFamily } = probe.win.getComputedStyle(probe);
    probe.remove();
    const context = createEl("canvas").getContext("2d");
    if (!context) return (e) => e.title.length * 7;
    context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
    const widths = new Map<string, number>();
    return ({ title }) => {
      let width = widths.get(title);
      if (width === undefined) widths.set(title, (width = context.measureText(title).width + 2));
      return width;
    };
  }

  // Dragging

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.drag) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    const entry = this.entryAt(target);
    const at = this.targetAt(e.clientX, e.clientY);
    const from = at && "day" in at ? at.day : null;
    if (!entry && (!from || !target.closest(".year-line-days") || target.closest(".is-void"))) return;
    const mode = entry ? ((target.closest<HTMLElement>("[data-mode]")?.dataset["mode"] as Mode | undefined) ?? "move") : "create";
    this.drag = { mode, entry, from, x: e.clientX, y: e.clientY, pointerId: e.pointerId, moved: false, target: null };
    if (mode === "create") this.preview(from!, from!);
  }

  private onMove(e: PointerEvent): void {
    if (this.clicked && (e.clientX !== this.clicked.x || e.clientY !== this.clicked.y)) this.clicked = null;
    const { drag } = this;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_THRESHOLD) return;
      // A finger that moves is scrolling. Dates can be changed from the menu instead.
      if (e.pointerType === "touch") return this.endDrag();
      drag.moved = true;
      this.closePreview();
      this.grid.setPointerCapture(e.pointerId);
      this.contentEl.ownerDocument.body.addClass("year-line-dragging");
    }
    drag.target = this.targetAt(e.clientX, e.clientY);
    const range = this.dragRange(drag);
    if (range) this.preview(range.start, range.end ?? range.start, e, range.end === null);
    else this.preview(null, null, e);
  }

  private onUp(e: PointerEvent): void {
    const { drag } = this;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const range = this.dragRange(drag);
    this.endDrag();
    const { entry, mode, moved, target } = drag;

    if (mode === "create") {
      if (range) this.openCreate(range.start, range.end ?? range.start);
      return;
    }
    if (!entry) return;
    if (!moved) {
      this.dropped = entry.path;
      this.clicked = { x: e.clientX, y: e.clientY };
      this.closePreview();
      return void this.openNote(entry.path, Keymap.isModEvent(e) !== false);
    }
    const { writer } = this.plugin;
    if (target && "month" in target) {
      if (mode === "schedule" || mode === "move")
        if (target.month !== entry.sometime) void this.guard(writer.setSometime(entry, target.month));
      return;
    }
    if (!range || (range.start === entry.start && range.end === entry.end)) return;
    // Moving must not tidy away an end date that could not be read.
    void this.guard(writer.setDates(entry, range.start, mode === "move" && (entry.badEnd || entry.end === null) ? undefined : range.end));
  }

  /** The dates the current drag would result in. */
  private dragRange(drag: Drag): { start: IsoDate; end: IsoDate | null } | null {
    const { entry, mode, from, target } = drag;
    if (mode === "create") {
      const to = target && "day" in target ? target.day : from;
      if (!from || !to || (target && "month" in target)) return null;
      return from <= to ? { start: from, end: to } : { start: to, end: from };
    }
    if (!entry || !target || !("day" in target)) return null;
    const { day } = target;
    if (mode === "schedule") return { start: day, end: entry.kind === "project" ? null : day };
    if (!entry.start) return null;
    const end = entry.end ?? entry.start;
    if (mode === "start") return { start: day < end ? day : end, end };
    if (mode === "end") return { start: entry.start, end: day > entry.start ? day : entry.start };
    if (!from) return null;
    const by = diffDays(from, day);
    return { start: addDays(entry.start, by), end: entry.end && addDays(entry.end, by) };
  }

  private closePreview(): void {
    // hide() is not in the public types.
    (this.hoverPopover as unknown as { hide?: () => void } | null)?.hide?.();
  }

  private endDrag(): void {
    const { drag } = this;
    this.drag = null;
    if (drag?.moved) this.dropped = drag.entry?.path ?? null;
    if (drag && this.grid.hasPointerCapture(drag.pointerId)) this.grid.releasePointerCapture(drag.pointerId);
    this.contentEl.ownerDocument.body.removeClass("year-line-dragging");
    this.preview(null, null);
    if (this.stale) this.render();
  }

  private preview(start: IsoDate | null, end: IsoDate | null, e?: PointerEvent, open = false): void {
    for (const cell of this.grid.querySelectorAll<HTMLElement>(".year-line-day[data-date]")) {
      const date = cell.dataset["date"]!;
      cell.toggleClass("is-selected", start !== null && end !== null && date >= start && date <= end);
    }
    const target = this.drag?.target;
    const month = e && target && "month" in target && this.drag?.mode !== "create" ? target.month : null;
    for (const row of this.grid.querySelectorAll<HTMLElement>(".year-line-row"))
      row.toggleClass("is-target", row.dataset["month"] === month);

    const text = start && end ? this.rangeText(start, open ? null : end) : month ? `Sometime in ${moment(month, "YYYY-MM").format("MMMM")}` : "";
    this.hint.toggleClass("is-visible", Boolean(e && text));
    if (!e || !text) return;
    this.hint.setText(text);
    const box = this.contentEl.getBoundingClientRect();
    this.hint.style.left = `${Math.min(e.clientX - box.left + 14, box.width - this.hint.offsetWidth - 8)}px`;
    this.hint.style.top = `${Math.min(e.clientY - box.top + 18, box.height - this.hint.offsetHeight - 8)}px`;
  }

  /** The day or "sometime" month under a point. Days past a month's end count as its last day. */
  private targetAt(x: number, y: number): Target {
    for (const row of this.grid.querySelectorAll<HTMLElement>(".year-line-row")) {
      const box = row.getBoundingClientRect();
      if (y < box.top || y >= box.bottom) continue;
      const month = row.dataset["month"]!;
      const days = row.querySelector(".year-line-days")!.getBoundingClientRect();
      if (x >= days.right) return { month };
      const [year, m] = [+month.slice(0, 4), +month.slice(5)];
      const day = Math.floor((x - days.left) / (days.width / 31)) + 1;
      return { day: iso(year, m, Math.min(Math.max(day, 1), daysInMonth(year, m))) };
    }
    return null;
  }

  // Actions

  private onKey(e: KeyboardEvent): void {
    const entry = this.entryAt(e.target);
    if (!entry) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      void this.openNote(entry.path, Keymap.isModEvent(e) !== false);
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      const box = (e.target as HTMLElement).getBoundingClientRect();
      this.menu(entry).showAtPosition({ x: box.left, y: box.bottom });
    }
  }

  private menu(entry: Entry): Menu {
    const { writer } = this.plugin;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Open in new tab").setIcon("file-plus").onClick(() => void this.openNote(entry.path, true)));
    menu.addItem((i) => i.setTitle(entry.start ? "Change dates…" : "Set dates…").setIcon("calendar").onClick(() =>
      new DatesModal(this.app, entry, (start, end) => writer.setDates(entry, start, end)).open()));
    if (entry.start)
      menu.addItem((i) => i.setTitle("Move to sometime").setIcon("calendar-minus").onClick(() =>
        void this.guard(writer.setSometime(entry, entry.start!.slice(0, 7)))));
    if (entry.kind === "project")
      menu.addItem((i) => i.setTitle("Edit project…").setIcon("list-checks").onClick(() => this.editProject(entry.path)));
    if (entry.kind === "event")
      menu.addItem((i) => i.setTitle("Turn into project").setIcon("folder-kanban").onClick(() =>
        void this.guard(writer.turnIntoProject(entry))));
    menu.addSeparator();
    if (!inFolder(entry.path, this.plugin.settings.archiveFolder))
      menu.addItem((i) => i.setTitle("Archive").setIcon("archive").onClick(() => void this.guard(writer.archiveEntry(entry))));
    menu.addItem((i) => i.setTitle("Delete…").setIcon("trash-2").onClick(() =>
      new DeleteModal(this.app, entry, writer.linksTo(entry.path), () => writer.remove(entry)).open()));
    return menu;
  }

  private openCreate(start: IsoDate | null, end: IsoDate | null, sometime: string | null = null): void {
    const { settings, writer } = this.plugin;
    const kind: Kind = start !== end ? "project" : "event";
    new CreateModal(this.app, { title: "", kind, category: "", start, end, sometime, status: "", area: "", goal: "" },
      settings.categories.map((c) => c.name).filter(Boolean), projectChoices(this.app, settings),
      async (draft, open) => {
        const file = await writer.create(draft);
        if (open) await this.openNote(file.path);
      }).open();
  }

  private editProject(path: string): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile && isProject(this.app, file)) new ProjectModal(this.plugin, file).open();
  }

  /** `beside` opens a tab next to the calendar, whatever the setting says. */
  private async openNote(path: string, beside = false): Promise<void> {
    const { workspace, vault } = this.app;
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const where = beside ? "tab" : this.plugin.settings.openIn;
    if (where !== "split" || Platform.isPhone) return workspace.getLeaf(where === "tab" ? "tab" : false).openFile(file);

    const right = this.rightPane();
    if (!right) return workspace.createLeafBySplit(this.leaf, "vertical").openFile(file);
    let open: WorkspaceLeaf | null = null;
    workspace.iterateRootLeaves((leaf) => {
      // The state also names the file of a tab that has not been loaded yet.
      if (leaf.parent === right.parent && leaf.getViewState().state?.["file"] === path) open = leaf;
    });
    if (open) return workspace.setActiveLeaf(open, { focus: true });
    workspace.setActiveLeaf(right);
    await workspace.getLeaf("tab").openFile(file);
  }

  /** The tab showing in the nearest pane to the right of the calendar. */
  private rightPane(): WorkspaceLeaf | null {
    const { right: edge } = this.containerEl.getBoundingClientRect();
    let found: WorkspaceLeaf | null = null;
    let nearest = Infinity;
    this.app.workspace.iterateRootLeaves((leaf) => {
      const el = leaf.view.containerEl;
      const box = el.getBoundingClientRect();
      if (leaf.parent === this.leaf.parent || !box.width || el.ownerDocument !== this.containerEl.ownerDocument) return;
      if (box.left < edge - 1 || box.left >= nearest) return;
      nearest = box.left;
      found = leaf;
    });
    return found;
  }

  private async guard(work: Promise<void>): Promise<void> {
    try {
      await work;
    } catch (e) {
      new Notice(`Year Line: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private goTo(year: number): void {
    this.year = year;
    this.render();
    this.app.workspace.requestSaveLayout();
  }

  private entryAt(target: EventTarget | null): Entry | null {
    const path = (target as HTMLElement | null)?.closest?.<HTMLElement>("[data-path]")?.dataset["path"];
    return (path && this.byPath.get(path)) || null;
  }

  private category(entry: Entry): Category | undefined {
    return this.plugin.settings.categories.find((c) => c.name === entry.category && c.name);
  }

  private rangeText(start: IsoDate, end: IsoDate | null): string {
    const a = moment(start);
    if (end === null) return `from ${a.format("D MMM YYYY")}`;
    if (end === start) return a.format("ddd D MMM YYYY");
    const b = moment(end);
    return `${a.format(a.year() === b.year() ? "D MMM" : "D MMM YYYY")} – ${b.format("D MMM YYYY")} (${diffDays(start, end) + 1} days)`;
  }
}
