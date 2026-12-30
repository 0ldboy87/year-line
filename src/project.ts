/** Reading and changing the text of a project note. No Obsidian here, so it can be tested alone. */
import type { Status, StatusRole } from "./config.ts";

/** Words people use for a status that is not in the list. */
const SYNONYMS: Record<StatusRole, string[]> = {
  idea: ["planned", "someday", "maybe", "todo", "backlog"],
  active: ["in progress", "in-progress", "doing", "started", "ongoing"],
  paused: ["on hold", "on-hold", "waiting", "blocked", "stalled"],
  done: ["complete", "finished", "closed", "cancelled", "canceled", "dropped"],
};

export const findStatus = (statuses: Status[], raw: string): Status | undefined =>
  statuses.find((s) => s.name.toLowerCase() === raw.trim().toLowerCase());

/** The closest known status, also for values like "on hold (no time now)". */
export function guessStatus(statuses: Status[], raw: string): Status | undefined {
  const text = raw.trim().toLowerCase();
  const byName = statuses.find((s) => s.name && text.startsWith(s.name.toLowerCase()));
  if (byName) return byName;
  const role = (Object.keys(SYNONYMS) as StatusRole[]).find((r) => SYNONYMS[r].some((w) => text.startsWith(w)));
  return statuses.find((s) => s.role === role);
}

const GOAL = [/^(\*\*Done when:\*\*)[ \t]*(.*)$/m, /^(#{1,6}[^\n]*\bMain Goal:)[ \t]*(.*)$/im];

export function readGoal(body: string): string {
  for (const pattern of GOAL) {
    const text = pattern.exec(body)?.[2]?.trim();
    if (text && !/^\{\{.*\}\}$/.test(text)) return text;
  }
  return "";
}

export function writeGoal(body: string, goal: string): string {
  for (const pattern of GOAL) if (pattern.test(body)) return body.replace(pattern, (_, lead: string) => `${lead} ${goal}`.trimEnd());
  const line = `**Done when:** ${goal}`;
  const title = /^# .*$/m.exec(body);
  if (!title) return `${line}\n\n${body}`;
  const end = title.index + title[0].length;
  return `${body.slice(0, end)}\n\n${line}${body.slice(end)}`;
}

/** Adds text at the end of the first section whose heading matches, or in a new section at the end. */
export function addToSection(body: string, heading: RegExp, fallback: string, text: string): string {
  const lines = body.split("\n");
  let fence = false;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i]!)) fence = !fence;
    const m = fence ? null : /^(#{1,6})\s+(.*)$/.exec(lines[i]!);
    if (!m) continue;
    if (start < 0) {
      if (heading.test(m[2]!)) [start, level] = [i, m[1]!.length];
    } else if (m[1]!.length <= level) {
      end = i;
      break;
    }
  }
  if (start < 0) return `${body.trimEnd()}\n\n## ${fallback}\n${text}\n`;
  let last = end;
  while (last > start + 1 && !lines[last - 1]!.trim()) last--;
  return [...lines.slice(0, last), text, ...(end === lines.length ? [""] : ["", ...lines.slice(end)])].join("\n");
}

export const addLog = (body: string, date: string, text: string): string =>
  addToSection(body, /\b(log|progress)\b/i, "Log", `- ${date}: ${text}`);

export const addOutcome = (body: string, text: string): string => addToSection(body, /\boutcome\b/i, "Outcome", text);
