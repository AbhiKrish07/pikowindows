// Port of PocketCore/Store.swift. Persistence is a backend (Rust writes pocket.json atomically).
import type { Item } from "./tasks";
import { KINDS, kindTitle } from "./parser";

export interface Backend {
  read(): string | null;
  write(text: string): void;
  /** Keeps an unreadable file under another name so the next save cannot destroy it. Returns the new name. */
  quarantine(): string;
}

export class Store {
  items: Item[] = [];
  lastError: string | null = null;
  listeners = new Set<() => void>();
  constructor(private backend: Backend) {
    const raw = backend.read();
    if (raw === null) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("not a list");
      this.items = parsed.map((i) => ({ ...i, created: normalizeDate(i.created) })) as Item[];
    } catch {
      const name = backend.quarantine();
      this.lastError = `Could not read the pocket. It was kept as ${name}.`;
    }
  }
  get folders(): string[] { return [...new Set(this.items.map((i) => i.folder).filter((f): f is string => !!f))].sort(); }
  /** Replaces the list from outside, such as when another window saved. */
  reload(raw: string | null) {
    try { this.items = raw ? (JSON.parse(raw) as Item[]) : []; } catch { /* keep what we have */ }
    this.emit();
  }
  add(item: Item) { this.items.unshift(item); this.save(); }
  remove(id: string) { this.items = this.items.filter((i) => i.id !== id); this.save(); }
  /** Drops note pages that were opened and never written in. */
  pruneEmptyNotes() {
    const before = this.items.length;
    this.items = this.items.filter((i) => !(i.kind === "note" && i.text.trim() === ""));
    if (this.items.length !== before) this.save();
  }
  removeAll() { this.items = []; this.save(); }
  update(id: string, change: (item: Item) => void) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    change(item);
    this.save();
  }
  exportMarkdown(): string {
    let md = "# Pocket export\n";
    for (const kind of KINDS) {
      const group = this.items.filter((i) => i.kind === kind);
      if (!group.length) continue;
      md += `\n## ${kindTitle(kind)}\n\n`;
      for (const item of group) {
        md += "- " + (item.folder ? `[${item.folder}] ` : "") + item.text.replace(/\n/g, "\n  ");
        if (item.path) md += ` (\`${item.path}\`)`;
        if (item.due) md += ` (due ${new Date(item.due).toISOString()}${item.done ? ", done" : ""})`;
        md += ` — ${new Date(item.created).toISOString()}\n`;
      }
    }
    return md;
  }
  private emit() { this.listeners.forEach((l) => l()); }
  private save() {
    try { this.backend.write(JSON.stringify(this.items)); this.lastError = null; }
    catch (e) { this.lastError = `Could not save: ${String(e)}`; }
    this.emit();
  }
}

/** Pockets saved by the Mac app store dates as seconds since 2001; ISO strings and ms are also accepted. */
function normalizeDate(v: unknown): number {
  if (typeof v === "string") { const t = Date.parse(v); return isNaN(t) ? Date.now() : t; }
  if (typeof v === "number") return v < 1e11 ? (v + 978307200) * 1000 : v;
  return Date.now();
}
