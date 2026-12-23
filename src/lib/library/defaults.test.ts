import { describe, expect, it } from "vitest";

import { EMPTY_TEMPLATE, type TemplateSettings } from "@/lib/packages/settings";

import { canCopy, copyStatus, defaultsTag, packageImpact, preselectCopy } from "./defaults";

const every = (mi: number): TemplateSettings => ({ ...EMPTY_TEMPLATE, interval_mi: mi });

describe("copyStatus", () => {
  it("tells tasks without defaults, the same defaults and other defaults apart", () => {
    expect(copyStatus(EMPTY_TEMPLATE, every(1000))).toBe("no_defaults");
    expect(copyStatus(every(1000), every(1000))).toBe("same");
    expect(copyStatus(every(500), every(1000))).toBe("different");
    expect(copyStatus(undefined, every(1000))).toBe("not_in_library");
    expect(copyStatus(EMPTY_TEMPLATE, EMPTY_TEMPLATE)).toBe("same");
  });

  it("selects only tasks without defaults at first, and never offers unchanged or snowmobile-only tasks", () => {
    expect(preselectCopy("no_defaults")).toBe(true);
    expect(preselectCopy("different")).toBe(false);
    expect(canCopy("different")).toBe(true);
    expect(canCopy("same")).toBe(false);
    expect(canCopy("not_in_library")).toBe(false);
  });
});

describe("packageImpact", () => {
  const defaults = new Map([
    ["oil", every(1000)],
    ["belt", EMPTY_TEMPLATE],
  ]);
  const items = [
    { packageName: "Pre-season", taskId: "oil", taskName: "Change oil", settings: every(1000) },
    { packageName: "Track", taskId: "oil", taskName: "Change oil", settings: every(500) },
    { packageName: "Spring", taskId: "belt", taskName: "Inspect belt", settings: EMPTY_TEMPLATE },
    { packageName: "Pre-season", taskId: "belt", taskName: "Inspect belt", settings: every(3000) },
    { packageName: "Pre-season", taskId: "plugs", taskName: "Spark plugs", settings: every(2000) },
  ];
  const item = (packageName: string, taskName: string) => ({ packageName, taskName });

  it("lists each package item that follows the defaults and each that keeps its own settings", () => {
    expect(packageImpact(items, defaults, ["oil"])).toEqual({ follow: [item("Pre-season", "Change oil")], own: [item("Track", "Change oil")] });
    expect(packageImpact(items, defaults, ["oil", "belt"])).toEqual({
      follow: [item("Pre-season", "Change oil"), item("Spring", "Inspect belt")],
      own: [item("Pre-season", "Inspect belt"), item("Track", "Change oil")],
    });
    expect(packageImpact(items, defaults, ["missing"])).toEqual({ follow: [], own: [] });
  });
});

describe("defaultsTag", () => {
  it("marks package items as using the defaults or their own settings, once a task has defaults", () => {
    expect(defaultsTag(every(1000), every(1000))).toBe("defaults");
    expect(defaultsTag(every(500), every(1000))).toBe("own");
    expect(defaultsTag(every(500), EMPTY_TEMPLATE)).toBeNull();
    expect(defaultsTag(every(500), undefined)).toBeNull();
  });
});
