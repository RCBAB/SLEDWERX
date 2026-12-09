import { describe, expect, it } from "vitest";

import { DEFAULT_RETURN, freeDrawHref, safeReturnTo } from "./return-to";

describe("safeReturnTo", () => {
  it("keeps garage pages", () => {
    expect(safeReturnTo("/garage/board?display=wall")).toBe("/garage/board?display=wall");
    expect(safeReturnTo("/garage")).toBe("/garage");
    expect(safeReturnTo(["/garage/parts", "/x"])).toBe("/garage/parts");
  });

  it("refuses anything else", () => {
    for (const bad of [undefined, "", "https://evil.example", "//evil.example", "/garagex", "/admin", "/garage//evil", "/garage\\x", "/garage/draw", "/garage/draw?from=/garage", "/" + "a".repeat(400)]) {
      expect(safeReturnTo(bad)).toBe(DEFAULT_RETURN);
    }
  });

  it("builds the link", () => {
    expect(freeDrawHref("/garage/board?display=wall")).toBe("/garage/draw?from=%2Fgarage%2Fboard%3Fdisplay%3Dwall");
  });
});
