(() => {
    const engine = document.getElementById("dala-engine");
    const feedback = document.getElementById("dala-engine-status");
    const blocked = document.getElementById("dala-open-blocked");
    const blockedStatus = document.getElementById("dala-open-blocked-status");
    const serverUrl = document.getElementById("opt-server-url");
    const check = document.getElementById("dala-check-server");
    const serverOnly = [
        "opt-save-folder", "opt-archive-server", "opt-browser-fallback", "opt-open-challenge-user-browser",
        "opt-browser-extension-path", "opt-browser-profile-dir", "opt-browser-executable",
        "check-browser-fallback", "server-diagnostics",
    ].map(id => document.getElementById(id).closest(".row"));
    const rows = [serverUrl.closest(".row"), ...serverOnly];
    const notes = rows.map(row => {
        const note = document.createElement("div");
        note.className = "hint";
        note.textContent = "Only used with the dala server";
        row.append(note);
        return note;
    });
    let probe = 0;
    let savedEngine = "auto";

    function render(serverAvailable) {
        const browserOnly = engine.value === "browser";
        rows.forEach((row, i) => {
            const disabled = browserOnly || (i !== 0 && !serverAvailable);
            row.classList.toggle("server-option-offline", browserOnly || !serverAvailable);
            notes[i].hidden = !browserOnly && serverAvailable;
            for (const input of row.querySelectorAll("input, button")) input.disabled = disabled;
        });
    }

    async function checkServer() {
        const attempt = ++probe;
        if (engine.value === "browser") {
            render(false);
            feedback.textContent = "Using the browser engine.";
            return;
        }
        check.disabled = true;
        feedback.textContent = "Checking the dala server…";
        const available = await checkBrowserFallback();
        if (attempt !== probe) return;
        render(available);
        feedback.textContent = available ? "Dala server connected." : "Using the browser engine. The dala server could not be reached.";
        if (available) await refreshTranslationStatus();
    }

    Promise.all([legacyOptionsReady, browser.storage.local.get(["dalaEngine", "browserOpenBlocked"])]).then(([, saved]) => {
        savedEngine = saved.dalaEngine === "browser" ? "browser" : "auto";
        engine.value = savedEngine;
        blocked.checked = saved.browserOpenBlocked !== false;
        engine.disabled = blocked.disabled = false;
        return checkServer();
    }).catch(() => { feedback.textContent = "Could not load your engine settings."; });

    engine.onchange = async () => {
        engine.disabled = true;
        try {
            await browser.storage.local.set({dalaEngine: engine.value});
            savedEngine = engine.value;
            await checkServer();
        } catch {
            engine.value = savedEngine;
            feedback.textContent = "Could not save. Try again.";
        } finally {
            engine.disabled = false;
        }
    };

    blocked.onchange = async () => {
        blocked.disabled = true;
        try {
            await browser.storage.local.set({browserOpenBlocked: blocked.checked});
            blockedStatus.textContent = "Saved.";
        } catch {
            blocked.checked = !blocked.checked;
            blockedStatus.textContent = "Could not save. Try again.";
        } finally {
            blocked.disabled = false;
        }
    };

    check.onclick = checkServer;
    serverUrl.addEventListener("change", checkServer);
    document.getElementById("check-browser-fallback").onclick = checkServer;
})();
