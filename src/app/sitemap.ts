import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

/** The public pages, on the official domain in production. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/login", "/signup"].map((path) => ({ url: new URL(path, siteUrl()).href }));
}
