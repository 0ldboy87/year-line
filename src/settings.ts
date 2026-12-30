import { PluginSettingTab, Setting } from "obsidian";
import { CategoryModal, removeCategory, StatusModal, toList } from "./categories.ts";
import { DEFAULTS, type OpenIn, type Settings } from "./config.ts";
import type YearLinePlugin from "./main.ts";

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];
type TextKey = Exclude<KeysOf<string>, "openIn">;

export class YearLineSettingTab extends PluginSettingTab {
  private readonly plugin: YearLinePlugin;

  constructor(plugin: YearLinePlugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }

  override display(): void {
    const el = this.containerEl;
    el.empty();

    new Setting(el).setName("Categories").setHeading();
    el.createEl("p", {
      cls: "setting-item-description",
      text: "A note belongs to the category it names in its properties. Otherwise the first category with a matching folder or tag is used. Separate several with commas.",
    });
    this.categories(el);

    new Setting(el).setName("Project status").setHeading();
    this.statuses(el);

    new Setting(el).setName("Open notes").setDesc("Where a click on the calendar opens a note. Ctrl or Cmd click always opens a tab next to the calendar.").addDropdown((d) =>
      d.addOptions({ split: "In a pane on the right", tab: "In a new tab", same: "In place of the calendar" })
        .setValue(this.plugin.settings.openIn).onChange((v) => {
          this.plugin.settings.openIn = v as OpenIn;
          this.plugin.saveSoon();
        }));

    new Setting(el).setName("New notes").setHeading();
    this.text(el, "eventFolder", "Event folder");
    new Setting(el).setName("Sort events by year").setDesc("Keeps events in a folder per year, such as 2027, inside the event folder.").addToggle((t) =>
      t.setValue(this.plugin.settings.eventYears).onChange((v) => {
        this.plugin.settings.eventYears = v;
        this.plugin.saveSoon();
      }));
    this.text(el, "eventTemplate", "Event template", "Path to a note. Leave empty for just the properties.");
    this.text(el, "projectFolder", "Project folder");
    this.text(el, "projectTemplate", "Project template");
    this.text(el, "projectPrefix", "Project name prefix", "Added to new file names and left out on the calendar.", false);

    this.text(el, "areaFolder", "Area folder", "Notes here can be chosen as a project's area.");
    this.text(el, "areaPrefix", "Area name prefix", "Left out in lists and when matching categories.", false);
    this.text(el, "archiveFolder", "Archive folder", "Finished projects can move here.");

    new Setting(el).setName("Properties").setHeading();
    this.text(el, "startKey", "Start");
    this.text(el, "eventEndKey", "End of an event");
    this.text(el, "projectEndKey", "End of a project");
    this.text(el, "sometimeKey", "Month without a day", "Holds a month, like 2027-05.");
    this.text(el, "statusKey", "Project status");
    this.text(el, "areaKey", "Project area");
    this.list(el, "categoryKeys", "Category", "The first is used for new notes; all of them are read.");

    new Setting(el).setName("Which notes to show").setHeading()
      .setDesc("Notes with type project or event, and notes without a type that are tagged #project.");
    this.list(el, "includeFolders", "Only these folders", "Leave empty to use the whole vault.");
    this.list(el, "excludeFolders", "Never these folders");
    this.list(el, "dimFolders", "Dimmed folders", "Shown, but faded.");
  }

  private text(el: HTMLElement, key: TextKey, name: string, desc = "", trim = true): void {
    new Setting(el).setName(name).setDesc(desc).addText((t) =>
      t.setPlaceholder(DEFAULTS[key]).setValue(this.plugin.settings[key]).onChange((v) => {
        const value = trim ? v.trim() : v;
        // Without these the plugin could not read or write anything.
        const required = key.endsWith("Key") || key.endsWith("Folder");
        this.plugin.settings[key] = value || (required ? DEFAULTS[key] : "");
        this.plugin.saveSoon();
      }));
  }

  private list(el: HTMLElement, key: KeysOf<string[]>, name: string, desc = ""): void {
    new Setting(el).setName(name).setDesc(desc).addText((t) =>
      t.setPlaceholder(DEFAULTS[key].join(", ")).setValue(this.plugin.settings[key].join(", ")).onChange((v) => {
        const values = toList(v);
        (this.plugin.settings[key] as string[]) = key === "categoryKeys" && !values.length ? [...DEFAULTS[key]] : values;
        this.plugin.saveSoon();
      }));
  }

  private statuses(el: HTMLElement): void {
    const { plugin } = this;
    const { statuses } = plugin.settings;
    const refresh = () => this.display();
    for (const status of statuses) {
      const row = new Setting(el).setName(status.name).setDesc(status.description);
      row.addExtraButton((b) => b.setIcon("pencil").setTooltip(`Edit ${status.name}`).onClick(() => new StatusModal(plugin, status, refresh).open()));
      if (statuses.length > 1)
        row.addExtraButton((b) => b.setIcon("trash-2").setTooltip(`Remove ${status.name}`).onClick(() => {
          statuses.remove(status);
          plugin.saveSoon();
          refresh();
        }));
    }
    new Setting(el).addButton((b) => b.setButtonText("Add status").onClick(() => new StatusModal(plugin, null, refresh).open()));
  }

  private categories(el: HTMLElement): void {
    const { plugin } = this;
    const refresh = () => this.display();
    for (const c of plugin.settings.categories) {
      const rules = [...c.folders, ...c.tags.map((t) => `#${t.replace(/^#/, "")}`)].join(", ");
      const row = new Setting(el).setName(c.name).setDesc(rules);
      const marker = createDiv({ cls: `year-line-marker is-${c.shape}` });
      marker.style.setProperty("--yl-color", c.color);
      row.nameEl.addClass("year-line-category-name");
      row.nameEl.prepend(marker);
      row.addExtraButton((b) => b.setIcon("pencil").setTooltip(`Edit ${c.name}`).onClick(() => new CategoryModal(plugin, c, refresh).open()));
      row.addExtraButton((b) => b.setIcon("trash-2").setTooltip(`Remove ${c.name}`).onClick(() => {
        removeCategory(plugin, c);
        refresh();
      }));
    }
    new Setting(el).addButton((b) => b.setButtonText("Add category").onClick(() => new CategoryModal(plugin, null, refresh).open()));
  }
}
