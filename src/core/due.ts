// Port of PocketCore/Due.swift. Task dates live in the note's own text as "@2026-12-06 17:00".
import { DONE, OPEN, Edit, marker } from "./lists";
import { parse } from "./parser";

const pad = (n: number) => String(n).padStart(2, "0");

export function stamp(d: Date): string {
  return `@${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A task's words without the stamp, and the date it carries. */
export function split(task: string): { text: string; due: Date | null } {
  const m = /\s*@(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(task);
  if (!m) return { text: task, due: null };
  const text = (task.slice(0, m.index) + task.slice(m.index + m[0].length)).trim();
  const due = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
  return { text, due: isNaN(due.getTime()) ? null : due };
}

/** Turns "@5pm", "@tomorrow 9am" or "@in 10 min" at the end of a checkbox line into a stamp. Null when nothing changes. */
export function normalize(line: string, now: Date = new Date()): string | null {
  const found = marker(line);
  if (!found || !(found.mark === OPEN || found.mark === DONE)) return null;
  const at = line.lastIndexOf(" @");
  if (at < 0) return null;
  const phrase = line.slice(at + 2).trim();
  if (!phrase || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(phrase)) return null;
  // The whole phrase has to read as a time, so "@sam" stays as it is.
  const result = parse("remind me qzx " + phrase, now);
  if (result.type !== "reminder") return null;
  if (result.text.toLowerCase().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "") !== "qzx") return null;
  return line.slice(0, at) + " " + stamp(result.date);
}

/** Sets or removes the date of the task whose box is at `location`. */
export function set(date: Date | null, text: string, location: number): Edit | null {
  if (location < 0 || location >= text.length) return null;
  const start = location === 0 ? 0 : text.lastIndexOf("\n", location - 1) + 1;
  let end = text.indexOf("\n", location);
  if (end < 0) end = text.length;
  const line = text.slice(start, end);
  const plain = split(line);
  const indent = line.slice(0, line.length - line.trimStart().length).replace(/[^ \t]/g, "");
  const body = plain.due === null ? line : indent + plain.text;
  return { start, length: end - start, text: date ? body + " " + stamp(date) : body };
}

/** An identifier that is the same for the same task on every launch, for its notification. */
export function identifier(note: string, text: string, due: Date): string {
  let a = 0xcbf29ce484222325n, b = 0x84222325cbf29ce4n;
  const mask = (1n << 64n) - 1n;
  const input = `${note}|${text}|${Math.floor(due.getTime() / 1000)}`;
  for (const byte of new TextEncoder().encode(input)) {
    a = ((a ^ BigInt(byte)) * 0x100000001b3n) & mask;
    b = ((((b + BigInt(byte)) & mask) * 0x100000001b3n) & mask) ^ (a >> 7n);
  }
  const hex = (n: bigint) => n.toString(16).padStart(16, "0");
  const s = hex(a) + hex(b);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
