# Drape — Try it on before you buy

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

Drape is a free extension (Manifest V3) for Chromium and Firefox that turns a product photo on any shop page into a virtual try-on on your own photo. Right-click a product image, add one photo of yourself and an optional note, sign in with Pollinations Pay, and see the piece on you before you buy.

- **Live page, web demo and downloads:** <https://dolfijn004.github.io/drape/>
- **Source:** <https://github.com/Dolfijn004/drape>
- **Chromium zip (Chrome, Edge, Brave, Arc):** [`docs/drape-extension.zip`](docs/drape-extension.zip) (v1.0.0, load unpacked)
- **Firefox zip:** [`docs/drape-extension-firefox.zip`](docs/drape-extension-firefox.zip) (v1.0.0, manifest at zip root, load as temporary add-on)
- **Firefox AMO submission zip:** [`docs/drape-extension-firefox-amo.zip`](docs/drape-extension-firefox-amo.zip) (v1.0.0, same Firefox build, ready to upload to addons.mozilla.org)
- **Model:** `black-forest-labs/flux.2-klein-4b` via `POST https://gen.pollinations.ai/v1/images/edits`
- **Built for:** Pollinations community quest [#23943](https://github.com/pollinations/pollinations/issues/23943)

![Drape web demo with a finished try-on](docs/screenshot.png)

## What it does

1. **Pick the piece.** On a shop page, right-click a product image and choose **“Try this image on with Drape”**. If a shop protects its images, choose **“Pick a product image to try on with Drape”** from the page menu to highlight and click an image, or upload a photo in Drape.
2. **Add yourself.** Upload one clear, front-facing photo (JPG, PNG or WebP) and optionally add a note: colour, size, occasion.
3. **Sign in with Pollinations Pay.** You never paste or create an API key; Drape keeps only the scoped key Pollinations Pay issues, in session storage. The extension uses the device flow that Pollinations documents for extensions; the web demo uses the OAuth authorization-code flow with PKCE.
4. **Try it on.** One request to Pollinations image editing returns one image. Retry uses a fresh seed for a new take; save downloads the result.

The complete default path runs on **Quest credit**: Drape uses only a model whose live catalog entry has `paid_only: false`. Paid-only models are not used.

## Install

Drape is not in a browser store yet. Both zips are complete builds from the same `extension/` sources; the Firefox manifest is generated from `extension/manifest.json` plus the small `extension/manifest.firefox.json` overlay. Pick the build for your browser.

### Chrome, Edge, Brave or Arc (Load unpacked)

1. Download [`drape-extension.zip`](https://dolfijn004.github.io/drape/drape-extension.zip) and unzip it. You get a folder named `drape-extension` with `manifest.json` inside.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the unzipped `drape-extension` folder. Drape opens its fitting room and is ready in the toolbar.
5. On a shop page, right-click a product image and choose **“Try this image on with Drape”**. Add your photo, sign in with Pollinations, press **Try it on**.

### Firefox

1. Download [`drape-extension-firefox.zip`](https://dolfijn004.github.io/drape/drape-extension-firefox.zip) (or unzip it if you prefer a folder).
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on…** and choose the downloaded `drape-extension-firefox.zip` itself (or `manifest.json` inside the unzipped folder). Drape opens its fitting room and is ready in the toolbar.
4. On a shop page, right-click a product image and choose **“Try this image on with Drape”**. Add your photo, sign in with Pollinations, press **Try it on**.

Firefox removes a temporary add-on when it closes. Load it again after a restart. Drape is not listed on addons.mozilla.org (AMO) yet and has no signed XPI; a permanent Firefox install needs AMO signing or a Developer Edition / Nightly profile with `xpinstall.signatures.required` turned off. The Firefox build needs Firefox 140 or newer. To submit to AMO, upload [`drape-extension-firefox-amo.zip`](docs/drape-extension-firefox-amo.zip); the listing copy and steps are in [`store/LISTING.md`](store/LISTING.md).

No build step is needed to install. To try the same flow without installing, use the [web demo](https://dolfijn004.github.io/drape/#demo).

## How it works

| Part | Choice |
| --- | --- |
| Extension | Manifest V3, plain ES modules, no bundler, no remote code |
| One codebase, two builds | `extension/` is shared; Chromium uses `manifest.json` (service worker), Firefox overlays `extension/manifest.firefox.json` (event page, gecko id, Firefox 140+, data collection permissions) |
| API access | `const api = globalThis.browser ?? globalThis.chrome` so the same promise-based calls run in both browsers |
| Permissions | `contextMenus`, `activeTab`, `scripting`, `storage` |
| Host access | `https://gen.pollinations.ai/*` and `https://enter.pollinations.ai/*` only |
| CSP (extension pages) | `script-src 'self'; object-src 'self'` |
| Backend | Pollinations only. No Drape server, no analytics, no database |
| Companion page | Static site in `docs/` on GitHub Pages (demo, install, privacy) |

### Sign-in in an extension

Pollinations Pay accepts only `https://` and loopback redirect URIs, so a `chrome-extension://` URL cannot be an OAuth callback. Drape therefore uses the official **device flow**:

1. The extension page calls `POST https://enter.pollinations.ai/api/device/code` and shows the short user code.
2. **Open Pollinations** opens the approval page in a tab. You sign in, check the budget and expiry, and approve.
3. The page polls `POST https://enter.pollinations.ai/api/device/token` until a scoped key is issued. The key lives only in the browser’s session storage (`browser.storage.session` in Firefox, `chrome.storage.session` in Chromium) and disappears when the browser closes.

The web demo on GitHub Pages is a regular HTTPS origin, so it uses `/authorize` with an authorization code and PKCE. The verifier, the returned code exchange and the temporary scoped key stay in that tab’s `sessionStorage`.

### The try-on request

```http
POST https://gen.pollinations.ai/v1/images/edits
Authorization: Bearer <your approved key>
Content-Type: application/json

{
  "model": "black-forest-labs/flux.2-klein-4b",
  "image": [
    { "image_url": "data:image/jpeg;base64,<product photo>" },
    { "image_url": "data:image/jpeg;base64,<your photo>" }
  ],
  "prompt": "virtual try-on … <your note>",
  "size": "1024x1024",
  "seed": 123456789,
  "response_format": "b64_json"
}
```

Photos are resized in the browser to at most 1024 px and re-encoded as JPEG before they are stored or sent, which also strips EXIF/GPS. The model choice comes from the live catalog: `GET /v1/models/black-forest-labs/flux.2-klein-4b` returns `paid_only: false`, `input_modalities: ["text", "image"]`, `/v1/images/edits` support, 10 reference images and a flat price of **$0.005 per image**. The extension and demo read that price on load and fall back to the bundled estimate if the catalog is unreachable.

### Picking an image without reading the page

- The image context menu injects a small function through `api.scripting.executeScript` into the current tab (`activeTab`). It finds only the image you right-clicked.
- If the browser blocks canvas access for a cross-origin image, the background (service worker in Chromium, event page in Firefox) takes a viewport screenshot with `api.tabs.captureVisibleTab` (allowed by `activeTab`) and stores its rectangle; the app crops exactly that rectangle.
- The page picker injects `picker.js`, which only overlays a crosshair on images under the pointer and returns the one you click.
- Drape has no `<all_urls>` host access, no `tabs` permission, no cookies and no web-accessible resources.

## Cost

| | |
| --- | --- |
| Model | `black-forest-labs/flux.2-klein-4b` (FLUX.2 Klein 4B) |
| Price | **$0.005** per try-on, flat, on your own Pollinations balance |
| Quest credit | Works: the model is not paid-only (`paid_only: false`) |
| Where it is shown | On the try-on and retry buttons, in the estimate row, and on the landing page |
| Who charges | Pollinations, on the consent screen and dashboard you approve |

Every generation and every retry is one image. If your balance or key budget is too low, Pollinations answers 402 and Drape explains it instead of generating. Price is fetched live from the model catalog (`pricing.completionImageTokens`, flat rate).

## Privacy and local data

- **Reads** only the image you choose. Nothing else on the page is read.
- **Sends** the two chosen photos and your optional note to `gen.pollinations.ai` only when you press **Try it on**.
- **Stores** in the extension:
  - Session storage (`browser.storage.session` in Firefox, `chrome.storage.session` in Chromium) → `drape.token` (your scoped Pollinations key, survives tab reloads, cleared when the browser closes), `pending` (the picked product image until the app consumes it), `appTabId` (which tab shows the fitting room).
  - Local storage (`storage.local`) → `drape.personPhoto` (your resized photo, so you do not upload it twice). **Remove my photo** deletes it.
- **Never** writes tokens to `localStorage`. The web demo keeps its token and a temporary draft only in `sessionStorage`; the draft is removed as soon as the page restores it after sign-in.
- **No** analytics, ads, telemetry or third parties. Pollinations is the only backend.
- **Firefox data collection permissions** (`browser_specific_settings.gecko.data_collection_permissions`): `required: ["personallyIdentifyingInfo", "websiteContent"]`. Your photo and the picked product image leave the browser only for the try-on request to Pollinations; the optional note is part of that request. Drape declares no other categories.

Full text: [PRIVACY.md](PRIVACY.md).

## Tests and checks

```sh
npm test          # unit + packaging + manifest (Chromium + Firefox) + README/store checks (no network)
npm run build     # sync docs/app modules; build docs/drape-extension.zip, docs/drape-extension-firefox.zip and docs/drape-extension-firefox-amo.zip
npm run check     # build + npm test
npm run test:live # live Pollinations catalog, device-code and OAuth checks, $0.00 spent
```

- `tests/pollinations.test.mjs` — request building, cost parsing, error mapping (400/401/402/403/413/422/429/5xx, network, empty image, malformed base64), retry-after, device flow (pending, slow_down, access_denied, expired, abort), OAuth PKCE, state checks, device-flow prompts, and the `fitDimensions` helper (the DOM crop helper is covered by the browser check).
- `tests/manifest.test.mjs` — MV3 manifest, least-privilege permissions, CSP, icon sizes, no inline scripts or remote code, no secrets or keys, storage rules, both zip contents (Chromium service worker and Firefox event page + gecko id), the `browser`/`chrome` API shim, live page contents, badge, screenshot dimensions, store package.
- `tests/live.test.mjs` — real requests to Pollinations with no key: model metadata, catalog listing, device-code issuance, pending device poll, OAuth authorize page, OAuth discovery. It never generates an image.
- During development the extension was also loaded unpacked in Chromium (Playwright) and driven with mocked Pollinations endpoints: device flow dialog and polling, uploads, pending hand-off, crop fallback, generate/retry/save, 429 with retry countdown, 422 refusal and recovery, reload persistence, Remove my photo and Disconnect. The web demo was checked the same way on desktop (1600×900) and mobile (390×844) including 401/402/422/429/empty-image handling and the OAuth redirect round trip.
- Firefox build: `addons-linter` reports **0 errors, 0 warnings and 0 notices** for both `docs/drape-extension-firefox.zip` and `docs/drape-extension-firefox-amo.zip` (including the data collection permissions and the Firefox 140 / Android 142 minimum versions). The zip was installed as a temporary add-on in real Firefox ESR 153 (headless, Selenium with WebDriver BiDi): the background event page opened the app tab on install, `tabs.getCurrent`, `storage.session`/`storage.local`, the live model fetch from the extension origin, uploads and reload persistence, background-to-app pending hand-off, the device-flow dialog with cancel, and **Remove my photo** all passed (20/20 checks).

A real signed-in try-on against Pollinations was done in Firefox with a real account, using the extension loaded as a temporary add-on, and it worked. **Not tested locally:** native context-menu clicks, the in-page picker click and `captureVisibleTab` because a real menu gesture cannot be driven in headless browsers; and Firefox's temporary add-on over a full browser restart. These are manual checks listed below.

## Store status

Drape is **not published** in any browser store. The complete listing package is prepared in [`store/`](store/):

- Firefox AMO: upload [`docs/drape-extension-firefox-amo.zip`](docs/drape-extension-firefox-amo.zip); listing text, data collection answers, screenshot and reviewer notes are in `store/LISTING.md`. Not submitted yet.

- `store/LISTING.md` — listing copy, permissions justifications, data disclosures, submission steps
- `store/screenshot-1280x800.png` — store screenshot
- `store/promo-440x280.png` — small promo tile
- `store/icon-128.png` — store icon
- `store/PRIVACY.md` — privacy policy copy

Publishing needs a developer account: the Chrome Web Store charges a one-time $5 registration fee, Microsoft Edge Add-ons is free but needs a Partner Center account and certification, and AMO (addons.mozilla.org) is free with a Mozilla account. All are manual steps for the account owner.

## Manual checks for a real account

1. Load the extension (Chromium: **Load unpacked**; Firefox: **Load Temporary Add-on…** on `about:debugging#/runtime/this-firefox`), click **Sign in with Pollinations**, approve on `enter.pollinations.ai/device`, choose a small budget, and confirm the chip changes to **Signed in**.
2. On a shop page, right-click a product image → **Try this image on with Drape**, add your photo and press **Try it on** once. Expected spend: **$0.005**. Confirm the result appears in **The lookbook** and that **Try again** gives a different take.
3. Optional: try the page picker from the page’s right-click menu and **Save image**.
4. Store publication (optional): register a Chrome Web Store developer account ($5 one-time) or a Microsoft Partner Center account (free), then upload `docs/drape-extension.zip` with the copy and assets from `store/`. For Firefox, sign in to AMO and upload `docs/drape-extension-firefox-amo.zip`; use the AMO section in `store/LISTING.md`. AMO submission is not done yet.

## Repository layout

```text
extension/            Shared extension sources (manifest.json, manifest.firefox.json, background.js, picker.js, app.*, lib/, icons/, fonts/)
docs/                 GitHub Pages site: landing page, web demo, both zip downloads, screenshot, samples, assets
store/                Prepared store listing, screenshot, promo tile, icon, privacy policy
tests/                Unit, packaging and live checks (node --test)
scripts/build.mjs     Syncs shared modules into docs/app and builds docs/drape-extension.zip, docs/drape-extension-firefox.zip and docs/drape-extension-firefox-amo.zip
PRIVACY.md            Privacy policy
```

## Credits and license

Built for Pollinations quest [#23943](https://github.com/pollinations/pollinations/issues/23943). Image editing and sign-in by [Pollinations](https://pollinations.ai/?ref=badge); the badge above links to pollinations.ai. Display font: [Fraunces](https://fonts.google.com/specimen/Fraunces) (SIL Open Font License, bundled with its license text). Code and sample images: MIT, see [LICENSE](LICENSE).
