// Shared state for every window: settings, media, the pocket store, and colours from the cover.
import { invoke, listen, emit, inTauri, mock } from "./tauri";
import { Store, Backend } from "../core/store";
import { pickCoverColours } from "../core/misc";
import { Song, parseLRC, LyricLine } from "../core/lyrics";
import type { SoundPack } from "../core/sound";
import type { Item } from "../core/tasks";
export type { Item };

export type ThemeName = "doodle" | "midnight" | "daylight";
export type IslandWidgetId = "music" | "today" | "shortcuts" | "note" | "focus" | "clock" | "files" | "recent" | "apps" | "system" | "bluetooth" | "sound" | "tasks";
export type LyricStyle = "glow" | "classic" | "stars" | "wall" | "cinema" | "cards" | "bloom" | "notebook" | "tide" | "widgets" | "sleeve";
export type BackdropChoice = "live" | "wallpaper" | "picture" | "cover";
export type LightStyle = "song" | "sunset" | "ocean" | "aurora" | "neon" | "gold" | "white" | "custom";
export type IslandSkin = "smoke" | "art" | "picture";
export type IslandFont = "rounded" | "standard" | "serif" | "mono";
export interface QuickItem { id: string; kind: "app" | "file" | "link" | "note"; title: string; target: string }

export interface Settings {
  theme: ThemeName; widgets: IslandWidgetId[]; lyricStyle: LyricStyle; quick: QuickItem[]; islandFont: IslandFont;
  backdrop: BackdropChoice; picturePath: string; edgeLight: boolean; anyPlayer: boolean; sounds: SoundPack; soundVolume: number;
  lyricOffset: number; lightStyle: LightStyle; lightCustom: number[]; lightWidth: number; lightSpeed: number; lightSpread: number; lightDance: boolean; backdropBlur: number;
  pillIsland: boolean; islandSkin: IslandSkin; desktopMotion: boolean; saverMinutes: number; saverKeepsScreenOn: boolean;
  spotifyArt: boolean; onlineLyrics: boolean; singAlong: boolean; showPet: boolean; showIsland: boolean;
  hotKeyName: string; lastNote: string; launchAtLogin: boolean;
}

export const DEFAULTS: Settings = {
  theme: "doodle", widgets: ["music", "tasks", "today", "shortcuts", "note", "focus"], lyricStyle: "glow", quick: [], islandFont: "rounded",
  backdrop: "live", picturePath: "", edgeLight: true, anyPlayer: true, sounds: "brown", soundVolume: 0.4, lyricOffset: 0,
  lightStyle: "song", lightCustom: [0xff2d78, 0x00e5ff, 0xffb03a], lightWidth: 6, lightSpeed: 1, lightSpread: 40, lightDance: true, backdropBlur: 0, pillIsland: false,
  islandSkin: "smoke", desktopMotion: false, saverMinutes: 3, saverKeepsScreenOn: false, spotifyArt: true, onlineLyrics: true,
  singAlong: false, showPet: true, showIsland: true, hotKeyName: "Ctrl+Alt+P", lastNote: "", launchAtLogin: false,
};

export const settings: Settings = { ...DEFAULTS };
const settingsListeners = new Set<() => void>();
export const onSettings = (fn: () => void) => { settingsListeners.add(fn); return () => settingsListeners.delete(fn); };
const clientId = Math.random().toString(36).slice(2);

function applySettings(raw: string | null) {
  try { Object.assign(settings, DEFAULTS, raw ? JSON.parse(raw) : {}); } catch { Object.assign(settings, DEFAULTS); }
  // For side-by-side checks: ?set={...} overrides settings in this window only.
  try { const o = new URLSearchParams(location.search).get("set"); if (o) Object.assign(settings, JSON.parse(o)); } catch { /* ignore */ }
  settingsListeners.forEach((f) => f());
}
export function set<K extends keyof Settings>(key: K, value: Settings[K]) {
  (settings as any)[key] = value;
  invoke("settings_write", { text: JSON.stringify(settings) });
  emit("settings-changed", clientId);
  settingsListeners.forEach((f) => f());
}

// ---- Media ----
export interface Media {
  title: string; artist: string; album: string; appId: string; appName: string; playing: boolean;
  /** Seconds, as last reported. */
  position: number; duration: number;
  /** Date.now() when `position` was true. */
  stamp: number; artwork: string | null; canSeek: boolean;
}
export const state = { media: null as Media | null, artwork: null as string | null };
const mediaListeners = new Set<() => void>();
export const onMedia = (fn: () => void) => { mediaListeners.add(fn); return () => mediaListeners.delete(fn); };
const frozenAt = (() => { const t = new URLSearchParams(location.search).get("t"); return t === null ? null : Number(t); })();
export const elapsed = (m: Media | null, at = Date.now()) => frozenAt !== null ? frozenAt : !m ? 0 : Math.min(m.duration || Infinity, m.position + (m.playing && m.stamp > 0 ? Math.max(0, (at - m.stamp) / 1000) : 0));
function applyMedia(m: Media | null) {
  const changed = (m?.artwork ?? null) !== state.artwork;
  state.media = m;
  if (changed) { state.artwork = m?.artwork ?? null; void updatePalette(); }
  mediaListeners.forEach((f) => f());
}

// ---- Palette (colours and a soft backdrop worked out once per cover) ----
export interface Palette { glow: string; second: string; card: string; backdrop: string | null }
export const palette: Palette = { glow: "#5b6cf0", second: "#8b3fd6", card: "#3b3070", backdrop: null };
const paletteListeners = new Set<() => void>();
export const onPalette = (fn: () => void) => { paletteListeners.add(fn); return () => paletteListeners.delete(fn); };
const hsl = (h: number, s: number, b: number, a = 1) => {
  // HSB to HSL
  const l = b * (1 - s / 2), sl = l === 0 || l === 1 ? 0 : (b - l) / Math.min(l, 1 - l);
  return `hsla(${Math.round(h * 360)}, ${Math.round(sl * 100)}%, ${Math.round(l * 100)}%, ${a})`;
};
export const hsbCss = hsl;
async function updatePalette() {
  const m = state.media;
  const song = m?.title ?? "";
  if (song) {
    let v = 7; for (const ch of song) v = (v * 31 + ch.codePointAt(0)!) % 3600;
    const hue = v / 3600;
    palette.glow = hsl(hue, 0.85, 1); palette.second = hsl((hue + 0.17) % 1, 0.8, 0.95); palette.card = hsl(hue, 0.55, 0.36);
  }
  palette.backdrop = null;
  const src = state.artwork;
  if (src) {
    try {
      const img = await loadImage(src);
      const side = 24, c = document.createElement("canvas"); c.width = c.height = side;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(img, 0, 0, side, side);
      const d = g.getImageData(0, 0, side, side).data, px: [number, number, number][] = [];
      for (let i = 0; i < d.length; i += 4) px.push([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]);
      const p = pickCoverColours(px), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
      const grey = p.main.s <= 0.1;
      palette.glow = hsl(p.main.h, grey ? p.main.s : clamp(p.main.s * 1.2, 0.55, 1), clamp(p.main.b * 1.15, 0.8, 0.98));
      palette.second = hsl(p.second.h, grey ? p.second.s : clamp(p.second.s, 0.45, 0.95), clamp(p.second.b, 0.34, 0.7));
      palette.card = hsl(p.main.h, grey ? p.main.s : clamp(p.main.s, 0.4, 0.85), clamp(p.main.b * 0.75, 0.26, 0.52));
      const b = document.createElement("canvas"); b.width = b.height = 96;
      const bg = b.getContext("2d")!; bg.filter = "blur(14px)"; bg.drawImage(img, -20, -20, 136, 136);
      palette.backdrop = b.toDataURL("image/jpeg", 0.8);
    } catch { /* keep the song-name colours */ }
  }
  paletteListeners.forEach((f) => f());
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

// ---- Store ----
export let store: Store;
let storeText: string | null = null;
const storeBackend: Backend = {
  read: () => storeText,
  write: (t) => { storeText = t; invoke("store_write", { text: t, origin: clientId }); },
  quarantine: () => { const name = `pocket-unreadable-${Math.floor(Date.now() / 1000)}.json`; invoke("store_quarantine", { name }); return name; },
};

export async function init() {
  applySettings(await invoke<string | null>("settings_read"));
  storeText = await invoke<string | null>("store_read");
  store = new Store(storeBackend);
  applyMedia(await invoke<Media | null>("media_get"));
  listen("settings-changed", async (from) => { if (from !== clientId) applySettings(await invoke("settings_read")); });
  listen("store-changed", async (from) => { if (from !== clientId) { storeText = await invoke("store_read"); store.reload(storeText); } });
  listen<Media | null>("media", applyMedia);
}

// ---- Lyrics ----
export type LyricState = "none" | "loading" | "synced" | "plain" | "missing" | "off";
export const lyrics = { state: "none" as LyricState, lines: [] as LyricLine[], plain: "", sheet: new Song([]), song: "" };
export const onLyrics = (fn: () => void) => { lyricListeners.add(fn); return () => lyricListeners.delete(fn); };
const lyricListeners = new Set<() => void>();
export function applyLyrics(s: { state: LyricState; text?: string; song: string }) {
  lyrics.song = s.song; lyrics.state = s.state;
  if (s.state === "synced" || s.state === "plain") {
    const parsed = parseLRC(s.text ?? "");
    lyrics.lines = parsed; lyrics.sheet = new Song(parsed); lyrics.plain = parsed.length ? "" : s.text ?? "";
    lyrics.state = parsed.length ? "synced" : "plain";
  } else { lyrics.lines = []; lyrics.sheet = new Song([]); lyrics.plain = ""; }
  lyricListeners.forEach((f) => f());
}
export async function initLyrics() {
  const s = await invoke<any>("lyrics_get");
  if (s) applyLyrics(s);
  listen("lyrics", applyLyrics);
}

// ---- Mock data so the windows can be designed in a plain browser ----
if (!inTauri) {
  const demoStore: Record<string, string> = {};
  const art = (() => { const c = document.createElement("canvas"); c.width = c.height = 200; const g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 200, 200); gr.addColorStop(0, "#ff7a3d"); gr.addColorStop(1, "#6b2fd6"); g.fillStyle = gr; g.fillRect(0, 0, 200, 200);
    g.fillStyle = "#ffd36e"; g.beginPath(); g.arc(120, 90, 50, 0, 7); g.fill(); return c.toDataURL(); })();
  const started = Date.now();
  const up = (msg: any) => { try { window.parent !== window && window.parent.postMessage({ piko: true, ...msg }, "*"); } catch {} };
  mock("island_resize", (a) => up({ cmd: "island_resize", ...a }));
  mock("open_window", (a) => up({ cmd: "open_window", ...a }));
  mock("close_window", (a) => up({ cmd: "close_window", ...a }));
  mock("bubble_show", (a) => up({ cmd: "bubble_show", ...a }));
  mock("settings_read", () => { try { return localStorage.getItem("pikoSettings"); } catch { return null; } });
  mock("settings_write", ({ text }) => { try { localStorage.setItem("pikoSettings", text); } catch {} });
  mock("store_read", () => demoStore.store ?? JSON.stringify([
    { id: "1", kind: "note", text: "Trip\n☐ pack chargers\n    and passport\n☐ call mum @in 30 min\n☑ book cab", created: Date.now() },
    { id: "2", kind: "memory", text: "Wifi code is 4411", created: Date.now() - 5000 },
  ]));
  mock("store_write", ({ text }) => { demoStore.store = text; });
  const mac = new URLSearchParams(location.search).get("demo") === "mac";
  const macArt = (() => { const c = document.createElement("canvas"); c.width = c.height = 300; const g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 300, 300); gr.addColorStop(0, "#c8923a"); gr.addColorStop(0.45, "#c0564a"); gr.addColorStop(1, "#7462e0"); g.fillStyle = gr; g.fillRect(0, 0, 300, 300);
    g.fillStyle = "#f6e6ea"; g.beginPath(); g.arc(150, 150, 60, 0, 7); g.fill(); return c.toDataURL(); })();
  if (mac) {
    mock("media_get", () => ({ title: "Sample Track", artist: "Sample Artist", album: "", appId: "Spotify.exe", appName: "Spotify", playing: true, position: 116, duration: 322, stamp: Date.now(), artwork: macArt, canSeek: true }));
    mock("lyrics_get", () => ({ state: "synced", song: "sample", text: "[00:00.00]this is a made up line\n[00:04.00]sample words that light up as Wisp sings\n[00:09.00]and the next one waits below\n[00:13.00]one more for the preview\n[00:17.00]and then the song goes on" }));
  }
  if (!mac) mock("media_get", () => ({ title: "Golden Hour", artist: "Piko Demo", album: "", appId: "Spotify.exe", appName: "Spotify", playing: true, position: 30, duration: 210, stamp: started, artwork: art, canSeek: true }));
  if (!mac) mock("lyrics_get", () => ({ state: "synced", song: "demo", text: "[00:00.00]Wisp floats over the quiet town\n[00:04.00]Little light, come settle down\n[00:08.00]Every window glows in blue\n[00:12.00]Dreaming songs that float on through\n[00:16.00]Hold the night a little while\n[00:20.00]Carry me a thousand miles\n[00:24.00]Stars are written on your name\n[00:28.00]Nothing ever stays the same\n[00:32.00]Sing it softly, sing it slow\n[00:36.00]Let the morning find its glow" }));
  mock("meters", () => ({ readings: [{ pid: 1, path: "C:\\a\\Browser.exe", cpu: 22, megabytes: 900 }, { pid: 2, path: "C:\\a\\Editor.exe", cpu: 8, megabytes: 400 }, { pid: 3, path: "C:\\a\\Music.exe", cpu: 3, megabytes: 200 }], visible: ["C:\\a\\Browser.exe", "C:\\a\\Editor.exe", "C:\\a\\Music.exe"], cpu: 31, memory: 58, disk: 64, battery: 82, charging: false }));
  mock("bluetooth_list", () => [{ name: "Wisp Buds", address: "aa", id: "aa", kind: "Headphones", connected: true, battery: ["L 80%", "R 78%", "Case 90%"] }, { name: "Desk Keyboard", address: "bb", id: "bb", kind: "Keyboard", connected: false, battery: [] }]);
  mock("mixer_list", () => [{ id: "spotify", name: "Spotify", volume: 0.8, muted: false, level: 0.4 }, { id: "chrome", name: "Chrome", volume: 0.5, muted: false, level: 0.1 }]);
}
