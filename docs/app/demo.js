// Drape — web demo (github pages). Same try-on request and look as the
// extension. Sign-in uses Pollinations Pay's OAuth authorization-code flow with
// PKCE; the approved key is kept in sessionStorage for this tab only.

import {
    DEFAULT_COST_USD,
    beginOAuthLogin,
    completeOAuthLogin,
    fetchModelInfo,
    formatUsd,
    isOAuthCallback,
    isModelUsable,
    normalizeWish,
    requestTryOn,
} from "./pollinations.js";
import { fileToDataUrl, urlToDataUrl } from "./images.js";

const $ = (id) => document.getElementById(id);

const TOKEN_KEY = "drape.demo.token";
// Draft kept for this tab only across the OAuth redirect, so chosen photos and
// the wish are still there when Pollinations sends the shopper back.
const DRAFT_KEY = "drape.demo.draft";
const REDIRECT_URI = `${location.origin}${location.pathname}`;
// Optional publishable App Key (pk_...). Left empty: the consent screen shows
// this hostname and no usage is attributed.
const CLIENT_ID = "";

const state = {
    token: null,
    expiresAt: 0,
    product: null,
    person: null,
    wish: "",
    busy: false,
    result: null,
    costUsd: DEFAULT_COST_USD,
    modelTitle: "FLUX.2 Klein 4B",
    modelUsable: true,
    modelNote: "",
    noticeTimer: null,
};

let bound = false;

function signedIn() {
    return Boolean(state.token) && state.expiresAt > Date.now();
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
        actions.append(makeButton("Sign in again", () => signIn()));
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
            Math.ceil((state.expiresAt - Date.now()) / 86400000),
        );
        chip.textContent = `Signed in · key valid ${days === 1 ? "1 day" : `${days} days`}`;
        chip.dataset.state = "signed-in";
        button.textContent = "Disconnect";
        card.hidden = true;
    } else {
        chip.textContent = "Not signed in";
        chip.dataset.state = "signed-out";
        button.textContent = "Sign in";
        card.hidden = false;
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

    const cost = formatUsd(state.costUsd);
    $("cost-label").textContent = cost;
    const landingCost = $("landing-cost");
    if (landingCost) landingCost.textContent = cost;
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

/* ------------------------------- session -------------------------------- */

function restoreToken() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || "null");
        if (
            saved &&
            typeof saved.token === "string" &&
            Number(saved.expiresAt) > Date.now()
        ) {
            state.token = saved.token;
            state.expiresAt = Number(saved.expiresAt);
        } else if (saved) {
            sessionStorage.removeItem(TOKEN_KEY);
        }
    } catch {
        sessionStorage.removeItem(TOKEN_KEY);
    }
}

function saveToken(token, expiresIn) {
    state.token = token;
    state.expiresAt = Date.now() + (Number(expiresIn) || 604800) * 1000;
    sessionStorage.setItem(
        TOKEN_KEY,
        JSON.stringify({ token, expiresAt: state.expiresAt }),
    );
}

function clearToken() {
    state.token = null;
    state.expiresAt = 0;
    sessionStorage.removeItem(TOKEN_KEY);
}

/* ------------------------------ user actions ----------------------------- */

function saveDraft() {
    try {
        sessionStorage.setItem(
            DRAFT_KEY,
            JSON.stringify({
                product: state.product,
                person: state.person,
                wish: state.wish,
            }),
        );
    } catch {
        // Storage can be full or blocked; sign-in still works without the draft.
    }
}

function restoreDraft() {
    let draft = null;
    try {
        draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
        sessionStorage.removeItem(DRAFT_KEY);
    } catch {
        sessionStorage.removeItem(DRAFT_KEY);
    }
    if (!draft || typeof draft !== "object") return;
    if (typeof draft.product === "string") state.product = draft.product;
    if (typeof draft.person === "string") state.person = draft.person;
    if (typeof draft.wish === "string") {
        state.wish = draft.wish.slice(0, 160);
        $("wish-input").value = state.wish;
    }
}

async function signIn() {
    clearError();
    try {
        const url = await beginOAuthLogin({
            redirectUri: REDIRECT_URI,
            clientId: CLIENT_ID,
        });
        saveDraft();
        location.assign(url);
    } catch (error) {
        showError(error);
    }
}

function disconnect() {
    clearToken();
    showNotice(
        "Disconnected. The key is gone from this tab. Revoke it anytime at enter.pollinations.ai/keys.",
    );
    render();
}

async function handleCallback() {
    if (!isOAuthCallback()) return;
    try {
        const result = await completeOAuthLogin({
            redirectUri: REDIRECT_URI,
            clientId: CLIENT_ID,
        });
        if (result) {
            saveToken(result.token, result.expiresIn);
            showNotice(
                "Signed in with Pollinations. The key stays in this tab’s session only.",
            );
        }
    } catch (error) {
        showError(error);
    } finally {
        history.replaceState({}, "", `${location.pathname}#demo`);
        render();
    }
}

async function onFileChosen(kind, event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
        const dataUrl = await fileToDataUrl(file);
        if (kind === "product") state.product = dataUrl;
        else state.person = dataUrl;
        clearError();
        render();
    } catch (error) {
        showNotice(error?.message || "Could not read that image.", "warn");
    }
}

async function loadSamples() {
    try {
        const [product, person] = await Promise.all([
            urlToDataUrl(new URL("samples/product.jpg", location.href).href),
            urlToDataUrl(new URL("samples/person.jpg", location.href).href),
        ]);
        state.product = product;
        state.person = person;
        clearError();
        showNotice(
            "Sample photos loaded. Sign in with Pollinations and press Try it on.",
        );
        render();
    } catch (error) {
        showNotice(
            error?.message || "Could not load the sample photos.",
            "warn",
        );
    }
}

async function generateTryOn() {
    if (state.busy) return;
    if (!state.modelUsable) return;
    if (!signedIn()) {
        if (state.token) {
            clearToken();
            render();
        }
        signIn();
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
            clearToken();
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
    $("person-remove-btn").addEventListener("click", () => {
        state.person = null;
        render();
    });
    $("sample-btn").addEventListener("click", loadSamples);
    $("wish-input").addEventListener("input", (event) => {
        state.wish = event.target.value;
    });
    $("generate-btn").addEventListener("click", () => generateTryOn());
    $("retry-btn").addEventListener("click", () => generateTryOn());
    $("save-btn").addEventListener("click", saveResult);
    $("account-btn").addEventListener("click", () => {
        if (signedIn()) disconnect();
        else signIn();
    });
    $("signin-card-btn").addEventListener("click", signIn);
}

async function init() {
    bindEvents();
    restoreToken();
    restoreDraft();
    render();
    loadModelInfo().catch(() => {});
    await handleCallback();
}

init();
