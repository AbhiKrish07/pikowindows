// Ports of SaverRule, PlayerReport, Usage, CoverColours, BluetoothReport.

/** When Piko's screen saver should appear and leave. `minutes` of 0 means off. */
export const SaverRule = {
  shouldStart(idle: number, minutes: number, screenHeld: boolean, busy: boolean): boolean {
    return minutes > 0 && !screenHeld && !busy && idle >= minutes * 60;
  },
  /** Any key, click or pointer movement after it appeared ends it. */
  shouldEnd(idle: number, shownFor: number): boolean { return shownFor > 1 && idle < shownFor - 0.8; },
  /** Browsers let go of the display for a moment when an ad or the next video loads, so a display-held state in the last 2 minutes still counts as watching. */
  recentlyHeld(lastHeld: number, now: number, windowSeconds = 120): boolean { return (now - lastHeld) / 1000 < windowSeconds; },
};

export interface PlayerReport { title: string; position: number; stamp: number; playing: boolean }
export const report = {
  elapsed(r: PlayerReport, now: number): number { return r.position + (r.playing && r.stamp > 0 ? Math.max(0, now - r.stamp) : 0); },
  disagrees(r: PlayerReport, title: string | null, elapsed: number, playing: boolean, now: number): boolean {
    return title !== r.title || playing !== r.playing || Math.abs(report.elapsed(r, now) - elapsed) > 1.5;
  },
};

export interface Reading { pid: number; path: string; cpu: number; megabytes: number }
export interface AppUsage { path: string; name: string; cpu: number; megabytes: number }

/** Adds each app's helper processes to the app and returns the busiest. Windows: an app is its .exe path.
 *  `only` limits the list to these executables, such as the ones with a visible window. */
export function usageApps(readings: Reading[], only?: Set<string>, top = 4): AppUsage[] {
  const totals = new Map<string, { cpu: number; megabytes: number }>();
  for (const r of readings) {
    const path = r.path;
    if (!/\.exe$/i.test(path)) continue;
    const lower = path.toLowerCase();
    if (only) { if (![...only].some((o) => o.toLowerCase() === lower)) continue; }
    else if (lower.startsWith("c:\\windows\\")) continue; // system processes are not something the user opened
    const t = totals.get(path) ?? { cpu: 0, megabytes: 0 };
    t.cpu += r.cpu; t.megabytes += r.megabytes;
    totals.set(path, t);
  }
  return [...totals].map(([path, t]) => ({ path, name: (path.split(/[\\/]/).pop() ?? path).replace(/\.exe$/i, ""), cpu: t.cpu, megabytes: t.megabytes }))
    .sort((a, b) => (b.cpu - a.cpu) || (b.megabytes - a.megabytes)).slice(0, top);
}

export interface HSB { h: number; s: number; b: number }

function toHSB([r, g, b]: [number, number, number]): HSB {
  const top = Math.max(r, g, b), spread = top - Math.min(r, g, b);
  let h = 0;
  if (spread > 0) {
    if (top === r) h = (g - b) / spread; else if (top === g) h = (b - r) / spread + 2; else h = (r - g) / spread + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return { h, s: top > 0 ? spread / top : 0, b: top };
}

/** The two colours that best stand for a picture, taken only from what is in it. */
export function pickCoverColours(pixels: [number, number, number][]): { main: HSB; second: HSB } {
  const grey: HSB = { h: 0, s: 0, b: 0.5 };
  if (!pixels.length) return { main: grey, second: grey };
  const all = pixels.map(toHSB);
  const bins = new Array(18).fill(0);
  const bin = (p: HSB) => Math.min(17, Math.floor(p.h * 18));
  for (const p of all) if (p.s > 0.12 && p.b > 0.12) bins[bin(p)] += p.s * p.s * (0.25 + p.b);
  const colour = (n: number): HSB => {
    const members = all.filter((p) => p.s > 0.12 && p.b > 0.12 && bin(p) === n);
    const c = Math.max(1, members.length);
    return { h: members.reduce((a, p) => a + p.h, 0) / c, s: members.reduce((a, p) => a + p.s, 0) / c, b: members.reduce((a, p) => a + p.b, 0) / c };
  };
  const total = bins.reduce((a, b) => a + b, 0);
  let first = 0;
  bins.forEach((v, i) => { if (v > bins[first]) first = i; });
  if (!(total / all.length > 0.012)) {
    const n = all.length;
    const level = all.reduce((a, p) => a + p.b, 0) / n, tint = all.reduce((a, p) => a + p.s, 0) / n;
    const loudest = all.reduce((best, p) => (p.s > best.s ? p : best), all[0]);
    const main: HSB = { h: loudest.h, s: Math.min(0.1, tint), b: level };
    return { main, second: { h: main.h, s: main.s, b: level * 0.6 } };
  }
  const main = colour(first);
  const others = bins.map((_, i) => i).filter((i) => Math.min(Math.abs(i - first), 18 - Math.abs(i - first)) >= 2 && bins[i] > bins[first] * 0.2);
  let best: number | undefined;
  for (const i of others) if (best === undefined || bins[i] > bins[best]) best = i;
  const second = best !== undefined ? colour(best) : { h: main.h, s: main.s, b: main.b * 0.65 };
  return { main, second };
}

export interface BluetoothDevice { name: string; address: string; kind: string; connected: boolean; battery: string[]; id: string }

export function withConnected(d: BluetoothDevice, now: boolean): BluetoothDevice {
  return { ...d, connected: now, battery: now ? d.battery : [] };
}

/** Connected devices first, then by name. */
export function sortDevices(list: BluetoothDevice[]): BluetoothDevice[] {
  return [...list].sort((a, b) => (a.connected !== b.connected ? (a.connected ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: "base" })));
}
