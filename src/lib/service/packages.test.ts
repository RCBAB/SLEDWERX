import { describe, expect, it } from "vitest";
import { isUserPackage } from "./user-packages";

describe("isUserPackage", () => {
  it("keeps packages from before Migration 24 (no is_library column)", () => {
    expect(isUserPackage({ id: "a", name: "Library" })).toBe(true);
  });
  it("keeps the user's own packages after Migration 24", () => {
    expect(isUserPackage({ id: "a", name: "Library", is_library: false })).toBe(true);
  });
  it("leaves out the built-in Library", () => {
    expect(isUserPackage({ id: "a", name: "Library", is_library: true })).toBe(false);
  });
});
