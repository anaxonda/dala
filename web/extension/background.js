import {urlHandler} from "./url-background.js";
import {captureUrl} from "./url-engine.ts";
import {canSaveHidden, hiddenJob} from './job-host.js';
import {verificationPending} from "../verification.ts";
import {approved} from "./sites.js";
import {extensionOptions} from '../extension-options.ts';
import {youtubeFrames, youtubeVideoId} from "../video.ts";
import {drafts} from "../jobs.ts";
import {isPdfUrl,pdfDocumentUrl} from "../pdf-source.ts";

(() => {
    const capturePrefix = "dalaCapture:";
    const expiryMs = 10 * 60 * 1000;
    const maxHtmlLength = 1_500_000;

    // Verification can add then remove a temporary query parameter between
    // the toolbar click and tabs.query. Keep every ordinary query and fragment.
    function articleUrl(url) {
        if (!url?.includes("__cf_chl_")) return url;
        const parsed = new URL(url);
        for (const name of [...parsed.searchParams.keys()]) {
            if (name.startsWith("__cf_chl_")) parsed.searchParams.delete(name);
        }
        return parsed.href;
    }

    function localCapture(url, html, images) {
        const frames = youtubeFrames(url, images);
        return {url: articleUrl(url), via: "extension", ...(typeof html === "string" && html.length <= maxHtmlLength && {html}),
            ...(frames.length && {images: Object.fromEntries(frames.map(({src, data}) => [src, data]))})};
    }

    function pdfCapture(url) {
        return {url:articleUrl(url), via:"extension", pdfUrl:true};
    }

    function isPage(url) {
        try {
            const parsed = new URL(url);
            return ["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password;
        } catch {
            return false;
        }
    }

    async function serverAvailable() {
        if ((await browser.storage.local.get("dalaEngine")).dalaEngine === "browser") return false;
        const {savedOptions} = await browser.storage.local.get("savedOptions");
        const url = normalizeServerUrl(savedOptions?.server_url);
        try {
            const response = await fetch(`${url}/ping`, {
                signal: AbortSignal.timeout(1000), cache: "no-store", credentials: "omit"
            });
            return response.ok && (await response.json()).status === "ok";
        } catch {
            return false;
        }
    }

    // A verification reload destroys the content script. Keep the deadline
    // here and contact the same tab again, without refreshing or solving it.
    async function captureTab(tab, videoFrames = false) {
        if (!isPage(tab?.url)) return null;
        // Native viewer documents can block injection even for public links.
        if (isPdfUrl(tab.url)) return pdfCapture(tab.url);
        const deadline = Date.now() + 20_000;
        let waiting = false;
        do {
            const page = await readTab(tab, waiting, videoFrames);
            if (page && !page.verification) {
                if (waiting) page.recovered = true;
                return page;
            }
            if (!waiting && !page) return {url: articleUrl(tab.url), via: "extension"};
            waiting = true;
            await new Promise(resolve => setTimeout(resolve, 500));
        } while (Date.now() < deadline);
        return {url: articleUrl(tab.url), via: "extension", verification: true};
    }

    async function readTab(tab, waiting, videoFrames) {
        try {
            const captured = await browser.tabs.sendMessage(tab.id, {action: "dala-capture", waiting, videoFrames}, {frameId: 0});
            if (captured?.pdfUrl && isPage(captured.url)) {
                const current = await browser.tabs.get(tab.id);
                if (articleUrl(current?.url) === articleUrl(tab.url)) return pdfCapture(captured.url);
            }
            if (articleUrl(captured?.url) === articleUrl(tab.url)) {
                return captured.verification ? {verification: true} : localCapture(tab.url, captured.html, captured.images);
            }
            if (waiting) return null;
        } catch {
            // Content scripts may be unavailable on existing tabs after an update.
        }
        try {
            if (globalThis.chrome?.scripting) {
                const [pdf] = await chrome.scripting.executeScript({target:{tabId:tab.id}, func:pdfDocumentUrl});
                if (isPage(pdf?.result)) return pdfCapture(pdf.result);
                const [check] = await chrome.scripting.executeScript({
                    target: {tabId: tab.id}, func: verificationPending, args: [waiting]
                });
                if (check?.result) return {verification: true};
                const [result] = await chrome.scripting.executeScript({
                    target: {tabId: tab.id},
                    func: () => [location.href, document.documentElement.outerHTML]
                });
                if (articleUrl(result?.result[0]) === articleUrl(tab.url)) return localCapture(tab.url, result.result[1]);
            } else {
                const [pdf] = await browser.tabs.executeScript(tab.id, {code:`(${pdfDocumentUrl.toString()})()`});
                if (isPage(pdf)) return pdfCapture(pdf);
                const [pending] = await browser.tabs.executeScript(tab.id, {
                    code: `(${verificationPending.toString()})(${waiting})`
                });
                if (pending) return {verification: true};
                const [[url, html]] = await browser.tabs.executeScript(tab.id, {
                    code: "[location.href, document.documentElement.outerHTML]"
                });
                if (articleUrl(url) === articleUrl(tab.url)) return localCapture(url, html);
            }
        } catch {
            // The extension may have no script access on a restricted page.
        }
        return null;
    }

    /** The open "Reading queue & books" tab, if it answers. */
    async function openToolsTab(message) {
        const answer = await browser.runtime.sendMessage({action: "dala-tools", ...message}).catch(() => null);
        if (!answer?.tab) return false;
        await browser.tabs.update(answer.tab, {active: true});
        return true;
    }

    // Queueing and reading happen in epub-tools, packaged as tools/. The job
    // page (app/) makes the popup's downloads.
    async function openTools(key) {
        if (await openToolsTab({key})) return;
        const url = new URL(browser.runtime.getURL("tools/index.html"));
        if (key) url.searchParams.set("capture", key);
        await browser.tabs.create({url: url.href});
    }

    async function openApp(mode, captures, title = '') {
        const url = new URL(browser.runtime.getURL("app/index.html"));
        let key;
        if (captures) {
            const now = Date.now();
            const storage = await browser.storage.local.get(null);
            const expired = Object.keys(storage).filter(name =>
                name.startsWith(capturePrefix) && now - Number(name.split(":")[1]) > expiryMs
            );
            if (expired.length) await browser.storage.local.remove(expired);

            key = `${capturePrefix}${now}:${crypto.randomUUID()}`;
            const payload = mode === "download"
                ? {captures, title: typeof title === "string" ? title.trim() : "", options: extensionOptions(storage.savedOptions)}
                : captures;
            if (payload.options) payload.options.openBlocked = storage.browserOpenBlocked !== false;
            await browser.storage.local.set({[key]: payload});
            url.searchParams.set(mode, "1");
            url.searchParams.set("capture", key);
            if (mode === "download" && payload.options?.outputFormat === "epub" && await canSaveHidden() &&
                (payload.options.openBlocked || ![captures].flat().some(page => page.verification))) {
                url.searchParams.set("hidden","1");
                try { return await hiddenJob(url); }
                catch { url.searchParams.delete("hidden"); } // Older Chromium or an existing export.
            }
        }
        try {
            if (typeof __TOOLS__ !== "undefined" && __TOOLS__ && mode !== "download") await openTools(key);
            else await browser.tabs.create({url: url.href});
        } catch (error) {
            if (key) await browser.storage.local.remove(key);
            throw error;
        }
    }

    async function openSources(mode, sources, bundle = false, captured = null, title = '') {
        const tabs = await browser.tabs.query({});
        const {savedOptions} = await browser.storage.local.get("savedOptions");
        const options = extensionOptions(savedOptions);
        const captures = [];
        let remainingHtml = maxHtmlLength;
        let remainingImages = maxHtmlLength;
        for (const source of sources) {
            const url = typeof source === "string" ? source : source.url;
            if (!isPage(url)) continue;
            const tab = tabs.find(item => item.url === url)
                ?? tabs.find(item => articleUrl(item.url) === articleUrl(url));
            const videoFrames = mode === "download" && options.thumbnails && !options.noImages &&
                !options.commentsOnly && remainingImages > 0 && Boolean(youtubeVideoId(new URL(url)));
            const provided = captured?.url === url ? captured : null;
            if (isPdfUrl(url) || provided?.pdfUrl === true) {
                captures.push(pdfCapture(url));
                continue;
            }
            const page = provided && !videoFrames ? localCapture(url, provided.html, provided.images)
                : await captureTab(tab, videoFrames);
            // Discard an automatically filled check-page title, never a custom one.
            if (page?.recovered && !bundle && title === tab.title) title = "";
            if (page?.verification || page?.pdfUrl) {
                captures.push(page);
            } else {
                const html = page?.html ?? provided?.html;
                const result = localCapture(url, html?.length <= remainingHtml ? html : undefined, page?.images ?? provided?.images);
                remainingHtml -= result.html?.length ?? 0;
                const imageLength = Object.values(result.images ?? {}).reduce((sum, data) => sum + data.length, 0);
                if (imageLength <= remainingImages) remainingImages -= imageLength;
                else delete result.images;
                captures.push(result);
            }
        }
        if (!captures.length) throw new Error("Choose an HTTP or HTTPS page.");
        await openApp(mode, bundle ? captures : captures[0], title);
    }

    async function handle(message, sender) {
        if (message.action === "dala-bookmarklet") {
            const {url, html, images, pdfUrl} = message.capture || {};
            // The content script identifies both its own document and the PDF
            // embedded by that document. Ordinary captures must match the tab.
            const source = pdfUrl === true ? message.sourceUrl : url;
            if (sender.frameId !== 0 || sender.url !== source || !isPage(source) || !isPage(url)) {
                throw new Error("Dala can only add the current web page.");
            }
            const {dalaSites} = await browser.storage.local.get("dalaSites");
            if (!approved(new URL(source), dalaSites)) throw new Error("This site is not on your list.");
            await openApp("add", pdfUrl === true ? pdfCapture(url) : localCapture(url, html, images));
            return;
        }
        if (![browser.runtime.getURL("launch.html"), browser.runtime.getURL("popup.html")].includes(sender.url)) {
            throw new Error("This action is available from the Dala toolbar.");
        }

        if (message.action === "dala-open-app") {
            await openApp();
            return;
        }
        const [tab] = await browser.tabs.query({active: true, currentWindow: true});
        if (!isPage(tab?.url)) throw new Error("Choose an HTTP or HTTPS page.");
        if (message.action === "dala-download-page") {
            if (!await serverAvailable()) return openSources("download", [tab.url]);
            const capture = await captureTab(tab);
            if (capture?.verification) return openApp("download", capture);
            await downloadFromShortcut(tab.url, capture?.html || null, tab.id);
        } else {
            await openApp("add", await captureTab(tab));
        }
    }

    async function captureOpenVideo(url, sender) {
        if (sender.url?.split(/[?#]/)[0] !== browser.runtime.getURL("app/index.html") || !isPage(url)) return;
        const id = youtubeVideoId(new URL(url));
        if (!id) return;
        const tabs = await browser.tabs.query({});
        const tab = tabs.find(tab => tab.url === url) ??
            tabs.find(tab => isPage(tab.url) && youtubeVideoId(new URL(tab.url)) === id);
        if (!tab?.id) return;
        const request = () => browser.tabs.sendMessage(tab.id, {action: "dala-video-frames"}, {frameId: 0});
        const result = await request().catch(async () => {
            // Tabs opened before installation may have no content script.
            if (globalThis.chrome?.scripting) {
                await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["chrome-shim.js", "content.js"]});
            } else {
                await browser.tabs.executeScript(tab.id, {file: "/content.js", frameId: 0});
            }
            return request();
        });
        if (!isPage(result?.url) || youtubeVideoId(new URL(result.url)) !== id) return;
        return localCapture(url, undefined, result.images).images;
    }

    const actions = new Set(["dala-bookmarklet", "dala-open-app", "dala-download-page", "dala-add-page"]);
    const handleUrl = urlHandler(captureUrl);
    browser.runtime.onMessage.addListener((message, sender, respond) => {
        if (message?.action === "dala-capture-url" || message?.action === "dala-cancel-url") {
            handleUrl(message, sender).then(respond, () => respond({error: "unsupported"}));
            return true;
        }
        if (message?.action === "dala-tools-state") {
            if (sender.url?.split(/[?#]/)[0] !== browser.runtime.getURL("tools/index.html")) return;
            Promise.all([browser.storage.local.get("urlQueue"), drafts()]).then(
                ([{urlQueue}, unfinished]) => respond({
                    tab: sender.tab?.id,
                    queue: (urlQueue ?? []).map(item => typeof item === "string" ? item : item.url).filter(isPage),
                    drafts: unfinished.length,
                }),
                () => respond({queue: [], drafts: 0}));
            return true;
        }
        if (message?.action === "dala-video-frames") {
            captureOpenVideo(message.url, sender).then(images => respond({images}), () => respond({}));
            return true;
        }
        if (!actions.has(message?.action)) return;
        handle(message, sender).then(
            () => respond({ok: true}),
            error => respond({ok: false, error: error.message})
        );
        return true;
    });

    async function queuePage(url, title) {
        if (await serverAvailable()) await addToQueue(url, title);
        else await openSources("add", [url]);
    }

    globalThis.dalaExtension = {serverAvailable, openSources, queuePage};
})();
