# Drape — store listing package (prepared, not published)

**Status:** Drape is **not published** in any browser store. Everything needed for submission is in this folder and in `docs/drape-extension.zip` (Chromium) and `docs/drape-extension-firefox-amo.zip` (Firefox, AMO-ready). Neither build has been submitted yet. Publication and any account registration or fee are manual steps for the account owner.

| Store | Cost | Account | State |
| --- | --- | --- | --- |
| Chrome Web Store | One-time $5 developer registration fee | Google account + developer verification | Prepared, not submitted |
| Microsoft Edge Add-ons | Free | Microsoft Partner Center account + certification | Prepared, not submitted |
| Firefox AMO (addons.mozilla.org) | Free | Mozilla account | AMO-ready package, not submitted |

## Files

| File | Purpose |
| --- | --- |
| `../docs/drape-extension.zip` | Upload package for Chrome / Edge (Manifest V3, service worker, load unpacked) |
| `../docs/drape-extension-firefox.zip` | Firefox package (Manifest V3, event page, gecko id, load via `about:debugging`) |
| `../docs/drape-extension-firefox-amo.zip` | Firefox package for AMO upload (same build, manifest at zip root, data collection permissions declared); not submitted |
| `screenshot-1280x800.png` | Store screenshot (1280×800, derived from `docs/screenshot.png`) |
| `promo-440x280.png` | Small promo tile (440×280) |
| `icon-128.png` | Store icon (128×128) |
| `PRIVACY.md` | Privacy policy (same text as the repository root; live summary at `https://dolfijn004.github.io/drape/#privacy`) |
| `../docs/screenshot.png` | 16:9 screenshot used for the app submission (1600×900) |

The extension icons in the package are 16, 32, 48 and 128 px PNG files in `extension/icons/`.

## Listing text

**Name:** Drape — Try it on before you buy

**Short description (≤132 characters):**
> See any product photo on you before you buy. A virtual fitting room powered by Pollinations. No API keys.

**Category:** Shopping (Chrome Web Store / Microsoft Edge Add-ons; on AMO choose **Shopping** and, if a second category is required, **Appearance** or **Fashion**).

**Language:** English

**Detailed description:**

> Drape is a free fitting room in your browser. Right-click a product photo on any shop page, add one photo of yourself and an optional note — colour, size, occasion — and see the piece on you before you buy.
>
> HOW IT WORKS
> 1. On a shop page, right-click a product image and choose “Try this image on with Drape”. Or use “Pick a product image to try on with Drape” from the page menu to highlight and click an image. You can also upload a photo.
> 2. Upload one clear, front-facing photo of yourself. Drape resizes it in your browser, strips EXIF/GPS and keeps it on your device. Remove it with one click.
> 3. Press “Try it on”. Drape sends the two photos and your note to Pollinations image editing (model: FLUX.2 Klein 4B) and shows the result in your lookbook.
> 4. Not quite right? “Try again” uses a fresh seed for a new take. “Save image” downloads the result.
>
> SIGN IN AND COST
> Sign in with Pollinations Pay. You never paste a key; Drape keeps only the scoped key Pollinations issues, in this browser session. You approve it on Pollinations’ own consent screen, with the budget and expiry you choose, and every try-on is billed to your own Pollinations balance. One try-on costs $0.005 (flat price, read live from the Pollinations catalog). The default model is not paid-only, so the standard flow works on Quest credit. The price is shown on the button before you spend.
>
> PRIVACY
> Drape reads only the product image you pick. It has no access to the rest of the page, no analytics and no backend. Photos leave your browser only when you press “Try it on”, and only to Pollinations.
>
> OPEN SOURCE
> Source code, tests and a web demo of the same flow: https://github.com/Dolfijn004/drape

**Homepage URL:** https://dolfijn004.github.io/drape/

**Support URL:** https://github.com/Dolfijn004/drape/issues

**Privacy policy URL:** https://dolfijn004.github.io/drape/#privacy (full text in `PRIVACY.md`)

## Permissions justification

| Permission | Justification |
| --- | --- |
| `contextMenus` | Adds the two right-click actions to pick a product image. |
| `activeTab` | Temporary access to the page where the shopper invokes the menu, limited to reading the image they picked. |
| `scripting` | Injects the small image-reading function or the page picker into that page. |
| `storage` | Stores the session key in session storage (`browser.storage.session` in Firefox, `chrome.storage.session` in Chromium) and the shopper’s own photo in local storage. |
| Host permission `https://gen.pollinations.ai/*` | Sends the try-on request and reads the model catalog and price. |
| Host permission `https://enter.pollinations.ai/*` | Device-flow sign-in with Pollinations Pay. |

**Single purpose:** Pick a product image and the shopper’s photo, then generate and show a virtual try-on image.

**Remote code:** No. All code is bundled in the package; the extension does not load or execute remote scripts. CSP for extension pages: `script-src 'self'; object-src 'self'`.

## Data-use disclosures (Chrome Web Store user-data policy)

- **Data handled:** user-generated photos (the product image the shopper picks and the shopper’s own photo) and an optional free-text note. Authentication is handled by Pollinations; Drape never sees credentials.
- **Use:** solely to generate the try-on image the shopper requests. Not sold, not used for advertising, not used for creditworthiness or lending, not transferred to third parties other than Pollinations as the image-editing processor.
- **Storage:** the shopper’s photo in local storage until removed; the session key in session storage; results in memory only.
- **Certification:** the listing should declare that data is not sold, not used for purposes unrelated to the single purpose, and not used for creditworthiness.

## Firefox AMO submission (prepared, not submitted)

**Upload file:** `docs/drape-extension-firefox-amo.zip` (manifest at the zip root, v1.0.0). `addons-linter` reports 0 errors, 0 warnings and 0 notices.

**Manifest data collection answers** (`browser_specific_settings.gecko.data_collection_permissions`):

| AMO data type | Manifest value | Why |
| --- | --- | --- |
| Website content | `websiteContent` | The product image you pick on a shop page is sent to Pollinations image editing for the try-on. |
| Personally identifying information | `personallyIdentifyingInfo` | Your own photo (and optional note) are sent to Pollinations image editing for the try-on. |

Required: `personallyIdentifyingInfo`, `websiteContent`. Optional: none. Drape declares no other data types: no browsing activity, no cookies, no analytics, no authentication information (you sign in on Pollinations and Drape only keeps the scoped key Pollinations issues in session storage), no financial or payment information, no location, no technical and interaction data.

**AMO listing fields:**

- **Name:** Drape — Try it on before you buy
- **Summary (≤250 characters):** See any product photo on you before you buy. A virtual fitting room powered by Pollinations. No API keys.
- **Description:** use the detailed description above.
- **Screenshots:** upload `store/screenshot-1280x800.png` (1280×800, Mozilla's recommended size).
- **Icon:** the package already contains 16–128 px icons; `store/icon-128.png` is the same 128 px icon.
- **Category:** Shopping.
- **Homepage:** https://dolfijn004.github.io/drape/
- **Support site / email:** https://github.com/Dolfijn004/drape/issues
- **Privacy policy:** check “This add-on has a privacy policy” and use https://dolfijn004.github.io/drape/#privacy (full text in `PRIVACY.md`).
- **License:** MIT (source in https://github.com/Dolfijn004/drape).
- **Payment / purchases:** no paid features of Drape itself; try-ons use the user's own Pollinations balance ($0.005 per image, shown before spending). Disclose this in the reviewer notes.
- **Source code submission:** **No**. The package is plain, unminified JavaScript and CSS with no bundler, transpiler or generated code; the source is the add-on itself. The repository is public at https://github.com/Dolfijn004/drape.
- **Remote code:** No. All code and fonts are in the package; CSP is `script-src 'self'; object-src 'self'`. The extension calls only `https://gen.pollinations.ai/*` and `https://enter.pollinations.ai/*`.
- **Minimum Firefox:** 140 (desktop) / 142 (Android) for built-in data collection consent; gecko id `drape@dolfijn004.github.io`.

**Notes for reviewers (copy-paste):**

> Drape is a virtual try-on extension. Right-click a product image on a shop page (or use the page picker / upload) and press “Try it on”. It sends the picked product image, the user's own photo and an optional note to Pollinations image editing (`POST https://gen.pollinations.ai/v1/images/edits`, model `black-forest-labs/flux.2-klein-4b`) and shows the result.
>
> Sign-in uses Pollinations Pay's device flow on `enter.pollinations.ai`; no test account is built in and no API key is required to install. The sign-in flow can be tested without spending: click “Sign in with Pollinations” to see the device code dialog, then cancel. A real try-on costs $0.005 on the user's own Pollinations balance; reviewers do not need to run a paid try-on to inspect the code.
>
> Data sent: only the two chosen photos and the optional note, and only when the user presses “Try it on”. The photo is kept in local extension storage until the user presses “Remove my photo”; the scoped Pollinations key is kept in session storage. No analytics, no backend, no remote code. Source: https://github.com/Dolfijn004/drape

**Submission steps (manual):**

1. Sign in at https://addons.mozilla.org/developers/ with a Mozilla account.
2. Choose **Submit a New Add-on** → **On this site** (listed on AMO).
3. Upload `docs/drape-extension-firefox-amo.zip`. The validator should show no errors or warnings.
4. Choose **No** for source code submission (the add-on is unminified source).
5. On “Describe Add-on”, paste the name, summary and description, upload `store/screenshot-1280x800.png`, pick the category, support URL and privacy policy URL.
6. Add the reviewer notes above and state the Pollinations sign-in / cost behaviour.
7. Submit for review. AMO review is manual; publish after approval if the listing is not auto-published.

## Submission steps (manual)

### Chrome Web Store

1. Sign in to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) with the account owner’s Google account and pay the one-time $5 registration fee.
2. Create a new item and upload `docs/drape-extension.zip`.
3. Fill the Store listing tab with the text above, upload `store/screenshot-1280x800.png` (and optionally `store/promo-440x280.png`), and set the category and language.
4. Fill the Privacy tab: single purpose, the permission justifications above, the data-use disclosures and the privacy policy URL.
5. Submit for review. Once approved, publish manually.

### Microsoft Edge Add-ons

1. Sign in to [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) with the account owner’s Microsoft account (registration is free).
2. Create a new extension submission and upload `docs/drape-extension.zip`.
3. Paste the listing text, upload the assets and add the privacy policy URL.
4. Submit for certification. Once certified, publish manually.

### Firefox AMO

See the **Firefox AMO submission** section above: upload `docs/drape-extension-firefox-amo.zip`.
