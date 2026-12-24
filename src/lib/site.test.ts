import { describe, expect, it } from "vitest";

import { PRODUCTION_SITE_URL, isProductionDeployment, siteUrl } from "./site";

describe("siteUrl", () => {
  it("is the official domain on production deployments", () => {
    expect(PRODUCTION_SITE_URL).toBe("https://mysledwerx.com");
    expect(siteUrl({ VERCEL_ENV: "production", VERCEL_URL: "sledwerx-abc123.vercel.app" }).href).toBe("https://mysledwerx.com/");
    expect(isProductionDeployment({ VERCEL_ENV: "production" })).toBe(true);
  });

  it("is the preview's own address on preview deployments", () => {
    const env = { VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "sledwerx-git-x-sledwerx.vercel.app", VERCEL_URL: "sledwerx-abc123.vercel.app" };
    expect(siteUrl(env).href).toBe("https://sledwerx-git-x-sledwerx.vercel.app/");
    expect(siteUrl({ VERCEL_ENV: "preview", VERCEL_URL: "sledwerx-abc123.vercel.app" }).href).toBe("https://sledwerx-abc123.vercel.app/");
    expect(isProductionDeployment(env)).toBe(false);
  });

  it("is localhost when running locally", () => {
    expect(siteUrl({}).href).toBe("http://localhost:3000/");
    expect(siteUrl({ PORT: "4000" }).href).toBe("http://localhost:4000/");
  });
});
