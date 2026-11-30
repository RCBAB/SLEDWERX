/**
 * Garage Mode is a setting of this device (this browser), not of the account
 * (development plan, item 3, decision 1): it is kept in the browser's local
 * storage, so it stays on across every page, reloads and sign-out (the
 * sign-in pages included) until it is switched off on this device. Desktop and
 * phone are never affected unless it is switched on there.
 *
 * Only two on/off flags are stored here. Nothing that is typed is ever stored.
 */

export type GarageModeSettings = {
  /** Garage Mode on this device. */
  on: boolean;
  /** The on-screen keyboard while in Garage Mode (on unless switched off). */
  keyboard: boolean;
};

export const GARAGE_MODE_KEY = "sledwerx.garageMode";
export const GARAGE_KEYBOARD_KEY = "sledwerx.garageKeyboard";
const CHANGE_EVENT = "sledwerx:garage-mode";

export const DEFAULT_SETTINGS: GarageModeSettings = { on: false, keyboard: true };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

/** Used when the browser won't store anything: the setting lasts until the page reloads. */
let memory: GarageModeSettings | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // Blocked (private mode, site data off): Garage Mode is simply off.
  }
}

/** Reads the settings; anything unreadable means the defaults. */
export function readSettings(store: Storage | null = storage()): GarageModeSettings {
  if (memory) return memory;
  try {
    return { on: store?.getItem(GARAGE_MODE_KEY) === "on", keyboard: store?.getItem(GARAGE_KEYBOARD_KEY) !== "off" };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Saves one or both flags and tells every listener on this page. */
export function writeSettings(change: Partial<GarageModeSettings>, store: Storage | null = storage()) {
  try {
    if (!store) throw new Error("no storage");
    if (change.on !== undefined) {
      if (change.on) store?.setItem(GARAGE_MODE_KEY, "on");
      else store?.removeItem(GARAGE_MODE_KEY);
    }
    if (change.keyboard !== undefined) {
      if (change.keyboard) store?.removeItem(GARAGE_KEYBOARD_KEY);
      else store?.setItem(GARAGE_KEYBOARD_KEY, "off");
    }
    memory = null;
  } catch {
    // Not saved (storage blocked): it still applies until the page is reloaded.
    memory = { ...(memory ?? DEFAULT_SETTINGS), ...change };
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: change }));
}

/** Calls back when the settings change on this page or in another tab. */
export function subscribeSettings(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === GARAGE_MODE_KEY || event.key === GARAGE_KEYBOARD_KEY) callback();
  };
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

/** A stable string for useSyncExternalStore (it compares snapshots by value). */
export function settingsSnapshot(): string {
  const s = readSettings();
  return `${s.on ? 1 : 0}${s.keyboard ? 1 : 0}`;
}

export function settingsFromSnapshot(snapshot: string): GarageModeSettings {
  return { on: snapshot[0] === "1", keyboard: snapshot[1] !== "0" };
}
