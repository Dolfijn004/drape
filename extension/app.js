// Drape — extension app page.
// Flow: pick/upload a product photo and your photo, sign in with Pollinations
// Pay device flow, send one image-edit request, show/retry/save the result.
// The scoped key lives only in session storage. Photos never leave the
// browser until you press "Try it on".

// Firefox exposes promise-based `browser`; Chromium only has `chrome` (also
// promise-based for the MV3 APIs used here).
const api = globalThis.browser ?? globalThis.chrome;

import {
    DEFAULT_COST_USD,
    fetchModelInfo,
    formatUsd,
    isModelUsable,
    normalizeWish,
    requestTryOn,
    startDeviceLogin,
    waitForDeviceToken,
} from "./lib/pollinations.js";
import { cropViewportShot, fileToDataUrl, urlToDataUrl } from "./lib/images.js";

const $ = (id) => document.getElementById(id);

const STORE = {
    token: "drape.token", // api.storage.session only
    person: "drape.personPhoto", // api.storage.local, cleared on demand
    appTab: "appTabId",
    pending: "pending",
};

const state = {
    token: null,
    tokenExpiresAt: 0,
    product: null,
    person: null,
    wish: "",
    busy: false,
    result: null,
    costUsd: DEFAULT_COST_USD,
    modelTitle: "FLUX.2 Klein 4B",
    modelUsable: true,
    modelNote: "",
    signin: null, // { controller, verificationUriComplete }
    lastPendingId: null,
    noticeTimer: null,
};

let bound = false;

function signedIn() {
    return Boolean(state.token) && state.tokenExpiresAt > Date.now();
}

function openExternal(url) {
    if (api.tabs?.create) {
        api.tabs
            .create({ url })
            .catch(() => window.open(url, "_blank", "noopener"));
    } else {
        window.open(url, "_blank", "noopener");
    }
}

function showNotice(message, tone = "ok") {
    const notice = $("notice");
    notice.textContent = message;
    notice.dataset.tone = tone;
    notice.hidden = false;
    clearTimeout(state.noticeTimer);
    state.noticeTimer = setTimeout(() => {
        notice.hidden = true;
    }, 7000);
}

function clearError() {
    $("error-box").hidden = true;
    $("error-text").textContent = "";
    $("error-actions").replaceChildren();
    $("error-actions").hidden = true;
}

function showError(error) {
    const box = $("error-box");
    const text = $("error-text");
    const actions = $("error-actions");
    actions.replaceChildren();
    box.hidden = false;
    const code = error?.code || "ERROR";
    box.dataset.code = code;
    text.textContent = error?.message || "Something went wrong. Try again.";

    const makeButton = (label, handler) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-small";
        button.textContent = label;
        button.addEventListener("click", handler);
        return button;
    };
    const makeLink = (label, href) => {
        const link = document.createElement("a");
        link.className = "btn btn-small";
        link.textContent = label;
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener";
        return link;
    };

    if (code === "AUTH_EXPIRED" || code === "NOT_SIGNED_IN") {
        actions.append(makeButton("Sign in again", () => beginSignIn()));
    } else if (code === "NO_BALANCE" || code === "FORBIDDEN") {
        actions.append(
            makeLink("Open Pollinations", "https://enter.pollinations.ai"),
        );
    } else if (
        ["RATE_LIMITED", "SERVER", "NETWORK", "EMPTY_IMAGE", "API_ERROR"].includes(
            code,
        )
    ) {
        const retry = makeButton("Try again", () => generateTryOn());
        actions.append(retry);
        if (code === "RATE_LIMITED" && Number(error.retryAfter) > 0) {
            let remaining = Math.ceil(Number(error.retryAfter));
            retry.disabled = true;
            retry.textContent = `Try again in ${remaining}s`;
            const timer = setInterval(() => {
                remaining -= 1;
                if (remaining <= 0) {
                    clearInterval(timer);
                    retry.disabled = false;
                    retry.textContent = "Try again";
                } else {
                    retry.textContent = `Try again in ${remaining}s`;
                }
            }, 1000);
        }
    }
    actions.hidden = actions.childElementCount === 0;
}

function updateAccountUi() {
    const chip = $("account-chip");
    const button = $("account-btn");
    const card = $("signin-card");
    if (signedIn()) {
        const days = Math.max(
            1,
            Math.ceil((state.tokenExpiresAt - Date.now()) / 86400000),
        );
        chip.textContent = `Signed in · key valid ${days === 1 ? "1 day" : `${days} days`}`;
        chip.dataset.state = "signed-in";
        button.textContent = "Disconnect";
        card.hidden = true;
    } else {
        chip.textContent = "Not signed in";
        chip.dataset.state = "signed-out";
        button.textContent = "Sign in";
        card.hidden = Boolean(state.signin);
    }
}

function render() {
    const hasProduct = Boolean(state.product);
    const productImg = $("product-preview");
    productImg.hidden = !hasProduct;
    if (hasProduct) productImg.src = state.product;
    else productImg.removeAttribute("src");
    $("product-empty").hidden = hasProduct;
    $("product-slot").dataset.empty = String(!hasProduct);
    $("product-upload-label").textContent = hasProduct
        ? "Replace product photo"
        : "Upload product photo";

    const hasPerson = Boolean(state.person);
    const personImg = $("person-preview");
    personImg.hidden = !hasPerson;
    if (hasPerson) personImg.src = state.person;
    else personImg.removeAttribute("src");
    $("person-empty").hidden = hasPerson;
    $("person-slot").dataset.empty = String(!hasPerson);
    $("person-upload-label").textContent = hasPerson
        ? "Replace my photo"
        : "Upload your photo";
    $("person-remove-btn").hidden = !hasPerson;
    $("person-local-note").textContent = hasPerson
        ? "Saved on this device only"
        : "Stored only on this device";

    const cost = formatUsd(state.costUsd);
    $("cost-label").textContent = cost;
    $("model-note").textContent =
        state.modelNote ||
        `${state.modelTitle} · standard model (not paid-only) · works with Quest credit · flat price from the live Pollinations catalog`;

    const generateButton = $("generate-btn");
    generateButton.textContent = state.busy ? "Draping…" : `Try it on · ${cost}`;
    generateButton.disabled =
        state.busy ||
        !hasProduct ||
        !hasPerson ||
        !signedIn() ||
        !state.modelUsable;
    $("retry-btn").textContent = `Try again · ${cost}`;
    $("retry-btn").disabled = !state.modelUsable;

    const hint = $("generate-hint");
    if (state.busy) {
        hint.textContent =
            "Pollinations is editing the photo. Usually 5–20 seconds.";
    } else if (!state.modelUsable) {
        hint.textContent =
            "The live catalog lists this model as unavailable. Try-on is paused.";
    } else if (!signedIn()) {
        hint.textContent = "Sign in with Pollinations to try it on.";
    } else if (!hasProduct) {
        hint.textContent = "Add the product photo.";
    } else if (!hasPerson) {
        hint.textContent = "Add your photo.";
    } else {
        hint.textContent =
            "Ready. One image is billed to your Pollinations balance.";
    }

    const frame = $("result-frame");
    frame.dataset.state = state.busy
        ? "loading"
        : state.result
          ? "result"
          : "empty";
    frame.setAttribute("aria-busy", String(state.busy));
    $("result-loading").hidden = !state.busy;
    $("result-empty").hidden = Boolean(state.busy || state.result);
    const resultImg = $("result-img");
    const showResult = Boolean(state.result) && !state.busy;
    resultImg.hidden = !showResult;
    if (showResult) resultImg.src = state.result.dataUrl || state.result.imageUrl;
    else resultImg.removeAttribute("src");
    $("result-actions").hidden = !showResult;
    $("save-btn").hidden = !(showResult && state.result.dataUrl);
    $("result-fine").hidden = !showResult;

    updateAccountUi();
}

/* ------------------------------- storage -------------------------------- */

async function restoreToken() {
    const stored = (await api.storage.session.get(STORE.token))[STORE.token];
    if (
        stored &&
        typeof stored.token === "string" &&
        Number(stored.expiresAt) > Date.now()
    ) {
        state.token = stored.token;
        state.tokenExpiresAt = Number(stored.expiresAt);
    } else if (stored) {
        await api.storage.session.remove(STORE.token);
    }
}

async function saveToken(token, expiresIn) {
    state.token = token;
    state.tokenExpiresAt = Date.now() + (Number(expiresIn) || 604800) * 1000;
    await api.storage.session.set({
        [STORE.token]: { token, expiresAt: state.tokenExpiresAt },
    });
}

async function clearToken() {
    state.token = null;
    state.tokenExpiresAt = 0;
    await api.storage.session.remove(STORE.token);
}

async function restorePerson() {
    const stored = await api.storage.local.get(STORE.person);
    const value = stored[STORE.person];
    if (typeof value === "string" && value.startsWith("data:image/")) {
        state.person = value;
    }
}

/* ----------------------------- picked images ----------------------------- */

async function applyPending(pending) {
    if (!pending || typeof pending !== "object") return;
    if (pending.id && pending.id === state.lastPendingId) return;
    state.lastPendingId = pending.id || null;
    // A newer pick wins if two arrive while the first is still decoding.
    const seq = (state.pendingSeq = (state.pendingSeq || 0) + 1);
    const stored = await api.storage.session.get(STORE.pending);
    if (stored[STORE.pending]) {
        await api.storage.session.remove(STORE.pending);
    }
    try {
        if (pending.kind === "notice" && pending.message) {
            if (seq !== state.pendingSeq) return;
            showNotice(pending.message, "warn");
            render();
            return;
        }
        let nextProduct = null;
        if (pending.kind === "dataUrl" && typeof pending.dataUrl === "string") {
            nextProduct = await urlToDataUrl(pending.dataUrl);
        } else if (
            pending.kind === "crop" &&
            typeof pending.screenshot === "string"
        ) {
            nextProduct = await cropViewportShot(
                pending.screenshot,
                pending.rect,
                pending.viewport,
            );
        }
        if (seq !== state.pendingSeq) return;
        if (nextProduct) {
            state.product = nextProduct;
            clearError();
            showNotice("Product photo picked from the page.");
        }
    } catch (error) {
        if (seq !== state.pendingSeq) return;
        showNotice(
            error?.message ||
                "Could not use that image. Upload the product photo instead.",
            "warn",
        );
    }
    render();
}

async function consumePending() {
    const stored = await api.storage.session.get(STORE.pending);
    if (stored[STORE.pending]) await applyPending(stored[STORE.pending]);
}

function onStorageChanged(changes, area) {
    if (area !== "session") return;
    const pendingChange = changes[STORE.pending];
    if (pendingChange && pendingChange.newValue) {
        applyPending(pendingChange.newValue).catch(() => {});
    }
    const tokenChange = changes[STORE.token];
    if (tokenChange && !tokenChange.newValue && state.token) {
        state.token = null;
        state.tokenExpiresAt = 0;
        render();
    }
}

/* ------------------------------ user actions ----------------------------- */

async function onFileChosen(kind, event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
        const dataUrl = await fileToDataUrl(file);
        if (kind === "product") {
            state.product = dataUrl;
        } else {
            state.person = dataUrl;
            await api.storage.local.set({ [STORE.person]: dataUrl });
        }
        clearError();
        render();
    } catch (error) {
        showNotice(error?.message || "Could not read that image.", "warn");
    }
}

async function disconnect() {
    await clearToken();
    showNotice(
        "Disconnected. The key is gone from this browser. Revoke it anytime at enter.pollinations.ai/keys.",
    );
    render();
}

function cancelSignIn() {
    const current = state.signin;
    state.signin = null;
    if (current) current.controller.abort();
    const dialog = $("signin-dialog");
    if (dialog.open) dialog.close();
    render();
}

async function beginSignIn() {
    if (state.signin) return;
    clearError();
    const dialog = $("signin-dialog");
    const statusEl = $("signin-status");
    const approveBtn = $("approve-btn");
    const codeEl = $("device-code");
    const controller = new AbortController();
    state.signin = { controller, verificationUriComplete: null };
    codeEl.textContent = "····-····";
    approveBtn.disabled = true;
    statusEl.textContent = "Starting sign-in…";
    $("signin-card").hidden = true;
    if (!dialog.open) dialog.showModal();
    render();
    try {
        const device = await startDeviceLogin();
        if (controller.signal.aborted) return;
        state.signin.verificationUriComplete = device.verificationUriComplete;
        codeEl.textContent = device.userCode;
        approveBtn.disabled = false;
        statusEl.textContent =
            "Waiting for approval. This window continues on its own.";
        const expiresAt = Date.now() + (device.expiresIn || 1800) * 1000;
        const result = await waitForDeviceToken(device.deviceCode, {
            interval: device.interval,
            expiresAt,
            signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        await saveToken(result.token, result.expiresIn);
        state.signin = null;
        if (dialog.open) dialog.close();
        showNotice(
            "Signed in with Pollinations. Your key stays in this browser session.",
        );
        render();
    } catch (error) {
        state.signin = null;
        if (dialog.open) dialog.close();
        if (error?.code === "CANCELLED") {
            render();
            return;
        }
        showError(error);
        render();
    }
}

async function generateTryOn() {
    if (state.busy) return;
    if (!state.modelUsable) return;
    if (!signedIn()) {
        if (state.token) {
            await clearToken();
            render();
        }
        beginSignIn();
        return;
    }
    if (!state.product || !state.person) return;
    clearError();
    state.busy = true;
    state.result = null;
    render();
    try {
        const result = await requestTryOn({
            token: state.token,
            productDataUrl: state.product,
            personDataUrl: state.person,
            wish: normalizeWish(state.wish),
        });
        state.result = result;
        state.busy = false;
        render();
    } catch (error) {
        state.busy = false;
        if (error?.code === "AUTH_EXPIRED" || error?.code === "NOT_SIGNED_IN") {
            await clearToken();
        }
        showError(error);
        render();
    }
}

function saveResult() {
    const dataUrl = state.result?.dataUrl;
    if (!dataUrl) return;
    const extension = dataUrl.startsWith("data:image/png") ? "png" : "jpg";
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `drape-try-on-${Date.now()}.${extension}`;
    document.body.append(link);
    link.click();
    link.remove();
}

async function loadModelInfo() {
    try {
        const info = await fetchModelInfo();
        if (isModelUsable(info)) {
            state.modelUsable = true;
            state.costUsd = info.costUsd ?? DEFAULT_COST_USD;
            state.modelTitle = info.title || state.modelTitle;
            state.modelNote = "";
        } else {
            state.modelUsable = false;
            state.modelNote =
                "The live Pollinations catalog currently lists this model as paid-only or unavailable, so try-on is paused. Try again later.";
        }
    } catch {
        state.modelUsable = true;
        state.modelNote = "Live price check failed. Showing the bundled estimate.";
    }
    render();
}

function bindEvents() {
    if (bound) return;
    bound = true;
    $("product-file").addEventListener("change", (event) =>
        onFileChosen("product", event),
    );
    $("person-file").addEventListener("change", (event) =>
        onFileChosen("person", event),
    );
    $("person-remove-btn").addEventListener("click", async () => {
        state.person = null;
        await api.storage.local.remove(STORE.person);
        render();
    });
    $("wish-input").addEventListener("input", (event) => {
        state.wish = event.target.value;
    });
    $("generate-btn").addEventListener("click", () => generateTryOn());
    $("retry-btn").addEventListener("click", () => generateTryOn());
    $("save-btn").addEventListener("click", saveResult);
    $("account-btn").addEventListener("click", () => {
        if (signedIn()) disconnect();
        else beginSignIn();
    });
    $("signin-card-btn").addEventListener("click", () => beginSignIn());
    $("approve-btn").addEventListener("click", () => {
        const url = state.signin?.verificationUriComplete;
        if (!url) return;
        openExternal(url);
        $("signin-status").textContent =
            "Approval page opened. Waiting for approval…";
    });
    $("cancel-signin-btn").addEventListener("click", cancelSignIn);
    $("signin-dialog").addEventListener("close", () => {
        if (state.signin) {
            const current = state.signin;
            state.signin = null;
            current.controller.abort();
            render();
        }
    });
}

async function init() {
    try {
        const tab = await api.tabs.getCurrent();
        if (tab && typeof tab.id === "number") {
            await api.storage.session.set({ [STORE.appTab]: tab.id });
        }
    } catch {
        // Tab id is only used to focus an existing app tab.
    }
    bindEvents();
    await restoreToken();
    await restorePerson();
    render();
    loadModelInfo().catch(() => {});
    await consumePending();
    api.storage.onChanged.addListener(onStorageChanged);
}

init();
