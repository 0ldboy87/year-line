import { Plugin } from "obsidian";
import { DEFAULTS, type Settings } from "./config.ts";
import { isProject, ProjectModal } from "./projectModal.ts";
import { YearLineSettingTab } from "./settings.ts";
import { Store } from "./store.ts";
import { VIEW_TYPE, YearView } from "./view.ts";
import { Writer } from "./writer.ts";

export default class YearLinePlugin extends Plugin {
  settings!: Settings;
  store!: Store;
  writer!: Writer;
  private saveTimer: number | null = null;

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.store = new Store(this, () => this.settings);
    this.writer = new Writer(this.app, () => this.settings);
    this.store.start();

    this.registerView(VIEW_TYPE, (leaf) => new YearView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "Year Line", defaultMod: false });
    this.addSettingTab(new YearLineSettingTab(this));
    this.addRibbonIcon("calendar-range", "Open year calendar", () => void this.openView());
    this.addCommand({ id: "open", name: "Open year calendar", callback: () => void this.openView() });
    this.addCommand({
      id: "add", name: "Add to calendar",
      callback: () => void this.openView().then((view) => view.addToday()),
    });
    this.addCommand({
      id: "edit-project", name: "Edit project",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !isProject(this.app, file)) return false;
        if (!checking) new ProjectModal(this, file).open();
        return true;
      },
    });
    this.addCommand({ id: "undo", name: "Undo last date change", callback: () => void this.writer.undo() });
  }

  override onunload(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.settings);
    }
  }

  override async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
    this.store.rebuild();
  }

  /** Waits for a pause in typing, then saves and reads the vault again. */
  saveSoon(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.settings);
      this.store.rebuild();
    }, 400);
  }

  private async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null;
    this.settings = { ...structuredClone(DEFAULTS), ...saved };
  }

  private async openView(): Promise<YearView> {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
    return leaf.view as YearView;
  }
}
