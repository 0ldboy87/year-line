import { Modal, Notice, Setting, TFile } from "obsidian";
import type { Category, Shape, Status, StatusRole } from "./config.ts";
import { namesCategory, same } from "./entry.ts";
import { renameValue } from "./frontmatter.ts";
import type YearLinePlugin from "./main.ts";
import { FormModal } from "./modals.ts";
import { isProject } from "./projectModal.ts";

const COLORS = ["#4c6ef5", "#e8622c", "#17a06a", "#b04ad8", "#d6a100", "#0f9bb3", "#d6336c", "#7a6a58"];

export const toList = (value: string): string[] => value.split(",").map((v) => v.trim()).filter(Boolean);

/** Adds a category, or edits `existing`. */
export class CategoryModal extends FormModal {
  private readonly plugin: YearLinePlugin;
  private readonly existing: Category | null;
  private readonly done: () => void;

  constructor(plugin: YearLinePlugin, existing: Category | null, done: () => void = () => {}) {
    super(plugin.app);
    this.plugin = plugin;
    this.existing = existing;
    this.done = done;
  }

  override onOpen(): void {
    const { categories } = this.plugin.settings;
    const { existing, contentEl } = this;
    const unused = COLORS.find((c) => !categories.some((x) => x.color.toLowerCase() === c));
    const draft: Category = existing
      ? structuredClone(existing)
      : { name: "", color: unused ?? COLORS[categories.length % COLORS.length]!, shape: "circle", folders: [], tags: [] };

    this.setTitle(existing ? "Edit category" : "Add category");
    new Setting(contentEl).setName("Name").addText((t) => {
      t.setValue(draft.name).onChange((v) => (draft.name = v.trim()));
      window.setTimeout(() => t.inputEl.focus());
    });
    new Setting(contentEl).setName("Color").addColorPicker((p) => p.setValue(draft.color).onChange((v) => (draft.color = v)));
    new Setting(contentEl).setName("Marker").addDropdown((d) =>
      d.addOptions({ circle: "Circle", square: "Square", triangle: "Triangle", diamond: "Diamond" })
        .setValue(draft.shape).onChange((v) => (draft.shape = v as Shape)));
    new Setting(contentEl).setName("Folders").setDesc("Optional. Notes in these folders belong here. Separate with commas.").addText((t) =>
      t.setValue(draft.folders.join(", ")).onChange((v) => (draft.folders = toList(v))));
    new Setting(contentEl).setName("Tags").setDesc("Optional. Notes with these tags belong here.").addText((t) =>
      t.setPlaceholder("#running").setValue(draft.tags.join(", ")).onChange((v) => (draft.tags = toList(v))));

    this.footer(existing ? "Save" : "Add", async () => {
      if (!draft.name) return this.fail("Give it a name."), false;
      if (categories.some((c) => c !== existing && same(c.name, draft.name)))
        return this.fail(`There is already a category called ${draft.name}.`), false;
      if (!existing) {
        categories.push(draft);
        this.finish();
        return true;
      }
      // Names match regardless of case, so only a real rename affects notes.
      const usage = same(existing.name, draft.name) ? { plain: [], linked: 0 } : await findUsage(this.plugin, this.plugin.settings.categoryKeys, existing.name, this.plugin.store.paths);
      if (usage.plain.length || usage.linked)
        new RenameModal(this.plugin, this.plugin.settings.categoryKeys, existing.name, draft.name, usage, () => this.apply(existing, draft)).open();
      else this.apply(existing, draft);
      return true;
    }, false);
  }

  private apply(existing: Category, draft: Category): void {
    const { settings } = this.plugin;
    settings.hiddenCategories = settings.hiddenCategories.map((n) => (n === existing.name ? draft.name : n));
    Object.assign(existing, draft);
    this.finish();
  }

  private finish(): void {
    this.plugin.saveSoon();
    this.done();
  }
}

async function findUsage(plugin: YearLinePlugin, keys: string[], name: string, paths: string[]): Promise<Usage> {
  const { app } = plugin;
  const plain: TFile[] = [];
  let linked = 0;
  for (const path of paths) {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) continue;
    if (!namesCategory(app.metadataCache.getFileCache(file)?.frontmatter, keys, name)) continue;
    const text = await app.vault.cachedRead(file);
    if (renameValue(text, keys, name, `${name} `) !== text) plain.push(file);
    else linked++;
  }
  return { plain, linked };
}

interface Usage {
  plain: TFile[];
  /** Notes that name the category through a link, which a rename would break. */
  linked: number;
}

const notes = (n: number) => (n === 1 ? "1 note" : `${n} notes`);

/** Closing it without choosing cancels the rename. */
class RenameModal extends Modal {
  private readonly plugin: YearLinePlugin;
  private readonly keys: string[];
  private readonly from: string;
  private readonly to: string;
  private readonly usage: Usage;
  private readonly apply: () => void;

  constructor(plugin: YearLinePlugin, keys: string[], from: string, to: string, usage: Usage, apply: () => void) {
    super(plugin.app);
    this.plugin = plugin;
    this.keys = keys;
    this.from = from;
    this.to = to;
    this.usage = usage;
    this.apply = apply;
  }

  override onOpen(): void {
    const { from, to, contentEl, usage: { plain, linked } } = this;
    this.setTitle(`Rename ${from} to ${to}?`);
    if (plain.length) {
      contentEl.createEl("p", { text: `${notes(plain.length)} use${plain.length === 1 ? "s" : ""} ${from}. Update ${plain.length === 1 ? "it" : "them"} too?` });
      const list = contentEl.createEl("ul");
      for (const file of plain.slice(0, 8)) list.createEl("li", { text: file.basename });
      if (plain.length > 8) list.createEl("li", { text: `and ${plain.length - 8} more` });
    }
    if (linked)
      contentEl.createEl("p", { text: `${notes(linked)} use${linked === 1 ? "s" : ""} a link or path to ${from}. Those stay as they are and will no longer match by name.` });

    const buttons = new Setting(contentEl);
    buttons.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
    buttons.addButton((b) => {
      b.setButtonText(plain.length ? "Only rename here" : "Rename").onClick(() => {
        this.apply();
        this.close();
      });
      if (!plain.length) b.setCta();
    });
    if (plain.length)
      buttons.addButton((b) => b.setButtonText(`Update ${notes(plain.length)}`).setCta().onClick(() => {
        this.close();
        void this.update();
      }));
  }

  private async update(): Promise<void> {
    const { app } = this.plugin;
    const failed: string[] = [];
    for (const file of this.usage.plain)
      try {
        await app.vault.process(file, (text) => renameValue(text, this.keys, this.from, this.to));
      } catch {
        failed.push(file.basename);
      }
    this.apply();
    new Notice(failed.length ? `Could not update: ${failed.join(", ")}` : `Updated ${notes(this.usage.plain.length)}.`);
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

export function removeCategory(plugin: YearLinePlugin, category: Category): void {
  const { settings } = plugin;
  settings.categories = settings.categories.filter((c) => c !== category);
  settings.hiddenCategories = settings.hiddenCategories.filter((n) => n !== category.name);
  plugin.saveSoon();
}

export class StatusModal extends FormModal {
  private readonly plugin: YearLinePlugin;
  private readonly existing: Status | null;
  private readonly done: () => void;

  constructor(plugin: YearLinePlugin, existing: Status | null, done: () => void) {
    super(plugin.app);
    this.plugin = plugin;
    this.existing = existing;
    this.done = done;
  }

  override onOpen(): void {
    const { plugin, existing, contentEl } = this;
    const { statuses, statusKey } = plugin.settings;
    const draft: Status = existing ? { ...existing } : { name: "", description: "", role: "active" };
    this.setTitle(existing ? "Edit status" : "Add status");
    new Setting(contentEl).setName("Name").addText((t) => {
      t.setValue(draft.name).onChange((v) => (draft.name = v.trim()));
      window.setTimeout(() => t.inputEl.focus());
    });
    new Setting(contentEl).setName("Meaning").setDesc("Shown when you choose it.").addText((t) =>
      t.setValue(draft.description).onChange((v) => (draft.description = v.trim())));
    new Setting(contentEl).setName("Works like").setDesc("Active asks for a start and a goal, paused for a reason, done for an outcome.").addDropdown((d) =>
      d.addOptions({ idea: "Idea", active: "Active", paused: "Paused", done: "Done" })
        .setValue(draft.role).onChange((v) => (draft.role = v as StatusRole)));

    this.footer(existing ? "Save" : "Add", async () => {
      if (!draft.name) return this.fail("Give it a name."), false;
      if (statuses.some((x) => x !== existing && same(x.name, draft.name)))
        return this.fail(`There is already a status called ${draft.name}.`), false;
      const apply = () => {
        if (existing) Object.assign(existing, draft);
        else statuses.push(draft);
        plugin.saveSoon();
        this.done();
      };
      const paths = plugin.app.vault.getMarkdownFiles().filter((f) => isProject(plugin.app, f)).map((f) => f.path);
      const usage = existing && !same(existing.name, draft.name) ? await findUsage(plugin, [statusKey], existing.name, paths) : null;
      if (existing && usage && (usage.plain.length || usage.linked))
        new RenameModal(plugin, [statusKey], existing.name, draft.name, usage, apply).open();
      else apply();
      return true;
    }, false);
  }
}
