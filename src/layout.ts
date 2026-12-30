import { daysInMonth, iso, parts } from "./dates.ts";
import type { Entry } from "./entry.ts";

export const MARKER = 11;
const LABEL_GAP = 5;
const LANE_GAP = 8;
const TAIL = 34;

export interface Bar {
  entry: Entry;
  lane: number;
  /** The span itself, from its first marker to its last. */
  x0: number;
  x1: number;
  startsHere: boolean;
  endsHere: boolean;
  label: "inside" | "after" | "before";
  labelWidth: number;
  /** Length of the fading line of a project without an end. */
  tail: number;
}

/** Places one month's entries. `measure` returns the width of a title in pixels. */
export function layoutMonth(
  entries: Entry[], year: number, month: number, col: number, measure: (e: Entry) => number,
): { bars: Bar[]; lanes: number } {
  const days = daysInMonth(year, month);
  const first = iso(year, month, 1);
  const last = iso(year, month, days);
  const width = col * 31;
  const markerLeft = (day: number) => (day - 1) * col + Math.max(0, (col - MARKER) / 2);

  const placed: { bar: Bar; left: number; right: number }[] = [];
  for (const entry of entries) {
    if (!entry.start) continue;
    const end = entry.end ?? entry.start;
    if (entry.start > last || end < first) continue;

    const startsHere = entry.start >= first;
    const endsHere = end <= last;
    const x0 = startsHere ? markerLeft(parts(entry.start).d) : 0;
    const x1 = endsHere ? markerLeft(parts(end).d) + MARKER : days * col;
    const open = entry.end === null;
    const text = Math.ceil(measure(entry)) + LABEL_GAP * 2;

    let label: Bar["label"];
    let labelWidth = text;
    if (x1 - x0 >= text + MARKER * 2 + 14) label = "inside";
    else if (x1 + text <= width) label = "after";
    else if (x0 - text >= 0) label = "before";
    else {
      label = width - x1 >= x0 ? "after" : "before";
      labelWidth = Math.max(0, label === "after" ? width - x1 : x0);
    }
    const left = label === "before" ? x0 - labelWidth : x0;
    const labelled = label === "after" ? x1 + labelWidth : x1;
    const tail = open ? Math.max(0, Math.min(TAIL, width - labelled)) : 0;
    placed.push({
      bar: { entry, lane: 0, x0, x1, startsHere, endsHere, label, labelWidth, tail },
      left, right: labelled + tail,
    });
  }

  // Longer spans first when two begin together, so short ones tuck in underneath.
  placed.sort((a, b) => a.left - b.left || b.right - a.right || a.bar.entry.path.localeCompare(b.bar.entry.path));
  const laneEnds: number[] = [];
  for (const p of placed) {
    let lane = laneEnds.findIndex((end) => end + LANE_GAP <= p.left);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = p.right;
    p.bar.lane = lane;
  }
  return { bars: placed.map((p) => p.bar), lanes: laneEnds.length };
}

const MAX_SCALE = 1.8;
const STEP = 0.05;

/**
 * The largest scale at which the year still fits the window, never below 1.
 * `heightAt` returns the height of all rows at a scale. `extra` is what each row can add to fill the window.
 */
export function fitScale(width: number, height: number, comfortable: number, heightAt: (scale: number) => number): { scale: number; extra: number } {
  const steps = Math.floor((Math.min(MAX_SCALE, width / comfortable) - 1) / STEP + 1e-9);
  for (let i = Math.max(0, steps); i >= 0; i--) {
    const scale = 1 + i * STEP;
    const spare = height - heightAt(scale);
    if (spare >= 0) return { scale, extra: Math.floor(spare / 12) };
  }
  return { scale: 1, extra: 0 };
}
