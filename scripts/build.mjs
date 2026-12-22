// Drape build: validate the manifest, sync the shared modules used by the web
// demo, and package the Chromium extension into docs/drape-extension.zip.
// Zero npm dependencies; needs `zip` and `unzip`.

import { execFileSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    statSync,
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

let manifest;
try {
    manifest = JSON.parse(
        readFileSync(path.join(extDir, "manifest.json"), "utf8"),
    );
} catch (error) {
    fail(`extension/manifest.json is not valid JSON: ${error.message}`);
}
if (manifest.manifest_version !== 3) fail("manifest_version must be 3");

const referenced = [
    manifest.background?.service_worker,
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

// Package with a top-level drape-extension/ folder so "Load unpacked" after
// unzipping points at one clean folder.
const buildDir = path.join(root, ".build");
const stage = path.join(buildDir, "drape-extension");
rmSync(buildDir, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const entry of [
    "manifest.json",
    "background.js",
    "picker.js",
    "app.html",
    "app.css",
    "app.js",
    "lib",
    "icons",
    "fonts",
]) {
    cpSync(path.join(extDir, entry), path.join(stage, entry), {
        recursive: true,
    });
}
const zipPath = path.join(docsDir, "drape-extension.zip");
rmSync(zipPath, { force: true });
execFileSync("zip", ["-X", "-r", "-q", zipPath, "drape-extension"], {
    cwd: buildDir,
});
execFileSync("unzip", ["-t", "-q", zipPath]);
rmSync(buildDir, { recursive: true, force: true });

const size = statSync(zipPath).size;
console.log(
    `Built docs/drape-extension.zip (${(size / 1024).toFixed(1)} kB) and synced docs/app modules.`,
);
