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
| Older sleds | **Polaris:** official catalog has zoomable assembly diagrams, and notes that "some older parts displayed … are no longer available". A Polaris help article limits one assembly-diagram lookup to 2025+ models. **Arctic Cat:** official shop (shop.arcticcat.com) sells snowmobile replacement and service parts by SKU. Its diagram lookup and earliest year are not confirmed. A free archive (BLW) covers Arctic Cat 1970–2018 but has no licence for reuse. | Low: must ask |
| API or embeddable catalog | **DataSmart:** API feed (diagrams, numbers, supersessions, fitment, images). An embeddable dealer-site catalog widget also appears to exist in Dealer Spike's eCatalog line; its name, terms and availability to non-dealers are not confirmed. **Polaris and Arctic Cat:** no public API or embed found. | Medium (DataSmart API); low (embed) |
| Inventory matching and direct parts selection permitted | Not stated publicly by any vendor. | Unknown: must ask |
| Arctic Cat ownership | Textron paused production in January 2025 and sold the business to an investor group in April 2025. The current parts-data owner and distributor is unconfirmed. | Medium |

---

## 1. Dealer Spike (formerly ARI): DataSmart and any embeddable catalog

**Suggested route:** the contact or sales form on dealerspike.com (DataSmart
product page), or the phone number listed on ARI's DataSmart page. Ask for
the OEM data / eCatalog team.

> **Subject:** DataSmart licensing inquiry: low-volume, non-dealer use
> (Arctic Cat and Polaris snowmobiles)
>
> Hello,
>
> I'm evaluating DataSmart, or an embeddable Dealer Spike parts catalog, for
> a small web application that helps snowmobile owners track maintenance,
> parts inventory and repairs. It is not a dealership and does not sell
> parts. It is currently [personal / non-commercial use by a single
> owner], with possible commercial expansion later.
>
> Could you please answer the following:
>
> **Eligibility and products**
> 1. Is DataSmart, or another Dealer Spike product, available to a
>    non-dealer software developer? Do you offer personal-use, developer,
>    hobbyist, startup or low-volume pricing?
> 2. Is DataSmart delivered as an API? If so, could you share the
>    documentation or a sample, the authentication method and rate limits?
> 3. Do you offer an embeddable, licensed parts catalog (a widget or
>    iframe) as an alternative to the API? What can the host application
>    receive from it (for example the selected part number, quantity and
>    model) through a callback or event?
>
> **Coverage**
> 4. Are **Arctic Cat** snowmobile catalogs currently supported, including
>    after the 2025 ownership change? Which model years are covered, and
>    how far back do older models go?
> 5. Are **Polaris** snowmobile catalogs currently supported? Which model
>    years, and how far back?
> 6. Is the following included for each: exploded assembly diagrams with
>    hotspot coordinates, part numbers and descriptions, superseded and
>    replacement numbers, year/make/model fitment ("where used"), and
>    images? Can BRP (Ski-Doo) and Yamaha snowmobiles be added later, and
>    at what cost?
>
> **Permitted use**
> 7. May the licensed data be matched against the user's own parts
>    inventory (for example, showing "you have 2 on the shelf" next to an
>    OEM part)?
> 8. May users select parts directly from a diagram to add them to their
>    own inventory, shopping list or repair notes, without a purchase
>    through a dealer cart?
> 9. May part numbers be shown to, copied by and saved by end users in
>    their own records?
> 10. What are the restrictions on storing or caching data (diagrams, part
>     records, fitment)? What retention period and refresh requirements
>     apply? May images be served from your CDN?
>
> **Pricing** (specific figures, please)
> 11. Initial setup or onboarding fees.
> 12. Monthly and annual subscription prices, and any annual discount.
> 13. Minimum contract term and commitment.
> 14. API usage charges (per call, tiers, overage).
> 15. Per-manufacturer licensing fees: Arctic Cat, Polaris, and later BRP
>     and Yamaha.
> 16. Personal-use versus commercial-use licensing, and the price
>     difference.
> 17. Terms and pricing if the application later becomes commercial (for
>     example multiple users or paid subscriptions).
> 18. Any additional infrastructure requirements on my side (hosting,
>     security reviews, IP allow-listing, a minimum technical setup).
>
> Could you also send your standard licence agreement or data terms for
> review? I'm not ready to purchase yet; I'm comparing options.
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

**Suggested route:** Arctic Cat owner or customer support, via arcticcat.com
or shop.arcticcat.com. Ask who now owns and distributes the parts catalog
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
