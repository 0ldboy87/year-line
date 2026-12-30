/**
 * Edits single properties as text, so the rest of a note stays byte for byte the same.
 * Obsidian's processFrontMatter rewrites the whole block and drops comments.
 */

const BLOCK = /^---[ \t]*(\r?\n)([\s\S]*?\r?\n)??---[ \t]*(?=\r?\n|$)/;

/** null removes the property; "" keeps it without a value. */
export type Changes = Record<string, string | null>;

interface Property {
  key: string;
  start: number;
  end: number;
  raw: string;
}

function properties(lines: string[]): Property[] {
  const found: Property[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:"([^"]+)"|'([^']+)'|([^\s#"'-][^:]*?|-[^\s:][^:]*?))[ \t]*:(?=\s|$)(.*)$/.exec(lines[i]!);
    if (!m) continue;
    let end = i + 1;
    while (end < lines.length && /^(\s+\S|-\s|-$)/.test(lines[end]!)) end++;
    const raw = [m[4]!.replace(/^[ \t]/, ""), ...lines.slice(i + 1, end)].join("\n");
    found.push({ key: (m[1] ?? m[2] ?? m[3])!, start: i, end, raw });
    i = end - 1;
  }
  return found;
}

function split(note: string): { eol: string; lines: string[]; body: string } {
  const m = BLOCK.exec(note);
  if (!m) return { eol: note.includes("\r\n") ? "\r\n" : "\n", lines: [], body: note };
  const inner = (m[2] ?? "").replace(/\r?\n$/, "");
  return { eol: m[1]!, lines: inner ? inner.split(/\r?\n/) : [], body: note.slice(m[0].length) };
}

export function readRaw(note: string): Map<string, string> {
  return new Map(properties(split(note).lines).map((p) => [p.key, p.raw]));
}

export const bodyOf = (note: string): string => split(note).body.replace(/^\r?\n/, "");

/** Changes the text below the properties. */
export function editBody(note: string, change: (body: string) => string): string {
  const head = BLOCK.exec(note)?.[0] ?? "";
  const rest = note.slice(head.length);
  const gap = head ? (/^\r?\n/.exec(rest)?.[0] ?? "") : "";
  const body = rest.slice(gap.length);
  const next = change(body);
  return next === body ? note : head + (gap || (head ? "\n" : "")) + next;
}

export function setProperties(note: string, changes: Changes): string {
  const hadBlock = BLOCK.test(note);
  const { eol, lines, body } = split(note);
  for (const [key, value] of Object.entries(changes)) {
    const old = properties(lines).find((p) => p.key === key);
    if (value === null) {
      if (old) lines.splice(old.start, old.end - old.start);
      continue;
    }
    // Keep a comment that follows a plain value, unless the new value brings its own.
    const comment = old && !old.raw.includes("\n") && !/^["']/.test(old.raw) && !value.includes("#")
      ? (/(?:^|\s)#.*$/.exec(old.raw)?.[0].trim() ?? "")
      : "";
    const next = `${key}:${value && !value.startsWith("\n") ? " " : ""}${value}${comment ? ` ${comment}` : ""}`.split("\n");
    if (old) lines.splice(old.start, old.end - old.start, ...next);
    else lines.push(...next);
  }
  if (!hadBlock && !lines.length) return note;
  const block = ["---", ...lines, "---"].join(eol);
  return hadBlock ? block + body : block + eol + body;
}

/** Quotes text only when YAML could read it as something else. */
export function yamlText(value: string): string {
  const plain = /^[\p{L}][\p{L}\p{N} _-]*$/u.test(value) && !/^(true|false|null|yes|no|on|off)$/i.test(value);
  return plain && value === value.trim() ? value : JSON.stringify(value);
}

/** Replaces one plain value, alone or in a list. Links and paths are left alone. */
export function renameValue(note: string, keys: string[], from: string, to: string): string {
  const want = from.trim().toLowerCase();
  const item = (text: string): string => {
    const m = /^(\s*)("[^"]*"|'[^']*'|.*?)(\s*|\s+#.*)$/.exec(text)!;
    const value = m[2]!.replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase();
    return value === want ? m[1]! + yamlText(to) + m[3]! : text;
  };
  const changes: Changes = {};
  for (const [key, raw] of readRaw(note)) {
    if (!keys.includes(key)) continue;
    const [first = "", ...rest] = raw.split("\n");
    const list = /^(\s*\[)(?!\[)(.*)(\]\s*(?:#.*)?)$/.exec(first);
    const head = list
      ? list[1]! + (list[2]!.match(/(?:"[^"]*"|'[^']*'|[^,])+/g) ?? []).map(item).join(",") + list[3]!
      : item(first);
    const next = [head, ...rest.map((line) => {
      const m = /^(\s*-\s+)(.*)$/.exec(line);
      return m ? m[1]! + item(m[2]!) : line;
    })].join("\n");
    if (next !== raw) changes[key] = next;
  }
  return Object.keys(changes).length ? setProperties(note, changes) : note;
}
