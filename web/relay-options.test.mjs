import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {JSDOM} from "jsdom";
import {defaultRelayConfig, validateRelayConfig} from "./bridge.ts";

const customSiteKey = "1x00000000000000000000AA";
const customConfig = {url: "https://relay.example/reader", turnstileSiteKey: customSiteKey};

test("validates and normalizes public relay settings", () => {
    assert.deepEqual(validateRelayConfig(defaultRelayConfig), defaultRelayConfig);
    assert.deepEqual(validateRelayConfig({
        url: " https://Relay.Example:443/reader ",
        turnstileSiteKey: " " + customSiteKey + " "
    }), customConfig);
    for (const url of ["http://relay.example", "https://user@relay.example",
        "https://@relay.example", "https://relay.example/?", "https://relay.example/#",
        "https://relay.example/?x=a", "https://relay.example/#part", "https:relay.example"]) {
        assert.throws(() => validateRelayConfig({...customConfig, url}), /HTTPS Worker address/);
    }
    assert.throws(() => validateRelayConfig({...customConfig, turnstileSiteKey: "bad key"}), /public Turnstile site key/);
});

test("shows defaults, saves a custom relay, tests a draft, and resets immediately", async t => {
    const source = await readFile(new URL("./extension/build.mjs", import.meta.url), "utf8");
    const [section] = source.match(/<section class="row">\s*<h2>Relay<\/h2>[\s\S]*?<\/section>/);
    const {window} = new JSDOM(section);
    t.after(() => window.close());
    t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url.href, "https://draft.example/usage");
        assert.equal(options.method, "GET");
        assert.equal(options.credentials, "omit");
        assert.equal(options.redirect, "error");
        return Response.json({day: "2026-12-21", used: 3, limit: 100, enabled: true});
    });
    let stored;
    globalThis.document = window.document;
    globalThis.browser = {storage: {local: {
        async get(key) {
            assert.equal(key, "dalaRelay");
            return stored ? {dalaRelay: stored} : {};
        },
        async set(value) { stored = value.dalaRelay; }
    }}};
    t.after(() => {
        delete globalThis.document;
        delete globalThis.browser;
    });
    await import("./extension/relay-options.js");
    const get = id => document.getElementById(id);
    const enabled = get("dala-relay-enabled");
    const address = get("dala-relay-url");
    const key = get("dala-relay-site-key");
    const status = get("dala-relay-status");
    const save = get("save-dala-relay");
    assert.equal(enabled.checked, true);
    assert.equal(address.value, defaultRelayConfig.url);
    assert.equal(key.value, defaultRelayConfig.turnstileSiteKey);
    assert.equal(stored, undefined);

    address.value = "http://relay.example";
    await save.onclick();
    assert.match(status.textContent, /HTTPS Worker address/);
    assert.equal(stored, undefined);

    enabled.checked = false;
    address.value = customConfig.url;
    key.value = customConfig.turnstileSiteKey;
    await save.onclick();
    assert.deepEqual(stored, {enabled: false, ...customConfig});

    await import("./extension/relay-options.js?reload");
    assert.equal(enabled.checked, false);
    assert.equal(address.value, customConfig.url);
    assert.equal(key.value, customConfig.turnstileSiteKey);

    address.value = "https://draft.example/reader";
    await get("test-dala-relay").onclick();
    assert.match(status.textContent, /Relay is enabled\. 3 of 100 requests used on 2026-12-21 UTC/);
    assert.equal(fetch.mock.callCount(), 1);
    assert.deepEqual(stored, {enabled: false, ...customConfig});

    await get("reset-dala-relay").onclick();
    assert.deepEqual(stored, {enabled: true, ...defaultRelayConfig});
    assert.equal(enabled.checked, true);
    assert.equal(address.value, defaultRelayConfig.url);
    assert.equal(key.value, defaultRelayConfig.turnstileSiteKey);
});
