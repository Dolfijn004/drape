// Drape — in-page element picker, injected only when the shopper chooses
// "Pick a product image to try on with Drape" from the right-click menu.
// Highlights images under the cursor; a click captures the image the shopper
// chose and nothing else.

(() => {
    if (window.__drapePickerActive) return;
    window.__drapePickerActive = true;
    const api = globalThis.browser ?? globalThis.chrome;

    const HINT = "Click a product image to try it on  ·  Esc to cancel";
    const box = document.createElement("div");
    Object.assign(box.style, {
        position: "fixed",
        display: "none",
        pointerEvents: "none",
        zIndex: "2147483646",
        border: "3px solid #c8502e",
        borderRadius: "6px",
        background: "rgba(200, 80, 46, 0.10)",
        boxShadow: "0 0 0 9999px rgba(29, 26, 22, 0.18)",
        boxSizing: "border-box",
        transition: "all 80ms ease-out",
    });
    const hint = document.createElement("div");
    hint.textContent = HINT;
    Object.assign(hint.style, {
        position: "fixed",
        left: "50%",
        bottom: "22px",
        transform: "translateX(-50%)",
        pointerEvents: "none",
        zIndex: "2147483647",
        background: "#1d1a16",
        color: "#f3ede2",
        fontFamily:
            "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        fontSize: "13px",
        fontWeight: "600",
        letterSpacing: "0.01em",
        padding: "11px 18px",
        borderRadius: "999px",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
        whiteSpace: "nowrap",
        maxWidth: "calc(100vw - 32px)",
        overflow: "hidden",
        textOverflow: "ellipsis",
    });
    document.documentElement.append(box, hint);

    let current = null;
    let done = false;

    function imageFromTarget(target) {
        if (target instanceof Element) {
            const direct = target.closest("img");
            if (direct) return direct;
        }
        return null;
    }

    function imageAtPoint(x, y) {
        const stack = document.elementsFromPoint(x, y) || [];
        for (const el of stack) {
            if (el === box || el === hint) continue;
            const img = imageFromTarget(el);
            if (img) return img;
        }
        return null;
    }

    function highlight(img) {
        if (!img) {
            box.style.display = "none";
            return;
        }
        const rect = img.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) {
            box.style.display = "none";
            return;
        }
        box.style.display = "block";
        box.style.left = `${Math.max(0, rect.left)}px`;
        box.style.top = `${Math.max(0, rect.top)}px`;
        box.style.width = `${Math.min(window.innerWidth, rect.right) - Math.max(0, rect.left)}px`;
        box.style.height = `${Math.min(window.innerHeight, rect.bottom) - Math.max(0, rect.top)}px`;
    }

    function extract(img) {
        const rect = img.getBoundingClientRect();
        const cropPayload = {
            kind: "crop",
            rect: {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height,
            },
            viewport: { width: window.innerWidth, height: window.innerHeight },
        };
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
    }

    function cleanup() {
        if (done) return;
        done = true;
        window.removeEventListener("mousemove", onMove, true);
        window.removeEventListener("click", onClick, true);
        window.removeEventListener("keydown", onKey, true);
        box.remove();
        hint.remove();
        delete window.__drapePickerActive;
    }

    function onMove(event) {
        const img = imageAtPoint(event.clientX, event.clientY);
        if (img !== current) {
            current = img;
            highlight(img);
        }
    }

    function onClick(event) {
        const img =
            imageAtPoint(event.clientX, event.clientY) ||
            imageFromTarget(event.target) ||
            current;
        if (!img) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const payload = extract(img);
        cleanup();
        try {
            Promise.resolve(
                api.runtime.sendMessage({ type: "drape:picked", payload }),
            ).catch(() => {});
        } catch {
            // Extension was reloaded while picking; nothing to clean up.
        }
    }

    function onKey(event) {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cleanup();
        }
    }

    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
})();
