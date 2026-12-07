import { describe, expect, it } from "vitest";
import * as L from "../src/core/lists";
import * as Due from "../src/core/due";
import * as Capture from "../src/core/parser";
import { find, open, newItem, title, body, heading, search } from "../src/core/tasks";
import { parseLRC, indexAt, key, words, cleanTitle, syllables } from "../src/core/lyrics";
import { SaverRule, report, usageApps, pickCoverColours, sortDevices, withConnected } from "../src/core/misc";
import { samples } from "../src/core/sound";
import { Store } from "../src/core/store";

const apply = (t: string, e: L.Edit | null) => (e ? L.applyEdit(t, e) : null);
const ret = (t: string) => apply(t, L.onReturn(t, t.length));
const now = new Date();
const minute = new Date(Math.floor(now.getTime() / 60000) * 60000);
const plus = (d: Date, s: number) => new Date(d.getTime() + s * 1000);

describe("Lists", () => {
  it("return starts the next item", () => {
    expect(ret("☐ milk")).toBe("☐ milk\n☐ ");
    expect(ret("title\n☑ done one")).toBe("title\n☑ done one\n☐ ");
    expect(ret("• a")).toBe("• a\n• ");
    expect(ret("  - nested")).toBe("  - nested\n  - ");
    expect(ret("9. nine")).toBe("9. nine\n10. ");
  });
  it("return on an empty item ends the list", () => expect(ret("☐ milk\n☐ ")).toBe("☐ milk\n"));
  it("plain lines and start of item are left alone", () => {
    expect(ret("hello")).toBeNull();
    expect(ret("")).toBeNull();
    expect(L.onReturn("☐ milk", 0)).toBeNull();
  });
  it("return in the middle splits the item", () => expect(apply("☐ milk eggs", L.onReturn("☐ milk eggs", 6))).toBe("☐ milk\n☐  eggs"));
  it("typed shortcuts", () => {
    expect(apply("[]", L.onSpace("[]", 2))).toBe("☐ ");
    expect(apply("a\n-", L.onSpace("a\n-", 3))).toBe("a\n• ");
    expect(L.onSpace("well -", 6)).toBeNull();
  });
  it("ticking and toggling", () => {
    expect(apply("☐ milk", L.tick("☐ milk", 0))).toBe("☑ milk");
    expect(L.tick("☐ milk", 3)).toBeNull();
    expect(L.applyEdit("milk", L.toggle(L.OPEN, "milk", 4))).toBe("☐ milk");
    expect(L.applyEdit("☑ milk", L.toggle(L.OPEN, "☑ milk", 3))).toBe("milk");
    expect(L.applyEdit("• milk", L.toggle(L.OPEN, "• milk", 3))).toBe("☐ milk");
  });
  it("description and going on", () => {
    expect(apply("☐ pack", L.onShiftReturn("☐ pack", 6))).toBe("☐ pack\n    ");
    const two = "☐ pack\n    chargers";
    expect(apply(two, L.onReturn(two, two.length))).toBe("☐ pack\n    chargers\n☐ ");
    expect(L.onShiftReturn("hello", 5)).toBeNull();
    expect(L.onReturn("    just indented", 17)).toBeNull();
  });
});

describe("Tasks", () => {
  it("finds tasks with descriptions", () => {
    const note = newItem("note", "Trip\n☐ pack\n    chargers and\n    passport\n☑ book cab\nplain\n☐ ");
    const tasks = find(note);
    expect(tasks.map((t) => t.text)).toEqual(["pack", "book cab"]);
    expect(tasks[0].detail).toBe("chargers and passport");
    expect(tasks[0].noteTitle).toBe("Trip");
    expect(open([note]).length).toBe(1);
    expect(note.text.slice(tasks[1].location, tasks[1].location + 1)).toBe("☑");
  });
  it("carries dates and sorts by them", () => {
    const n = newItem("note", `x\n☐ later ${Due.stamp(plus(minute, 9000))}\n☐ someday\n☐ soon ${Due.stamp(plus(minute, 60))}`);
    expect(open([n]).map((t) => t.text)).toEqual(["soon", "later", "someday"]);
  });
  it("page title and body", () => {
    const p = newItem("note", "Trip\npack bags\nbook cab");
    expect(title(p)).toBe("Trip"); expect(body(p)).toBe("pack bags\nbook cab");
    const u = newItem("note", "\nbody");
    expect(heading(u)).toBe(""); expect(title(u)).toBe("Untitled"); expect(body(u)).toBe("body");
  });
  it("search takes any order", () => {
    const items = [newItem("memory", "Wifi code is 4411")];
    expect(search(items, "4411 wifi").length).toBe(1);
    expect(search(items, "wifi banana").length).toBe(0);
  });
});

describe("Due", () => {
  it("stamp round trip", () => {
    const s = Due.split("call Sam " + Due.stamp(minute));
    expect(s.text).toBe("call Sam");
    expect(s.due?.getTime()).toBe(minute.getTime());
    expect(Due.split("mail a@b.com").due).toBeNull();
  });
  it("phrases become stamps", () => {
    expect(Due.normalize("☐ stretch @in 10 min", minute)).toBe("☐ stretch " + Due.stamp(plus(minute, 600)));
    const tomorrow = Due.normalize("☐ call @tomorrow at 9am", minute);
    expect((Due.split(tomorrow ?? "").due?.getTime() ?? 0)).toBeGreaterThan(minute.getTime());
  });
  it("the two minute task is dated", () => expect(Due.normalize("☐ Stretch @in 2 min", minute)).toBe("☐ Stretch " + Due.stamp(plus(minute, 120))));
  it("other at signs are left alone", () => {
    expect(Due.normalize("☐ ask @sam", minute)).toBeNull();
    expect(Due.normalize("☐ meet @5pm about the plan with everyone", minute)).toBeNull();
    expect(Due.normalize("not a task @in 5 min", minute)).toBeNull();
    expect(Due.normalize("☐ done " + Due.stamp(minute), minute)).toBeNull();
  });
  it("setting and clearing", () => {
    const note = "Plan\n  ☐ pack\n    socks";
    const dated = apply(note, Due.set(minute, note, 7))!;
    expect(dated).toBe(`Plan\n  ☐ pack ${Due.stamp(minute)}\n    socks`);
    expect(apply(dated, Due.set(null, dated, 7))).toBe(note);
  });
  it("identifier is stable", () => {
    expect(Due.identifier("n", "a", minute)).toBe(Due.identifier("n", "a", minute));
    expect(Due.identifier("n", "a", minute)).not.toBe(Due.identifier("n", "b", minute));
  });
});

describe("Capture parser", () => {
  it("kinds", () => {
    expect(Capture.parse("  ")).toEqual({ type: "empty" });
    expect(Capture.parse("buy milk")).toEqual({ type: "note", text: "buy milk" });
    expect(Capture.parse("https://example.com/a")).toEqual({ type: "link", text: "https://example.com/a" });
    expect(Capture.parse("Remember that the code is 4411")).toEqual({ type: "memory", text: "the code is 4411" });
    expect(Capture.parse("remembered the day")).toEqual({ type: "note", text: "remembered the day" });
    expect(Capture.parse("remember", now)).toEqual({ type: "empty" });
    expect(Capture.parse("see https://example.com later", now)).toEqual({ type: "note", text: "see https://example.com later" });
  });
  it("relative reminders", () => {
    expect(Capture.parse("remind me to stretch in 2 min", now)).toEqual({ type: "reminder", text: "stretch", date: plus(now, 120) });
    expect(Capture.parse("remind me in 1 hour to call", now)).toEqual({ type: "reminder", text: "call", date: plus(now, 3600) });
    expect(Capture.parse("remind me to buy 2 mangoes in 5 min", now)).toEqual({ type: "reminder", text: "buy 2 mangoes", date: plus(now, 300) });
    expect(Capture.parse("remind me in 0 min", now)).toEqual({ type: "reminderNeedsTime", text: "in 0 min" });
  });
  it("loose times", () => {
    expect(Capture.parse("remind me to stretch in five mins", now)).toEqual({ type: "reminder", text: "stretch", date: plus(now, 300) });
    expect(Capture.parse("remind me in half an hour to call", now)).toEqual({ type: "reminder", text: "call", date: plus(now, 1800) });
    expect(Capture.parse("remind me to tea in a minute", now)).toEqual({ type: "reminder", text: "tea", date: plus(now, 60) });
  });
  it("clock reminder is in the future", () => {
    const r = Capture.parse("remind me to call at 5pm", now);
    expect(r.type).toBe("reminder");
    if (r.type === "reminder") expect(r.date.getTime()).toBeGreaterThan(now.getTime());
  });
  it("without a time", () => expect(Capture.parse("remind me to stretch")).toEqual({ type: "reminderNeedsTime", text: "stretch" }));
  it("weekday and noon", () => {
    const r = Capture.parse("remind me to call mum next friday at 6pm", now);
    expect(r.type).toBe("reminder");
    if (r.type === "reminder") { expect(r.date.getDay()).toBe(5); expect(r.date.getHours()).toBe(18); expect(r.text).toBe("call mum"); }
  });
});

describe("Lyrics", () => {
  it("LRC", () => {
    const lines = parseLRC("[ar:x]\n[00:05.50]second\n[00:01.00][00:09.00] first\nplain");
    expect(lines.map((l) => l.time)).toEqual([1, 5.5, 9]);
    expect(lines.map((l) => l.text)).toEqual(["first", "second", "first"]);
    expect(indexAt(lines, 0.5)).toBeNull();
    expect(indexAt(lines, 6)).toBe(1);
  });
  it("key has no separators", () => expect(key("A/B", "../c")).not.toContain("/"));
  it("words stay in order", () => {
    const w = words([{ time: 10, text: "one two three" }, { time: 12, text: "" }, { time: 13, text: "four" }]);
    expect(w.map((x) => x.text)).toEqual(["one", "two", "three", "four"]);
    expect(w.map((x) => x.time)).toEqual([...w.map((x) => x.time)].sort((a, b) => a - b));
    expect(w[2].time).toBeLessThan(12);
    expect(w[3].time).toBe(13);
  });
  it("clean title", () => {
    expect(cleanTitle("Song - 2011 Remaster")).toBe("Song");
    expect(cleanTitle("Song (feat. Someone)")).toBe("Song");
    expect(cleanTitle("Anti-Hero")).toBe("Anti-Hero");
    expect(syllables("table")).toBe(2);
  });
});

describe("Saver rule, report, usage, colours, bluetooth, sounds", () => {
  it("saver", () => {
    expect(SaverRule.shouldStart(200, 3, false, false)).toBe(true);
    expect(SaverRule.shouldStart(200, 3, true, false)).toBe(false);
    expect(SaverRule.shouldStart(200, 0, false, false)).toBe(false);
    expect(SaverRule.shouldStart(100, 3, false, false)).toBe(false);
    expect(SaverRule.shouldEnd(0.2, 5)).toBe(true);
    expect(SaverRule.shouldEnd(10, 5)).toBe(false);
    // Watching video: the display was held 90 s ago, so the saver still waits.
    expect(SaverRule.recentlyHeld(0, 90_000)).toBe(true);
    expect(SaverRule.recentlyHeld(0, 130_000)).toBe(false);
  });
  it("player report", () => {
    const r = { title: "a", position: 10, stamp: 100, playing: true };
    expect(report.elapsed(r, 105)).toBe(15);
    expect(report.disagrees(r, "a", 15, true, 105)).toBe(false);
    expect(report.disagrees(r, "a", 30, true, 105)).toBe(true);
    expect(report.disagrees(r, "b", 15, true, 105)).toBe(true);
  });
  it("usage groups helpers", () => {
    const rd = (cpu: number, mb: number, path: string) => ({ pid: 1, path, cpu, megabytes: mb });
    const apps = usageApps([
      rd(5, 100, "C:\\Program Files\\Big Browser\\browser.exe"), rd(20.5, 200, "C:\\Program Files\\Big Browser\\browser.exe"),
      rd(12, 50, "C:\\Apps\\Editor.exe"), rd(90, 1, "C:\\Windows\\System32\\svchost.exe"),
    ]);
    expect(apps.map((a) => a.name)).toEqual(["browser", "Editor"]);
    expect(apps[0].cpu).toBeCloseTo(25.5); expect(apps[0].megabytes).toBeCloseTo(300);
    expect(usageApps([rd(99, 1, "C:\\Py\\python.exe"), rd(1, 1, "C:\\Apps\\Editor.exe")], new Set(["C:\\Apps\\Editor.exe"])).map((a) => a.name)).toEqual(["Editor"]);
  });
  it("cover colours", () => {
    const beige = Array(70).fill([0.7, 0.62, 0.52]), red = Array(30).fill([0.6, 0.18, 0.14]);
    const p = pickCoverColours([...beige, ...red]);
    expect(p.main.h < 0.17 || p.main.h > 0.9).toBe(true);
    const bw = pickCoverColours([...Array(50).fill([0.2, 0.2, 0.2]), ...Array(50).fill([0.9, 0.9, 0.9])]);
    expect(bw.main.s).toBeLessThanOrEqual(0.1);
    const two = pickCoverColours([...Array(60).fill([0.1, 0.2, 0.9]), ...Array(40).fill([0.9, 0.5, 0.1])]);
    expect(two.main.h).toBeCloseTo(0.646, 1); expect(two.second.h).toBeCloseTo(0.083, 1);
  });
  it("bluetooth state change drops battery and sorts", () => {
    const d = { name: "Buds", address: "a", kind: "", connected: true, battery: ["L 80%"], id: "a" };
    expect(withConnected(d, false).battery).toEqual([]);
    expect(sortDevices([withConnected(d, false), { ...d, name: "Aaa", id: "b" }])[0].name).toBe("Aaa");
  });
  it("sounds are made for each pack", () => {
    for (const p of ["red", "brown", "blue", "black", "pop", "typewriter", "arcade"] as const) {
      const s = samples(p, "key", 1);
      expect(s.length).toBeGreaterThan(1000);
      expect(Math.max(...s)).toBeLessThanOrEqual(1);
    }
    expect(samples("off", "key").length).toBe(0);
  });
});

describe("Store", () => {
  const mem = (initial: string | null) => {
    const st = { text: initial, kept: "" };
    return { st, backend: { read: () => st.text, write: (t: string) => { st.text = t; }, quarantine: () => { st.kept = "pocket-unreadable-1.json"; st.text = null; return st.kept; } } };
  };
  it("persists and reopens", () => {
    const m = mem(null); new Store(m.backend).add(newItem("memory", "Wifi code is 4411"));
    expect(new Store(m.backend).items.length).toBe(1);
  });
  it("keeps an unreadable file", () => {
    const m = mem("not json"); const s = new Store(m.backend);
    expect(s.lastError).not.toBeNull(); expect(m.st.kept).toContain("pocket-unreadable");
  });
  it("prunes blank pages", () => {
    const m = mem(null); const s = new Store(m.backend);
    s.add(newItem("note", "  \n ")); s.add(newItem("note", "keep")); s.add(newItem("file", ""));
    s.pruneEmptyNotes(); expect(new Store(m.backend).items.length).toBe(2);
  });
  it("old Mac pockets load and export", () => {
    const old = '[{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","kind":"note","text":"hi","created":0,"done":false}]';
    const s = new Store(mem(old).backend);
    expect(title(s.items[0])).toBe("hi"); expect(s.exportMarkdown()).toContain("hi");
  });
});
