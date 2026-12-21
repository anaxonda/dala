import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {runInContext} from "node:vm";
import {JSDOM} from "jsdom";

const built = new URL("../build/extension-chromium/", import.meta.url);
const read = path => readFile(new URL(path, built), "utf8");

async function options(t, saved) {
    const html = await read("options.html");
    const jsdom = new JSDOM(html, {runScripts: "outside-only"});
    const {window} = jsdom;
    t.after(() => window.close());
    const dom = id => window.document.getElementById(id);
    window.browser = {storage: {local: {
        get: async keys => Object.fromEntries([keys].flat().map(key => [key, saved[key]])),
        set: async values => { Object.assign(saved, values); },
    }}};
    let connected = false;
    window.fetch = async () => connected
        ? Response.json({status: "ok"})
        : new Response(null, {status: 503});
    const fetch = t.mock.method(window, "fetch");
    const scripts = await Promise.all(["options.js", "engine-options.js", "anthropic-options.js"].map(read));
    for (const script of scripts) runInContext(script, jsdom.getInternalVMContext());
    return {dom, fetch, connect: () => { connected = true; }};
}

test("browser-only settings avoid server probes and save the blocked-page preference separately", async t => {
    const saved = {dalaEngine: "browser"};
    const {dom, fetch} = await options(t, saved);
    await new Promise(setImmediate);
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(dom("opt-server-url").disabled, true);
    assert.equal(dom("opt-save-folder").disabled, true);
    const blocked = dom("dala-open-blocked");
    assert.equal(blocked.checked, true);
    blocked.checked = false;
    await blocked.onchange();
    assert.equal(saved.browserOpenBlocked, false);
    assert.equal(saved.savedOptions, undefined);
});

test("Automatic leaves the URL editable and enables server settings on reconnect", async t => {
    const {dom, connect} = await options(t, {browserOpenBlocked: false});
    await new Promise(setImmediate);
    assert.equal(dom("opt-server-url").disabled, false);
    assert.equal(dom("opt-save-folder").disabled, true);
    assert.equal(dom("init-browser-profile").disabled, true);
    assert.equal(dom("dala-open-blocked").checked, false);
    connect();
    await dom("dala-check-server").onclick();
    assert.equal(dom("opt-save-folder").disabled, false);
    assert.equal(dom("init-browser-profile").disabled, false);
});

test("Anthropic credentials are stored independently of server options", async t => {
    const saved = {dalaEngine: "browser", savedOptions: {llm_provider: "openai"}};
    const {dom} = await options(t, saved);
    await new Promise(setImmediate);
    dom("dala-anthropic-enabled").checked = true;
    dom("dala-anthropic-model").value = "claude-test";
    dom("dala-anthropic-key").value = "sk-ant-example";
    await dom("save-dala-anthropic").onclick();
    assert.equal(JSON.stringify(saved.dalaAnthropic), JSON.stringify({
        enabled: true, model: "claude-test", key: "sk-ant-example",
    }));
    assert.deepEqual(saved.savedOptions, {llm_provider: "openai"});
});
