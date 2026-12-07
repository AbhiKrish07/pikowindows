// Thin bridge to Tauri. Outside Tauri (a plain browser, for design checks) it answers from a mock.
import { invoke as tInvoke } from "@tauri-apps/api/core";
import { listen as tListen, emit as tEmit } from "@tauri-apps/api/event";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Mock = (args: any) => any;
const mocks: Record<string, Mock> = {};
export function mock(cmd: string, fn: Mock) { mocks[cmd] = fn; }

export async function invoke<T = any>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return tInvoke<T>(cmd, args);
  return (mocks[cmd] ? mocks[cmd](args) : null) as T;
}

const local = new EventTarget();
export async function listen<T = any>(event: string, cb: (payload: T) => void): Promise<() => void> {
  if (inTauri) return tListen<T>(event, (e) => cb(e.payload));
  const h = (e: Event) => cb((e as CustomEvent).detail);
  local.addEventListener(event, h);
  return () => local.removeEventListener(event, h);
}
export async function emit(event: string, payload?: unknown) {
  if (inTauri) return tEmit(event, payload);
  local.dispatchEvent(new CustomEvent(event, { detail: payload }));
}
