// Port of PocketCore/Parser.swift. macOS used NSDataDetector for dates; here a small
// deterministic reader handles the phrases Piko documents: "5pm", "at 9", "17:30", "noon",
// "tomorrow", "tonight", weekday names, "next friday", and "in 10 min".

export type Capture =
  | { type: "empty" }
  | { type: "note"; text: string }
  | { type: "link"; text: string }
  | { type: "memory"; text: string }
  | { type: "reminder"; text: string; date: Date }
  | { type: "reminderNeedsTime"; text: string };

export type Kind = "note" | "link" | "file" | "memory" | "reminder";
export const KINDS: Kind[] = ["note", "link", "file", "memory", "reminder"];
export const kindTitle = (k: Kind) => k[0].toUpperCase() + k.slice(1);

function strip(text: string, pattern: RegExp): string | null {
  const m = pattern.exec(text);
  if (!m) return null;
  return text.slice(m.index + m[0].length).trim();
}

export function parse(raw: string, now: Date = new Date()): Capture {
  const text = raw.trim();
  if (!text) return { type: "empty" };
  let body = strip(text, /^remind me\b(\s+to\b|\s+that\b)?/i);
  if (body !== null) return reminder(body, now);
  body = strip(text, /^remember\b(\s+that\b)?/i);
  if (body !== null) return body ? { type: "memory", text: body } : { type: "empty" };
  if (/^https?:\/\/\S+$/i.test(text)) return { type: "link", text };
  return { type: "note", text };
}

/** Accepts loose phrasing such as "in five mins", "in a minute" or "in half an hour". */
export function tidy(text: string): string {
  let out = text;
  const swaps: [string, string][] = [["half an hour", "30 minutes"], ["an hour", "1 hour"], ["a minute", "1 minute"], ["a day", "1 day"]];
  for (const [said, meant] of swaps) out = out.replace(new RegExp(`\\bin ${said}\\b`, "gi"), `in ${meant}`);
  const numbers = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "fifteen", "twenty", "thirty"];
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30];
  numbers.forEach((w, i) => { out = out.replace(new RegExp(`\\bin ${w}\\b`, "gi"), `in ${values[i]}`); });
  return out;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

interface Span { from: number; to: number }

function reminder(raw: string, now: Date): Capture {
  const body = tidy(raw);
  const rel = /\bin\s+(\d+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|s|m|h|d)\b/i.exec(body);
  if (rel) {
    const count = Number(rel[1]);
    if (count > 0) {
      const unit = { s: 1, m: 60, h: 3600 }[rel[2][0].toLowerCase() as "s" | "m" | "h"] ?? 86400;
      return finish(body, [{ from: rel.index, to: rel.index + rel[0].length }], new Date(now.getTime() + count * unit * 1000));
    }
  }
  const found = readClock(body, now);
  if (found && found.date.getTime() > now.getTime()) return finish(body, found.spans, found.date);
  return { type: "reminderNeedsTime", text: body };
}

function finish(body: string, spans: Span[], date: Date): Capture {
  let rest = body;
  for (const s of [...spans].sort((a, b) => b.from - a.from)) rest = rest.slice(0, s.from) + " " + rest.slice(s.to);
  rest = rest.split(/\s+/).filter(Boolean).join(" ");
  rest = strip(rest, /^(to|that)\b/i) ?? rest;
  return { type: "reminder", text: rest || "Reminder", date };
}

/** Finds a day word and/or a clock time. Returns the date and the text spans it came from. */
function readClock(body: string, now: Date): { date: Date; spans: Span[] } | null {
  const spans: Span[] = [];
  let hour: number | null = null, minute = 0;
  let timeSpan: Span | null = null;

  // 5pm, 5:30 pm, at 5pm
  let m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i.exec(body);
  if (m) {
    hour = Number(m[1]); minute = m[2] ? Number(m[2]) : 0;
    const pm = m[3][0].toLowerCase() === "p";
    if (hour < 1 || hour > 12 || minute > 59) return null;
    hour = (hour % 12) + (pm ? 12 : 0);
    timeSpan = { from: m.index, to: m.index + m[0].length };
  }
  if (!timeSpan) {
    m = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/.exec(body);
    if (m) { hour = Number(m[1]); minute = Number(m[2]); timeSpan = { from: m.index, to: m.index + m[0].length }; }
  }
  if (!timeSpan) {
    m = /\b(noon|midday|midnight)\b/i.exec(body);
    if (m) { hour = /midnight/i.test(m[1]) ? 0 : 12; timeSpan = { from: m.index, to: m.index + m[0].length }; }
  }
  if (!timeSpan) {
    m = /\bat\s+(\d{1,2})\b(?!\s*[:\d])/i.exec(body);
    if (m) {
      const h = Number(m[1]);
      if (h >= 1 && h <= 23) {
        // "at 9" with no am or pm: the next time that hour comes round.
        hour = h <= 12 && h < 7 ? h + 12 : h; // 1–6 read as afternoon, 7–12 as written
        timeSpan = { from: m.index, to: m.index + m[0].length };
      }
    }
  }
  if (timeSpan) spans.push(timeSpan);

  // Day words.
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  let dayWord = false, daySet = false;
  const day = /\b(?:(?:on|next|this)\s+)?(today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(body);
  if (day) {
    dayWord = true;
    const w = day[1].toLowerCase();
    if (w === "tomorrow") { date.setDate(date.getDate() + 1); daySet = true; }
    else if (w === "today") { daySet = true; }
    else if (w === "tonight") { daySet = true; if (hour === null) { hour = 20; } else if (hour < 12) hour += 12; }
    else {
      const target = WEEKDAYS.indexOf(w);
      let ahead = (target - date.getDay() + 7) % 7;
      if (ahead === 0 && (/\bnext\b/i.test(day[0]) || hour === null)) ahead = 7;
      date.setDate(date.getDate() + ahead); daySet = true;
    }
    spans.push({ from: day.index, to: day.index + day[0].length });
  }
  if (hour === null && !dayWord) return null;
  if (hour === null) hour = 9; // a day on its own means the morning
  date.setHours(hour, minute, 0, 0);
  // A time that has passed today means the next time it comes round.
  if (!daySet && date.getTime() <= now.getTime()) date.setDate(date.getDate() + 1);
  return { date, spans };
}
