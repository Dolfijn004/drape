// Unit and integration tests for the shared Pollinations client, with mocked
// HTTP responses for loading, refusal, rate limit, empty image and auth states.

import assert from "node:assert/strict";
import test from "node:test";

import {
    DEFAULT_COST_USD,
    DEFAULT_MODEL,
    ENTER_URL,
    GEN_URL,
    PollinationsError,
    beginOAuthLogin,
    buildTryOnPrompt,
    buildTryOnRequest,
    completeOAuthLogin,
    costFromModel,
    fetchModelInfo,
    formatUsd,
    isModelUsable,
    normalizeWish,
    pollDeviceToken,
    requestTryOn,
    sha256Base64Url,
    startDeviceLogin,
    waitForDeviceToken,
} from "../extension/lib/pollinations.js";
import { fitDimensions } from "../extension/lib/images.js";

const PRODUCT = "data:image/jpeg;base64,AAAA";
const PERSON = "data:image/jpeg;base64,BBBB";
const TOKEN = "user-token-for-tests";

function jsonResponse(body, { status = 200, headers = {} } = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", ...headers },
    });
}

function fakeFetch(handler) {
    const calls = [];
    const fn = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        return handler(String(url), init, calls.length - 1);
    };
    fn.calls = calls;
    return fn;
}

function validJpegBase64() {
    return Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(48).fill(0)]).toString(
        "base64",
    );
}

function memoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key),
        map,
    };
}

/* ------------------------------ request shape ---------------------------- */

test("buildTryOnRequest sends product first, shopper second, standard model", () => {
    const body = buildTryOnRequest({
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
        wish: "  navy   blue, size M  ",
        seed: 42,
    });
    assert.equal(body.model, DEFAULT_MODEL);
    assert.equal(body.model, "black-forest-labs/flux.2-klein-4b");
    assert.equal(body.image.length, 2);
    assert.equal(body.image[0].image_url, PRODUCT);
    assert.equal(body.image[1].image_url, PERSON);
    assert.equal(body.size, "1024x1024");
    assert.equal(body.response_format, "b64_json");
    assert.equal(body.seed, 42);
    assert.match(body.prompt, /Photo 1 is the product\. Photo 2 is the shopper\./);
    assert.match(body.prompt, /Shopper's request: navy blue, size M\./);
    assert.match(body.prompt, /Do not add text, captions or watermarks\./);
});

test("buildTryOnRequest omits the wish line when empty and makes a fresh seed", () => {
    const body = buildTryOnRequest({
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
    });
    assert.doesNotMatch(body.prompt, /Shopper's request/);
    assert.ok(Number.isInteger(body.seed));
    assert.ok(body.seed >= 0 && body.seed <= 2147483647);
    const second = buildTryOnRequest({
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
    });
    assert.ok(Number.isInteger(second.seed));
});

test("buildTryOnRequest rejects missing photos", () => {
    assert.throws(
        () => buildTryOnRequest({ personDataUrl: PERSON }),
        (error) => error.code === "MISSING_PRODUCT",
    );
    assert.throws(
        () => buildTryOnRequest({ productDataUrl: PRODUCT }),
        (error) => error.code === "MISSING_PERSON",
    );
});

test("normalizeWish collapses whitespace and caps length", () => {
    assert.equal(normalizeWish("  navy \n blue  "), "navy blue");
    assert.equal(normalizeWish(undefined), "");
    assert.equal(normalizeWish("x".repeat(500)).length, 160);
    assert.equal(buildTryOnPrompt("").includes("Shopper's request"), false);
});

/* ------------------------------ requestTryOn ----------------------------- */

test("requestTryOn sends bearer token, JSON body and returns a JPEG data URL", async () => {
    const fetchImpl = fakeFetch(() =>
        jsonResponse({ data: [{ b64_json: validJpegBase64() }] }),
    );
    const result = await requestTryOn({
        token: TOKEN,
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
        wish: "for a wedding",
        seed: 777,
        fetchImpl,
    });
    assert.equal(fetchImpl.calls.length, 1);
    const call = fetchImpl.calls[0];
    assert.equal(call.url, `${GEN_URL}/v1/images/edits`);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.init.headers["Content-Type"], "application/json");
    const body = JSON.parse(call.init.body);
    assert.equal(body.model, DEFAULT_MODEL);
    assert.equal(body.image.length, 2);
    assert.equal(body.response_format, "b64_json");
    assert.equal(body.seed, 777);
    assert.match(result.dataUrl, /^data:image\/jpeg;base64,\/9j\//);
    assert.equal(result.seed, 777);
});

test("requestTryOn detects PNG output", async () => {
    const png = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(1),
    ]).toString("base64");
    const result = await requestTryOn({
        token: TOKEN,
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
        fetchImpl: fakeFetch(() => jsonResponse({ data: [{ b64_json: png }] })),
    });
    assert.match(result.dataUrl, /^data:image\/png;base64,iVBOR/);
});

test("requestTryOn refuses to call without a token", async () => {
    const fetchImpl = fakeFetch(() => jsonResponse({}));
    await assert.rejects(
        requestTryOn({
            productDataUrl: PRODUCT,
            personDataUrl: PERSON,
            fetchImpl,
        }),
        (error) => error.code === "NOT_SIGNED_IN" && error.status === 401,
    );
    assert.equal(fetchImpl.calls.length, 0);
});

test("requestTryOn maps refusals (422) to REFUSED", async () => {
    const fetchImpl = fakeFetch(() =>
        jsonResponse(
            {
                success: false,
                error: {
                    message: "The prompt was refused by the safety filter.",
                    code: "UNPROCESSABLE_ENTITY",
                },
            },
            { status: 422 },
        ),
    );
    await assert.rejects(
        requestTryOn({
            token: TOKEN,
            productDataUrl: PRODUCT,
            personDataUrl: PERSON,
            fetchImpl,
        }),
        (error) => {
            assert.ok(error instanceof PollinationsError);
            assert.equal(error.code, "REFUSED");
            assert.equal(error.status, 422);
            assert.match(error.message, /declined this edit/i);
            assert.match(error.serverMessage, /safety filter/);
            return true;
        },
    );
});

test("requestTryOn maps rate limits (429) and reads Retry-After", async () => {
    const fetchImpl = fakeFetch(() =>
        jsonResponse(
            { error: { message: "Too many requests", code: "RATE_LIMITED" } },
            { status: 429, headers: { "retry-after": "17" } },
        ),
    );
    await assert.rejects(
        requestTryOn({
            token: TOKEN,
            productDataUrl: PRODUCT,
            personDataUrl: PERSON,
            fetchImpl,
        }),
        (error) =>
            error.code === "RATE_LIMITED" &&
            error.status === 429 &&
            error.retryAfter === 17 &&
            /17 seconds/.test(error.message),
    );
});

test("requestTryOn maps balance, auth, permission, size, server and network errors", async () => {
    const cases = [
        [401, { error: { message: "Invalid API key" } }, "AUTH_EXPIRED"],
        [402, { error: { message: "Insufficient balance" } }, "NO_BALANCE"],
        [403, { error: { message: "No permission" } }, "FORBIDDEN"],
        [413, { error: { message: "Too large" } }, "TOO_LARGE"],
        [503, { error: { message: "Upstream down" } }, "SERVER"],
        [400, { error: { message: "image is required" } }, "BAD_REQUEST"],
    ];
    for (const [status, body, code] of cases) {
        await assert.rejects(
            requestTryOn({
                token: TOKEN,
                productDataUrl: PRODUCT,
                personDataUrl: PERSON,
                fetchImpl: fakeFetch(() => jsonResponse(body, { status })),
            }),
            (error) => error.code === code && error.status === status,
            `status ${status}`,
        );
    }

    await assert.rejects(
        requestTryOn({
            token: TOKEN,
            productDataUrl: PRODUCT,
            personDataUrl: PERSON,
            fetchImpl: async () => {
                throw new TypeError("Failed to fetch");
            },
        }),
        (error) => error.code === "NETWORK",
    );
});

test("requestTryOn treats malformed JSON on success as an empty image", async () => {
    await assert.rejects(
        requestTryOn({
            token: TOKEN,
            productDataUrl: PRODUCT,
            personDataUrl: PERSON,
            fetchImpl: fakeFetch(
                () => new Response("not json", { status: 200 }),
            ),
        }),
        (error) => error.code === "EMPTY_IMAGE",
    );
});

test("requestTryOn rejects empty image responses with EMPTY_IMAGE", async () => {
    const payloads = [
        {},
        { data: [] },
        { data: [{}] },
        { data: [{ b64_json: "" }] },
        { data: [{ b64_json: "abc" }] },
        { data: [{ b64_json: "!!!not-base64!!!" }] },
    ];
    for (const payload of payloads) {
        await assert.rejects(
            requestTryOn({
                token: TOKEN,
                productDataUrl: PRODUCT,
                personDataUrl: PERSON,
                fetchImpl: fakeFetch(() => jsonResponse(payload)),
            }),
            (error) =>
                error.code === "EMPTY_IMAGE" &&
                /returned no image/i.test(error.message),
            JSON.stringify(payload),
        );
    }
});

test("requestTryOn falls back to a stored media URL when the API returns one", async () => {
    const result = await requestTryOn({
        token: TOKEN,
        productDataUrl: PRODUCT,
        personDataUrl: PERSON,
        fetchImpl: fakeFetch(() =>
            jsonResponse({
                data: [{ url: "https://media.pollinations.ai/abc" }],
            }),
        ),
    });
    assert.equal(result.dataUrl, null);
    assert.equal(result.imageUrl, "https://media.pollinations.ai/abc");
});

/* ------------------------------- model info ------------------------------ */

test("fetchModelInfo reads the live model row and cost", async () => {
    const model = {
        id: DEFAULT_MODEL,
        title: "FLUX.2 Klein 4B",
        paid_only: false,
        flat_rate: true,
        pricing: { currency: "pollen", completionImageTokens: "0.005" },
        input_modalities: ["text", "image"],
        output_modalities: ["image"],
        supported_endpoints: ["/v1/images/generations", "/v1/images/edits"],
        max_reference_images: 10,
        health: { status: "healthy" },
    };
    const fetchImpl = fakeFetch(() => jsonResponse(model));
    const info = await fetchModelInfo(fetchImpl);
    assert.equal(fetchImpl.calls[0].url, `${GEN_URL}/v1/models/${DEFAULT_MODEL}`);
    assert.equal(info.costUsd, 0.005);
    assert.equal(info.maxReferenceImages, 10);
    assert.equal(isModelUsable(info), true);
});

test("isModelUsable rejects paid-only, edit-less and single-reference models", () => {
    const base = {
        paidOnly: false,
        supportsEdits: true,
        supportsImageInput: true,
        maxReferenceImages: 10,
    };
    assert.equal(isModelUsable(base), true);
    assert.equal(isModelUsable({ ...base, paidOnly: true }), false);
    assert.equal(isModelUsable({ ...base, supportsEdits: false }), false);
    assert.equal(isModelUsable({ ...base, supportsImageInput: false }), false);
    assert.equal(isModelUsable({ ...base, maxReferenceImages: 1 }), false);
    assert.equal(isModelUsable(null), false);
});

test("fetchModelInfo reports a failure when the catalog is unreachable", async () => {
    await assert.rejects(
        fetchModelInfo(fakeFetch(() => jsonResponse({}, { status: 500 }))),
        (error) => error.code === "MODEL_INFO" && error.status === 500,
    );
});

test("cost helpers format the flat price", () => {
    assert.equal(
        costFromModel({
            flat_rate: true,
            pricing: { completionImageTokens: "0.005" },
        }),
        0.005,
    );
    assert.equal(
        costFromModel({
            flat_rate: false,
            pricing: { completionImageTokens: "0.00001" },
        }),
        DEFAULT_COST_USD,
    );
    assert.equal(costFromModel(null), DEFAULT_COST_USD);
    assert.equal(formatUsd(0.005), "$0.005");
    assert.equal(formatUsd(0.03), "$0.03");
    assert.equal(formatUsd(0.0006), "$0.0006");
    assert.equal(formatUsd(1.5), "$1.50");
});

/* ------------------------------- device flow ----------------------------- */

test("startDeviceLogin requests a code without a client id and normalizes it", async () => {
    const fetchImpl = fakeFetch(() =>
        jsonResponse({
            device_code: "dev-1",
            user_code: "ABCD-1234",
            verification_uri: "https://enter.pollinations.ai/device",
            verification_uri_complete:
                "https://enter.pollinations.ai/device?user_code=ABCD-1234",
            expires_in: 1800,
            interval: 10,
        }),
    );
    const device = await startDeviceLogin({ fetchImpl });
    assert.equal(fetchImpl.calls[0].url, `${ENTER_URL}/api/device/code`);
    assert.equal(fetchImpl.calls[0].init.method, "POST");
    assert.deepEqual(JSON.parse(fetchImpl.calls[0].init.body), {});
    assert.equal(device.deviceCode, "dev-1");
    assert.equal(device.userCode, "ABCD-1234");
    assert.equal(device.interval, 10);
    assert.equal(device.expiresIn, 1800);
    assert.match(device.verificationUriComplete, /user_code=ABCD-1234/);
});

test("startDeviceLogin passes an optional publishable App Key as client_id", async () => {
    const fetchImpl = fakeFetch(() =>
        jsonResponse({
            device_code: "d",
            user_code: "U",
            verification_uri_complete: "https://enter.pollinations.ai/device",
        }),
    );
    await startDeviceLogin({ clientId: "pk_app", fetchImpl });
    assert.deepEqual(JSON.parse(fetchImpl.calls[0].init.body), {
        client_id: "pk_app",
    });
});

test("startDeviceLogin rejects incomplete or failed responses", async () => {
    await assert.rejects(
        startDeviceLogin({
            fetchImpl: fakeFetch(() => jsonResponse({ device_code: "x" })),
        }),
        (error) => error.code === "BAD_RESPONSE",
    );
    await assert.rejects(
        startDeviceLogin({
            fetchImpl: fakeFetch(() => jsonResponse({}, { status: 500 })),
        }),
        (error) => error.code === "DEVICE_START" && error.status === 500,
    );
});

test("pollDeviceToken distinguishes pending, slow_down, refusal, expiry and token", async () => {
    assert.deepEqual(
        await pollDeviceToken(
            "dev",
            fakeFetch(() =>
                jsonResponse({ error: "authorization_pending" }, { status: 400 }),
            ),
        ),
        { status: "pending" },
    );
    assert.deepEqual(
        await pollDeviceToken(
            "dev",
            fakeFetch(() => jsonResponse({ error: "slow_down" }, { status: 400 })),
        ),
        { status: "pending", slowDown: true },
    );
    await assert.rejects(
        pollDeviceToken(
            "dev",
            fakeFetch(() => jsonResponse({ error: "access_denied" }, { status: 400 })),
        ),
        (error) => error.code === "ACCESS_DENIED",
    );
    await assert.rejects(
        pollDeviceToken(
            "dev",
            fakeFetch(() => jsonResponse({ error: "expired_token" }, { status: 400 })),
        ),
        (error) => error.code === "DEVICE_EXPIRED",
    );
    await assert.rejects(
        pollDeviceToken(
            "dev",
            fakeFetch(() =>
                jsonResponse({ error: "invalid_grant" }, { status: 400 }),
            ),
        ),
        (error) => error.code === "DEVICE_ERROR",
    );
    const token = await pollDeviceToken(
        "dev",
        fakeFetch(() =>
            jsonResponse({
                access_token: "approved-key",
                token_type: "bearer",
                expires_in: 3600,
                scope: "usage",
            }),
        ),
    );
    assert.deepEqual(token, {
        status: "token",
        token: "approved-key",
        expiresIn: 3600,
        scope: "usage",
    });
});

test("waitForDeviceToken polls through pending and slow_down until approved", async () => {
    const responses = [
        jsonResponse({ error: "authorization_pending" }, { status: 400 }),
        jsonResponse({ error: "slow_down" }, { status: 400 }),
        jsonResponse({ access_token: "approved", expires_in: 60 }),
    ];
    const fetchImpl = fakeFetch(() => responses.shift());
    const sleeps = [];
    const result = await waitForDeviceToken("dev-1", {
        interval: 5,
        expiresAt: Date.now() + 60000,
        fetchImpl,
        sleep: async (ms) => {
            sleeps.push(ms);
        },
    });
    assert.equal(result.token, "approved");
    assert.equal(result.expiresIn, 60);
    assert.deepEqual(sleeps, [5000, 5000, 10000]);
    assert.equal(fetchImpl.calls.length, 3);
});

test("waitForDeviceToken keeps polling after a network error", async () => {
    const fetchImpl = fakeFetch((url, init, index) => {
        if (index === 0) throw new TypeError("offline");
        return jsonResponse({ access_token: "recovered", expires_in: 10 });
    });
    const result = await waitForDeviceToken("dev-1", {
        interval: 0.001,
        expiresAt: Date.now() + 60000,
        fetchImpl,
        sleep: async () => {},
    });
    assert.equal(result.token, "recovered");
    assert.equal(fetchImpl.calls.length, 2);
});

test("waitForDeviceToken stops on refusal, expiry and abort", async () => {
    await assert.rejects(
        waitForDeviceToken("dev", {
            fetchImpl: fakeFetch(() =>
                jsonResponse({ error: "access_denied" }, { status: 400 }),
            ),
            sleep: async () => {},
        }),
        (error) => error.code === "ACCESS_DENIED",
    );
    const fetchImpl = fakeFetch(() => jsonResponse({}));
    await assert.rejects(
        waitForDeviceToken("dev", {
            expiresAt: Date.now() - 1,
            fetchImpl,
            sleep: async () => {},
        }),
        (error) => error.code === "DEVICE_EXPIRED",
    );
    assert.equal(fetchImpl.calls.length, 0);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
        waitForDeviceToken("dev", {
            signal: controller.signal,
            fetchImpl,
            sleep: async () => {},
        }),
        (error) => error.code === "CANCELLED",
    );
});

/* ------------------------------ OAuth PKCE ------------------------------- */

test("beginOAuthLogin builds an /authorize URL with S256 PKCE and state", async () => {
    const storage = memoryStorage();
    const redirectUri = "https://dolfijn004.github.io/drape/";
    const url = new URL(
        await beginOAuthLogin({ redirectUri }, storage),
    );
    assert.equal(url.origin, "https://enter.pollinations.ai");
    assert.equal(url.pathname, "/authorize");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("client_id"), null);
    assert.equal(url.searchParams.get("state"), storage.getItem("drape.oauth.state"));
    const verifier = storage.getItem("drape.oauth.verifier");
    assert.ok(verifier.length >= 43);
    assert.equal(
        url.searchParams.get("code_challenge"),
        await sha256Base64Url(verifier),
    );
});

test("beginOAuthLogin includes client_id when an App Key is configured", async () => {
    const storage = memoryStorage();
    const url = new URL(
        await beginOAuthLogin(
            {
                redirectUri: "https://dolfijn004.github.io/drape/",
                clientId: "pk_app",
            },
            storage,
        ),
    );
    assert.equal(url.searchParams.get("client_id"), "pk_app");
});

test("completeOAuthLogin validates state and exchanges the code with the verifier", async () => {
    const storage = memoryStorage();
    const redirectUri = "https://dolfijn004.github.io/drape/";
    await beginOAuthLogin({ redirectUri }, storage);
    const state = storage.getItem("drape.oauth.state");
    const verifier = storage.getItem("drape.oauth.verifier");
    let seenBody;
    const fetchImpl = fakeFetch((url, init) => {
        assert.equal(url, `${ENTER_URL}/api/oauth/token`);
        assert.equal(init.method, "POST");
        seenBody = init.body;
        return jsonResponse({
            access_token: "oauth-key",
            token_type: "bearer",
            expires_in: 604800,
            scope: "usage",
        });
    });
    const result = await completeOAuthLogin({
        redirectUri,
        search: `?code=one-time&state=${state}`,
        storage,
        fetchImpl,
    });
    assert.equal(result.token, "oauth-key");
    assert.equal(result.expiresIn, 604800);
    assert.ok(seenBody instanceof URLSearchParams);
    assert.equal(seenBody.get("grant_type"), "authorization_code");
    assert.equal(seenBody.get("code"), "one-time");
    assert.equal(seenBody.get("redirect_uri"), redirectUri);
    assert.equal(seenBody.get("code_verifier"), verifier);
    assert.equal(seenBody.get("client_id"), null);
    assert.equal(storage.getItem("drape.oauth.state"), null);
    assert.equal(storage.getItem("drape.oauth.verifier"), null);
});

test("completeOAuthLogin returns null for a non-callback URL", async () => {
    const fetchImpl = fakeFetch(() => jsonResponse({}));
    assert.equal(
        await completeOAuthLogin({
            redirectUri: "https://example.test/",
            search: "",
            storage: memoryStorage(),
            fetchImpl,
        }),
        null,
    );
    assert.equal(fetchImpl.calls.length, 0);
});

test("completeOAuthLogin rejects state mismatch and declined consent", async () => {
    const storage = memoryStorage();
    await beginOAuthLogin(
        { redirectUri: "https://dolfijn004.github.io/drape/" },
        storage,
    );
    await assert.rejects(
        completeOAuthLogin({
            redirectUri: "https://dolfijn004.github.io/drape/",
            search: "?code=abc&state=wrong",
            storage,
            fetchImpl: fakeFetch(() => jsonResponse({})),
        }),
        (error) => error.code === "OAUTH_STATE",
    );

    const storage2 = memoryStorage();
    await beginOAuthLogin(
        { redirectUri: "https://dolfijn004.github.io/drape/" },
        storage2,
    );
    const state = storage2.getItem("drape.oauth.state");
    await assert.rejects(
        completeOAuthLogin({
            redirectUri: "https://dolfijn004.github.io/drape/",
            search: `?error=access_denied&state=${state}`,
            storage: storage2,
            fetchImpl: fakeFetch(() => jsonResponse({})),
        }),
        (error) => error.code === "ACCESS_DENIED",
    );
});

test("completeOAuthLogin maps token endpoint errors", async () => {
    const storage = memoryStorage();
    await beginOAuthLogin(
        { redirectUri: "https://dolfijn004.github.io/drape/" },
        storage,
    );
    const state = storage.getItem("drape.oauth.state");
    await assert.rejects(
        completeOAuthLogin({
            redirectUri: "https://dolfijn004.github.io/drape/",
            search: `?code=expired&state=${state}`,
            storage,
            fetchImpl: fakeFetch(() =>
                jsonResponse(
                    {
                        error: "invalid_grant",
                        error_description: "Authorization code expired",
                    },
                    { status: 400 },
                ),
            ),
        }),
        (error) =>
            error.code === "OAUTH_TOKEN" &&
            /Authorization code expired/.test(error.message),
    );
});

/* ------------------------------ image helpers ---------------------------- */

test("fitDimensions keeps aspect ratio and never upscales", () => {
    assert.deepEqual(fitDimensions(2000, 1000, 1024), { width: 1024, height: 512 });
    assert.deepEqual(fitDimensions(500, 800, 1024), { width: 500, height: 800 });
    assert.deepEqual(fitDimensions(0, 100), { width: 0, height: 0 });
    assert.deepEqual(fitDimensions(NaN, 100), { width: 0, height: 0 });
});
