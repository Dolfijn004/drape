// Live checks against the real Pollinations API. No API key is needed and no
// image is generated, so this spends $0.00 of Pollinations credit.
// Run with: npm run test:live

import assert from "node:assert/strict";

import {
    DEFAULT_MODEL,
    ENTER_URL,
    GEN_URL,
    fetchModelInfo,
    isModelUsable,
    pollDeviceToken,
    sha256Base64Url,
    startDeviceLogin,
} from "../extension/lib/pollinations.js";

async function check(name, fn) {
    try {
        const detail = await fn();
        console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
        return true;
    } catch (error) {
        console.log(`FAIL ${name} — ${error.message}`);
        return false;
    }
}

const results = [];

results.push(
    await check(`default model exists and is usable: ${DEFAULT_MODEL}`, async () => {
        const info = await fetchModelInfo();
        assert.equal(info.id, DEFAULT_MODEL);
        assert.equal(info.paidOnly, false, "model must not be paid-only");
        assert.equal(info.supportsEdits, true, "model must support /v1/images/edits");
        assert.equal(info.supportsImageInput, true, "model must accept image input");
        assert.ok(
            info.maxReferenceImages === null || info.maxReferenceImages >= 2,
            "model must accept 2 reference images",
        );
        assert.ok(info.costUsd > 0, "model must report a positive price");
        assert.ok(isModelUsable(info));
        return `${info.title}, paid_only=false, edits + ${info.maxReferenceImages} refs, flat $${info.costUsd}/image, health ${info.health}`;
    }),
);

results.push(
    await check("default model is listed in the image catalog", async () => {
        const response = await fetch(`${GEN_URL}/image/models`);
        assert.equal(response.status, 200);
        const text = await response.text();
        assert.ok(
            text.includes(`"name":"${DEFAULT_MODEL}"`),
            "model missing from /image/models",
        );
        return `${(text.length / 1024).toFixed(0)} kB catalog scanned`;
    }),
);

results.push(
    await check("device flow issues a code (no client id, no cost)", async () => {
        const device = await startDeviceLogin();
        assert.ok(device.deviceCode && device.userCode);
        assert.match(
            device.verificationUriComplete,
            /^https:\/\/enter\.pollinations\.ai\/device\?user_code=/,
        );
        assert.ok(device.interval >= 1);
        return `user_code=${device.userCode}, interval=${device.interval}s, expires=${device.expiresIn}s`;
    }),
);

results.push(
    await check("device token endpoint reports pending for an unapproved code", async () => {
        const device = await startDeviceLogin();
        const poll = await pollDeviceToken(device.deviceCode);
        assert.equal(poll.status, "pending");
        return "authorization_pending as expected (code left unapproved)";
    }),
);

results.push(
    await check("OAuth authorize page accepts the GitHub Pages redirect", async () => {
        const verifier =
            "drape-live-check-verifier-0123456789-abcdefghijklmnopqrstuvwxyz";
        const challenge = await sha256Base64Url(verifier);
        const params = new URLSearchParams({
            response_type: "code",
            redirect_uri: "https://dolfijn004.github.io/drape/",
            state: "live-check",
            code_challenge: challenge,
            code_challenge_method: "S256",
        });
        const response = await fetch(`${ENTER_URL}/authorize?${params}`, {
            redirect: "manual",
        });
        assert.ok(
            response.status === 200 || response.status === 302,
            `unexpected status ${response.status}`,
        );
        if (response.status === 200) {
            const html = await response.text();
            assert.match(html, /Allow this app|pollinations/i);
        }
        return `HTTP ${response.status}`;
    }),
);

results.push(
    await check("OAuth discovery lists the token and device endpoints", async () => {
        const response = await fetch(
            `${ENTER_URL}/.well-known/oauth-authorization-server`,
        );
        assert.equal(response.status, 200);
        const meta = await response.json();
        assert.equal(meta.authorization_endpoint, `${ENTER_URL}/authorize`);
        assert.equal(meta.token_endpoint, `${ENTER_URL}/api/oauth/token`);
        assert.equal(
            meta.device_authorization_endpoint,
            `${ENTER_URL}/api/device/code`,
        );
        return meta.token_endpoint;
    }),
);

console.log("\nNo image was generated. Pollinations spend for this run: $0.00.");
if (results.some((ok) => !ok)) process.exit(1);
