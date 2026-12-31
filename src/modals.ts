import { Modal, Setting, type App } from "obsidian";
import type { Kind, Status } from "./config.ts";
import { today } from "./dates.ts";
import type { Entry, Issue } from "./entry.ts";
import type { IsoDate } from "./dates.ts";
import { safeName, type Draft } from "./writer.ts";

interface Dates {
  start: IsoDate;
  end: IsoDate;
}

/** Without a value the picker opens at today, or at the earliest day allowed when that is later. */
export function endAfterStart(start: Setting, end: Setting): void {
  const [from, to] = [start, end].map((s) => s.controlEl.querySelector("input")!) as [HTMLInputElement, HTMLInputElement];
  const update = () => (to.min = from.value);
  to.addEventListener("focus", update);
  from.addEventListener("input", update);
}

function dateInputs(parent: HTMLElement, dates: Dates, endHint: () => string): { refresh: () => void } {
  const start = new Setting(parent).setName("Start").addText((t) => {
    t.inputEl.type = "date";
    t.setValue(dates.start).onChange((v) => (dates.start = v));
  });
  const end = new Setting(parent).setName("End").addText((t) => {
    t.inputEl.type = "date";
    t.setValue(dates.end).onChange((v) => (dates.end = v));
  });
  endAfterStart(start, end);
  const refresh = () => void end.setDesc(endHint());
  refresh();
  return { refresh };
}

const checkDates = (d: Dates): string =>
  !d.start ? "Choose a start date." : d.end && d.end < d.start ? "The end is before the start." : "";

export abstract class FormModal extends Modal {
  private errorEl!: HTMLElement;
  private busy = false;

  protected fail(message: string): void {
    this.errorEl.setText(message);
  }

  protected footer(label: string, submit: (openAfter: boolean) => Promise<boolean>, canOpen: boolean): void {
    this.errorEl = this.contentEl.createDiv({ cls: "year-line-error", attr: { role: "alert" } });
    const run = async (open: boolean) => {
      if (this.busy) return;
      this.busy = true;
      try {
        if (await submit(open)) this.close();
      } catch (e) {
        this.fail(e instanceof Error ? e.message : String(e));
      } finally {
        this.busy = false;
      }
    };
    const buttons = new Setting(this.contentEl);
    if (canOpen) buttons.addButton((b) => b.setButtonText(`${label} and open`).onClick(() => void run(true)));
    buttons.addButton((b) => b.setButtonText(label).setCta().onClick(() => void run(false)));
    this.contentEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      void run(canOpen && (e.ctrlKey || e.metaKey));
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

/** A status list that explains the chosen option. */
export function statusSetting(parent: HTMLElement, statuses: Status[], value: string, change: (s: Status) => void): Setting {
  const setting = new Setting(parent).setName("Status");
  const show = (name: string) => {
    const status = statuses.find((s) => s.name === name);
    setting.setDesc(status?.description ?? "");
    return status;
  };
  setting.addDropdown((d) => {
    for (const s of statuses) d.addOption(s.name, s.name.charAt(0).toUpperCase() + s.name.slice(1));
    d.setValue(value).onChange((name) => {
      const status = show(name);
      if (status) change(status);
    });
    show(d.getValue());
  });
  return setting;
}

export function areaSetting(parent: HTMLElement, areas: string[], prefix: string, value: string, change: (v: string) => void): void {
  new Setting(parent).setName("Area").addDropdown((d) => {
    d.addOption("", "None");
    for (const name of new Set(value ? [...areas, value] : areas))
      d.addOption(name, prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name);
    d.setValue(value).onChange(change);
  });
}

export interface ProjectChoices {
  statuses: Status[];
  areas: string[];
  areaPrefix: string;
}

export class CreateModal extends FormModal {
  private readonly draft: Draft;
  private readonly categories: string[];
  private readonly choices: ProjectChoices;
  private readonly create: (draft: Draft, open: boolean) => Promise<void>;

  constructor(app: App, draft: Draft, categories: string[], choices: ProjectChoices, create: (draft: Draft, open: boolean) => Promise<void>) {
    super(app);
    this.draft = draft;
    this.categories = categories;
    this.choices = choices;
    this.create = create;
  }

  override onOpen(): void {
    const { draft, contentEl } = this;
    this.setTitle("Add to calendar");
    new Setting(contentEl).setName("Title").addText((t) => {
      t.onChange((v) => (draft.title = v));
      window.setTimeout(() => t.inputEl.focus());
    });
    let refresh = () => {};
    let project: HTMLElement | null = null;
    const toggle = () => project?.toggle(draft.kind === "project");
    new Setting(contentEl).setName("Kind").setDesc("A project has work to do. An event just happens.").addDropdown((d) =>
      d.addOption("event", "Event").addOption("project", "Project").setValue(draft.kind).onChange((v) => {
        draft.kind = v as Kind;
        refresh();
        toggle();
      }));
    const dates: Dates = {
      start: draft.start ?? "",
      end: draft.end && draft.end !== draft.start ? draft.end : "",
    };
    let month = draft.sometime ?? "";
    if (draft.sometime !== null)
      new Setting(contentEl).setName("Sometime in").addText((t) => {
        t.inputEl.type = "month";
        t.setValue(month).onChange((v) => (month = v));
      });
    else
      refresh = dateInputs(contentEl, dates, () =>
        draft.kind === "project" ? "Leave empty if there is no deadline yet." : "Leave empty for a single day.").refresh;
    if (this.categories.length)
      new Setting(contentEl).setName("Category").addDropdown((d) => {
        d.addOption("", "None");
        for (const name of this.categories) d.addOption(name, name);
        d.setValue(draft.category).onChange((v) => (draft.category = v));
      });

    const { statuses, areas, areaPrefix } = this.choices;
    const role = draft.start && draft.start <= today() ? "active" : "idea";
    draft.status = statuses.find((s) => s.role === role)?.name ?? "";
    project = contentEl.createDiv();
    statusSetting(project, statuses, draft.status, (s) => (draft.status = s.name));
    areaSetting(project, areas, areaPrefix, "", (v) => (draft.area = v));
    new Setting(project).setName("Done when").setDesc("How will you know it is finished?").addText((t) =>
      t.onChange((v) => (draft.goal = v.trim())));
    toggle();

    this.footer("Create", async (open) => {
      if (!safeName(draft.title)) return this.fail("Give it a title."), false;
      if (draft.sometime !== null) {
        if (!month) return this.fail("Choose a month."), false;
        draft.sometime = month;
      } else {
        const problem = checkDates(dates);
        if (problem) return this.fail(problem), false;
        draft.start = dates.start;
        draft.end = dates.end || (draft.kind === "event" ? dates.start : null);
      }
      await this.create(draft, open);
      return true;
    }, true);
  }
}

export class DatesModal extends FormModal {
  private readonly entry: Entry;
  private readonly save: (start: IsoDate, end: IsoDate | null) => Promise<void>;

  constructor(app: App, entry: Entry, save: (start: IsoDate, end: IsoDate | null) => Promise<void>) {
    super(app);
    this.entry = entry;
    this.save = save;
  }

  override onOpen(): void {
    const { entry } = this;
    this.setTitle(entry.title);
    const isProject = entry.kind === "project";
    const dates: Dates = {
      start: entry.start ?? "",
      end: entry.end && (isProject || entry.end !== entry.start) ? entry.end : "",
    };
    dateInputs(this.contentEl, dates, () => isProject ? "Leave empty if there is no deadline yet." : "Leave empty for a single day.");
    this.footer("Save", async () => {
      const problem = checkDates(dates);
      if (problem) return this.fail(problem), false;
      await this.save(dates.start, dates.end || (isProject ? null : dates.start));
      return true;
    }, false);
  }
}

export class DeleteModal extends FormModal {
  private readonly entry: Entry;
  private readonly links: string[];
  private readonly remove: () => Promise<void>;

  constructor(app: App, entry: Entry, links: string[], remove: () => Promise<void>) {
    super(app);
    this.entry = entry;
    this.links = links;
    this.remove = remove;
  }

  override onOpen(): void {
    const { contentEl, entry, links } = this;
    this.setTitle(`Delete ${entry.title}?`);
    contentEl.createEl("p", { text: "This deletes the whole note, not only its place on the calendar. Where it goes is set in Obsidian under Files and links → Deleted files." });
    if (links.length) {
      const more = links.length > 5 ? ` and ${links.length - 5} more` : "";
      contentEl.createEl("p", {
        cls: "year-line-links",
        text: `${links.length === 1 ? "1 note links" : `${links.length} notes link`} to it: ${links.slice(0, 5).join(", ")}${more}.`,
      });
    }
    this.footer("Delete", async () => (await this.remove(), true), false);
    const button = contentEl.querySelector<HTMLElement>("button.mod-cta");
    button?.removeClass("mod-cta");
    button?.addClass("mod-warning");
  }
}

export class IssuesModal extends Modal {
  private readonly issues: Issue[];
  private readonly open_: (path: string) => void;
  private readonly edit: (path: string) => void;

  constructor(app: App, issues: Issue[], open: (path: string) => void, edit: (path: string) => void) {
    super(app);
    this.issues = issues;
    this.open_ = open;
    this.edit = edit;
  }

  override onOpen(): void {
    this.setTitle("Notes that need a fix");
    for (const issue of this.issues)
      new Setting(this.contentEl)
        .setName(issue.path.replace(/\.md$/, ""))
        .setDesc(issue.message)
        .addButton((b) => b.setButtonText(issue.project ? "Edit project" : "Open note").onClick(() => {
          this.close();
          (issue.project ? this.edit : this.open_)(issue.path);
        }));
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
