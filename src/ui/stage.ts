// The ten lyric styles, drawn on a canvas every frame with the current song time and beat.
import { Song } from "../core/lyrics";
import type { LyricStyle } from "./state";
import { springAt, SPRINGS } from "./motion";
const sp = (t: number, k: keyof typeof SPRINGS) => springAt(t, SPRINGS[k][0], SPRINGS[k][1]);

export interface Beat { level: number; kick: number }
export interface Stage {
  style: LyricStyle; song: Song; time: number; beat: Beat; W: number; H: number; title: string; artist: string; duration: number;
  art: HTMLImageElement | null; backdrop: HTMLImageElement | null; glow: string; second: string; card: string; playing: boolean; overlay: boolean;
}
const FONT = `"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif`;
const SERIF = `"Georgia","Cambria",serif`;
const HAND = `"Segoe Print","Bradley Hand","Comic Sans MS",cursive`;
export const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return 1 - Math.pow(1 - t, 3); };
export const spring = (x: number) => { const t = Math.min(1, Math.max(0, x)) - 1; return 1 + 2.7 * t * t * t + 1.7 * t * t; };
export const noise = (i: number) => { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); };

const rowCache = new Map<string, string[]>();
function rows(ctx: CanvasRenderingContext2D, text: string, font: string, width: number): string[] {
  const key = `${font}|${Math.round(width)}|${text}`; const known = rowCache.get(key); if (known) return known;
  ctx.font = font; const out: string[] = []; let row = "";
  for (const word of text.split(" ").filter(Boolean)) { const longer = row ? row + " " + word : word; if (ctx.measureText(longer).width > width && row) { out.push(row); row = word; } else row = longer; }
  if (row) out.push(row);
  if (rowCache.size > 600) rowCache.clear(); rowCache.set(key, out); return out;
}
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height), dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function artBox(ctx: CanvasRenderingContext2D, st: Stage, x: number, y: number, side: number) {
  ctx.save(); rrect(ctx, x, y, side, side, side * 0.18); ctx.clip();
  if (st.art) cover(ctx, st.art, x, y, side, side);
  else { const g = ctx.createLinearGradient(x, y, x + side, y + side); g.addColorStop(0, "#52e5ff"); g.addColorStop(0.5, "#2b6cf6"); g.addColorStop(1, "#6b2fd6"); ctx.fillStyle = g; ctx.fillRect(x, y, side, side); ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.font = `700 ${side * 0.4}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("♪", x + side / 2, y + side / 2); }
  ctx.restore();
}
function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = "left", base: CanvasTextBaseline = "alphabetic") {
  ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y);
}

export function draw(ctx: CanvasRenderingContext2D, st: Stage) {
  ctx.clearRect(0, 0, st.W, st.H); ctx.save();
  switch (st.style) {
    case "classic": classic(ctx, st); break; case "stars": stars(ctx, st); break; case "cards": cards(ctx, st); break; case "bloom": bloom(ctx, st); break;
    case "notebook": notebook(ctx, st); break; case "glow": glow(ctx, st); break; case "tide": tide(ctx, st); break; case "widgets": widgets(ctx, st); break; case "wall": wall(ctx, st); break; case "cinema": cinema(ctx, st); break;
  }
  ctx.restore();
}
/** Styles that paint a whole scene of their own, so the page background is not needed behind them. */
export const paintsOwnScene = (s: LyricStyle) => ["glow", "bloom", "widgets", "wall", "cinema", "sleeve"].includes(s);
export function fps(style: LyricStyle, long: boolean): number {
  switch (style) { case "wall": return long ? 15 : 30; case "glow": return long ? 20 : 30; case "classic": case "notebook": case "cards": case "widgets": return long ? 10 : 15; case "cinema": case "bloom": case "tide": return long ? 15 : 24; case "stars": return long ? 20 : 30; default: return 1; }
}

// ---- Classic: the cover on the left and big verses gliding up on the right ----
function classic(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time } = st; const now = song.line(time) ?? 0;
  const side = Math.min(W * 0.3, H * 0.5), gap = W * 0.07, total = side + gap + W * 0.44, x0 = (W - total) / 2;
  const cy = H / 2; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 12; artBox(ctx, st, x0, cy - side / 2 - 30, side); ctx.restore();
  const by = cy - side / 2 - 30 + side + 20;
  rrect(ctx, x0, by, side, 5, 3); ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fill();
  if (st.duration > 0) { rrect(ctx, x0, by, side * Math.min(1, time / st.duration), 5, 3); ctx.fillStyle = "#fff"; ctx.fill(); }
  text(ctx, st.title, x0 + side / 2, by + 36, `700 19px ${FONT}`, "#fff", "center"); text(ctx, st.artist, x0 + side / 2, by + 58, `400 15px ${FONT}`, "rgba(255,255,255,.65)", "center");
  const font = `700 ${Math.min(W / 34, 44)}px ${FONT}`, colX = x0 + side + gap, colW = W * 0.44;
  const since = song.lines[now] ? time - song.lines[now].time : 1, k = Math.min(1.2, sp(since, "classic"));
  let y = H * 0.06 + H * 0.19;
  const from = Math.max(0, now - 1), to = Math.min(song.lines.length, now + 4);
  // Lines glide up one place as each verse arrives.
  let offset = 0; const heights: number[] = [];
  for (let i = from; i < to; i++) heights.push(rows(ctx, song.lines[i]?.text ?? "", font, colW).length * Math.min(W / 34, 44) * 1.2 + 26);
  if (now > 0) offset = heights[0] * (1 - k);
  // The verse block is top aligned in a box 62% of the screen tall, 6% down from its top, centred.
  y = H * 0.19 + H * 0.06 + offset;
  for (let i = from; i < to; i++) {
    const op = i === now ? 1 : i < now ? 0.25 : Math.max(0.15, 0.45 - (i - now - 1) * 0.12);
    ctx.globalAlpha = op * (i === to - 1 && now + 4 === i + 1 ? k : 1);
    const lines = rows(ctx, song.lines[i].text, font, colW), lh = Math.min(W / 34, 44) * 1.2;
    for (const r of lines) { text(ctx, r, colX, y + lh * 0.8, font, "#fff"); y += lh; }
    y += 26;
  }
  ctx.globalAlpha = 1;
}

// ---- Stars: follows single words, joined into a web ----
function stars(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time, beat } = st; const now = song.line(time); if (now === null) return;
  const web = (verse: number, fade: number) => {
    const ws = song.groups[verse]; if (!ws || !ws.length || fade <= 0.01) return;
    const face = `700 30px ${FONT}`; ctx.font = face;
    const widths = ws.map((w) => Math.max(54, ctx.measureText(w.text).width));
    const room = W * 0.62, gap = 54; const rws: number[][] = [[]]; let used = 0;
    widths.forEach((w, i) => { if (used + w > room && rws[rws.length - 1].length) { rws.push([]); used = 0; } rws[rws.length - 1].push(i); used += w + gap; });
    const pts: { x: number; y: number }[] = new Array(ws.length);
    rws.forEach((row, r) => { let x = (W - row.reduce((a, i) => a + widths[i] + gap, -gap)) / 2;
      row.forEach((i, n) => { const seed = verse * 41 + i; const y = H * 0.5 + (r - (rws.length - 1) / 2) * 138 + (n % 2 === 0 ? -20 : 20) + (noise(seed) - 0.5) * 20;
        pts[i] = { x: x + widths[i] / 2, y: y + Math.sin(time * 1.1 + i) * 3 * (1 + beat.level) - 18 }; x += widths[i] + gap; }); });
    const extra = (i: number) => ({ x: pts[i].x + 30 + noise(verse * 17 + i) * 40, y: pts[i].y - 28 - noise(verse * 29 + i) * 34 });
    let sung = -1; ws.forEach((w, i) => { if (w.time <= time) sung = i; }); if (sung < 0) return;
    ctx.lineWidth = 1.3; ctx.strokeStyle = `rgba(255,255,255,${0.5 * fade})`; ctx.beginPath();
    const thread = (a: { x: number; y: number }, b: { x: number; y: number }, g: number) => { ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * g, a.y + (b.y - a.y) * g); };
    for (let i = 0; i <= sung; i++) { const g = ease((time - ws[i].time) / 0.25), p = pts[i], s = extra(i);
      if (i > 0) { thread(pts[i - 1], p, g); thread(extra(i - 1), p, g); thread(extra(i - 1), s, g); } thread(p, s, g); }
    ctx.stroke();
    for (let i = 0; i <= sung; i++) for (const [pt, r] of [[pts[i], 4], [extra(i), 2.5]] as [{ x: number; y: number }, number][]) { ctx.fillStyle = `rgba(255,255,255,${fade})`; ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, 7); ctx.fill(); }
    for (let i = 0; i <= sung; i++) {
      const current = i === sung && fade >= 1, p = pts[i], pop = spring((time - ws[i].time) / 0.28);
      ctx.save();
      if (current) { ctx.shadowColor = st.glow; ctx.shadowBlur = 18; } else text(ctx, ws[i].text, p.x + 1.5, p.y + 31.5, `700 25px ${FONT}`, `rgba(0,0,0,${0.55 * fade})`, "center", "middle");
      text(ctx, ws[i].text, p.x, p.y + 30 + (current ? 12 : 0), `700 ${current ? 30 + 34 * pop + beat.kick * 6 : 25}px ${FONT}`, `rgba(255,255,255,${fade * (current ? 1 : 0.78)})`, "center", "middle");
      ctx.restore();
      if (current) { const r = 20 + beat.kick * 9; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(p.x + dx * r * 0.45, p.y + dy * r * 0.45); ctx.lineTo(p.x + dx * r * 1.5, p.y + dy * r * 1.5); } ctx.stroke(); }
    }
  };
  if (now > 0) web(now - 1, 0.5 * (1 - (time - song.lines[now].time) / 0.5));
  web(now, 1);
}

// ---- Bloom: the cover swells to fill the screen and moves with the music ----
function bloom(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time, beat } = st; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const pic = st.art ?? st.backdrop; if (!pic) return;
  const cx = W / 2, cy = H / 2, open = ease((time % 1000) / 2.5);
  if (st.backdrop) { const s = W * (1.15 + beat.level * 0.12); ctx.globalAlpha = 0.5; ctx.drawImage(st.backdrop, cx - s / 2, cy - s / 2, s, s); ctx.globalAlpha = 1; }
  const side = H * (0.5 + 0.28 * open) * (1 + beat.kick * 0.09 + Math.sin(time * 0.5) * 0.03);
  ctx.globalCompositeOperation = "screen";
  for (const [shift, col] of [[-1, "#ff3d8b"], [1, "#37e6ff"]] as [number, string][]) {
    ctx.globalAlpha = 0.16 + beat.kick * 0.35; ctx.save(); ctx.translate(shift * (10 + 44 * beat.kick), shift * 6); const s = side * (1.05 + beat.kick * 0.1);
    const o = document.createElement("canvas"); o.width = o.height = 128; const og = o.getContext("2d")!; og.drawImage(pic, 0, 0, 128, 128); og.globalCompositeOperation = "multiply"; og.fillStyle = col; og.fillRect(0, 0, 128, 128);
    ctx.drawImage(o, cx - s / 2, cy - s / 2, s, s); ctx.restore(); }
  ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate((Math.sin(time * 0.4) * 1.6 * Math.PI) / 180); ctx.translate(-cx, -cy);
  rrect(ctx, cx - side / 2, cy - side / 2, side, side, 26 * (1 - open) + 8); ctx.clip(); cover(ctx, pic, cx - side / 2, cy - side / 2, side, side); ctx.restore();
  ctx.fillStyle = "rgba(0,0,0,.28)"; for (let x = 0; x < W; x += 13) for (let y = 0; y < H; y += 13) ctx.fillRect(x, y, 3.4, 3.4);
  const g = ctx.createLinearGradient(0, H * 0.6, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.85)"); ctx.fillStyle = g; ctx.fillRect(0, H * 0.6, W, H * 0.4);
  const now = song.line(time); if (now === null) return;
  const font = `800 ${Math.min(W / 30, 46)}px ${FONT}`, verse = rows(ctx, song.lines[now].text, font, W * 0.5), k = ease((time - song.lines[now].time) / 0.4);
  ctx.globalAlpha = k; ctx.shadowColor = "#000"; ctx.shadowBlur = 10;
  verse.forEach((r, i) => text(ctx, r, cx, H * 0.78 + i * 56 + (1 - k) * 24, font, "#fff", "center", "middle"));
}

// ---- Notebook ----
const INK = "#1b2440";
function notebook(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time } = st; const page = { x: W * 0.22, y: H * 0.08, w: W * 0.54, h: H * 0.78 };
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 26; ctx.shadowOffsetX = 12; rrect(ctx, page.x, page.y, page.w, page.h, 7); ctx.fillStyle = "#222"; ctx.fill(); ctx.restore();
  for (const k of [3, 2, 1]) { rrect(ctx, page.x + k * 3, page.y + k * 4, page.w, page.h, 7); const v = Math.round(255 * (0.9 - k * 0.05)); ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fill(); }
  const sheet = ctx.createLinearGradient(page.x, page.y, page.x + page.w, page.y + page.h); sheet.addColorStop(0, "#fdfbf4"); sheet.addColorStop(1, "#f1eada"); rrect(ctx, page.x, page.y, page.w, page.h, 7); ctx.fillStyle = sheet; ctx.fill();
  ctx.fillStyle = "rgba(140,123,94,.22)"; for (let k = 0; k < 900; k++) ctx.fillRect(page.x + noise(k) * page.w, page.y + noise(k + 977) * page.h, 1.4, 1.4);
  ctx.strokeStyle = "rgba(138,90,43,.14)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(page.x + page.w - 130, page.y + page.h - 117, 60, 58, 0, 0, 7); ctx.stroke();
  const rule = page.h / 13; ctx.strokeStyle = "rgba(108,155,201,.42)"; ctx.lineWidth = 1; ctx.beginPath(); for (let k = 2; k < 13; k++) { ctx.moveTo(page.x, page.y + rule * k); ctx.lineTo(page.x + page.w, page.y + rule * k); } ctx.stroke();
  ctx.strokeStyle = "rgba(208,80,90,.65)"; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(page.x + 74, page.y); ctx.lineTo(page.x + 74, page.y + page.h); ctx.stroke();
  for (let y = page.y + 28; y < page.y + page.h - 20; y += 36) { ctx.fillStyle = "rgba(0,0,0,.75)"; ctx.beginPath(); ctx.arc(page.x + 22, y, 6.5, 0, 7); ctx.fill();
    ctx.lineCap = "round"; ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(page.x + 23, y); ctx.bezierCurveTo(page.x + 4, y + 9, page.x - 22, y + 6, page.x - 17, y - 9); ctx.stroke();
    ctx.strokeStyle = "#cfcfcf"; ctx.lineWidth = 4.5; ctx.stroke(); }
  ctx.save(); ctx.translate(page.x + page.w / 2 + 40, page.y + 4); ctx.rotate((-2.5 * Math.PI) / 180); ctx.fillStyle = "rgba(233,217,166,.72)"; ctx.fillRect(-80, -18, 160, 36); text(ctx, st.title.slice(0, 22), 0, 0, `15px ${HAND}`, "rgba(27,36,64,.8)", "center", "middle"); ctx.restore();
  const current = song.line(time); if (current === null) return;
  const font = `700 ${Math.min(W / 38, 40)}px ${HAND}`, width = page.w - 140;
  let first = 0, usedRows = 0; for (let i = 0; i <= current; i++) { const n = rows(ctx, song.lines[i].text, font, width).length; if (usedRows + n > 11) { first = i; usedRows = 0; } usedRows += n; }
  let line = 2;
  for (let i = first; i <= current; i++) {
    const verse = rows(ctx, song.lines[i].text, font, width), written = i === current ? Math.min(1, (time - song.lines[i].time) / Math.min(2.4, song.length(i))) : 1;
    verse.forEach((r, n) => { ctx.font = font; const w = ctx.measureText(r).width, h = Math.min(W / 38, 40);
      const wobble = (noise(i * 13 + n) - 0.5) * 6, ax = page.x + 90 + wobble, ay = page.y + rule * line - h * 0.34, part = Math.min(1, Math.max(0, written * verse.length - n));
      ctx.save(); ctx.beginPath(); ctx.rect(ax - 4, ay - h * 1.2, (w + 8) * part, h * 2.4); ctx.clip(); text(ctx, r, ax, ay, font, `rgba(27,36,64,${i === current ? 0.96 : 0.62})`); ctx.restore();
      if (part > 0 && part < 1) pencil(ctx, ax + w * part, ay + h * 0.18 + Math.sin(time * 34) * 3.5); line++; });
  }
  // The pencil holder stands in for Wisp, which the page reserves a corner for.
}
function pencil(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate((40 * Math.PI) / 180);
  ctx.fillStyle = "#d9ae78"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-9, -30); ctx.lineTo(9, -30); ctx.fill(); ctx.fillStyle = "#333"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-3, -10); ctx.lineTo(3, -10); ctx.fill();
  [[-9, "#e0a21b"], [-3, "#ffc93c"], [3, "#f2b124"]].forEach(([px, c]) => { ctx.fillStyle = c as string; ctx.fillRect(px as number, -168, 6, 138); });
  ctx.fillStyle = "#aaa"; ctx.fillRect(-9, -184, 18, 16); ctx.fillStyle = "#e88a8f"; rrect(ctx, -9, -205, 18, 22, 5); ctx.fill(); ctx.restore();
}

// ---- Tide: one quiet verse over one thin line of water ----
function tide(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time, beat } = st; const y = H * 0.74;
  ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1.5; ctx.lineCap = "round"; ctx.beginPath();
  for (let x = W * 0.25, n = 0; x <= W * 0.75; x += 8, n++) { const py = y + Math.sin(x / 38 - time * 2) * (1.5 + beat.level * 5 + beat.kick * 4); n === 0 ? ctx.moveTo(x, py) : ctx.lineTo(x, py); } ctx.stroke();
  const prog = st.duration > 0 ? Math.min(1, time / st.duration) : 0; drawMiniWisp(ctx, W * (0.25 + 0.5 * prog), y - 24, 54, st.playing);
  const now = song.line(time); if (now === null) return;
  const font = `300 ${Math.min(W / 28, 50)}px ${SERIF}`, verse = rows(ctx, song.lines[now].text, font, W * 0.6), k = ease((time - song.lines[now].time) / 0.7);
  ctx.globalAlpha = k; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 9;
  verse.forEach((r, i) => text(ctx, r, W / 2, H * 0.45 + i * 64 - (verse.length - 1) * 32, font, "#fff", "center", "middle"));
}
function drawMiniWisp(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, awake: boolean) {
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 110, size / 110);
  const drop = new Path2D("M62 6 C58 28 93 43 93 69 C93 88 76 99 55 99 C34 99 17 88 17 69 C17 44 50 36 62 6 Z");
  ctx.lineJoin = "round"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 13; ctx.stroke(drop);
  const g = ctx.createLinearGradient(22, 0, 88, 110); g.addColorStop(0, "#52e5ff"); g.addColorStop(1, "#2b6bf5"); ctx.fillStyle = g; ctx.fill(drop);
  ctx.strokeStyle = "#17122b"; ctx.lineWidth = 6.5; ctx.stroke(drop); ctx.fillStyle = "#17122b"; rrect(ctx, 33, 57, 44, 23, 11.5); ctx.fill();
  ctx.strokeStyle = "#c7faff"; ctx.lineCap = "round"; ctx.lineWidth = awake ? 6 : 2.5; ctx.beginPath();
  for (const ex of [46, 64]) { if (awake) { ctx.moveTo(ex, 65.5); ctx.lineTo(ex, 71.5); } else { ctx.moveTo(ex - 4, 70); ctx.lineTo(ex + 4, 70); } } ctx.stroke(); ctx.restore();
}

// ---- Pop-ups: the last verse as a sent message, the current one as a little piece of interface ----
function cards(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time } = st; const now = song.line(time); if (now === null) return;
  const k = sp(time - song.lines[now].time, "cards");
  if (now > 0) {
    // The previous verse, already sent: a soft bubble, up and to the right.
    const font = `700 ${Math.min(W / 60, 22)}px ${FONT}`; ctx.font = font; const t = song.lines[now - 1].text;
    const w = Math.min(ctx.measureText(t).width + 32, W * 0.4), h = 44, x = W / 2 + W * 0.15 - w / 2, y = H / 2 - 140 - (1 - Math.min(1, k)) * -60;
    ctx.globalAlpha = 0.85; rrect(ctx, x, y, w, h, 22); ctx.fillStyle = st.card; ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); text(ctx, t, x + w / 2, y + h / 2 + 1, font, "rgba(255,255,255,.75)", "center", "middle"); ctx.restore();
    text(ctx, "Read", x + w - 10, y + h + 12, `600 10px ${FONT}`, "rgba(255,255,255,.45)", "right", "middle"); ctx.globalAlpha = 1;
  }
  const variant = now % 3, font = `800 ${Math.min(W / 42, 30)}px ${FONT}`, w = Math.min(W * 0.44, 520), lines = rows(ctx, song.lines[now].text, font, w - 110), lh = Math.min(W / 42, 30) * 1.15, h = 62 + lines.length * lh;
  const x = W / 2 - w / 2, y = H / 2 - h / 2 + 20;
  ctx.save(); ctx.globalAlpha = Math.min(1, k); ctx.translate(W / 2, y + h / 2 + (1 - Math.min(1, k)) * 80); const sc = 0.6 + 0.4 * k; ctx.scale(sc, sc); ctx.translate(-W / 2, -(y + h / 2));
  ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
  rrect(ctx, x, y, w, h, 20); ctx.fillStyle = variant === 2 ? st.card : "#141414"; ctx.fill(); ctx.shadowColor = "transparent";
  ctx.strokeStyle = "rgba(255,255,255,.16)"; ctx.lineWidth = 1; ctx.stroke();
  const header = variant === 0 ? `Send to ${st.artist || "Wisp"}` : variant === 1 ? "Now singing" : st.title;
  text(ctx, header, x + 18, y + 26, `500 13px ${FONT}`, "rgba(255,255,255,.6)", "left", "middle");
  lines.forEach((r, n) => text(ctx, r, x + 18, y + 44 + n * lh, font, "#fff", "left", "top"));
  // The action on the right: an arrow in a ring, coloured by the cover.
  const cx = x + w - 38, cy = y + h / 2 - 6; ctx.strokeStyle = st.glow; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(cx, cy, 15, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy); ctx.moveTo(cx + 2, cy - 5); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx + 2, cy + 5); ctx.stroke();
  text(ctx, variant === 0 ? "Hold" : variant === 1 ? "Next" : "Play", cx, cy + 27, `500 11px ${FONT}`, "rgba(255,255,255,.7)", "center", "middle");
  ctx.restore();
}

// ---- Widgets: the verse as a home-screen widget over the cover ----
function widgets(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time } = st; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  if (st.art) { cover(ctx, st.art, 0, 0, W, H); ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(0, 0, W, H); }
  const now = song.line(time), tile = Math.min(W * 0.4, H * 0.62), gap = 22, x0 = W / 2 - tile - gap / 2, y0 = H / 2 - tile / 2;
  const panel = (x: number, y: number, w: number, h: number) => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 24; rrect(ctx, x, y, w, h, 34); ctx.fillStyle = "rgba(20,20,26,.62)"; ctx.fill(); ctx.restore(); ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 1; rrect(ctx, x, y, w, h, 34); ctx.stroke(); };
  panel(x0, y0, tile, tile); panel(x0 + tile + gap, y0, tile, tile / 2 - gap / 2); panel(x0 + tile + gap, y0 + tile / 2 + gap / 2, tile, tile / 2 - gap / 2);
  if (now !== null) { const font = `800 ${Math.min(tile / 8, 40)}px ${FONT}`, v = rows(ctx, song.lines[now].text, font, tile - 56), k = ease((time - song.lines[now].time) / 0.4);
    ctx.globalAlpha = k; v.forEach((r, n) => text(ctx, r, x0 + 28, y0 + tile / 2 - (v.length * Math.min(tile / 8, 40) * 1.2) / 2 + n * Math.min(tile / 8, 40) * 1.2 + (1 - k) * 18, font, "#fff", "left", "top")); ctx.globalAlpha = 1;
    if (now > 0) { const pf = `600 ${Math.min(tile / 14, 24)}px ${FONT}`; rows(ctx, song.lines[now - 1].text, pf, tile - 56).slice(0, 2).forEach((r, n) => text(ctx, r, x0 + tile + gap + 28, y0 + 36 + n * 30, pf, "rgba(255,255,255,.55)", "left", "top")); } }
  const bx = x0 + tile + gap, by = y0 + tile / 2 + gap / 2; artBox(ctx, st, bx + 24, by + 24, tile / 2 - gap / 2 - 48);
  const tx = bx + tile / 2 - gap / 2 - 24 + 24 + 14; text(ctx, st.title, tx, by + 56, `700 20px ${FONT}`, "#fff"); text(ctx, st.artist, tx, by + 84, `400 15px ${FONT}`, "rgba(255,255,255,.6)");
  if (st.duration > 0) { rrect(ctx, tx, by + tile / 2 - gap / 2 - 52, tile - (tx - bx) - 28, 5, 3); ctx.fillStyle = "rgba(255,255,255,.2)"; ctx.fill(); rrect(ctx, tx, by + tile / 2 - gap / 2 - 52, (tile - (tx - bx) - 28) * Math.min(1, time / st.duration), 5, 3); ctx.fillStyle = "#fff"; ctx.fill(); }
}

// ---- Wall: a tilted card of verses over giant words sliding past, as on the Mac ----
const stripCache = new Map<string, HTMLCanvasElement>();
function strip(text: string, h: number): HTMLCanvasElement {
  const key = `${Math.round(h)}|${text}`; const known = stripCache.get(key); if (known) return known;
  const c = document.createElement("canvas"), g = c.getContext("2d")!, font = `900 ${h * 0.9}px "SF Pro Display","Arial Narrow","Segoe UI",sans-serif`;
  g.font = font; const label = text.toUpperCase() + "   "; c.width = Math.min(6000, Math.max(80, Math.ceil(g.measureText(label).width))); c.height = Math.ceil(h);
  g.font = font; g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(label, 0, h / 2);
  if (stripCache.size > 40) stripCache.clear(); stripCache.set(key, c); return c;
}
function wall(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time } = st, clock = performance.now() / 1000;
  const sky = ctx.createLinearGradient(0, 0, W, H); sky.addColorStop(0, st.card); sky.addColorStop(1, "#0e0c0c"); ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  const now = song.line(time) ?? 0, rh = H / 5.4;
  // Seven rows of the verses around this one, each sliding slowly, alternate rows the other way.
  for (let i = 0; i < 7; i++) {
    const text = song.lines.length ? song.lines[Math.max(0, Math.min(song.lines.length - 1, now + i - 3))].text : ""; if (!text) continue;
    const img = strip(text, rh), wide = img.width, speed = 26 + ((i * 7) % 5) * 5;
    let x = ((clock * speed + wide * ((i * 3) % 7) / 7) % wide); x = i % 2 === 0 ? x - wide : -x;
    const y = H - (i + 1) * rh + rh * 0.3;
    ctx.globalAlpha = i === 3 ? 0.32 : 0.14;
    for (let px = x; px < W; px += wide) ctx.drawImage(img, px, y);
  }
  ctx.globalAlpha = 1;
  // The card: the cover softened and tinted with its own colour, turned a little.
  const cw = Math.min(780, W * 0.6), ch = Math.min(520, H * 0.6);
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((-2.5 * Math.PI) / 180); ctx.translate(-cw / 2, -ch / 2);
  rrect(ctx, -10, 8, cw + 20, ch + 20, 34); ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.filter = "blur(14px)"; ctx.fill(); ctx.filter = "none";
  ctx.save(); rrect(ctx, 0, 0, cw, ch, 30); ctx.clip(); ctx.fillStyle = st.card; ctx.fillRect(0, 0, cw, ch);
  if (st.backdrop) { ctx.globalAlpha = 0.85; cover(ctx, st.backdrop, 0, 0, cw, ch); ctx.globalAlpha = 1; }
  const tint = ctx.createLinearGradient(0, 0, 0, ch); tint.addColorStop(0, "rgba(0,0,0,.12)"); tint.addColorStop(1, "rgba(0,0,0,.5)"); ctx.fillStyle = tint; ctx.fillRect(0, 0, cw, ch);
  // Header: cover, title, artist, and a little waveform.
  artBox(ctx, st, 34, 34, 68);
  text(ctx, st.title, 116, 60, `700 20px ${FONT}`, "#fff", "left", "middle"); text(ctx, st.artist, 116, 86, `400 15px ${FONT}`, "rgba(255,255,255,.7)", "left", "middle");
  ctx.fillStyle = "#fff"; for (let k = 0; k < 5; k++) { const bh = 8 + 14 * Math.abs(Math.sin(clock * 3 + k)) * (st.playing ? 1 : 0.3); rrect(ctx, cw - 70 + k * 7, 68 - bh / 2, 4, bh, 2); ctx.fill(); }
  // Verses: the sung line second from the top, gliding up as the song moves on.
  const top = 136, room = ch - top - 20, size = Math.min(46, W / 32), font = `800 ${size}px ${FONT}`, maxW = cw - 68;
  const since = song.lines[now] ? time - song.lines[now].time : 9, k = sp(since, "wall");
  ctx.save(); ctx.beginPath(); ctx.rect(0, top - 6, cw, room + 6); ctx.clip();
  const fade = ctx.createLinearGradient(0, top, 0, top + room);
  let y = top + (1 - Math.min(1, k)) * 60 - (now > 0 ? 0 : 0);
  for (let i = Math.max(0, now - 1); i < Math.min(song.lines.length, now + 5); i++) {
    const cur = i === now, sc = cur ? 1 : 0.76, rowsOf = rows(ctx, song.lines[i].text, font, maxW / sc), lh = size * 1.15 * sc;
    const alpha = cur ? 1 : i < now ? 0.24 : Math.max(0.16, 0.4 - (i - now - 1) * 0.08);
    const fadeAt = Math.min(1, Math.max(0, (y - top) / room)), edge = fadeAt > 0.68 ? Math.max(0, 1 - (fadeAt - 0.68) / 0.29) : 1;
    ctx.save(); ctx.translate(34, y); ctx.scale(sc, sc);
    if (cur && song.groups[i]?.length) {
      // Words light up as they are sung.
      let lit = song.groups[i].filter((w) => w.time <= time).length, n = 0;
      rowsOf.forEach((r, ri) => { let x = 0; for (const w of r.split(" ")) { ctx.font = font; ctx.globalAlpha = (n++ < lit ? 1 : 0.38) * edge; ctx.fillStyle = "#fff"; ctx.textBaseline = "top"; ctx.fillText(w, x, ri * size * 1.15); x += ctx.measureText(w + " ").width; } });
    } else { ctx.globalAlpha = alpha * edge; rowsOf.forEach((r, ri) => text(ctx, r, 0, ri * size * 1.15, font, "#fff", "left", "top")); }
    ctx.restore(); y += rowsOf.length * lh + 20;
  }
  void fade; ctx.restore(); ctx.restore(); ctx.restore();
  ctx.strokeStyle = st.glow; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.5; ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((-2.5 * Math.PI) / 180); rrect(ctx, -cw / 2, -ch / 2, cw, ch, 30); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1;
}

// ---- Cinema ----
function cinema(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, song, time, beat } = st; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const now = song.line(time) ?? 0, into = song.lines[now] ? Math.max(0, time - song.lines[now].time) : 0, k = Math.min(1, into / Math.max(1, song.length(now) + 1));
  const grades = [["#ff8a3d", "#3a0f2e"], ["#5aa9ff", "#07142e"], ["#ffd36e", "#4a2407"], ["#c58bff", "#14082e"]], gr = grades[now % grades.length];
  const pic = st.art ?? st.backdrop;
  if (pic) { ctx.save(); const sc = 1.12 + noise(now) * 0.3 + k * 0.12 + beat.kick * 0.02; ctx.translate(W / 2 + (noise(now + 3) - 0.5) * W * 0.16 + (now % 2 === 0 ? 1 : -1) * k * 30, H / 2 + (noise(now + 7) - 0.5) * H * 0.1); ctx.scale(sc, sc); cover(ctx, pic, -W / 2, -H / 2, W, H); ctx.restore(); }
  ctx.globalCompositeOperation = "multiply"; const lg = ctx.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, gr[0] + "59"); lg.addColorStop(1, gr[1] + "bf"); ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "screen"; const cx = W * (0.2 + 0.6 * noise(now + 11)), rg = ctx.createRadialGradient(cx, H * 0.25, 0, cx, H * 0.25, W * 0.5); rg.addColorStop(0, gr[0] + Math.round((0.45 + beat.level * 0.25) * 255).toString(16).padStart(2, "0")); rg.addColorStop(1, "#00000000"); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  // The longest word becomes the headline; the rest sit small above and below it (Scenes.swift lettering).
  const words = song.groups[now] ?? []; if (words.length) {
    let star = 0; words.forEach((w, i) => { if (w.text.length > words[star].text.length) star = i; });
    const shown = (a: number, b: number) => words.slice(a, b).map((w) => (time >= w.time ? w.text : "")).join(" ").trim();
    const dy = (noise(now + 21) - 0.35) * H * 0.22, big = Math.min(W / 8, 190);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
    const top = shown(0, star), rest = shown(star + 1, words.length);
    let y = H / 2 + dy - big * 0.55;
    if (top) { text(ctx, top, W / 2, y - big * 0.15, `italic 600 ${W / 38}px ${SERIF}`, "#fff", "center", "bottom"); }
    if (time >= words[star].time) {
      const pop = 1 + 0.35 * (1 - sp(time - words[star].time, "snap"));
      ctx.save(); ctx.translate(W / 2, y + big * 0.45); ctx.scale(pop, pop);
      ctx.font = `900 ${big}px "Arial Narrow","Segoe UI Variable Display Semibold",${FONT}`; (ctx as any).fontStretch = "condensed";
      const label = words[star].text.toUpperCase(); let size = big; const wdt = ctx.measureText(label).width; if (wdt > W * 0.8) size = big * (W * 0.8) / wdt;
      ctx.font = `900 ${size}px "Arial Narrow",${FONT}`; const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2); g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#ffd98a");
      ctx.fillStyle = g; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, 0, 0); ctx.restore();
    }
    (ctx as any).fontStretch = "expanded";
    if (rest) text(ctx, rest, W / 2, y + big + W / 34 * 0.6, `800 ${W / 34}px ${FONT}`, "#fff", "center", "middle");
    (ctx as any).fontStretch = "normal"; ctx.restore();
  }
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H * 0.042); ctx.fillRect(0, H * 0.958, W, H * 0.042);
}

// ---- Glow: the cover fills the screen as slow-moving artwork ----
function glow(ctx: CanvasRenderingContext2D, st: Stage) {
  const { W, H, beat } = st, t = performance.now() / 1000;
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const pic = st.art ?? st.backdrop;
  if (pic) {
    // A slow drift and breathe, with a small push on each beat.
    const sc = 1.14 + 0.05 * Math.sin(t / 9) + beat.kick * 0.015;
    ctx.save(); ctx.translate(W / 2 + Math.sin(t / 13) * W * 0.03, H / 2 + Math.cos(t / 11) * H * 0.02); ctx.scale(sc, sc);
    ctx.filter = "saturate(1.15)"; cover(ctx, pic, -W / 2, -H / 2, W, H); ctx.filter = "none"; ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, st.second); g.addColorStop(1, st.glow); ctx.fillStyle = g; ctx.globalAlpha = 0.6; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  }
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.55)"); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// ---- Edge light, ported from the Mac's EdgeView: one colour, a bright patch drifting round the edge,
// the whole line flaring on every beat and the patch rushing ahead on kicks, dipping around the island ----
const edge = { angle: 0, last: 0, surge: 0, flare: 0 };
function mix(hex: string, white: number) { const c = document.createElement("canvas").getContext("2d")!; c.fillStyle = hex; const v = c.fillStyle as string;
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(v); if (!m) return { r: 255, g: 255, b: 255, soft: "rgb(255,255,255)" };
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16)); const w = (x: number) => Math.round(x + (255 - x) * white); return { r, g, b, soft: `rgb(${w(r)},${w(g)},${w(b)})` }; }
const colourCache = new Map<string, ReturnType<typeof mix>>();
export function edgeLight(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, colours: string[], width: number, speed: number, beat: Beat, spread = 40, dance = true, playing = true, island: { w: number; h: number } | null = { w: 200, h: 28 }) {
  const dt = Math.min(0.1, edge.last ? t - edge.last : 0); edge.last = t;
  let lineW: number, glow: number, opacity: number;
  if (playing) {
    const kick = dance ? beat.kick : 0, level = dance ? beat.level : 0.4;
    edge.surge = Math.max(edge.surge * Math.exp(-dt * 6), kick);
    edge.flare += (level - edge.flare) * Math.min(1, dt * 8);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) edge.angle -= dt * (0.35 + 0.25 * speed + edge.surge * 3.2);
    const push = edge.surge * 0.9 + edge.flare * 0.5, step = Math.round(Math.min(push, 1.4) * 4) / 4;
    lineW = width * (0.45 + step * 0.55); glow = width * (1.1 + step * 2.4); opacity = Math.min(1, 0.4 + edge.surge * 0.6 + edge.flare * 0.35);
  } else { lineW = width * 0.6; glow = width * 1.2; opacity = 0.45; }
  glow *= spread / 40;
  const first = colours[0] ?? "#ffffff";
  let c = colourCache.get(first); if (!c) { c = mix(first, 0.25); colourCache.set(first, c); }
  const a = (x: number) => `rgba(${c!.r},${c!.g},${c!.b},${x})`;
  const wheel = ctx.createConicGradient(edge.angle - Math.PI / 2, W / 2, H / 2);
  [[0, c.soft], [0.1, a(0.75)], [0.28, a(0.28)], [0.5, a(0.18)], [0.72, a(0.28)], [0.9, a(0.75)], [1, c.soft]].forEach(([o, col]) => wheel.addColorStop(o as number, col as string));
  // The screen's border, stepping down and round the island at the top.
  const r = { x: 1.5, y: 1.5, w: W - 3, h: H - 3 }, k0 = 12, p = new Path2D();
  const mid = W / 2; p.moveTo(mid, r.y + r.h);
  p.arcTo(r.x + r.w, r.y + r.h, r.x + r.w, r.y, k0); p.arcTo(r.x + r.w, r.y, r.x, r.y, k0);
  if (island && island.w > 0 && island.w < r.w - 60) {
    const half = island.w / 2, low = r.y + island.h + 1.5, k = Math.min(10, island.h / 2), right = mid + half, left = mid - half;
    p.lineTo(right + k, r.y); p.arcTo(right, r.y, right, low, k * 0.6); p.arcTo(right, low, left, low, k * 1.6); p.arcTo(left, low, left, r.y, k * 1.6); p.arcTo(left, r.y, left - k, r.y, k * 0.6);
  }
  p.arcTo(r.x, r.y, r.x, r.y + r.h, k0); p.arcTo(r.x, r.y + r.h, mid, r.y + r.h, k0); p.closePath();
  ctx.save(); ctx.globalAlpha = opacity; ctx.lineJoin = "round"; ctx.strokeStyle = wheel; ctx.lineWidth = lineW;
  ctx.shadowColor = c.soft; ctx.shadowBlur = glow * 2; ctx.stroke(p); ctx.shadowBlur = glow; ctx.stroke(p); ctx.restore();
}
