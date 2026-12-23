/**
 * False for the built-in Library package (Migration 24's is_library), which
 * holds task defaults and never appears among the user's own packages or in
 * Complete Package. Rows from before Migration 24 have no is_library at all.
 */
export function isUserPackage(row: object): boolean {
  return (row as { is_library?: unknown }).is_library !== true;
}
