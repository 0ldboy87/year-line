/** Dates are ISO strings (YYYY-MM-DD). They sort as text and never touch time zones. */
export type IsoDate = string;

const DAY = 86_400_000;
const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export const iso = (y: number, m: number, d: number): IsoDate => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function parts(date: IsoDate): { y: number; m: number; d: number } {
  return { y: +date.slice(0, 4), m: +date.slice(5, 7), d: +date.slice(8, 10) };
}

const toNumber = (date: IsoDate) => Date.parse(`${date}T00:00:00Z`) / DAY;

export const diffDays = (from: IsoDate, to: IsoDate): number => toNumber(to) - toNumber(from);

export const addDays = (date: IsoDate, n: number): IsoDate =>
  new Date((toNumber(date) + n) * DAY).toISOString().slice(0, 10);

export function isWeekend(y: number, m: number, d: number): boolean {
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 || day === 6;
}

export function today(now = new Date()): IsoDate {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export type Parsed = { state: "empty" } | { state: "invalid"; raw: string } | { state: "ok"; value: string };

function text(value: unknown): string {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  if (first === null || first === undefined) return "";
  return String(first).trim().replace(/^\[\[/, "").replace(/\]\]$/, "");
}

/** Reads a day, also from a date with a time or a link to a daily note. */
export function parseDay(value: unknown): Parsed {
  const raw = text(value);
  if (!raw) return { state: "empty" };
  const m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(raw);
  if (!m) return { state: "invalid", raw };
  const [y, mo, d] = [+m[1]!, +m[2]!, +m[3]!];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return { state: "invalid", raw };
  return { state: "ok", value: iso(y, mo, d) };
}

/** Reads a month (YYYY-MM). A full date counts as its month. */
export function parseMonth(value: unknown): Parsed {
  const raw = text(value);
  if (!raw) return { state: "empty" };
  const m = /^(\d{4})-(\d{2})(?!\d)/.exec(raw);
  if (!m || +m[2]! < 1 || +m[2]! > 12) return { state: "invalid", raw };
  return { state: "ok", value: `${m[1]}-${m[2]}` };
}
