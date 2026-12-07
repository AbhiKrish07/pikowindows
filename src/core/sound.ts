// Port of PocketCore/SoundSynth.swift: sounds made from scratch, as 16-bit mono PCM at 44.1 kHz.
export type SoundPack = "off" | "red" | "brown" | "blue" | "black" | "pop" | "typewriter" | "arcade";
export const SOUND_PACKS: SoundPack[] = ["off", "red", "brown", "blue", "black", "pop", "typewriter", "arcade"];
export type SoundEvent = "key" | "release" | "click";

export const packTitle = (p: SoundPack) => (p === "off" ? "Off" : p === "pop" ? "Bubble" : p[0].toUpperCase() + p.slice(1));
export const packDetail = (p: SoundPack) =>
  ({ red: "linear, recorded on Cherry MX Red", brown: "tactile (recorded on Cherry MX Clear)", blue: "clicky, recorded on Cherry MX Blue", black: "linear, deep (recorded on Gateron Black)" } as Record<string, string>)[p] ?? "";
/** The switch packs also sound when a key comes back up. */
export const isKeyboardPack = (p: SoundPack) => ["red", "brown", "blue", "black"].includes(p);

export const RATE = 44100;
export const VARIANTS = 8;

interface Ring { at: number; hz: number; decay: number; gain: number }
interface Hit { at: number; bright: number; decay: number; gain: number }
interface Recipe { length: number; level: number; rings: Ring[]; hits: Hit[] }
const R = (at: number, hz: number, decay: number, gain: number): Ring => ({ at, hz, decay, gain });
const H = (at: number, bright: number, decay: number, gain: number): Hit => ({ at, bright, decay, gain });

function recipe(pack: SoundPack, event: SoundEvent): Recipe | null {
  const down = event === "key";
  const up = event === "release";
  switch (`${pack}:${up}`) {
    case "red:false": { const t = down ? 0.006 : 0;
      return { length: 0.09, level: 0.4, rings: [R(t, 132, 62, 1), R(t, 292, 95, 0.45), R(t, 655, 230, 0.1)], hits: [H(t, 0.07, 300, 1.4)] }; }
    case "red:true": return { length: 0.045, level: 0.17, rings: [R(0, 350, 180, 0.6)], hits: [H(0, 0.1, 260, 1)] };
    case "brown:false": { const t = down ? 0.017 : 0;
      return { length: 0.11, level: 0.52,
        rings: [...(down ? [R(0, 540, 260, 0.55)] : []), R(t, 218, 58, 0.9), R(t, 505, 115, 0.65), R(t, 1390, 270, 0.28)],
        hits: [...(down ? [H(0, 0.2, 520, 0.8)] : []), H(t, 0.24, 230, 1.1)] }; }
    case "brown:true": return { length: 0.055, level: 0.24, rings: [R(0, 640, 150, 0.7), R(0, 1500, 260, 0.25)], hits: [H(0, 0.25, 320, 0.8)] };
    case "blue:false": { const t = down ? 0.024 : 0;
      return { length: 0.12, level: 0.55,
        rings: [...(down ? [R(0, 4150, 300, 0.85), R(0, 6850, 430, 0.5)] : []), R(t, 2750, 210, 0.55), R(t, 1580, 140, 0.3), R(t, 240, 90, 0.35)],
        hits: [...(down ? [H(0, 0.95, 700, 0.9)] : []), H(t, 0.7, 420, 0.7)] }; }
    case "blue:true": return { length: 0.07, level: 0.38, rings: [R(0.004, 3650, 330, 0.8), R(0.004, 5900, 440, 0.35), R(0.004, 700, 190, 0.2)], hits: [H(0.004, 0.85, 620, 0.7)] };
    case "black:false": { const t = down ? 0.007 : 0;
      return { length: 0.18, level: 0.66, rings: [R(t, 74, 28, 1.15), R(t, 151, 40, 0.75), R(t, 338, 120, 0.2)], hits: [H(t, 0.035, 150, 1.7)] }; }
    case "black:true": return { length: 0.07, level: 0.26, rings: [R(0, 168, 85, 0.9)], hits: [H(0, 0.06, 200, 1.1)] };
    case "pop:false": return { length: 0.08, level: 0.5, rings: [], hits: [] };
    case "typewriter:false":
      return { length: 0.14, level: 0.6, rings: [R(0, 1870, 85, 0.35), R(0, 3140, 110, 0.25), R(0.012, 158, 55, 0.8)], hits: [H(0, 0.65, 330, 1.1), H(0.012, 0.2, 180, 0.9)] };
    case "arcade:false": return { length: 0.07, level: 0.32, rings: [], hits: [] };
    default: return null;
  }
}

/** One sound as samples from -1 to 1. Each `variant` differs in pitch, timing and weight, as no two keys sound alike. */
export function samples(pack: SoundPack, event: SoundEvent, variant = 0): Float32Array {
  const r = recipe(pack, event);
  if (!r) return new Float32Array(0);
  let seed = (0x9e3779b97f4a7c15n + BigInt(variant * 7919 + 1)) & ((1n << 64n) - 1n);
  const m64 = (1n << 64n) - 1n;
  const noise = () => {
    seed ^= (seed << 13n) & m64; seed ^= seed >> 7n; seed ^= (seed << 17n) & m64;
    return Number(seed % 20001n) / 10000 - 1;
  };
  for (let i = 0; i < 8; i++) noise();
  const tune = 1 + noise() * 0.075, weight = 1 + noise() * 0.18, late = Math.abs(noise()) * 0.0015;
  const count = Math.floor(r.length * RATE);
  const out = new Float64Array(count);
  const click = event === "click";
  if (pack === "pop" || pack === "arcade") {
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const t = i / RATE, k = t / r.length;
      phase += ((pack === "pop" ? 2 * Math.PI * ((click ? 430 : 620) + 760 * k) : (click ? 1320 : 880) * (k < 0.5 ? 1 : 1.5)) * tune) / RATE;
      out[i] = pack === "pop" ? Math.sin(phase) * Math.sin(Math.PI * Math.min(1, k)) * Math.exp(-k * 1.4) : ((phase % 1) < 0.5 ? 1 : -1) * (1 - k);
    }
  } else {
    // A mouse press has no travel, so only what happens first is heard.
    const start = (at: number) => Math.floor((click ? 0 : at + (at > 0 ? late : 0)) * RATE);
    for (const ring of r.rings) {
      const from = start(ring.at);
      for (let i = from; i < count; i++) {
        const t = (i - from) / RATE;
        out[i] += Math.sin(2 * Math.PI * ring.hz * tune * t) * Math.exp(-t * ring.decay) * ring.gain * weight * Math.min(1, t * 3500);
      }
    }
    for (const hit of r.hits) {
      const from = start(hit.at);
      let low = 0;
      for (let i = from; i < count; i++) {
        const t = (i - from) / RATE;
        low += (noise() - low) * hit.bright;
        out[i] += low * Math.exp(-t * hit.decay) * hit.gain;
      }
    }
  }
  // Three quick reflections, like a keyboard on a desk.
  const dry = Float64Array.from(out);
  for (const [delay, gain] of [[0.0061, 0.2], [0.0137, 0.12], [0.0233, 0.07]]) {
    const shift = Math.floor(delay * RATE);
    for (let i = shift; i < count; i++) out[i] += dry[i - shift] * gain;
  }
  let peak = 0.001;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const level = r.level * (click ? 0.8 : 1);
  const result = new Float32Array(count);
  for (let i = 0; i < count; i++) result[i] = (out[i] / peak) * level * Math.min(1, (count - i) / 200);
  return result;
}
