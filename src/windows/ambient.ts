// Ambient mode (and the screen saver, which is the same room without controls), the desktop lyrics
// wallpaper layer, and the edge light overlay.
import { settings, set, onSettings, state, onMedia, onPalette, palette, elapsed, lyrics, onLyrics, loadImage, type LyricStyle, type BackdropChoice, type LightStyle } from "../ui/state";
import { invoke, listen, emit } from "../ui/tauri";
import { draw, edgeLight, fps, paintsOwnScene, type Beat } from "../ui/stage";
import { ICON, SYM } from "../ui/icons";

const STYLES: [LyricStyle, string][] = [["glow", "Glow"], ["classic", "Classic"], ["stars", "Stars"], ["wall", "Wall"], ["cinema", "Cinema"], ["cards", "Pop-ups"], ["bloom", "Bloom"], ["notebook", "Notebook"], ["tide", "Tide"], ["widgets", "Widgets"], ["sleeve", "Cover"]];
const BACKDROPS: [BackdropChoice, string][] = [["live", "See-through (live wallpaper)"], ["wallpaper", "Still wallpaper"], ["picture", "My picture"], ["cover", "Album art"]];
const LIGHTS: LightStyle[] = ["song", "sunset", "ocean", "aurora", "neon", "gold", "white", "custom"];
const PRESETS: Record<string, number[]> = { sunset: [0xff5e3a, 0xff2d78, 0xffb03a], ocean: [0x00e5ff, 0x2b6cf6, 0x00ffc2], aurora: [0x37ff8b, 0x00c2ff, 0xa05bff], neon: [0xff00c8, 0x00f0ff, 0xf8ff00], gold: [0xffc94a, 0xff8a00, 0xffe9a8], white: [0xffffff, 0xdde8ff, 0xffffff] };
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
export function lightColours(): string[] {
  if (settings.lightStyle === "song") return [palette.glow, palette.second];
  if (settings.lightStyle === "custom") return settings.lightCustom.map(hex);
  return (PRESETS[settings.lightStyle] ?? PRESETS.sunset).map(hex);
}

// Live beat from the audio listener, with a pulse made from the word timings when nothing can be heard.
let heard: Beat & { at: number } = { level: 0, kick: 0, at: 0 };
listen<{ level: number; kick: number }>("beat", (b) => { heard = { ...b, at: performance.now() }; });
function beat(time: number): Beat {
  if (performance.now() - heard.at < 1000) return heard;
  let last = null as null | { time: number }; for (const w of lyrics.sheet.words) { if (w.time <= time) last = w; else break; }
  const burst = last ? Math.exp(-(time - last.time) * 4) : 0;
  return { level: 0.3 + 0.35 * burst, kick: burst };
}

let wallpaper: HTMLImageElement | null = null;
async function loadBackdrop(): Promise<HTMLImageElement | null> {
  const b = settings.backdrop;
  try {
    if (b === "picture" && settings.picturePath) { const d = await invoke<string | null>("image_data", { path: settings.picturePath }); if (d) return await loadImage(d); }
    if (b === "live" || b === "wallpaper" || (b === "picture")) { const d = await invoke<string | null>("wallpaper"); if (d) return await loadImage(d); }
  } catch { /* fall through to the cover */ }
  return null;
}

export function startAmbient(kind: "ambient" | "desktop" | "light") {
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const saving = q.get("saver") === "1";
  document.body.className = `ambient-body ${saving ? "saving" : ""} ${kind === "ambient" ? "" : "desk-body"}`;
  document.body.innerHTML = `<div id="bg" style="position:fixed;inset:0"></div><canvas class="stage" id="cv"></canvas><div id="cover"></div><div id="ui"></div>`;
  const bg = document.getElementById("bg")!, cv = document.getElementById("cv") as HTMLCanvasElement, ui = document.getElementById("ui")!, coverEl = document.getElementById("cover")!;
  const ctx = cv.getContext("2d")!;
  let art: HTMLImageElement | null = null, backdropImg: HTMLImageElement | null = null, bgImg: HTMLImageElement | null = null, lastArt = "";
  const resize = () => { const d = window.devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  addEventListener("resize", resize); resize();

  const refreshImages = async () => {
    if (state.artwork !== lastArt) { lastArt = state.artwork ?? ""; art = state.artwork ? await loadImage(state.artwork).catch(() => null) : null; }
    backdropImg = palette.backdrop ? await loadImage(palette.backdrop).catch(() => null) : null;
    bgImg = settings.backdrop === "cover" ? (palette.backdrop ? backdropImg : null) : await loadBackdrop();
    paintBg();
  };
  const staged = () => !!state.media && (lyrics.state === "synced" || settings.lyricStyle === "sleeve" || settings.lyricStyle === "glow");
  let lastBg = "";
  function paintBg() {
    if (kind !== "ambient") { bg.style.cssText = "position:fixed;inset:0"; return; }
    const style = settings.lyricStyle, own = paintsOwnScene(style) && staged();
    const soft = ["classic", "cards", "notebook"].includes(style) || !staged();
    const shade = ({ classic: 0.42, stars: 0.34, cards: 0.55, notebook: 0.22, tide: 0.5 } as Record<string, number>)[style] ?? 0.5;
    let image = "";
    if (bgImg) image = `url(${bgImg.src})`; else if (palette.backdrop) image = `url(${palette.backdrop})`;
    const blur = Math.max(settings.backdropBlur, soft ? 14 : 0);
    const css = `position:fixed;inset:-40px;background:#000 ${image} center/cover;filter:blur(${blur}px);display:${own ? "none" : "block"};transition:opacity .4s`;
    const key = css + shade; if (key === lastBg) return; lastBg = key;
    bg.style.cssText = css;
    const shadeEl = document.createElement("div"); shadeEl.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,${shade});display:${own ? "none" : "block"}`; bg.after(shadeEl); document.querySelectorAll("#shade").forEach((e) => e.remove()); shadeEl.id = "shade";
  }

  let loop = 0, lastDraw = 0;
  const tick = (now: number) => {
    loop = requestAnimationFrame(tick);
    const long = saving || kind === "desktop";
    const wanted = settings.lyricStyle === "sleeve" ? 1 : kind === "desktop" && !settings.desktopMotion ? 1 : fps(settings.lyricStyle, long);
    if (now - lastDraw < 1000 / wanted - 2) return; lastDraw = now;
    if (document.hidden) return;
    const time = elapsed(state.media) + settings.lyricOffset, b = beat(time);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (kind !== "light" && state.media && (lyrics.state === "synced" || settings.lyricStyle === "glow") && settings.lyricStyle !== "sleeve") {
      draw(ctx, { style: settings.lyricStyle, song: lyrics.sheet, time, beat: b, W: innerWidth, H: innerHeight, title: state.media.title, artist: state.media.artist, duration: state.media.duration, art, backdrop: backdropImg, glow: palette.glow, second: palette.second, card: palette.card, playing: state.media.playing, overlay: kind === "desktop" });
    }
    if (kind !== "desktop" && settings.edgeLight) edgeLight(ctx, innerWidth, innerHeight, now / 1000, lightColours(), settings.lightWidth, settings.lightSpeed, b, settings.lightSpread, settings.lightDance, !!state.media?.playing, settings.pillIsland || !settings.showIsland ? null : { w: 200, h: 28 });
    if (kind === "ambient") updateTimeline(time);
  };

  // ---- DOM pieces (cover page, idle player, controls) ----
  const clock = (s: number) => { const n = Math.round(s); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  let dragSeek: number | null = null;
  function updateTimeline(time: number) {
    const total = state.media?.duration ?? 0, done = dragSeek !== null ? dragSeek * total : time - settings.lyricOffset, share = total > 0 ? Math.min(1, done / total) : 0;
    document.querySelectorAll<HTMLElement>("[data-scrub]").forEach((el) => { el.querySelector<HTMLElement>(".fill")!.style.width = share * 100 + "%"; el.querySelector("[data-t0]")!.textContent = clock(done);
      el.querySelector("[data-t1]")!.textContent = el.dataset.remaining ? "-" + clock(Math.max(0, total - done)) : clock(total); });
  }
  const scrub = (remaining: boolean, width: number) => `<div class="scrub" data-scrub ${remaining ? 'data-remaining="1"' : ""} style="width:${width}px;color:rgba(255,255,255,.5)"><div class="bar" data-bar><div class="track"></div><div class="fill"></div></div><div class="times"><span data-t0></span><span data-t1></span></div></div>`;
  let lastCover = "", lastUI = "";
  function renderCover() {
    const m = state.media; const out = document.createElement("div");
    if (kind !== "ambient") { coverEl.innerHTML = ""; return; }
    if (staged() && settings.lyricStyle === "sleeve") {
      const side = Math.min(innerHeight * 0.44, innerWidth * 0.34);
      out.innerHTML = `<div class="cover-page"><div class="tint" style="background:linear-gradient(135deg,${palette.second.replace(/[\d.]+\)$/, ".22)")},transparent,${palette.glow.replace(/[\d.]+\)$/, ".14)")})"></div>
        <div class="frame" style="box-shadow:0 18px 30px rgba(0,0,0,.55),0 0 ${side * 0.5}px ${palette.glow.replace(/[\d.]+\)$/, ".28)")}"><div class="art" style="width:${side}px;height:${side}px">${state.artwork ? `<img src="${state.artwork}" data-open-player>` : `<div style="height:100%;display:flex;align-items:center;justify-content:center;opacity:.4"><span style="width:${side * 0.25}px;height:${side * 0.25}px;display:flex">${SYM.music}</span></div>`}</div></div>
        <h1>${esc(m?.title ?? "Nothing playing")}</h1><div class="artist">${esc(m?.artist ?? "")}</div>${saving ? "" : scrub(true, Math.max(side, 300))}</div>`;
    } else if (!staged()) {
      const side = Math.min(innerHeight * 0.4, innerWidth * 0.3);
      const note = !m ? "Play something and it appears here." : lyrics.state === "loading" ? "Looking for lyrics…" : lyrics.state === "off" ? "Lyrics are turned off in Settings." : "No timed lyrics for this song.";
      out.innerHTML = `<div class="player-card"><div class="cov" style="width:${side}px;height:${side}px;background:linear-gradient(135deg,#52e5ff,#2b6cf6,#6b2fd6)">${state.artwork ? `<img src="${state.artwork}" style="width:100%;height:100%;object-fit:cover" data-open-player>` : ""}</div>
        <div style="font-size:26px;font-weight:700">${esc(m?.title ?? "Nothing playing")}</div><div style="font-size:16px;opacity:.6">${esc(m?.artist ?? "")}</div><div style="font-size:13px;opacity:.5">${note}</div>${m && !saving ? scrub(false, Math.max(side, 300)) : ""}</div>`;
    }
    if (out.innerHTML !== lastCover) { lastCover = out.innerHTML; coverEl.innerHTML = lastCover; }
  }
  function renderUI() {
    if (kind !== "ambient") { ui.innerHTML = ""; return; }
    const m = state.media, st = staged();
    const html = `<div class="amb-ui"><div class="amb-top"><button class="pill" data-menu="bg"><span style="display:inline-flex;width:13px;height:13px">${SYM.page}</span>Background<span style="display:inline-flex;width:10px;height:10px;opacity:.6">${SYM.chevron}</span></button><button class="pill" data-act="desktop">${ICON.window.replace("<svg", '<svg style="width:12px;height:12px;vertical-align:-1px;margin-right:5px;fill:currentColor"')}Put on desktop</button><button class="round" data-act="close" title="Close ambient mode" aria-label="Close ambient mode">${ICON.close.replace("<svg", '<svg style="width:14px;height:14px;fill:currentColor"')}</button></div>
      <div class="amb-bottom"><div style="display:flex;gap:14px;align-items:center;padding-left:12px">${st && settings.lyricStyle === "glow" && m ? `<div class="np">${state.artwork ? `<img src="${state.artwork}" data-open-player>` : ""}<div class="np-t"><b>${esc(m.title)}</b><span>${esc(m.artist)}</span>${scrub(false, 260)}</div><div class="transport"><button class="icon" data-act="prev">${ICON.prev}</button><button class="icon big" data-act="toggle">${m.playing ? ICON.pause : ICON.play}</button><button class="icon" data-act="next">${ICON.next}</button></div></div>` : st && settings.lyricStyle === "classic" && m ? `<div class="transport"><button class="icon" data-act="prev">${ICON.prev}</button><button class="icon big" data-act="toggle">${m.playing ? ICON.pause : ICON.play}</button><button class="icon" data-act="next">${ICON.next}</button></div>` : st && settings.lyricStyle !== "sleeve" && m ? `<div class="np mini">${state.artwork ? `<img src="${state.artwork}" data-open-player>` : ""}<div class="np-t"><b>${esc(m.title)}</b><span>${esc(m.artist)}</span></div><div class="transport rt"><button class="icon" data-act="prev">${ICON.prev}</button><button class="icon big" data-act="toggle">${m.playing ? ICON.pause : ICON.play}</button><button class="icon" data-act="next">${ICON.next}</button></div></div>` : ""}</div>
      ${`<div class="picker">${STYLES.map(([s, t]) => `<button class="${s === settings.lyricStyle ? "on" : ""}" data-style="${s}">${t}</button>`).join("")}</div>`}</div></div>`;
    if (html !== lastUI) { lastUI = html; ui.innerHTML = html; }
  }
  const popup = (x: number, y: number, build: (m: HTMLElement) => void) => {
    document.querySelector(".menu-pop")?.remove(); const m = document.createElement("div"); m.className = "menu-pop"; build(m);
    document.body.append(m); m.style.right = Math.max(10, innerWidth - x - 120) + "px"; m.style.top = y + "px"; setTimeout(() => addEventListener("click", () => m.remove(), { once: true }), 0);
  };
  function backgroundMenu(ev: MouseEvent) {
    const r = (ev.target as HTMLElement).getBoundingClientRect();
    popup(r.right, r.bottom + 6, (m) => {
      const add = (label: string, fn: () => void, on = false) => { const d = document.createElement("div"); d.innerHTML = `<span style="width:12px;display:inline-flex">${on ? SYM.boxOn.replace('fill="currentColor"', 'fill="transparent"') : ""}</span>` + label.replace(/</g, "&lt;"); d.onclick = fn; m.append(d); };
      for (const [c, t] of BACKDROPS) add(t, () => { if (c === "picture" && !settings.picturePath) choosePicture(); else set("backdrop", c); }, settings.backdrop === c);
      add("Choose a picture…", choosePicture); m.append(document.createElement("hr"));
      add("Screen edge light", () => set("edgeLight", !settings.edgeLight), settings.edgeLight);
      for (const l of LIGHTS) add("Light: " + (l === "song" ? "Match the song" : l[0].toUpperCase() + l.slice(1)), () => set("lightStyle", l), settings.lightStyle === l);
      m.append(document.createElement("hr"));
      for (const b of [0, 6, 14, 28]) add(b === 0 ? "Picture blur: Sharp" : "Picture blur: " + b, () => set("backdropBlur", b), settings.backdropBlur === b);
      m.append(document.createElement("hr"));
      add("Lyrics earlier", () => set("lyricOffset", settings.lyricOffset + 0.25)); add("Lyrics later", () => set("lyricOffset", settings.lyricOffset - 0.25));
      add(`Reset timing (now ${settings.lyricOffset >= 0 ? "+" : ""}${settings.lyricOffset.toFixed(2)} s)`, () => set("lyricOffset", 0));
    });
  }
  async function choosePicture() { await emit("ambient-close-for-dialog"); const p = await invoke<string[] | null>("pick_files", { images: true }); if (p?.[0]) { set("picturePath", p[0]); set("backdrop", "picture"); } emit("ambient-reopen"); }

  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, a = t.closest<HTMLElement>("[data-act]"), s = t.closest<HTMLElement>("[data-style]"), mn = t.closest<HTMLElement>("[data-menu]");
    if (s) set("lyricStyle", s.dataset.style as LyricStyle);
    else if (mn) backgroundMenu(e);
    else if (t.closest("[data-open-player]")) invoke("media_control", { action: "open" });
    else if (a) { const act = a.dataset.act; if (act === "close") invoke("close_window", { kind: "ambient" }); else if (act === "desktop") emit("toggle-desktop"); else invoke("media_control", { action: act }); }
  });
  document.addEventListener("pointerdown", (e) => {
    const bar = (e.target as HTMLElement).closest<HTMLElement>("[data-bar]"); if (!bar || !state.media?.duration) return;
    const at = (x: number) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / r.width)); };
    dragSeek = at(e.clientX); bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { dragSeek = at(m.clientX); };
    const up = (u: PointerEvent) => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); const s = at(u.clientX); dragSeek = null; invoke("media_seek", { seconds: s * state.media!.duration }); state.media!.position = s * state.media!.duration; state.media!.stamp = Date.now(); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up);
  });
  // Escape closes. The saver also ends on any key, click or movement (the controller watches the idle time as well).
  addEventListener("keydown", (e) => { if (kind === "ambient" && (e.key === "Escape" || saving)) invoke("close_window", { kind: "ambient" }); });
  // Controls fade away while the pointer rests, as in a video player.
  let restTimer: number | undefined;
  const wake = () => { document.body.classList.remove("resting"); clearTimeout(restTimer); restTimer = window.setTimeout(() => { if (settings.lyricStyle === "glow") document.body.classList.add("resting"); }, 6000); };
  // Only the Glow style tucks its controls away, and only after the pointer rests a while.
  if (kind === "ambient") { addEventListener("mousemove", wake); addEventListener("keydown", wake); wake(); }
  if (saving) { let ready = false; setTimeout(() => (ready = true), 1500); for (const ev of ["mousedown", "mousemove", "wheel", "touchstart"]) addEventListener(ev, () => { if (ready) invoke("close_window", { kind: "ambient" }); }, { passive: true }); }

  const all = async () => { await refreshImages(); renderCover(); renderUI(); };
  onSettings(all); onMedia(all); onPalette(all); onLyrics(all); all();
  if (kind === "ambient") { listen("ambient-pulse", () => {}); }
  loop = requestAnimationFrame(tick);
  invoke("ears", { on: kind !== "desktop" ? true : settings.edgeLight });
  addEventListener("beforeunload", () => { cancelAnimationFrame(loop); invoke("ears", { on: false }); });
}
