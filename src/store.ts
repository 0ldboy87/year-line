import { getAllTags, TFile, type Plugin } from "obsidian";
import type { Settings } from "./config.ts";
import { readEntry, type Entry, type Issue } from "./entry.ts";

/** Keeps the entries of the vault up to date and tells the views when they change. */
export class Store {
  private readonly notes = new Map<string, { entry: Entry | null; issues: Issue[] }>();
  private readonly pending = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private timer: number | null = null;
  private readonly plugin: Plugin;
  private readonly settings: () => Settings;

  constructor(plugin: Plugin, settings: () => Settings) {
    this.plugin = plugin;
    this.settings = settings;
  }

  start(): void {
    const { vault, metadataCache, workspace } = this.plugin.app;
    const { plugin } = this;
    plugin.registerEvent(metadataCache.on("changed", (file) => this.touch(file.path)));
    plugin.registerEvent(vault.on("delete", (file) => this.touch(file.path)));
    plugin.registerEvent(vault.on("rename", (file, oldPath) => {
      this.touch(oldPath);
      this.touch(file.path);
    }));
    plugin.register(() => { if (this.timer !== null) window.clearTimeout(this.timer); });
    workspace.onLayoutReady(() => this.rebuild());
  }

  rebuild(): void {
    this.notes.clear();
    for (const file of this.plugin.app.vault.getMarkdownFiles()) this.read(file.path);
    this.changed();
  }

  get entries(): Entry[] {
    return [...this.notes.values()].flatMap((n) => (n.entry ? [n.entry] : []));
  }

  /** Every note the calendar uses, also those with date problems. */
  get paths(): string[] {
    return [...this.notes.keys()];
  }

  get issues(): Issue[] {
    return [...this.notes.values()].flatMap((n) => n.issues);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Notes are read when the timer fires, so the order of Obsidian's events does not matter. */
  private touch(path: string): void {
    this.pending.add(path);
    this.changed();
  }

  private read(path: string): void {
    const { vault, metadataCache } = this.plugin.app;
    this.notes.delete(path);
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") return;
    const cache = metadataCache.getFileCache(file);
    const result = readEntry({
      path,
      basename: file.basename,
      frontmatter: cache?.frontmatter,
      tags: (cache && getAllTags(cache)?.map((t) => t.replace(/^#+/, ""))) ?? [],
    }, this.settings());
    if (result.entry || result.issues.length) this.notes.set(path, result);
  }

  private changed(): void {
    if (this.timer !== null) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      for (const path of this.pending) this.read(path);
      this.pending.clear();
      for (const listener of this.listeners) listener();
    }, 30);
  }
}
