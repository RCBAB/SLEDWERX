import type { MetadataRoute } from "next";

import { isProductionDeployment, siteUrl } from "@/lib/site";

/**
 * Production: only the public pages may be crawled, and the sitemap is on the
 * official domain. Previews: nothing is crawled, so test builds stay out of
 * search results.
 */
export default function robots(): MetadataRoute.Robots {
  if (!isProductionDeployment()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/garage", "/admin", "/api", "/auth", "/reset-password"] },
    sitemap: new URL("/sitemap.xml", siteUrl()).href,
  };
}
