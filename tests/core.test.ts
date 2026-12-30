import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { DEFAULTS as BUILT_IN, type Settings } from "../src/config.ts";
import { addDays, daysInMonth, diffDays, parseDay, parseMonth } from "../src/dates.ts";
import { readEntry, type Entry } from "../src/entry.ts";
import { addLog, addOutcome, guessStatus, readGoal, writeGoal } from "../src/project.ts";
import { bodyOf, editBody, readRaw, renameValue, setProperties, yamlText } from "../src/frontmatter.ts";
import { fitScale, layoutMonth } from "../src/layout.ts";

const DEFAULTS: Settings = { ...BUILT_IN, ...JSON.parse(readFileSync(new URL("./settings.json", import.meta.url), "utf8")) };

const raw = (path: string, frontmatter: Record<string, unknown>, tags: string[] = []) =>
  readEntry({ path, basename: path.split("/").pop()!.replace(/\.md$/, ""), frontmatter, tags }, DEFAULTS);
const read = (path: string, frontmatter: Record<string, unknown>) => raw(path, { type: "event", ...frontmatter });

test("active needs the active status and a place outside the archive", () => {
  const read = (path: string, status?: string) => readEntry(
    { path, basename: "a", frontmatter: { type: "project", "start-date": "2027-01-01", status }, tags: [] }, DEFAULTS).entry!.active;
  assert.equal(read("Projects/a.md", "Active"), true);
  assert.equal(read("Projects/a.md", "idea"), false);
  assert.equal(read("Projects/a.md"), false);
  assert.equal(read("5_Archive/a.md", "active"), false);
});

test("dates cross months, leap days and clock changes", () => {
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(diffDays("2027-03-27", "2027-03-29"), 2);
  assert.equal(daysInMonth(2027, 2), 28);
});

test("parses days and months", () => {
  assert.deepEqual(parseDay("2027-05-14T10:00"), { state: "ok", value: "2027-05-14" });
  assert.deepEqual(parseDay("[[2027-05-14-Fri]]"), { state: "ok", value: "2027-05-14" });
  assert.equal(parseDay("2027-02-29").state, "invalid");
  assert.equal(parseDay("14-05-2027").state, "invalid");
  assert.equal(parseDay(null).state, "empty");
  assert.deepEqual(parseMonth("2027-05"), { state: "ok", value: "2027-05" });
  assert.equal(parseMonth("2027-13").state, "invalid");
});

test("reads projects and events", () => {
  const sweden = read("2_Projects/Project - Sweden.md", { type: "project", "start-date": "2027-01-10", deadline: "2027-02-20" }).entry!;
  assert.equal(sweden.title, "Sweden");
  assert.equal(sweden.kind, "project");
  assert.equal(sweden.end, "2027-02-20");
  const open = read("2_Projects/Project - X.md", { type: "project", "start-date": "2027-01-10", deadline: null }).entry!;
  assert.equal(open.end, null);
  assert.equal(open.endKey, "deadline");
  const event = read("1_Journal/Events/Dinner.md", { type: "event", "start-date": "2027-01-10" }).entry!;
  assert.equal(event.end, "2027-01-10");
  assert.equal(event.endKey, "end-date");
});

test("archive is dimmed, system folder is left out", () => {
  assert.equal(read("5_Archive/A.md", { "start-date": "2026-01-01" }).entry!.dimmed, true);
  assert.equal(read("99_System/Templates/t.md", { "start-date": "2026-01-01" }).entry, null);
});

test("problems are reported", () => {
  const backwards = read("a.md", { "start-date": "2027-05-10", "end-date": "2027-05-01" });
  assert.equal(backwards.issues.length, 1);
  assert.equal(backwards.entry!.badEnd, true);
  assert.equal(read("a.md", { "start-date": "May 10" }).issues.length, 1);
  assert.equal(read("a.md", { deadline: "2027-05-10" }).issues.length, 1);
  assert.equal(read("a.md", { "start-date": null, deadline: null }).issues.length, 0);
});

test("a named category beats folder and tag rules", () => {
  const s = { ...DEFAULTS, categories: DEFAULTS.categories.map((c) => c.name === "Health" ? { ...c, tags: ["running"] } : c) };
  const note = { path: "a.md", basename: "a", tags: ["running/race"], frontmatter: { type: "event", "start-date": "2027-01-01" } as Record<string, unknown> };
  assert.equal(readEntry(note, s).entry!.category, "Health");
  note.frontmatter["area"] = "[[3_Areas/Area - work]]";
  assert.equal(readEntry(note, s).entry!.category, "Work");
});

test("changing a property leaves everything else untouched", () => {
  const note = '---\ntype: project   # keep\nstart-date: 2026-12-20 # planned\ndeadline:\ntags:\n  - "#project"\n  - a\n---\n# Title\n\n---\nstart-date: body\n';
  const out = setProperties(note, { "start-date": "2027-01-02", deadline: "2027-01-09" });
  assert.equal(out, note.replace("2026-12-20", "2027-01-02").replace("deadline:", "deadline: 2027-01-09"));
  const raw = readRaw(note);
  assert.equal(setProperties(out, { "start-date": raw.get("start-date")!, deadline: raw.get("deadline")! }), note);
});

test("adds and removes properties", () => {
  assert.equal(setProperties("Hi\n", { a: "1" }), "---\na: 1\n---\nHi\n");
  assert.equal(setProperties("---\n---\nHi", { a: "1" }), "---\na: 1\n---\nHi");
  assert.equal(setProperties("---\na:\n  - x\n- y\nb: 2\n---\n", { a: null }), "---\nb: 2\n---\n");
  assert.equal(setProperties("---\r\na: 1\r\n---\r\nHi", { a: "2" }), "---\r\na: 2\r\n---\r\nHi");
  assert.equal(setProperties("Hi", { a: null }), "Hi");
  assert.equal(bodyOf("---\na: 1\n---\n# T\n"), "# T\n");
  assert.equal(yamlText("Side: job"), '"Side: job"');
  assert.equal(yamlText("Work"), "Work");
});

const entry = (path: string, start: string, end: string | null): Entry => ({
  path, title: path, kind: end ? "event" : "project", category: "", dimmed: false, active: false,
  start, end, sometime: null, endKey: "end-date", badEnd: false,
});

test("spans split over months and years", () => {
  const e = entry("a", "2026-12-20", "2027-02-10");
  const at = (y: number, m: number) => layoutMonth([e], y, m, 40, () => 50).bars[0];
  assert.deepEqual([at(2026, 12)!.startsHere, at(2026, 12)!.endsHere], [true, false]);
  assert.deepEqual([at(2027, 1)!.startsHere, at(2027, 1)!.endsHere], [false, false]);
  assert.deepEqual([at(2027, 2)!.startsHere, at(2027, 2)!.endsHere], [false, true]);
  assert.equal(at(2027, 3), undefined);
});

test("overlaps stack, neighbours share a line, late labels flip", () => {
  const run = (es: Entry[]) => layoutMonth(es, 2027, 1, 40, () => 60);
  assert.equal(run([entry("a", "2027-01-01", "2027-01-10"), entry("b", "2027-01-05", "2027-01-05")]).lanes, 2);
  assert.equal(run([entry("a", "2027-01-01", "2027-01-05"), entry("b", "2027-01-10", "2027-01-10")]).lanes, 1);
  assert.equal(run([entry("a", "2027-01-31", "2027-01-31")]).bars[0]!.label, "before");
  assert.ok(run([entry("a", "2027-01-05", null)]).bars[0]!.tail > 0);
});

test("renaming a category touches only that value", () => {
  const run = (yaml: string, to = "Job") => renameValue(`---\n${yaml}\n---\nWork\n`, ["category", "area"], "Work", to).slice(4, -10);
  assert.equal(run("category: Work # main\ntitle: Work"), "category: Job # main\ntitle: Work");
  assert.equal(run('area: "work"'), "area: Job");
  assert.equal(run("category: [Home, Work, Workshop]"), "category: [Home, Job, Workshop]");
  assert.equal(run("category:\n  - Home\n  - Work\nx: 1"), "category:\n  - Home\n  - Job\nx: 1");
  assert.equal(run("category: Work", "A: b"), 'category: "A: b"');
  for (const same of ['area: "[[Work]]"', "area: [[Work]]", "area: 3_Areas/Work", "category: Workshop"]) assert.equal(run(same), same);
});

test("only projects and events are picked up", () => {
  const dated = { "start-date": "2027-01-01" };
  assert.equal(raw("a.md", dated).entry, null);
  assert.equal(raw("a.md", dated, ["project/x"]).entry, null);
  assert.equal(raw("5_Archive/a.md", dated, ["project", "project/x"]).entry!.kind, "project");
  assert.equal(raw("a.md", { ...dated, type: "task" }, ["project"]).entry, null);
});

test("unknown statuses are reported, also without dates", () => {
  assert.equal(raw("a.md", { type: "project", status: "planned" }).issues.length, 1);
  assert.equal(raw("a.md", { type: "project", status: "Active" }).issues.length, 0);
  assert.equal(raw("a.md", { type: "project", status: null }).issues.length, 0);
  assert.equal(raw("a.md", { type: "event", status: "whatever" }).issues.length, 0);
  assert.match(raw("a.md", { type: "project", status: "on hold (no time/energy)" }).issues[0]!.message, /“on hold \(no time\/energy\)”/);
  const guess = (s: string) => guessStatus(DEFAULTS.statuses, s)?.name;
  assert.deepEqual(["on hold (2026-11-01, later)", "planned", "Done!", "??"].map(guess), ["paused", "idea", "done", undefined]);
});

test("the goal is read and written in old and new notes", () => {
  assert.equal(readGoal("### 🏆 Main Goal: Climb 7a\n"), "Climb 7a");
  assert.equal(readGoal("### 🏆 Main Goal: {{main goal}}\n"), "");
  assert.equal(readGoal("**Done when:**\n\n## Notes"), "");
  assert.equal(writeGoal("### 🏆 Main Goal: Old\nx", "New $1"), "### 🏆 Main Goal: New $1\nx");
  assert.equal(writeGoal("# T\n\n**Done when:**\n\n## A", "Yes"), "# T\n\n**Done when:** Yes\n\n## A");
  assert.equal(writeGoal("# T\n\ntext", "Yes"), "# T\n\n**Done when:** Yes\n\ntext");
});

test("log and outcome land in their section", () => {
  const body = "# T\n\n## ✅ Progress\n- a\n\n### Sub\nb\n\n# TODOs:\n```\n## Log\n```\n";
  assert.equal(addLog(body, "2027-01-01", "x"), body.replace("Sub\nb\n", "Sub\nb\n- 2027-01-01: x\n"));
  assert.equal(addLog("```\n## Log\n```\n", "2027-01-01", "x"), "```\n## Log\n```\n\n## Log\n- 2027-01-01: x\n");
  assert.equal(addOutcome("## Outcome\n", "Good"), "## Outcome\nGood\n");
  assert.equal(editBody("---\na: 1\n---\nx", (b) => `${b}y`), "---\na: 1\n---\nxy");
});

test("the year grows to fill large windows and never shrinks below normal", () => {
  const rows = (s: number) => 700 * s;
  assert.deepEqual(fitScale(1400, 700, 1448, rows), { scale: 1, extra: 0 });
  assert.deepEqual(fitScale(700, 300, 1448, rows), { scale: 1, extra: 0 });
  assert.equal(fitScale(3800, 2030, 1448, rows).scale, 1.8);
  assert.equal(fitScale(3800, 2030, 1448, rows).extra, Math.floor((2030 - 1260) / 12));
  assert.equal(fitScale(3800, 910, 1448, rows).scale.toFixed(2), "1.30");
});
