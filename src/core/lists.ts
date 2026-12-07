// Port of PocketCore/Lists.swift. All offsets are UTF-16 units, as in JS strings and text areas.

export interface Edit { start: number; length: number; text: string }

export const OPEN = "☐ ";
export const DONE = "☑ ";

export interface Marker { indent: string; mark: string }

const isBlank = (c: string) => c === " " || c === "\t";
const leading = (s: string) => { let i = 0; while (i < s.length && isBlank(s[i])) i++; return s.slice(0, i); };

/** The indentation and marker at the start of a line, if it is a list item. */
export function marker(line: string): Marker | null {
  const indent = leading(line);
  const rest = line.slice(indent.length);
  for (const mark of [OPEN, DONE, "• ", "- ", "* ", "## "]) if (rest.startsWith(mark)) return { indent, mark };
  const m = /^\d{1,3}[.)] /.exec(rest);
  if (m) return { indent, mark: m[0] };
  return null;
}

/** An indented line of plain words belongs to the item above it. */
export function isDescription(line: string, under: string): boolean {
  return leading(line).length >= under.length + 2 && marker(line) === null;
}

const allBlank = (s: string) => [...s].every((c) => /\s/.test(c));

/** The task the cursor's line belongs to: the line itself, or the task a description hangs under. */
function owner(text: string, cursor: number): Marker | null {
  if (cursor < 0 || cursor > text.length) return null;
  const lines = text.slice(0, cursor).split("\n");
  const below: string[] = [];
  while (lines.length) {
    const line = lines.pop()!;
    const found = marker(line);
    if (found) {
      if (!(found.mark === OPEN || found.mark === DONE)) return null;
      if (!below.every((b) => isDescription(b, found.indent) || allBlank(b))) return null;
      return found;
    }
    if (!(line[0] === " " || line[0] === "\t")) return null;
    below.push(line);
  }
  return null;
}

/** Shift-Return inside a task starts (or continues) its description. */
export function onShiftReturn(text: string, cursor: number): Edit | null {
  const box = owner(text, cursor);
  if (!box) return null;
  return { start: cursor, length: 0, text: "\n" + box.indent + "    " };
}

/** What Return should do at `cursor`: start the next item, or end the list on an empty one. Null means an ordinary new line. */
export function onReturn(text: string, cursor: number): Edit | null {
  if (cursor < 0 || cursor > text.length) return null;
  const nl = text.lastIndexOf("\n", cursor - 1);
  const start = cursor === 0 ? 0 : nl + 1;
  let end = text.indexOf("\n", cursor);
  if (end < 0) end = text.length;
  const line = text.slice(start, end);
  const found = marker(line);
  if (!found) {
    const box = owner(text, cursor);
    if (!box) return null;
    if (line.trim() === "") return { start, length: end - start, text: box.indent + OPEN };
    return { start: cursor, length: 0, text: "\n" + box.indent + OPEN };
  }
  const head = found.indent + found.mark;
  if (found.mark === "## " || cursor - start < head.length) return null;
  if (line.slice(head.length).trim() === "") return { start, length: end - start, text: "" };
  let next = found.mark;
  if (next === DONE) next = OPEN;
  const digits = /^\d+/.exec(next);
  if (digits) next = String(Number(digits[0]) + 1) + next.slice(digits[0].length);
  return { start: cursor, length: 0, text: "\n" + found.indent + next };
}

/** Typing a space after "[]" or "-" at the start of a line makes a checkbox or bullet. */
export function onSpace(text: string, cursor: number): Edit | null {
  if (cursor < 0 || cursor > text.length) return null;
  const nl = text.lastIndexOf("\n", cursor - 1);
  const start = cursor === 0 ? 0 : nl + 1;
  const typed = text.slice(start, cursor);
  const trimmed = typed.trim();
  let mark: string;
  switch (trimmed) {
    case "[]": case "[ ]": mark = OPEN; break;
    case "[x]": case "[X]": mark = DONE; break;
    case "-": case "*": mark = "• "; break;
    default: return null;
  }
  return { start, length: cursor - start, text: leading(typed) + mark };
}

/** Ticks or unticks the box at `location`, if there is one there. */
export function tick(text: string, location: number): Edit | null {
  if (location < 0 || location >= text.length) return null;
  const c = text[location];
  if (c === "☐") return { start: location, length: 1, text: "☑" };
  if (c === "☑") return { start: location, length: 1, text: "☐" };
  return null;
}

/** Turns the cursor's line into this kind of item, or back into plain text if it already is. */
export function toggle(mark: string, text: string, cursor: number): Edit {
  const at = Math.min(Math.max(0, cursor), text.length);
  const lineStart = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
  let lineEnd = text.indexOf("\n", at);
  lineEnd = lineEnd < 0 ? text.length : lineEnd + 1;
  const content = text.slice(lineStart, lineEnd);
  const found = marker(content);
  const indent = found?.indent ?? "";
  const head = found ? found.indent.length + found.mark.length : 0;
  const same = found ? found.mark === mark || (mark === OPEN && found.mark === DONE) : false;
  return { start: lineStart, length: head, text: same ? indent : indent + mark };
}

export function applyEdit(text: string, e: Edit): string {
  return text.slice(0, e.start) + e.text + text.slice(e.start + e.length);
}
