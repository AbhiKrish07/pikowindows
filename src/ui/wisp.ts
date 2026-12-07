// Wisp, drawn as SVG on the same 110 x 110 grid as the Mac artwork. Motion is CSS, so idle CPU stays low.
export type PetState = "idle" | "busy" | "happy" | "sleeping";

const DROP = "M62 6 C58 28 93 43 93 69 C93 88 76 99 55 99 C34 99 17 88 17 69 C17 44 50 36 62 6 Z";
const EYES: Record<PetState, string> = {
  idle: "M46 65.5 L46 71.5 M64 65.5 L64 71.5",
  busy: "M42 68.5 L50 68.5 M60 68.5 L68 68.5",
  happy: "M42 71 L46 65 L50 71 M60 71 L64 65 L68 71",
  sleeping: "M42 70 L50 70 M60 70 L68 70",
};
const EYE_W: Record<PetState, number> = { idle: 6, busy: 3.5, happy: 3.5, sleeping: 2.5 };
let uid = 0;

export function wispSVG(state: PetState, size: number): string {
  const id = `w${uid++}`;
  const drops = [[96, 30, 5], [14, 38, 3.5], [9, 74, 6], [101, 74, 6]]
    .map(([x, y, r], i) => `<g class="drop d${i}" style="transform-origin:${x}px ${y}px"><circle cx="${x}" cy="${y}" r="${r}" fill="#45a8fa" stroke="#17122b" stroke-width="4" style="filter:drop-shadow(0 0 1.5px #fff)"/></g>`).join("");
  return `<svg class="wisp ${state}" width="${size}" height="${size}" viewBox="0 0 110 110" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Piko">
  <defs><linearGradient id="${id}" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#52e5ff"/><stop offset="1" stop-color="#2b6bf5"/></linearGradient></defs>
  <g class="rig">
    ${drops}
    <g class="body" style="transform-origin:55px 99px">
      <path d="${DROP}" fill="none" stroke="#fff" stroke-width="13" stroke-linejoin="round"/>
      <path d="${DROP}" fill="url(#${id})"/>
      <path d="${DROP}" fill="none" stroke="#17122b" stroke-width="6.5" stroke-linejoin="round"/>
      <path d="M27 68 Q29 52 45 40 Q33 56 36 76 Z" fill="rgba(255,255,255,0.45)"/>
      <rect x="33" y="57" width="44" height="23" rx="11.5" fill="#17122b"/>
      <path class="eyes" d="${EYES[state]}" fill="none" stroke="#c7faff" stroke-width="${EYE_W[state]}" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </g>
  <text class="zz" x="80" y="20" font-size="14" fill="#17122b" font-family="system-ui" ${state === "sleeping" ? "" : 'visibility="hidden"'}>z z</text>
</svg>`;
}

/** Mounts Wisp in an element and returns controls for state, landing and the file gulp. */
export function mountWisp(el: HTMLElement, size: number, initial: PetState = "idle") {
  let current = initial;
  const draw = () => { el.innerHTML = wispSVG(current, size); };
  draw();
  const body = () => el.querySelector<SVGGElement>(".body");
  const run = (frames: Keyframe[], ms: number, name: string) => body()?.animate(frames, { duration: ms, easing: "ease-out", id: name });
  return {
    get state() { return current; },
    apply(next: PetState) { if (next !== current) { current = next; draw(); } },
    /** Set down after a drag: squash on impact, then wobble until it settles. */
    land() { run([{ transform: "scale(1,1)" }, { transform: "scale(1.24,0.72)" }, { transform: "scale(0.9,1.12)" }, { transform: "scale(1.06,0.95)" }, { transform: "scale(1,1)" }], 420, "land"); },
    /** The file gulp: crouch first so it is seen coming, stretch tall, squash wide, wobble back. */
    gulp() { run([1, 1.12, 1.38, 0.78, 1.18, 0.95, 1].map((x, i) => ({ transform: `scale(${x},${[1, 0.86, 0.68, 1.26, 0.86, 1.05, 1][i]})` })), 900, "gulp"); },
  };
}
