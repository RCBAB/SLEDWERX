# Quick Part Number Lookup and Barcode/QR Scanning: research (draft, 2026-12-09)

Status: **research only.** No code, no database changes.

Scope: two features only:

1. Quick Part Number Lookup.
2. Barcode and QR scanning.

All other enhancements are deferred.

---

## 1. Summary and recommendation

1. **Build lookup first; scanning feeds it.**
   - One **Look up part number** box answers "do I have this, where, in
     what condition, and is it already ordered or needed?"
   - A scanned code, a handheld scanner and typing all end up in that same
     box. Scanning is only an input method, so the two features share one
     result screen and one set of actions.
2. **No database change is needed** for either feature.
   - The matching already exists: `find_part_matches` and `checkPartNumbers`.
   - A scanned code that is not a part number (such as a UPC) can be
     remembered by saving it as an **alternate number** on the inventory
     card. The next scan then finds it.
3. **Camera scanning is free and self-hosted.**
   - Use the browser's built-in `BarcodeDetector` where it exists (Chrome
     and Edge on Android, ChromeOS and macOS).
   - Elsewhere, use the open-source `barcode-detector` polyfill (ZXing-C++
     compiled to WebAssembly), which covers iPhone and iPad Safari, Firefox
     and Windows.
   - No API, no subscription, no server-side processing.
4. **Handheld USB and Bluetooth scanners work with no extra code.** They
   type the code like a keyboard and press Enter, so the lookup box handles
   them as long as it submits on Enter.
5. **OEM labels are the main uncertainty.**
   - No public Arctic Cat or Polaris specification for parts-bag barcodes
     was found.
   - Polaris's supplier manual uses Code 128 or Code 39 with data
     identifiers (for example `P` before the part number), but it covers
     deliveries to Polaris plants, not dealer parts bags.
   - Retail accessory packaging usually carries a **UPC**, which does not
     contain the part number.
   - **Recommendation:** before finalizing requirements, scan a few real
     Arctic Cat and Polaris parts bags with any phone barcode app, and note
     the format and decoded text (section 5).
6. **QR codes are most useful for your own labels.** A QR code on a bin,
   shelf or part card can open that SledWerx location or part directly with
   the phone's normal camera app, with no in-app scanner. This is an
   optional addition, also with no database change.

**Recurring cost: $0.** A handheld scanner is an optional one-time hardware
purchase, if wanted.

---

## 2. What SledWerx already does (Parts Inventory review)

| Capability | Where | Behaviour |
| --- | --- | --- |
| Stored numbers per card | `part_numbers` | Kinds: primary, alternate, oem, aftermarket, supersedes, superseded_by. Each has a `normalized` column that ignores case, spaces and hyphens, indexed per owner |
| Exact number match | `find_part_matches(p_numbers[])` (database function) | Matches the normalized query against **every** stored number of every kind (up to 100 at once). Returns the part, the matched number, its kind and the quantity on hand. Deleted parts are excluded. Row-level security limits it to the owner's own parts |
| Match grouped by card, with stock | `checkPartNumbers` / `matchingParts` (server action) | Groups matches by inventory card (condition groups via `variant_of`) and lists each condition's stock by location. Used today by the Quick Add and Detailed Entry duplicate warnings |
| Inventory search box | `filterParts` (in the browser) | Substring match on name and manufacturer, plus a **partial** normalized match on all stored numbers |
| Needed and ordered | `issue_parts_needed`, `shopping_items` | Each stores a `normalized_number`. Issue availability already matches by number |
| Parts Fiche | `src/lib/fiche/catalogs.ts` | External catalog links for Arctic Cat and Polaris |

**Current, alternate and superseded numbers:**

- A lookup of **any number stored on a card** (primary, alternate, OEM,
  aftermarket, or a superseded or replacement number) finds that card. This
  covers looking up an old number for a part stored under its new number,
  and the reverse, *provided the other number was entered on the card*.
- If two cards hold related numbers (card A has `X`; card B has `Y` with
  "supersedes X"), a lookup of `X` returns **both**. The lookup should say
  why each matched ("matched as: supersedes").
- **Limitations:**
  - There is no automatic supersession data (that would need the deferred
    OEM integration).
  - Chains are not followed beyond what is stored: X → Y → Z only works if
    the numbers are on the cards.
  - Normalization ignores only case, spaces and hyphens. Dots, slashes, a
    leading data identifier such as `P`, or leading zeros are not ignored.
    The lookup can try a few **candidate forms** of a scanned code (as
    scanned, then without such prefixes), so the database stays unchanged.
- **Who can use it:** the parts inventory belongs to its owner (row-level
  security on `owner_id`). Lookup and scanning would cover the signed-in
  user's own inventory, as everything in Parts does today.

---

## 3. Camera scanning: platforms, browsers and permissions

| Platform | Native `BarcodeDetector` | With the free polyfill | Notes |
| --- | --- | --- | --- |
| Android (Chrome, Edge) | Yes | Not needed | Best experience. Rear camera; torch control is usually available |
| iPhone / iPad (Safari, and Chrome on iOS, which uses Safari's engine) | No (disabled by default in Safari 17+) | **Yes** | Works over HTTPS. Permission is asked per page load or per launch of the home-screen app (see below) |
| macOS (Chrome, Edge) | Yes | Not needed | Webcams focus poorly on small 1D barcodes; QR works well |
| macOS Safari, Firefox (all) | No | Yes | |
| Windows (Chrome, Edge) | Not reliable | Yes | Same webcam focus caveat |

**Camera permission facts:**

- The camera works only on **HTTPS**, which production and preview already
  use, and only after a tap (the user opens the scanner).
- **iPhone and iPad home-screen app (SledWerx is installable, `display:
  standalone`):** reports show iOS asking for camera permission again on
  each launch, and sometimes after navigation. It cannot be remembered by
  the app. Keeping the scanner as an overlay on the same page (not a
  separate page) avoids repeated prompts within a session. **To verify on a
  current iPhone.**
- **If permission is denied or no camera exists:** show a clear message,
  plus two fallbacks that always work:
  - **Take a photo** (`<input type="file" accept="image/*"
    capture="environment">`), which opens the normal camera and decodes the
    still image;
  - typing the number.
- **Privacy:** frames are decoded on the device. Nothing is uploaded or
  stored, and the camera is released when the scanner closes.

**Practical limits:**

- Small or curved 1D barcodes on bags need good light and a steady hand.
  Torch control helps on Android, but iOS Safari has no torch control.
- Damaged or glossy labels may fail. Typing remains available.
- Restricting the scanner to the expected formats (Code 128, Code 39,
  UPC/EAN, QR, Data Matrix) improves speed and accuracy.

---

## 4. Handheld USB and Bluetooth scanners

- Most scanners act as a **keyboard (HID)**. They type the decoded text into
  whatever field has focus, then send **Enter**.
- **Desktop and Android:** works with any text field that submits on Enter.
  No pairing code or driver is needed.
- **iPhone and iPad (Bluetooth):**
  - It works, but while a Bluetooth keyboard is connected iOS hides the
    on-screen keyboard. Some scanners (for example Zebra) have an "Apple iOS
    virtual keyboard toggle" setting.
  - USB scanners on an iPad with USB-C also act as keyboards.
- **Design implications:**
  - The lookup box gets **focus automatically** when it opens.
  - It **submits on Enter**.
  - It ignores stray control characters some scanners add.
  - After each lookup it clears and refocuses, so you can scan the next
    item.
- **Cost:** optional, a one-time purchase (basic USB 1D/2D scanners are
  inexpensive; prices not researched in detail). No software licence is
  needed.

---

## 5. OEM barcodes (Arctic Cat and Polaris)

| Question | Finding | Confidence |
| --- | --- | --- |
| Symbology on parts packaging | No public Arctic Cat or Polaris parts-bag labelling spec was found. Polaris's **supplier delivery manual** (for parts shipped to Polaris plants) requires Code 128 (preferred) or Code 39, each barcode starting with a data identifier: `P` = part number, `Q` = quantity, `K` = purchase order and others. Polaris says parts and accessories (PG&A) packaging follows a separate document, which was not found | Low |
| Part number formats | **Polaris:** usually 7 digits, sometimes with a suffix (for example a colour code). **Arctic Cat:** `NNNN-NNN` (for example `8639-185`) | Medium (seen in parts listings) |
| Does the barcode contain the part number? | **Likely, but unconfirmed, for dealer parts-bag labels.** OEM bag labels commonly print the part number as a barcode, sometimes with a prefix such as `P`. **No for UPC/EAN** codes on retail accessory packaging: a UPC is a product code that needs a lookup table. Retailers list UPCs for Arctic Cat parts (for example `884646980915` for `8639-185`), but SledWerx has no free source to map UPCs to part numbers | Medium (UPC); low (bag labels) |
| Additional lookup data needed? | For part-number barcodes: no, the existing match works, after stripping a prefix if one is present. For UPCs: yes, and the free answer is **"remember this barcode"**. The first time, you choose the card; the UPC is saved on it as an alternate number; every later scan matches directly | |

**Recommended check before writing requirements (10 minutes, no cost):**

1. Scan 3 to 5 real Arctic Cat and Polaris parts bags or boxes with any free
   phone barcode app.
2. Note the symbology (Code 128, Code 39, UPC and so on), the exact decoded
   text, and whether it equals the printed part number.

This settles which candidate forms the lookup should try.

---

## 6. How lookup and scanning work together (proposed flow)

```
[Look up]  type / paste / handheld scanner (Enter)  ─┐
[Scan]     camera (live) or Take photo  ─────────────┤→ candidate numbers → checkPartNumbers
[QR]       own SledWerx label  → opens the part or location page directly (no lookup)
```

**Entry points:**

- A **Look up** button on the Parts page, with a scan icon inside the box.
- The same box inside Quick Add, Add to Shopping List and Parts Needed, so
  a scan fills the number field there.

**Result: found in inventory**

- The card name and the number it matched, with how it matched (primary,
  alternate, supersedes and so on).
- Each condition's on-hand quantity, with **locations**.
- Whether it is **already on the shopping list** or **needed for an open
  issue**.
- Actions:
  - Open part;
  - Add stock;
  - Use / remove stock;
  - Add to Shopping List;
  - Copy number.
- If several cards match (for example via supersession), they are listed
  together with the reason each matched.

**Result: not in inventory**

- "Not in your inventory", plus the number as scanned (editable, in case it
  needs a fix).
- Actions:
  - **Add to inventory** (Quick Add, number pre-filled);
  - **Add to Shopping List**;
  - **Add to an issue's Parts Needed**;
  - **Copy**;
  - **Open Parts Fiche** (the external catalog);
  - **Save this barcode to an existing part**, for UPCs and other
    non-part-number codes: pick the card, and it is saved as an alternate
    number.

**Bulk "receive" mode (optional):** scan several items in a row. Each scan
shows a one-line result and adds to a session list, which suits stocking a
shelf with a handheld scanner.

---

## 7. QR code options (optional)

| Option | What it does | Database change | Effort |
| --- | --- | --- | --- |
| **Printable QR labels** for locations (bins and shelves) and parts | The QR holds the SledWerx link (for example `…/garage/parts/<id>`). Scanning with the phone's normal camera opens it; sign-in and security still apply. Generated in the browser with a free library (for example `qrcode`, MIT licence) and printed from a print-friendly page | None | 2–3 days |
| In-app QR scanning | The same scanner recognizes SledWerx QR links and opens them; other QR text goes to lookup | None | Included with the scanner |
| QR containing a part number | Any QR whose text is a part number works through lookup | None | Included |

The link holds only the record ID. No inventory details are visible without
signing in.

---

## 8. Free libraries

| Library | Licence | Status | Use |
| --- | --- | --- | --- |
| Native `BarcodeDetector` | Browser built-in | Chromium on Android, ChromeOS, macOS | First choice when present |
| **`barcode-detector`** (polyfill) using **`zxing-wasm`** (ZXing-C++) | MIT / Apache-2.0 | **Actively maintained** (releases in late 2026) | **Recommended** fallback: the same API as native, so one code path. Supports 1D (Code 128/39/93, EAN/UPC, ITF, Codabar) and 2D (QR, Data Matrix, PDF417, Aztec) |
| `@zxing/browser` (ZXing JS) | Apache-2.0 | Maintenance mode, patches only | Not recommended for new work |
| `html5-qrcode` | Apache-2.0 | No release since 2023; unmaintained | Not recommended |
| QuaggaJS / Quagga2 | MIT | 1D only | Not needed |
| Scandit, Dynamsoft, STRICH and similar | Commercial | Paid | **Excluded** (paid) |
| `qrcode` (label generation) | MIT | Mature | For printable QR labels (optional) |

**Self-hosting:**

- By default the polyfill downloads its WebAssembly file from a public CDN
  (jsDelivr).
- For privacy and reliability, SledWerx should serve that file itself from
  its own domain, with the `application/wasm` content type.
- It should load **only when the scanner opens**, so other pages stay as
  fast as they are now. The download is roughly a megabyte; to be measured.
- There is no Content-Security-Policy header today, so nothing blocks
  WebAssembly.

---

## 9. Database changes

**None are required.** Optional ones for discussion:

| Option | Why | Notes |
| --- | --- | --- |
| Add a `barcode` kind to `part_numbers` (needs a migration, because the allowed kinds are fixed in the database) | Shows remembered UPCs as "Barcode" rather than "Alternate number", and lets the lookup treat them separately | Not necessary: an alternate number with the note "Barcode (UPC)" works today |
| Wider normalization (ignore dots and slashes) | Better matching of manually typed numbers | `normalized` is a stored generated column, so changing it means a migration and recomputation. The lookup trying candidate forms in the app avoids this |

---

## 10. Effort and cost

| Piece | Effort | Notes |
| --- | --- | --- |
| **Quick Part Number Lookup** (box, results, found and not-found actions, shopping list and Parts Needed status, handheld scanner support) | **2–3 days** | Reuses `checkPartNumbers` and the existing Quick Add, Shopping List and Parts Needed forms |
| **Camera scanning** (scanner overlay, native or polyfill, self-hosted WebAssembly, format restriction, torch where available, permission errors, Take photo fallback, candidate parsing) | **3–4 days** | Unit tests for parsing. Browser tests drive lookup with injected scan results. Real-device testing on iPhone and Android by you |
| **Remember this barcode** (save to an existing card) | 0.5–1 day | No migration |
| **Scan inside Quick Add, Shopping List and Parts Needed** | 1 day | Same component |
| **Printable QR labels** (optional) | 2–3 days | Locations and parts |
| Bulk receive mode (optional) | 1–2 days | |
| **Total, core** (lookup, scanning, remember, in-form scanning) | **about 7–9 days** | |
| **Recurring cost** | **$0** | No API, subscription, server or storage growth |
| Ongoing maintenance | About 1 hour a quarter | Library updates; re-test when iOS or Chrome change camera behaviour |

---

## 11. Technical limitations (summary)

- There is no OEM data behind lookups: results come only from what you
  have entered or remembered. Supersessions are only those you entered.
- UPCs need a one-time "remember" per product. There is no free public
  UPC-to-OEM-part-number source.
- iPhone home-screen app: the camera permission prompt may reappear on
  each launch. iOS Safari has no torch control.
- Laptop and desktop webcams are poor at small 1D barcodes. Use a phone or
  a handheld scanner.
- Bluetooth scanners on iOS hide the on-screen keyboard while connected.
- Scanning needs a signed-in session and works on your own inventory only,
  as Parts does today.
- Offline scanning is not in scope: lookup needs the server.

---

## 12. Decisions needed before final requirements

1. Confirm the scope: lookup and camera scanning, plus "remember this
   barcode"? Include printable QR labels now or later? Bulk receive mode?
2. Where Look up appears:
   - Parts page only;
   - or also a shortcut on the sled page or Garage Board;
   - or the main navigation (which already has five items on phones).
3. After a scan that **matches**: show the result and wait (recommended),
   or jump straight to the part?
4. Should scanning also be available inside Quick Add, Shopping List and
   Parts Needed in the first version?
5. Run the 10-minute label check from section 5 and share the results.
6. Do you plan to use a handheld scanner? If so, which platform (desktop,
   iPad, Android)?

---

## Sources

- [caniuse: BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector)
- [WICG Shape Detection API](https://wicg.github.io/shape-detection-api/)
- [Open-source JavaScript barcode scanner libraries compared (2026)](https://strich.io/blog/posts/open-source-javascript-barcode-scanners/)
- [barcode-detector (npm)](https://npmx.dev/package/barcode-detector)
- [Sec-ant/barcode-detector: zxing-wasm update](https://github.com/Sec-ant/barcode-detector/pull/306)
- [Home Assistant: QR scanner fallback without native BarcodeDetector](https://github.com/home-assistant/frontend/pull/55111)
- [Scandit: why iOS keeps asking for camera permissions](https://support.scandit.com/hc/en-us/articles/360008443011-Why-does-iOS-keep-asking-for-camera-permissions)
- [WebKit bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884)
- [Apple developer forums: repeated camera prompts](https://developer.apple.com/forums/thread/788518)
- [Zebra: Apple iOS virtual keyboard toggle](https://docs.zebra.com/us/en/scanners/general/ds4-series/ds4678-prg/radio-communications/hid-host-parameters/apple-ios-virtual-keyboard-toggle.html)
- [Shopify community: Bluetooth scanner suffix settings](https://community.shopify.com/t/new-bluetooth-scanner-barcode-not-recognized/568524)
- [Polaris Supplier Delivery Manual (Scribd)](https://www.scribd.com/document/795317328/Polaris-Supplier-Delivery-Manual-Final)
- [Arctic Cat 8639-185 listing (UPC example)](https://www.amazon.com/Arctic-Cat-Handlebar-07-20-8639-185/dp/B07RF9XX6D)
- [GS1-128 / Code 128](https://en.wikipedia.org/wiki/Code_128)
