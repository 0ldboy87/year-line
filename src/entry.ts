import type { Kind, Settings } from "./config.ts";
import { findStatus } from "./project.ts";
import { parseDay, parseMonth, type IsoDate } from "./dates.ts";

export interface Entry {
  path: string;
  title: string;
  kind: Kind;
  /** Category name, or "" when none matches. */
  category: string;
  dimmed: boolean;
  /** An active project outside the dimmed folders. */
  active: boolean;
  /** Missing only for "sometime" entries. */
  start: IsoDate | null;
  /** Same as start for a single day. Missing for a project without an end. */
  end: IsoDate | null;
  /** YYYY-MM, only when there is no start. */
  sometime: string | null;
  /** Property that holds, or would hold, the end. */
  endKey: string;
  /** The end property has a value that cannot be used. */
  badEnd: boolean;
}

export interface Issue {
  path: string;
  message: string;
  /** The project form can fix it. */
  project?: boolean;
}

export interface NoteInfo {
  path: string;
  basename: string;
  frontmatter: Record<string, unknown> | undefined;
  /** Without the leading #. */
  tags: string[];
}

export const inFolder = (path: string, folder: string): boolean => {
  const clean = folder.replace(/^\/+|\/+$/g, "");
  return clean !== "" && path.startsWith(`${clean}/`);
};

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const hasTag = (tags: string[], tag: string) => {
  const want = tag.replace(/^#/, "").toLowerCase();
  return tags.some((t) => t.toLowerCase() === want || t.toLowerCase().startsWith(`${want}/`));
};

function listOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value])
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map((v) => String(v).replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, "$1").replace(/^.*\//, "").trim())
    .filter(Boolean);
}

export const namesCategory = (frontmatter: Record<string, unknown> | undefined, keys: string[], name: string): boolean =>
  keys.some((key) => listOf(frontmatter?.[key]).some((v) => same(v, name)));

/** Only notes that say they are a project or an event count, so other notes with dates stay out. */
export function kindOf(frontmatter: Record<string, unknown> | undefined, tags: string[]): Kind | null {
  const type = listOf(frontmatter?.["type"])[0];
  if (type) return same(type, "project") ? "project" : same(type, "event") ? "event" : null;
  return tags.some((t) => same(t, "project")) ? "project" : null;
}

function categoryOf(note: NoteInfo, { categories, categoryKeys, areaPrefix }: Settings): string {
  for (const key of categoryKeys)
    for (const value of listOf(note.frontmatter?.[key])) {
      const short = areaPrefix && value.startsWith(areaPrefix) ? value.slice(areaPrefix.length) : value;
      const hit = categories.find((c) => same(c.name, value) || same(c.name, short));
      if (hit) return hit.name;
    }
  return (
    categories.find(
      (c) => c.folders.some((f) => inFolder(note.path, f)) || c.tags.some((t) => hasTag(note.tags, t)),
    )?.name ?? ""
  );
}

export function readEntry(note: NoteInfo, s: Settings): { entry: Entry | null; issues: Issue[] } {
  const none = { entry: null, issues: [] };
  const fm = note.frontmatter;
  if (!fm) return none;
  if (s.includeFolders.length && !s.includeFolders.some((f) => inFolder(note.path, f))) return none;
  if (s.excludeFolders.some((f) => inFolder(note.path, f))) return none;

  const issues: Issue[] = [];
  const report = (message: string) => void issues.push({ path: note.path, message });

  const kind = kindOf(fm, note.tags);
  if (!kind) return none;
  // Not listOf: a status is plain text and may contain a slash.
  const rawStatus: unknown = fm[s.statusKey];
  const status = kind === "project" ? String((Array.isArray(rawStatus) ? rawStatus[0] : rawStatus) ?? "").trim() : "";
  if (status && !findStatus(s.statuses, status))
    issues.push({
      path: note.path, project: true,
      message: `${s.statusKey} “${status}” is not one of ${s.statuses.map((x) => x.name).join(", ")}`,
    });
  const title = s.projectPrefix && note.basename.startsWith(s.projectPrefix)
    ? note.basename.slice(s.projectPrefix.length) || note.basename
    : note.basename;

  const endKeys = kind === "project" ? [s.projectEndKey, s.eventEndKey] : [s.eventEndKey, s.projectEndKey];
  const endKey = endKeys.find((k) => parseDay(fm[k]).state !== "empty") ?? endKeys[0]!;
  const start = parseDay(fm[s.startKey]);
  const end = parseDay(fm[endKey]);
  const sometime = parseMonth(fm[s.sometimeKey]);

  const dimmed = s.dimFolders.some((f) => inFolder(note.path, f));
  const base = {
    path: note.path, title, kind, endKey, badEnd: false,
    category: categoryOf(note, s),
    dimmed,
    active: !dimmed && findStatus(s.statuses, status)?.role === "active",
  };

  if (start.state === "invalid") {
    report(`${s.startKey} “${start.raw}” is not a date like 2027-05-14`);
    return { entry: null, issues };
  }
  if (start.state === "empty") {
    if (sometime.state === "ok")
      return { entry: { ...base, start: null, end: null, sometime: sometime.value }, issues };
    if (sometime.state === "invalid") report(`${s.sometimeKey} “${sometime.raw}” is not a month like 2027-05`);
    else if (end.state !== "empty") report(`Has ${endKey} but no ${s.startKey}`);
    return { entry: null, issues };
  }

  let last: IsoDate | null = kind === "project" ? null : start.value;
  let badEnd = false;
  if (end.state === "ok" && end.value >= start.value) last = end.value;
  else if (end.state !== "empty") {
    badEnd = true;
    report(
      end.state === "ok"
        ? `${endKey} ${end.value} is before ${s.startKey} ${start.value}`
        : `${endKey} “${end.raw}” is not a date like 2027-05-14`,
    );
  }
  return { entry: { ...base, badEnd, start: start.value, end: last, sometime: null }, issues };
}
