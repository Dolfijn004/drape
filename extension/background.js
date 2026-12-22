// Drape — MV3 background (service worker in Chromium, event page in Firefox).
// Owns the context menus, captures only the image the shopper picked, and
// opens the app tab. No page content is read or stored.

// Firefox exposes promise-based `browser`; Chromium only has `chrome` (also
// promise-based for the MV3 APIs used here).
const api = globalThis.browser ?? globalThis.chrome;

const APP_PAGE = "app.html";
const MENU_IMAGE = "drape-image";
const MENU_PICK = "drape-pick";
const PENDING_KEY = "pending";
const APP_TAB_KEY = "appTabId";

async function registerMenus() {
    await api.contextMenus.removeAll();
    await api.contextMenus.create({
        id: MENU_IMAGE,
        title: "Try this image on with Drape",
        contexts: ["image"],
    });
    await api.contextMenus.create({
        id: MENU_PICK,
        title: "Pick a product image to try on with Drape",
        contexts: ["page"],
    });
}

api.runtime.onInstalled.addListener((details) => {
    registerMenus().catch(() => {});
    if (details.reason === "install") {
        openApp().catch(() => {});
    }
});

api.action.onClicked.addListener(() => {
    openApp().catch(() => {});
});

api.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || typeof tab.id !== "number") return;
    handleMenuClick(info, tab).catch(async () => {
        await setPending({
            kind: "notice",
            message:
                "Drape could not read that image. Upload the product photo in Drape instead.",
        });
        await openApp().catch(() => {});
    });
});

api.runtime.onMessage.addListener((message, sender) => {
    if (!message || message.type !== "drape:picked") return;
    const tab = sender.tab;
    if (!tab || typeof tab.id !== "number") return;
    finishCapture(message.payload, tab).catch(async () => {
        await setPending({
            kind: "notice",
            message:
                "Drape could not read that image. Upload the product photo in Drape instead.",
        });
        await openApp().catch(() => {});
    });
});

async function handleMenuClick(info, tab) {
    if (info.menuItemId === MENU_IMAGE) {
        const payload = await captureImageFromTab(
            tab.id,
            info.srcUrl || "",
            info.frameId,
        );
        await finishCapture(payload, tab);
        return;
    }
    if (info.menuItemId === MENU_PICK) {
        try {
            await api.scripting.executeScript({
                target: { tabId: tab.id },
                files: ["picker.js"],
            });
        } catch {
            await setPending({
                kind: "notice",
                message:
                    "Drape cannot pick images on this page. Use the right-click menu on an image, or upload the product photo instead.",
            });
            await openApp();
        }
    }
}

// Runs inside the shop tab (activeTab). Only looks at the image the shopper
// picked. If the browser blocks canvas access (cross-origin image), it returns
// the image's on-screen rectangle so the background can crop a screenshot.
async function captureImageFromTab(tabId, srcUrl, frameId) {
    const target = { tabId };
    if (typeof frameId === "number") target.frameIds = [frameId];
    const [injection] = await api.scripting.executeScript({
        target,
        func: (url) => {
            const images = Array.from(document.images);
            const matches = images.filter(
                (el) =>
                    el.currentSrc === url ||
                    el.src === url ||
                    (el.getAttribute("src") || "") === url,
            );
            const sized = matches
                .map((el) => ({ el, rect: el.getBoundingClientRect() }))
                .filter(({ rect }) => rect.width >= 2 && rect.height >= 2);
            const visible = sized.filter(
                ({ rect }) =>
                    rect.bottom > 0 &&
                    rect.right > 0 &&
                    rect.top < innerHeight &&
                    rect.left < innerWidth,
            );
            const pool = visible.length ? visible : sized;
            if (!pool.length) return null;
            // Prefer the largest matching image: pages often reuse the same URL
            // for hidden preloads or small thumbnails before the main photo.
            const picked = pool.sort(
                (a, b) =>
                    b.rect.width * b.rect.height - a.rect.width * a.rect.height,
            )[0];
            const img = picked.el;
            const rect = picked.rect;
            const inView = visible.length > 0;
            const cropPayload = {
                kind: "crop",
                rect: {
                    x: rect.left,
                    y: rect.top,
                    width: rect.width,
                    height: rect.height,
                },
                viewport: { width: innerWidth, height: innerHeight },
            };
            if (!inView) return cropPayload;
            const nw = img.naturalWidth || Math.round(rect.width);
            const nh = img.naturalHeight || Math.round(rect.height);
            const scale = Math.min(1, 1600 / Math.max(nw, nh));
            try {
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(nw * scale));
                canvas.height = Math.max(1, Math.round(nh * scale));
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
                if (!dataUrl || dataUrl.length < 200) return cropPayload;
                return { kind: "dataUrl", dataUrl };
            } catch {
                return cropPayload;
            }
        },
        args: [srcUrl],
    });
    return injection ? injection.result : null;
}

async function finishCapture(payload, tab) {
    if (!payload) {
        await setPending({
            kind: "notice",
            message:
                "Drape could not find that image on the page. Open the product page and right-click the main photo, or upload it in Drape.",
        });
        await openApp();
        return;
    }
    if (payload.kind === "dataUrl" && typeof payload.dataUrl === "string") {
        await setPending({ kind: "dataUrl", dataUrl: payload.dataUrl });
        await openApp();
        return;
    }
    if (payload.kind === "crop" && payload.rect && payload.viewport) {
        try {
            const screenshot = await api.tabs.captureVisibleTab(
                tab.windowId,
                { format: "jpeg", quality: 92 },
            );
            await setPending({
                kind: "crop",
                screenshot,
                rect: payload.rect,
                viewport: payload.viewport,
            });
        } catch {
            await setPending({
                kind: "notice",
                message:
                    "This shop image is protected, so Drape could not copy it. Upload the product photo in Drape instead.",
            });
        }
        await openApp();
        return;
    }
    await setPending({
        kind: "notice",
        message:
            "Drape could not read that image. Upload the product photo in Drape instead.",
    });
    await openApp();
}

async function setPending(pending) {
    await api.storage.session.set({
        [PENDING_KEY]: { ...pending, id: Date.now() + Math.random() },
    });
}

async function openApp() {
    const url = api.runtime.getURL(APP_PAGE);
    const stored = await api.storage.session.get(APP_TAB_KEY);
    const appTabId = stored[APP_TAB_KEY];
    if (Number.isInteger(appTabId)) {
        try {
            const tab = await api.tabs.get(appTabId);
            await api.tabs.update(appTabId, { active: true });
            if (tab && typeof tab.windowId === "number") {
                await api.windows.update(tab.windowId, { focused: true });
            }
            return;
        } catch {
            // The app tab was closed; fall through and open a new one.
        }
    }
    const created = await api.tabs.create({ url });
    if (created && typeof created.id === "number") {
        await api.storage.session.set({ [APP_TAB_KEY]: created.id });
    }
}
