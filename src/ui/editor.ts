// A note page editor: lists, checkboxes, task descriptions and dates behave as in the Mac app.
import { store, settings, set, type Item } from "./state";
import { onReturn, onShiftReturn, onSpace, tick, toggle, applyEdit, OPEN, type Edit } from "../core/lists";
import { normalize } from "../core/due";
import { emit } from "./tauri";

export function mountEditor(host: HTMLElement, item: Item, compact = false): HTMLTextAreaElement {
  host.innerHTML = `<div class="editor"><textarea spellcheck="true" aria-label="Note" placeholder="Start writing… type [] for a checkbox, end a task with @5pm"></textarea></div>`;
  const ta = host.querySelector("textarea")!;
  if (compact) ta.style.fontSize = "13px";
  ta.value = item.text;
  const apply = (e: Edit | null) => {
    if (!e) return false;
    const next = applyEdit(ta.value, e); ta.value = next;
    const caret = e.start + e.text.length; ta.setSelectionRange(caret, caret); save(); return true;
  };
  let timer: number | undefined;
  const save = () => { clearTimeout(timer); timer = window.setTimeout(flush, 250); };
  const flush = () => { clearTimeout(timer); if (store.items.find((i) => i.id === item.id)?.text !== ta.value) store.update(item.id, (i) => { i.text = ta.value; }); };
  // "@5pm", "@tomorrow 9am" or "@in 10 min" at the end of a task line becomes a dated stamp.
  const dateLine = () => {
    const pos = ta.selectionStart; const start = pos === 0 ? 0 : ta.value.lastIndexOf("\n", pos - 1) + 1; let end = ta.value.indexOf("\n", start); if (end < 0) end = ta.value.length;
    const line = ta.value.slice(start, end), out = normalize(line);
    if (out) { ta.value = ta.value.slice(0, start) + out + ta.value.slice(end); ta.setSelectionRange(start + out.length, start + out.length); }
  };
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      dateLine();
      const edit = e.shiftKey ? onShiftReturn(ta.value, ta.selectionStart) : onReturn(ta.value, ta.selectionStart);
      if (edit) { e.preventDefault(); apply(edit); }
    } else if (e.key === " " && !e.ctrlKey && ta.selectionStart === ta.selectionEnd) {
      // Typing a space after "[]" or "-" at the start of a line makes a box or bullet.
      const edit = onSpace(ta.value, ta.selectionStart);
      if (edit) { e.preventDefault(); apply(edit); }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") { e.preventDefault(); apply(toggle(OPEN, ta.value, ta.selectionStart)); }
  });
  ta.addEventListener("input", save);
  ta.addEventListener("blur", () => { dateLine(); flush(); });
  // A click on a box ticks it.
  ta.addEventListener("click", () => {
    if (ta.selectionStart !== ta.selectionEnd) return; const p = ta.selectionStart;
    for (const at of [p - 1, p]) { const e = tick(ta.value, at); if (e) { apply(e); ta.setSelectionRange(p, p); emit("saved"); return; } }
  });
  set("lastNote", item.id);
  return ta;
}
