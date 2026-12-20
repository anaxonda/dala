import {cp, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

const web = new URL("../", import.meta.url);
const shared = new URL("./", import.meta.url);
const chrome = new URL("../extension_chrome/", web);
const firefox = new URL("../firefox_extension/", web);
const site = new URL("build/site/", web);

const sharedFiles = ["launch.html", "launch.js", "launch.css"];
const commonLegacyFiles = [
    "chrome-shim.js", "icon.png", "keyboard-shortcut.js", "options.html", "options.js",
    "popup.css", "popup.html", "popup.js", "queue-ui.js", "shared-forum.js"
];

await Promise.all(["index.html", "app.js", "style.css", "reader.js"].map(file => readFile(new URL(file, site))));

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
        cp(new URL("background.js", source), new URL("background.js", output)),
        cp(site, new URL("app/", output), {recursive: true}),
        cp(new URL("background.js", shared), new URL("engine-bridge.js", output))
    ]);

    const index = new URL("app/index.html", output);
    const html = await readFile(index, "utf8");
    await writeFile(index, html.replace(/connect-src[^;"]*/, "connect-src 'self' http: https:"));

    const manifest = JSON.parse(await readFile(new URL("manifest.json", source), "utf8"));
    manifest.description = "Save and bundle web articles as EPUBs.";
    (manifest.action || manifest.browser_action).default_popup = "launch.html";
    manifest.content_scripts[0].js.push("content.js");
    if (name === "chromium") {
        manifest.background.service_worker = "worker.js";
        await writeFile(new URL("worker.js", output), "importScripts('background.js', 'engine-bridge.js');\n");
    } else {
        manifest.background.scripts.push("engine-bridge.js");
    }

    await writeFile(new URL("manifest.json", output), JSON.stringify(manifest, null, 2) + "\n");
    console.log(`Built ${name} extension in ${fileURLToPath(output)}`);
}
