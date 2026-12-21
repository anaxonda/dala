import {approved} from "./sites.js";
import {target, publicIP} from "../../relay/worker.mjs";
import {extensionOptions} from "../extension-options.ts";

function destination(value) {
    if (typeof value !== "string" || value.length > 8192) throw Error("unsupported");
    try {
        return target(value);
    } catch {
        throw Error("unsupported");
    }
}

// Apply the same public-address policy to every article, thread and picture.
// Use only the hostname for DNS, without any publisher credentials or URL path.
async function checkHost(host, signal) {
    const results = await Promise.all(["A", "AAAA"].map(async type => {
        const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=${type}`, {
            signal, headers: {Accept: "application/dns-json"}, credentials: "omit",
            redirect: "error", referrerPolicy: "no-referrer"
        });
        if (!response.ok) throw Error("blocked");
        const data = await response.json();
        if (data.Status !== 0) throw Error("blocked");
        return (data.Answer ?? []).filter(row => row.type === 1 || row.type === 28);
    }));
    const answers = results.flat();
    if (!answers.length || !answers.every(row => publicIP(row.data))) throw Error("unsupported");
}

async function reader(sender, credentials, signal) {
    const tabs = new Map();
    for (const tab of await browser.tabs.query({})) {
        if (tab.incognito !== sender.tab.incognito || !tab.url) continue;
        tabs.set(tab.url.split("#")[0], tab.id);
    }
    const hosts = new Map();
    let requests = 0;
    let remaining = 24 * 1024 * 1024;
    return async value => {
        signal.throwIfAborted();
        const url = destination(value);
        if (++requests > 80 || remaining <= 0) throw Error("unsupported");
        if (!hosts.has(url.hostname)) hosts.set(url.hostname, checkHost(url.hostname, signal));
        await hosts.get(url.hostname);
        signal.throwIfAborted();
        const id = tabs.get(url.href);
        if (id !== undefined) {
            const page = await browser.tabs.sendMessage(id, {action: "dala-capture"}, {frameId: 0}).catch(() => null);
            signal.throwIfAborted();
            if (page?.url?.split("#")[0] === url.href) {
                if (page.verification) throw Error("blocked");
                if (page.html) {
                    remaining -= page.html.length;
                    if (remaining < 0) throw Error("unsupported");
                    return new Response(page.html, {headers: {"Content-Type": "text/html"}});
                }
            }
        }
        // Extension fetch cannot inspect an opaque redirect's destination.
        const response = await fetch(url.href, {
            signal, credentials, redirect: "error", referrerPolicy: "no-referrer",
            cache: "no-store", targetAddressSpace: "public"
        });
        if (response.headers.get("cf-mitigated") === "challenge") {
            void response.body?.cancel();
            throw Error("blocked");
        }
        if (!response.ok || !response.body) return response;
        // The engine limits individual bodies. Bound the total across the job.
        const body = response.body.pipeThrough(new TransformStream({
            transform(chunk, stream) {
                remaining -= chunk.byteLength;
                if (remaining < 0) throw Error("unsupported");
                stream.enqueue(chunk);
            }
        }));
        return new Response(body, {headers: {"Content-Type": response.headers.get("Content-Type") || ""}});
    };
}

export function urlHandler(captureUrl) {
    const active = new Map();
    return async function handle(message, sender) {
        const refused = {error: "unsupported"};
        const {id, action} = message;
        if (sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) ||
            sender.id !== (browser.runtime.id ?? globalThis.chrome?.runtime.id) ||
            !sender.url || typeof id !== "string" || !id || id.length > 100) return refused;
        const source = new URL(sender.url);
        if (sender.origin !== undefined && sender.origin !== source.origin) return refused;
        const key = JSON.stringify([sender.tab.id, sender.documentId, sender.url, id]);
        if (action === "dala-cancel-url") {
            active.get(key)?.abort();
            return {};
        }
        if (active.size >= 3 || active.has(key)) return {error: "blocked"};
        const controller = new AbortController();
        const {signal} = controller;
        active.set(key, controller);
        const timer = setTimeout(() => controller.abort(), 45_000);
        try {
            const {dalaSites, savedOptions} = await browser.storage.local.get(["dalaSites", "savedOptions"]);
            if (!approved(source, dalaSites)) return refused;
            const url = destination(message.url);
            const credentials = extensionOptions(savedOptions).includeCookies ? "include" : "omit";
            const read = await reader(sender, credentials, signal);
            signal.throwIfAborted();
            const capture = await Promise.race([
                captureUrl(url.href, signal, read),
                new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("timeout")), {once:true}))
            ]);
            return {capture};
        } catch (error) {
            const code = signal.aborted ? "timeout" : error?.message;
            return {error: ["gone", "login", "timeout", "unsupported"].includes(code) ? code : "blocked"};
        } finally {
            clearTimeout(timer);
            active.delete(key);
            controller.abort();
        }
    };
}
