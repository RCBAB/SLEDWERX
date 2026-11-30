import { describe, expect, it } from "vitest";

import { GARAGE_KEYBOARD_KEY, GARAGE_MODE_KEY, readSettings, settingsFromSnapshot, writeSettings } from "./garage-mode";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("Garage Mode, a setting of this device", () => {
  it("is off with the keyboard on until switched", () => {
    expect(readSettings(fakeStorage())).toEqual({ on: false, keyboard: true });
  });

  it("stores only two on / off flags", () => {
    const store = fakeStorage();
    writeSettings({ on: true }, store);
    expect(readSettings(store)).toEqual({ on: true, keyboard: true });
    writeSettings({ keyboard: false }, store);
    expect(readSettings(store)).toEqual({ on: true, keyboard: false });
    expect([...store.data.keys()].sort()).toEqual([GARAGE_KEYBOARD_KEY, GARAGE_MODE_KEY].sort());
    expect([...store.data.values()].sort()).toEqual(["off", "on"]);
    writeSettings({ on: false, keyboard: true }, store);
    expect(store.data.size).toBe(0);
  });

  it("reads anything unexpected as the defaults", () => {
    expect(readSettings(fakeStorage({ [GARAGE_MODE_KEY]: "yes", [GARAGE_KEYBOARD_KEY]: "maybe" }))).toEqual({ on: false, keyboard: true });
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(readSettings(broken)).toEqual({ on: false, keyboard: true });
  });

  it("turns snapshots back into settings", () => {
    expect(settingsFromSnapshot("10")).toEqual({ on: true, keyboard: false });
    expect(settingsFromSnapshot("01")).toEqual({ on: false, keyboard: true });
  });
});
