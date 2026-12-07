import "./ui/style.css";
import { init, initLyrics, settings } from "./ui/state";
import { installSprings } from "./ui/motion";
installSprings();

const kind = location.hash.replace(/^#/, "").split("?")[0] || "controller";
async function boot() {
  await init();
  await initLyrics();
  document.documentElement.dataset.window = kind;
  switch (kind) {
    case "controller": return (await import("./windows/controller")).startController();
    case "island": return (await import("./windows/island")).startIsland();
    case "pet": return (await import("./windows/small")).startPet();
    case "bubble": return (await import("./windows/small")).startBubble();
    case "capture": return (await import("./windows/small")).startCapture();
    case "sticky": return (await import("./windows/small")).startSticky();
    case "pocket": return (await import("./windows/pocket")).startPocket();
    case "settings": return (await import("./windows/settings")).startSettings();
    case "ambient": return (await import("./windows/ambient")).startAmbient("ambient");
    case "desktop": return (await import("./windows/ambient")).startAmbient("desktop");
    case "desklight": return (await import("./windows/ambient")).startAmbient("light");
  }
}
boot();
void settings;
