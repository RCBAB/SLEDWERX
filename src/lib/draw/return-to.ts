/** Where "Return to Garage" goes when Free Draw was opened without a valid origin. */
export const DEFAULT_RETURN = "/garage/board";

/**
 * The page to go back to from Free Draw: only a SledWerx garage page (never
 * another site, and never Free Draw itself). Going back is an ordinary visit,
 * so that page checks sign-in and permissions as it always does.
 */
export function safeReturnTo(from: string | string[] | undefined): string {
  const value = Array.isArray(from) ? from[0] : from;
  if (!value || value.length > 300) return DEFAULT_RETURN;
  if (!/^\/garage(?:[/?#]|$)/.test(value)) return DEFAULT_RETURN;
  if (value.includes("//") || value.includes("\\") || /^\/garage\/draw(?:[/?#]|$)/.test(value)) return DEFAULT_RETURN;
  return value;
}

/** The Free Draw link that returns to `from`. */
export function freeDrawHref(from: string) {
  return `/garage/draw?from=${encodeURIComponent(safeReturnTo(from))}`;
}
