// The pocket: every note, link, file, memory and reminder, with tasks on the home page.
import { settings, set, onSettings, store, type Item } from "../ui/state";
import { invoke, listen } from "../ui/tauri";
import { mountEditor } from "../ui/editor";
import { open as openTasks, search, title as itemTitle, newItem } from "../core/tasks";
import * as Due from "../core/due";
import { KINDS, kindTitle, type Kind } from "../core/parser";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const plural = (k: Kind) => (k === "memory" ? "Memories" : kindTitle(k) + "s");
const TAGLINE: Record<Kind, string> = { note: "quick thoughts", link: "read it later", file: "parked for now", memory: "never forget", reminder: "on time, every time" };
const GLYPH: Record<Kind, string> = { note: "✎", link: "🔗", file: "▤", memory: "💡", reminder: "⏰" };
const TINT: Record<Kind, string> = { note: "#2c4a6e", link: "#2e6b4e", file: "#a86c39", memory: "#be4b76", reminder: "#d9442b" };

export function dueLabel(d: Date) {
  const now = new Date(), t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), day = (o: number) => d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + o).toDateString();
  return day(0) ? `Today ${t}` : day(1) ? `Tomorrow ${t}` : day(-1) ? `Yesterday ${t}` : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + t;
}
export function dueChoices(now = new Date()): [string, Date][] {
  const at = (h: number, days: number) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, 0, 0, 0); return d; };
  const out: [string, Date][] = [["In 1 hour", new Date(now.getTime() + 3600_000)]];
  if (now.getHours() < 17) out.push(["This evening", at(18, 0)]);
  out.push(["Tomorrow morning", at(9, 1)], ["Tomorrow evening", at(18, 1)]);
  const mon = (8 - now.getDay()) % 7 || 7; out.push(["Next week", at(9, mon)]);
  return out;
}

export function startPocket() {
  let view: "home" | Kind = "home", query = "", selected: string | null = new URLSearchParams(location.hash.split("?")[1] ?? "").get("note");
  const apply = () => { document.body.className = `sheet theme-${settings.theme}`; render(); };
  document.body.innerHTML = `<div class="pocket" id="p"></div>`; const root = document.getElementById("p")!;
  function render() {
    if (document.activeElement && ["TEXTAREA"].includes(document.activeElement.tagName) && selected) return;
    const side = [["home", "⌂ Home"], ...KINDS.map((k) => [k, `${GLYPH[k]} ${plural(k)}`])] as [string, string][];
    const items = view === "home" ? [] : search(store.items, query, view);
    root.innerHTML = `<div class="side"><h2 class="ttl" style="margin:4px 8px 10px">Pocket</h2>${side.map(([k, l]) => `<div class="it ${view === k ? "on" : ""}" data-v="${k}"><span>${l}</span>${k !== "home" ? `<span class="hint">${store.items.filter((i) => i.kind === k).length}</span>` : ""}</div>`).join("")}
      <div style="flex:1"></div><div class="it" data-act="settings">⚙ Settings</div><div class="it" data-act="export">⇪ Export…</div></div>
      <div class="main"><div class="row"><input class="pill grow" id="q" placeholder="Search your pocket" value="${esc(query)}" style="text-align:left;font-weight:400">${view === "note" ? `<button class="pill filled" data-act="newpage">New page</button>` : ""}</div>${view === "home" ? homeHTML() : listHTML(view, items)}</div>`;
    const ed = root.querySelector<HTMLElement>("#ed"); if (ed && selected) { const it = store.items.find((i) => i.id === selected); if (it) mountEditor(ed, it); }
  }
  function homeHTML() {
    const tasks = openTasks(store.items);
    return `<h2 class="ttl" style="margin:0">Tasks</h2>${tasks.length ? "" : `<div class="hint">All done. Tick boxes in any note and they show up here.</div>`}
    ${tasks.slice(0, 20).map((t) => `<div class="surface card"><div class="row"><span data-tick="${t.noteID}:${t.location}" style="cursor:pointer;font-size:16px">☐</span><div class="grow"><div>${esc(t.text)}</div>${t.detail ? `<div class="hint">${esc(t.detail)}</div>` : ""}</div><span class="hint" data-due="${t.noteID}:${t.location}" style="cursor:pointer" title="Set a date">${t.due ? "⏰ " + dueLabel(t.due) : "＋ date"}</span></div><div class="meta"><span>${esc(t.noteTitle)}</span></div></div>`).join("")}
    <h2 class="ttl" style="margin:12px 0 0">Everything</h2><div class="row" style="flex-wrap:wrap">${KINDS.map((k) => `<div class="surface card" data-v="${k}" style="cursor:pointer;width:150px;margin:0"><div style="font-size:22px;color:${TINT[k]}">${GLYPH[k]}</div><b>${plural(k)}</b><div class="hint">${TAGLINE[k]} · ${store.items.filter((i) => i.kind === k).length}</div></div>`).join("")}</div>`;
  }
  function listHTML(k: Kind, items: Item[]) {
    if (k === "note" && selected) { const it = store.items.find((i) => i.id === selected); if (it) return `<div class="row"><button class="pill" data-act="back">‹ All notes</button><span class="grow"></span><button class="pill" data-del="${it.id}">Delete page</button></div><div id="ed" class="surface" style="flex:1;padding:12px;min-height:300px"></div>`; }
    if (!items.length) return `<div class="hint">Nothing here yet.</div>`;
    return items.map((i) => `<div class="surface card" data-open="${i.id}" style="cursor:pointer"><div>${esc(k === "note" ? itemTitle(i) : i.text)}</div>${k === "note" ? `<div class="hint">${esc(i.text.slice(itemTitle(i).length).trim().slice(0, 100))}</div>` : ""}<div class="meta"><span>${new Date(i.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}${i.due ? " · due " + dueLabel(new Date(i.due)) : ""}</span><span><a data-copy="${i.id}">Copy</a> · <a data-del="${i.id}">Delete</a></span></div></div>`).join("");
  }
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, g = (a: string) => t.closest<HTMLElement>(`[${a}]`);
    const v = g("data-v"), act = g("data-act"), tick = g("data-tick"), due = g("data-due"), op = g("data-open"), cp = g("data-copy"), del = g("data-del");
    if (cp) { const it = store.items.find((i) => i.id === cp.dataset.copy); if (it) navigator.clipboard?.writeText(it.text); return; }
    if (del) { store.remove(del.dataset.del!); selected = null; return render(); }
    if (v) { view = v.dataset.v as any; selected = null; return render(); }
    if (tick) { const [id, loc] = tick.dataset.tick!.split(":"); store.update(id, (n) => { n.text = n.text.slice(0, +loc) + "☑" + n.text.slice(+loc + 1); }); return; }
    if (due) { const [id, loc] = due.dataset.due!.split(":"), note = store.items.find((i) => i.id === id); if (!note) return; menu(e.clientX, e.clientY, [...dueChoices().map(([l, d]): [string, () => void] => [l, () => setDue(note, +loc, d)]),
      ["Pick a date and time…", () => { const s = window.prompt("Date and time (YYYY-MM-DD HH:MM)", Due.stamp(new Date(Date.now() + 3600_000)).slice(1)); const m = s && /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(s); if (m) setDue(note, +loc, new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])); }], ["No date", () => setDue(note, +loc, null)]]); return; }
    if (op && view === "note") { selected = op.dataset.open!; return render(); }
    if (act?.dataset.act === "back") { selected = null; store.pruneEmptyNotes(); render(); }
    if (act?.dataset.act === "newpage") { const n = newItem("note", ""); store.add(n); selected = n.id; render(); }
    if (act?.dataset.act === "settings") invoke("open_window", { kind: "settings" });
    if (act?.dataset.act === "export") invoke("export_pocket", { markdown: store.exportMarkdown(), json: JSON.stringify(store.items) });
  });
  root.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.id === "q") { query = t.value; const pos = t.selectionStart; render(); const q = document.getElementById("q") as HTMLInputElement; q.focus(); q.setSelectionRange(pos, pos); } });
  function setDue(note: Item, loc: number, date: Date | null) { const edit = Due.set(date, note.text, loc); if (edit) store.update(note.id, (n) => { n.text = n.text.slice(0, edit.start) + edit.text + n.text.slice(edit.start + edit.length); }); }
  function menu(x: number, y: number, entries: [string, () => void][]) {
    document.querySelector(".menu")?.remove(); const m = document.createElement("div"); m.className = "menu"; m.style.cssText += `left:${x}px;top:${y}px;color:#fff`;
    for (const [l, f] of entries) { const d = document.createElement("div"); d.textContent = l; d.onclick = () => { m.remove(); f(); }; m.append(d); } document.body.append(m); setTimeout(() => addEventListener("click", () => m.remove(), { once: true }), 0);
  }
  onSettings(apply); store.listeners.add(render);
  listen("window-params", () => { selected = new URLSearchParams(location.hash.split("?")[1] ?? "").get("note") ?? selected; if (selected) view = "note"; render(); });
  if (selected) view = "note";
  apply(); void set;
}
