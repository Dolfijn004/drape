# Drape — Privacy Policy

Last updated: 22 December 2026

Drape is a browser extension for Chromium and Firefox and a static web demo ("Drape", "we") that lets you see a product on your own photo before you buy. It is built on Pollinations for image editing and sign-in. This policy explains what Drape handles and where it goes.

## Short version

- Drape reads **only the product image you choose**. It does not read or collect the rest of the page.
- Photos leave your browser **only when you press “Try it on”**, and they go only to Pollinations.
- Drape has **no backend, no accounts of its own, no analytics, no ads and no tracking**.
- Drape never asks you to paste an API key and never stores one in the code.

## What Drape processes

| Data | Why | Where it stays |
| --- | --- | --- |
| Product image you pick or upload | Sent as one of the two inputs for the try-on | Extension: session storage (`browser.storage.session` in Firefox, `chrome.storage.session` in Chromium; key `pending`) until the fitting room consumes it, then memory only. Web demo: `sessionStorage` draft across sign-in, then memory only. |
| Your photo | Sent as the other input for the try-on, and kept so you do not have to upload it again | Extension: local storage (`browser.storage.local` in Firefox, `chrome.storage.local` in Chromium; key `drape.personPhoto`). **Remove my photo** deletes it. Web demo: `sessionStorage` draft across sign-in, then memory only. |
| Optional note (colour, size, occasion) | Added to the try-on prompt | Memory only; held in the tab’s `sessionStorage` draft while the web demo redirects for sign-in. |
| Sign-in key issued by Pollinations | Authorises your try-on request and bills your own Pollinations balance | Extension: session storage (`browser.storage.session` in Firefox, `chrome.storage.session` in Chromium; key `drape.token`), cleared when the browser closes. Web demo: `sessionStorage` for the tab. Never written to `localStorage`. |
| Try-on result | Shown to you; saved only if you press **Save image** | Memory only. |

Photos are resized in your browser (at most 1024 px on the long edge) and re-encoded as JPEG before storage or sending. This also strips EXIF and GPS metadata.

## What is sent to Pollinations

When you press **Try it on**, Drape sends one request to `POST https://gen.pollinations.ai/v1/images/edits` with your Pollinations key, the model name, the two photos, your optional note and a random seed. Pollinations processes that request to return the edited image and bills your Pollinations account according to the price shown in Drape. Pollinations’ handling of requests and inline inputs is described in Pollinations’ own documentation and privacy policy (see <https://pollinations.ai> and <https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md>). Drape sends nothing before you press the button.

Sign-in happens on `https://enter.pollinations.ai`. Drape never sees your GitHub or Pollinations password. You approve the model scope, budget and expiry on Pollinations’ consent screen, and you can revoke the issued key at <https://enter.pollinations.ai/keys>.

## What Drape reads from web pages

- The extension requests `activeTab` access only when you use its context menu on a page.
- **“Try this image on with Drape”** looks at the single image element you right-clicked. If the browser blocks reading that image’s pixels, Drape takes a screenshot of the visible tab and crops only the rectangle of the image you clicked.
- **“Pick a product image to try on with Drape”** shows a pointer overlay on images; only the image you click is returned.
- Drape has no host permission for shop pages, no `tabs` permission, no `<all_urls>` access, no cookies and no content scripts that run automatically. It does not collect browsing history, form data, keystrokes or page text.

## Permissions

| Permission | Use |
| --- | --- |
| `contextMenus` | Adds the two right-click actions. |
| `activeTab` | Temporary access to the page where you invoke the menu, to read the image you picked. |
| `scripting` | Injects the small image-reading function or the page picker into that page. |
| `storage` | Keeps the session key in session storage and your own photo in local storage as described above. |
| Host access to `gen.pollinations.ai` and `enter.pollinations.ai` | Calls Pollinations for sign-in and image editing. |

## Firefox data collection declaration

In Firefox (140 or newer), the extension manifest declares the data types it transmits: `personallyIdentifyingInfo` and `websiteContent` (required). This matches this policy: the product image you pick, your own photo and the optional note are sent to Pollinations only when you press **Try it on**. No other data types are declared.

## What Drape does not do

- No selling or sharing of personal data.
- No use of data for advertising, profiling or creditworthiness.
- No collection of data unrelated to the single purpose of virtual try-on.
- No third-party servers, analytics, crash reporting or remote code.

## Your choices

- **Remove my photo** in the extension deletes your saved photo from the extension’s local storage (`browser.storage.local` in Firefox, `chrome.storage.local` in Chromium) immediately.
- **Disconnect** removes the scoped key from session storage; revoke it permanently at <https://enter.pollinations.ai/keys>.
- Closing the browser clears the session key and any in-memory photos. Uninstalling Drape deletes all of its extension storage.
- In the web demo, closing the tab clears the key and all photos.

## Children

Drape is not directed to children under 13 and does not knowingly collect their data.

## Changes

If this policy changes, the updated version will be published in this repository and on the live page at <https://dolfijn004.github.io/drape/#privacy>.

## Contact

Questions or requests: open an issue at <https://github.com/Dolfijn004/drape/issues>.
