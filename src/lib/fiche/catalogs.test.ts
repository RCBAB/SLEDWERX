import { describe, expect, it } from "vitest";

import { FICHE_CATALOGS, catalogForMake } from "./catalogs";

describe("catalogForMake", () => {
  it("matches common spellings", () => {
    for (const make of ["Polaris", "POLARIS", " polaris ", "Polaris Industries"]) {
      expect(catalogForMake(make)?.id).toBe("polaris");
    }
    for (const make of ["Arctic Cat", "ArcticCat", "arctic-cat", "Arctic Cat Inc.", "Textron Arctic Cat", "Arcticat"]) {
      expect(catalogForMake(make)?.id).toBe("arctic-cat");
    }
  });

  it("returns null for other or missing makes", () => {
    for (const make of ["Ski-Doo", "Yamaha", "Cat", "", "  ", null, undefined]) {
      expect(catalogForMake(make)).toBeNull();
    }
  });

  it("links only to https catalog pages, with no sled details in them", () => {
    for (const catalog of FICHE_CATALOGS) {
      const url = new URL(catalog.url);
      expect(url.protocol).toBe("https:");
      expect(url.search).toBe("");
      expect(url.hostname.endsWith(catalog.site)).toBe(true);
    }
  });
});
