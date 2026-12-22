// Drape — shared Pollinations client for the extension page and the web demo.
// No dependencies, no build step, no API keys. Pollinations is the only backend.
//
// Sign-in:
//   - The extension uses Pollinations Pay device flow (extensions cannot use an
//     https redirect URI: Pollinations only allows https:// and loopback redirects).
//   - The web demo uses the OAuth authorization-code flow with PKCE.
// Both flows return a short-lived, user-approved sk_ key that spends from the
// shopper's own Pollinations balance.

export const ENTER_URL = "https://enter.pollinations.ai";
export const GEN_URL = "https://gen.pollinations.ai";

// Default try-on model: standard (not paid-only) model that accepts two image
// references and supports POST /v1/images/edits. Verified by tests/live.test.mjs.
export const DEFAULT_MODEL = "black-forest-labs/flux.2-klein-4b";
export const DEFAULT_COST_USD = 0.005;
export const TRY_ON_SIZE = "1024x1024";
export const MAX_WISH_LENGTH = 160;

export class PollinationsError extends Error {
    constructor(
        message,
        {
            code = "ERROR",
            status = 0,
            retryAfter = null,
            serverMessage = "",
            cause,
        } = {},
    ) {
        super(message, cause ? { cause } : undefined);
        this.name = "PollinationsError";
        this.code = code;
        this.status = status;
        this.retryAfter = retryAfter;
        this.serverMessage = serverMessage;
    }
}

/* ----------------------------- small helpers ----------------------------- */

function cancelledError() {
    return new PollinationsError("Sign-in cancelled.", { code: "CANCELLED" });
}

async function safeFetch(fetchImpl, url, init) {
    try {
        return await fetchImpl(url, init);
    } catch (error) {
        if (error?.name === "AbortError") throw error;
        throw new PollinationsError(
            "Can't reach Pollinations. Check your connection and try again.",
            { code: "NETWORK", cause: error },
        );
    }
}

async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function serverMessage(data) {
    if (!data) return "";
    if (typeof data === "string") return data.slice(0, 200);
    const err = data.error;
    if (err && typeof err === "object") {
        const msg = err.message || err.code || "";
        return String(msg).slice(0, 200);
    }
    if (typeof data.error_description === "string") {
        return data.error_description.slice(0, 200);
    }
    if (typeof err === "string") return err.slice(0, 200);
    if (typeof data.message === "string") return data.message.slice(0, 200);
    return "";
}

function readRetryAfter(headers) {
    const raw = headers?.get?.("retry-after");
    if (!raw) return null;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) {
        const diff = Math.ceil((date - Date.now()) / 1000);
        return diff > 0 ? diff : 1;
    }
    return null;
}

export function randomBase64Url(byteLength = 32) {
    const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
}

export async function sha256Base64Url(text) {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text),
    );
    let binary = "";
    for (const byte of new Uint8Array(digest))
        binary += String.fromCharCode(byte);
    return btoa(binary)
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
}

export function newSeed() {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % 2147483647;
}

/* --------------------------- Pollinations Pay ---------------------------- */

/**
 * Start the device flow. Returns the code to show the shopper and the URL to
 * open for approval. No App Key is required; an optional publishable App Key
 * (pk_...) can be passed as `clientId` for attribution.
 */
export async function startDeviceLogin({ clientId = "", fetchImpl = fetch } = {}) {
    const body = {};
    if (clientId) body.client_id = clientId;
    const response = await safeFetch(fetchImpl, `${ENTER_URL}/api/device/code`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body: JSON.stringify(body),
    });
    const data = await readJson(response);
    if (!response.ok) {
        throw new PollinationsError(
            `Could not start Pollinations sign-in (HTTP ${response.status}).`,
            {
                code: "DEVICE_START",
                status: response.status,
                serverMessage: serverMessage(data),
            },
        );
    }
    const deviceCode = data?.device_code;
    const userCode = data?.user_code;
    const verificationUriComplete = data?.verification_uri_complete;
    if (!deviceCode || !userCode || !verificationUriComplete) {
        throw new PollinationsError(
            "Pollinations returned an incomplete sign-in response.",
            { code: "BAD_RESPONSE" },
        );
    }
    return {
        deviceCode,
        userCode,
        verificationUri:
            data.verification_uri || "https://enter.pollinations.ai/device",
        verificationUriComplete,
        expiresIn: Number(data.expires_in) || 1800,
        interval: Number(data.interval) || 5,
    };
}

/**
 * One poll against the device token endpoint.
 * Resolves {status:"pending"} | {status:"pending", slowDown:true} |
 * {status:"token", token, expiresIn, scope}; throws PollinationsError otherwise.
 */
export async function pollDeviceToken(deviceCode, fetchImpl = fetch) {
    const response = await safeFetch(fetchImpl, `${ENTER_URL}/api/device/token`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body: JSON.stringify({ device_code: deviceCode }),
    });
    const data = await readJson(response);
    if (
        response.ok &&
        data &&
        typeof data.access_token === "string" &&
        data.access_token
    ) {
        return {
            status: "token",
            token: data.access_token,
            expiresIn: Number(data.expires_in) || 604800,
            scope: data.scope || "",
        };
    }
    const code = data && typeof data.error === "string" ? data.error : "";
    if (code === "authorization_pending") return { status: "pending" };
    if (code === "slow_down") return { status: "pending", slowDown: true };
    if (code === "access_denied") {
        throw new PollinationsError(
            "Approval was declined. Start sign-in again if you change your mind.",
            { code: "ACCESS_DENIED", status: response.status },
        );
    }
    if (code === "expired_token") {
        throw new PollinationsError(
            "This sign-in code expired. Start sign-in again.",
            { code: "DEVICE_EXPIRED", status: response.status },
        );
    }
    const detail = serverMessage(data);
    throw new PollinationsError(
        detail
            ? `Sign-in failed: ${detail}. Start sign-in again.`
            : `Sign-in failed (HTTP ${response.status}). Start sign-in again.`,
        {
            code: response.status === 429 ? "RATE_LIMITED" : "DEVICE_ERROR",
            status: response.status,
            serverMessage: detail,
        },
    );
}

function defaultSleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(cancelledError());
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        function onAbort() {
            clearTimeout(timer);
            reject(cancelledError());
        }
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

/**
 * Poll until the shopper approves (or denies) the device sign-in.
 * Keeps polling through short network errors; stops on refusal, expiry, abort.
 * `sleep` is injectable so tests run instantly.
 */
export async function waitForDeviceToken(deviceCode, options = {}) {
    const {
        interval = 5,
        expiresAt = Date.now() + 1800_000,
        signal,
        fetchImpl = fetch,
        sleep = defaultSleep,
    } = options;
    let waitSeconds = Math.max(1, Number(interval) || 5);
    for (;;) {
        if (signal?.aborted) throw cancelledError();
        if (Date.now() >= expiresAt) {
            throw new PollinationsError(
                "This sign-in code expired. Start sign-in again.",
                { code: "DEVICE_EXPIRED" },
            );
        }
        const remaining = Math.max(0, expiresAt - Date.now());
        await sleep(Math.min(waitSeconds * 1000, remaining), signal);
        if (signal?.aborted) throw cancelledError();
        let result;
        try {
            result = await pollDeviceToken(deviceCode, fetchImpl);
        } catch (error) {
            if (error instanceof PollinationsError && error.code === "NETWORK")
                continue;
            throw error;
        }
        if (result.status === "token") return result;
        if (result.slowDown) waitSeconds += 5;
    }
}

/* ------------------------- OAuth code flow (PKCE) ------------------------ */

/**
 * Build the /authorize URL for the OAuth authorization-code flow with PKCE.
 * The web demo uses this. Redirect URI must be https (or loopback http).
 */
export async function beginOAuthLogin(
    { redirectUri, clientId = "" } = {},
    storage = globalThis.sessionStorage,
) {
    if (!redirectUri) throw new Error("redirectUri is required.");
    const verifier = randomBase64Url(48);
    const state = randomBase64Url(24);
    storage.setItem("drape.oauth.verifier", verifier);
    storage.setItem("drape.oauth.state", state);
    const params = new URLSearchParams({
        response_type: "code",
        redirect_uri: redirectUri,
        state,
        code_challenge: await sha256Base64Url(verifier),
        code_challenge_method: "S256",
    });
    if (clientId) params.set("client_id", clientId);
    return `${ENTER_URL}/authorize?${params.toString()}`;
}

export function isOAuthCallback(search = globalThis.location?.search || "") {
    const params = new URLSearchParams(search);
    return params.has("code") || params.has("error");
}

/**
 * Validate the OAuth state and exchange the one-time code for a scoped key.
 * Returns null when the URL is not a callback.
 */
export async function completeOAuthLogin({
    redirectUri,
    clientId = "",
    search = globalThis.location?.search || "",
    storage = globalThis.sessionStorage,
    fetchImpl = fetch,
} = {}) {
    const params = new URLSearchParams(search);
    const code = params.get("code");
    const oauthError = params.get("error");
    if (!code && !oauthError) return null;

    const expectedState = storage.getItem("drape.oauth.state");
    const verifier = storage.getItem("drape.oauth.verifier");
    storage.removeItem("drape.oauth.state");
    storage.removeItem("drape.oauth.verifier");

    if (!expectedState || params.get("state") !== expectedState) {
        throw new PollinationsError(
            "Sign-in could not be verified. Please start sign-in again.",
            { code: "OAUTH_STATE" },
        );
    }
    if (oauthError) {
        throw new PollinationsError(
            oauthError === "access_denied"
                ? "Sign-in was cancelled."
                : `Sign-in failed: ${oauthError}.`,
            {
                code:
                    oauthError === "access_denied"
                        ? "ACCESS_DENIED"
                        : "OAUTH_ERROR",
            },
        );
    }
    if (!verifier) {
        throw new PollinationsError(
            "Missing sign-in verifier. Please start sign-in again.",
            { code: "OAUTH_STATE" },
        );
    }

    const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
    });
    if (clientId) body.set("client_id", clientId);

    const response = await safeFetch(fetchImpl, `${ENTER_URL}/api/oauth/token`, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
        },
        body,
    });
    const data = await readJson(response);
    if (!response.ok || !data?.access_token) {
        const detail = serverMessage(data) || `HTTP ${response.status}`;
        throw new PollinationsError(`Sign-in failed: ${detail}.`, {
            code: "OAUTH_TOKEN",
            status: response.status,
            serverMessage: detail,
        });
    }
    return {
        token: data.access_token,
        expiresIn: Number(data.expires_in) || 604800,
        scope: data.scope || "",
    };
}

/* ------------------------------ model & cost ----------------------------- */

export function costFromModel(model) {
    const raw =
        model?.pricing?.completionImageTokens ??
        model?.pricing?.completion_image_tokens;
    const usd = model?.flat_rate === true ? Number(raw) : NaN;
    return Number.isFinite(usd) && usd > 0 ? usd : DEFAULT_COST_USD;
}

export function formatUsd(usd) {
    if (!Number.isFinite(usd) || usd <= 0) return `$${DEFAULT_COST_USD.toFixed(3)}`;
    if (usd < 0.01)
        return `$${usd.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
    if (usd < 1) return `$${usd.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;
    return `$${usd.toFixed(2)}`;
}

/** Read the live model entry (no auth needed) for the default try-on model. */
export async function fetchModelInfo(fetchImpl = fetch) {
    const response = await safeFetch(fetchImpl, `${GEN_URL}/v1/models/${DEFAULT_MODEL}`, {
        headers: { Accept: "application/json" },
    });
    const data = await readJson(response);
    if (!response.ok || !data || typeof data !== "object") {
        throw new PollinationsError(
            "Could not read the live model price from Pollinations.",
            { code: "MODEL_INFO", status: response.status },
        );
    }
    const endpoints = Array.isArray(data.supported_endpoints)
        ? data.supported_endpoints
        : [];
    const inputs = Array.isArray(data.input_modalities)
        ? data.input_modalities
        : [];
    return {
        id: typeof data.id === "string" ? data.id : DEFAULT_MODEL,
        title: typeof data.title === "string" ? data.title : DEFAULT_MODEL,
        paidOnly: data.paid_only === true,
        flatRate: data.flat_rate === true,
        pricing: data.pricing || {},
        supportsEdits: endpoints.includes("/v1/images/edits"),
        supportsImageInput: inputs.includes("image"),
        maxReferenceImages: Number.isFinite(data.max_reference_images)
            ? data.max_reference_images
            : null,
        health: data.health?.status || "unknown",
        costUsd: costFromModel(data),
    };
}

/** True when the model exists, is not paid-only, and takes 2+ images for edits. */
export function isModelUsable(info) {
    return Boolean(
        info &&
            info.paidOnly === false &&
            info.supportsEdits &&
            info.supportsImageInput &&
            (info.maxReferenceImages === null || info.maxReferenceImages >= 2),
    );
}

/* ----------------------------- try-on request ---------------------------- */

export function normalizeWish(wish) {
    return String(wish ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_WISH_LENGTH);
}

export function buildTryOnPrompt(wish = "") {
    const note = normalizeWish(wish);
    const parts = [
        "Create a realistic virtual try-on photo edit using the two reference photos.",
        "Photo 1 is the product. Photo 2 is the shopper.",
        "Put the garment or accessory from photo 1 onto the shopper in photo 2, replacing the matching item they currently wear.",
        "Keep the product's colour, pattern, cut, buttons and details faithful to photo 1, with a natural fit and realistic fabric and lighting.",
        "Keep the shopper's identity, face, hair, body shape, pose, hands and the background of photo 2 unchanged.",
        "Photorealistic result, same framing and lighting as photo 2. Do not add text, captions or watermarks.",
    ];
    if (note) {
        parts.push(
            `Shopper's request: ${note}. Follow it where it makes sense for the try-on (for example colour, size or occasion), while keeping the product recognisable from photo 1.`,
        );
    }
    return parts.join(" ");
}

/**
 * Build the JSON body for POST /v1/images/edits.
 * Image 1 = product, image 2 = shopper. Data URIs keep everything in the browser.
 */
export function buildTryOnRequest({
    productDataUrl,
    personDataUrl,
    wish = "",
    seed,
} = {}) {
    if (
        typeof productDataUrl !== "string" ||
        !productDataUrl.startsWith("data:image/")
    ) {
        throw new PollinationsError("Add a product photo first.", {
            code: "MISSING_PRODUCT",
        });
    }
    if (
        typeof personDataUrl !== "string" ||
        !personDataUrl.startsWith("data:image/")
    ) {
        throw new PollinationsError("Add your own photo first.", {
            code: "MISSING_PERSON",
        });
    }
    return {
        model: DEFAULT_MODEL,
        prompt: buildTryOnPrompt(wish),
        image: [{ image_url: productDataUrl }, { image_url: personDataUrl }],
        size: TRY_ON_SIZE,
        seed: Number.isInteger(seed) ? seed : newSeed(),
        response_format: "b64_json",
    };
}

function dataUrlFromBase64(b64) {
    if (typeof b64 !== "string") return null;
    const compact = b64.replace(/\s+/g, "");
    if (compact.length < 32) return null;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
    let mime = "image/jpeg";
    if (compact.startsWith("iVBOR")) mime = "image/png";
    else if (compact.startsWith("UklGR")) mime = "image/webp";
    else if (compact.startsWith("R0lGOD")) mime = "image/gif";
    return `data:${mime};base64,${compact}`;
}

function httpError(status, data, retryAfter) {
    const detail = serverMessage(data);
    switch (status) {
        case 400:
            return new PollinationsError(
                detail
                    ? `Pollinations rejected the request: ${detail}.`
                    : "Pollinations rejected the request. Try again with clear photos.",
                { code: "BAD_REQUEST", status, serverMessage: detail },
            );
        case 401:
            return new PollinationsError(
                "Your Pollinations sign-in expired. Sign in again.",
                { code: "AUTH_EXPIRED", status, serverMessage: detail },
            );
        case 402:
            return new PollinationsError(
                "Your Pollinations balance or key budget is too low for this try-on. Top up or raise the key budget, then try again.",
                { code: "NO_BALANCE", status, serverMessage: detail },
            );
        case 403:
            return new PollinationsError(
                "This Pollinations sign-in cannot use the try-on model. Sign in again and allow image models.",
                { code: "FORBIDDEN", status, serverMessage: detail },
            );
        case 413:
            return new PollinationsError(
                "The photos were too large. Try smaller photos.",
                { code: "TOO_LARGE", status, serverMessage: detail },
            );
        case 422:
            return new PollinationsError(
                "Pollinations declined this edit. Use clear photos of one adult and keep the request simple, then try again.",
                { code: "REFUSED", status, serverMessage: detail },
            );
        case 429:
            return new PollinationsError(
                retryAfter
                    ? `Too many requests. Wait ${retryAfter} seconds and try again.`
                    : "Too many requests. Wait a moment and try again.",
                { code: "RATE_LIMITED", status, retryAfter, serverMessage: detail },
            );
        default:
            if (status >= 500) {
                return new PollinationsError(
                    "Pollinations is busy right now. Try again in a moment.",
                    { code: "SERVER", status, serverMessage: detail },
                );
            }
            return new PollinationsError(
                detail
                    ? `Pollinations error: ${detail}.`
                    : `Pollinations error (HTTP ${status}).`,
                { code: "API_ERROR", status, serverMessage: detail },
            );
    }
}

/**
 * Send the try-on edit request with the shopper's scoped key.
 * Never logs or returns the key. Returns {dataUrl, imageUrl?, seed, usage}.
 */
export async function requestTryOn({
    token,
    productDataUrl,
    personDataUrl,
    wish = "",
    seed,
    fetchImpl = fetch,
} = {}) {
    if (!token) {
        throw new PollinationsError("Sign in with Pollinations first.", {
            code: "NOT_SIGNED_IN",
            status: 401,
        });
    }
    const body = buildTryOnRequest({
        productDataUrl,
        personDataUrl,
        wish,
        seed,
    });
    let response;
    try {
        response = await fetchImpl(`${GEN_URL}/v1/images/edits`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            body: JSON.stringify(body),
        });
    } catch (error) {
        if (error?.name === "AbortError") throw error;
        throw new PollinationsError(
            "Can't reach Pollinations. Check your connection and try again.",
            { code: "NETWORK", cause: error },
        );
    }
    const retryAfter = readRetryAfter(response.headers);
    const data = await readJson(response);
    if (!response.ok) throw httpError(response.status, data, retryAfter);

    const item = Array.isArray(data?.data) ? data.data[0] : null;
    const dataUrl = dataUrlFromBase64(item?.b64_json);
    if (dataUrl) {
        return { dataUrl, imageUrl: null, seed: body.seed, usage: data.usage ?? null };
    }
    if (item && typeof item.url === "string" && /^https:\/\//.test(item.url)) {
        return {
            dataUrl: null,
            imageUrl: item.url,
            seed: body.seed,
            usage: data.usage ?? null,
        };
    }
    throw new PollinationsError(
        "Pollinations returned no image. Try again.",
        { code: "EMPTY_IMAGE" },
    );
}
