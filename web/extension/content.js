import {verificationPending} from "../verification.ts";
import {approved} from "./sites.js";
import {prepareMedia} from "../media.ts";
import {captureYouTubeFrames} from "../video.ts";
import {pdfDocumentUrl} from "../pdf-source.ts";

(() => {
    if (window !== window.top) return;
    const version = browser.runtime.getManifest().version;
    const captures = new Map();
    let sites = [];
    let marked = false;
    async function cancelCapture(id) {
        if (!captures.delete(id)) return;
        try {
            await browser.runtime.sendMessage({action: "dala-cancel-url", id});
        } catch {
            // The background may have shut down already.
        }
    }
    function cancelCaptures() {
        for (const id of captures.keys()) void cancelCapture(id);
    }
    function updateMarker() {
        const allowed = approved(location, sites);
        if (allowed !== marked) {
            const data = document.documentElement.dataset;
            if (allowed) {
                data.dalaExtension = version;
                data.dala = "1"; // Previously installed Dala bookmarklets.
            } else {
                delete data.dalaExtension;
                delete data.dala;
                cancelCaptures();
            }
            marked = allowed;
        }
        return allowed;
    }

    // Check each message against the current path, including after SPA navigation.
    updateMarker();
    window.addEventListener("pageshow", updateMarker);
    window.addEventListener("pagehide", cancelCaptures);
    window.addEventListener("popstate", updateMarker);
    window.navigation?.addEventListener("currententrychange", updateMarker);
    let changed = false;
    browser.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes.dalaSites) return;
        changed = true;
        sites = changes.dalaSites.newValue ?? [];
        updateMarker();
    });
    browser.storage.local.get("dalaSites").then(({dalaSites}) => {
        if (!changed) sites = dalaSites ?? [];
        updateMarker();
    }).catch(() => {}); // Custom sites stay disabled if settings are unavailable.

    let adding = false;
    const maxHtmlLength = 1_500_000;

    async function capturePage(videoFrames) {
        // The Substack footer hydrates after the article. A quick toolbar
        // click can otherwise lose all its portraits and counts.
        const url = location.href;
        const pdf = pdfDocumentUrl(document, url);
        if (pdf) return {url:pdf, via:"extension", pdfUrl:true};
        const images = videoFrames ? await captureYouTubeFrames(document, videoFrames === "periodic").catch(() => ({})) : {};
        if (location.href !== url) throw new Error("Page changed during capture");
        if (location.hostname.endsWith(".wikipedia.org") && document.querySelector(".geo-inline")) {
            for (let i = 0; i < 20 && !document.querySelector(".wmamapbutton"); i++) {
                await new Promise(resolve => setTimeout(resolve, 150));
                if (location.href !== url) throw new Error("Page changed during capture");
            }
        }
        if (document.querySelector("article.newsletter-post .dt-post-body")) {
            for (let attempt = 0; attempt < 25; attempt++) {
                if (document.querySelector("article.newsletter-post .post-facepile-container img")) break;
                await new Promise(resolve => setTimeout(resolve, 100));
                if (location.href !== url) throw new Error("Page changed during capture");
            }
        }
        const root = document.documentElement;
        const clone = root.cloneNode(true);
        prepareMedia(clone, document.baseURI, root);
        let html = clone.outerHTML;
        if (html.length > maxHtmlLength) {
            // Media has already been resolved from the rendered page. Keep JSON
            // data scripts for driver metadata and leave the article DOM intact.
            for (const node of clone.querySelectorAll(
                "script:not([type='application/ld+json']):not([type='application/json']), style, iframe"
            )) {
                if (node.tagName !== "SCRIPT" || !node.textContent.includes("ytInitialPlayerResponse")) {
                    node.remove();
                }
            }
            const comments = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
            while (comments.nextNode()) comments.currentNode.nodeValue = "";
            html = clone.outerHTML;
            // A long Wikipedia article can exceed the handoff budget even
            // without scripts. Drop editor state before giving up the rendered
            // map links, media players and other reader-facing additions.
            if (html.length > maxHtmlLength && location.hostname.endsWith(".wikipedia.org")
                && clone.querySelector("#mw-content-text .mw-parser-output")) {
                for (const node of clone.querySelectorAll("[data-mw], [data-parsoid], [about], [typeof]")) {
                    for (const key of ["data-mw", "data-parsoid", "about", "typeof"]) node.removeAttribute(key);
                }
                for (const node of clone.querySelectorAll(".mw-editsection, #mw-navigation, #mw-panel, #footer")) node.remove();
                html = clone.outerHTML;
            }
            if (html.length > maxHtmlLength && clone.querySelector("article.newsletter-post .dt-post-body")) {
                // Substack's rendered discussion can exceed the storage budget by itself.
                // The driver fetches comments separately, so retain the rendered article and its footer.
                const discussion = clone.querySelector("#discussion");
                if (discussion && !discussion.closest("article.newsletter-post")) {
                    discussion.remove();
                    html = clone.outerHTML;
                }
            }
        }
        // Leave room for storage and message overhead. Longer pages can be
        // retrieved by the extension engine from their original URL.
        return {url, via: "extension", ...(html.length <= maxHtmlLength && {html}),
            ...(Object.keys(images).length && {images})};
    }

    browser.runtime.onMessage.addListener((message, sender, respond) => {
        if (message.action === "dala-video-frames") {
            const url = location.href;
            captureYouTubeFrames(document, true).then(images => respond({url, images}), () => respond(null));
            return true;
        }
        if (message.action !== "dala-capture") return;
        if (!pdfDocumentUrl() && verificationPending(message.waiting)) {
            respond({url: location.href, verification: true});
            return;
        }
        capturePage(message.videoFrames ? "periodic" : undefined).then(respond, () => respond(null));
        return true; // Keep the Chrome message channel open until capture finishes.
    });

    window.addEventListener("message", async event => {
        if (event.source !== window || event.origin !== location.origin) return;
        const type = event.data?.type;
        if (!["dala:ping", "dala:add", "dala:capture-url", "dala:cancel-url"].includes(type) || !updateMarker()) return;
        if (type === "dala:ping") {
            window.postMessage({type: "dala:pong", version, capabilities: ["capture", "cookies", "tabs", "capture-url"]}, location.origin);
            return;
        }
        if (type === "dala:capture-url" || type === "dala:cancel-url") {
            const {id, url} = event.data;
            if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return;
            if (type === "dala:cancel-url") {
                await cancelCapture(id);
                return;
            }
            if (typeof url !== "string" || captures.has(id)) return;
            const request = {};
            captures.set(id, request);
            let response;
            try {
                response = await browser.runtime.sendMessage({action: "dala-capture-url", id, url});
            } catch {
                response = {error: "blocked"};
            }
            if (captures.get(id) !== request || !updateMarker()) return;
            captures.delete(id);
            const reply = response?.capture ? {capture: response.capture} : {error: response?.error ?? "blocked"};
            window.postMessage({type: "dala:captured-url", id, ...reply}, location.origin);
            return;
        }
        if (adding) {
            window.postMessage({type: "dala:added", ok: false, id: event.data.id}, location.origin);
            return;
        }
        adding = true;
        let ok = false;
        try {
            const response = await browser.runtime.sendMessage({action: "dala-bookmarklet", capture: await capturePage("current"), sourceUrl:location.href});
            ok = response?.ok === true;
        } catch (error) {
            console.warn("Dala could not add this page", error);
        } finally {
            adding = false;
            if (updateMarker()) window.postMessage({type: "dala:added", ok, id: event.data.id}, location.origin);
        }
    });
})();
