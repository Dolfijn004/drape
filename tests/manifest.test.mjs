// Static safety and packaging checks: manifest, permissions, CSP, icons,
// zip contents, secrets, docs page, README credit and screenshot rules.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
    existsSync,
    readFileSync,
    readdirSync,
    statSync,
} from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel));
const text = (rel) => readFileSync(path.join(root, rel), "utf8");

function pngSize(buffer) {
    assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function walk(dir, base = dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".git", ".build"].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, base, out);
        else out.push(path.relative(base, full));
    }
    return out;
}

const manifest = JSON.parse(text("extension/manifest.json"));

test("manifest is MV3 with least-privilege permissions and CSP", () => {
    assert.equal(manifest.manifest_version, 3);
    assert.match(manifest.name, /^Drape/);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    assert.ok(manifest.description.length > 20);
    assert.ok(manifest.description.length <= 132, "description must fit the store limit");
    assert.deepEqual(
        [...manifest.permissions].sort(),
        ["activeTab", "contextMenus", "scripting", "storage"],
    );
    assert.deepEqual([...manifest.host_permissions].sort(), [
        "https://enter.pollinations.ai/*",
        "https://gen.pollinations.ai/*",
    ]);
    assert.equal(
        manifest.content_security_policy.extension_pages,
        "script-src 'self'; object-src 'self'",
    );
    assert.equal(manifest.background.service_worker, "background.js");
    assert.ok(!("key" in manifest), "no fixed extension key");
    assert.ok(!("web_accessible_resources" in manifest));
    const raw = JSON.stringify(manifest);
    assert.doesNotMatch(raw, /<all_urls>|"tabs"|webRequest|cookies|clipboard/);
});

test("all manifest files exist and icons have the advertised sizes", () => {
    const icons = manifest.icons;
    for (const [size, rel] of Object.entries(icons)) {
        assert.ok(existsSync(path.join(root, "extension", rel)), rel);
        const { width, height } = pngSize(read(`extension/${rel}`));
        assert.equal(width, Number(size), rel);
        assert.equal(height, Number(size), rel);
        assert.equal(manifest.action.default_icon[size], rel);
    }
    for (const rel of [
        "background.js",
        "picker.js",
        "app.html",
        "app.css",
        "app.js",
        "lib/pollinations.js",
        "lib/images.js",
        "fonts/fraunces-roman.woff2",
        "fonts/fraunces-italic.woff2",
        "fonts/OFL.txt",
    ]) {
        assert.ok(existsSync(path.join(root, "extension", rel)), rel);
    }
});

test("extension pages have no inline scripts, remote code or eval", () => {
    const html = text("extension/app.html");
    assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)/i);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
    for (const match of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
        assert.ok(!/^(https?:)?\/\//.test(match[1]), "remote script");
        assert.ok(existsSync(path.join(root, "extension", match[1])));
    }
    for (const match of html.matchAll(/<link[^>]*\bhref="([^"]+)"/g)) {
        const href = match[1];
        if (/^(https?:)?\/\//.test(href) || href.startsWith("#")) continue;
        assert.ok(existsSync(path.join(root, "extension", href)), href);
    }
    const jsFiles = walk(path.join(root, "extension")).filter((f) =>
        f.endsWith(".js"),
    );
    for (const rel of jsFiles) {
        const source = text(`extension/${rel}`);
        assert.doesNotMatch(source, /\beval\s*\(/, rel);
        assert.doesNotMatch(source, /\bnew\s+Function\b/, rel);
        assert.doesNotMatch(source, /import\s*\(\s*["'`]https?:/, rel);
        assert.doesNotMatch(source, /\bfetch\s*\(\s*["'`]https?:\/\/(?!gen\.pollinations\.ai|enter\.pollinations\.ai)/, rel);
    }
});

test("tokens stay out of localStorage and keys stay out of the code", () => {
    for (const rel of [
        "extension/app.js",
        "extension/background.js",
        "extension/picker.js",
        "extension/lib/pollinations.js",
        "extension/lib/images.js",
        "docs/app/demo.js",
        "docs/app/pollinations.js",
        "docs/app/images.js",
    ]) {
        const source = text(rel);
        assert.ok(!source.includes("localStorage"), `${rel} must not use localStorage`);
    }
    const app = text("extension/app.js");
    assert.match(app, /api\.storage\.session/);
    assert.match(app, /"drape\.token"/);
    const demo = text("docs/app/demo.js");
    assert.match(demo, /sessionStorage/);
    assert.match(demo, /location\.assign\(url\)/);

    const secretPattern = /\b(?:sk|pk)_[A-Za-z0-9]{20,}\b/;
    const signInText = /Bearer\s+sk_[A-Za-z0-9]{8,}/;
    for (const rel of walk(root)) {
        if (!/\.(js|mjs|json|html|css|md|yml|yaml|txt)$/.test(rel)) continue;
        if (rel === "tests/manifest.test.mjs") continue;
        const source = text(rel);
        assert.ok(!secretPattern.test(source), `possible secret in ${rel}`);
        assert.ok(!signInText.test(source), `possible secret in ${rel}`);
    }
});

test("docs/app shared modules match extension/lib exactly", () => {
    for (const file of ["pollinations.js", "images.js"]) {
        assert.equal(
            text(`docs/app/${file}`),
            text(`extension/lib/${file}`),
            `${file} is out of sync; run npm run build`,
        );
    }
});

test("extension zip contains only the runtime files, at one top-level folder", () => {
    const zipPath = path.join(root, "docs", "drape-extension.zip");
    assert.ok(existsSync(zipPath), "run npm run build first");
    execFileSync("unzip", ["-t", "-q", zipPath]);
    const entries = execFileSync("unzip", ["-Z1", zipPath], {
        encoding: "utf8",
    })
        .trim()
        .split("\n")
        .filter(Boolean);
    for (const entry of entries) {
        assert.ok(entry.startsWith("drape-extension/"), entry);
    }
    for (const required of [
        "drape-extension/manifest.json",
        "drape-extension/background.js",
        "drape-extension/picker.js",
        "drape-extension/app.html",
        "drape-extension/app.js",
        "drape-extension/app.css",
        "drape-extension/lib/pollinations.js",
        "drape-extension/lib/images.js",
        "drape-extension/icons/icon16.png",
        "drape-extension/icons/icon128.png",
        "drape-extension/fonts/fraunces-roman.woff2",
    ]) {
        assert.ok(entries.includes(required), `missing ${required}`);
    }
    const forbidden = entries.filter((entry) =>
        /(^drape-extension\/(tests|scripts|README|store|docs|\.git)|\/(test|spec)\b|\.map$)/i.test(
            entry,
        ),
    );
    assert.deepEqual(forbidden, []);
    const manifestInZip = execFileSync(
        "unzip",
        ["-p", zipPath, "drape-extension/manifest.json"],
        { encoding: "utf8" },
    );
    assert.equal(manifestInZip, text("extension/manifest.json"));
    assert.ok(statSync(zipPath).size < 2 * 1024 * 1024, "zip should stay small");
});

test("extension JS uses one browser/chrome API shim, so both engines work", () => {
    const stripComments = (source) =>
        source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const rel of ["app.js", "background.js", "picker.js"]) {
        const code = stripComments(text(`extension/${rel}`));
        assert.match(
            code,
            /const api = globalThis\.browser \?\? globalThis\.chrome;/,
            `${rel} must use the browser/chrome shim`,
        );
        assert.doesNotMatch(
            code,
            /\bchrome\s*\./,
            `${rel} must call extension APIs through api.*`,
        );
    }
    const bg = text("extension/background.js");
    assert.doesNotMatch(bg, /removeAll\(\s*\(\)\s*=>/);
    assert.match(bg, /await api\.contextMenus\.removeAll\(\)/);
});

test("Firefox build is an event page with a gecko id; Chromium zip stays MV3", () => {
    const chromiumZip = path.join(root, "docs", "drape-extension.zip");
    const firefoxZip = path.join(root, "docs", "drape-extension-firefox.zip");
    const firefoxAmoZip = path.join(root, "docs", "drape-extension-firefox-amo.zip");
    assert.ok(existsSync(chromiumZip), "run npm run build first");
    assert.ok(existsSync(firefoxZip), "run npm run build first");
    assert.ok(existsSync(firefoxAmoZip), "run npm run build first");

    const chromiumManifest = JSON.parse(
        execFileSync("unzip", ["-p", chromiumZip, "drape-extension/manifest.json"], {
            encoding: "utf8",
        }),
    );
    assert.equal(chromiumManifest.background.service_worker, "background.js");
    assert.ok(!("browser_specific_settings" in chromiumManifest));
    assert.equal(chromiumManifest.minimum_chrome_version, "112");

    const entries = execFileSync("unzip", ["-Z1", firefoxZip], {
        encoding: "utf8",
    })
        .trim()
        .split("\n")
        .filter(Boolean);
    // Firefox packages must have manifest.json at the zip root (AMO layout).
    for (const entry of entries) {
        assert.ok(!entry.startsWith("drape-extension-firefox/"), entry);
    }
    for (const required of [
        "manifest.json",
        "background.js",
        "picker.js",
        "app.html",
        "app.js",
        "app.css",
        "lib/pollinations.js",
        "lib/images.js",
        "icons/icon128.png",
        "fonts/fraunces-roman.woff2",
    ]) {
        assert.ok(entries.includes(required), `missing ${required}`);
    }
    const forbidden = entries.filter((entry) =>
        /(^(tests|scripts|README|store|docs|\.git)|\/(test|spec)\b|\.map$)/i.test(
            entry,
        ),
    );
    assert.deepEqual(forbidden, []);

    const firefoxManifest = JSON.parse(
        execFileSync("unzip", ["-p", firefoxZip, "manifest.json"], {
            encoding: "utf8",
        }),
    );
    assert.equal(firefoxManifest.manifest_version, 3);
    assert.deepEqual(firefoxManifest.background, { scripts: ["background.js"] });
    assert.ok(!("service_worker" in firefoxManifest.background));
    assert.ok(!("minimum_chrome_version" in firefoxManifest));
    assert.match(
        firefoxManifest.browser_specific_settings.gecko.id,
        /^[\w.+-]+@[\w.-]+$/,
    );
    const gecko = firefoxManifest.browser_specific_settings.gecko;
    assert.match(gecko.strict_min_version, /^\d+(\.\d+)*$/);
    // Firefox 140 is the first version with built-in data collection consent.
    assert.ok(Number(gecko.strict_min_version) >= 140, gecko.strict_min_version);
    assert.deepEqual(
        [...gecko.data_collection_permissions.required].sort(),
        ["personallyIdentifyingInfo", "websiteContent"],
    );
    assert.ok(
        Number(firefoxManifest.browser_specific_settings.gecko_android.strict_min_version) >=
            142,
        "gecko_android needs Firefox 142+ for data collection consent",
    );
    for (const key of [
        "name",
        "version",
        "permissions",
        "host_permissions",
        "icons",
        "action",
        "content_security_policy",
    ]) {
        assert.deepEqual(firefoxManifest[key], manifest[key], key);
    }
    assert.ok(
        statSync(firefoxZip).size < 2 * 1024 * 1024,
        "Firefox zip should stay small",
    );

    // The AMO upload is the same Firefox build with the manifest at the root.
    const amoEntries = execFileSync("unzip", ["-Z1", firefoxAmoZip], {
        encoding: "utf8",
    })
        .trim()
        .split("\n")
        .filter(Boolean);
    assert.deepEqual(amoEntries, entries);
    assert.deepEqual(
        JSON.parse(
            execFileSync("unzip", ["-p", firefoxAmoZip, "manifest.json"], {
                encoding: "utf8",
            }),
        ),
        firefoxManifest,
    );
    assert.ok(
        statSync(firefoxAmoZip).size < 2 * 1024 * 1024,
        "AMO zip should stay small",
    );
});

test("live site shows the demo, install steps, download and credit", () => {
    const html = text("docs/index.html");
    assert.match(html, /<title>Drape — Try it on before you buy<\/title>/);
    assert.match(html, /href="drape-extension\.zip"[^>]*download|download[^>]*href="drape-extension\.zip"/);
    assert.match(
        html,
        /href="drape-extension-firefox\.zip"[^>]*download|download[^>]*href="drape-extension-firefox\.zip"/,
    );
    assert.match(html, /Load unpacked/);
    assert.match(html, /Developer mode/);
    assert.match(html, /about:debugging/);
    assert.match(html, /Firefox/);
    assert.match(html, /app\/demo\.js/);
    assert.match(
        html,
        /href="https:\/\/pollinations\.ai\/\?ref=badge"[\s\S]{0,160}badge-made-with\.svg/,
    );
    assert.match(html, /samples\/result\.jpg/);
    for (const rel of [
        "docs/app/demo.js",
        "docs/app/pollinations.js",
        "docs/app/images.js",
        "docs/site.css",
        "docs/assets/badge-made-with.svg",
        "docs/assets/fonts/fraunces-roman.woff2",
        "docs/samples/person.jpg",
        "docs/samples/product.jpg",
        "docs/samples/result.jpg",
    ]) {
        assert.ok(existsSync(path.join(root, rel)), rel);
    }
    for (const sample of ["person.jpg", "product.jpg", "result.jpg"]) {
        const bytes = read(`docs/samples/${sample}`);
        assert.equal(bytes[0], 0xff);
        assert.equal(bytes[1], 0xd8);
        assert.ok(bytes.length < 300 * 1024, `${sample} too large`);
    }
    const demoJs = text("docs/app/demo.js");
    const client = text("docs/app/pollinations.js");
    assert.match(demoJs, /beginOAuthLogin/);
    assert.match(demoJs, /completeOAuthLogin/);
    assert.match(demoJs, /requestTryOn/);
    assert.match(client, /"https:\/\/gen\.pollinations\.ai"/);
    assert.match(client, /"https:\/\/enter\.pollinations\.ai"/);
    assert.match(client, /\/v1\/images\/edits/);
    assert.match(client, /\/authorize/);
    assert.match(client, /\/api\/device\/code/);
    assert.match(client, /black-forest-labs\/flux\.2-klein-4b/);
    const appJs = text("extension/app.js");
    assert.match(appJs, /startDeviceLogin/);
    assert.match(appJs, /waitForDeviceToken/);
    assert.match(appJs, /requestTryOn/);
    assert.doesNotMatch(text("docs/index.html"), /TODO|FIXME|lorem ipsum/i);
});

test("README has the mandatory badge, live URL, model and install steps", () => {
    const readme = text("README.md");
    assert.ok(
        readme.includes(
            "[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)",
        ),
        "README needs the official badge linked to pollinations.ai",
    );
    assert.match(readme, /https:\/\/dolfijn004\.github\.io\/drape\//);
    assert.match(readme, /https:\/\/github\.com\/Dolfijn004\/drape/);
    assert.match(readme, /black-forest-labs\/flux\.2-klein-4b/);
    assert.match(readme, /Load unpacked/);
    assert.match(readme, /drape-extension-firefox\.zip/);
    assert.match(readme, /drape-extension-firefox-amo\.zip/);
    assert.match(readme, /data_collection_permissions/);
    assert.match(readme, /about:debugging/);
    assert.match(readme, /23943/);
    assert.ok(existsSync(path.join(root, "docs/screenshot.png")));
    assert.ok(existsSync(path.join(root, "PRIVACY.md")));
});

test("screenshot is a real 16:9 PNG within submission limits", () => {
    const buffer = read("docs/screenshot.png");
    const { width, height } = pngSize(buffer);
    assert.equal(width, 1600);
    assert.equal(height, 900);
    assert.equal(width / height, 16 / 9);
    assert.ok(buffer.length < 5 * 1024 * 1024);
    const store = pngSize(read("store/screenshot-1280x800.png"));
    assert.deepEqual(store, { width: 1280, height: 800 });
    assert.ok(existsSync(path.join(root, "docs/demo-screenshot.png")));
    const demoShot = pngSize(read("docs/demo-screenshot.png"));
    assert.equal(demoShot.width / demoShot.height, 16 / 9);
});

test("store listing package is prepared without claiming publication", () => {
    for (const rel of [
        "store/LISTING.md",
        "store/promo-440x280.png",
        "store/icon-128.png",
        "store/PRIVACY.md",
    ]) {
        assert.ok(existsSync(path.join(root, rel)), rel);
    }
    const promo = pngSize(read("store/promo-440x280.png"));
    assert.deepEqual(promo, { width: 440, height: 280 });
    const icon = pngSize(read("store/icon-128.png"));
    assert.deepEqual(icon, { width: 128, height: 128 });
    const listing = text("store/LISTING.md");
    assert.match(listing, /Chrome Web Store/);
    assert.match(listing, /Microsoft Edge Add-ons/);
    assert.match(listing, /drape-extension-firefox-amo\.zip/);
    assert.match(listing, /data_collection_permissions/);
    assert.match(listing, /not (yet )?published|not published/i);
});
