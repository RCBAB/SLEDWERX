/**
 * Parts Fiche, Version 1: external parts catalogs by manufacturer.
 *
 * SledWerx only links to these sites. It never fetches, embeds or copies
 * their pages or data, and it never puts sled details (such as the VIN) in a
 * link. To add a manufacturer, add one entry here.
 */
export type FicheCatalog = {
  /** Stable id, used in test ids. */
  id: string;
  /** Manufacturer name as shown in SledWerx. */
  make: string;
  /** The catalog's public landing page. */
  url: string;
  /** The site's host, shown so it is clear where the link goes. */
  site: string;
  /** Normalized spellings of the make (lowercase letters and digits only). */
  aliases: string[];
};

/** Alphabetical, as shown on the Parts Fiche page. */
export const FICHE_CATALOGS: FicheCatalog[] = [
  {
    id: "arctic-cat",
    make: "Arctic Cat",
    url: "https://www.countrycat.com/arctic-cat-parts",
    site: "countrycat.com",
    aliases: ["arcticcat", "arcticat", "textronarcticcat"],
  },
  {
    id: "polaris",
    make: "Polaris",
    url: "https://www.polaris.com/en-us/snowmobiles/parts/",
    site: "polaris.com",
    aliases: ["polaris", "polarisindustries"],
  },
];

export function normalizeMake(make: string) {
  return make.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The catalog for a sled's free-text make, or null when none is set up. */
export function catalogForMake(make: string | null | undefined): FicheCatalog | null {
  if (!make) return null;
  const key = normalizeMake(make);
  if (!key) return null;
  return (
    FICHE_CATALOGS.find((catalog) => catalog.aliases.includes(key)) ??
    // "Arctic Cat Inc.", "Polaris Industries 2019" and similar.
    FICHE_CATALOGS.find((catalog) => catalog.aliases.some((alias) => key.startsWith(alias))) ??
    null
  );
}
