# Parts Fiche Integration: plan

## Version 1: external catalog links (complete, 2026-12-09)

Status: hands-on testing approved 2026-12-09 (both links, manufacturer
matching, copy, and phone navigation confirmed); merged and live.

**Decision.** Version 1 does not use paid APIs or native OEM data. SledWerx
links to an external parts catalog for each supported manufacturer and helps
you find your sled there quickly. The native-integration research and the
vendor inquiry drafts below are kept for a possible later version.

| Manufacturer | Catalog link | Check (2026-12-09) |
| --- | --- | --- |
| Polaris | https://www.polaris.com/en-us/snowmobiles/parts/ | Live and indexed as Polaris's official "Shop Parts By Assembly Diagram" page. The site blocks automated browsers (Cloudflare), so it was not opened from the development environment; confirmed working in hands-on testing |
| Arctic Cat | https://www.countrycat.com/arctic-cat-parts | Responds, behind a Cloudflare browser check. It could not be opened from the development environment and was not found in search results; confirmed working in hands-on testing. A third-party site (arcticcat.com itself has no parts-diagram lookup) |

**What it does**

- **Snowmobile page:** a **Parts Fiche** button opens a sheet with:
  - the year, model and VIN, each with a **Copy** button;
  - **Open [Make] parts catalog**, a link chosen from the snowmobile's
    manufacturer that opens in a new tab;
  - a note naming the site, and saying there is no affiliation and that no
    details are sent;
  - for a manufacturer with no catalog, "No parts catalog is set up for
    [Make] yet." plus a link to the Parts Fiche page.
- **Main navigation:** a **Parts Fiche** page lists Arctic Cat and Polaris,
  each with its catalog link. No snowmobile is needed.
- **Everyone who can open a snowmobile** gets the button: owners and people
  it is shared with.

**VIN privacy (unchanged)**

- The VIN appears only on the snowmobile page, which only people with
  access to that snowmobile can open, the same people who already see it
  under Details.
- It is never put in a link or a URL, never sent to the catalog site, and
  never stored anywhere new.
- If no VIN is recorded, the sheet shows "Not recorded" and no Copy button.

**Restrictions followed**

- No scraping or automated access to the catalog sites.
- No embedding: a plain link that opens in a new tab with
  `rel="noopener noreferrer"`.
- No paid subscriptions or APIs.
- No OEM diagrams or catalog data copied.
- No database change.
- No barcode scanning.

**Adding a manufacturer:** add one entry to `FICHE_CATALOGS` in
`src/lib/fiche/catalogs.ts` (make, URL, site, accepted spellings). The
snowmobile sheet and the Parts Fiche page pick it up automatically.

**Files**

- `src/lib/fiche/catalogs.ts`: the catalog list and make matching (with
  unit tests).
- `src/components/fiche/fiche.tsx`: the sheet, Copy rows and catalog link.
- `src/app/garage/fiche/page.tsx`: the Parts Fiche page.
- Navigation item in `src/components/app/nav-items.ts`. The phone bottom bar
  labels are one size smaller, so five items fit at 360 px.
- `e2e/parts-fiche.spec.ts`: covers phone and desktop.

**Maintenance:** check both links each season. If a site moves, change its
URL in `catalogs.ts`.

---

## Future enhancement: native OEM integration (deferred; research kept)

The rest of this document is the earlier plan for native integration. It is
kept for reference and is **not** part of Version 1. Companion documents:
`docs/parts-fiche-research.md` (data sources and feasibility) and
`docs/parts-fiche-vendor-inquiries.md` (vendor inquiry drafts, unsent).


### Earlier Track A plan (superseded by Version 1)

## 1. Track A scope

Track A delivers everything from the approved list that can work **without
licensed OEM data**:

| Approved function | Track A | Needs Track B |
| --- | --- | --- |
| Parts Fiche in the main navigation | Yes | |
| Parts Fiche from each sled, year and model pre-selected | Yes (pre-filled for the external link and for your own data) | Pre-selected diagrams |
| Interactive exploded diagrams | External link only | Yes |
| Search by OEM number and description | Your inventory only | OEM catalog search |
| Inventory matching (quantity, condition, location) | Yes, against numbers you entered | Against OEM numbers |
| Add to Inventory, Shopping List, Reported Issues | Yes (reuses Stage 2) | From a diagram |
| Copy part numbers | Yes | |
| External OEM site links | Yes, all four makes | |
| Where Used | Across your own sleds and service history | Across the OEM catalog |
| Superseded and replacement numbers | Numbers you entered | OEM supersession chains |
| Matching previous and current numbers | Yes (already in `find_part_matches`) | OEM chains |
| Automatic verified compatibility | No | Yes |

### 1.1 All four manufacturers for external links

Adding Ski-Doo and Yamaha costs one configuration entry each plus a check
of their terms. That is insignificant, so the plan includes all four:
Arctic Cat, Polaris, Ski-Doo (BRP) and Yamaha. Any other make shows "No
catalog link configured" and still gets every own-data feature.

Note: Yamaha has reportedly left the snowmobile market. Its link still
helps owners of existing Yamaha sleds. I have not confirmed this in this round.

---

## 2. Terms of use: what was verified (US sites)

| Site | Linking, deep-linking and framing | Verified how |
| --- | --- | --- |
| **Polaris** (polaris.com/en-us/terms, Polaris Industries Inc.) | Prohibits "automated tools, programs, algorithms or methods, including those known as scrapers, robots, spiders, or deep-links", and reserves the right to take lawful action to stop them. No clause found that forbids an ordinary manual hyperlink. **Last-updated date not confirmed.** | Search-engine excerpt only. The page sits behind Cloudflare bot protection, which refused the request even with the host allowed. I did not try to bypass it. **Please read it in a browser.** |
| **Yamaha US** (yamaha-motor.com/terms-and-conditions, Yamaha Motor Corporation, U.S.A.) | **No clause on inbound links, deep-linking or framing.** Access is granted for "personal, noncommercial use". You may not "copy, republish or rebroadcast any part of the Website". Marks "may not be used without the express written authorization". **No date shown.** The global Yamaha terms (global.yamaha-motor.com) add: no framing that makes pages "appear to be part of" another site, and links must open the page fully or in a new window. | **Full page read** (US). Global terms from an excerpt. |
| **BRP / Ski-Doo** (ski-doo.brp.com/us/en/legal-notice.html, Bombardier Recreational Products Inc.) | **Last updated 05/23/2023.** No clause on inbound links or framing. "no one has permission to copy or republish, in any form, the architecture or the visual appearance of the BRP web sites". Material may be downloaded only "for your personal, non-commercial home use". No use or registration of BRP marks in company, product or domain names without written authorization. | **Full page read.** The Ski-Doo shop terms (ski-doo-shop.brp.com) are behind bot protection and were not read. |
| **Arctic Cat** (arcticcat.com/terms, Arctic Cat Inc., Thief River Falls, MN) | **Effective and last updated November 25, 2026.** No clause on inbound links or framing. Section 3 bars automated access ("crawlers, spiders, scrapers, bots, automated browsers…"), including to "access underlying APIs, data services, or machine-readable endpoints as a substitute for an authorized product or data feed". Section 13: marks "may not be used in a manner suggesting sponsorship, endorsement, affiliation, or authorization without permission". | **Full page read.** Note: **arcticcat.com has no parts-diagram lookup.** "Parts & Accessories" leads to a gear/accessories page, and shop.arcticcat.com now redirects to arcticcat.com (the earlier replacement-parts URL returns 404). The Arctic Cat link target should therefore be the **Find a Dealer** or **Owners** page, unless a fiche appears there later. |
| **Retailers** (Partzilla, Rocky Mountain, etc.) | Not reviewed. | **Excluded** from Track A: an unofficial link adds terms risk for little benefit. |

**Design rules that satisfy the strictest reading of all of the above:**

1. Link only to each manufacturer's **public parts-catalog landing page**,
   never to a specific assembly or diagram URL. Polaris lists "deep-links"
   among prohibited *automated* methods, so a hand-placed link is probably
   fine. Avoiding deep links removes the question entirely.
2. A plain hyperlink that opens a **new tab** (`target="_blank"
   rel="noopener noreferrer"`). No iframe, no embedding, no framing, and
   nothing that copies the manufacturer's page look (Yamaha, BRP).
3. **No automated access of any kind.** SledWerx never fetches, checks,
   prefetches or caches OEM pages. Link checks are manual (section 7).
4. **Text names only.** No manufacturer logos, and no trademark use beyond
   naming the make (BRP trademark clause).
5. Show "External site: opens [Make]'s official parts catalog. SledWerx is
   not affiliated with [Make]." next to the link.
6. Since the deep link is not used, the sled panel shows **year, model and
   VIN with copy buttons**, so you can pick them on the OEM site quickly.

**Verification status (2026-12-09):**

- Yamaha US, BRP/Ski-Doo and Arctic Cat terms were read in full.
- None of them has a clause restricting ordinary inbound links.
- All of them restrict copying, framing or appearance copying, automated
  access, and trademark use implying affiliation. The design rules above
  comply with each.
- **Still open:** Polaris US. Its page blocks automated readers, so please
  read it once in a browser and note the date. This is needed before
  coding.

---

## 3. Architecture: built for native integration later

```
src/lib/fiche/
  manufacturers.ts   # make registry: canonical names, aliases, catalog URL, terms notes, verifiedOn
  provider.ts        # FicheProvider interface + capability flags
  providers/
    external-link.ts # Track A provider: capabilities = { link: true }
    (licensed.ts)    # Track B, later: capabilities = { diagrams, search, supersessions, fitment }
  match.ts           # OEM number(s) -> your inventory (wraps find_part_matches)
  sled-context.ts    # sled -> { make, year, model, vin, normalized make }
```

**Provider interface** (TypeScript, illustrative):

```ts
type FicheCapabilities = {
  link: boolean; diagrams: boolean; search: boolean;
  supersessions: boolean; fitment: boolean;
};
interface FicheProvider {
  id: string;                      // "external-link", later e.g. "licensed"
  capabilities(make: string): FicheCapabilities;
  catalogLink?(ctx: SledContext): { url: string; label: string } | null;
  // Track B methods, unimplemented in Track A:
  assemblies?(ctx: SledContext): Promise<Assembly[]>;
  diagram?(assemblyId: string): Promise<Diagram>;          // image + hotspots + part rows
  searchParts?(query: string, ctx?: SledContext): Promise<OemPart[]>;
  supersessionChain?(number: string): Promise<string[]>;
}
```

The **UI renders by capability**, not by provider:

- If `diagrams` is false, the sled panel shows the external link card.
- If it is true, the panel shows the diagram viewer.

Every **OEM part row**, whether it came from a diagram, an OEM search or
your own search, uses one shared `PartRow` component that offers:

- the inventory match (on-hand quantity, condition, location);
- Copy number;
- Add to Inventory, Shopping List or Issue (reusing the Stage 2 actions
  and `InventoryPicker` patterns).

Track A builds `PartRow`, `match.ts`, the routes and the actions. Track B
adds only the provider and a diagram viewer that renders `PartRow`s. That
is what keeps the work from being duplicated.

**Make normalization:**

- `manufacturers.ts` maps the free-text `sleds.make` to a canonical make
  ("Arctic Cat", "Arcticcat", "Textron Arctic Cat" all become `arctic-cat`;
  "Ski-Doo", "Skidoo" and "BRP" become `ski-doo`).
- Unknown makes return null and the app degrades gracefully.
- No database change is needed.

**Routes:**

- `/garage/fiche`: the Parts Fiche page in the main navigation. Pick a
  sled, or year/make/model, then search.
- `/garage/fiche?sled=<id>`: opened from a sled's page, with the context
  pre-selected.
- A "Parts Fiche" button on each sled page and in the sled menu.
- Navigation: add `{ href: "/garage/fiche", label: "Parts Fiche" }` to
  `NAV_ITEMS` (`src/components/app/nav-items.ts`), after Parts.

---

## 4. Track A screens

**Parts Fiche page (sled selected)**

1. **Sled header:** year, make, model, VIN (each with a Copy button), plus a
   switcher to choose another sled.
2. **OEM catalog card:** "Open Polaris parts catalog ↗", the disclaimer, and
   "select 2019 / Indy 550 on the Polaris site".
3. **Search box:** part number (normalized match on all number kinds,
   including supersedes and superseded-by) or description. It searches
   your inventory for this sled first, then all of your inventory, and
   labels each group.
4. **"Parts for this sled":** your parts fitted to this sled
   (`part_sled_fits`), or matching its year/make/model
   (`part_vehicle_fits`). Each row shows on hand, conditions and locations.
5. **"Installed on this sled":** parts recorded in service entries.
   (Where Used, sled view.)
6. **Number not found:** offers Copy, "Add to Shopping List for this sled",
   "Add to an issue's Parts Needed" and "Create inventory part". Each opens
   the existing form with the number pre-filled as an *OEM number (entered)*.

**On the part detail page:**

- a "Where Used" section: sleds fitted, vehicle fits, and service installs
  across your garage;
- an "Open [Make] catalog" link for each fitted make.

All data access goes through the existing RLS-protected queries and RPCs, so
garage permissions are unchanged.

---

## 5. Manually entered data versus verified OEM data

**Principle:** nothing is ever labelled *verified* unless it came from a
licensed OEM source through a provider. Your own data and OEM data are
**stored separately and never silently merged.**

**Track A (no migration):**

- Every number and fit in SledWerx today was entered by you, either
  manually or by CSV import. The UI labels them that way:
  - the "OEM" kind displays as **"OEM number (entered)"**;
  - fits display as **"Fits (your record)"**.
- No *Verified* badge appears anywhere in Track A.
- A short help note explains: "Numbers and compatibility you enter are not
  checked against manufacturer data."

**When Track B starts (one future migration, for approval then; not now):**

- **Licensed OEM data** goes into separate provider-cache tables:
  `fiche_parts`, `fiche_assemblies`, `fiche_fitment` and
  `fiche_supersessions`. Each row records `provider`, `source_ref`,
  `fetched_at` and `expires_at`, as the licence allows.
- These tables are read-only to users and are **not** garage-owned data.
- If the licence forbids storing data, the cache is skipped and data is
  read live.
- **Provenance on your data:** add `source` (`user` | `import` | `oem`),
  `source_provider`, `source_ref` and `verified_at` to `part_numbers` and
  `part_vehicle_fits`.
  - Existing rows default to `user`.
  - A row becomes `oem` only when you **adopt** a number or fit from an
    OEM part row ("Add OEM number to this part"). It then keeps a reference
    to the provider record.
  - If you later edit that row, it reverts to `user`.
- **Badges:**
  - **Verified OEM** (from provider data, with the date);
  - **Entered by you**;
  - **Imported**;
  - **Conflict**: your fit or number disagrees with OEM data. This is
    shown, never auto-corrected.
- **Automatic verified compatibility** is computed from provider fitment at
  read time and displayed separately from your fits.

---

## 6. Effort estimates

The estimates assume development in this repository with the existing test
setup (Vitest, pgTAP and Playwright e2e, plus CI) and the same review flow
as Stage 2. Ranges cover unknowns. The costs in section 6.2 are what
vendors must quote.

### 6.1 Track A: external links and your own data

| Item | Estimate |
| --- | --- |
| Manufacturer registry, make normalization, external-link provider, provider interface | 0.5 day |
| Parts Fiche route and nav, sled context, sled-page entry point | 1 day |
| Search (number and description), `PartRow` with inventory match, copy, add-to actions (reusing Stage 2) | 1–1.5 days |
| Where Used (part page and sled view), "entered" labelling | 0.5–1 day |
| Unit and e2e tests, preview, testing guide, docs | 1 day |
| **Total** | **4–5 days** |
| Database changes | **None** |
| Ongoing maintenance | About 1–2 hours a season: click-check the four links, re-read the terms once a year, update `verifiedOn` |

### 6.2 Track B options

| | B1: native via licensed API (e.g. DataSmart) | B2: embeddable licensed catalog (widget) |
| --- | --- | --- |
| What it is | SledWerx calls the vendor API and renders its own diagrams and part rows | The vendor's catalog widget is embedded in the Parts Fiche page |
| Meets the "interactive native" goal | Fully | Partly: interactive, but the vendor's UI; matching only through what the widget exposes (for example an add-to-cart callback carrying the part number) |
| Build effort | **15–25 days**: API client and auth; caching within the licence; mapping your sleds' free-text models to catalog models (the hardest part); diagram viewer with hotspots; supersession chains; verified fitment; provenance migration and adopt flow; tests | **3–6 days**: embed and config, mapping the callback to `PartRow` actions, provenance labels, tests. Depends on what the widget allows |
| Database changes | One migration (section 5), approved first | Possibly provenance fields only |
| Infrastructure | Vendor API key as a server-only Vercel secret. Images served from the vendor CDN if allowed (Supabase Free storage is 1 GB, database 500 MB, so bulk caching of diagrams is not viable). Server-side proxying to keep the key off the client. No new services expected; confirm vendor rate limits | Vendor script on one page (Content-Security-Policy update); no keys in the client unless the vendor requires it |
| Ongoing maintenance | About 2–6 hours a month: API or version changes, model-mapping fixes for new model years, cache expiry, renewals | About 1 hour a month: widget updates, renewals |
| Recurring cost | Vendor quote (unknown; see the inquiries) | Vendor quote (unknown) |

**Model mapping is the key technical risk for B1.**

- `sleds.model` is free text, for example "Indy 550".
- Catalogs key on exact model codes, for example a 2024 "ZR 600 ES 129"
  has a separate code per colour and market.
- The plan: on first use, let you pick the catalog model once per sled,
  then store the mapping.
- Storing that mapping needs a small table in the Track B migration. It is
  not a change to `sleds`.

---

## 7. Delivery steps (when you approve coding)

1. **Confirm the terms.** Read the four full terms pages and record their
   dates. Confirm each landing-page URL by hand.
2. **Track A build** on a short branch: no migration; tests; preview;
   testing guide. Then hands-on review and merge, as with Stage 2.
3. **Track B** runs in parallel: you send the inquiries, compare quotes
   against section 6.2, then choose B1, B2 or neither.
4. If you choose B1 or B2: propose the provenance and cache migration for
   approval, then build the provider on the Track A foundations.

**Out of scope for Track A** (no new infrastructure):

- scraping;
- automated link checking;
- retailer links;
- barcode scanning;
- any new tables.
