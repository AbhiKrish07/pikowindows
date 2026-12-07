// Settings, laid out as in the Mac app.
import { settings, set, onSettings, type LyricStyle } from "../ui/state";
import { invoke, listen, emit } from "../ui/tauri";
import { SOUND_PACKS, packTitle, packDetail, type SoundPack } from "../core/sound";

const STYLE_NAMES: Record<LyricStyle, string> = { glow: "Glow", classic: "Classic", stars: "Stars", wall: "Wall", cinema: "Cinema", cards: "Pop-ups", bloom: "Bloom", notebook: "Notebook", tide: "Tide", widgets: "Widgets", sleeve: "Cover" };
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");

export function startSettings() {
  document.body.innerHTML = `<div class="settings" id="s"></div>`; const root = document.getElementById("s")!;
  let recording = false;
  const row = (label: string, control: string) => `<label class="r"><span>${label}</span>${control}</label>`;
  const toggle = (k: string, label: string) => row(label, `<input type="checkbox" data-k="${k}" ${(settings as any)[k] ? "checked" : ""}>`);
  const select = (k: string, label: string, opts: [string, string][]) => row(label, `<select data-k="${k}">${opts.map(([v, t]) => `<option value="${v}" ${String((settings as any)[k]) === v ? "selected" : ""}>${t}</option>`).join("")}</select>`);
  const slider = (k: string, label: string, min: number, max: number, step: number) => row(label, `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${(settings as any)[k]}">`);
  function render() {
    document.body.className = `sheet theme-${settings.theme}`;
    if (document.activeElement && (document.activeElement as HTMLElement).matches("input[type=range]")) return;
    root.innerHTML = `
    <section><h3>Capture</h3>${row("Hotkey", `<button class="pill" id="hk">${recording ? "Press keys… (esc cancels)" : settings.hotKeyName}</button>`)}${row("Edit last note", `<span>Ctrl+Alt+O</span>`)}</section>
    <section><h3>Screen saver</h3>${select("saverMinutes", "Start after", [["0", "Never"], ...[1, 3, 5, 10].map((n) => [String(n), `${n} min`] as [string, string])])}${toggle("saverKeepsScreenOn", "Keep the screen on while it shows")}
      <div class="cap2">Uses your lyric style and background. It does not lock your PC, and keeping the screen on also stops Windows from locking it by itself.</div><button class="pill" id="saver">Start now</button></section>
    <section><h3>Sounds</h3>${select("sounds", "Typing and clicks", SOUND_PACKS.map((p) => [p, packDetail(p) ? `${packTitle(p)}: ${packDetail(p)}` : packTitle(p)] as [string, string]))}${slider("soundVolume", "Volume", 0.1, 1, 0.05)}</section>
    <section><h3>Appearance</h3>${row("Theme", `<span class="seg">${(["doodle", "midnight", "daylight"] as const).map((t) => `<button data-theme="${t}" class="${settings.theme === t ? "on" : ""}">${t === "doodle" ? "Doodle" : t === "daylight" ? "Studio Light" : "Studio Dark"}</button>`).join("")}</span>`)}
      ${select("lyricStyle", "Lyric style", Object.entries(STYLE_NAMES))}
      ${select("backdrop", "Behind lyrics", [["live", "See-through (live wallpaper)"], ["wallpaper", "Still wallpaper"], ["picture", "My picture"], ["cover", "Album art"]])}<button class="pill" id="pic">Choose a picture…</button>
      ${toggle("edgeLight", "Screen edge light")}${select("lightStyle", "Light colour", ["song", "sunset", "ocean", "aurora", "neon", "gold", "white", "custom"].map((v) => [v, v === "song" ? "Match the song" : v[0].toUpperCase() + v.slice(1)] as [string, string]))}
      ${settings.lightStyle === "custom" ? row("Gradient", `<span>${settings.lightCustom.map((c, i) => `<input type="color" data-c="${i}" value="${hex(c)}">`).join("")} <button class="pill" id="cadd" ${settings.lightCustom.length >= 5 ? "disabled" : ""}>+</button> <button class="pill" id="csub" ${settings.lightCustom.length <= 1 ? "disabled" : ""}>−</button></span>`) : ""}
      ${slider("lightWidth", "Light thickness", 2, 16, 1)}${slider("lightSpread", "How far the light glows", 0, 120, 2)}${toggle("lightDance", "Light dances to the beat")}${slider("lightSpeed", "Light movement", 0, 3, 0.1)}${slider("backdropBlur", "Picture blur", 0, 30, 1)}
      <button class="pill" id="desk">Lyrics on desktop</button>${toggle("desktopMotion", "Full motion on desktop (uses more power)")}</section>
    <section><h3>Music</h3>${toggle("anyPlayer", "Show anything playing (reads Windows media controls)")}${toggle("spotifyArt", "Show Spotify cover art (downloads it from Spotify)")}${toggle("onlineLyrics", "Lyrics from lrclib.net (sends song title and artist)")}${toggle("singAlong", "Wisp sings along (lyrics above the pet)")}</section>
    <section><h3>Pet and island</h3>${toggle("showPet", "Show pet")}${toggle("showIsland", "Show island")}${toggle("pillIsland", "Island as a floating pill")}${select("islandSkin", "Island glass", [["smoke", "Smoked glass"], ["art", "Album art glass"], ["picture", "Wallpaper glass"]])}${select("islandFont", "Island font", ["rounded", "standard", "serif", "mono"].map((v) => [v, v[0].toUpperCase() + v.slice(1)] as [string, string]))}
      <button class="pill" id="dock">Sit pet on the taskbar</button> ${toggle("launchAtLogin", "Launch at login")}</section>
    <section><h3>Notifications</h3><button class="pill" id="testnote">Send a test notification</button><div class="cap2">Reminders arrive as Windows notifications, even when Piko is not running.</div></section>`;
  }
  root.addEventListener("change", async (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement, k = (t as HTMLElement).dataset.k, c = (t as HTMLElement).dataset.c;
    if (c !== undefined) { const list = [...settings.lightCustom]; list[+c] = parseInt((t as HTMLInputElement).value.slice(1), 16); return set("lightCustom", list); }
    if (!k) return;
    const cur = (settings as any)[k]; let v: any;
    if ((t as HTMLInputElement).type === "checkbox") v = (t as HTMLInputElement).checked; else if (typeof cur === "number") v = Number(t.value); else v = t.value;
    set(k as any, v);
    if (k === "launchAtLogin") invoke("autostart", { on: v });
  });
  root.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.type === "range" && t.dataset.k) set(t.dataset.k as any, Number(t.value)); });
  root.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement, id = t.id, th = t.closest<HTMLElement>("[data-theme]");
    if (th) return set("theme", th.dataset.theme as any);
    if (id === "saver") emit("start-saver"); if (id === "desk") emit("toggle-desktop");
    if (id === "pic") { const p = await invoke<string[] | null>("pick_files", { images: true }); if (p?.[0]) { set("picturePath", p[0]); set("backdrop", "picture"); } }
    if (id === "cadd") set("lightCustom", [...settings.lightCustom, 0xffffff]); if (id === "csub") set("lightCustom", settings.lightCustom.slice(0, -1));
    if (id === "dock") emit("sit-on-dock"); if (id === "testnote") emit("test-notification");
    if (id === "hk") { recording = true; render(); }
  });
  window.addEventListener("keydown", async (e) => {
    if (!recording) return; e.preventDefault();
    if (e.key === "Escape") { recording = false; return render(); }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean) as string[];
    if (!mods.length) return;
    const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.code;
    const accel = [...mods, key].join("+"); recording = false;
    const ok = await invoke<boolean>("hotkey_set", { accelerator: accel });
    if (ok === false) emit("say", { text: "That hotkey is taken", seconds: 3 }); else set("hotKeyName", accel);
    render();
  });
  onSettings(render); listen("settings-changed", render); render();
}
