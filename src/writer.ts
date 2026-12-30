import { MarkdownView, normalizePath, Notice, TFile, TFolder, type App } from "obsidian";
import type { Kind, Settings } from "./config.ts";
import { moment } from "./moment.ts";
import type { IsoDate } from "./dates.ts";
import { inFolder, type Entry } from "./entry.ts";
import { writeGoal } from "./project.ts";
import { bodyOf, readRaw, editBody, setProperties, yamlText, type Changes } from "./frontmatter.ts";

export interface Draft {
  title: string;
  kind: Kind;
  category: string;
  start: IsoDate | null;
  /** Same as start for one day, null for a project without an end. */
  end: IsoDate | null;
  sometime: string | null;
  /** Projects only. */
  status: string;
  area: string;
  goal: string;
}

interface Templater {
  templater: {
    create_new_note_from_template(t: TFile, folder: string, name: string, open: boolean): Promise<TFile | undefined>;
    overwrite_file_commands(file: TFile): Promise<void>;
  };
}

const UNDO_LIMIT = 50;

export class Writer {
  /** `from` is where the note was, if the change also moved it. */
  private readonly undoStack: { file: TFile; before: Changes; from?: string }[] = [];
  private readonly app: App;
  private readonly settings: () => Settings;

  constructor(app: App, settings: () => Settings) {
    this.app = app;
    this.settings = settings;
  }

  /** `end` undefined leaves the end property as it is. */
  async setDates(entry: Entry, start: IsoDate, end: IsoDate | null | undefined): Promise<void> {
    const s = this.settings();
    const changes: Changes = { [s.startKey]: start };
    if (entry.sometime) changes[s.sometimeKey] = null;
    if (end !== undefined) changes[entry.endKey] = this.endValue(entry.kind, start, end);
    await this.apply(entry.path, changes);
  }

  async setSometime(entry: Entry, month: string): Promise<void> {
    const s = this.settings();
    await this.apply(entry.path, {
      [s.startKey]: entry.kind === "project" ? "" : null,
      [entry.endKey]: entry.kind === "project" ? "" : null,
      [s.sometimeKey]: month,
    });
  }

  async undo(): Promise<void> {
    const last = this.undoStack.pop();
    if (!last) {
      new Notice("Nothing to undo.");
      return;
    }
    if (this.app.vault.getAbstractFileByPath(last.file.path) !== last.file) {
      new Notice(`${last.file.basename} no longer exists.`);
      return;
    }
    const archived = inFolder(last.file.path, this.settings().archiveFolder);
    if (last.from) {
      if (this.app.vault.getAbstractFileByPath(last.from)) {
        this.undoStack.push(last);
        new Notice(`There is another note at ${last.from}.`);
        return;
      }
      await this.ensureFolder(last.from.split("/").slice(0, -1).join("/") || "/");
      await this.app.fileManager.renameFile(last.file, last.from);
    }
    await this.app.vault.process(last.file, (text) => setProperties(text, last.before));
    new Notice(archived ? `${last.file.basename} is back from the archive.` : `Restored the dates of ${last.file.basename}.`);
  }

  async create(draft: Draft): Promise<TFile> {
    const s = this.settings();
    const project = draft.kind === "project";
    const year = (draft.start ?? draft.sometime)?.slice(0, 4);
    const folder = normalizePath(project ? s.projectFolder : s.eventYears && year ? `${s.eventFolder}/${year}` : s.eventFolder);
    await this.ensureFolder(folder);
    const name = this.freeName(folder, (project ? s.projectPrefix : "") + safeName(draft.title), draft);
    const file = await this.fromTemplate(project ? s.projectTemplate : s.eventTemplate, folder, name, draft.title);

    await this.app.vault.process(file, (text) => {
      const has = readRaw(text);
      const endKey = project ? s.projectEndKey : s.eventEndKey;
      const changes: Changes = { type: draft.kind };
      if (draft.start) {
        changes[s.startKey] = draft.start;
        changes[endKey] = this.endValue(draft.kind, draft.start, draft.end);
        changes[s.sometimeKey] = null;
      } else {
        // A template may fill in a start date; a "sometime" entry must not have one.
        changes[s.startKey] = has.has(s.startKey) ? "" : null;
        changes[endKey] = has.has(endKey) ? "" : null;
        changes[s.sometimeKey] = draft.sometime;
      }
      if (draft.category) changes[s.categoryKeys[0] ?? "category"] = yamlText(draft.category);
      if (!project) return setProperties(text, changes);
      if (draft.status) changes[s.statusKey] = yamlText(draft.status);
      if (draft.area) changes[s.areaKey] = areaLink(draft.area);
      const next = setProperties(text, changes);
      return draft.goal ? editBody(next, (body) => writeGoal(body, draft.goal)) : next;
    });
    return file;
  }

  /** Moves an event to the projects folder and adds what the project template has and the note lacks. */
  async turnIntoProject(entry: Entry): Promise<void> {
    const s = this.settings();
    const file = this.file(entry.path);
    if (!file) return;
    const folder = normalizePath(s.projectFolder);
    await this.ensureFolder(folder);
    const name = this.freeName(folder, s.projectPrefix + entry.title);
    await this.app.fileManager.renameFile(file, `${folder}/${name}.md`);

    const template = this.file(s.projectTemplate);
    const templateText = template ? fillPlaceholders(await this.app.vault.cachedRead(template), entry.title) : "";
    await this.app.vault.process(file, (text) => {
      const has = readRaw(text);
      const changes: Changes = {};
      for (const [key, raw] of readRaw(templateText)) if (!has.has(key)) changes[key] = raw;
      changes["type"] = "project";
      changes[s.sometimeKey] = entry.sometime;
      if (entry.start) changes[s.startKey] = entry.start;
      else if (changes[s.startKey] !== undefined) changes[s.startKey] = "";
      if (!entry.badEnd) {
        changes[s.eventEndKey] = null;
        changes[s.projectEndKey] = entry.end ?? "";
      }
      const body = bodyOf(templateText).trim();
      return setProperties(text, changes).trimEnd() + (body ? `\n\n${body}\n` : "\n");
    });
    if (templateText.includes("<%")) await this.templater()?.templater.overwrite_file_commands(file);
    new Notice(`${entry.title} is now a project.`);
  }

  /** Changes properties and text in one step. Undo restores the dates only. `old` receives the earlier values. */
  async edit(file: TFile, changes: Changes, body: (text: string) => string, old: Changes = {}): Promise<void> {
    // Text typed in an open editor may not be on disk yet.
    for (const leaf of this.app.workspace.getLeavesOfType("markdown"))
      if (leaf.view instanceof MarkdownView && leaf.view.file === file) await leaf.view.save();
    const s = this.settings();
    const dates = [s.startKey, s.projectEndKey, s.sometimeKey].filter((k) => k in changes);
    let before: Changes = {};
    await this.app.vault.process(file, (text) => {
      const raw = readRaw(text);
      before = Object.fromEntries(dates.map((key) => [key, raw.get(key) ?? null]));
      for (const key of Object.keys(changes)) old[key] = raw.get(key) ?? null;
      return editBody(setProperties(text, changes), body);
    });
    if (dates.length) this.undoStack.push({ file, before });
  }

  /** Returns false when the archive already has a note with this name. */
  async archive(file: TFile): Promise<boolean> {
    const folder = normalizePath(this.settings().archiveFolder);
    await this.ensureFolder(folder);
    const path = `${folder}/${file.name}`;
    if (this.app.vault.getAbstractFileByPath(path)) return false;
    await this.app.fileManager.renameFile(file, path);
    return true;
  }

  /** Moves an entry to the archive. A project also gets the status for done. */
  async archiveEntry(entry: Entry): Promise<void> {
    const s = this.settings();
    const file = this.file(entry.path);
    if (!file) return;
    const from = file.path;
    if (!(await this.archive(file))) {
      new Notice(`${s.archiveFolder} already has a note called ${file.basename}.`);
      return;
    }
    const before: Changes = {};
    const done = s.statuses.find((x) => x.role === "done");
    if (entry.kind === "project" && done) {
      await this.edit(file, { [s.statusKey]: yamlText(done.name) }, (body) => body, before);
    }
    this.undoStack.push({ file, before, from });
    new Notice(`${entry.title} is archived. Undo brings it back.`);
  }

  /** Uses the trash chosen in Obsidian's settings. */
  async remove(entry: Entry): Promise<void> {
    const file = this.file(entry.path);
    if (file) await this.app.fileManager.trashFile(file);
  }

  /** Names of the notes that link to this one. */
  linksTo(path: string): string[] {
    return Object.entries(this.app.metadataCache.resolvedLinks)
      .filter(([from, to]) => from !== path && to[path])
      .map(([from]) => from.replace(/^.*\//, "").replace(/\.md$/, ""));
  }

  private endValue(kind: Kind, start: IsoDate, end: IsoDate | null): string | null {
    if (kind === "project") return end ?? "";
    return end && end !== start ? end : null;
  }

  /** Moves an event that is in a year folder to the folder of its new year. Returns where it was. */
  private async followYear(file: TFile, year: string): Promise<string | undefined> {
    const s = this.settings();
    const from = file.path;
    const root = normalizePath(s.eventFolder);
    const now = from.startsWith(`${root}/`) ? /^(\d{4})\/[^/]+$/.exec(from.slice(root.length + 1))?.[1] : undefined;
    if (!s.eventYears || !now || now === year) return undefined;
    const to = `${root}/${year}/${file.name}`;
    if (this.app.vault.getAbstractFileByPath(to)) {
      new Notice(`The dates are changed, but ${root}/${year} already has a note called ${file.basename}.`);
      return undefined;
    }
    await this.ensureFolder(`${root}/${year}`);
    await this.app.fileManager.renameFile(file, to);
    return from;
  }

  private async apply(path: string, changes: Changes): Promise<void> {
    const s = this.settings();
    const file = this.file(path);
    if (!file) return;
    let before: Changes = {};
    await this.app.vault.process(file, (text) => {
      const raw = readRaw(text);
      before = Object.fromEntries(Object.keys(changes).map((key) => [key, raw.get(key) ?? null]));
      return setProperties(text, changes);
    });
    const date = changes[s.startKey] || changes[s.sometimeKey];
    const from = date ? await this.followYear(file, date.slice(0, 4)) : undefined;
    this.undoStack.push({ file, before, ...(from && { from }) });
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
  }

  private async fromTemplate(path: string, folder: string, name: string, title: string): Promise<TFile> {
    const template = this.file(path);
    if (path && !template) new Notice(`Template not found: ${path}`);
    const text = template ? await this.app.vault.cachedRead(template) : "";
    if (template && text.includes("<%")) {
      const made = await this.templater()?.templater.create_new_note_from_template(template, folder, name, false);
      if (made) return made;
    }
    return this.app.vault.create(`${folder}/${name}.md`, fillPlaceholders(text, title));
  }

  private templater(): Templater | undefined {
    // Templater has no public API for this, so it may be missing or change.
    const { plugins } = this.app as unknown as { plugins?: { plugins: Record<string, unknown> } };
    return plugins?.plugins["templater-obsidian"] as Templater | undefined;
  }

  private file(path: string): TFile | null {
    const file = path ? this.app.vault.getAbstractFileByPath(normalizePath(path)) : null;
    return file instanceof TFile ? file : null;
  }

  private async ensureFolder(folder: string): Promise<void> {
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
  }

  private freeName(folder: string, name: string, draft?: Draft): string {
    // An event in another year folder counts too, so links and the archive never see two notes with one name.
    const events = this.app.vault.getAbstractFileByPath(normalizePath(this.settings().eventFolder));
    const folders = [folder];
    if (draft?.kind === "event" && events instanceof TFolder)
      folders.push(events.path, ...events.children.filter((f) => /^\d{4}$/.test(f.name)).map((f) => f.path));
    const taken = (n: string) => folders.some((f) => this.app.vault.getAbstractFileByPath(`${f}/${n}.md`) !== null);
    if (!taken(name)) return name;
    const year = (draft?.start ?? draft?.sometime)?.slice(0, 4);
    const base = year && !name.endsWith(year) ? `${name} ${year}` : name;
    if (!taken(base)) return base;
    let n = 2;
    while (taken(`${base} (${n})`)) n++;
    return `${base} (${n})`;
  }
}

export const areaLink = (name: string): string => JSON.stringify(`[[${name}]]`);

export const safeName = (title: string): string =>
  title.replace(/\s*:\s*/g, " - ").replace(/[\\/]/g, "-").replace(/[*?"<>|#^[\]]/g, "").replace(/\s+/g, " ").replace(/^\.+/, "").trim();

/** The placeholders of Obsidian's own templates. */
function fillPlaceholders(text: string, title: string): string {
  return text
    .replace(/\{\{title\}\}/gi, () => title)
    .replace(/\{\{date(?::([^}]+))?\}\}/gi, (_, f?: string) => moment().format(f ?? "YYYY-MM-DD"))
    .replace(/\{\{time(?::([^}]+))?\}\}/gi, (_, f?: string) => moment().format(f ?? "HH:mm"));
}
