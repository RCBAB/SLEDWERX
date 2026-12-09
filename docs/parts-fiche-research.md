# Parts Fiche Integration: research and feasibility (draft, 2026-12-09)

**Status:** research only. No code, no database change. Findings come from
public web sources (linked below). No vendor has been contacted, and pricing
and licence terms are **not** confirmed anywhere. Those need direct quotes.

Scope requested: Arctic Cat and Polaris first, designed for more
manufacturers; Ski-Doo and Yamaha only if they come at little extra cost or
effort. Preferred: native integration in SledWerx, with external parts fiche
links as the fallback.

---

Round 2 (Track A plan and Track B inquiries): see `docs/parts-fiche-plan.md`
and `docs/parts-fiche-vendor-inquiries.md`.

## 1. Summary

1. **No manufacturer offers a public parts API.** Polaris, Arctic Cat, BRP
   (Ski-Doo) and Yamaha publish web parts catalogs for owners. Their
   structured data (diagrams, part lists, supersessions, prices) reaches
   dealers through dealer portals, dealer management systems (DMS) and
   licensed electronic parts catalog (EPC) vendors.
2. **Native diagrams need a licensed content provider.** The only source
   found that offers OEM fiche content *through an API* is **ARI DataSmart**
   (Dealer Spike). It includes assembly drawings, part numbers,
   supersessions, normalized fitment and images, across 125+ manufacturers.
   It is a monthly subscription aimed at dealers. Price, eligibility for a
   non-dealer personal app, and licence terms are unknown.
3. **Scraping retailer or OEM sites is not an option.** Polaris's terms of use
   (Canadian version confirmed; US version confirmed from an excerpt of
   polaris.com/en-us/terms, last-updated date not yet confirmed) prohibit
   scrapers, robots, spiders and **deep-links**. Retailer fiche sites (Partzilla, Rocky
   Mountain ATV/MC, Fortnine, Megazip) offer no public API. Third-party
   scrapers for them exist, but they are unlicensed.
4. **Much of the approved functionality does not need OEM data.** About half
   of it can run on SledWerx's own inventory data, which already supports
   alternate, OEM, aftermarket, supersedes and superseded-by numbers, plus
   snowmobile and year/make/model compatibility. That covers:
   - matching against previous and current numbers;
   - add to Inventory, Shopping List and Issues;
   - copy part numbers;
   - external links;
   - where-used across your own sleds.
5. **Arctic Cat carries ownership risk.** Textron paused production in
   January 2025 and sold the business to an investor group in April 2025.
   Reports in January 2026 suggest the brand is active under new ownership
   (an acquisition of Widescape), but how parts data is distributed after
   the sale is unconfirmed.

**Recommendation:** two tracks.

- **Track A** (buildable without a licence): external fiche links, plus
  every approved feature that can run on SledWerx's own data.
- **Track B** (procurement, in parallel): request quotes and licence terms
  from ARI/Dealer Spike, and ask SBS, Polaris and Arctic Cat's new owner
  about non-dealer access. Decide on native diagrams once real terms are
  known.

---

## 2. Data sources

Each source is assessed on: access method, coverage, data provided, licensing
and terms, cost, reliability and risk, and fit with the approved features.
*(The criteria list in your request was cut off; adjust as needed.)*

### 2.1 Manufacturers (direct)

| | **Polaris** | **Arctic Cat** | **Ski-Doo (BRP)** | **Yamaha** |
|---|---|---|---|---|
| Owner catalog | polaris.com parts by assembly diagram. Year/model drop-downs, "My Garage" and VIN search. A service-parts list is noted only for 2025+ (Canadian help article). Some older parts are shown but no longer available. | No official public catalog URL confirmed. Dealers state their diagrams come from Arctic Cat factory catalogs. A free archive (Brown's Leisure World) covers 1970–2018, with no reuse terms stated. | ski-doo-shop.brp.com parts finder (type → year → series → package), with a real-time inventory tracker. | No official owner catalog found. Retailers carry Yamaha snowmobile fiche. |
| API / feed | None public. Dealers get price and supersession files through the dealer portal / DMS (e.g. Charter ASPEN, Lightspeed). | None public. Data through SBS PMPro and ARI/Dealer Spike. | None public. Data through SBS PMPro. | None found. |
| Terms | Scrapers, robots, spiders and **deep-links** prohibited (Canadian terms; US terms to verify). | Unknown (new owner). | Not reviewed. | Not reviewed. |
| Fit | Fallback link to the catalog's landing page. A deep link to a specific diagram may conflict with the terms. | Link fallback if an official catalog exists. | Link fallback. | Link fallback (retailer only). |

**Conclusion:** no manufacturer offers native integration. Only direct
contact (dealer-relations or licensing teams) could open one, and for a
personal app that is unlikely without a dealer relationship.

### 2.2 Licensed EPC content providers

| | **ARI DataSmart (Dealer Spike)** | **SBS PMPro (Snap-on)** | **Zapscript** |
|---|---|---|---|
| Access | API feed, monthly subscription | Web EPC for dealers, with DMS integration. No API mentioned. | "Rent" an Arctic Cat catalog via API |
| Coverage | 125+ manufacturers, 10M+ parts. The Polaris and Arctic Cat PG&A add-on is confirmed. Whether OEM fiche coverage includes each brand is to confirm. | Arctic Cat (Textron) and BRP confirmed; Yamaha listed. Polaris not confirmed. | Arctic Cat (claimed) |
| Data | Assembly drawings, part numbers, supersessions, normalized fitment, images, pricing | Parts data updated weekly | Claimed: catalog data "automatically updated" |
| Licence / cost | Not published. Sold to dealers for their websites. | Per dealer, or OEM-funded. Not published. | Not published. Provenance unknown. |
| Risk | Eligibility as a non-dealer; cost; redistribution limits; feed format | No API, so no native integration | **High:** data rights unverified. Use only with a written licence that traces back to the OEM. |
| Fit | **Only candidate for native diagrams, search, where-used and supersessions** | Unlikely (no API) | Not recommended unless verified |

### 2.3 Retailers and public fiche sites

Partzilla, Rocky Mountain ATV/MC, Fortnine, Babbitts, Megazip and Dennis Kirk
show exploded diagrams for Polaris, Arctic Cat, Ski-Doo and Yamaha.

- **API:** none. Partzilla has no public API, and no affiliate program was
  found.
- **Licence:** none. Third-party scrapers exist (Apify), but they are
  unlicensed and **not acceptable**.
- **Fit:** useful as **external link targets** (a "View on…" link with the
  sled's year and model), subject to each site's terms. Retailer URLs
  identify the year, model and assembly, so they are the most practical
  fallback for opening the right diagram.

### 2.4 Supporting data (not parts)

- **Data One VINBasic Powersports:** a VIN decoder API and file covering US
  snowmobiles from 2004, updated daily. It could confirm a sled's exact
  model/package for fiche selection. It is optional, and there is a cost.

---

## 3. Approved functionality: what each needs

| Function | Without licensed data (Track A) | Needs licensed data (Track B) |
|---|---|---|
| Parts Fiche in the main navigation | Yes (hub of links, search over own parts) | Full catalog browsing |
| From a sled, auto-select year and model | Yes, for links (year, make, model and package from the sled record) | Native diagram selection |
| Interactive exploded diagrams | No (only external) | **Yes** |
| Search by OEM number and description | Own inventory and own recorded numbers | Whole OEM catalog |
| Automatic inventory matching (qty, condition, location) | **Yes** (exists: normalized number matching) | Same, applied to catalog lines |
| Add to Inventory / Shopping List / Issues | **Yes** (prefilled from a typed or pasted number) | One-click from a diagram |
| Copy part numbers | **Yes** | Yes |
| External OEM parts website links | **Yes** (landing pages; deep links per site terms) | Not needed |
| Where Used | Own sleds and recorded fits | OEM catalog-wide |
| Superseded / replacement numbers | Manual (already supported: supersedes / superseded by) | **Automatic** |
| Matching previous and current numbers | **Yes** (already matches every number on a part) | Automatic chains |
| Automatic verified compatibility | No (manual fits only) | **Yes** (normalized fitment) |

---

## 4. Ski-Doo and Yamaha

- **Links (Track A):** adding Ski-Doo and Yamaha costs almost nothing: one
  more link target each. **Include them.**
- **Native (Track B):** depends on the provider's per-brand pricing.
  DataSmart's multi-manufacturer library might include them in one
  subscription. That is to be confirmed in the quote; decide then.
- **Design:** the catalog source should be one provider adapter per data
  source, with manufacturer as data, not code. That keeps brands
  expandable either way.

---

## 5. Risks and open questions

1. **Eligibility:** licensed EPC content is sold to dealers. A personal,
   non-commercial app may be refused, or priced at dealer rates.
2. **Cost:** no published prices. Expect a monthly subscription; confirm
   whether it is per brand or per catalog.
3. **Licence limits:** caching, storing diagrams, offline use, display to
   shared users (garage sharing), and termination (what happens to stored
   data).
4. **Arctic Cat after the sale:** who licenses its catalog data now, and
   whether support continues for older models.
5. **Polaris deep links:** whether linking straight to a diagram page is
   allowed. Polaris's terms mention deep-links; get confirmation or link
   only to the catalog landing page.
6. **Hosting limits:** Supabase Free has 1 GB storage. Diagram images should
   be fetched from the provider (if the licence allows) rather than stored.

---

## 6. Recommended next steps (for your decision)

1. **Approve Track A for planning.** I would write an implementation plan
   (no code) for external links and the own-data features, all four brands
   as links.
2. **Track B procurement (you contact, or approve a draft inquiry).** Send
   requests to:
   - Dealer Spike/ARI (DataSmart): eligibility, price per brand, licence
     terms, API documentation and a sample feed;
   - Polaris (dealer relations / licensing);
   - Arctic Cat's new owner;
   - optionally SBS.

   I can draft the inquiry text; it would contain no personal or project
   details until you approve them.
3. **Decide native diagrams** only after real terms and prices arrive.

---

## Sources

- Polaris parts by assembly diagram: https://Polaris.com/en-us/snowmobiles/parts/
- Polaris help (online parts catalog, year/model, account): https://www.polaris.com/en-us/snowmobiles/owner-resources/help-center/article/KA-01372/
- Polaris help (VIN, My Garage, 2025+ service parts list): https://www.polaris.com/fr-ca/snowmobiles/owner-resources/help-center/article/KA-06574/
- Polaris Terms of Use (Canada): https://www.polaris.com/en-ca/terms/
- Polaris Terms of Use (US): https://www.polaris.com/en-us/terms
- Polaris public API status (third-party directory): https://apis.io/providers/polaris-industries/
- Charter ASPEN Polaris interface: https://chartersoftware.com/polaris/
- Lightspeed Polaris integration: https://www.lightspeeddms.com/third-party-partners/polaris/
- ARI DataSmart: https://arinet.com/powersports/ecatalogs/datasmart/
- Dealer Spike DataSmart: https://www.dealerspike.com/product/datasmart/
- ARI DataSmart (EU): https://arinet.nl/datasmart
- SBS PMPro: https://sbs.snapon.com/?p=1226 and https://sbs.snapon.com/?p=1219
- Zapscript Arctic Cat catalog via API: https://zapscript.net/vi/powersports-e-catalog/arctic-cat-parts-catalog-for-rent-via-api
- Brown's Leisure World Arctic Cat fiche archive: https://blwpartsfiche.com/
- Arctic Cat production stop: https://www.startribune.com/arctic-cat-owner-stopping-all-production-could-sell-the-minnesota-snowmobile-and-atv-maker/601196949
- Arctic Cat sale: https://www.startribune.com/textron-sells-arctic-cat-group-includes-former-executive/601338710
- Arctic Cat history (sale closing): https://snowgoer.com/news-info/news/arctic-cat-history-an-interesting-tale-of-success-survival/33329/
- Arctic Cat (Wikipedia): https://en.wikipedia.org/wiki/Arctic_Cat
- BRP Ski-Doo parts finder: https://ski-doo-shop.brp.com/us/en/electronic-parts-catalog-intro.html
- BRP FAQ (parts catalog): https://www.brp.com/about-brp/frequently_asked_questions.html
- Partzilla catalogs: https://www.partzilla.com/catalog/arctic-cat and https://partzilla.com/catalog/yamaha/snowmobile
- Partzilla scraper (third-party, shows no public API): https://apify.com/faultcodewiki/partzilla-scraper
- Fortnine Arctic Cat diagram example: https://motosillimitees.fortnine.ca/en/oem/arctic-cat/snowmobile/2024/2024-zr-600-es-129-ifp-125-blue-s2024codsiusl/electrical-components-110631
- Rocky Mountain ATV/MC Arctic Cat OEM parts: https://www.rockymountainatvmc.com/oem-parts/ARCTIC-CAT
- Megazip Yamaha snowmobile parts: https://www.megazip.net/parts/snowmobiles/yamaha
- Data One Powersports Data Suite: https://www.dataonesoftware.com/hubfs/eBrochures/Powersports-Data-Suite-eBrochure.pdf
- PartsFinder on OEM fiche widgets: https://partsfindersoftware.com/blog/shopify-fitment-apps-compared/
