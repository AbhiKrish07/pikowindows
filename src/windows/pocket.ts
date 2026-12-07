// The pocket, laid out like the Mac's doodle board: kind cards either side of Wisp, the notebook
// below, a page for each kind, and the note pages with their editor.
import { settings, set, onSettings, store, type Item, type ThemeName } from "../ui/state";
import { invoke, listen, emit } from "../ui/tauri";
import { SYM } from "../ui/icons";
import { wispSVG } from "../ui/wisp";
import { open as openTasks, find, search, title as itemTitle, body as itemBody, newItem } from "../core/tasks";
import * as Due from "../core/due";
import { onReturn, onShiftReturn, onSpace, tick, toggle, applyEdit, OPEN, type Edit } from "../core/lists";
import { parse as parseCapture, type Kind } from "../core/parser";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const ic = (svg: string) => `<span class="ic">${svg}</span>`;
const KINDS: Kind[] = ["note", "link", "file", "memory", "reminder"];
const TITLE: Record<Kind, string> = { note: "Note", link: "Link", file: "File", memory: "Memory", reminder: "Reminder" };
const PLURAL: Record<Kind, string> = { note: "Notes", link: "Links", file: "Files", memory: "Memories", reminder: "Reminders" };
const TAG: Record<Kind, string> = { note: "quick thoughts", link: "read it later", file: "parked for now", memory: "never forget", reminder: "on time, every time" };
const TINT: Record<Kind, string> = { note: "#2c4a6e", link: "#2e6b4e", file: "#a86c39", memory: "#be4b76", reminder: "#d9442b" };
const SYMBOL: Record<Kind, string> = { note: SYM.scribble, link: SYM.link, file: SYM.doc, memory: SYM.bulb, reminder: SYM.alarm };
const THEMES: [ThemeName, string][] = [["doodle", "Doodle"], ["midnight", "Studio Dark"], ["daylight", "Studio Light"]];

export function dueLabel(d: Date) {
  const now = new Date(), t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), day = (o: number) => d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + o).toDateString();
  return day(0) ? `Today ${t}` : day(1) ? `Tomorrow ${t}` : day(-1) ? `Yesterday ${t}` : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + t;
}
export function dueChoices(now = new Date()): [string, Date][] {
  const at = (h: number, days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, 0, 0, 0);
  const out: [string, Date][] = [["In 1 hour", new Date(now.getTime() + 3600_000)]];
  if (now.getHours() < 17) out.push(["This evening", at(18, 0)]);
  out.push(["Tomorrow morning", at(9, 1)], ["Tomorrow evening", at(18, 1)], ["Next week", at(9, (8 - now.getDay()) % 7 || 7)]);
  return out;
}

type Section = null | Kind;

// ---- the note page editor: title above, body below, lists behave as on the Mac ----
export function wirePage(id: string, afterBlur: () => void) {
    const t = document.getElementById("ptitle") as HTMLInputElement | null, b = document.getElementById("pbody") as HTMLTextAreaElement | null;
    if (!t || !b) return;
    let timer: number | undefined;
    const save = () => { clearTimeout(timer); timer = window.setTimeout(() => store.update(id, (i) => { i.text = t.value + "\n" + b.value; }), 250); };
    const apply = (e: Edit | null) => { if (!e) return false; b.value = applyEdit(b.value, e); const c = e.start + e.text.length; b.setSelectionRange(c, c); save(); return true; };
    const dateLine = () => { const pos = b.selectionStart, s = pos === 0 ? 0 : b.value.lastIndexOf("\n", pos - 1) + 1; let e = b.value.indexOf("\n", s); if (e < 0) e = b.value.length; const out = Due.normalize(b.value.slice(s, e)); if (out) { b.value = b.value.slice(0, s) + out + b.value.slice(e); b.setSelectionRange(s + out.length, s + out.length); } };
    t.addEventListener("input", save); t.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); b.focus(); b.setSelectionRange(0, 0); } });
    b.addEventListener("input", save);
    b.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { dateLine(); const ed = e.shiftKey ? onShiftReturn(b.value, b.selectionStart) : onReturn(b.value, b.selectionStart); if (ed) { e.preventDefault(); apply(ed); } }
      else if (e.key === " " && b.selectionStart === b.selectionEnd) { const ed = onSpace(b.value, b.selectionStart); if (ed) { e.preventDefault(); apply(ed); } }
      else if (e.ctrlKey && e.key.toLowerCase() === "l") { e.preventDefault(); apply(toggle(OPEN, b.value, b.selectionStart)); }
    });
    b.addEventListener("click", () => { if (b.selectionStart !== b.selectionEnd) return; const p = b.selectionStart; for (const at of [p - 1, p]) { if (apply(tick(b.value, at))) { b.setSelectionRange(p, p); return; } } });
    b.addEventListener("blur", () => { dateLine(); store.update(id, (i) => { i.text = t.value + "\n" + b.value; }); afterBlur(); });
    document.querySelectorAll<HTMLElement>("[data-fmt]").forEach((x) => x.addEventListener("mousedown", (e) => { e.preventDefault(); apply(toggle(x.dataset.fmt!, b.value, b.selectionStart)); b.focus(); }));
    set("lastNote", id);
  }



/** One note page: folder, pin, copy and delete, the title, when it was edited, the text, and list buttons. Shared with the sticky note. */
export function pageSheet(cur: Item, plain: boolean, extraTop = "") {
  return `<div class="tools">${extraTop}<button class="pill" data-folder="${cur.id}">${ic(SYM.folder)}${esc(cur.folder ?? "No folder")}${ic(SYM.chevron)}</button><span class="grow"></span>
    <span class="icbtn" data-pin="${cur.id}" title="${cur.pinned ? "Unpin" : "Pin"}" style="${cur.pinned ? "color:var(--accent)" : ""}">${ic(SYM.pin)}</span><span class="icbtn" data-copy="${cur.id}" title="Copy">${ic(SYM.copy)}</span><span class="icbtn" data-del="${cur.id}" title="Delete page">${ic(SYM.trash)}</span></div>
    <input class="ptitle" id="ptitle" placeholder="Untitled" value="${esc(itemTitle(cur) === "Untitled" ? "" : itemTitle(cur))}">
    <div class="edited">Edited as you type · ${new Date(cur.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</div>
    <textarea id="pbody" spellcheck="true" placeholder="Start writing… type [] for a checkbox">${esc(itemBody(cur))}</textarea>
    <div class="fmt ${plain ? "plain" : ""}"><button class="pill" data-fmt="• ">${ic(SYM.bullet)}Bullet</button><button class="pill" data-fmt="${OPEN}">${ic(SYM.box)}To-do</button><button class="pill" data-fmt="## ">Heading</button></div>`;
}
export function startPocket() {
  let section: Section = null, query = "", addKind: Kind = "note", draft = "", taskDraft = "", noteQuery = "";
  let page: string | null = new URLSearchParams(location.hash.split("?")[1] ?? "").get("note");
  if (page) section = "note";
  document.body.innerHTML = `<div class="board" id="b"></div>`;
  const root = document.getElementById("b")!;

  const summary = () => { const r = store.items.filter((i) => i.kind === "reminder"); return `${new Date().toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · ${r.filter((i) => i.done).length}/${r.length} done`; };
  const themeName = THEMES.find(([t]) => t === settings.theme)?.[1] ?? "Doodle";
  void themeName;

  function card(k: Kind, tilt: number) {
    const items = store.items.filter((i) => i.kind === k), open = items.filter((i) => !i.done).length;
    const prog = (i: Item) => { const all = find(i); return all.length ? `  ${all.filter((t) => t.done).length}/${all.length}` : ""; };
    return `<div class="surface kcard" data-v="${k}" style="--tilt:${tilt}deg;transform:rotate(${tilt}deg)">
      <div class="khead" style="background:${TINT[k]}">${ic(SYMBOL[k])}<div><b>${PLURAL[k]}</b><small>${TAG[k]}</small></div></div>
      <div class="kbody">${items.length ? "" : `<div class="empty-note">nothing here yet</div>`}${items.slice(0, 3).map((i) => `<div class="kline ${i.done ? "done" : ""}"><span class="chk ${i.done ? "on" : ""}" data-done="${i.id}">${i.done ? SYM.boxOn : SYM.box}</span><span data-item="${i.id}">${esc(i.kind === "note" ? itemTitle(i) + prog(i) : i.text)}</span></div>`).join("")}</div>
      ${open ? `<div class="badge">${open}</div>` : ""}</div>`;
  }
  function routines() {
    const q = settings.quick.slice(0, 2);
    return `<div class="surface kcard" data-v="routines" style="--tilt:.8deg;transform:rotate(.8deg)"><div class="khead" style="background:#2a1d17">${ic(SYM.bolt)}<div><b>Routines</b><small>one tap shortcuts</small></div></div>
      <div class="kbody" style="gap:5px">${q.length ? q.map((x) => `<button class="pill" data-quick="${x.id}">${ic(SYM.play)}${esc(x.title)}</button>`).join("") : `<div class="empty-note">teach Wisp a trick</div><button class="pill filled" data-act="choose" style="align-self:flex-start">choose</button>`}</div></div>`;
  }
  function hero() {
    const waiting = openTasks(store.items);
    if (!waiting.length) return `<div class="hero"><div class="hero-wisp">${wispSVG("idle", 170)}<span class="surface say">what’s on today?</span></div><h2>Where should it go?</h2><p>Add anything and Wisp files it. Tap a card to see everything inside.</p></div>`;
    return `<div class="hero" style="justify-content:flex-start"><div style="display:flex;align-items:center;gap:10px">${wispSVG("idle", 84)}<span class="surface say" style="font-size:15px">what’s on today?</span></div>
      <div class="surface tasks-box"><div class="head"><h3>Your tasks</h3><span class="hint2" style="font-size:12px">${waiting.length} to do</span></div>
      <div class="tlist">${waiting.map((t) => `<div class="titem"><span class="chk" data-tick="${t.noteID}:${t.location}">${SYM.box}</span><div style="min-width:0"><div>${esc(t.text)}</div>${t.detail || t.noteTitle ? `<div class="meta2">${esc(t.detail || t.noteTitle)}</div>` : ""}</div><span class="due" data-due="${t.noteID}:${t.location}">${t.due ? dueLabel(t.due) : "add a time"}</span></div>`).join("")}</div>
      <div class="dash thin"></div><input class="entry" data-taskentry placeholder="Add a task… end with @5pm for a reminder" value="${esc(taskDraft)}"></div></div>`;
  }
  function notebook() {
    const ph = { note: "A new note page title…", link: "Paste a web address…", memory: "Something to remember…", reminder: "Remind me to…", file: "" }[addKind];
    return `<div class="surface notebook"><span class="tab">wisp’s notebook</span><div class="dots">${"<i></i>".repeat(9)}</div>
      <div class="chips">${KINDS.map((k) => `<button class="pill ${addKind === k ? "filled" : ""}" data-kind="${k}">${ic(SYMBOL[k])}${TITLE[k]}</button>`).join("")}</div>
      <div class="addrow">${addKind === "file" ? `<span style="flex:1;font:14px var(--text);color:var(--soft)">Park any file or folder</span><button class="pill filled" data-act="files">choose files…</button>`
        : `<input id="add" placeholder="${ph}" value="${esc(draft)}">${addKind === "reminder" ? `<input type="datetime-local" id="when" class="pill" style="flex:none;font:12px var(--font)" value="${localInput(new Date(Date.now() + 3600_000))}">` : ""}<button class="pill filled" data-act="add">add</button>`}</div>
      <div class="dash"></div><div class="hint2">pick a type, or drag a file onto this window</div></div>`;
  }
  function expanded(k: Kind) {
    const found = search(store.items, query, k);
    return `<div class="surface expanded"><div class="xhead"><h3>${PLURAL[k]}</h3><button class="pill" data-act="back">back to Wisp</button></div>
      <div class="searchbar">${ic(SYM.search)}<input id="q" placeholder="Search pocket and memory" value="${esc(query)}"></div>
      ${store.lastError ? `<div style="color:#d33;font-size:11px">${esc(store.lastError)}</div>` : ""}
      <div class="xlist">${found.length ? found.map(line).join("") : `<div class="empty-note" style="text-align:center;margin-top:40px;font-size:14px">${query ? "Nothing matches." : "Nothing here yet."}</div>`}</div></div>`;
  }
  function line(i: Item) {
    const detail = i.due ? `Reminder · ${i.done ? "done" : new Date(i.due).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : `${TITLE[i.kind]} · ${new Date(i.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;
    return `<div class="xline">${i.kind === "file" ? `<span class="chk">${SYM.doc}</span>` : `<span class="chk ${i.done ? "on" : ""}" data-done="${i.id}">${i.done ? SYM.boxOn : SYM.box}</span>`}
      <div class="t" data-item="${i.id}"><div style="${i.done ? "text-decoration:line-through" : ""}">${esc(i.kind === "note" ? itemTitle(i) : i.text)}</div><div class="d">${detail}</div></div><span class="icbtn" data-more="${i.id}" title="More">${ic(SYM.more)}</span></div>`;
  }
  function notesBoard() {
    const pages = search(store.items, noteQuery, "note");
    const cur = store.items.find((i) => i.id === page) ?? pages[0];
    if (cur) page = cur.id;
    return `<div class="notes-board"><div class="xhead"><h3>Note pages</h3><button class="pill" data-act="back">back to Wisp</button></div>
      <div class="notes-split"><div class="surface pages"><div style="display:flex;gap:6px;align-items:center"><div class="searchbar" style="flex:1;padding:5px 10px"><input id="nq" placeholder="Search notes" value="${esc(noteQuery)}"></div><span class="icbtn" data-act="newpage" title="New page">${ic(SYM.compose)}</span></div>
        <div class="sec">Pages</div><div class="pagelist">${pages.map((p) => `<div class="page ${p.id === page ? "on" : ""}" data-page="${p.id}"><b>${esc(itemTitle(p))}</b><small>${esc(itemBody(p).replace(/\n/g, " ").slice(0, 60) || "Empty page")}</small></div>`).join("")}</div>
        <button class="pill" data-act="newfolder" style="align-self:center">${ic(SYM.folderAdd)}New folder</button></div>
      <div class="surface sheetpane" id="sheet">${cur ? sheetHTML(cur, false) : `<div class="empty-note" style="margin:auto">No pages yet.</div>`}</div></div></div>`;
  }

  // ---- Studio Dark / Studio Light: a sidebar and grouped lists, as on the Mac ----
  let studio: "home" | "today" | Kind = "home", composer = "";
  function studioHTML() {
    const count = (k: Kind) => store.items.filter((i) => i.kind === k).length;
    const today = new Date().toDateString();
    const todays = store.items.filter((i) => i.due && new Date(i.due).toDateString() === today && !i.done);
    const nav = (id: string, label: string, sym: string, n?: number) => `<div class="snav ${studio === id ? "on" : ""}" data-studio="${id}">${ic(sym)}<span>${label}</span>${n ? `<em>${n}</em>` : ""}</div>`;
    const row = (i: Item) => `<div class="srow" data-sopen="${i.id}">${i.kind === "reminder" ? `<span class="chk ${i.done ? "on" : ""}" data-done="${i.id}">${i.done ? SYM.boxOn : SYM.box}</span>` : ic(i.kind === "note" ? SYM.page : SYMBOL[i.kind])}
      <span class="st">${esc(i.kind === "note" ? itemTitle(i) : i.text)}</span>${i.kind === "note" ? `<span class="sp">${esc(itemBody(i).replace(/\n/g, " ").slice(0, 90))}</span>` : ""}<span class="sd">${i.due ? new Date(i.due).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : new Date(i.created).toLocaleDateString([], { month: "short", day: "numeric" })}</span></div>`;
    const shown = studio === "home" ? store.items : studio === "today" ? todays : store.items.filter((i) => i.kind === studio);
    const filtered = query ? search(shown, query) : shown;
    const groups = KINDS.map((k) => [k, filtered.filter((i) => i.kind === k)] as [Kind, Item[]]).filter(([, l]) => l.length);
    const name = studio === "home" ? "Home" : studio === "today" ? "Today" : PLURAL[studio];
    const cur = page ? store.items.find((i) => i.id === page) : null;
    return `<div class="studio"><aside><div class="brand">${wispSVG("idle", 26)}<b>Piko</b></div>
      <div class="ssearch">${ic(SYM.search)}<input id="q" placeholder="Search" value="${esc(query)}"><kbd>Ctrl K</kbd></div>
      ${nav("home", "Home", SYM.house, store.items.length)}${nav("today", "Today", SYM.alarm, todays.length)}<div class="ssec">Pocket</div>
      ${KINDS.map((k) => nav(k, PLURAL[k], k === "note" ? SYM.page : SYMBOL[k], count(k))).join("")}<span style="flex:1"></span>${nav("newpage", "New page", SYM.compose)}</aside>
      <main><header><span>${cur ? esc(itemTitle(cur)) : name}</span><span style="flex:1"></span><button class="pill" data-act="theme">${ic(SYM.palette)}${THEMES.find(([t]) => t === settings.theme)?.[1]}</button><button class="pill" data-act="ambient">${ic(SYM.mic)}Ambient</button><button class="pill" data-act="settings">${ic(SYM.sliders)}Settings</button></header>
      ${cur ? `<div class="sheetpane studio-sheet">${sheetHTML(cur, true)}</div>` : `<div class="slist"><h1>${name}</h1><div class="scount">${filtered.length} items</div>
        ${groups.length ? groups.map(([k, l]) => `<div class="sgroup"><b>${PLURAL[k]}</b> <span>${l.length}</span></div>${l.map(row).join("")}`).join("") : `<div class="scount" style="margin-top:30px">Nothing here yet.</div>`}</div>
        <div class="scompose"><button class="auto">Auto${ic(SYM.chevron)}</button><input id="compose" placeholder="Add a note, link, “remember …” or “remind me …”" value="${esc(composer)}"><span class="ret">↩</span></div>`}</main></div>`;
  }

  function sheetHTML(cur: Item, studioMode: boolean) { return pageSheet(cur, studioMode); }
  function render() {
    document.body.className = `sheet pocket-body theme-${settings.theme}`;
    if (settings.theme !== "doodle") {
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.id === "pbody" || a.id === "ptitle")) return;
      const focusId = a?.id, pos = (a as HTMLInputElement)?.selectionStart ?? null;
      root.className = "board studio-root"; root.innerHTML = studioHTML();
      if (focusId) { const el = document.getElementById(focusId) as HTMLInputElement | null; if (el) { el.focus(); if (pos !== null) try { el.setSelectionRange(pos, pos); } catch { /* */ } } }
      wireEditor(); return;
    }
    root.className = "board";
    const a = document.activeElement as HTMLElement | null;
    if (a && (a.id === "pbody" || a.id === "ptitle")) return; // never redraw under the writer
    const focusId = a?.id, pos = (a as HTMLInputElement)?.selectionStart ?? null;
    const notes = section === "note";
    root.innerHTML = `<div class="board-head"><span class="logo">piko<b>.</b></span><span class="summary">${summary()}</span>
      <button class="pill" data-act="theme">${ic(SYM.palette)}${THEMES.find(([t]) => t === settings.theme)?.[1] ?? "Doodle"}</button>
      <button class="pill" data-act="ambient">${ic(SYM.mic)}Ambient</button><button class="pill" data-act="settings">${ic(SYM.sliders)}Settings</button></div>
      <div class="board-body">${notes ? "" : `<div class="col">${card("note", -1.2)}${card("link", 0.9)}${card("file", -0.6)}</div>`}
      <div class="center">${notes ? notesBoard() : section ? expanded(section) : hero()}${notes ? "" : notebook()}</div>
      ${notes ? "" : `<div class="col">${card("reminder", 1.1)}${card("memory", -0.8)}${routines()}</div>`}</div>`;
    if (focusId) { const el = document.getElementById(focusId) as HTMLInputElement | null; if (el) { el.focus(); if (pos !== null) try { el.setSelectionRange(pos, pos); } catch { /* not text */ } } }
    if (notes) wireEditor();
  }
  const localInput = (d: Date) => { const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

  // ---- the note page editor: title above, body below, lists behave as on the Mac ----
  function wireEditor() { if (page) wirePage(page, () => setTimeout(render, 0)); }

  function menu(x: number, y: number, entries: [string, () => void][]) {
    document.querySelector(".drop-menu")?.remove(); const m = document.createElement("div"); m.className = "drop-menu";
    m.style.left = Math.min(x, innerWidth - 190) + "px"; m.style.top = Math.min(y, innerHeight - entries.length * 32 - 10) + "px";
    for (const [l, f] of entries) { const d = document.createElement("div"); d.textContent = l; d.onclick = () => { m.remove(); f(); }; m.append(d); }
    document.body.append(m); setTimeout(() => addEventListener("click", () => m.remove(), { once: true }), 0);
  }
  function setDue(note: Item, loc: number, date: Date | null) { const e = Due.set(date, note.text, loc); if (e) store.update(note.id, (n) => { n.text = n.text.slice(0, e.start) + e.text + n.text.slice(e.start + e.length); }); }
  function addItem() {
    const text = draft.trim(); if (!text && addKind !== "note") return;
    if (addKind === "note") { const n = newItem("note", text); store.add(n); page = n.id; section = "note"; }
    else if (addKind === "link") store.add(newItem("link", /^https?:/.test(text) ? text : "https://" + text));
    else if (addKind === "memory") store.add(newItem("memory", text));
    else if (addKind === "reminder") { const w = (document.getElementById("when") as HTMLInputElement)?.value; const p = parseCapture("remind me to " + text); const due = p.type === "reminder" ? p.date : w ? new Date(w) : new Date(Date.now() + 3600_000); store.add(newItem("reminder", p.type === "reminder" ? p.text : text, { due: due.getTime() })); }
    draft = ""; emit("saved"); render();
  }

  root.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement, g = (a: string) => t.closest<HTMLElement>(`[${a}]`);
    const act = g("data-act")?.dataset.act;
    const done = g("data-done"), item = g("data-item"), tk = g("data-tick"), due = g("data-due"), more = g("data-more"), kind = g("data-kind"), quick = g("data-quick");
    const pg = g("data-page"), pin = g("data-pin"), cp = g("data-copy"), del = g("data-del"), folder = g("data-folder"), v = g("data-v");
    if (done) { store.update(done.dataset.done!, (i) => { i.done = !i.done; }); return; }
    if (tk) { const [id, loc] = tk.dataset.tick!.split(":"); store.update(id, (n) => { if (n.text[+loc] === "☐") n.text = n.text.slice(0, +loc) + "☑" + n.text.slice(+loc + 1); }); return; }
    if (due) { const [id, loc] = due.dataset.due!.split(":"), note = store.items.find((i) => i.id === id); if (!note) return;
      return menu(e.clientX, e.clientY, [...dueChoices().map(([l, d]): [string, () => void] => [l, () => setDue(note, +loc, d)]), ["No date", () => setDue(note, +loc, null)]]); }
    if (item) { const it = store.items.find((i) => i.id === item.dataset.item); if (it?.kind === "note") { page = it.id; section = "note"; render(); } else if (it) { section = it.kind; render(); } return; }
    if (more) { const it = store.items.find((i) => i.id === more.dataset.more); if (!it) return; const entries: [string, () => void][] = [];
      if (it.kind === "file" && it.path) entries.push(["Open", () => invoke("open_path", { path: it.path })]); if (it.kind === "link") entries.push(["Open", () => invoke("open_url", { url: it.text })]);
      entries.push(["Copy", () => navigator.clipboard?.writeText(it.kind === "file" ? it.path ?? it.text : it.text)]);
      if (it.kind === "memory" || it.kind === "link") entries.push(["Edit", () => { const n = window.prompt("Edit", it.text); if (n) store.update(it.id, (i) => { i.text = n; }); }]);
      entries.push(["Delete", () => store.remove(it.id)]); return menu(e.clientX, e.clientY, entries); }
    if (kind) { addKind = kind.dataset.kind as Kind; render(); (document.getElementById("add") as HTMLInputElement | null)?.focus(); return; }
    if (quick) { const q = settings.quick.find((x) => x.id === quick.dataset.quick); if (q) q.kind === "link" ? invoke("open_url", { url: q.target }) : q.kind === "note" ? invoke("open_window", { kind: "sticky", note: q.target }) : invoke("open_path", { path: q.target }); return; }
    if (pg) { page = pg.dataset.page!; render(); return; }
    if (pin) { store.update(pin.dataset.pin!, (i) => { i.pinned = !i.pinned; }); return; }
    if (cp) { const it = store.items.find((i) => i.id === cp.dataset.copy); if (it) navigator.clipboard?.writeText(it.text); emit("say", { text: "Copied", seconds: 2 }); return; }
    if (del) { store.remove(del.dataset.del!); page = null; render(); return; }
    if (folder) { const id = folder.dataset.folder!; return menu(e.clientX, e.clientY, [["No folder", () => store.update(id, (i) => { i.folder = null; })], ...store.folders.map((f): [string, () => void] => [f, () => store.update(id, (i) => { i.folder = f; })]), ["New folder…", () => { const n = window.prompt("Folder name"); if (n) store.update(id, (i) => { i.folder = n; }); }]]); }
    switch (act) {
      case "theme": return menu(e.clientX, e.clientY + 10, THEMES.map(([n, l]): [string, () => void] => [l, () => set("theme", n)]));
      case "ambient": invoke("open_window", { kind: "ambient" }); return;
      case "settings": case "choose": invoke("open_window", { kind: "settings" }); return;
      case "back": section = null; page = null; studio = studio; store.pruneEmptyNotes(); render(); return;
      case "newpage": { const n = newItem("note", ""); store.add(n); page = n.id; render(); (document.getElementById("ptitle") as HTMLInputElement | null)?.focus(); return; }
      case "newfolder": { const n = window.prompt("Folder name"); if (n && page) store.update(page, (i) => { i.folder = n; }); return; }
      case "add": addItem(); return;
      case "files": { const p = await invoke<string[] | null>("pick_files", {}); p?.forEach((x) => store.add(newItem("file", x.split(/[\\/]/).pop()!, { path: x }))); return; }
    }
    const sv = g("data-studio"), so = g("data-sopen");
    if (sv) { const id = sv.dataset.studio!; if (id === "newpage") { const n = newItem("note", ""); store.add(n); page = n.id; } else { studio = id as any; page = null; store.pruneEmptyNotes(); } render(); return; }
    if (so && !done) { const it = store.items.find((i) => i.id === so.dataset.sopen); if (it?.kind === "note") { page = it.id; render(); } else if (it) navigator.clipboard?.writeText(it.text); return; }
    if (v && !t.closest("button")) { section = v.dataset.v === "routines" ? null : (v.dataset.v as Kind); query = ""; render(); }
  });
  root.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "add") draft = t.value; if (t.id === "compose") composer = t.value; if (t.matches("[data-taskentry]")) taskDraft = t.value;
    if (t.id === "q") { query = t.value; render(); } if (t.id === "nq") { noteQuery = t.value; render(); }
  });
  root.addEventListener("keydown", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "add" && e.key === "Enter") addItem();
    if (t.id === "compose" && e.key === "Enter" && t.value.trim()) { const c = parseCapture(t.value);
      if (c.type === "reminder") store.add(newItem("reminder", c.text, { due: c.date.getTime() })); else if (c.type === "link" || c.type === "memory" || c.type === "note") store.add(newItem(c.type, c.text)); else if (c.type === "reminderNeedsTime") { emit("say", { text: "Add a time, like “in 10 min”", seconds: 3 }); return; }
      composer = ""; emit("saved"); render(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); (document.getElementById("q") as HTMLInputElement | null)?.focus(); }
    if (t.matches("[data-taskentry]") && e.key === "Enter" && t.value.trim()) {
      let ln = "☐ " + t.value.trim(); ln = Due.normalize(ln) ?? ln;
      const pageItem = store.items.find((i) => i.kind === "note" && itemTitle(i) === "Tasks");
      if (pageItem) store.update(pageItem.id, (p) => { p.text = p.text.replace(/\n*$/, "") + "\n" + ln; }); else store.add(newItem("note", "Tasks\n" + ln));
      taskDraft = ""; render();
    }
    if (e.key === "Escape" && section) { section = null; render(); }
  });
  // Files dropped anywhere on the pocket are parked.
  import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => getCurrentWebview().onDragDropEvent((ev) => {
    if (ev.payload.type === "drop") { for (const p of ev.payload.paths) store.add(newItem("file", p.split(/[\\/]/).pop()!, { path: p })); emit("gulp"); }
  })).catch(() => {});
  onSettings(render); store.listeners.add(render);
  listen("window-params", () => { const n = new URLSearchParams(location.hash.split("?")[1] ?? "").get("note"); if (n) { page = n; section = "note"; } render(); });
  render();
}
