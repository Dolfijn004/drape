// Drape — browser image helpers shared by the extension page and web demo.
// Photos are re-encoded in the browser before they are stored or sent, which
// strips camera metadata (EXIF/GPS) and keeps requests small.

export const MAX_IMAGE_EDGE = 1024;

/** Fit (width, height) inside a maxEdge box without upscaling. */
export function fitDimensions(width, height, maxEdge = MAX_IMAGE_EDGE) {
    if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
    ) {
        return { width: 0, height: 0 };
    }
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Could not read that image."));
        img.src = src;
    });
}

async function drawToJpegDataUrl(source, width, height, maxEdge) {
    const size = fitDimensions(width, height, maxEdge);
    if (!size.width || !size.height) throw new Error("Could not read that image.");
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    // Paper background: transparent PNG product shots stay readable as JPEG.
    ctx.fillStyle = "#fbf7ee";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, size.width, size.height);
    return canvas.toDataURL("image/jpeg", 0.86);
}

/** Read a File/Blob, resize it and return a compact JPEG data URL. */
export async function fileToDataUrl(file, maxEdge = MAX_IMAGE_EDGE) {
    if (!file) throw new Error("No image selected.");
    if (!/^image\//.test(file.type || "")) {
        throw new Error("Choose an image file (JPG, PNG or WebP).");
    }
    if (file.size > 20 * 1024 * 1024) {
        throw new Error("That photo is larger than 20 MB. Choose a smaller one.");
    }
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await loadImage(objectUrl);
        return await drawToJpegDataUrl(
            img,
            img.naturalWidth,
            img.naturalHeight,
            maxEdge,
        );
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

/** Load a same-origin image URL (web demo samples) into a JPEG data URL. */
export async function urlToDataUrl(url, maxEdge = MAX_IMAGE_EDGE) {
    const img = await loadImage(url);
    return drawToJpegDataUrl(img, img.naturalWidth, img.naturalHeight, maxEdge);
}

/**
 * Crop the chosen image out of a viewport screenshot. Used when a shop image
 * is cross-origin and the browser will not let a canvas read its pixels.
 */
export async function cropViewportShot(
    screenshotDataUrl,
    rect,
    viewport,
    maxEdge = 1400,
) {
    const img = await loadImage(screenshotDataUrl);
    const vw = Number(viewport?.width) || 0;
    const vh = Number(viewport?.height) || 0;
    if (!vw || !vh || !rect) throw new Error("Could not read that image.");
    const scaleX = img.naturalWidth / vw;
    const scaleY = img.naturalHeight / vh;
    const left = Math.max(0, Math.min(vw, Number(rect.x) || 0));
    const top = Math.max(0, Math.min(vh, Number(rect.y) || 0));
    const right = Math.max(
        0,
        Math.min(vw, (Number(rect.x) || 0) + (Number(rect.width) || 0)),
    );
    const bottom = Math.max(
        0,
        Math.min(vh, (Number(rect.y) || 0) + (Number(rect.height) || 0)),
    );
    const visibleW = right - left;
    const visibleH = bottom - top;
    if (visibleW < 8 || visibleH < 8) {
        throw new Error(
            "That image is too small on screen to pick. Upload the product photo instead.",
        );
    }
    const sw = Math.max(1, Math.round(visibleW * scaleX));
    const sh = Math.max(1, Math.round(visibleH * scaleY));
    const size = fitDimensions(sw, sh, maxEdge);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
        img,
        Math.round(left * scaleX),
        Math.round(top * scaleY),
        sw,
        sh,
        0,
        0,
        size.width,
        size.height,
    );
    return canvas.toDataURL("image/jpeg", 0.88);
}
