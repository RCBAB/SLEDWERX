/**
 * The official SledWerx web address, and the address of the deployment that is
 * running. Production pages, metadata and robots.txt point to the official
 * domain, so search engines treat mysledwerx.com as the one true address even
 * while sledwerx.vercel.app stays available. Preview and local builds point to
 * themselves, so they keep working on their own addresses.
 */
export const PRODUCTION_SITE_URL = "https://mysledwerx.com";

type Env = Record<string, string | undefined>;

/** True on Vercel production deployments (mysledwerx.com and sledwerx.vercel.app). */
export function isProductionDeployment(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production";
}

/** The base URL for absolute links in metadata: the official domain in production. */
export function siteUrl(env: Env = process.env): URL {
  if (isProductionDeployment(env)) return new URL(PRODUCTION_SITE_URL);
  const host = env.VERCEL_BRANCH_URL || env.VERCEL_URL;
  if (host) return new URL(`https://${host}`);
  return new URL(`http://localhost:${env.PORT || 3000}`);
}
