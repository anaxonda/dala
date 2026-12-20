const controls = Array.from(document.querySelectorAll("button[data-action]"));
const statusText = document.querySelector("[role=status]");

for (const control of controls) {
    control.addEventListener("click", async () => {
        controls.forEach(button => { button.disabled = true; });
        statusText.hidden = true;
        try {
            const response = await browser.runtime.sendMessage({action: control.dataset.action});
            if (!response?.ok) throw new Error(response?.error || "Dala could not complete this action.");
            window.close();
        } catch (error) {
            statusText.textContent = error.message;
            statusText.hidden = false;
        } finally {
            controls.forEach(button => { button.disabled = false; });
        }
    });
}
