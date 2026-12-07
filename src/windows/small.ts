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

// ---------- Sticky note ----------
export function startSticky() {
  theme(); onSettings(() => { theme(); });
  document.body.innerHTML = `<div class="sticky surface" style="margin:8px;height:calc(100% - 16px);box-sizing:border-box"><div class="row"><select class="pill" id="pg" aria-label="Page"></select><span class="grow"></span><button class="icbtn" id="exp" title="Open in the pocket" aria-label="Open in the pocket">${ic(SYM.expand)}</button><button class="x-btn" id="x" title="Close (esc)" aria-label="Close note">${ic(SYM.close)}</button></div><div id="ed" style="flex:1;min-height:0"></div></div>`;
  const sel = document.getElementById("pg") as HTMLSelectElement, ed = document.getElementById("ed")!;
  let current: string | null = q().get("note") ?? (settings.lastNote || null);
  const close = () => { invoke("close_window", { kind: "sticky" }); store.pruneEmptyNotes(); };
  const show = (adding = "") => {
    const pages = search(store.items, "", "note"); let page: Item | undefined = pages.find((p) => p.id === current);
    sel.innerHTML = pages.map((p) => `<option value="${p.id}" ${p.id === current ? "selected" : ""}>${esc(itemTitle(p))}</option>`).join("") + `<option value="__new">New page</option>`;
    if (!page) { page = pages[0]; current = page?.id ?? null; if (!page) { const n = newItem("note", ""); store.add(n); current = n.id; page = n; } }
    if (adding) store.update(page.id, (i) => { i.text = i.text + (i.text && !i.text.endsWith("\n") ? "\n" : "") + adding; });
    const fresh = store.items.find((i) => i.id === page!.id)!; const ta = mountEditor(ed, fresh, true); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  };
  sel.onchange = () => { if (sel.value === "__new") { const n = newItem("note", ""); store.add(n); current = n.id; } else current = sel.value; show(); };
  document.getElementById("x")!.onclick = close; document.getElementById("exp")!.onclick = () => { invoke("open_window", { kind: "pocket", note: current }); close(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  show(q().get("adding") ?? "");
  listen("window-params", () => { current = q().get("note") ?? current; show(q().get("adding") ?? ""); });
  void palette; void state; void set;
}
