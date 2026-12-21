import {defaultRelayConfig, validateRelayConfig} from "../relay-config.ts";

const settings = document.getElementById("dala-relay-settings");
const enabled = document.getElementById("dala-relay-enabled");
const address = document.getElementById("dala-relay-url");
const siteKey = document.getElementById("dala-relay-site-key");
const save = document.getElementById("save-dala-relay");
const reset = document.getElementById("reset-dala-relay");
const test = document.getElementById("test-dala-relay");
const status = document.getElementById("dala-relay-status");

function show(config) {
    enabled.checked = config?.enabled !== false;
    address.value = typeof config?.url === "string" ? config.url : defaultRelayConfig.url;
    siteKey.value = typeof config?.turnstileSiteKey === "string" ? config.turnstileSiteKey : defaultRelayConfig.turnstileSiteKey;
}

browser.storage.local.get("dalaRelay").then(({dalaRelay}) => {
    show(dalaRelay);
    settings.disabled = false;
}).catch(() => { status.textContent = "Could not load your relay settings."; });

function draft() {
    try {
        return {enabled: enabled.checked, ...validateRelayConfig({url: address.value, turnstileSiteKey: siteKey.value})};
    } catch (error) {
        status.textContent = error.message;
    }
}

async function persist(config, success) {
    settings.disabled = true;
    try {
        await browser.storage.local.set({dalaRelay: config});
        show(config);
        status.textContent = success;
    } catch {
        status.textContent = "Could not save your relay settings.";
    } finally {
        settings.disabled = false;
    }
}

save.onclick = async () => {
    const config = draft();
    if (config) await persist(config, "Relay settings saved.");
};

reset.onclick = () => persist({enabled: true, ...defaultRelayConfig}, "Default relay restored.");

test.onclick = async () => {
    const config = draft();
    if (!config) return;
    settings.disabled = true;
    status.textContent = "Checking relay…";
    try {
        const response = await fetch(new URL("/usage", config.url), {
            method: "GET", credentials: "omit", redirect: "error",
            referrerPolicy: "no-referrer", cache: "no-store", signal: AbortSignal.timeout(10_000)
        });
        if (!response.ok) {
            status.textContent = `Could not read relay usage (HTTP ${response.status}).`;
            return;
        }
        const usage = await response.json();
        if (typeof usage?.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(usage.day) ||
            !Number.isSafeInteger(usage.used) || usage.used < 0 ||
            !Number.isSafeInteger(usage.limit) || usage.limit < 0 || typeof usage.enabled !== "boolean") {
            status.textContent = "The relay returned an invalid usage response.";
            return;
        }
        const state = usage.enabled ? "Relay is enabled." : "Relay is disabled.";
        status.textContent = `${state} ${usage.used.toLocaleString()} of ${usage.limit.toLocaleString()} requests used on ${usage.day} UTC.`;
    } catch {
        status.textContent = "Could not connect to the relay.";
    } finally {
        settings.disabled = false;
    }
};
