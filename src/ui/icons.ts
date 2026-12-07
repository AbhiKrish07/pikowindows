// Small inline icons (24-grid), so nothing depends on a symbol font.
const p = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON = {
  play: p("M8 5v14l11-7z"), pause: p("M6 5h4v14H6zM14 5h4v14h-4z"),
  prev: p("M6 6h2v12H6zM9.5 12 18 6v12z"), next: p("M16 6h2v12h-2zM6 6l8.5 6L6 18z"),
  gear: p("M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 3a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 3h4l.4-3a7 7 0 0 0 1.7-1l2.4 1 2-3.4zM12 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z"),
  close: p("M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"),
  sliders: p("M3 7h9v2H3zM16 7h5v2h-5zM12 5h2v6h-2zM3 15h5v2H3zM12 15h9v2h-9zM8 13h2v6H8z"),
  mic: p("M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11h2a4 4 0 0 0 8 0h2a6 6 0 0 1-5 5.9V20h-2v-3.1A6 6 0 0 1 6 11z"),
  moon: p("M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"), window: p("M3 5h18v14H3zM5 9v8h14V9z"),
  home: p("M12 3 3 11h2v9h5v-6h4v6h5v-9h2z"), tray: p("M3 4h18v10h-5l-1 3H9l-1-3H3zM3 16h4l1 3h8l1-3h4v4H3z"), clip: p("M9 3h6v2h3v16H6V5h3zM8 9v2h8V9zm0 4v2h8v-2z"),
  plus: p("M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"), refresh: p("M17.6 6.4A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.2L13 11h7V4z"),
  note: p("M5 3h14v18l-4-3H5z"), circle: p("M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"), xcircle: p("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm4.2 11.8-1.4 1.4L12 13.4l-2.8 2.8-1.4-1.4L10.6 12 7.8 9.2l1.4-1.4L12 10.6l2.8-2.8 1.4 1.4L13.4 12z"),
  brain: p("M12 3a4 4 0 0 0-4 4 3.5 3.5 0 0 0-2 6.3A4 4 0 0 0 12 21a4 4 0 0 0 6-7.7A3.5 3.5 0 0 0 16 7a4 4 0 0 0-4-4z"),
  musicnote: p("M9 4v10.3A3 3 0 1 0 11 17V8h6V4z"), alarm: p("M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 4v4.4l3 1.8-.8 1.3L11 14V9zM4 7l3-3 1.2 1.4-3 3zM20 7l-3-3-1.2 1.4 3 3z"),
  doc: p("M6 3h8l5 5v13H6zM13 4v5h5z"), link: p("M10 7H7a5 5 0 0 0 0 10h3v-2H7a3 3 0 0 1 0-6h3zm4 0v2h3a3 3 0 0 1 0 6h-3v2h3a5 5 0 0 0 0-10zM8 11v2h8v-2z"), globe: p("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-1 2.1V9H8a8 8 0 0 1 3-3.9zM5.3 11h3.5a14 14 0 0 0 .2 2H5.5a7 7 0 0 1-.2-2zm0 0"),
  bolt: p("M13 2 4 14h6l-1 8 9-12h-6z"), folder: p("M3 5h7l2 2h9v12H3z"),
};
// Stroked symbols in the style of SF Symbols, for the pocket, capture and notes.
const st = (d: string, w = 2) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
export const SYM = {
  scribble: st("M3 17c3-1 5-6 7-9s3-3 3-1-3 7-1 7 3-4 5-4M15 4l5 5-9 9H6v-5z"),
  link: st("M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"),
  doc: p("M6 2h8l6 6v14H6zM13 3v6h6z"),
  bulb: p("M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2zM9 20h6v2H9z"),
  alarm: p("M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 4v4.4l3 1.8-.8 1.3L11 14V9zM2.5 6.5l4-4 1.4 1.4-4 4zM21.5 6.5l-4-4-1.4 1.4 4 4z"),
  bolt: p("M13 2 4 14h6l-1 8 9-12h-6z"),
  palette: p("M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2 0-1.5-1-2 0-3s2-1 3.5-1A3.5 3.5 0 0 0 21 11.5 9 9 0 0 0 12 3zM7.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4.5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"),
  mic: st("M14 4l6 6-8 8-6-6zM6 12l-3 9 9-3"),
  sliders: st("M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4"),
  compose: st("M12 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M17 3l4 4-9 9H8v-4z"),
  page: st("M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7", 1.6),
  search: st("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4"),
  more: p("M5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"),
  box: st("M5 5h14v14H5z", 1.8), boxOn: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z" fill="currentColor"/><path d="M8 12l3 3 5-6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  folder: st("M3 6h6l2 2h10v11H3z"), folderAdd: st("M3 6h6l2 2h10v11H3zM15 11v5M12.5 13.5h5"),
  pin: st("M9 3h6l-1 6 4 4H6l4-4zM12 13v8"), copy: st("M8 8h12v13H8zM4 16V3h12"), trash: st("M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"),
  chevron: st("M6 9l6 6 6-6"), close: st("M6 6l12 12M18 6L6 18", 2.4), expand: st("M4 10V4h6M20 14v6h-6M4 4l7 7M20 20l-7-7"),
  music: p("M9 4v10.3A3 3 0 1 0 11 17V8h7V4z"), speaker: p("M4 9h4l5-4v14l-5-4H4zM16 8a5 5 0 0 1 0 8l-1-1.2a3.5 3.5 0 0 0 0-5.6zM18.5 5.5a8.5 8.5 0 0 1 0 13l-1-1.2a7 7 0 0 0 0-10.6z"),
  mute: p("M4 9h4l5-4v14l-5-4H4zM16 9l1.4-1.4L19.5 9.7l2.1-2.1L23 9l-2.1 2.1L23 13.2l-1.4 1.4-2.1-2.1-2.1 2.1L16 13.2l2.1-2.1z"),
  arrowDown: st("M12 4v13M6 11l6 6 6-6M5 21h14"), wave: st("M3 12h2M7 8v8M11 5v14M15 8v8M19 10v4"),
  play: p("M8 5v14l11-7z"), bullet: p("M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"), heading: st("M6 4v16M18 4v16M6 12h12"),
  house: p("M12 3 3 11h2v9h5v-6h4v6h5v-9h2z"), export: st("M12 15V3M7 8l5-5 5 5M5 13v8h14v-8"), gear: p("M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 3a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 3h4l.4-3a7 7 0 0 0 1.7-1l2.4 1 2-3.4zM12 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z"),
};
export const icon = (name: keyof typeof ICON) => ICON[name];
