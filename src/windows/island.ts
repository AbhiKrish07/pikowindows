// The top-of-screen island: closed pill, peek, and the open shelf of widgets.
import { settings, set, onSettings, state, onMedia, onPalette, palette, store, elapsed, onLyrics, lyrics, type IslandWidgetId, type QuickItem } from "../ui/state";
import { invoke, listen, emit } from "../ui/tauri";
import { ICON, SYM } from "../ui/icons";
import { mountWisp } from "../ui/wisp";
import { open as openTasks, find } from "../core/tasks";
import * as Due from "../core/due";
import { onShiftReturn } from "../core/lists";
import { parse as parseCapture } from "../core/parser";
import { newItem, title as itemTitle } from "../core/tasks";
import { usageApps } from "../core/misc";

type Mode = "closed" | "peek" | "open";
type Tab = "home" | "shelf" | "clips";

const WIDGETS: { id: IslandWidgetId; title: string; width: number }[] = [
  { id: "music", title: "Music", width: 268 }, { id: "today", title: "Calendar", width: 190 }, { id: "shortcuts", title: "Quick access", width: 168 },
  { id: "note", title: "Quick note", width: 150 }, { id: "focus", title: "Focus", width: 124 }, { id: "clock", title: "Clock", width: 120 },
  { id: "files", title: "Files", width: 150 }, { id: "recent", title: "Recent", width: 170 }, { id: "apps", title: "Task manager", width: 170 },
  { id: "system", title: "System", width: 134 }, { id: "bluetooth", title: "Bluetooth", width: 170 }, { id: "sound", title: "App sound", width: 210 },
  { id: "tasks", title: "Tasks", width: 200 },
];
const W = (id: IslandWidgetId) => WIDGETS.find((w) => w.id === id)!;
const totalWidth = (list: IslandWidgetId[]) => list.reduce((a, id) => a + W(id).width + 16, 24) + Math.max(0, list.length - 1) * 7;

const TOP = 28;
const maxWidth = () => window.screen.availWidth - 16;
function rows(list: IslandWidgetId[], within: number): IslandWidgetId[][] {
  const out: IslandWidgetId[][] = [];
  for (const w of list) { const last = out[out.length - 1]; if (last && totalWidth([...last, w]) <= within) last.push(w); else out.push([w]); }
  return out;
}

let mode: Mode = "closed";
let tab: Tab = "home";
let editing = false;
let pinned = false;
let hoverTimer: number | undefined;
let focusEnd: number | null = null, focusLeft = 25 * 60;
let running: string | null = null;
let meters: any = null, btList: any[] = [], mixList: any[] = [], btLoaded = false;
const btSymbol = (d: any) => { const k = (d.kind + " " + d.name).toLowerCase(); return k.includes("buds") || k.includes("airpods") || k.includes("head") ? SYM.wave : SYM.speaker; };
let dragSeek: number | null = null;
let thought = "";
let taskDraft = "";
let root: HTMLElement;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const clock = (s: number) => { const n = Math.round(s); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };
const fmtTime = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function size(): { w: number; h: number } {
  if (mode === "closed") return { w: 200, h: TOP };
  if (mode === "peek") return { w: Math.min(580, maxWidth()), h: TOP + 132 };
  const r = rows(settings.widgets, maxWidth());
  const wanted = Math.max(editing ? 940 : 600, ...r.map(totalWidth), 0);
  return { w: Math.min(wanted, maxWidth()), h: Math.max(TOP, 38) + 180 + Math.max(0, r.length - 1) * 169 + (editing ? 42 : 0) };
}

/** Grows the window first and shrinks it after the animation, so the shape never gets clipped. */
let fitTimer: number | undefined;
function layout(shrinkNow = false) {
  const s = size();
  const activatable = mode === "open";
  const pill = settings.pillIsland;
  const outer = { w: s.w, h: s.h };
  invoke("island_resize", { width: outer.w, height: outer.h, activatable, gap: pill ? 6 : 0 });
  root.style.width = s.w + "px"; root.style.height = s.h + "px";
  void shrinkNow; clearTimeout(fitTimer);
}

function setMode(next: Mode, nextTab?: Tab) {
  clearTimeout(hoverTimer);
  pinned = next === "open";
  if (nextTab) tab = nextTab;
  if (next !== "open" && editing) editing = false;
  const old = mode;
  mode = next;
  const grow = size();
  // The window is big enough for both shapes while the shape animates, then fits the new one.
  if (old !== next) {
    const prev = { w: parseFloat(root.style.width) || 200, h: parseFloat(root.style.height) || TOP };
    invoke("island_resize", { width: Math.max(grow.w, prev.w), height: Math.max(grow.h, prev.h), activatable: next === "open", gap: settings.pillIsland ? 6 : 0 });
    root.style.width = grow.w + "px"; root.style.height = grow.h + "px";
    clearTimeout(fitTimer); fitTimer = window.setTimeout(() => layout(), 450);
  }
  render();
  emit("island-mode", next);
  if (next === "open") { startPolling(); } else if (next === "closed") { stopPolling(); (document.activeElement as HTMLElement | null)?.blur(); }
}
const later = (ms: number, f: () => void) => { clearTimeout(hoverTimer); hoverTimer = window.setTimeout(f, ms); };

// ---------- rendering ----------
const iconBtn = (name: keyof typeof ICON, label: string, act: string, extra = "", cls = "") =>
  `<button class="icon ${cls}" data-act="${act}" ${extra} title="${label}" aria-label="${label}">${ICON[name]}</button>`;

function coverHTML(sz: number, big = true) {
  const src = state.artwork;
  const inner = src ? `<img src="${src}" alt="">` : `<span class="note" style="width:${sz * 0.42}px;height:${sz * 0.42}px;display:flex">${SYM.music}</span>`;
  return `<div class="cover" data-act="openPlayer" title="Open the app that is playing" style="width:${sz}px;height:${sz}px;border-radius:${sz * 0.18}px">${inner}${big && sz > 60 && state.media?.appName ? `<span class="appbadge" style="background:${/spotify/i.test(state.media.appName) ? "#1db954" : /music|itunes/i.test(state.media.appName) ? "#fa2d48" : "#5b6cf0"}" title="Playing in ${esc(state.media.appName)}">${SYM.wave}</span>` : ""}</div>`;
}

function scrubHTML(remaining = false) {
  return `<div class="scrub" data-scrub><div class="bar" data-bar><div class="track"></div><div class="fill"></div><div class="knob"></div></div><div class="times" style="${remaining ? "font-size:12px" : ""}"><span data-t0>00:00</span><span data-t1>00:00</span></div></div>`;
}
function transportHTML(size: number, gap: number) {
  const playing = state.media?.playing;
  return `<div class="transport" style="gap:${gap}px">${iconBtn("prev", "Previous track", "prev", `style="font-size:${size}px"`)}${iconBtn(playing ? "pause" : "play", "Play or pause", "toggle", `style="font-size:${size + 4}px"`)}${iconBtn("next", "Next track", "next", `style="font-size:${size}px"`)}</div>`;
}

function render() {
  const s = size();
  const pill = settings.pillIsland;
  const radius = mode === "closed" ? 12 : mode === "peek" ? 20 : 28;
  const top = pill ? (mode === "closed" ? TOP / 2 : radius) : 0;
  const bottom = pill && mode === "closed" ? TOP / 2 : radius;
  root.style.borderRadius = `${top}px ${top}px ${bottom}px ${bottom}px`;
  root.style.width = s.w + "px"; root.style.height = s.h + "px";
  root.className = `island ${settings.islandFont === "serif" ? "serif" : settings.islandFont === "mono" ? "mono" : settings.islandFont === "rounded" ? "rounded" : ""} ${mode === "closed" && !pill ? "" : "glassy"} ${mode === "peek" && !pill ? "peeking" : ""}`;
  root.style.setProperty("--glow", state.media ? palette.glow.replace(/[\d.]+\)$/, "0.22)") : "transparent");
  if (document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) && mode === "open") { updateLive(); return; }
  let skin = "";
  if (settings.islandSkin === "art" && palette.backdrop) skin = `<div class="skin" style="background-image:url(${palette.backdrop})"></div><div class="shade"></div>`;
  else if (settings.islandSkin === "picture" && settings.picturePath) skin = `<div class="skin" data-wall></div><div class="shade"></div>`;
  else skin = `<div class="glow"></div>`;
  const glass = mode === "closed" && !pill ? "" : `<div class="glass">${skin}${!pill ? '<div class="fade"></div>' : ""}</div><div class="rim"></div>`;
  let body = "";
  if (mode === "closed") body = closedHTML();
  else if (mode === "peek") body = closedHTML() + peekHTML();
  else body = toolbarHTML() + (editing ? trayHTML() : "") + openHTML();
  const html = `${glass}<div class="content mode-${mode}">${body}</div>`;
  if (html === lastHTML) { updateLive(); return; }
  lastHTML = html;
  root.innerHTML = html;
  const wispHost = root.querySelector<HTMLElement>("[data-wisp]");
  if (wispHost) mountWisp(wispHost, TOP - 4, petState);
  updateLive();
  hookArrange();
  if (settings.islandSkin === "picture") invoke<string | null>("image_data", { path: settings.picturePath }).then((d) => { const el = root.querySelector<HTMLElement>("[data-wall]"); if (el && d) el.style.backgroundImage = `url(${d})`; });
}
let lastHTML = "";
let petState: "idle" | "busy" | "happy" | "sleeping" = "idle";

function closedHTML() {
  const m = state.media;
  return `<div class="closed-row" data-act="open">${m ? coverHTML(TOP - 6, false).replace('data-act="openPlayer"', "") : `<div data-wisp style="width:${TOP}px;height:${TOP}px"></div>`}
  ${focusEnd ? `<span class="count" data-focus-small>${clock(Math.max(0, (focusEnd - Date.now()) / 1000))}</span>` : m ? `<div class="eq ${m.playing ? "on" : ""}"><i></i><i></i><i></i><i></i></div>` : `<span class="count">${store.items.length}</span>`}</div>`;
}
function nextReminder() { return reminders()[0]; }
function reminders() { return store.items.filter((i) => i.kind === "reminder" && !i.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity)); }
function peekHTML() {
  const m = state.media, nr = nextReminder();
  return `<div class="peek" data-act="open">${coverHTML(92)}<div class="info"><div class="title">${esc(m?.title ?? "Nothing playing")}</div>
  <div class="sub dim" data-singer>${esc(singer ?? m?.artist ?? "Your music")}</div>${scrubHTML()}
  <div class="row">${transportHTML(17, 22)}<span class="dim" style="font-size:11px;max-width:190px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${nr ? `<span style="display:inline-flex;width:11px;height:11px;vertical-align:-1px;margin-right:4px">${SYM.alarm}</span>${esc(nr.text)} · ${fmtTime(new Date(nr.due ?? Date.now()))}` : `${store.items.length} in pocket`}</span></div></div></div>`;
}
let singer: string | null = null;

function toolbarHTML() {
  const tabs: [Tab, keyof typeof ICON, string][] = [["home", "home", "Home"], ["shelf", "tray", "File shelf"], ["clips", "clip", "Recent saves"]];
  return `<div class="toolbar">${tabs.map(([t, i, l]) => iconBtn(i, l, "tab:" + t, "", tab === t ? "active" : "")).join("")}<span class="spacer"></span>
  ${running ? `<span class="running dim">${esc(running)}</span>` : ""}${iconBtn("sliders", "Customise widgets", "edit", "", editing ? "active" : "")}${iconBtn("mic", "Ambient mode", "ambient")}${iconBtn("moon", "Start screen saver", "saver")}${iconBtn("window", "Open pocket", "pocket")}${iconBtn("gear", "Settings", "settings")}${iconBtn("close", "Close", "close")}</div>`;
}
function trayHTML() {
  const free = WIDGETS.filter((w) => !settings.widgets.includes(w.id));
  return `<div class="tray"><span style="font-size:11px;opacity:.5">Drag to arrange</span>${free.map((w) => `<span class="chip" data-act="add:${w.id}" title="Click to add">${w.title}</span>`).join("")}</div>`;
}
function openHTML() {
  if (tab === "shelf") return shelfHTML();
  if (tab === "clips") return clipsHTML();
  if (!settings.widgets.length) return `<div class="home" style="align-items:center;justify-content:center"><button class="pill" data-act="edit">Add widgets</button></div>`;
  return `<div class="home" data-home>${rows(settings.widgets, maxWidth()).map((r) => `<div class="wrow">${r.map((id) => `<div class="tile ${id === "music" && r.length > 1 ? "music" : ""} ${editing ? "editing" : ""}" data-w="${id}" style="min-width:${W(id).width}px;${id === "music" && r.length > 1 ? `width:${W(id).width}px` : ""}">${widgetHTML(id)}${editing ? `<button class="x icon" data-act="remove:${id}" aria-label="Remove ${W(id).title}">${ICON.xcircle}</button>` : ""}</div>`).join("")}</div>`).join("")}</div>`;
}

function widgetHTML(id: IslandWidgetId): string {
  const m = state.media;
  switch (id) {
    case "music": return `<div class="music-w">${coverHTML(118)}<div class="meta"><div class="title">${esc(m?.title ?? "Nothing playing")}</div><div class="sub dim">${esc(m?.artist ?? "Play something")}</div><div style="margin-top:6px">${scrubHTML()}</div><div style="margin-top:4px;display:flex;justify-content:center">${transportHTML(17, 26)}</div></div></div>`;
    case "today": {
      const agenda = [...reminders().map((r) => ({ title: r.text, time: new Date(r.due ?? Date.now()), color: "#f2a33c", id: r.id, reminder: true })),
        ...openTasks(store.items).filter((t) => t.due).map((t) => ({ title: t.text, time: t.due!, color: "#5cc8ff", id: t.noteID, reminder: false }))].sort((a, b) => a.time.getTime() - b.time.getTime());
      const now = new Date();
      const day = (o: number) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o); return `<div class="${o === 0 ? "today" : ""}"><span>${d.toLocaleDateString([], { weekday: "short" })}</span><b>${d.getDate()}</b></div>`; };
      return `<div style="display:flex;justify-content:space-between;align-items:center"><h4>${now.toLocaleDateString([], { month: "long" })}</h4>${iconBtn("plus", "New reminder", "newReminder", 'style="font-size:11px"')}</div>
      ${agenda.length ? "" : `<div class="small dim">No reminders yet.</div>`}
      ${agenda.slice(0, 2).map((a) => `<div class="agenda" style="margin-bottom:6px"><div class="bar" style="background:${a.color}"></div><div style="min-width:0;flex:1"><div class="t">${esc(a.title)}</div><div class="when dim">${sameDay(a.time, now) ? fmtTime(a.time) : a.time.toLocaleDateString([], { weekday: "short" }) + " " + fmtTime(a.time)}</div></div>${a.reminder ? iconBtn("circle", "Mark done", "done:" + a.id, 'style="font-size:11px"') : ""}</div>`).join("")}
      <div class="days">${day(-1)}${day(0)}${day(1)}</div>`;
    }
    case "shortcuts": return `<h4>Quick access</h4><div class="quick-grid">${settings.quick.slice(0, 5).map((q) => `<div class="q" data-act="quick:${q.id}" data-ctx="quick:${q.id}" title="${esc(q.title)}"><div class="face" ${q.kind === "link" || q.kind === "note" ? `style="background:linear-gradient(${grad(q.title)})"` : ""}>${q.kind === "app" || q.kind === "file" ? `<img data-icon="${esc(q.target)}" alt="">` : q.kind === "link" ? ICON.globe : ICON.doc}</div><span>${esc(q.title)}</span></div>`).join("")}
      <div class="q add" data-act="quickAdd" title="Add a shortcut to a note, app, folder or link"><div class="face">${ICON.plus}</div><span class="dim">Add</span></div></div>
      ${settings.quick.length ? "" : `<div class="tiny dim" style="margin-top:6px">Shortcuts to your notes, apps and folders. Drop one here.</div>`}`;
    case "note": { const last = store.items.find((i) => i.kind !== "file");
      return `<div class="small dim" style="font-size:12px;margin-bottom:6px">What’s on your mind?</div><textarea class="field" rows="2" data-thought placeholder="Type and press Return">${esc(thought)}</textarea>
      ${last ? `<div style="font-size:12px;margin-top:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(last.text)}</div><div class="tiny dim" data-ago="${last.created}">${ago(last.created)}</div>` : ""}<div style="margin-top:auto;height:3px;border-radius:2px;background:#3ddc97"></div>`; }
    case "focus": return `<div class="focus-w"><span class="focus-pill"><span style="width:11px;height:11px;display:inline-flex">${ICON.brain}</span>Focus</span><div class="time" data-focus>${clock(focusEnd ? Math.max(0, (focusEnd - Date.now()) / 1000) : focusLeft)}</div>
      <div class="ctl">${iconBtn("refresh", "Reset timer", "focusReset", 'style="font-size:12px"')}<button class="go" data-act="focusToggle" aria-label="${focusEnd ? "Pause focus" : "Start focus"}">${focusEnd ? ICON.pause : ICON.play}</button>${iconBtn("plus", "Add five minutes", "focusAdd", 'style="font-size:12px"')}</div></div>`;
    case "clock": { const d = new Date(); return `<div class="clock-w"><div class="big" data-clock>${fmtTime(d)}</div><div class="d">${d.toLocaleDateString([], { weekday: "long" })}</div><div class="m">${d.toLocaleDateString([], { day: "numeric", month: "long" })}</div></div>`; }
    case "files": return listHTML("Files", store.items.filter((i) => i.kind === "file"), "Drop a file here");
    case "recent": return listHTML("Recent", store.items.filter((i) => i.kind !== "file"), "Nothing yet");
    case "apps": return `<h4>Your busiest apps</h4>${meters && meters.error ? `<div class="small dim">${esc(meters.error)}</div>` : meters ? usageApps(meters.readings, meters.visible?.length ? new Set(meters.visible) : undefined, 4).map((a) => `<div class="appu"><img class="aic" data-icon="${esc(a.path)}" alt=""><span class="n">${esc(a.name)}</span><span class="v" style="color:${a.cpu >= 100 ? "#ef7d63" : a.cpu >= 60 ? "#e9a23b" : a.cpu >= 40 ? "#e6c64a" : "#fff"}">${a.cpu < 10 ? a.cpu.toFixed(1) : a.cpu.toFixed(0)}%</span></div>`).join("") : `<div class="small dim">Measuring…</div>`}`;
    case "system": { const M = (l: string, v: number | null) => v === null ? "" : `<div class="meter2"><div class="top"><span>${l}</span><b>${Math.round(v)}%</b></div><div class="bar"><i style="width:${Math.min(100, v)}%;${l !== "CPU" && l !== "Memory" && l !== "Disk" && v < 20 ? "background:#ef7d63" : ""}"></i></div></div>`;
      return `<h4>System</h4>${meters ? M("CPU", meters.cpu) + M("Memory", meters.memory) + M("Disk", meters.disk) + M(meters.charging ? "Charging" : "Battery", meters.battery ?? null) : `<div class="small dim">Measuring…</div>`}`; }
    case "bluetooth": return `<div class="whead"><h4>Bluetooth</h4><button class="icon gear" data-act="bt:settings" aria-label="Bluetooth settings">${ICON.gear}</button></div>${btList.length ? btList.slice(0, 4).map((d) => `<div class="bt2" data-act="bt:${esc(d.id)}" title="${d.connected ? "Connected" : "Not connected. Opens Bluetooth settings"}"><span class="bti ${d.connected ? "on" : ""}">${btSymbol(d)}</span><span class="btt"><b>${esc(d.name)}</b><small>${esc(d.battery.length ? d.battery.join(" · ") : d.connected ? "Connected" : "Not connected")}</small></span></div>`).join("") : `<div class="small dim">${btLoaded ? "No paired devices found." : "Looking…"}</div>`}`;
    case "sound": return `<div class="whead"><h4>App sound</h4>${mixList.some((a) => a.volume < 1 || a.muted) ? `<button class="reset" data-act="mixreset">Reset</button>` : ""}</div>${mixList.length ? mixList.slice(0, 4).map((a) => `<div class="mix2"><button class="mi ${a.muted || a.volume === 0 ? "off" : ""}" data-act="mute:${esc(a.id)}" title="${esc(a.name)}: mute or restore">${a.path ? `<img data-icon="${esc(a.path)}" alt="">` : `<span class="mono2">${esc(a.name[0] ?? "?")}</span>`}${a.muted || a.volume === 0 ? `<i>${SYM.mute}</i>` : ""}</button><input type="range" min="0" max="100" value="${Math.round((a.muted ? 0 : a.volume) * 100)}" data-mix="${esc(a.id)}" aria-label="${esc(a.name)} volume"><span class="v" data-mixv="${esc(a.id)}">${Math.round((a.muted ? 0 : a.volume) * 100)}</span></div>`).join("") : `<div class="small dim">Nothing is making sound.</div>`}`;
    case "tasks": { const open = openTasks(store.items);
      return `<h4>Tasks</h4>${open.length ? "" : `<div class="small dim">All done. Add one below.</div>`}${open.slice(0, 3).map((t) => `<div class="task"><span class="box" data-act="tick:${t.noteID}:${t.location}" title="Tick" style="display:inline-flex;width:13px;height:13px;margin-top:1px">${SYM.box}</span><div class="tt"><div>${esc(t.text)}</div>${t.due ? `<div class="dt">${dueLabel(t.due)}</div>` : t.detail ? `<div class="dt">${esc(t.detail)}</div>` : ""}</div></div>`).join("")}
      <input class="field" style="margin-top:auto;font-size:11px;padding:6px 8px" data-taskentry placeholder="Add a task… @5pm" value="${esc(taskDraft)}">`; }
  }
}
function listHTML(t: string, items: any[], empty: string) {
  return `<h4>${t}</h4>${items.length ? "" : `<div class="small dim">${empty}</div>`}${items.slice(0, 4).map((i) => `<div class="list-item" data-act="item:${i.id}">${i.kind === "note" ? ICON.note : i.kind === "link" ? ICON.link : ICON.doc}<span style="margin-left:4px">${esc(i.kind === "note" ? itemTitle(i) : i.text)}</span></div>`).join("")}`;
}
function shelfHTML() {
  const files = store.items.filter((i) => i.kind === "file");
  if (!files.length) return `<div class="shelf"><div class="empty"><div style="width:26px;height:26px;display:flex">${SYM.arrowDown}</div>Drop files here. Wisp holds on to them.</div></div>`;
  return `<div class="shelf">${files.map((f) => `<div class="file" data-act="file:${f.id}" data-ctx="file:${f.id}" title="${esc(f.path ?? "")}"><div class="ic">${ICON.doc}</div><div>${esc(f.text)}</div></div>`).join("")}</div>`;
}
function clipsHTML() {
  const recent = store.items.filter((i) => i.kind !== "file").slice(0, 8);
  if (!recent.length) return `<div class="home" style="align-items:center;justify-content:center"><span class="dim">Nothing saved yet.</span></div>`;
  return `<div class="clips">${recent.map((i) => `<button class="clip" data-act="copy:${i.id}" title="Copy"><div class="k">${i.kind[0].toUpperCase() + i.kind.slice(1)}</div><div class="tx">${esc(i.text)}</div></button>`).join("")}</div>`;
}
const grad = (name: string) => { const sets = [["#ffb03a", "#f2456b"], ["#52e5ff", "#2b6cf6"], ["#8f7bff", "#4a2fd6"], ["#9be15d", "#12b886"], ["#ff6fa8", "#8b2fc9"]]; let n = 0; for (const c of name) n += c.codePointAt(0)!; return "180deg," + sets[n % sets.length].join(","); };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
function dueLabel(d: Date) { const now = new Date(), t = fmtTime(d); const day = (o: number) => sameDay(d, new Date(now.getFullYear(), now.getMonth(), now.getDate() + o));
  return day(0) ? `Today ${t}` : day(1) ? `Tomorrow ${t}` : day(-1) ? `Yesterday ${t}` : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + t; }
function ago(ms: number) { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} hr ago` : `${Math.floor(s / 86400)} days ago`; }

// ---------- live updates without re-rendering (timeline, clock, focus) ----------
function updateLive() {
  const total = state.media?.duration ?? 0;
  const done = dragSeek !== null ? dragSeek * total : elapsed(state.media);
  const share = total > 0 ? Math.min(1, done / total) : 0;
  root.querySelectorAll<HTMLElement>("[data-scrub]").forEach((el) => {
    el.querySelector<HTMLElement>(".fill")!.style.width = share * 100 + "%";
    const bar = el.querySelector<HTMLElement>("[data-bar]")!, knob = el.querySelector<HTMLElement>(".knob")!;
    knob.style.left = share * bar.clientWidth + "px";
    el.querySelector("[data-t0]")!.textContent = clock(done);
    el.querySelector("[data-t1]")!.textContent = clock(total);
  });
  const f = root.querySelector("[data-focus]"); if (f) f.textContent = clock(focusEnd ? Math.max(0, (focusEnd - Date.now()) / 1000) : focusLeft);
  const fs = root.querySelector("[data-focus-small]"); if (fs && focusEnd) fs.textContent = clock(Math.max(0, (focusEnd - Date.now()) / 1000));
  const c = root.querySelector("[data-clock]"); if (c) c.textContent = fmtTime(new Date());
  const sg = root.querySelector("[data-singer]"); if (sg) sg.textContent = singer ?? state.media?.artist ?? "Your music";
  root.querySelectorAll<HTMLImageElement>("img[data-icon]").forEach((img) => { if (img.src) return; invoke<string | null>("file_icon", { path: img.dataset.icon }).then((u) => { if (u) img.src = u; else { const f = document.createElement("span"); if (img.classList.contains("aic")) { const n = (img.closest(".appu")?.querySelector(".n")?.textContent ?? "?").trim(); f.className = "aic mono"; f.textContent = n[0]?.toUpperCase() ?? "?"; f.style.background = `hsl(${[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 360},55%,45%)`; } else { f.style.cssText = "display:flex;width:60%;height:60%;margin:auto"; f.innerHTML = SYM.doc; } img.replaceWith(f); }; }); });
}

// ---------- polling widgets that need the system ----------
let pollers: number[] = [];
let metersBusy = false;
async function readMeters() {
  if (metersBusy) return; metersBusy = true;
  try { meters = (await invoke("meters")) ?? { error: "Could not read the system." }; } catch (e) { meters = { error: String(e) }; } finally { metersBusy = false; }
}
function startPolling() {
  stopPolling();
  const tickers: [IslandWidgetId, () => Promise<void>, number][] = [
    ["apps", readMeters, 3000], ["system", readMeters, 3000],
    ["bluetooth", async () => { btList = (await invoke<any[]>("bluetooth_list")) ?? []; btLoaded = true; }, 30000],
    ["sound", async () => { mixList = (await invoke<any[]>("mixer_list")) ?? []; }, 1000],
  ];
  for (const [id, fn, every] of tickers) {
    if (!settings.widgets.includes(id)) continue;
    const run = async () => { if (mode !== "open" || tab !== "home") return; await fn(); if (!(document.activeElement as HTMLElement | null)?.matches?.("input[type=range],input,textarea")) render(); };
    run(); pollers.push(window.setInterval(run, every));
  }
}
function stopPolling() { pollers.forEach(clearInterval); pollers = []; }

// ---------- actions ----------
async function say(text: string, seconds = 2) { emit("say", { text, seconds }); }
function save(text: string) {
  const c = parseCapture(text);
  switch (c.type) {
    case "empty": return false;
    case "note": store.add(newItem("note", c.text)); break;
    case "link": store.add(newItem("link", c.text)); break;
    case "memory": store.add(newItem("memory", c.text)); break;
    case "reminder": store.add(newItem("reminder", c.text, { due: c.date.getTime() })); say("Reminder set"); break;
    case "reminderNeedsTime": say("Add a time, like “in 10 min”", 3); return false;
  }
  emit("saved"); return true;
}
function addTask(text: string) {
  const t = text.trim(); if (!t) return;
  // A task goes in the last note page, or a new "Tasks" page.
  let line = "☐ " + t;
  const norm = Due.normalize(line); if (norm) line = norm;
  const page = store.items.find((i) => i.kind === "note" && itemTitle(i) === "Tasks") ?? store.items.find((i) => i.kind === "note" && i.id === settings.lastNote);
  if (page) store.update(page.id, (p) => { p.text = p.text + (p.text.endsWith("\n") || !p.text ? "" : "\n") + line; });
  else store.add(newItem("note", "Tasks\n" + line));
}
function tickTask(noteID: string, location: number) {
  store.update(noteID, (n) => { if (n.text[location] === "☐") n.text = n.text.slice(0, location) + "☑" + n.text.slice(location + 1); });
}
function focusToggle() {
  if (focusEnd) { focusLeft = Math.max(0, (focusEnd - Date.now()) / 1000); focusEnd = null; }
  else { if (focusLeft <= 0) focusLeft = 25 * 60; focusEnd = Date.now() + focusLeft * 1000; }
  emit("focus", { running: !!focusEnd }); render();
}
setInterval(() => {
  if (focusEnd && Date.now() >= focusEnd) { focusEnd = null; focusLeft = 25 * 60; emit("focus", { running: false }); say("Focus session done. Nice work!", 5); emit("celebrate"); render(); }
  updateLive();
}, 1000);

function onAction(act: string, ev: Event) {
  const [name, ...rest] = act.split(":"); const arg = rest.join(":");
  switch (name) {
    case "open": if (mode !== "open") setMode("open"); break;
    case "close": setMode("closed"); break;
    case "tab": tab = arg as Tab; render(); if (tab === "home") startPolling(); break;
    case "edit": tab = "home"; editing = !editing; layoutAfterEdit(); break;
    case "add": set("widgets", [...settings.widgets, arg as IslandWidgetId]); layoutAfterEdit(); break;
    case "remove": set("widgets", settings.widgets.filter((w) => w !== arg)); layoutAfterEdit(); break;
    case "ambient": setMode("closed"); invoke("open_window", { kind: "ambient" }); break;
    case "saver": setMode("closed"); emit("start-saver"); break;
    case "pocket": setMode("closed"); invoke("open_window", { kind: "pocket" }); break;
    case "settings": setMode("closed"); invoke("open_window", { kind: "settings" }); break;
    case "prev": invoke("media_control", { action: "previous" }); break;
    case "next": invoke("media_control", { action: "next" }); break;
    case "toggle": invoke("media_control", { action: "toggle" }); break;
    case "openPlayer": invoke("media_control", { action: "open" }); break;
    case "focusToggle": focusToggle(); break;
    case "focusReset": focusEnd = null; focusLeft = 25 * 60; emit("focus", { running: false }); render(); break;
    case "focusAdd": if (focusEnd) focusEnd += 5 * 60000; else focusLeft += 5 * 60; render(); break;
    case "newReminder": setMode("closed"); invoke("open_window", { kind: "capture", prefill: "remind me to " }); break;
    case "done": store.update(arg, (i) => { i.done = true; }); break;
    case "tick": { const [id, loc] = arg.split(":"); tickTask(id, Number(loc)); break; }
    case "quickAdd": quickMenu(ev as MouseEvent); break;
    case "quick": { const q = settings.quick.find((x) => x.id === arg); if (q) openQuick(q); break; }
    case "item": { const it = store.items.find((i) => i.id === arg); if (!it) break; if (it.kind === "note") { setMode("closed"); invoke("open_window", { kind: "sticky", note: it.id }); } else { navigator.clipboard?.writeText(it.text); say("Copied"); } break; }
    case "copy": { const it = store.items.find((i) => i.id === arg); if (it) { navigator.clipboard?.writeText(it.text); say("Copied"); } break; }
    case "file": { const it = store.items.find((i) => i.id === arg); if (it?.path) invoke("open_path", { path: it.path }); break; }
    case "bt": invoke("bluetooth_open_settings"); break;
    case "mixreset": for (const a of mixList) { a.volume = 1; a.muted = false; invoke("mixer_set", { id: a.id, volume: 1 }); invoke("mixer_mute", { id: a.id, muted: false }); } render(); break;
    case "mute": { const a = mixList.find((x) => x.id === arg); if (a) { if (a.volume === 0) { a.volume = 1; invoke("mixer_set", { id: a.id, volume: 1 }); } a.muted = !a.muted && a.volume > 0 ? true : false; invoke("mixer_mute", { id: arg, muted: a.muted }); render(); } break; }
  }
}
function layoutAfterEdit() { render(); layout(); }

function openQuick(q: QuickItem) {
  setMode("closed");
  if (q.kind === "note") invoke("open_window", { kind: "sticky", note: q.target });
  else if (q.kind === "link") invoke("open_url", { url: q.target });
  else invoke("open_path", { path: q.target });
}
function popMenu(x: number, y: number, entries: [string, () => void][]) {
  document.querySelector(".menu")?.remove();
  const m = document.createElement("div"); m.className = "menu"; m.style.left = Math.min(x, window.innerWidth - 170) + "px"; m.style.top = Math.min(y, window.innerHeight - entries.length * 30 - 10) + "px";
  for (const [label, fn] of entries) { const d = document.createElement("div"); d.textContent = label; d.onclick = () => { m.remove(); fn(); }; m.append(d); }
  document.body.append(m); setTimeout(() => window.addEventListener("click", () => m.remove(), { once: true }), 0);
}
async function quickMenu(ev: MouseEvent) {
  const add = (q: Omit<QuickItem, "id">) => { set("quick", [...settings.quick, { id: crypto.randomUUID(), ...q }]); };
  popMenu(ev.clientX, ev.clientY, [
    ["Add a New Note…", () => { const t = window.prompt("Give the note a name."); if (t) { const n = newItem("note", t); store.add(n); add({ kind: "note", title: t, target: n.id }); } }],
    ...store.items.filter((i) => i.kind === "note").slice(0, 8).map((n): [string, () => void] => [`Note: ${itemTitle(n)}`, () => add({ kind: "note", title: itemTitle(n), target: n.id })]),
    ["Add an App…", async () => { const p = await invoke<string[] | null>("pick_files", { apps: true }); p?.forEach((x) => add({ kind: "app", title: x.split(/[\\/]/).pop()!.replace(/\.(exe|lnk)$/i, ""), target: x })); }],
    ["Add a File or Folder…", async () => { const p = await invoke<string[] | null>("pick_files", { folders: true }); p?.forEach((x) => add({ kind: "file", title: x.split(/[\\/]/).pop()!, target: x })); }],
    ["Add a Link…", () => { const u = window.prompt("Web address"); if (u) add({ kind: "link", title: u.replace(/^https?:\/\//, "").split("/")[0], target: /^https?:/.test(u) ? u : "https://" + u }); }],
  ]);
}

// ---------- arrange (drag to reorder or drag down to remove) ----------
function hookArrange() {
  if (!editing) return;
  const tiles = [...root.querySelectorAll<HTMLElement>(".tile.editing")];
  tiles.forEach((t) => {
    t.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".x")) return;
      const id = t.dataset.w as IslandWidgetId; const start = { x: e.clientX, y: e.clientY }; t.setPointerCapture(e.pointerId); t.classList.add("held");
      const move = (m: PointerEvent) => {
        t.style.transform = `translate(${m.clientX - start.x}px,${m.clientY - start.y}px) scale(1.05)`;
        const other = tiles.find((o) => o !== t && o.dataset.w && (() => { const r = o.getBoundingClientRect(); return m.clientX > r.left + r.width * 0.22 && m.clientX < r.right - r.width * 0.22 && m.clientY > r.top + 12 && m.clientY < r.bottom - 12; })());
        if (other) { const list = [...settings.widgets]; const a = list.indexOf(id), b = list.indexOf(other.dataset.w as IslandWidgetId); if (a >= 0 && b >= 0) { list.splice(a, 1); list.splice(b, 0, id); set("widgets", list); t.releasePointerCapture(e.pointerId); } }
      };
      const up = (u: PointerEvent) => { t.removeEventListener("pointermove", move); t.removeEventListener("pointerup", up); t.classList.remove("held"); t.style.transform = "";
        if (u.clientY - start.y > 170) set("widgets", settings.widgets.filter((w) => w !== id)); render(); layout(); };
      t.addEventListener("pointermove", move); t.addEventListener("pointerup", up);
    });
  });
}

// ---------- boot ----------
export function startIsland() {
  document.body.classList.add("island-body");
  document.body.innerHTML = `<div class="island" id="isl"></div>`;
  root = document.getElementById("isl")!;
  const apply = () => { document.body.className = "island-body"; render(); layout(); };
  onSettings(apply); onMedia(() => render()); onPalette(() => render()); store.listeners.add(() => render());
  onLyrics(() => {});
  listen<string | null>("singer", (l) => { singer = l; updateLive(); });
  listen<string>("pet-state", (s) => { petState = s as any; if (mode === "closed") render(); });
  // Bluetooth connects and disconnects arrive as they happen.
  listen<any[]>("bluetooth", (list) => { btList = list ?? []; if (mode === "open" && settings.widgets.includes("bluetooth")) render(); });
  listen<string | null>("running", (r) => { running = r; });
  listen("island-open", (tabName: any) => setMode("open", tabName || undefined));
  listen("island-close", () => setMode("closed"));
  listen("island-drag", () => { if (mode !== "open") setMode("open", "shelf"); });
  // Pointer and clicks
  root.addEventListener("mouseenter", () => { clearTimeout(hoverTimer); if (mode === "closed") later(120, () => setMode("peek")); });
  root.addEventListener("mouseleave", () => { if (!pinned) later(350, () => setMode("closed")); });
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const a = t.closest<HTMLElement>("[data-act]");
    if (a && a.dataset.act !== "open") { onAction(a.dataset.act!, e); e.stopPropagation(); return; }
    if (t.closest("input,textarea,.scrub,[data-w]") && mode === "open") return;
    // A click opens the island; a click on an empty part of the open island folds it back to the preview.
    if (mode !== "open") return setMode("open");
    if (editing) return;
    setMode("peek"); later(900, () => { if (mode === "peek" && !root.matches(":hover")) setMode("closed"); });
  });
  root.addEventListener("contextmenu", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>("[data-ctx]"); if (!c) return; e.preventDefault();
    const [k, id] = c.dataset.ctx!.split(":");
    if (k === "quick") popMenu(e.clientX, e.clientY, [["Remove", () => set("quick", settings.quick.filter((q) => q.id !== id))]]);
    if (k === "file") { const it = store.items.find((i) => i.id === id); popMenu(e.clientX, e.clientY, [["Open", () => it?.path && invoke("open_path", { path: it.path })], ["Remove from pocket", () => store.remove(id)]]); }
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") setMode("closed"); });
  root.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-thought]") && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (save((t as HTMLTextAreaElement).value)) thought = ""; (t as HTMLTextAreaElement).value = thought; render(); }
    if (t.matches("[data-taskentry]") && e.key === "Enter") { e.preventDefault(); addTask((t as HTMLInputElement).value); taskDraft = ""; (t as HTMLInputElement).value = ""; }
  });
  root.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches("[data-thought]")) thought = t.value; if (t.matches("[data-taskentry]")) taskDraft = t.value;
    if (t.dataset.mix) { const v = Number(t.value) / 100; invoke("mixer_set", { id: t.dataset.mix, volume: v }); const l = root.querySelector(`[data-mixv="${t.dataset.mix}"]`); if (l) l.textContent = String(Math.round(v * 100)); }
  });
  // Seeking: click or drag anywhere along the timeline.
  root.addEventListener("pointerdown", (e) => {
    const bar = (e.target as HTMLElement).closest<HTMLElement>("[data-bar]"); if (!bar || !(state.media?.duration)) return;
    e.stopPropagation(); const box = bar.closest<HTMLElement>("[data-scrub]")!; box.classList.add("drag"); bar.setPointerCapture(e.pointerId);
    const at = (x: number) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / r.width)); };
    dragSeek = at(e.clientX); updateLive();
    const move = (m: PointerEvent) => { dragSeek = at(m.clientX); updateLive(); };
    const up = (u: PointerEvent) => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); box.classList.remove("drag");
      const share = at(u.clientX); dragSeek = null; invoke("media_seek", { seconds: share * state.media!.duration }); if (state.media) { state.media.position = share * state.media.duration; state.media.stamp = Date.now(); } updateLive(); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up);
  }, true);
  // Files dropped on the island go to the shelf.
  invoke("watch_drops", { target: "island" });
  listen<string[]>("island-files", (paths) => { for (const p of paths) store.add(newItem("file", p.split(/[\\/]/).pop()!, { path: p })); emit("gulp"); setMode("open", "shelf"); });
  apply();
  const start = new URLSearchParams(location.search).get("mode");
  if (start === "open" || start === "peek") setTimeout(() => setMode(start as Mode), 50);
}
void find; void onShiftReturn;
