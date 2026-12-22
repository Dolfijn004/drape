# Drape — store listing package (prepared, not published)

**Status:** Drape is **not published** in any browser store. Everything needed for submission is in this folder and in `docs/drape-extension.zip` (Chromium). A Firefox build is prepared in `docs/drape-extension-firefox.zip`; it is not submitted to AMO and Jason loads it as a temporary add-on. Publication and any account registration or fee are manual steps for the account owner.

| Store | Cost | Account | State |
| --- | --- | --- | --- |
| Chrome Web Store | One-time $5 developer registration fee | Google account + developer verification | Prepared, not submitted |
| Microsoft Edge Add-ons | Free | Microsoft Partner Center account + certification | Prepared, not submitted |

## Files

| File | Purpose |
| --- | --- |
| `../docs/drape-extension.zip` | Upload package for Chrome / Edge (Manifest V3, service worker, load unpacked) |
| `../docs/drape-extension-firefox.zip` | Firefox package (Manifest V3, event page, gecko id, load via `about:debugging`); not submitted to AMO |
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

**Category:** Shopping (Chrome Web Store / Microsoft Edge Add-ons; choose the closest shopping or lifestyle category if the store differs).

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
