(() => {
    if (document.documentElement.dataset.dala === "1") return;
    document.documentElement.dataset.dala = "1";
    let adding = false;

    function capturePage() {
        const html = document.documentElement.outerHTML;
        // Leave room for storage and message overhead. Longer pages can be
        // retrieved by the extension engine from their original URL.
        return {url: location.href, ...(html.length <= 1_500_000 && {html})};
    }

    browser.runtime.onMessage.addListener((message, sender, respond) => {
        if (message.action === "dala-capture") respond(capturePage());
    });

    window.addEventListener("message", async event => {
        if (event.source !== window || event.data?.type !== "dala:add" || adding) return;
        adding = true;
        let ok = false;
        try {
            const response = await browser.runtime.sendMessage({action: "dala-bookmarklet", capture: capturePage()});
            ok = response?.ok === true;
        } catch (error) {
            console.warn("Dala could not add this page", error);
        } finally {
            adding = false;
            window.postMessage({type: "dala:added", ok, id: event.data.id}, location.origin);
        }
    });
})();
