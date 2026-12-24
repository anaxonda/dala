import {access, cp, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {fileURLToPath, pathToFileURL} from "node:url";
import {build} from "esbuild";
import JSZip from "jszip";
import {execFileSync} from "node:child_process";
import {testIcon} from "./test-icon.mjs";

const testBuild = process.argv.includes("--test");
const revision = testBuild ? execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {encoding:"utf8"}).trim() : "";
const footer = testBuild ? `<footer>Browser engine build ${revision}</footer>` : "";

const web = new URL("../", import.meta.url);
const shared = new URL("./", import.meta.url);
const chrome = new URL("../extension_chrome/", web);
const firefox = new URL("../firefox_extension/", web);
const site = new URL("build/site/", web);
// epub-tools' built site becomes the extension's "Reading queue & books" page.
// Without it the older page is used.
const tools = process.env.EPUB_TOOLS_DIST ? pathToFileURL(process.env.EPUB_TOOLS_DIST+"/") : new URL("../../epub-tools/dist/", web);
const withTools = await access(new URL("index.html", tools)).then(() => true, () => false);
if (!withTools) console.warn(`No epub-tools build in ${fileURLToPath(tools)}: "Reading queue & books" opens the older page.`);

const sharedFiles = ["launch.html", "launch.js", "launch.css"];
const commonLegacyFiles = [
    "chrome-shim.js", "icon.png", "keyboard-shortcut.js",
    "popup.css", "queue-ui.js", "shared-forum.js"
];

await Promise.all(["index.html", "app.js", "style.css", "bitextual.js", "reader.js"].map(file => readFile(new URL(file, site))));

async function sampleBook() {
    const epub = new JSZip();
    epub.file("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>');
    epub.file("book.opf", '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Reader</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>');
    epub.file("c.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>A short book.</p></body></html>');
    return epub.generateAsync({type: "uint8array"});
}

function replaceRequired(source, original, replacement) {
    if (!source.includes(original)) throw new Error(`Legacy extension entry point changed: ${original}`);
    return source.replace(original, replacement);
}

let optionsHtml = replaceRequired(
    await readFile(new URL("options.html", chrome), "utf8"),
    "<body>",
    `<body>
    <section class="row">
      <label for="dala-engine">Engine</label>
      <select id="dala-engine" disabled>
        <option value="auto">Automatic (use the dala server if running)</option>
        <option value="browser">Browser only</option>
      </select>
      <span role="status" id="dala-engine-status"></span>
      <label><input id="dala-open-blocked" type="checkbox" disabled> Open blocked pages in my browser</label>
      <div class="hint">Used by the browser engine when it cannot read an article.</div>
      <span role="status" id="dala-open-blocked-status"></span>
    </section>
    <section class="row">
      <h2>Relay</h2>
      <fieldset id="dala-relay-settings" disabled>
        <label><input id="dala-relay-enabled" type="checkbox"> Use a relay for blocked public pages</label>
        <label for="dala-relay-url">Worker address</label>
        <input id="dala-relay-url" type="url" autocomplete="off" spellcheck="false">
        <label for="dala-relay-site-key">Turnstile site key</label>
        <input id="dala-relay-site-key" type="text" autocomplete="off" spellcheck="false">
        <div>
          <button type="button" id="save-dala-relay">Save relay settings</button>
          <button type="button" id="reset-dala-relay">Use the default</button>
          <button type="button" id="test-dala-relay">Test</button>
          <span role="status" id="dala-relay-status"></span>
        </div>
      </fieldset>
      <p class="hint">The shared relay is free and has a daily limit for everyone. Please don't use it for bulk downloads; for heavy use, <a href="https://github.com/anaxonda/dala/blob/browser-engine/docs/own-relay.md" target="_blank" rel="noopener noreferrer">run your own</a>.</p>
    </section>
    <section class="row">
      <h2>Anthropic</h2>
      <fieldset id="dala-anthropic-settings" disabled>
        <label><input id="dala-anthropic-enabled" type="checkbox"> Use Anthropic for browser AI</label>
        <p>Applies to browser translation and summaries. Your API key is saved in this extension.</p>
        <label for="dala-anthropic-model">Model</label>
        <input id="dala-anthropic-model" type="text" autocomplete="off" spellcheck="false">
        <label for="dala-anthropic-key">API key</label>
        <input id="dala-anthropic-key" type="password" autocomplete="off">
        <div><button type="button" id="save-dala-anthropic">Save Anthropic settings</button> <span role="status" id="dala-anthropic-status"></span></div>
      </fieldset>
    </section>
    <section class="row">
      <h2><label for="dala-sites">Sites that may use this extension</label></h2>
      <p>Dala and epub-tools on anaxonda.github.io can ask this extension to capture articles and pictures. Approved sites can receive signed-in content from open tabs or when Use site cookies is enabled.</p>
      <p id="dala-sites-help">Add other sites you trust, one address per line. Include a path to limit access to that folder. Remove a line to stop sharing.</p>
      <textarea id="dala-sites" aria-describedby="dala-sites-help" rows="4" cols="44" spellcheck="false"
        placeholder="https://example.org/reading/" disabled></textarea>
      <div><button type="button" id="save-dala-sites" disabled>Save sites</button> <span role="status" id="dala-sites-status"></span></div>
    </section>`
).replace("</body>", footer + '<script src="engine-options.js"></script><script src="relay-options.js"></script><script src="sites-options.js"></script><script src="anthropic-options.js"></script></body>');

optionsHtml = replaceRequired(optionsHtml, "</style>", ".server-option-offline { opacity: 0.65; }\n  </style>");
optionsHtml = replaceRequired(optionsHtml, '<label for="opt-save-folder">Save Folder</label>',
    '<label for="opt-save-folder">Server Save Folder</label>');
optionsHtml = replaceRequired(optionsHtml, "Works across browser and server.", "Used for server downloads.");
optionsHtml = replaceRequired(optionsHtml, 'id="opt-server-url" placeholder="http://127.0.0.1:8000" autocomplete="off">',
    'id="opt-server-url" placeholder="http://127.0.0.1:8000" autocomplete="off">\n    <button id="dala-check-server" type="button" disabled>Check connection</button>');

let optionsScript = replaceRequired(
    await readFile(new URL("options.js", chrome), "utf8"),
    'loadSettings().then(async () => {\n  await refreshTranslationStatus();\n  await checkBrowserFallback();\n});',
    "const legacyOptionsReady = loadSettings();"
);
optionsScript = replaceRequired(optionsScript, 'checkBrowserFallbackBtn.addEventListener("click", checkBrowserFallback);', '');
optionsScript = replaceRequired(optionsScript, '  if (!browserFallbackStatus) return;\n  browserFallbackStatus.textContent = "Checking...";',
    '  if (!browserFallbackStatus) return false;\n  browserFallbackStatus.textContent = "Checking...";');
optionsScript = replaceRequired(optionsScript, '    const status = await response.json();\n    const browser =',
    '    const status = await response.json();\n    if (status.status !== "ok") throw new Error("Unexpected server status.");\n    const browser =');
optionsScript = replaceRequired(optionsScript, "    await renderDiagnostics(serverUrl, status);", "    await renderDiagnostics(serverUrl, status);\n    return true;");
optionsScript = replaceRequired(optionsScript, "    renderDiagnosticsError(err);", "    renderDiagnosticsError(err);\n    return false;");

const popupHtml = replaceRequired(
    await readFile(new URL("popup.html", chrome), "utf8"),
    '<button id="btn-options"',
    '<button id="btn-browser-queue" class="small-btn">Reading queue &amp; books</button>\n        <button id="btn-options"'
).replace("</body>", footer + '<script src="popup-browser.js"></script>\n</body>');

let popupScript = replaceRequired(
    await readFile(new URL("popup.js", chrome), "utf8"),
    'dot.title = "Server Offline";\n        showStatus("Server Offline");',
    'dot.title = "Using the browser engine";\n        showStatus("Using the browser engine.");'
);

popupScript = replaceRequired(popupScript, 'async function getServerBaseUrl() {',
    `async function getServerBaseUrl() {
        if ((await browser.storage.local.get("dalaEngine")).dalaEngine === "browser") {
            throw new Error("Browser only");
        }`);

for (const message of ["Started in background...", "Bundle started..."]) {
    popupScript = replaceRequired(
        popupScript,
        `showStatus("${message}");`,
        `showStatus(document.getElementById("server-status").classList.contains("offline")
            ? "Preparing your book in the background." : "${message}");`
    );
}

for (const [name, source] of [["chromium", chrome], ["firefox", firefox]]) {
    const output = new URL(`build/extension-${name}/`, web);
    await rm(output, {recursive: true, force: true});
    await mkdir(output, {recursive: true});
    await Promise.all([
        ...sharedFiles.map(file => cp(new URL(file, shared), new URL(file, output))),
        ...commonLegacyFiles.map(file => cp(new URL(file, chrome), new URL(file, output))),
        build({
            entryPoints: [fileURLToPath(new URL("content.js", shared))],
            outfile: fileURLToPath(new URL("content.js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        ...["relay-content", "relay-background"].map(script => build({
            entryPoints: [fileURLToPath(new URL(script+".ts", shared))],
            outfile: fileURLToPath(new URL(script+".js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        })),
        cp(site, new URL("app/", output), {recursive: true, filter: source => !/\/lib\/(?!pdf)/.test(source) && !/\/relay(?:-config\.js|-page\.js|\.html)$/.test(source)}),
        build({
            entryPoints: [fileURLToPath(new URL("background.js", shared))],
            outfile: fileURLToPath(new URL("engine-bridge.js", output)),
            define: {__TOOLS__: String(withTools)},
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        build({
            entryPoints: [fileURLToPath(new URL("popup-browser.js", shared))],
            outfile: fileURLToPath(new URL("popup-browser.js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        writeFile(new URL("options.html", output), optionsHtml),
        writeFile(new URL("options.js", output), optionsScript),
        cp(new URL("engine-options.js", shared), new URL("engine-options.js", output)),
        build({
            entryPoints: [fileURLToPath(new URL("sites-options.js", shared))],
            outfile: fileURLToPath(new URL("sites-options.js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        build({
            entryPoints: [fileURLToPath(new URL("anthropic-options.js", shared))],
            outfile: fileURLToPath(new URL("anthropic-options.js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        build({
            entryPoints: [fileURLToPath(new URL("relay-options.js", shared))],
            outfile: fileURLToPath(new URL("relay-options.js", output)),
            bundle: true, format: "iife", target: "es2022", minify: true
        }),
        writeFile(new URL("popup.html", output), popupHtml),
        writeFile(new URL("popup.js", output), popupScript)
    ]);

    if (withTools) {
        await cp(tools, new URL("tools/", output), {recursive: true, filter: source => !/\.(?:map|nojekyll)$/.test(source)});
        // The reader's free voices: an extension may only run its own engine, so it comes along (the voices download when chosen).
        const speech = process.env.BITEXTUAL_SPEECH ? pathToFileURL(process.env.BITEXTUAL_SPEECH+"/") : new URL("../../bilingual/bitextual/packages/web/dist/lib/speech/", web);
        await cp(speech, new URL("tools/speech/", output), {recursive: true}).catch(() => console.warn(`No voice engine in ${fileURLToPath(speech)}: free voices won't work in the extension.`));
        // An extension page can't run the reader's inline script: it's a file here.
        const {readerHtml} = await import(new URL("vendor/bitextual/bitextual.js", tools).href);
        const scripts = [...(await readerHtml(await sampleBook(), {resizeImage: false})).matchAll(/<script>([\s\S]*?)<\/script>/g)];
        if (scripts.length !== 1) throw new Error("Expected one script in the reader");
        await writeFile(new URL("tools/reader.js", output), scripts[0][1]);
        const index = new URL("tools/index.html", output);
        await writeFile(index, (await readFile(index, "utf8")).replaceAll(" https://challenges.cloudflare.com", "")
            .replace(/connect-src[^;"]*/, "connect-src 'self' http: https:"));
    }

    const legacyBackground = await readFile(new URL("background.js", source), "utf8");
    await writeFile(new URL("background.js", output), replaceRequired(
        legacyBackground,
        'extension.openSources("download", message.urls, message.isBundle);',
        'extension.openSources("download", message.urls, message.isBundle, null, message.title);'
    ));

    const index = new URL("app/index.html", output);
    const html = await readFile(index, "utf8");
    await writeFile(index, html.replaceAll(" https://challenges.cloudflare.com", "").replace(/connect-src[^;"]*/, "connect-src 'self' http: https:"));

    const manifest = JSON.parse(await readFile(new URL("manifest.json", source), "utf8"));
    if (testBuild) {
        manifest.name = "dala (browser engine)";
        manifest.short_name = "dala BE";
        (manifest.action || manifest.browser_action).default_title = manifest.name;
        if (name === "firefox") manifest.browser_specific_settings.gecko.id = "dala-browser-engine@anaxonda.github.io";
        // Unpacked Chromium assigns its own ID from the separate directory.
        await writeFile(new URL("icon.png", output), testIcon());
    }
    // The sentence matcher (epub-tools) is WebAssembly.
    if (withTools) {
        const policy = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
        manifest.content_security_policy = manifest.manifest_version === 3 ? {extension_pages: policy} : policy;
    }
    manifest.description = "Save and bundle web articles as EPUBs.";
    (manifest.action || manifest.browser_action).default_popup = "popup.html";
    manifest.content_scripts[0].js.push("content.js");
    manifest.content_scripts.push({
        matches: ["https://anaxonda.github.io/dala/relay.html"],
        js: ["relay-content.js"],
        run_at: "document_idle",
    });
    if (name === "chromium") {
        manifest.permissions.push("offscreen");
        manifest.background.service_worker = "worker.js";
        await writeFile(new URL("worker.js", output), "importScripts('background.js', 'engine-bridge.js', 'relay-background.js');\n");
    } else {
        manifest.background.persistent = false;
        manifest.background.scripts.push("engine-bridge.js", "relay-background.js");
    }

    await writeFile(new URL("manifest.json", output), JSON.stringify(manifest, null, 2) + "\n");
    console.log(`Built ${name} extension in ${fileURLToPath(output)}`);
}
