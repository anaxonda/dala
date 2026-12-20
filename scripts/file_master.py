"""Run the master CLI and Chrome popup as file conversion baselines."""

import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright


SERVER_URL = "http://127.0.0.1:" + str(int(os.environ.get("DALA_PARITY_PORT", "8814")))
NAVIGATION_TIMEOUT_MS = 30_000
CONVERSION_TIMEOUT_SECONDS = 100

CLI_OPTIONS = {
    "default": [],
    "no-comments": ["--no-comments"],
    "comments-only": ["--no-article"],
    "no-images": ["--no-images"],
    "grayscale": ["--image-color", "grayscale"],
    "translated": [
        "--translate", "es",
        "--translation-provider", "llm",
        "--llm-provider", "openrouter",
    ],
}


def _output_format(out: Path) -> str:
    if out.suffix not in {".epub", ".pdf"}:
        raise ValueError("Master output must have an .epub or .pdf suffix")
    return out.suffix[1:]


def _translation_key(option: str) -> str:
    if option != "translated":
        return ""
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not key or not os.getenv("DALA_PAID_LEDGER"):
        raise RuntimeError("Use parity_files.py to enable the paid case")
    return key


class Master:
    def __init__(self, checkout: Path, profile: Path):
        self.extension = checkout.resolve() / "extension_chrome"
        self.profile = profile.resolve()

    def __enter__(self):
        self.playwright = sync_playwright().start()
        try:
            self.context = self.playwright.chromium.launch_persistent_context(
                self.profile,
                executable_path=shutil.which("chromium"),
                channel="chromium",
                headless=True,
                env={k:v for k,v in os.environ.items() if k != "OPENROUTER_API_KEY"},
                args=[
                    f"--disable-extensions-except={self.extension}",
                    f"--load-extension={self.extension}",
                    "--host-resolver-rules=MAP translate.google* ~NOTFOUND,"
                    "MAP translate-pa.googleapis.com ~NOTFOUND",
                ],
                timeout=NAVIGATION_TIMEOUT_MS,
            )
            self.context.set_default_timeout(NAVIGATION_TIMEOUT_MS)
            workers = self.context.service_workers
            worker = workers[0] if workers else self.context.wait_for_event("serviceworker")
            self.extension_url = worker.url.rsplit("/", 1)[0]
            self.control = self.context.pages[0]
            self.control.goto(f"{self.extension_url}/options.html")
        except BaseException:
            self.playwright.stop()
            raise
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        try:
            self.context.close()
        finally:
            self.playwright.stop()

    def download(self, url: str, option: str, out: Path) -> None:
        output_format = _output_format(out)
        if option not in CLI_OPTIONS:
            raise ValueError(f"Unknown master file option {option!r}")
        _translation_key(option)
        settings = {
            "server_url": SERVER_URL,
            "image_preset": "balanced",
            "output_format": output_format,
            "no_comments": option == "no-comments",
            "no_article": option == "comments-only",
            "no_images": option == "no-images",
            "image_color": "grayscale" if option == "grayscale" else "color",
            "translation_enabled": option == "translated",
            "translation_target_lang": "es" if option == "translated" else "",
            "translation_provider": "llm",
            "llm_provider": "openrouter" if option == "translated" else "auto",
            "llm_model": os.environ["DALA_PARITY_MODEL"] if option == "translated" else "",
        }
        with TemporaryDirectory(dir=self.profile) as saved:
            settings["server_save_dir"] = saved
            self._download_page(url, out, settings, Path(saved))

    def _download_page(self, url: str, out: Path, settings: dict, saved: Path) -> None:
        self.control.evaluate(
            """async settings => {
                await chrome.storage.local.remove("lastDalaJob");
                await chrome.storage.local.set({savedOptions: settings});
                await chrome.action.setBadgeText({text: ""});
            }""",
            settings,
        )
        target = self.context.new_page()
        popup = None
        started = False
        try:
            target.goto(url, wait_until="domcontentloaded")
            target.bring_to_front()
            tab_id = self.control.evaluate(
                "async () => (await chrome.tabs.query({active:true, currentWindow:true}))[0].id"
            )
            # The popup reads the active tab once at startup.
            with self.context.expect_page() as new_popup:
                self.control.evaluate(
                    "url => chrome.tabs.create({url, active: false}).then(() => null)",
                    f"{self.extension_url}/popup.html",
                )
            popup = new_popup.value
            popup.wait_for_function(
                """id => typeof currentTab !== "undefined" && currentTab?.id === id""",
                arg=tab_id,
                polling=100,
            )
            popup.bring_to_front()
            status = popup.locator("#server-status.online, #server-status.offline")
            status.wait_for(timeout=10_000)
            if "offline" in (status.get_attribute("class") or ""):
                raise RuntimeError(f"Master popup could not reach its server at {SERVER_URL}")
            popup.get_by_role("button", name="Download Page", exact=True).click()
            started = True
            self._collect_download(saved, out)
            started = False
        finally:
            if started:
                self.control.evaluate(
                    """() => {
                        chrome.runtime.sendMessage({action: "cancel-download"}).catch(() => {});
                    }"""
                )
                try:
                    self.control.wait_for_function(
                        """async () => !(await chrome.storage.local.get("downloadActive")).downloadActive""",
                        polling=100,
                        timeout=3_000,
                    )
                except PlaywrightTimeoutError:
                    pass
            self.control.evaluate("() => chrome.storage.local.remove('savedOptions')")
            if popup is not None and not popup.is_closed():
                popup.close()
            target.close()

    def _collect_download(self, saved: Path, out: Path) -> None:
        deadline = monotonic() + CONVERSION_TIMEOUT_SECONDS
        last_status = None
        while monotonic() < deadline:
            result = self.control.evaluate(
                """async () => {
                    const {lastDalaJob, downloadActive} = await chrome.storage.local.get([
                        "lastDalaJob", "downloadActive",
                    ]);
                    return {
                        status: lastDalaJob?.status,
                        badge: await chrome.action.getBadgeText({}),
                        active: !!downloadActive,
                    };
                }"""
            )
            last_status = result.get("status")
            if result["badge"] == "OK" and not result["active"]:
                files = list(saved.glob(f"*{out.suffix}"))
                if len(files) != 1 or files[0].stat().st_size == 0:
                    raise RuntimeError("Master popup completed without a usable saved file")
                out.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(files[0], out)
                return
            if result["badge"] == "ERR":
                raise RuntimeError(f"Master popup conversion failed (job status {last_status or 'unknown'})")
            self.control.wait_for_timeout(250)
        raise TimeoutError(f"Master popup timed out (job status {last_status or 'unknown'})")


def cli(checkout: Path, url: str, option: str, out: Path) -> None:
    output_format = _output_format(out)
    flags = CLI_OPTIONS[option]
    key = _translation_key(option)
    env = os.environ.copy()
    if key:
        flags = [*flags, "--llm-model", os.environ["DALA_PARITY_MODEL"]]
        env["OPENROUTER_API_KEY"] = key
    else:
        env.pop("OPENROUTER_API_KEY", None)
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as temporary:
        path = Path(temporary) / out.name
        command = [
            sys.executable, "main.py", url, "--format", output_format,
            "--image-preset", "balanced", "--output", str(path), *flags,
        ]
        with subprocess.Popen(
            command,
            cwd=checkout,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        ) as process:
            try:
                code = process.wait(timeout=CONVERSION_TIMEOUT_SECONDS)
            except BaseException:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                raise
        if code or not path.is_file() or path.stat().st_size == 0:
            raise RuntimeError(f"Master CLI produced no usable {output_format.upper()} (exit {code})")
        path.replace(out)
