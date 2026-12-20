try {
    importScripts('chrome-shim.js', 'shared-forum.js');
} catch (e) {
    console.log("Shim load skipped (not in SW?)");
}

function savedAtNow() {
    return new Date().toISOString();
}

function queueEntryUrl(entry) {
    if (typeof entry === "string") return entry;
    if (entry && typeof entry === "object") return entry.url || "";
    return "";
}

function normalizeQueueEntry(entry, fallbackSavedAt = null) {
    const url = queueEntryUrl(entry).trim();
    if (!url || !url.startsWith("http")) return null;
    const saved_at = entry && typeof entry === "object" && entry.saved_at ? entry.saved_at : fallbackSavedAt || savedAtNow();
    const title = typeof entry?.title === 'string' ? entry.title.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    return title ? { url, saved_at, title } : { url, saved_at };
}

function normalizeQueueItems(rawQueue, fallbackSavedAt = null) {
    const seen = new Set();
    const items = [];
    for (const raw of Array.isArray(rawQueue) ? rawQueue : []) {
        const item = normalizeQueueEntry(raw, fallbackSavedAt);
        if (item && !seen.has(item.url)) {
            seen.add(item.url);
            items.push(item);
        }
    }
    return items;
}

function setDownloadBadge(text = "...") {
    chrome.action?.setBadgeText({ text });
    chrome.action?.setBadgeBackgroundColor({ color: "#FFA500" });
}

async function setDownloadActive(active) {
    await browser.storage.local.set({ downloadActive: !!active });
}

// Initialize
browser.runtime.onInstalled.addListener(() => {
    browser.storage.local.get([
        "urlQueue", 
        "keyboardShortcutsEnabled",
        "keyboardShortcutDownload",
        "keyboardShortcutQueue"
    ]).then((res) => {
        if (!res.urlQueue) browser.storage.local.set({ urlQueue: [] });
        
        // Initialize defaults if not set
        const updates = {};
        if (res.keyboardShortcutsEnabled === undefined) updates.keyboardShortcutsEnabled = true;
        if (res.keyboardShortcutDownload === undefined) updates.keyboardShortcutDownload = "ctrl+shift+e";
        if (res.keyboardShortcutQueue === undefined) updates.keyboardShortcutQueue = "ctrl+shift+q";
        
        if (Object.keys(updates).length > 0) {
            browser.storage.local.set(updates);
        }
        
        updateBadge();
    });

    ensureContextMenus();
});

// Keep existing IDs and update in place: worker wakeups must not remove open menus.
const menusApi = browser.menus || browser.contextMenus || globalThis.chrome?.contextMenus;
let contextMenuRegistration = null;
// Firefox can also show the items when right-clicking a tab in the tab strip; Chrome cannot.
const DALA_MENU_CONTEXTS = ["page", "link", "selection", "image", "video", "audio", "frame", "editable",
    ...(menusApi?.ContextType?.TAB ? ["tab"] : [])];

function createContextMenu(properties) {
    return new Promise((resolve, reject) => {
        const result = menusApi.create(properties, () => {
            const error = browser.runtime.lastError || globalThis.chrome?.runtime?.lastError;
            if (error) reject(new Error(error.message));
            else resolve();
        });
        if (result && typeof result.then === 'function') result.then(resolve, reject);
    });
}

function ensureContextMenus() {
    if (!menusApi) return Promise.resolve(false);
    if (contextMenuRegistration) return contextMenuRegistration;
    contextMenuRegistration = (async () => {
        const items = [
            {id: "add-to-queue", title: "Add to Dala Queue", contexts: DALA_MENU_CONTEXTS},
            {id: "add-selected-to-queue", title: "Add selected tabs to Dala Queue", contexts: DALA_MENU_CONTEXTS},
            {id: "download-page", title: "Download with Dala", contexts: DALA_MENU_CONTEXTS}
        ];
        for (const {id, ...properties} of items) {
            try {
                await menusApi.update(id, properties);
            } catch (_) {
                await createContextMenu({id, ...properties});
            }
        }
        return true;
    })().catch(error => {
        console.warn("Could not register Dala context menus", error);
        return false;
    }).finally(() => { contextMenuRegistration = null; });
    return contextMenuRegistration;
}

function contextMenuTarget(info, tab) {
    const url = info.linkUrl || tab?.url || info.pageUrl;
    try {
        if (!['http:', 'https:'].includes(new URL(url).protocol)) return null;
    } catch (_) { return null; }
    return {url, title: info.linkUrl && info.linkUrl !== tab?.url ? info.linkText || "" : tab?.title || ""};
}

const GENERIC_LINK_TITLE = /^(?:[\d.,]+\s*[km]?\s+)?(?:comments?|discuss(?:ion)?|repl(?:y|ies)|points?|thread)$/i;

// Runs in the page: link lists such as HN label the discussion link "33 comments",
// so find the item's real headline next to the clicked link.
function findListedLinkTitle(linkUrl) {
    const clean = value => (value || "").replace(/\s+/g, " ").trim();
    const generic = /^(?:[\d.,]+\s*[km]?\s+)?(?:comments?|discuss(?:ion)?|repl(?:y|ies)|points?|thread)$/i;
    let target;
    try { target = new URL(linkUrl, location.href); } catch (_) { return ""; }
    if (target.hostname === "news.ycombinator.com" && target.pathname === "/item") {
        const id = target.searchParams.get("id");
        const row = id && document.getElementById(id);
        const headline = row && row.querySelector(".titleline > a, a.storylink");
        if (headline && clean(headline.textContent)) return clean(headline.textContent);
    }
    const anchors = Array.from(document.querySelectorAll("a[href]")).filter(anchor => anchor.href === target.href);
    for (const anchor of anchors) {
        const item = anchor.closest("shreddit-post, .thing, article, li, tr");
        if (!item) continue;
        const attr = item.getAttribute("post-title");
        if (clean(attr)) return clean(attr);
        const headline = item.querySelector("a.title, .titleline > a, [slot='title'], h1, h2, h3, a.u-url");
        const text = headline && clean(headline.textContent);
        if (text && !generic.test(text)) return text;
    }
    return "";
}

async function resolveContextLinkTitle(tab, target) {
    if (!target.title || !GENERIC_LINK_TITLE.test(target.title.trim()) || !tab?.id) return target.title;
    try {
        if (typeof chrome !== "undefined" && chrome.scripting && chrome.scripting.executeScript) {
            const results = await new Promise(resolve => {
                chrome.scripting.executeScript({ target: { tabId: tab.id }, func: findListedLinkTitle, args: [target.url] }, value => {
                    resolve(chrome.runtime.lastError ? null : value);
                });
            });
            return (results && results[0] && results[0].result) || "";
        }
        const results = await browser.tabs.executeScript(tab.id, {
            code: `(${findListedLinkTitle.toString()})(${JSON.stringify(target.url)})`
        });
        return (results && results[0]) || "";
    } catch (error) {
        console.warn("Could not read the linked item's title", error);
        return "";
    }
}

async function handleContextMenuClick(info, tab) {
    const extension = globalThis.dalaExtension;
    if (info.menuItemId === "add-selected-to-queue") {
        const tabs = await browser.tabs.query({currentWindow: true, highlighted: true});
        if (extension && !await extension.serverAvailable()) {
            const urls = tabs.map(tab => contextMenuTarget({}, tab)?.url).filter(Boolean);
            return extension.openSources("add", urls, true);
        }
        for (const selected of tabs) {
            const target = contextMenuTarget({}, selected);
            if (target) await addToQueue(target.url, target.title);
        }
        return;
    }
    const target = contextMenuTarget(info, tab);
    if (!target) return;
    if (info.menuItemId === "add-to-queue") {
        if (extension && !await extension.serverAvailable()) {
            return extension.openSources("add", [target.url]);
        }
        await addToQueue(target.url, await resolveContextLinkTitle(tab, target));
    } else if (info.menuItemId === "download-page") {
        // A link may target a different document; never attach the current
        // page's captured HTML or session assets to that other URL.
        const tabIdForAssets = tab?.url === target.url ? tab.id : null;
        await downloadSingleFromContext(target.url, tabIdForAssets);
    }
}

if (menusApi?.onClicked) {
    menusApi.onClicked.addListener((info, tab) => {
        return handleContextMenuClick(info, tab).catch(error => console.error("Dala context-menu action failed", error));
    });
}
browser.runtime.onStartup?.addListener(ensureContextMenus);
// Firefox persistent backgrounds lose their menus on restart; Chrome's
// persistent IDs are simply updated on worker startup without duplication.
ensureContextMenus();

// Command Listener (Native Shortcuts)
if (browser.commands && browser.commands.onCommand) {
    browser.commands.onCommand.addListener(async (command) => {
        const tabs = await browser.tabs.query({ active: true, currentWindow: true });
        const tab = tabs[0];
        if (!tab || !tab.url || !tab.url.startsWith("http")) return;

        // Helper to send toast for native commands
        const showNativeToast = async (tabId, text) => {
            try {
                await browser.tabs.sendMessage(tabId, { action: "shortcut-toast", message: text });
            } catch (e) {
                // Fallback if content script listener isn't ready
                chrome.scripting.executeScript({
                    target: { tabId },
                    func: (msg) => {
                        const existing = document.getElementById("epub-shortcut-toast");
                        if (existing) existing.remove();
                        const el = document.createElement("div");
                        el.id = "epub-shortcut-toast";
                        el.textContent = msg;
                        el.style.cssText = "position:fixed;top:16px;right:16px;background:#4CAF50;color:white;padding:10px 14px;border-radius:4px;z-index:2147483647;font-size:13px;box-shadow:0 2px 6px rgba(0,0,0,0.25);";
                        document.body.appendChild(el);
                        setTimeout(() => { el.remove(); }, 2500);
                    },
                    args: [text]
                }).catch(() => {});
            }
        };

        if (command === "download-page") {
            lastShortcutTabId = tab.id;
            showNativeToast(tab.id, "Starting download…");
            let html = null;
            try {
                const results = await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    func: () => document.documentElement.outerHTML
                });
                if (results && results[0] && results[0].result) html = results[0].result;
            } catch (e) { /* fallback */ }
            downloadFromShortcut(tab.url, html, tab.id);
        } else if (command === "add-to-queue") {
            const queuePage = globalThis.dalaExtension?.queuePage || addToQueue;
            await queuePage(tab.url, tab.title);
            showNativeToast(tab.id, "Added to Dala queue");
        }
    });
}

let currentController = null;
let currentJobId = null;
let currentRunToken = null;
let lastShortcutTabId = null;
const DEFAULT_SERVER_URL = "http://127.0.0.1:8000";
let lastArticleAssetDebug = null;


function normalizeServerUrl(value) {
    let raw = (value || "").trim();
    if (!raw) return DEFAULT_SERVER_URL;
    if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;
    try {
        const url = new URL(raw);
        url.pathname = url.pathname.replace(/\/+$/, "");
        url.search = "";
        url.hash = "";
        return url.toString().replace(/\/$/, "");
    } catch (_) {
        return DEFAULT_SERVER_URL;
    }
}

function isLocalServerUrl(value) {
    try {
        const url = new URL(normalizeServerUrl(value));
        const host = url.hostname.toLowerCase();
        return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
    } catch (_) {
        return true;
    }
}

function includeCookiesForSavedOptions(opts) {
    const saved = opts || {};
    if (saved.forum) return true;
    if (saved.include_cookies_user_set === true) {
        return !!saved.include_cookies;
    }
    if (saved.include_cookies_user_set !== false && Object.prototype.hasOwnProperty.call(saved, "include_cookies")) {
        return !!saved.include_cookies;
    }
    return isLocalServerUrl(saved.server_url);
}

async function getServerBaseUrl() {
    const res = await browser.storage.local.get("savedOptions");
    return normalizeServerUrl(res.savedOptions && res.savedOptions.server_url);
}

function pdfPresetForPageSize(pageSize) {
    return pageSize === "kobo_clara" ? "ereader" : "document";
}

function dateOptionsFromSaved(opts) {
    const startDate = (opts.start_date || "").trim();
    const endDate = (opts.end_date || "").trim();
    const startBound = parseDateBound(startDate, false);
    const endBound = parseDateBound(endDate, true);
    return {
        start_date: startBound ? startDate : null,
        end_date: endBound && (!startBound || startBound <= endBound) ? endDate : null,
        date_fallback: opts.date_fallback || "auto",
        include_undated: false
    };
}

function parseDateBound(value, isEnd) {
    const raw = (value || "").trim();
    let match = raw.match(/^(\d{4})$/);
    if (match) {
        const year = Number(match[1]);
        return new Date(Date.UTC(year, isEnd ? 11 : 0, isEnd ? 31 : 1));
    }
    match = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (match) {
        const year = Number(match[1]);
        const month = Number(match[2]);
        if (month < 1 || month > 12) return null;
        const day = isEnd ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 1;
        return new Date(Date.UTC(year, month - 1, day));
    }
    match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) {
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const parsed = new Date(Date.UTC(year, month - 1, day));
        if (
            parsed.getUTCFullYear() !== year ||
            parsed.getUTCMonth() !== month - 1 ||
            parsed.getUTCDate() !== day
        ) return null;
        return parsed;
    }
    return null;
}

function responseFormatFrom(filename, contentType) {
    const lowerName = (filename || "").toLowerCase();
    const lowerType = (contentType || "").toLowerCase();
    if (lowerName.endsWith(".pdf") || lowerType.includes("application/pdf")) return "pdf";
    if (lowerName.endsWith(".epub") || lowerType.includes("application/epub+zip")) return "epub";
    return null;
}

function validateResponseFormat(payload, filename, contentType) {
    const expected = (payload && payload.output_format) || "epub";
    const actual = responseFormatFrom(filename, contentType);
    if (!actual || actual === expected) return;
    throw new Error(`Requested ${expected.toUpperCase()} but server returned ${actual.toUpperCase()}. Restart or update the Dala server and try again.`);
}

// Message Listener
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "download") {
        processDownloadWithAssets(message.payload, message.isBundle);
        return true; 
    } else if (message.action === "init_download") {
        const extension = globalThis.dalaExtension;
        Promise.resolve()
            .then(async () => {
                if (extension && !await extension.serverAvailable()) {
                    await extension.openSources("download", message.urls, message.isBundle);
                    return;
                }
                const payload = await preparePayloadFromBackground(message.urls, message.title, message.isBundle);
                await clearSavedDateOptions();
                return processDownloadWithAssets(payload, message.isBundle);
            })
            .catch(e => {
                console.error("Preparation failed", e);
                browser.notifications.create({
                    type: "basic",
                    iconUrl: "icon.png",
                    title: "Preparation Failed",
                    message: e.message
                });
                chrome.action?.setBadgeText({ text: "ERR" });
                chrome.action?.setBadgeBackgroundColor({ color: "red" });
            });
        return true;
    } else if (message.action === "cancel-download") {
        cancelDownload();
    } else if (message.action === "fetch-assets") {
        fetchAssetsForPage(message.url, message.page_spec, message.max_pages)
            .then(res => sendResponse(res));
        return true;
    } else if (message.action === "shortcut-download") {
        let tabId = null;
        if (sender && sender.tab && sender.tab.id) {
            lastShortcutTabId = sender.tab.id;
            tabId = sender.tab.id;
        }
        const target = message.url;
        if (target && target.startsWith("http")) {
            downloadFromShortcut(target, message.html || null, tabId || lastShortcutTabId);
        }
        sendResponse({started: true});
        return false; 
    } else if (message.action === "shortcut-queue") {
        if (sender && sender.tab && sender.tab.id) {
            lastShortcutTabId = sender.tab.id;
        }
        const target = message.url;
        const queuePage = globalThis.dalaExtension?.queuePage || addToQueue;
        if (target && target.startsWith("http")) {
            queuePage(target, sender?.tab?.title || "").then(
                () => sendResponse({added: true}),
                error => sendResponse({added: false, error: error.message})
            );
        } else {
            sendResponse({added: false});
        }
        return true;
    }
});
function getPageHTML() { 
    return document.documentElement.outerHTML; 
}

function browserFallbackOptionsFromSaved(savedOpts) {
    return {
        browser_fallback: savedOpts.browser_fallback !== false,
        browser_challenge_action: savedOpts.browser_challenge_action === "user_browser" ? "user_browser" : "archive",
        browser_extension_path: (savedOpts.browser_extension_path || "").trim() || null,
        browser_profile_dir: (savedOpts.browser_profile_dir || "").trim() || null,
        browser_executable: (savedOpts.browser_executable || "").trim() || null
    };
}

function translationOptionsFromSaved(savedOpts) {
    const target = (savedOpts.translation_target_lang || "").trim();
    return {
        translation_enabled: !!target && !!savedOpts.translation_enabled,
        translation_provider: savedOpts.translation_provider || "llm",
        translation_target_lang: target || null,
        translation_source_lang: (savedOpts.translation_source_lang || "").trim() || "auto",
        translation_display: savedOpts.translation_display || "underneath",
        translation_scope: savedOpts.translation_scope || "article-captions",
        translation_glossary: (savedOpts.translation_glossary || "").trim() || null,
        translation_cache: savedOpts.translation_cache !== false,
        llm_provider: savedOpts.llm_provider || "auto",
        llm_model: (savedOpts.llm_model || "").trim() || null,
        llm_api_key: (savedOpts.llm_api_key || "").trim() || null
    };
}

async function clearSavedDateOptions() {
    const res = await browser.storage.local.get("savedOptions");
    const existing = res.savedOptions || {};
    if (!existing.start_date && !existing.end_date) return;
    await browser.storage.local.set({
        savedOptions: {
            ...existing,
            start_date: "",
            end_date: "",
            date_fallback: "auto",
            include_undated: false
        }
    });
}

async function preparePayloadFromBackground(urls, bundleTitle, isBundle) {
    chrome.action?.setBadgeText({ text: "PREP" });
    chrome.action?.setBadgeBackgroundColor({ color: "#FFA500" });

    const savedOpts = (await browser.storage.local.get("savedOptions")).savedOptions || {};
    
    const options = {
        no_comments: !!savedOpts.no_comments,
        hn_comments: !!savedOpts.hn_comments,
        no_article: !!savedOpts.no_article,
        no_images: !!savedOpts.no_images,
        archive: !!savedOpts.archive,
        summary: !!savedOpts.summary,
        thumbnails: !!savedOpts.thumbnails,
        output_format: savedOpts.output_format || "epub",
        pdf_preset: pdfPresetForPageSize(savedOpts.pdf_page_size || "letter"),
        pdf_page_size: savedOpts.pdf_page_size || "letter",
        image_preset: savedOpts.image_preset || "balanced",
        image_color: savedOpts.image_color || "color",
        ...translationOptionsFromSaved(savedOpts),
        ...dateOptionsFromSaved(savedOpts),
        youtube_lang: (savedOpts.youtube_lang || "").trim() || "en",
        youtube_prefer_auto: !!savedOpts.youtube_prefer_auto,
        youtube_timestamps: !!savedOpts.youtube_timestamps,
        youtube_max_comments: savedOpts.youtube_max_comments || 25,
        youtube_comment_sort: savedOpts.youtube_comment_sort || "top",
        include_cookies: includeCookiesForSavedOptions(savedOpts),
        forum: !!savedOpts.forum,
        pages: (savedOpts.pages || "").trim(),
        max_pages: savedOpts.max_pages ? parseInt(savedOpts.max_pages, 10) || null : null
    };

    const sourceItems = normalizeQueueItems(urls || []);
    const sources = [];
    const page_spec = parsePageSpecInput(options.pages);
    const max_pages = options.max_pages;
    const forceForum = options.forum;
    if (forceForum && !options.include_cookies) {
        console.log("Forum mode enabled: using browser cookies automatically.");
    }

    let allTabs = [];
    try {
        allTabs = await browser.tabs.query({});
    } catch(e) {
        console.warn("Cannot query tabs for HTML injection");
    }

    for (const item of sourceItems) {
        const url = item.url;
        const saved_at = item.saved_at || savedAtNow();
        console.log(`Processing payload for: ${url}`);
        let html = null;
        const match = allTabs.find(t => t.status === "complete" && sourceTabKey(t.url) === sourceTabKey(url))
            || allTabs.find(t => sourceTabKey(t.url) === sourceTabKey(url));

        if (match) {
            try {
                if (match.status !== "complete") {
                   await new Promise(r => setTimeout(r, 1000));
                }
                
                console.log(`Injecting script into tab ${match.id}...`);
                const results = await new Promise((resolve, reject) => {
                    chrome.scripting.executeScript({
                        target: { tabId: match.id },
                        func: getPageHTML
                    }, (res) => {
                        if (chrome.runtime.lastError) resolve(null); // resolve null on error
                        else resolve(res);
                    });
                });

                if (results && results[0] && results[0].result) {
                    html = results[0].result;
                    console.log("Injecting HTML for:", url);
                }
            } catch (e) {
                console.log("Could not grab HTML (using fallback):", url, e);
            }
        }
        
        const is_forum = shouldCaptureForum(url, forceForum, html);
        const include_cookies = options.include_cookies || is_forum;
        if (is_forum && !forceForum) {
            console.log(`Forum auto-detected for ${url}`);
        }
        if (is_forum && !options.include_cookies) {
            console.log(`Forum download using browser cookies automatically for ${url}`);
        }
        let cookies = null;
        let assets = [];
        if (include_cookies) {
            cookies = await getCookiesForUrl(url);
            if (is_forum && match) {
                try {
                    assets = await scrapeAssetsFromTab(match.id, url);
                    console.log(`Scraped ${assets.length} assets from DOM for ${url}`);
                } catch (e) {
                    console.warn("DOM asset scrape failed", e);
                }
            } else if (match) {
                try {
                    assets = await scrapeArticleAssetsFromTab(match.id, url, html);
                    console.log(`Scraped ${assets.length} article image assets from browser for ${url}`);
                } catch (e) {
                    console.warn("Article asset scrape failed", e);
                }
            }
        }
        sources.push({ url: url, html: html, cookies: cookies, assets: assets, asset_debug: { entry: "popup", asset_count: assets.length, ...(lastArticleAssetDebug || {}) }, is_forum: is_forum, saved_at: saved_at });
    }
    
    return {
        sources: sources,
        bundle_title: bundleTitle,
        no_comments: options.no_comments,
        hn_comments: options.hn_comments,
        no_article: options.no_article,
        no_images: options.no_images,
        archive: options.archive,
        summary: options.summary,
        thumbnails: options.thumbnails,
        output_format: options.output_format || "epub",
        pdf_preset: pdfPresetForPageSize(options.pdf_page_size || "letter"),
        pdf_page_size: options.pdf_page_size || "letter",
        image_preset: options.image_preset || "balanced",
        image_color: options.image_color || "color",
        ...translationOptionsFromSaved(savedOpts),
        start_date: options.start_date,
        end_date: options.end_date,
        date_sort: options.date_sort || "asc",
        date_fallback: options.date_fallback,
        include_undated: options.include_undated,
        youtube_lang: options.youtube_lang,
        youtube_prefer_auto: options.youtube_prefer_auto,
        youtube_timestamps: options.youtube_timestamps,
        youtube_max_comments: options.youtube_max_comments,
        youtube_comment_sort: options.youtube_comment_sort,
        max_pages: max_pages,
        page_spec: page_spec && page_spec.length ? page_spec : null,
        ...browserFallbackOptionsFromSaved(savedOpts),
        fetch_assets: sources.some(source => source.is_forum),
        server_save_dir: (savedOpts.server_save_dir || savedOpts.termux_copy_dir || "").trim() || null,
        archive_server: !!savedOpts.archive_server,
        termux_copy_dir: (savedOpts.termux_copy_dir || "").trim() || null,
        llm_format: !!savedOpts.llm_format,
        llm_model: (savedOpts.llm_model || "").trim() || null,
        llm_api_key: (savedOpts.llm_api_key || "").trim() || null
    };
}

function scrapeImagesFunc() {
    const imgs = Array.from(document.querySelectorAll('.message-body img'));
    return imgs.map(img => {
        const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset');
        const dataUrl = img.getAttribute('data-url');
        const src = img.getAttribute('data-src') || img.getAttribute('src');
        const a = img.closest('a');
        const viewer = a && a.href ? a.href : null;
        return {src, srcset, dataUrl, viewer};
    });
}

function scrapeArticleImagesFunc() {
    const root = document.querySelector('article, main, [role="main"], .article-body, .article-content, .entry-content, #content') || document.body;
    const records = [];
    const readImg = (img) => {
        const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset');
        const dataUrl = img.getAttribute('data-url') || img.getAttribute('data-original');
        const src = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('src');
        const alt = img.getAttribute('alt') || "";
        const a = img.closest('a');
        const viewer = a && a.href ? a.href : null;
        const width = img.naturalWidth || img.width || 0;
        const height = img.naturalHeight || img.height || 0;
        const rawUrls = [img.currentSrc, ...["src", "data-src", "data-original", "data-url"].map(attr => img.getAttribute(attr))]
                .filter(Boolean).map(url => { try { return new URL(url, document.baseURI).href; } catch (_) { return null; } }).filter(Boolean);
        const picture = img.closest("picture");
        const sourceSets = picture ? Array.from(picture.querySelectorAll("source")).map(source => source.getAttribute("srcset") || source.getAttribute("data-srcset")).filter(Boolean) : [];
        return {src, srcset, dataUrl, viewer, alt, width, height, rawUrls, sourceSets, baseUri: document.baseURI, viewerType: a && a.getAttribute("type")};
    };
    const readSvg = (svg) => {
        const src = svg.getAttribute('data-inject-url') || svg.getAttribute('data-src') || svg.getAttribute('src');
        const fig = svg.closest('figure');
        const alt = svg.getAttribute('aria-label') || svg.getAttribute('data-name') || (fig && fig.innerText ? fig.innerText.slice(0, 240) : "Article graphic");
        const a = svg.closest('a');
        const viewer = a && a.href ? a.href : null;
        const box = svg.getBoundingClientRect ? svg.getBoundingClientRect() : {width: 0, height: 0};
        const width = Math.round(box.width || Number(svg.getAttribute('width')) || 9999);
        const height = Math.round(box.height || Number(svg.getAttribute('height')) || 9999);
        return {src, srcset: null, dataUrl: null, viewer, alt, width, height};
    };
    for (const img of Array.from(root.querySelectorAll('picture img, figure img, img')).slice(0, 100)) {
        records.push(readImg(img));
    }
    for (const svg of Array.from(root.querySelectorAll('figure svg[data-inject-url], figure svg[data-src], figure svg[src], svg[data-inject-url], svg[data-src], svg[src]')).slice(0, 40)) {
        records.push(readSvg(svg));
    }
    for (const meta of document.querySelectorAll("meta[property='og:image'], meta[property='og:image:url'], meta[name='twitter:image'], meta[name='twitter:image:src']")) {
        const src = meta.getAttribute("content");
        if (src) records.push({src, srcset: null, dataUrl: null, viewer: null, alt: "Article image", width: 9999, height: 9999});
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    let node = null;
    while ((node = walker.nextNode())) {
        const text = node.nodeValue || "";
        if (!text.toLowerCase().includes("<img")) continue;
        const box = document.createElement("div");
        box.innerHTML = text;
        for (const img of Array.from(box.querySelectorAll("img"))) {
            records.push(readImg(img));
        }
    }
    return records.slice(0, 140);
}

async function scrapeAssetsFromTab(tabId, refererUrl) {
    try {
        const results = await new Promise((resolve, reject) => {
            chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: scrapeImagesFunc
            }, (res) => {
                if (chrome.runtime.lastError) resolve(null);
                else resolve(res);
            });
        });

        const assets = [];
        if (results && results[0] && results[0].result) {
            for (const rec of results[0].result) {
                const best = pickBestImageCandidate(rec, refererUrl);
                if (best && best.url) assets.push(best);
            }
        }
        return assets;
    } catch (e) {
        console.warn('scrapeAssetsFromTab failed', e);
        return [];
    }
}

async function scrapeArticleAssetsFromTab(tabId, refererUrl, html) {
    lastArticleAssetDebug = null;
    const debug = { dom_records: 0, parsed_assets: 0, parsed_externals: 0, candidates: 0, fetched: 0 };
    try {
        let results = null;
        try {
            results = await new Promise((resolve) => {
                chrome.scripting.executeScript({
                    target: { tabId },
                    func: scrapeArticleImagesFunc
                }, (res) => {
                    if (chrome.runtime.lastError) resolve(null);
                    else resolve(res);
                });
            });
        } catch (e) {
            console.warn("Article DOM image scrape failed; falling back to captured HTML", e);
        }
        const records = results && results[0] && results[0].result ? results[0].result : [];
        debug.dom_records = records.length;
        const picked = [];
        const seen = new Set();
        const addPicked = (item) => {
            const url = item && (item.url || item.original_url);
            if (!url) return;
            if (seen.has(url)) {
                const existing = picked.find(candidate => candidate.url === url);
                existing.alt_urls = Array.from(new Set([...(existing.alt_urls || []), ...(item.alt_urls || [])]));
                return;
            }
            seen.add(url);
            picked.push({
                alt_urls: item.alt_urls || [url],
                url,
                original_url: url,
                viewer_url: item.viewer_url || null,
                filename_hint: item.filename_hint || url.split("/").pop()
            });
        };
        for (const rec of records) {
            if (isLowValueArticleImage(rec)) continue;
            const best = pickBestImageCandidate(rec, refererUrl);
            if (best) addPicked(best);
        }
        if (html) {
            const parsed = await parseHtmlOnServer(html, refererUrl);
            debug.parsed_assets = (parsed.assets || []).length;
            debug.parsed_externals = (parsed.externals || []).length;
            for (const asset of (parsed.assets || [])) {
                addPicked({url: asset.url, viewer_url: asset.viewer_url, filename_hint: asset.filename_hint, alt_urls: asset.alt_urls});
            }
            for (const url of (parsed.externals || [])) {
                addPicked({url});
            }
        }
        debug.candidates = picked.length;
        const fetched = await mapWithConcurrency(
            picked.slice(0, 120).map(item => async () => {
                const data = await fetchBinaryMaybeHtml(item.url, refererUrl);
                if (!data || !data.base64 || data.isHtml) return null;
                return {
                    original_url: item.url,
                    viewer_url: item.viewer_url || null,
                    canonical_url: item.url,
                    alt_urls: item.alt_urls || [item.url],
                    filename_hint: item.url.split("/").pop(),
                    content_type: data.type,
                    content: data.base64
                };
            }),
            4
        );
        const assets = fetched.filter(Boolean);
        debug.fetched = assets.length;
        lastArticleAssetDebug = debug;
        return assets;
    } catch (e) {
        console.warn("scrapeArticleAssetsFromTab failed", e);
        lastArticleAssetDebug = debug;
        return [];
    }
}

function isLowValueArticleImage(rec) {
    const url = String((rec && (rec.src || rec.dataUrl)) || "").toLowerCase();
    const alt = String((rec && rec.alt) || "").toLowerCase();
    const width = Number((rec && rec.width) || 0);
    const height = Number((rec && rec.height) || 0);
    if (!url || url.startsWith("data:")) return true;
    if (url.includes("/avatar") || url.includes("author") || url.includes("logo") || url.includes("sprite")) return true;
    if (alt === "logo" || alt === "avatar" || (alt.length <= 24 && (alt.includes("logo") || alt.includes("avatar")))) return true;
    if (width && height && Math.max(width, height) < 120) return true;
    return false;
}

function pickBestImageCandidate(rec, baseUrl) {
    const candidates = [];
    const base = rec.baseUri || baseUrl;
    const add = (url, width) => {
        if (!url) return;
        try {
            const resolved = new URL(url, base);
            if (!["http:", "https:"].includes(resolved.protocol)) return;
            if (Number(resolved.searchParams.get("blur")) > 0) return;
            candidates.push({url: resolved.href, width});
        } catch (_) { }
    };
    if (rec.dataUrl) add(rec.dataUrl, 99999);
    for (const set of [rec.srcset, ...(rec.sourceSets || [])].filter(Boolean)) {
        const pattern = /(\S+)\s+(\d+(?:\.\d+)?)(w|x)(?=\s*,|\s*$)/g;
        const matches = Array.from(set.matchAll(pattern));
        if (matches.length) {
            for (const match of matches) add(match[1].replace(/^,/, ""), Number(match[2]) * (match[3] === "x" ? 1000 : 1));
        } else if (!set.includes(",") && !/\s/.test(set)) {
            add(set, 0);
        }
    }
    if (rec.src) add(rec.src, 0);
    for (const url of rec.rawUrls || []) add(url, 0);
    if (rec.viewer) {
        try {
            const path = new URL(rec.viewer, base).pathname.toLowerCase();
            if ((rec.viewerType || "").startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".avif"].some(ext => path.endsWith(ext))) add(rec.viewer, 100000);
        } catch (_) { }
    }
    candidates.sort((a, b) => b.width - a.width);
    if (!candidates.length) return null;
    const best = candidates[0].url;
    return {original_url: best, url: best, viewer_url: rec.viewer || null,
        alt_urls: Array.from(new Set(candidates.map(candidate => candidate.url)))};
}

async function getCookiesForUrl(url) {
    try {
        const list = await browser.cookies.getAll({url});
        if (!list || list.length === 0) return null;
        const jar = {};
        list.forEach(c => { jar[c.name] = c.value; });
        return jar;
    } catch (e) {
        console.warn("Cookie fetch failed for", url, e);
        return null;
    }
}

async function collectBrowserContextForDownload(url, tabId, html, is_forum, include_cookies, label) {
    let cookies = null;
    let assets = [];
    const shouldScrapeArticleAssets = !!tabId && !is_forum;
    if (!include_cookies && !shouldScrapeArticleAssets) {
        return { cookies, assets };
    }
    if (is_forum && !label.includes("explicit-cookies")) {
        console.log(`${label}: using browser cookies automatically.`);
    }
    if (include_cookies) {
        cookies = await getCookiesForUrl(url);
    }
    if (tabId) {
        try {
            assets = is_forum
                ? await scrapeAssetsFromTab(tabId, url)
                : await scrapeArticleAssetsFromTab(tabId, url, html);
            console.log(`${label}: scraped ${assets.length} browser assets for ${url}`);
        } catch (e) {
            console.warn(`${label}: browser asset scrape failed`, e);
        }
    }
    return { cookies, assets };
}

async function downloadFromShortcut(url, html, tabId = null) {
    if (!url || !url.startsWith("http")) return;
    const extension = globalThis.dalaExtension;
    if (extension && !await extension.serverAvailable()) {
        return extension.openSources("download", [url], false, html ? {url, html} : null);
    }
    const optsRes = await browser.storage.local.get("savedOptions");
    const opts = optsRes.savedOptions || {};
    const page_spec = parsePageSpecInput(opts.pages);
    const max_pages = opts.max_pages ? parseInt(opts.max_pages, 10) || null : null;
    const is_forum = shouldCaptureForum(url, !!opts.forum, html);
    const server_save_dir = (opts.server_save_dir || opts.termux_copy_dir || "").trim() || null;
    
    const include_cookies = includeCookiesForSavedOptions(opts) || is_forum;
    const { cookies, assets } = await collectBrowserContextForDownload(
        url,
        tabId,
        html,
        is_forum,
        include_cookies,
        "Shortcut download"
    );

    const payload = {
        sources: [{ url, html: html || null, cookies: cookies, assets: assets, asset_debug: { entry: "shortcut", asset_count: assets.length, ...(lastArticleAssetDebug || {}) }, is_forum, saved_at: savedAtNow() }],
        bundle_title: null,
        no_comments: !!opts.no_comments,
        hn_comments: !!opts.hn_comments,
        no_article: !!opts.no_article,
        no_images: !!opts.no_images,
        archive: !!opts.archive,
        summary: !!opts.summary,
        thumbnails: !!opts.thumbnails,
        output_format: opts.output_format || "epub",
        pdf_preset: pdfPresetForPageSize(opts.pdf_page_size || "letter"),
        pdf_page_size: opts.pdf_page_size || "letter",
        image_preset: opts.image_preset || "balanced",
        image_color: opts.image_color || "color",
        ...translationOptionsFromSaved(opts),
        ...dateOptionsFromSaved(opts),
        youtube_lang: (opts.youtube_lang || "").trim() || "en",
        youtube_prefer_auto: !!opts.youtube_prefer_auto,
        youtube_timestamps: !!opts.youtube_timestamps,
        youtube_max_comments: opts.youtube_max_comments || 25,
        youtube_comment_sort: opts.youtube_comment_sort || "top",
        max_pages,
        page_spec: page_spec && page_spec.length ? page_spec : null,
        ...browserFallbackOptionsFromSaved(opts),
        fetch_assets: is_forum,
        server_save_dir,
        archive_server: !!opts.archive_server,
        termux_copy_dir: server_save_dir, // Legacy
        llm_format: !!opts.llm_format,
        llm_model: (opts.llm_model || "").trim() || null,
        llm_api_key: (opts.llm_api_key || "").trim() || null
    };
    await clearSavedDateOptions();
    await processDownloadWithAssets(payload, false);
}

async function addToQueue(url, title = '') {
    const res = await browser.storage.local.get("urlQueue");
    const queue = normalizeQueueItems(res.urlQueue || []);
    const normalizedTitle = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    const existing = queue.find(item => item.url === url);
    if (!existing) {
        queue.push(normalizeQueueEntry({ url, title: normalizedTitle }));
    } else if (normalizedTitle) {
        existing.title = normalizedTitle;
    } else return;
    await browser.storage.local.set({ urlQueue: queue });
    updateBadge();
}

function parsePageSpecInput(spec) {
    if (!spec) return null;
    const parts = spec.split(',').map(p => p.trim()).filter(Boolean);
    const pages = new Set();
    for (const part of parts) {
        if (part.includes('-')) {
            const [a, b] = part.split('-').map(x => parseInt(x, 10));
            if (!isNaN(a) && !isNaN(b)) {
                const start = Math.min(a, b);
                const end = Math.max(a, b);
                for (let i = start; i <= end; i++) pages.add(i);
            }
        } else {
            const n = parseInt(part, 10);
            if (!isNaN(n) && n > 0) pages.add(n);
        }
    }
    const arr = Array.from(pages).sort((a, b) => a - b);
    return arr.length ? arr : null;
}

async function downloadSingleFromContext(url, tabId = null) {
    if (!url || !url.startsWith("http")) return;
    const extension = globalThis.dalaExtension;
    if (extension && !await extension.serverAvailable()) {
        return extension.openSources("download", [url]);
    }
    const optsRes = await browser.storage.local.get("savedOptions");
    const opts = optsRes.savedOptions || {};
    const page_spec = parsePageSpecInput(opts.pages);
    const max_pages = opts.max_pages ? parseInt(opts.max_pages, 10) || null : null;
    const is_forum = shouldCaptureForum(url, !!opts.forum);
    const server_save_dir = (opts.server_save_dir || opts.termux_copy_dir || "").trim() || null;
    
    const include_cookies = includeCookiesForSavedOptions(opts) || is_forum;
    const { cookies, assets } = await collectBrowserContextForDownload(
        url,
        tabId,
        null,
        is_forum,
        include_cookies,
        "Context download"
    );

    const payload = {
        sources: [{ url, html: null, cookies: cookies, assets: assets, asset_debug: { entry: "context", asset_count: assets.length, ...(lastArticleAssetDebug || {}) }, is_forum, saved_at: savedAtNow() }],
        bundle_title: null,
        no_comments: !!opts.no_comments,
        hn_comments: !!opts.hn_comments,
        no_article: !!opts.no_article,
        no_images: !!opts.no_images,
        archive: !!opts.archive,
        summary: !!opts.summary,
        thumbnails: !!opts.thumbnails,
        output_format: opts.output_format || "epub",
        pdf_preset: pdfPresetForPageSize(opts.pdf_page_size || "letter"),
        pdf_page_size: opts.pdf_page_size || "letter",
        image_preset: opts.image_preset || "balanced",
        image_color: opts.image_color || "color",
        ...translationOptionsFromSaved(opts),
        ...dateOptionsFromSaved(opts),
        youtube_lang: (opts.youtube_lang || "").trim() || "en",
        youtube_prefer_auto: !!opts.youtube_prefer_auto,
        youtube_timestamps: !!opts.youtube_timestamps,
        youtube_max_comments: opts.youtube_max_comments || 25,
        youtube_comment_sort: opts.youtube_comment_sort || "top",
        max_pages,
        page_spec: page_spec && page_spec.length ? page_spec : null,
        ...browserFallbackOptionsFromSaved(opts),
        fetch_assets: is_forum,
        server_save_dir,
        archive_server: !!opts.archive_server,
        termux_copy_dir: server_save_dir, // Legacy
        llm_format: !!opts.llm_format,
        llm_model: (opts.llm_model || "").trim() || null,
        llm_api_key: (opts.llm_api_key || "").trim() || null
    };
    await clearSavedDateOptions();
    await processDownloadWithAssets(payload, false);
}

async function updateBadge() {
    browser.storage.local.get(["urlQueue", "downloadActive"]).then((res) => {
        if (res.downloadActive) {
            setDownloadBadge();
            return;
        }
        const count = res.urlQueue ? res.urlQueue.length : 0;
        chrome.action?.setBadgeText({ text: count > 0 ? count.toString() : "" });
        chrome.action?.setBadgeBackgroundColor({ color: "#e85a4f" });
    });
}

function getFilenameFromHeader(header) {
    if (!header) return "download.epub";
    let filename = "download.epub";
    let matches = /filename=\"([^\"]*)\"/i.exec(header);
    if (matches && matches[1]) {
        filename = matches[1];
    } else {
        matches = /filename=([^;]*)/i.exec(header);
        if (matches && matches[1]) {
            filename = matches[1].trim();
        }
    }
    let starMatches = /filename\*=UTF-8''([^;]*)/i.exec(header);
    if (starMatches && starMatches[1]) {
        try {
            filename = decodeURIComponent(starMatches[1]);
        } catch (e) {
            console.warn("Could not decode filename", e);
        }
    }
    return filename;
}

async function openOutputInTab(blob, filename) {
    try {
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const chunkSize = 8192;
        let binary = "";
        for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
        }
        const base64 = btoa(binary);
        const mediaType = filename.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/epub+zip";
        const dataUrl = `data:${mediaType};base64,${base64}`;
        await browser.tabs.create({ url: dataUrl });
        console.warn(`Opened output in tab for manual save: ${filename}`);
    } catch (e) {
        console.error("Failed to open output blob in tab", e);
    }
}

async function processDownloadWithAssets(payload, isBundle) {
    console.log("🔧 Background: Processing download with asset enrichment");
    if (payload && payload.sources) {
        for (const src of payload.sources) {
            if (!src.is_forum) continue;
            const existing = Array.isArray(src.assets) ? src.assets : [];
            console.log(`🔍 Fetching assets for ${src.url}`);
            try {
                const res = await fetchAssetsForPage(src.url, payload.page_spec, payload.max_pages);
                if (res && res.assets) {
                    console.log(`✓ Fetched ${res.assets.length} assets in background`);
                    const byUrl = new Map();
                    existing.forEach(a => { if (a && a.original_url) byUrl.set(a.original_url, a); });
                    res.assets.forEach(a => { if (a && a.original_url && !byUrl.has(a.original_url)) existing.push(a); });
                    src.assets = existing;
                }
                if (res && Array.isArray(res.page_htmls) && res.page_htmls.length) {
                    src.page_htmls = res.page_htmls;
                    console.log(`✓ Fetched ${res.page_htmls.length} forum page HTML snapshots in background`);
                }
            } catch (err) {
                console.error("Background asset fetch failed:", err);
            }
        }
    }
    await processDownloadCore(payload, isBundle);
}

function createRequestToken() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return `req-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function abortableDelay(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(() => {
            if (signal) signal.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
}

async function fetchJson(url, options = {}) {
    const response = await fetch(url, options);
    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Server ${response.status}: ${errText}`);
    }
    return await response.json();
}

async function rememberFailedSourcesFromJob(job) {
    const failed = job && Array.isArray(job.failed_source_details) ? job.failed_source_details : [];
    if (failed.length) {
        await browser.storage.local.set({ lastFailedSources: failed });
    } else if (job && job.status === "completed") {
        await browser.storage.local.remove("lastFailedSources");
    }
}

function sourceTabKey(url) {
    try {
        const parsed = new URL(url);
        parsed.hash = "";
        // old/new/www Reddit hosts show the same thread; users may be redirected between them.
        if (REDDIT_THREAD_HOSTS.has(parsed.hostname)) {
            parsed.protocol = "https:";
            parsed.hostname = "www.reddit.com";
        }
        parsed.pathname = parsed.pathname.replace(/\/$/, "") || "/";
        return parsed.toString();
    } catch (_) {
        return url;
    }
}

const REDDIT_THREAD_HOSTS = new Set(["reddit.com", "www.reddit.com", "old.reddit.com", "new.reddit.com", "np.reddit.com"]);

function redditThreadJsonUrl(url) {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.search = "";
    parsed.pathname = parsed.pathname.replace(/\/$/, "").replace(/\.json$/, "") + ".json";
    parsed.searchParams.set("raw_json", "1");
    return parsed.toString();
}

// The extension runs inside the user's logged-in browser, so it can read the thread
// JSON without an open tab when Reddit blocks the local server.
async function captureRedditJson(pending, serverUrl, jobId, signal) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal) signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 15000);
    try {
        const response = await fetch(redditThreadJsonUrl(pending.url), {
            credentials: "include", headers: { Accept: "application/json" }, signal: controller.signal
        });
        if (!response.ok) {
            console.warn(`Reddit JSON fetch in browser returned ${response.status}; trying a tab capture.`);
            return false;
        }
        const body = await response.text();
        if (!body.trim().startsWith("[")) return false;
        const submit = await fetch(`${serverUrl}/jobs/${jobId}/sources/${pending.recovery_id}/capture`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: pending.url, html: body }), signal: controller.signal
        });
        if (!submit.ok && submit.status !== 409) console.warn("Reddit JSON capture rejected:", submit.status);
        return submit.ok || submit.status === 409;
    } catch (error) {
        if (signal && signal.aborted) throw error;
        console.warn("Reddit JSON fetch in browser failed; trying a tab capture:", error);
        return false;
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", abort);
    }
}

function captureRecoveryPage() {
    return { url: location.href, html: document.documentElement.outerHTML };
}

async function recoverBundleSources(job, serverUrl, payload, recoveries, signal) {
    for (const pending of job.source_recoveries || []) {
        if (pending.captured) continue;
        if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
        let state = recoveries.get(pending.recovery_id);
        if (!state) {
            state = { nextCaptureAt: 0, opened: false, submitted: false };
            recoveries.set(pending.recovery_id, state);
            if (pending.capture_kind === "youtube_transcript") {
                try {
                    await browser.notifications.create({
                        type: "basic", iconUrl: "icon.png", title: "Open the YouTube transcript",
                        message: "Choose Show transcript in the video description so Dala can finish the download."
                    });
                } catch (_) { }
            }
        }
        if (state.submitted || Date.now() < state.nextCaptureAt) continue;
        state.nextCaptureAt = Date.now() + 3000;
        if (pending.capture_kind === "reddit" && !state.jsonTried) {
            state.jsonTried = true;
            if (await captureRedditJson(pending, serverUrl, job.job_id, signal)) {
                state.submitted = true;
                continue;
            }
        }
        try {
            const tabs = await browser.tabs.query({});
            const matches = tabs.filter(tab => sourceTabKey(tab.pendingUrl || tab.url) === sourceTabKey(pending.url))
                .sort((a, b) => Number(b.status === "complete") - Number(a.status === "complete"));
            if (!matches.length && !state.opened) {
                state.opened = true;
                await browser.tabs.create({ url: pending.url });
                continue;
            }
            // Prefer all existing copies of the article before opening another tab.
            for (const tab of matches) {
                if (tab.status !== "complete") continue;
                const results = await Promise.race([
                    new Promise(resolve => {
                        chrome.scripting.executeScript({ target: { tabId: tab.id }, func: captureRecoveryPage }, results => {
                            if (chrome.runtime.lastError) resolve(null);
                            else resolve(results);
                        });
                    }),
                    abortableDelay(3000, signal).then(() => null)
                ]);
                const snapshot = results && results[0] && results[0].result;
                if (!snapshot || sourceTabKey(snapshot.url) !== sourceTabKey(pending.url)) continue;
                const html = snapshot.html;
                if (!html) continue;
                const original = payload.sources.find(source => sourceTabKey(source.url) === sourceTabKey(pending.url));
                const captured = { url: pending.url, html };
                if ((original && original.cookies) || pending.include_cookies) captured.cookies = await getCookiesForUrl(pending.url);
                const captureController = new AbortController();
                const abortCapture = () => captureController.abort();
                if (signal) signal.addEventListener("abort", abortCapture, { once: true });
                const captureTimer = setTimeout(abortCapture, 10000);
                let response;
                try {
                    response = await fetch(`${serverUrl}/jobs/${job.job_id}/sources/${pending.recovery_id}/capture`, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(captured), signal: captureController.signal
                    });
                } finally {
                    clearTimeout(captureTimer);
                    if (signal) signal.removeEventListener("abort", abortCapture);
                }
                if (response.ok || response.status === 409) {
                    state.submitted = true;
                    break;
                }
                if (response.status !== 422) console.warn("Bundle capture rejected:", response.status);
            }
        } catch (error) {
            if (signal && signal.aborted) throw error;
            console.warn("Could not capture pending bundle article; will retry:", error);
        }
    }
}

async function runServerJob(payload, signal) {
    if (!payload.request_token) {
        payload.request_token = createRequestToken();
    }
    const bodyStr = JSON.stringify(payload);
    console.log(`Payload size: ${bodyStr.length} chars. Submitting job...`);
    const serverUrl = await getServerBaseUrl();

    const submitted = payload.existing_job_id ? { job_id: payload.existing_job_id } : await fetchJson(`${serverUrl}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyStr,
        signal
    });
    currentJobId = submitted.job_id;
    let openedVerificationUrl = null;
    const sourceRecoveries = new Map();
    const recoveryController = new AbortController();
    const abortRecovery = () => recoveryController.abort();
    if (signal) signal.addEventListener("abort", abortRecovery, { once: true });
    let recoveryTask = null;

    try {
    while (true) {
        if (signal && signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
        }
        const job = await fetchJson(`${serverUrl}/jobs/${currentJobId}`, { signal });
        await browser.storage.local.set({ lastDalaJob: job });
        await rememberFailedSourcesFromJob(job);
        if (!recoveryTask && job.status === "running" && (job.source_recoveries || []).some(item => !item.captured)) {
            recoveryTask = recoverBundleSources(job, serverUrl, payload, sourceRecoveries, recoveryController.signal)
                .catch(error => { if (error.name !== "AbortError") console.warn("Bundle recovery:", error); })
                .finally(() => { recoveryTask = null; });
        }
        if (job.status === "discovering") {
            chrome.action?.setBadgeText({ text: "LOAD" });
            await abortableDelay(1000, signal);
            continue;
        }
        if (job.total_sources) {
            chrome.action?.setBadgeText({ text: `${job.processed_sources || 0}/${job.total_sources}` });
        }
        if (job.status === "verification_starting") {
            chrome.action?.setBadgeText({ text: "OPEN" });
        }
        if (job.status === "verification_required") {
            chrome.action?.setBadgeText({ text: "WARM" });
            if (job.verification_url && job.verification_url !== openedVerificationUrl) {
                openedVerificationUrl = job.verification_url;
                const warmUrl = new URL(job.verification_url, `${serverUrl}/`).toString();
                await browser.tabs.create({ url: warmUrl });
                browser.notifications.create({
                    type: "basic",
                    iconUrl: "icon.png",
                    title: "Verification Needed",
                    message: "Complete verification in the server browser tab, then the download will resume."
                });
            }
            await abortableDelay(1000, signal);
            continue;
        }
        if (job.status === "user_browser_required") {
            chrome.action?.setBadgeText({ text: "TAB" });
            const openUrl = job.user_browser_url || job.verification_source_url || job.current_url;
            if (openUrl) {
                const tabs = await browser.tabs.query({});
                const existing = tabs.find(tab => sourceTabKey(tab.url) === sourceTabKey(openUrl));
                if (existing) await browser.tabs.update(existing.id, { active: true });
                else await browser.tabs.create({ url: openUrl });
                browser.notifications.create({
                    type: "basic",
                    iconUrl: "icon.png",
                    title: "Open Article in Browser",
                    message: "After the article loads, run Dala Download Page from that tab."
                });
            }
            throw new Error("Opened the article in your browser. Run Dala again from that readable tab.");
        }
        if (job.status === "completed") {
            const response = await fetch(`${serverUrl}/jobs/${currentJobId}/download`, { signal });
            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`Server ${response.status}: ${errText}`);
            }
            response.failedSourceDetails = job.failed_source_details || [];
            return response;
        }
        if (job.status === "interrupted") {
            throw new Error(job.error || "Server restarted. Use Retry skipped to resume saved articles.");
        }
        if (job.status === "failed") {
            const err = new Error(job.error || "Conversion failed.");
            err.failedSourceDetails = job.failed_source_details || [];
            throw err;
        }
        if (job.status === "cancelled") {
            throw new DOMException(job.error || "Job cancelled.", "AbortError");
        }
        await abortableDelay(1000, signal);
    }
    } finally {
        abortRecovery();
        if (signal) signal.removeEventListener("abort", abortRecovery);
        if (recoveryTask) await recoveryTask;
    }
}

function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

async function processDownloadCore(payload, isBundle) {
    if (currentController) {
        currentController.abort();
        currentController = null;
    }
    const runToken = Symbol("download-run");
    const controller = new AbortController();
    currentRunToken = runToken;
    currentController = controller;
    await setDownloadActive(true);
    setDownloadBadge();

    try {
        if (!payload.termux_copy_dir) {
            const res = await browser.storage.local.get("savedOptions");
            const termuxDir = (res.savedOptions && typeof res.savedOptions.termux_copy_dir === "string") ? res.savedOptions.termux_copy_dir.trim() : "";
            if (termuxDir) {
                payload.termux_copy_dir = termuxDir;
            }
        }
    } catch (_) { } 

    try {
        const response = await runServerJob(payload, controller.signal);
        console.log("Server job download response received:", response.status);
        const failedSourceDetails = Array.isArray(response.failedSourceDetails) ? response.failedSourceDetails : [];

        const serverSaved = response.headers.get("X-Dala-Server-Saved") === "1";
        const filename = getFilenameFromHeader(response.headers.get('Content-Disposition'));
        validateResponseFormat(payload, filename, response.headers.get("Content-Type"));

        const blob = await response.blob();
        let downloadUrl = null;
        let isBlobUrl = false;

        if (typeof URL.createObjectURL === 'function') {
            try {
                downloadUrl = URL.createObjectURL(blob);
                isBlobUrl = true;
            } catch (e) {
                console.log("createObjectURL threw error, falling back to Data URI");
            }
        }

        const res = await browser.storage.local.get("savedOptions");
        const saveFolder = (res.savedOptions && typeof res.savedOptions.save_folder === "string") ? res.savedOptions.save_folder.trim() : "";
        
        // Determine Browser Target Path
        // Browsers can only save relative to Downloads. 
        // We detect if it's an absolute path; if so, we just use the filename for the browser side.
        const isAbsolute = saveFolder.startsWith("/") || /^[a-zA-Z]:\\/.test(saveFolder);
        const cleanSub = isAbsolute ? "" : saveFolder.replace(/[/\\]+/g, '/').replace(/^\/+|\/+$/g, '');
        const targetPath = cleanSub ? `${cleanSub}/${filename}` : filename;

        const isAndroid = /Android/i.test((navigator && navigator.userAgent) || "");
        const canDownload = !isAndroid && browser.downloads && typeof browser.downloads.download === "function";
        let downloaded = false;

        if (serverSaved) {
            console.log("Server already saved the output locally; skipping browser download to avoid duplicates.");
            if (isBlobUrl && downloadUrl) {
                setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
            }
            downloaded = true;
        } else if (canDownload) {
            try {
                if (!downloadUrl) {
                    console.log("Generating Data URI for download...");
                    downloadUrl = await blobToDataURL(blob);
                }
                console.log(`Attempting download 1: URL length=${downloadUrl.length}, Filename=${targetPath}`);
                await browser.downloads.download({
                    url: downloadUrl,
                    filename: targetPath,
                    saveAs: false,
                    conflictAction: 'uniquify'
                });
                downloaded = true;
            } catch (e) {
                console.warn("Attempt 1 failed. Retrying with generic filename...", e);
                try {
                     await browser.downloads.download({
                        url: downloadUrl,
                        filename: filename.toLowerCase().endsWith(".pdf") ? "dala_export.pdf" : "dala_export.epub",
                        saveAs: false,
                        conflictAction: 'uniquify'
                    });
                    downloaded = true;
                } catch (e2) {
                    console.warn("Attempt 2 failed. Trying last resort (Data URI + Default Name)...", e2);
                    try {
                        if (isBlobUrl) {
                             downloadUrl = await blobToDataURL(blob);
                             isBlobUrl = false;
                        }
                        await browser.downloads.download({ 
                            url: downloadUrl,
                            filename: filename.toLowerCase().endsWith(".pdf") ? "fallback.pdf" : "fallback.epub",
                            conflictAction: 'uniquify' 
                        });
                        downloaded = true;
                    } catch (e3) {
                        const msg = e3.message || JSON.stringify(e3);
                        console.error("All download attempts failed", e3);
                        browser.notifications.create({
                            type: "basic",
                            iconUrl: "icon.png",
                            title: "Download Save Failed",
                            message: `Final Error: ${msg}`
                        });
                    }
                }
            }
        } else {
            console.warn("downloads API unavailable.");
        }

        if (!downloaded) {
            if (serverSaved) {
                console.warn("Treating as success because server saved output locally.");
                downloaded = true;
            } else if (isAndroid) {
                throw new Error(
                    "Android browser download is unavailable and the server did not save the output. " +
                    "Run Termux storage setup and keep the Dala server local, or configure a server save folder."
                );
            } else {
                await openOutputInTab(blob, filename);
            }
        }

        if (isBlobUrl && downloadUrl) {
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
        }

        chrome.action?.setBadgeText({ text: "OK" });
        chrome.action?.setBadgeBackgroundColor({ color: "green" });

        try {
            const targetTabId = lastShortcutTabId;
            lastShortcutTabId = null;
            const sendToastToTab = async (tabId) => {
                if (!tabId) return;
                try {
                    await browser.tabs.sendMessage(tabId, { action: "shortcut-toast", message: "Downloaded" });
                } catch (e) {
                    const code = `
                      (() => {
                        try {
                          const existing = document.getElementById("epub-shortcut-toast");
                          if (existing) existing.remove();
                          const el = document.createElement("div");
                          el.id = "epub-shortcut-toast";
                          el.textContent = "Downloaded";
                          el.style.cssText = "position:fixed;top:16px;right:16px;background:#4CAF50;color:white;padding:10px 14px;border-radius:4px;z-index:2147483647;font-size:13px;box-shadow:0 2px 6px rgba(0,0,0,0.25);";
                          document.body.appendChild(el);
                          setTimeout(() => { el.remove(); }, 2500);
                        } catch(_) {}
                      })();`;
                    try { await chrome.scripting.executeScript({ target: {tabId}, func: () => {
                        // inline func for toast
                        const existing = document.getElementById("epub-shortcut-toast");
                        if (existing) existing.remove();
                        const el = document.createElement("div");
                        el.id = "epub-shortcut-toast";
                        el.textContent = "Downloaded";
                        el.style.cssText = "position:fixed;top:16px;right:16px;background:#4CAF50;color:white;padding:10px 14px;border-radius:4px;z-index:2147483647;font-size:13px;box-shadow:0 2px 6px rgba(0,0,0,0.25);";
                        document.body.appendChild(el);
                        setTimeout(() => { el.remove(); }, 2500);
                    } }); } catch (_) {}
                }
            };
            if (targetTabId) {
                await sendToastToTab(targetTabId);
            } else {
                const tabs = await browser.tabs.query({active: true, currentWindow: true});
                if (tabs && tabs[0]) {
                    await sendToastToTab(tabs[0].id);
                }
            }
            browser.runtime.sendMessage({ action: "shortcut-toast", message: "Downloaded" }).catch(() => {});
        } catch (_) { } 

        await setDownloadActive(false);
        if (isBundle) {
            if (failedSourceDetails.length) {
                const failedUrls = new Set(failedSourceDetails.map(item => item && item.url).filter(Boolean));
                const queued = (await browser.storage.local.get("urlQueue")).urlQueue || [];
                await browser.storage.local.set({ urlQueue: normalizeQueueItems(queued).filter(item => failedUrls.has(item.url)) });
            } else {
                await browser.storage.local.set({ urlQueue: [] });
            }
            updateBadge();
        } else {
            setTimeout(updateBadge, 3000);
        }
        if (currentRunToken === runToken) {
            currentController = null;
            currentJobId = null;
            currentRunToken = null;
        }

    } catch (error) {
        await setDownloadActive(false);
        if (error.name === 'AbortError') {
            chrome.action?.setBadgeText({ text: "" });
            chrome.action?.setBadgeBackgroundColor({ color: "#e85a4f" });
        } else {
            console.error("Download Failed:", error);
            chrome.action?.setBadgeText({ text: "ERR" });
            chrome.action?.setBadgeBackgroundColor({ color: "red" });

            browser.notifications.create({
                type: "basic",
                iconUrl: "icon.png",
                title: "Download Failed",
                message: error.failedSourceDetails && error.failedSourceDetails.length
                    ? `${error.failedSourceDetails.length} source(s) failed. Failed URLs remain in the queue.`
                    : (error.message || "Check server.py console")
            });
        }
        if (currentRunToken === runToken) {
            currentController = null;
            currentJobId = null;
            currentRunToken = null;
        }
    }
}

async function cancelDownload() {
    if (currentController) {
        currentController.abort();
        if (currentJobId) {
            try {
                const serverUrl = await getServerBaseUrl();
                await fetch(`${serverUrl}/jobs/${currentJobId}/cancel`, { method: "POST" });
            } catch (e) {
                console.warn("Server job cancellation failed", e);
            }
            currentJobId = null;
        }
        currentController = null;
        currentRunToken = null;
        await setDownloadActive(false);
        browser.notifications.create({
            type: "basic",
            iconUrl: "icon.png",
            title: "Download Cancelled",
            message: "Current download was cancelled."
        });
        updateBadge();
    }
}

async function parseHtmlOnServer(html, url) {
    try {
        const serverUrl = await getServerBaseUrl();
        const resp = await fetch(`${serverUrl}/helper/extract-links`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ html, url })
        });
        if (resp.ok) {
            return await resp.json();
        }
    } catch(e) {
        console.warn("Server parse failed", e);
    }
    return { assets: [], externals: [], next_page_url: null, next_page_num: null };
}

async function fetchAssetsForPage(threadUrl, page_spec, max_pages) {
    const assets = [];
    const page_htmls = [];
    try {
        const hasExplicitPages = page_spec && page_spec.length;
        const pages = hasExplicitPages ? page_spec : [1];
        const uniquePages = Array.from(new Set(pages.filter(p => p && p > 0))).sort((a, b) => a - b);
        const limiter = (arr, n) => arr.slice(0, n || arr.length);
        const pagesToFetch = limiter(uniquePages, max_pages || uniquePages.length);
        const seenPageKeys = new Set();
        const queue = pagesToFetch.map(page => ({ page, url: buildForumPageUrl(threadUrl, page) }));

        while (queue.length) {
            const item = queue.shift();
            const url = item.url || buildForumPageUrl(threadUrl, item.page);
            const page = item.page || forumPageNumberFromUrl(url) || 1;
            const key = url.replace(/#.*$/, "");
            if (seenPageKeys.has(key)) continue;
            seenPageKeys.add(key);
            const html = await fetchWithCookies(url, threadUrl);
            if (!html) continue;
            page_htmls.push({ page, url, html });
            
            const parseResult = await parseHtmlOnServer(html, url);
            const foundAssets = parseResult.assets || [];
            const externals = parseResult.externals || [];
            const nextPageUrl = parseResult.next_page_url || null;
            const nextPageNum = parseResult.next_page_num;

            const fetchAttachment = async (att) => {
                let fullData = null;
                if (att.viewer_url) {
                    const viewerResp = await fetchBinaryMaybeHtml(att.viewer_url, url);
                    if (viewerResp && viewerResp.type && !viewerResp.isHtml && viewerResp.base64) {
                        fullData = viewerResp;
                    } 
                }

                if (!fullData) {
                    fullData = await fetchBinaryMaybeHtml(att.url, url);
                }

                if (fullData && fullData.base64 && !fullData.isHtml) {
                    return {
                        original_url: att.url,
                        viewer_url: att.viewer_url,
                        canonical_url: att.url.split("?")[0],
                        filename_hint: att.filename_hint,
                        content_type: fullData.type,
                        content: fullData.base64
                    };
                }
                return null;
            };

            const fetchExternal = async (ext) => {
                const data = await fetchBinaryMaybeHtml(ext, url);
                if (data && data.base64 && !data.isHtml) {
                    return {
                        original_url: ext,
                        viewer_url: null,
                        filename_hint: ext.split('/').pop(),
                        content_type: data.type,
                        content: data.base64
                    };
                }
                return null;
            };

            const fetched = await mapWithConcurrency([
                ...foundAssets.map(att => () => fetchAttachment(att)),
                ...externals.map(ext => () => fetchExternal(ext))
            ], 4);
            for (const item of fetched) {
                if (item) assets.push(item);
            }

            if (!hasExplicitPages) {
                const resolvedNextNum = nextPageNum || forumPageNumberFromUrl(nextPageUrl);
                if (nextPageUrl && (!max_pages || !resolvedNextNum || resolvedNextNum <= max_pages) && !seenPageKeys.has(nextPageUrl.replace(/#.*$/, ""))) {
                    queue.push({ page: resolvedNextNum || page + 1, url: nextPageUrl });
                } else if (nextPageNum && (!max_pages || nextPageNum <= max_pages)) {
                    const fallbackUrl = buildForumPageUrl(threadUrl, nextPageNum);
                    if (!seenPageKeys.has(fallbackUrl.replace(/#.*$/, ""))) {
                        queue.push({ page: nextPageNum, url: fallbackUrl });
                    }
                }
            }
        }
    } catch (e) {
        console.warn("fetchAssetsForPage error", e);
    }
    return { assets, page_htmls };
}

async function mapWithConcurrency(tasks, limit) {
    const results = new Array(tasks.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
        while (next < tasks.length) {
            const idx = next++;
            results[idx] = await tasks[idx]();
        }
    });
    await Promise.all(workers);
    return results;
}

async function fetchWithCookies(url, referer) {
    try {
        const resp = await fetch(url, {credentials: "include", headers: {"Referer": referer || url}});
        if (!resp.ok) return null;
        return await resp.text();
    } catch (e) {
        console.warn("fetchWithCookies failed", e);
        return null;
    }
}

async function fetchBinaryMaybeHtml(url, referer) {
    try {
        const attemptFetch = async (targetUrl) => {
            return await fetch(targetUrl, {
                credentials: "include",
                headers: {
                    "Referer": referer || targetUrl,
                    "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
                }
            });
        };

        let target = url;
        let resp = await attemptFetch(target);
        if (!resp.ok && resp.status === 409 && target.includes("?")) {
            target = target.split("?")[0];
            resp = await attemptFetch(target);
        }
        if (!resp.ok && resp.type === "opaqueredirect" && target.includes("?")) {
            target = target.split("?")[0];
            resp = await attemptFetch(target);
        }
        const ct = resp.headers.get("Content-Type") || "application/octet-stream";
        const allowOnError = ct.startsWith("image/");
        if (!resp.ok && !allowOnError) return null;
        if (ct.startsWith("text/") || ct.includes("html")) {
            const text = await resp.text();
            return {type: ct, base64: null, text, isHtml: true};
        }
        const buf = await resp.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const chunk = 8192;
        let binary = "";
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        const base64 = btoa(binary);
        return {type: ct, base64, text: null, isHtml: false};
    } catch (e) {
        console.warn("fetchBinaryWithCookies failed", e);
        return null;
    }
}
