// Drape build: validate the Chromium manifest, derive the Firefox manifest
// from the same sources, sync the shared modules used by the web demo, and
// package both extensions:
//   docs/drape-extension.zip               Chromium (service worker)
//   docs/drape-extension-firefox.zip       Firefox (event page, gecko id)
//   docs/drape-extension-firefox-amo.zip   Firefox AMO submission copy (same build)
// Zero npm dependencies; needs `zip` and `unzip`.

import { execFileSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extDir = path.join(root, "extension");
const docsDir = path.join(root, "docs");
const docsApp = path.join(docsDir, "app");

function fail(message) {
    console.error(`build failed: ${message}`);
    process.exit(1);
}

function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
        fail(`${path.relative(root, file)} is not valid JSON: ${error.message}`);
    }
}

const manifest = readJson(path.join(extDir, "manifest.json"));
if (manifest.manifest_version !== 3) fail("manifest_version must be 3");

// Firefox overlay: same base manifest, but an event page instead of a service
// worker, plus the gecko id and minimum version. Chromium-only keys are dropped.
const firefoxOverlay = readJson(path.join(extDir, "manifest.firefox.json"));
const firefoxManifest = structuredClone(manifest);
delete firefoxManifest.minimum_chrome_version;
for (const [key, value] of Object.entries(firefoxOverlay)) {
    firefoxManifest[key] = value;
}
if (
    !Array.isArray(firefoxManifest.background?.scripts) ||
    firefoxManifest.background.scripts[0] !== "background.js" ||
    "service_worker" in firefoxManifest.background
) {
    fail("Firefox manifest needs background.scripts and no service_worker");
}
if (!firefoxManifest.browser_specific_settings?.gecko?.id) {
    fail("Firefox manifest needs browser_specific_settings.gecko.id");
}
if (
    !Array.isArray(
        firefoxManifest.browser_specific_settings.gecko
            .data_collection_permissions?.required,
    ) ||
    firefoxManifest.browser_specific_settings.gecko.data_collection_permissions
        .required.length === 0
) {
    fail("Firefox manifest needs data_collection_permissions.required");
}

const referenced = [
    manifest.background?.service_worker,
    firefoxManifest.background?.scripts?.[0],
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
];
for (const rel of referenced) {
    if (!rel || !existsSync(path.join(extDir, rel))) {
        fail(`missing file referenced by manifest: ${rel}`);
    }
}
const requiredFiles = [
    "manifest.json",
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
];
for (const rel of requiredFiles) {
    if (!existsSync(path.join(extDir, rel))) {
        fail(`missing extension file: ${rel}`);
    }
}

// The web demo imports the same Pollinations client and image helpers as the
// extension. Keep the copies in docs/app identical.
mkdirSync(docsApp, { recursive: true });
for (const file of ["pollinations.js", "images.js"]) {
    cpSync(path.join(extDir, "lib", file), path.join(docsApp, file));
}

const entries = [
    "manifest.json",
    "background.js",
    "picker.js",
    "app.html",
    "app.css",
    "app.js",
    "lib",
    "icons",
    "fonts",
];

// Chromium zip keeps a top-level folder so "Load unpacked" after unzipping
// points at one clean folder. The Firefox package is a standard add-on zip
// with manifest.json at its root, so it passes addons-linter and Firefox's
// "Load Temporary Add-on" can select the zip directly.
const buildDir = path.join(root, ".build");
rmSync(buildDir, { recursive: true, force: true });

function stageBuild(stage, manifestOverride) {
    mkdirSync(stage, { recursive: true });
    for (const entry of entries) {
        cpSync(path.join(extDir, entry), path.join(stage, entry), {
            recursive: true,
        });
    }
    if (manifestOverride) {
        writeFileSync(
            path.join(stage, "manifest.json"),
            `${JSON.stringify(manifestOverride, null, 2)}\n`,
        );
    }
}

function zipBuild(name, stageDir, topLevel) {
    const zipPath = path.join(docsDir, `${name}.zip`);
    rmSync(zipPath, { force: true });
    execFileSync(
        "zip",
        ["-X", "-r", "-q", zipPath, ...(topLevel ? [name] : ["."])],
        { cwd: stageDir },
    );
    execFileSync("unzip", ["-t", "-q", zipPath]);
    return `docs/${name}.zip (${(statSync(zipPath).size / 1024).toFixed(1)} kB)`;
}

stageBuild(path.join(buildDir, "drape-extension"));
const chromiumZip = zipBuild("drape-extension", buildDir, true);

stageBuild(path.join(buildDir, "firefox"), firefoxManifest);
const firefoxZip = zipBuild("drape-extension-firefox", path.join(buildDir, "firefox"), false);
const firefoxAmoZip = zipBuild(
    "drape-extension-firefox-amo",
    path.join(buildDir, "firefox"),
    false,
);
rmSync(buildDir, { recursive: true, force: true });

console.log(
    `Built ${chromiumZip}, ${firefoxZip} and ${firefoxAmoZip}, and synced docs/app modules.`,
);
