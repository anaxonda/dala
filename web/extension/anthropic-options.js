import {defaultAnthropicModel} from "../translation-options.ts";

const settings = document.getElementById("dala-anthropic-settings");
const enabled = document.getElementById("dala-anthropic-enabled");
const model = document.getElementById("dala-anthropic-model");
const key = document.getElementById("dala-anthropic-key");
const save = document.getElementById("save-dala-anthropic");
const status = document.getElementById("dala-anthropic-status");

model.placeholder = defaultAnthropicModel;
browser.storage.local.get("dalaAnthropic").then(({dalaAnthropic}) => {
    enabled.checked = dalaAnthropic?.enabled === true;
    model.value = dalaAnthropic?.model || "";
    key.value = dalaAnthropic?.key || "";
    settings.disabled = false;
}).catch(() => { status.textContent = "Could not load Anthropic settings."; });

save.onclick = async () => {
    settings.disabled = true;
    try {
        await browser.storage.local.set({
            dalaAnthropic: {enabled: enabled.checked, model: model.value.trim(), key: key.value.trim()}
        });
        status.textContent = "Anthropic settings saved.";
    } catch {
        status.textContent = "Could not save Anthropic settings.";
    } finally {
        settings.disabled = false;
    }
};
