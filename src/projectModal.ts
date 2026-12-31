import { getAllTags, Notice, Setting, type TFile, type App } from "obsidian";
import type { Settings, Status } from "./config.ts";
import { parseDay, today } from "./dates.ts";
import { inFolder, kindOf } from "./entry.ts";
import { bodyOf, readRaw, yamlText, type Changes } from "./frontmatter.ts";
import type YearLinePlugin from "./main.ts";
import { areaSetting, endAfterStart, FormModal, statusSetting, type ProjectChoices } from "./modals.ts";
import { addLog, addOutcome, findStatus, guessStatus, readGoal, writeGoal } from "./project.ts";
import { areaLink } from "./writer.ts";

export function isProject(app: App, file: TFile): boolean {
  const cache = app.metadataCache.getFileCache(file);
  const tags = (cache && getAllTags(cache)?.map((t) => t.replace(/^#+/, ""))) ?? [];
  return kindOf(cache?.frontmatter, tags) === "project";
}

/** Notes in the area folder itself, and folder notes one level down. */
export function projectChoices(app: App, s: Settings): ProjectChoices {
  const areas = app.vault.getMarkdownFiles()
    .filter((f) => f.parent && (f.parent.path === s.areaFolder || (f.parent.parent?.path === s.areaFolder && f.parent.name === f.basename)))
    .map((f) => f.basename).sort((a, b) => a.localeCompare(b));
  return { statuses: s.statuses, areas, areaPrefix: s.areaPrefix };
}

const linkText = (value: unknown): string => {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" ? first.replace(/^\[\[|\]\]$/g, "").replace(/[|#].*$/, "").replace(/^.*\//, "").trim() : "";
};

export class ProjectModal extends FormModal {
  private readonly plugin: YearLinePlugin;
  private readonly file: TFile;

  constructor(plugin: YearLinePlugin, file: TFile) {
    super(plugin.app);
    this.plugin = plugin;
    this.file = file;
  }

  override onOpen(): void {
    void this.build();
  }

  private async build(): Promise<void> {
    const { plugin, file, contentEl } = this;
    const { app, settings: s, writer } = plugin;
    const fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const day = (key: string) => {
      const parsed = parseDay(fm[key]);
      return parsed.state === "ok" ? parsed.value : "";
    };
    const text = await app.vault.cachedRead(file);
    const rawStatus = String(fm[s.statusKey] ?? "").trim();
    const known = findStatus(s.statuses, rawStatus);
    const old = { start: day(s.startKey), end: day(s.projectEndKey), area: linkText(fm[s.areaKey]), goal: readGoal(bodyOf(text)) };
    const now = { ...old, reason: "", outcome: "", archive: true };
    let status: Status | undefined = known ?? guessStatus(s.statuses, rawStatus) ?? s.statuses[0];

    this.setTitle(file.basename.startsWith(s.projectPrefix) ? file.basename.slice(s.projectPrefix.length) : file.basename);
    if (rawStatus && !known)
      contentEl.createEl("p", {
        cls: "year-line-note",
        text: `The status is now “${rawStatus}”, which is not in your list. Saving replaces it and keeps the old text in the log.`,
      });
    statusSetting(contentEl, s.statuses, status?.name ?? "", (next) => {
      status = next;
      showExtra();
    });
    const extra = contentEl.createDiv();
    areaSetting(contentEl, projectChoices(app, s).areas, s.areaPrefix, old.area, (v) => (now.area = v));
    const start = new Setting(contentEl).setName("Start").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(now.start).onChange((v) => (now.start = v));
    });
    const deadline = new Setting(contentEl).setName("Deadline").setDesc("Leave empty if there is none yet.").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(now.end).onChange((v) => (now.end = v));
    });
    endAfterStart(start, deadline);
    new Setting(contentEl).setName("Done when").setDesc("How will you know it is finished?").setClass("year-line-wide").addTextArea((t) =>
      t.setValue(now.goal).onChange((v) => (now.goal = v.replace(/\s*\n\s*/g, " ").trim())));

    const archived = inFolder(file.path, s.archiveFolder);
    const showExtra = () => {
      extra.empty();
      if (!status || status === known) return;
      if (status.role === "active") {
        const others = app.vault.getMarkdownFiles().filter((f) =>
          f !== file && !s.excludeFolders.some((x) => inFolder(f.path, x)) && !inFolder(f.path, s.archiveFolder) && isProject(app, f)
          && findStatus(s.statuses, String(app.metadataCache.getFileCache(f)?.frontmatter?.[s.statusKey] ?? ""))?.role === "active").length;
        if (others) extra.createEl("p", { cls: "year-line-note", text: `You already have ${others} active project${others === 1 ? "" : "s"}.` });
        if (!now.start) {
          now.start = today();
          start.controlEl.querySelector("input")!.value = now.start;
        }
      } else if (status.role === "paused")
        new Setting(extra).setName("Why").setDesc("Optional. Goes in the log.").setClass("year-line-wide").addTextArea((t) =>
          t.setValue(now.reason).onChange((v) => (now.reason = v.trim())));
      else if (status.role === "done") {
        new Setting(extra).setName("Outcome").setDesc("Optional. What happened, and what would you do differently?").setClass("year-line-wide").addTextArea((t) =>
          t.setValue(now.outcome).onChange((v) => (now.outcome = v.trim())));
        if (!archived)
          new Setting(extra).setName(`Move to ${s.archiveFolder}`).addToggle((t) => t.setValue(now.archive).onChange((v) => (now.archive = v)));
      }
    };
    showExtra();

    this.footer("Save", async () => {
      if (now.start && now.end && now.end < now.start) return this.fail("The deadline is before the start."), false;
      const changed = status !== known;
      if (changed && status?.role === "active") {
        if (!now.start) return this.fail("An active project needs a start date."), false;
        if (!now.goal) return this.fail("Say when it is done, so you know what you are working towards."), false;
      }
      // Only what changed is written, so values the form cannot show are never lost.
      const changes: Changes = {};
      if (changed && status) changes[s.statusKey] = yamlText(status.name);
      if (now.area !== old.area) changes[s.areaKey] = now.area ? areaLink(now.area) : "";
      if (now.start !== old.start) changes[s.startKey] = now.start;
      if (now.end !== old.end) changes[s.projectEndKey] = now.end;
      if (now.start && readRaw(text).has(s.sometimeKey)) changes[s.sometimeKey] = null;

      const reason = status?.role === "paused" ? now.reason : "";
      const outcome = changed && status?.role === "done" ? now.outcome : "";
      const unknown = rawStatus && !known ? `status was “${rawStatus}”` : "";
      await writer.edit(file, changes, (body) => {
        let next = now.goal !== old.goal ? writeGoal(body, now.goal) : body;
        if (unknown) next = addLog(next, today(), unknown);
        if (changed && reason) next = addLog(next, today(), `${status!.name}. ${reason.replace(/\s*\n\s*/g, " ")}`);
        if (outcome) next = addOutcome(next, outcome);
        return next;
      });
      if (changed && status?.role === "done" && now.archive && !archived && !(await writer.archive(file)))
        new Notice(`Saved, but ${s.archiveFolder} already has a note called ${file.basename}.`);
      return true;
    }, false);
  }
}
