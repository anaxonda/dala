import {test} from "node:test";
import assert from "node:assert/strict";
import {urlHandler} from "./url-background.js";

const sender = {id:"extension", frameId:0, tab:{id:4}, url:"https://anaxonda.github.io/epub-tools/", origin:"https://anaxonda.github.io"};
const request = {action:"dala-capture-url", id:"one", url:"https://publisher.example.org/book"};
function setup(t) {
    const savedOptions = {include_cookies:false};
    const old = globalThis.fetch;
    globalThis.browser = {
        runtime:{id:sender.id}, storage:{local:{get:async () => ({savedOptions})}},
        tabs:{query:async () => []}
    };
    const calls = [];
    globalThis.fetch = async (url, init) => {
        assert.equal(init.redirect, "error");
        if (url.startsWith("https://cloudflare-dns.com/")) {
            assert.equal(init.credentials, "omit");
            return Response.json({Status:0,Answer:[{type:1,data:url.includes("private.example")?"192.168.1.1":"8.8.8.8"}]});
        }
        calls.push([url, init.credentials]);
        return new Response("html");
    };
    t.after(() => { globalThis.fetch = old; delete globalThis.browser; });
    return {savedOptions,calls};
}

test("the background uses sender identity, top frame and path even for forged messages", async t => {
    const {calls} = setup(t);
    const handle = urlHandler(async () => assert.fail("unexpected capture"));
    for (const patch of [{frameId:1},{frameId:undefined},{origin:"null"},{id:"another"},{tab:null},
        {url:sender.origin+"/epub-tools-extra"},{url:"https://other.example.org/",origin:undefined}]) {
        assert.deepEqual(await handle({...request,sourceUrl:sender.url,origin:sender.origin},{...sender,...patch}),{error:"unsupported"});
    }
    assert.deepEqual(calls, []);
});

test("all reads enforce destinations and cookie settings, preferring a matching open tab", async t => {
    const {calls,savedOptions} = setup(t);
    const handle = urlHandler(async (url, signal, read) => {
        for (const bad of ["file:///tmp/book","chrome-extension://abc/","http://127.1","http://[::1]","http://private.example.org/"]) {
            await assert.rejects(read(bad),/unsupported/);
        }
        return (await read(url)).text();
    });
    assert.deepEqual(await handle(request,sender),{capture:"html"});
    savedOptions.include_cookies = true;
    await handle(request,sender);
    browser.tabs.query = async () => [{id:3,url:request.url+"#chapter"}];
    browser.tabs.sendMessage = async () => ({url:request.url,html:"open"});
    assert.deepEqual(await handle(request,sender),{capture:"open"});
    assert.deepEqual(calls,[[request.url,"omit"],[request.url,"include"]]);
});

test("three jobs at most, cancellation is scoped to the sender and frees capacity", async t => {
    setup(t);
    const handle = urlHandler(() => new Promise(() => {}));
    const jobs = ["a","b","c"].map(id => handle({...request,id},sender));
    const cancel = {action:"dala-cancel-url",id:"a"};
    await handle(cancel,{...sender,tab:{id:9}});
    assert.deepEqual(await handle(request,sender),{error:"blocked"});
    for (const id of ["a","b","c"]) await handle({...cancel,id},sender);
    for (const job of jobs) assert.deepEqual(await job,{error:"timeout"});
    assert.deepEqual(await handle({...request,url:"file:///foo"},sender),{error:"unsupported"});
});
