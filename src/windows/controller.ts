// The hidden controller: everything that runs all the time. Task reminders, lyric lookup and singing,
// the screen saver watcher, typing sounds, the pet's mood, hotkeys and the tray menu.
import { settings, set, onSettings, state, onMedia, store, lyrics, applyLyrics, type LyricState } from "../ui/state";
import { invoke, listen, emit } from "../ui/tauri";
import { open as openTasks } from "../core/tasks";
import * as Due from "../core/due";
import { SaverRule } from "../core/misc";
import { key as lyricKey, cleanTitle } from "../core/lyrics";
import { samples, RATE, isKeyboardPack, SOUND_PACKS, packTitle, packDetail, type SoundEvent } from "../core/sound";

const STYLES = ["glow", "classic", "stars", "wall", "cinema", "cards", "bloom", "notebook", "tide", "widgets", "sleeve"] as const;
const STYLE_TITLES: Record<string, string> = { glow: "Glow", classic: "Classic", stars: "Stars", wall: "Wall", cinema: "Cinema", cards: "Pop-ups", bloom: "Bloom", notebook: "Notebook", tide: "Tide", widgets: "Widgets", sleeve: "Cover" };
const BACKDROPS: [string, string][] = [["live", "See-through (live wallpaper)"], ["wallpaper", "Still wallpaper"], ["picture", "My picture"], ["cover", "Album art"]];

let ambientOpen = false, desktopOn = false, saverSince: number | null = null, saverRestoresDesktop = false;
let paused = false, focusRunning = false, petRevert: number | undefined, petState = "idle";

function setPet(s: string) { petState = s; emit("pet-state", s); }
const resting = () => (paused ? "sleeping" : focusRunning ? "busy" : "idle");
function say(text: string, seconds = 2) { if (settings.showPet) invoke("bubble_show", { text, seconds }); }
function celebrate(text: string) { say(text); clearTimeout(petRevert); setPet("happy"); petRevert = window.setTimeout(() => setPet(resting()), 2000); }

// ---- Reminders: the notes are the truth; the system's schedule is kept matching them ----
const KEY = "taskNotifications";
let scheduleTimer: number | undefined;
function scheduleTasks() {
  clearTimeout(scheduleTimer);
  scheduleTimer = window.setTimeout(() => {
    let known = new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    const wanted = new Map<string, { text: string; at: Date }>();
    for (const t of openTasks(store.items)) { if (t.due && t.due.getTime() > Date.now()) wanted.set(Due.identifier(t.noteID, t.text, t.due), { text: t.text, at: t.due }); }
    for (const r of store.items) if (r.kind === "reminder" && !r.done && r.due && r.due > Date.now()) wanted.set(r.id, { text: r.text, at: new Date(r.due) });
    // Anything ticked, deleted or moved to another time loses its notification.
    for (const id of [...known]) if (!wanted.has(id)) { invoke("toast_cancel", { id }); known.delete(id); }
    for (const [id, w] of wanted) if (!known.has(id)) {
      invoke<string | null>("toast_schedule", { id, text: w.text, at: w.at.getTime() }).then((problem) => {
        if (problem) return say(problem, 5);
        // Remembered only once Windows has accepted it, so a refusal is tried again later.
        const now = new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? "[]")); now.add(id); localStorage.setItem(KEY, JSON.stringify([...now]));
      });
    }
    localStorage.setItem(KEY, JSON.stringify([...known]));
  }, 1500);
}
// Wisp also says it when it is due and the app is running.
const announced = new Set<string>();
setInterval(() => {
  const now = Date.now();
  for (const t of openTasks(store.items)) if (t.due) { const id = Due.identifier(t.noteID, t.text, t.due), d = t.due.getTime(); if (d <= now && now - d < 60_000 && !announced.has(id)) { announced.add(id); celebrate("⏰ " + t.text); } }
  for (const r of store.items) if (r.kind === "reminder" && !r.done && r.due && r.due <= now && now - r.due < 60_000 && !announced.has(r.id)) { announced.add(r.id); celebrate("⏰ " + r.text); }
}, 5000);

// ---- Lyrics ----
const lrcKey = (m: { artist: string; title: string }) => lyricKey(m.artist, m.title);
let lyricsFor = "";
async function http(url: string): Promise<any | null> { try { const t = await invoke<string | null>("http_get", { url }); return t ? JSON.parse(t) : null; } catch { return null; } }
function publishLyrics(s: { state: LyricState; text?: string; song: string }) { applyLyrics(s); invoke("lyrics_publish", { payload: s }); }
async function updateSinging(reload: boolean) {
  const wanted = settings.singAlong || ambientOpen || desktopOn;
  const m = state.media;
  if (wanted && m && m.title) {
    const k = lrcKey(m);
    if (reload || k !== lyricsFor) {
      lyricsFor = k;
      const saved = await invoke<string | null>("lyrics_read", { key: k });
      if (saved) publishLyrics({ state: "synced", text: saved, song: k });
      else if (!settings.onlineLyrics) publishLyrics({ state: "off", song: k });
      // Anything longer than a long song is a video or a podcast; its title is not sent anywhere.
      else if (m.duration > 720 && /chrome|msedge|firefox|brave|opera|vivaldi/i.test(m.appId)) publishLyrics({ state: "missing", song: k });
      else {
        publishLyrics({ state: "loading", song: k });
        const text = await lookUp(m);
        if (lyricsFor !== k) return;
        if (!text) publishLyrics({ state: "missing", song: k }); else { invoke("lyrics_write", { key: k, text }); publishLyrics({ state: "synced", text, song: k }); }
      }
    }
  } else if (!m) { lyricsFor = ""; publishLyrics({ state: "none", song: "" }); }
  const running = wanted && m?.playing;
  if (running && !singTimer) singTimer = window.setInterval(sing, 500);
  else if (!running && singTimer) { clearInterval(singTimer); singTimer = undefined; emit("singer", null); if (!ambientOpen) setPet(resting()); }
}
async function lookUp(m: NonNullable<typeof state.media>): Promise<string | null> {
  const title = cleanTitle(m.title), artist = m.artist, q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const exact = http("https://lrclib.net/api/get?" + q({ artist_name: artist, track_name: m.title, ...(m.duration > 0 ? { duration: String(Math.floor(m.duration)) } : {}) }));
  const searched = http("https://lrclib.net/api/search?" + q({ artist_name: artist, track_name: title }));
  const e = await exact; if (e?.syncedLyrics) return e.syncedLyrics;
  const all: any[] = (await searched) ?? [], off = (d: any) => (m.duration > 0 ? Math.abs((d.duration ?? 0) - m.duration) : 0);
  const timed = all.filter((d) => d.syncedLyrics && off(d) < 8).sort((a, b) => off(a) - off(b))[0];
  return timed?.syncedLyrics ?? all.find((d) => d.plainLyrics)?.plainLyrics ?? null;
}
let singTimer: number | undefined, lastLine: string | null = null;
function sing() {
  const m = state.media; if (!m) return;
  const t = (m.position + (m.playing ? (Date.now() - m.stamp) / 1000 : 0)) + settings.lyricOffset;
  const i = lyrics.lines.findLastIndex((l) => l.time <= t), line = i >= 0 ? lyrics.lines[i].text || "♪" : null;
  if (line === lastLine) return; lastLine = line; emit("singer", line);
  if (settings.singAlong && !ambientOpen && line) { say("♪ " + line, 8); if (petState !== "happy") setPet("happy"); }
}
onMedia(() => { updateSinging(false); });

// ---- Windows: ambient, desktop lyrics, saver ----
async function showAmbient(saver = false) {
  if (desktopOn) await stopDesktop();
  await invoke("open_window", { kind: "ambient", saver });
  ambientOpen = true; updateSinging(true);
}
async function closeAmbient() { await invoke("close_window", { kind: "ambient" }); }
async function onAmbientClosed() {
  ambientOpen = false; endSaver(); updateSinging(false);
}
async function toggleDesktop() {
  if (desktopOn) return stopDesktop();
  if (ambientOpen) await closeAmbient();
  await invoke("open_window", { kind: "desktop" }); await invoke("open_window", { kind: "desklight" });
  desktopOn = true; updateSinging(true); say("Lyrics lie behind your windows. Stop them from the tray icon.", 5);
}
async function stopDesktop() { await invoke("close_window", { kind: "desktop" }); await invoke("close_window", { kind: "desklight" }); desktopOn = false; updateSinging(false); }

let lastHeld = 0;
async function checkSaver() {
  const idle = (await invoke<number>("idle_seconds")) ?? 0;
  if (saverSince) { if (SaverRule.shouldEnd(idle, (Date.now() - saverSince) / 1000)) closeAmbient(); return; }
  checkSleep(idle);
  if (settings.saverMinutes <= 0) return;
  // A display-held request (video players, calls) means someone is watching.
  if (idle > 30 && (await invoke<boolean>("display_held"))) lastHeld = Date.now();
  if (idle < settings.saverMinutes * 60) return;
  const held = SaverRule.recentlyHeld(lastHeld, Date.now());
  if (SaverRule.shouldStart(idle, settings.saverMinutes, held, ambientOpen || paused)) startSaver();
}
async function startSaver() {
  if (saverSince) return;
  saverRestoresDesktop = desktopOn; saverSince = Date.now();
  await showAmbient(true);
  if (settings.saverKeepsScreenOn) invoke("keep_awake", { on: true });
}
function endSaver() {
  if (!saverSince) return; saverSince = null; invoke("keep_awake", { on: false });
  if (saverRestoresDesktop) { saverRestoresDesktop = false; setTimeout(toggleDesktop, 100); }
}
function checkSleep(idle: number) { if (paused || focusRunning) return; if (idle > 20 * 60) setPet("sleeping"); else if (petState === "sleeping") setPet(resting()); }

// ---- Typing and click sounds ----
let ctx: AudioContext | null = null, buffers: Partial<Record<SoundEvent, AudioBuffer[]>> = {}, nextVariant: Partial<Record<SoundEvent, number>> = {}, gain: GainNode | null = null;
async function useSounds() {
  buffers = {}; invoke("clicks", { on: false });
  const pack = settings.sounds; if (pack === "off") return;
  ctx = ctx ?? new AudioContext(); gain = ctx.createGain(); gain.gain.value = settings.soundVolume; gain.connect(ctx.destination);
  for (const ev of ["key", "release", "click"] as SoundEvent[]) {
    const list: AudioBuffer[] = [];
    // Recordings of the real switch when present; otherwise the built-in synthesized sounds.
    if (isKeyboardPack(pack) && ev !== "click") {
      for (let n = 1; n <= 24; n++) {
        const name = `${ev === "release" ? "up/release" : "down/press"}-${String(n).padStart(2, "0")}.wav`;
        try { const r = await fetch(`/Switches/${pack}/${name}`); if (!r.ok) break; list.push(await ctx.decodeAudioData(await r.arrayBuffer())); } catch { break; }
      }
    }
    if (!list.length) for (let v = 0; v < 8; v++) { const s = samples(pack, ev === "click" ? "click" : ev, v); if (!s.length) continue; const b = ctx.createBuffer(1, s.length, RATE); b.copyToChannel(s as Float32Array<ArrayBuffer>, 0); list.push(b); }
    buffers[ev] = list;
  }
  invoke("clicks", { on: true });
}
function play(ev: SoundEvent) {
  const list = buffers[ev]; if (!list?.length || !ctx || !gain) return; if (ev === "release" && !isKeyboardPack(settings.sounds)) return;
  const i = ((nextVariant[ev] ?? 0) + 1 + Math.floor(Math.random() * Math.max(1, list.length - 1))) % list.length; nextVariant[ev] = i;
  const src = ctx.createBufferSource(); src.buffer = list[i]; const g = ctx.createGain(); g.gain.value = ev === "release" ? 0.55 : 1; src.connect(g).connect(gain); src.start();
}

// ---- Tray menu (also the pet's right-click menu) ----
function menuSpec() {
  const item = (id: string, label: string, extra: any = {}) => ({ id, label, ...extra });
  const sep = { separator: true };
  return [
    item("playpause", "⏯ Play / Pause"), item("next", "⏭ Next Track"), item("previous", "⏮ Previous Track"), sep,
    item("capture", `Capture  ${settings.hotKeyName}`), item("lastnote", "Edit Last Note  Ctrl+Alt+O"), item("pocket", "Open Pocket"),
    item("ambient", ambientOpen ? "Close Ambient Mode  (Esc)" : "Ambient Mode"), item("desktop", desktopOn ? "Stop Lyrics on Desktop" : "Lyrics on Desktop"), item("saverNow", "Start Screen Saver Now"),
    { label: "Screen Saver After", children: [0, 1, 3, 5, 10].map((n) => item("saver:" + n, n === 0 ? "Never" : n === 1 ? "1 minute" : `${n} minutes`, { checked: settings.saverMinutes === n })) },
    { label: "Lyric Style", children: STYLES.map((s) => item("style:" + s, STYLE_TITLES[s], { checked: settings.lyricStyle === s })) },
    { label: "Lyric Background", children: BACKDROPS.map(([v, t]) => item("backdrop:" + v, t, { checked: settings.backdrop === v })) },
    item("light", "Screen Edge Light", { checked: settings.edgeLight }), item("sing", "Wisp Sings Along", { checked: settings.singAlong }),
    { label: "Typing & Click Sounds", children: SOUND_PACKS.map((p) => item("sound:" + p, packDetail(p) ? `${packTitle(p)} switch: ${packDetail(p)}` : packTitle(p), { checked: settings.sounds === p })) },
    sep, item("pause", paused ? "Wake Wisp" : "Let Wisp Sleep", {}), item("togglepet", settings.showPet ? "Hide Pet" : "Show Pet"), item("toggleisland", settings.showIsland ? "Hide Island" : "Show Island"),
    item("dock", "Sit Pet on the Taskbar"), item("testnote", "Send Test Notification"), item("settings", "Settings…"), sep, item("quit", "Quit Piko"),
  ];
}
const pushMenu = () => invoke("tray_set", { items: menuSpec() });
async function onMenu(id: string) {
  if (id.includes(":")) { const [k, v] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)]; if (k === "saver") set("saverMinutes", +v); else if (k === "style") set("lyricStyle", v as any); else if (k === "backdrop") set("backdrop", v as any); else if (k === "sound") set("sounds", v as any); return pushMenu(); }
  switch (id) {
    case "playpause": invoke("media_control", { action: "toggle" }); break; case "next": invoke("media_control", { action: "next" }); break; case "previous": invoke("media_control", { action: "previous" }); break;
    case "capture": invoke("open_window", { kind: "capture" }); break;
    case "lastnote": invoke("open_window", { kind: "sticky", note: settings.lastNote || undefined }); break;
    case "pocket": invoke("open_window", { kind: "pocket" }); break; case "ambient": ambientOpen ? closeAmbient() : showAmbient(); break; case "desktop": toggleDesktop(); break; case "saverNow": startSaver(); break;
    case "light": set("edgeLight", !settings.edgeLight); break;
    case "sing": set("singAlong", !settings.singAlong); say(settings.singAlong ? "Ready to sing" : "Done singing", 4); break;
    case "pause": paused = !paused; setPet(resting()); say(paused ? "Zzz…" : "I’m awake!"); break;
    case "togglepet": set("showPet", !settings.showPet); break; case "toggleisland": set("showIsland", !settings.showIsland); break;
    case "dock": invoke("pet_sit"); break; case "testnote": testNotification(); break;
    case "settings": invoke("open_window", { kind: "settings" }); break; case "quit": invoke("quit_app"); break;
  }
  pushMenu();
}
async function testNotification() {
  const problem = await invoke<string | null>("toast_schedule", { id: crypto.randomUUID(), text: "Notifications are working", at: Date.now() + 5000 });
  say(problem ? problem : "Test coming in 5 seconds", 4);
}

// ---- Boot ----
export async function startController() {
  onSettings(() => { invoke("apply_visibility", { pet: settings.showPet, island: settings.showIsland }); pushMenu(); useSoundsSoon(); });
  let soundTimer: number | undefined; const useSoundsSoon = () => { clearTimeout(soundTimer); soundTimer = window.setTimeout(() => { if (usedPack !== settings.sounds || usedVolume !== settings.soundVolume) { usedPack = settings.sounds; usedVolume = settings.soundVolume; useSounds(); } }, 300); };
  let usedPack = "", usedVolume = -1;
  store.listeners.add(scheduleTasks); scheduleTasks();
  invoke("apply_visibility", { pet: settings.showPet, island: settings.showIsland });
  await listen<{ text: string; seconds?: number }>("say", (p) => say(p.text, p.seconds ?? 2));
  listen("saved", () => celebrate("Saved!")); listen("pet-celebrate", () => celebrate("Yum!")); listen("celebrate", () => celebrate("Well done!"));
  listen<{ running: boolean }>("focus", (f) => { focusRunning = f.running; if (petState !== "happy") setPet(resting()); });
  listen("start-saver", () => startSaver()); listen("toggle-desktop", toggleDesktop); listen("sit-on-dock", () => invoke("pet_sit")); listen("test-notification", testNotification);
  listen("ambient-closed", () => { onAmbientClosed(); pushMenu(); }); listen("ambient-close-for-dialog", closeAmbient); listen("ambient-reopen", () => showAmbient());
  listen("session-locked", () => { if (saverSince) closeAmbient(); });
  listen<string>("hotkey", (name) => { if (name === "capture") invoke("open_window", { kind: "capture" }); else if (name === "note") invoke("open_window", { kind: "sticky", note: settings.lastNote || undefined }); });
  listen<string>("tray", onMenu); listen("popup-menu", async () => { await pushMenu(); invoke("menu_popup"); });
  listen<{ kind: SoundEvent }>("input", (p) => play(p.kind));
  listen<boolean>("desktop-covered", () => {});
  setInterval(checkSaver, 700);
  useSoundsSoon(); updateSinging(true); pushMenu();
  invoke("hotkey_set", { accelerator: settings.hotKeyName });
  if (store.lastError) say(store.lastError, 6);
  // Blank pages that were opened and never written in are dropped at start.
  store.pruneEmptyNotes();
  void Due;
}
