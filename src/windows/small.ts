// Pet, speech bubble, capture and sticky-note windows.
import { settings, set, onSettings, state, store, palette, type Item } from "../ui/state";
import { invoke, listen, emit, inTauri } from "../ui/tauri";
import { mountWisp, type PetState } from "../ui/wisp";
import { mountEditor } from "../ui/editor";
import { SYM } from "../ui/icons";
const ic = (svg: string) => `<span class="ic">${svg}</span>`;
import { parse as parseCapture } from "../core/parser";
import { newItem, search, title as itemTitle, body as itemBody } from "../core/tasks";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const q = () => new URLSearchParams(location.hash.split("?")[1] ?? "");
const theme = () => { document.body.className = `sheet theme-${settings.theme}`; };

// ---------- Pet ----------
export async function startPet() {
  document.body.className = "pet-body"; document.body.innerHTML = `<div class="petbox" id="pet" role="button" aria-label="Piko"></div>`;
  const box = document.getElementById("pet")!, wisp = mountWisp(box, 96, "idle");
  listen<PetState>("pet-state", (s) => wisp.apply(s)); listen("gulp", () => wisp.gulp());
  let grab: { sx: number; sy: number; wx: number; wy: number } | null = null, moved = false;
  box.addEventListener("pointerdown", async (e) => { if (e.button !== 0) return; box.setPointerCapture(e.pointerId); const p = await invoke<{ x: number; y: number }>("window_pos"); grab = { sx: e.screenX, sy: e.screenY, wx: p?.x ?? 0, wy: p?.y ?? 0 }; moved = false; });
  box.addEventListener("pointermove", (e) => { if (!grab) return; const dx = (e.screenX - grab.sx), dy = (e.screenY - grab.sy); if (!moved && Math.hypot(dx, dy) < 5) return; moved = true; invoke("window_move", { x: Math.round(grab.wx + dx * devicePixelRatio), y: Math.round(grab.wy + dy * devicePixelRatio) }); });
  box.addEventListener("pointerup", async () => { const was = moved; grab = null; if (was) { wisp.land(); await invoke("pet_dropped"); } else invoke("open_window", { kind: "pocket" }); });
  box.addEventListener("contextmenu", (e) => { e.preventDefault(); emit("popup-menu"); });
  // Files dropped on Wisp are parked in the pocket.
  if (inTauri) { const { getCurrentWebview } = await import("@tauri-apps/api/webview"); getCurrentWebview().onDragDropEvent((ev) => {
    const t = ev.payload.type; if (t === "enter" || t === "over") box.classList.add("dropping"); else box.classList.remove("dropping");
    if (t === "drop") { for (const p of ev.payload.paths) store.add(newItem("file", p.split(/[\\/]/).pop()!, { path: p })); wisp.gulp(); emit("say", { text: ev.payload.paths.length > 1 ? "Parked files" : "Parked file", seconds: 2 }); emit("pet-celebrate"); }
  }); }
}

// ---------- Bubble ----------
export function startBubble() {
  document.body.className = "bubble-body"; document.body.innerHTML = `<div class="bubble" id="b"></div>`;
  const b = document.getElementById("b")!;
  listen<{ text: string }>("bubble-text", ({ text }) => { b.textContent = text; b.style.animation = "none"; void b.offsetWidth; b.style.animation = ""; });
}

// ---------- Capture ----------
export function startCapture() {
  theme(); onSettings(theme);
  document.body.innerHTML = `<div class="cap2 surface"><button class="icbtn x" id="x" title="Close (esc)" aria-label="Close">${ic(SYM.close)}</button>
  <textarea id="t" placeholder="Save a note, “remember …” or “remind me …”" aria-label="Capture"></textarea>
  <div class="mid"><span class="tag" id="tag">Note</span><span class="keys">↩ save · ↑↓ pick page · Ctrl+↩ open it · esc</span></div>
  <div id="ch"></div><button id="open" hidden></button></div>`;
  const t = document.getElementById("t") as HTMLTextAreaElement, tag = document.getElementById("tag")!, ch = document.getElementById("ch")!, open = document.getElementById("open")!;
  let target = 0;
  const pages = () => search(store.items, "", "note").slice(0, 5);
  const label = () => { const c = parseCapture(t.value); return c.type === "link" ? "Link" : c.type === "memory" ? "Memory" : c.type === "reminder" ? `Reminder · ${c.date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : c.type === "reminderNeedsTime" ? "Reminder · add a time, like “in 10 min”" : "Note"; };
  const draw = () => {
    tag.textContent = label(); const p = pages();
    ch.innerHTML = [`<div class="opt ${target === 0 ? "on" : ""}" data-n="0">${ic(SYM.compose)}New</div>`, ...p.slice(0, 4).map((pg, i) => `<div class="opt ${target === i + 1 ? "on" : ""}" data-n="${i + 1}">${ic(SYM.page)}Add to “${esc(itemTitle(pg))}”</div>`)].join("");
    const cur = target > 0 ? p[target - 1] : null;
    if (cur) ch.insertAdjacentHTML("beforeend", `<div class="peekpage">${esc(itemBody(cur) ? itemBody(cur).slice(-140) : "This page is empty so far.")}</div>`);
    open.style.display = cur ? "" : "none";
  };
  const close = () => invoke("close_window", { kind: "capture" });
  const commit = () => {
    const text = t.value.trim(); if (!text) return close(); const p = pages();
    if (target > 0 && p[target - 1]) { invoke("open_window", { kind: "sticky", note: p[target - 1].id, adding: text }); return close(); }
    const c = parseCapture(text);
    if (c.type === "reminderNeedsTime") { tag.textContent = "Add a time, like “in 10 min”"; return; }
    if (c.type === "note") store.add(newItem("note", c.text)); else if (c.type === "link") store.add(newItem("link", c.text)); else if (c.type === "memory") store.add(newItem("memory", c.text)); else if (c.type === "reminder") store.add(newItem("reminder", c.text, { due: c.date.getTime() }));
    emit("say", { text: c.type === "reminder" ? "Reminder set" : "Saved", seconds: 2 }); emit("saved"); close();
  };
  t.value = q().get("prefill") ?? ""; draw(); t.focus();
  t.addEventListener("input", draw);
  t.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return close();
    if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); const p = pages()[target - 1]; invoke("open_window", { kind: "sticky", note: p?.id, adding: t.value.trim() }); return close(); }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(); }
    const single = !t.value.includes("\n");
    if (e.key === "ArrowDown" && single) { e.preventDefault(); target = Math.min(pages().length, target + 1); draw(); }
    if (e.key === "ArrowUp" && single) { e.preventDefault(); target = Math.max(0, target - 1); draw(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  document.getElementById("x")!.onclick = close;
  ch.onclick = (e) => { const n = (e.target as HTMLElement).closest<HTMLElement>("[data-n]"); if (!n) return; const i = Number(n.dataset.n); if (i > 0 && pages()[i - 1]) { invoke("open_window", { kind: "sticky", note: pages()[i - 1].id, adding: t.value.trim() }); close(); } else { target = 0; draw(); t.focus(); } };
  open.onclick = () => { const p = pages()[target - 1]; if (p) { invoke("open_window", { kind: "sticky", note: p.id, adding: t.value.trim() }); close(); } };
  listen("window-params", () => { t.value = q().get("prefill") ?? t.value; t.focus(); });
  listen("focus-capture", () => t.focus());
}

// ---------- Sticky note (as on the Mac: a page menu, then the page itself) ----------
export async function startSticky() {
  const { pageSheet, wirePage } = await import("./pocket");
  let current: string | null = q().get("note") ?? (settings.lastNote || null);
  const close = () => { store.pruneEmptyNotes(); invoke("close_window", { kind: "sticky" }); };
  const draw = (adding = "") => {
    document.body.className = `sheet theme-${settings.theme}`;
    const a = document.activeElement as HTMLElement | null; if (a && (a.id === "pbody" || a.id === "ptitle") && !adding) return;
    const pages = search(store.items, "", "note");
    let page = pages.find((p) => p.id === current) ?? pages[0];
    if (!page) { page = newItem("note", ""); store.add(page); }
    current = page.id;
    if (adding) store.update(page.id, (i) => { i.text = i.text + (i.text && !i.text.endsWith("\n") ? "\n" : "") + adding; });
    page = store.items.find((i) => i.id === current)!;
    document.body.innerHTML = `<div class="sticky2"><div class="top"><button class="pagepick" id="pick">${ic(SYM.page)}<span>${esc(itemTitle(page))}</span>${ic(SYM.chevron)}</button><span style="flex:1"></span>
      <span class="icbtn" id="exp" title="Open in the pocket">${ic(SYM.expand)}</span><span class="icbtn" id="x" title="Close (esc)">${ic(SYM.close)}</span></div>
      <div class="sheetpane" style="flex:1;display:flex;flex-direction:column;gap:6px">${pageSheet(page, true)}</div></div>`;
    wirePage(page.id, () => {});
    const b = document.getElementById("pbody") as HTMLTextAreaElement; b.focus(); b.setSelectionRange(b.value.length, b.value.length);
  };
  const menu = (x: number, y: number, entries: [string, () => void][]) => {
    document.querySelector(".drop-menu")?.remove(); const m = document.createElement("div"); m.className = "drop-menu"; m.style.left = x + "px"; m.style.top = y + "px";
    for (const [l, f] of entries) { const d = document.createElement("div"); d.textContent = l; d.onclick = () => { m.remove(); f(); }; m.append(d); }
    document.body.append(m); setTimeout(() => addEventListener("click", () => m.remove(), { once: true }), 0);
  };
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, g = (s2: string) => t.closest<HTMLElement>(s2);
    if (g("#x")) return close();
    if (g("#exp")) { invoke("open_window", { kind: "pocket", note: current }); return close(); }
    if (g("#pick")) { const r = g("#pick")!.getBoundingClientRect(); return menu(r.left, r.bottom + 4, [...search(store.items, "", "note").map((p): [string, () => void] => [itemTitle(p), () => { current = p.id; draw(); }]), ["New page", () => { const n = newItem("note", ""); store.add(n); current = n.id; draw(); }]]); }
    const pin = g("[data-pin]"), cp = g("[data-copy]"), del = g("[data-del]"), folder = g("[data-folder]");
    if (pin) store.update(pin.dataset.pin!, (i) => { i.pinned = !i.pinned; });
    if (cp) { const it = store.items.find((i) => i.id === cp.dataset.copy); if (it) navigator.clipboard?.writeText(it.text); }
    if (del) { store.remove(del.dataset.del!); current = null; draw(); }
    if (folder) { const r = folder.getBoundingClientRect(), id = folder.dataset.folder!; menu(r.left, r.bottom + 4, [["No folder", () => store.update(id, (i) => { i.folder = null; })], ...store.folders.map((f): [string, () => void] => [f, () => store.update(id, (i) => { i.folder = f; })]), ["New folder…", () => { const n = window.prompt("Folder name"); if (n) store.update(id, (i) => { i.folder = n; }); }]]); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  onSettings(() => draw());
  draw(q().get("adding") ?? "");
  listen("window-params", () => { current = q().get("note") ?? current; draw(q().get("adding") ?? ""); });
  void palette; void state; void set; void mountEditor;
}
