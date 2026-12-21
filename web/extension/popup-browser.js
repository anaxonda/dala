import {clearTranslationCache, testTranslation} from "../translate.ts";
import {translationOptionsFromPopup} from "../translation-options.ts";

const openQueue = document.getElementById("btn-browser-queue");
openQueue.onclick = async () => {
    try {
        const response = await browser.runtime.sendMessage({action: "dala-open-app"});
        if (!response?.ok) throw new Error(response?.error || "Dala could not open the reading queue.");
        window.close();
    } catch (error) {
        showStatus(error.message);
    }
};

function useBrowserEngine() {
    return document.getElementById("server-status").classList.contains("offline");
}

function withBrowserFallback(id, action) {
    const button = document.getElementById(id);
    const serverAction = button.onclick;
    button.onclick = async event => {
        if (!useBrowserEngine()) return serverAction.call(button, event);
        button.disabled = true;
        try {
            await action();
        } catch (error) {
            showStatus(error.message);
        } finally {
            button.disabled = false;
        }
    };
}

document.addEventListener("DOMContentLoaded", () => {
    withBrowserFallback("btn-test-translation", async () => {
        await saveOptions();
        const {savedOptions, dalaAnthropic} = await browser.storage.local.get(["savedOptions", "dalaAnthropic"]);
        const {translation} = translationOptionsFromPopup({
            ...savedOptions, translation_enabled: true, translation_cache: false
        }, dalaAnthropic);
        if (!translation.language) throw new Error("Set a target language first.");
        showStatus("Testing translation…");
        showStatus(await testTranslation(translation));
    });

    withBrowserFallback("btn-clear-translation-cache", () => {
        clearTranslationCache();
        showStatus("Saved translations cleared.");
    });
});
