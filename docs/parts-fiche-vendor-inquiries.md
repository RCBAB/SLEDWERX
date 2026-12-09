# Parts Fiche Integration: vendor inquiry drafts (for review, 2026-12-09)

Status: **drafts only. Nothing has been sent.**

- Placeholders in [brackets] are yours to fill in before sending.
- The drafts deliberately contain no personal or project details. Add
  whatever you are comfortable sharing.
- Suggested contact routes are listed under each draft. Verify them before
  use.

---

## 0. Research answers so far (what the inquiries need to confirm)

| Question | What public sources show | Confidence |
| --- | --- | --- |
| ARI/Dealer Spike personal, developer, hobbyist, startup or low-volume pricing | **None found.** DataSmart is sold as a monthly subscription. Its own page describes the ideal customer as a business building a custom eCommerce site with a UI designer and ongoing database and IT support. No price is published. Third-party figures are unverified and conflict: $549–$1,149/month plus a $1,000 setup fee for Dealer Spike OEM website programs, and $400–$1,800/month plus $2,500–$5,000 setup for bundles. Neither figure is DataSmart alone. | Low: must ask |
| Arctic Cat **and** Polaris snowmobile catalogs currently supported by DataSmart | Dealer Spike states 125+ manufacturers. A public list confirming Arctic Cat snowmobile and Polaris snowmobile, with model-year range, was not found. Dealer websites that use Dealer Spike or ARI-style "Parts-Finder" pages show **2026 Arctic Cat snowmobile diagrams**, which suggests Arctic Cat data is still being distributed. | Medium for current years, unknown for older models |
| Older sleds | **Polaris:** official catalog has zoomable assembly diagrams, and notes that "some older parts displayed … are no longer available". A Polaris help article limits one assembly-diagram lookup to 2025+ models. **Arctic Cat:** arcticcat.com (checked 2026-12-09) has **no parts-diagram lookup**. Parts & Accessories leads to gear and accessories, and the former shop.arcticcat.com parts pages now redirect or return 404. Parts appear to be supplied through dealers. A free archive (BLW) covers Arctic Cat 1970–2018 but has no licence for reuse. | Low: must ask |
| API or embeddable catalog | **DataSmart:** API feed (diagrams, numbers, supersessions, fitment, images). **PartStream** is Dealer Spike's embeddable catalog (see section 1.1). Its price and availability to non-dealers are not confirmed. Zapscript offers an API at $210/month, but its data licence is unverified (section 3b). **Polaris and Arctic Cat:** no public API or embed found. | Medium (DataSmart API); low (embed) |
| Inventory matching and direct parts selection permitted | Not stated publicly by any vendor. | Unknown: must ask |
| Arctic Cat ownership | Textron paused production in January 2025 and sold the business to an investor group in April 2025. The current parts-data owner and distributor is unconfirmed. | Medium |

---

## 1. Dealer Spike (formerly ARI): DataSmart, PartStream (priority inquiry)

### 1.1 What the public sources answer

| Question | Finding | Confidence |
| --- | --- | --- |
| Can DataSmart be bought without a Dealer Spike website or e-commerce package? | **Probably, yes.** DataSmart is sold as its own "simple monthly subscription" API feed, aimed at "dealers who need catalog content for their customized web presence" (meaning dealers who do *not* use a Dealer Spike site). It is listed as a separate product under eCatalog Solutions. **Not confirmed:** whether a buyer must be an authorized OEM dealer. OEM content is usually licensed to dealers, and this is the most likely obstacle. | Medium (standalone); unknown (eligibility) |
| Is there an embeddable, lower-cost catalog? | **Yes, it exists: PartStream.** It is an embeddable interactive parts lookup that Dealer Spike describes as working on an *existing* website, with search by model, part number or description, plus diagrams with add-to-cart. Setup uses an "Application Key". Its stated ideal customer has "ongoing IT support and your manufacturer's pricing files", which again suggests dealers. **No price published**, so whether it costs less than DataSmart is unknown. It covers the diagrams, but inventory matching depends on whether its add-to-cart event can be handed to SledWerx instead of a shop cart. | Medium (exists); unknown (price, non-dealer use) |
| Personal, developer, hobbyist, startup or low-volume pricing | **None found** for any Dealer Spike product. | Must ask |
| Avoiding a full dealership package | DataSmart (API) and PartStream (embed) are both sold as individual products. PartSmart is a separate dealer parts-counter application. The drafts ask explicitly for a standalone quote and state that no website, CRM or DMS is wanted. | Ask to confirm |

### 1.2 Contact routes (verify before use)

| Route | Details | Source |
| --- | --- | --- |
| **Book a Demo / sales form (recommended)** | https://www.dealerspike.com/book-a-demo/ | Dealer Spike site (via search) |
| DataSmart product page | https://www.dealerspike.com/product/datasmart/ | Dealer Spike site |
| PartStream product page | https://www.dealerspike.com/product/partstream/ | Dealer Spike site |
| eCatalog Solutions overview | https://www.dealerspike.com/solution/ecatalog-solutions/ | Dealer Spike site |
| Phone (ARI DataSmart page) | 800.248.1955 | Listed on ARI's DataSmart page (arinet.com) in a search summary. **Not confirmed** on the current Dealer Spike site. |
| Phone (third-party listing) | 800-288-5917 | Company-data aggregator only. **Unverified.** |

In the form, ask for the **eCatalog / OEM data (DataSmart) team**, not
website sales.

I could not open dealerspike.com directly: it is not on this session's
allowed hosts, and you approved only the four manufacturer sites. The URLs
above come from search results.

### 1.3 Inquiry draft (complete, ready to edit)

> **Subject:** Standalone DataSmart / PartStream quote: low-volume, non-dealer
> use (Arctic Cat and Polaris snowmobiles)
>
> Hello,
>
> I'm requesting pricing and licensing information for **DataSmart** and,
> as an alternative, **PartStream**, purchased **on their own**. I'm not
> looking for a dealer website, CRM, DMS, marketing or e-commerce package.
>
> **About the use:** a small web application that helps snowmobile owners
> track maintenance, repairs and their own spare-parts inventory. It is not
> a dealership and does not sell parts. It is currently [personal,
> non-commercial use by a single owner / a small number of users], with
> possible commercial expansion later. Expected volume is very low: [about
> N catalog lookups per month].
>
> **A. Eligibility and products**
> 1. Can DataSmart be licensed independently of Dealer Spike's website and
>    e-commerce products? Can PartStream?
> 2. Are either available to a **non-dealer** software developer? Is proof
>    of an OEM dealer agreement required for Arctic Cat or Polaris content?
> 3. Do you offer personal-use, developer, hobbyist, startup or low-volume
>    pricing, or a trial or sandbox?
> 4. For DataSmart: please share the API documentation or a sample
>    response, the authentication method, rate limits and the data format.
> 5. For PartStream: can it be embedded in a site that has no shopping
>    cart? When a user selects a part, what does the host page receive
>    (part number, description, quantity, model and assembly)? Can the
>    host handle that event itself instead of a cart?
>
> **B. Coverage**
> 6. Are **Arctic Cat snowmobile** catalogs currently supported, including
>    after the 2025 ownership change? Which model years are covered, and
>    how far back do older models go?
> 7. Are **Polaris snowmobile** catalogs currently supported? Which model
>    years, and how far back?
> 8. For each, does the content include exploded assembly diagrams with
>    hotspot coordinates, part numbers and descriptions, superseded and
>    replacement numbers, year/make/model fitment ("where used") and part
>    images? How often is it updated?
> 9. Can **Ski-Doo (BRP)** and **Yamaha** snowmobiles be added later, and
>    at what cost?
>
> **C. Permitted use**
> 10. May catalog data be matched against the user's own parts inventory
>     (for example, showing quantity on hand next to an OEM part)?
> 11. May users select parts directly from a diagram to add them to their
>     own inventory, shopping list or repair notes, with no purchase
>     through a dealer cart?
> 12. May part numbers be displayed, copied and saved by end users in
>     their own records after the subscription ends?
> 13. What are the restrictions on storing or caching data (diagrams, part
>     records, fitment)? What retention period and refresh requirements
>     apply? May images be served from your CDN?
>
> **D. Pricing** (specific figures for each product, please)
> 14. Initial setup or onboarding fees.
> 15. Monthly and annual subscription prices, and any annual discount.
> 16. Minimum contract term and commitment, and the cancellation terms.
> 17. API usage charges: per call, tiers, overage.
> 18. Per-manufacturer licensing fees: Arctic Cat and Polaris now; BRP and
>     Yamaha later.
> 19. Personal-use versus commercial-use licensing, and the price
>     difference.
> 20. Terms and pricing if the application later becomes commercial (for
>     example multiple users or paid subscriptions).
> 21. Any additional infrastructure or security requirements on my side
>     (hosting, IP allow-listing, security review, SSL or domain
>     requirements).
>
> Please also send your standard licence agreement or data terms for
> review. I'm comparing options and not ready to purchase yet. A written
> reply by email is preferred.
>
> Thank you,
> [Name]
> [Contact email]

---

## 2. Polaris Industries: parts catalog data or licensing

**Suggested route:** Polaris customer or owner support on polaris.com. Ask
to be referred to the team responsible for parts-catalog data licensing,
developer partnerships or dealer technology. Polaris may simply refer you
to its licensed EPC provider. That answer is useful too.

> **Subject:** Inquiry: authorized access to Polaris snowmobile parts
> catalog data for an owner maintenance app
>
> Hello,
>
> I'm developing a small web application that helps snowmobile owners
> track maintenance, repairs and their own spare-parts inventory. It is not
> a dealership and does not sell parts. It is currently [personal /
> non-commercial use], with possible commercial expansion later.
>
> I'd like to give owners access to Polaris parts information in an
> authorized way, and I want to respect your terms of use, which prohibit
> scrapers and automated deep-linking. Could you tell me:
>
> 1. Does Polaris offer an API, data feed or embeddable parts catalog for
>    third-party developers? If not, which licensed providers are
>    authorized to distribute Polaris snowmobile parts data (diagrams,
>    part numbers, supersessions, fitment)?
> 2. Which snowmobile model years are covered in the official parts
>    catalog, and how are older models (for example pre-2010) handled?
> 3. Is it acceptable for the app to show a plain link (opening in a new
>    tab) to the public Polaris snowmobile parts catalog page, labelled as
>    an external site with no affiliation implied? Are there any
>    conditions, such as trademark or naming guidelines?
> 4. If licensed data is available: may it be matched against an owner's
>    own inventory, and may owners select parts to add to their own
>    inventory, shopping list or repair notes?
> 5. Pricing and terms, specifically:
>    - setup fees;
>    - monthly and annual fees;
>    - minimum commitment;
>    - usage charges;
>    - personal versus commercial licensing;
>    - terms for future commercial expansion;
>    - storage and caching restrictions;
>    - any infrastructure or security requirements.
>
> Thank you for pointing me in the right direction.
>
> [Name]
> [Contact email]

---

## 3. Arctic Cat (current owner): parts catalog data or licensing

**Suggested route:** the Arctic Cat Contact Us or Customer Care page on
arcticcat.com. The site's terms (updated November 25, 2026) name Arctic Cat
Inc., Legal Affairs, 601 Brooks Avenue, Thief River Falls, MN 56701, and
link a Legal Contact Form. Those terms refer to "an authorized product or
data feed", so ask specifically about one. Ask who now owns and distributes the parts catalog
data after the 2025 sale.

> **Subject:** Inquiry: authorized access to Arctic Cat snowmobile parts
> catalog data for an owner maintenance app
>
> Hello,
>
> I'm developing a small web application that helps snowmobile owners
> track maintenance, repairs and their own spare-parts inventory. It is not
> a dealership and does not sell parts. It is currently [personal /
> non-commercial use], with possible commercial expansion later.
>
> Following Arctic Cat's 2025 ownership change, could you help me
> understand how to access parts information in an authorized way?
>
> 1. Who currently owns and distributes Arctic Cat snowmobile parts catalog
>    data (diagrams, part numbers, supersessions, fitment)? Is it Arctic
>    Cat directly, or a licensed provider such as Dealer Spike (ARI) or
>    SBS?
> 2. Will parts and catalog support continue for older Arctic Cat
>    snowmobiles? Which model years does the official catalog cover?
> 3. Does Arctic Cat offer an API, data feed or embeddable parts catalog
>    for third-party developers?
> 4. Is it acceptable for the app to show a plain link (opening in a new
>    tab) to the official Arctic Cat parts site, labelled as an external
>    site with no affiliation implied? Are there trademark or naming
>    guidelines?
> 5. If licensed data is available: may it be matched against an owner's
>    own inventory, and may owners select parts to add to their own
>    inventory, shopping list or repair notes?
> 6. Pricing and terms, specifically:
>    - setup fees;
>    - monthly and annual fees;
>    - minimum commitment;
>    - usage charges;
>    - personal versus commercial licensing;
>    - terms for future commercial expansion;
>    - storage and caching restrictions;
>    - any infrastructure or security requirements.
>
> Thank you,
> [Name]
> [Contact email]

---

## 3b. Other providers worth contacting

| Provider | What it offers | Coverage | Cost (public) | Concerns | Contact |
| --- | --- | --- | --- | --- | --- |
| **Snap-on Business Solutions: PMPro** | Dealer electronic parts catalog (EPC); data updated weekly "as provided by OEM". Sold "at the dealer level … single or multiple datasets" or funded by the OEM | Polaris (PMPro page); Arctic Cat/Textron and BRP (EPC page) | Not published | No API or embed found; it is a lookup application for dealers. Ask whether a data licence or a single-user non-dealer seat exists | sbs.snapon.com (PMPro and EPC pages) |
| **Zapscript: PowerCatalog** | OEM parts catalog **via API** (access key for the paid period, plus a WordPress plugin); also sold as a **SQL database with images** | Snowmobiles: Polaris, Arctic Cat, Ski-Doo, Yamaha | **$210/month** rental (its own pages) | **Data source and OEM authorization are not stated.** If the data was scraped from OEM or dealer sites, using it could breach those sites' terms (see `docs/parts-fiche-plan.md`, section 2). Ask for written confirmation of the licence chain before any purchase | zapscript.net (contact form) |
| **Polaris / Arctic Cat directly** | Drafts 2 and 3 above. Polaris gives catalog (fiche) data to its dealers' software partners (the Lightspeed DMS partner page cites "EPC Publishing") | n/a | n/a | They are likely to refer you to their licensed EPC partners. That is useful confirmation of who is authorized | See drafts 2 and 3 |

Not recommended:

- **Lightspeed, CDK and other DMS vendors:** full dealership systems.
- **Western Power Sports and Powersports Support:** aftermarket distributor
  data, not OEM fiche.
- **Scraper APIs** (for example Apify actors for retailer sites):
  unlicensed.

### Short inquiry for Zapscript (draft)

> **Subject:** PowerCatalog licensing question: snowmobile catalogs
>
> Hello,
>
> I'm evaluating PowerCatalog for a small, non-commercial snowmobile
> maintenance application (not a parts seller). Before any purchase, could
> you confirm:
>
> 1. Where the Polaris and Arctic Cat (and Ski-Doo and Yamaha) snowmobile
>    data comes from, and whether you hold a licence from the manufacturers
>    or an authorized distributor to redistribute it. Can you provide
>    written confirmation?
> 2. Model-year coverage for each brand, including older models.
> 3. Whether the data includes diagrams with hotspot coordinates,
>    supersessions and fitment.
> 4. The terms of use: may data be matched against a user's own inventory,
>    may it be cached and for how long, and are personal and commercial
>    uses licensed differently?
> 5. Pricing: rental ($210/month as listed), purchase price of the SQL
>    database, setup fees, minimum term, usage limits and per-brand
>    pricing.
>
> Thank you,
> [Name]
> [Contact email]

---

## 4. Comparing the replies

When replies arrive, record each one against these points:

| Criterion | Acceptable threshold (for you to set) |
| --- | --- |
| Available to a non-dealer, personal-use app | Required |
| Arctic Cat and Polaris snowmobiles, years you own | Required |
| API (B1) or embed with part-number callback (B2) | At least one |
| Inventory matching and direct selection permitted | Required |
| Setup fee | [your limit] |
| Monthly or annual cost | [your limit] |
| Minimum term | [your limit] |
| Caching allowed, or live calls affordable | Required for B1 |
| Path to commercial licence | Nice to have |

Build effort for each option is in `docs/parts-fiche-plan.md`, section 6.
