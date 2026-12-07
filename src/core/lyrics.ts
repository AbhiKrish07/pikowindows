// Port of PocketCore/Lyrics.swift.
export interface LyricLine { time: number; text: string }
export interface SungWord { time: number; text: string }

/** Reads timed lines such as `[01:02.50] words`. A line may carry several time tags. */
export function parseLRC(source: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of source.split(/\r\n|\n|\r/)) {
    const matches = [...raw.matchAll(/\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g)];
    if (!matches.length) continue;
    const last = matches[matches.length - 1];
    const text = raw.slice(last.index! + last[0].length).trim();
    for (const m of matches) lines.push({ time: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return lines.map((l, i) => ({ l, i })).sort((a, b) => a.l.time - b.l.time || a.i - b.i).map((x) => x.l);
}

/** Index of the line being sung at `time`, or null before the first one. */
export function indexAt(lines: LyricLine[], time: number): number | null {
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].time <= time) return i;
  return null;
}

/** A file-system safe name for a song. */
export function key(artist: string, title: string): string {
  const joined = `${artist} - ${title}`.toLowerCase();
  return [...joined].map((c) => (/[\p{L}\p{N}]/u.test(c) || c === " " || c === "-" ? c : "_")).join("").slice(0, 120);
}

/** A rough count: groups of vowels, ignoring a silent final "e". Other scripts count their characters. */
export function syllables(word: string): number {
  const letters = [...word.toLowerCase()].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return 1;
  if (letters.some((c) => c.charCodeAt(0) > 127)) return Math.max(1, Math.floor(letters.length / 2));
  let count = 0, inVowel = false;
  for (const c of letters) {
    const vowel = "aeiouy".includes(c);
    if (vowel && !inVowel) count++;
    inVowel = vowel;
  }
  const w = letters.join("");
  if (letters.length > 2 && w.endsWith("e") && !w.endsWith("le") && count > 1) count--;
  return Math.max(1, count);
}

/** Spreads each line's words over the time it is sung. Only line times are known, so word times are estimates. */
export function words(lines: LyricLine[]): SungWord[] {
  const out: SungWord[] = [];
  lines.forEach((line, i) => {
    const ws = line.text.split(" ").filter(Boolean);
    if (!ws.length) return;
    const gap = i + 1 < lines.length ? lines[i + 1].time - line.time : 5;
    const weights = ws.map((w) => syllables(w) + 0.35);
    const total = weights.reduce((a, b) => a + b, 0);
    const span = Math.max(0.2, Math.min(gap * 0.9, total * 0.3 + 0.2));
    let used = 0;
    ws.forEach((w, n) => { out.push({ time: line.time + (span * used) / total, text: w }); used += weights[n]; });
  });
  return out;
}

/** Drops decorations such as "- Remastered 2011" or "(feat. X)" that stop a lyric lookup matching. */
export function cleanTitle(title: string): string {
  let t = title;
  for (const p of [/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, /\s*[(\[](feat\.?|ft\.?|with|remaster|live)[^)\]]*[)\]]/i]) t = t.replace(p, "");
  t = t.trim();
  return t === "" ? title : t;
}

/** The song prepared once: verses with their estimated word times. */
export class Song {
  lines: LyricLine[];
  words: SungWord[];
  groups: SungWord[][];
  constructor(source: LyricLine[]) {
    this.lines = source.filter((l) => l.text !== "");
    this.words = words(source);
    const kept = this.lines;
    this.groups = kept.map((l, i) => {
      const end = i + 1 < kept.length ? kept[i + 1].time : Infinity;
      return this.words.filter((w) => w.time >= l.time && w.time < end);
    });
  }
  line(time: number): number | null { return indexAt(this.lines, time); }
  /** How long a verse is sung for. */
  length(i: number): number {
    return Math.max(0.8, Math.min(6, (i + 1 < this.lines.length ? this.lines[i + 1].time - this.lines[i].time : 4) * 0.85));
  }
}
