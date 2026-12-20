import {siteAddress} from "./sites.js";

const input = document.getElementById("dala-sites");
const save = document.getElementById("save-dala-sites");
const status = document.getElementById("dala-sites-status");

browser.storage.local.get("dalaSites").then(({dalaSites}) => {
    input.value = (dalaSites ?? []).join("\n");
    input.disabled = save.disabled = false;
}).catch(() => { status.textContent = "Could not read your saved sites."; });

save.addEventListener("click", async () => {
    const addresses = new Set();
    for (const line of input.value.split("\n")) {
        if (!line.trim()) continue;
        const address = siteAddress(line.trim());
        if (!address) {
            status.textContent = "Enter a full http:// or https:// address without a login, query or fragment.";
            input.focus();
            return;
        }
        addresses.add(address);
    }
    save.disabled = true;
    try {
        await browser.storage.local.set({dalaSites: [...addresses]});
        input.value = [...addresses].join("\n");
        status.textContent = "Sites saved.";
    } catch {
        status.textContent = "Could not save your sites. Try again.";
    } finally {
        save.disabled = false;
    }
});
