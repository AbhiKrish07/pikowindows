// SwiftUI's springs, reproduced exactly: the same physics turned into CSS easing curves and a
// function for canvas drawing, so every animation moves as it does on the Mac.

/** Position (0 → 1) of a SwiftUI .spring(response:dampingFraction:) at `t` seconds. */
export function springAt(t: number, response: number, damping: number): number {
  if (t <= 0) return 0;
  const w0 = (2 * Math.PI) / response, z = damping;
  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
  }
  return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
}

/** How long the spring takes to settle within a tenth of a percent. */
export function settleTime(response: number, damping: number): number {
  for (let t = 0.05; t < 4; t += 0.01) {
    let still = true;
    for (let u = t; u < t + 0.3; u += 0.02) if (Math.abs(1 - springAt(u, response, damping)) > 0.001) { still = false; break; }
    if (still) return t;
  }
  return 4;
}

/** A CSS `linear()` easing and duration for the spring. */
export function cssSpring(response: number, damping: number): { easing: string; ms: number } {
  const total = settleTime(response, damping), steps = 40, pts: string[] = [];
  for (let i = 0; i <= steps; i++) pts.push(springAt((i / steps) * total, response, damping).toFixed(4));
  pts[steps] = "1";
  return { easing: `linear(${pts.join(", ")})`, ms: Math.round(total * 1000) };
}

/** The Mac app's named animations. */
export const SPRINGS = {
  island: [0.27, 0.76],   // the island opening and closing
  snap: [0.26, 0.68],     // buttons squashing (Motion.snap)
  arrange: [0.3, 0.8],    // widgets swapping places
  playing: [0.5, 0.6],    // the play button changing
  classic: [0.6, 0.86],   // Classic verses gliding up
  wall: [0.55, 0.86],     // Wall card verses
  cards: [0.48, 0.68],    // Pop-ups arriving
} as const;

/** Puts every spring on the page as CSS variables: --spring-island and --spring-island-ms, and so on. */
export function installSprings(root: HTMLElement = document.documentElement) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const [name, [r, d]] of Object.entries(SPRINGS)) {
    const s = cssSpring(r, d);
    root.style.setProperty(`--spring-${name}`, s.easing);
    root.style.setProperty(`--spring-${name}-ms`, reduce ? "0ms" : `${s.ms}ms`);
  }
}
