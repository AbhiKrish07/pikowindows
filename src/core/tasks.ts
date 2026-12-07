// Port of PocketCore/Tasks.swift and the Item model of Store.swift.
import { split } from "./due";
import { DONE, OPEN, isDescription, marker } from "./lists";
import type { Kind } from "./parser";

export interface Item {
  id: string;
  kind: Kind;
  text: string;
  created: number; // ms since epoch
  due?: number | null;
  done?: boolean;
  path?: string | null;
  folder?: string | null;
  pinned?: boolean | null;
}

export const heading = (i: Item) => i.text.split("\n", 1)[0] ?? "";
export const title = (i: Item) => (heading(i) === "" ? "Untitled" : heading(i));
export const body = (i: Item) => { const p = i.text.indexOf("\n"); return p < 0 ? "" : i.text.slice(p + 1); };

export function newItem(kind: Kind, text: string, extra: Partial<Item> = {}): Item {
  return { id: crypto.randomUUID(), kind, text, created: Date.now(), ...extra };
}

export interface NoteTask {
  noteID: string;
  noteTitle: string;
  text: string;
  detail: string;
  done: boolean;
  due: Date | null;
  /** Where the box is in the note's text, in UTF-16 units. */
  location: number;
  id: string;
}

export function find(note: Item): NoteTask[] {
  if (note.kind !== "note") return [];
  const out: NoteTask[] = [];
  let offset = 0;
  const lines = note.text.split("\n");
  lines.forEach((line, i) => {
    const here = offset;
    offset += line.length + 1;
    const found = marker(line);
    if (!found || !(found.mark === OPEN || found.mark === DONE)) return;
    const written = line.slice(found.indent.length + found.mark.length).trim();
    const { text, due } = split(written);
    if (!text) return;
    const detail: string[] = [];
    for (const next of lines.slice(i + 1)) {
      if (!isDescription(next, found.indent)) break;
      detail.push(next.trim());
    }
    const location = here + found.indent.length;
    out.push({
      noteID: note.id,
      // A task written as the first line is the note's own title.
      noteTitle: i === 0 ? "" : title(note),
      text, detail: detail.filter((d) => d !== "").join(" "),
      done: found.mark === DONE, due, location, id: `${note.id}-${location}`,
    });
  });
  return out;
}

/** Every task still to do: dated ones first, soonest at the top, then the rest, newest note first. */
export function open(items: Item[]): NoteTask[] {
  return items.flatMap(find).filter((t) => !t.done)
    .map((t, n) => ({ t, n }))
    .sort((a, b) => {
      const da = a.t.due?.getTime() ?? Infinity, db = b.t.due?.getTime() ?? Infinity;
      return da !== db ? (da < db ? -1 : 1) : a.n - b.n;
    })
    .map((x) => x.t);
}

/** Every word of the query must appear, in any order. */
export function search(items: Item[], query: string, kind?: Kind): Item[] {
  const words = query.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
  return items.filter((i) => (!kind || i.kind === kind) && words.every((w) => i.text.toLowerCase().includes(w)));
}
