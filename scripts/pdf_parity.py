"""Compare EPUBs made by the master server and browser bundle from real PDFs."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import escape
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from threading import Thread
import time
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from file_diff import compare, read_book
from file_report import describe, page, verdict
from parity_files import ROOT, SCRATCH, git, now, server

WORK = SCRATCH / "pdf-trial"
OUT = ROOT / "parity-out" / "pdf-input"
SITE = ROOT / "web" / "build" / "site"
MAX_PDF = 10 * 1024 * 1024
CASES = {
    1: ("Fun Facts About the Moon", "https://nightsky.jpl.nasa.gov/media/documents/attachments/Fun_Facts_About_the_Moon.pdf"),
    2: ("Observation of Gravitational Waves from a Binary Black Hole Merger", "https://dcc-llo.ligo.org/public/0122/P150914/014/LIGO-P150914_Detection_of_GW150914.pdf"),
    3: ("NASA’s Readiness for the Artemis II Crewed Mission to Lunar Orbit", "https://oig.nasa.gov/wp-content/uploads/2024/05/ig-24-011.pdf"),
    4: ("Moon lithograph", "https://science.nasa.gov/wp-content/uploads/2024/01/62217main-moon-lithograph.pdf"),
    5: ("The Moon’s phases in Oreos", "https://spaceplace.nasa.gov/review/oreo-moon/oreo-moon.pdf"),
}


def check_disk():
    if shutil.disk_usage(ROOT).free < 2**31 or shutil.disk_usage(SCRATCH).free < 500 * 1024**2:
        raise RuntimeError("Disk limit reached.")


def request(url, data=None):
    headers = {"User-Agent": "Mozilla/5.0", "Accept": "*/*"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    body = json.dumps(data).encode() if data is not None else None
    with urlopen(Request(url, data=body, headers=headers), timeout=35) as response:
        result = response.read(MAX_PDF + 1)
        if len(result) > MAX_PDF:
            raise ValueError("Response exceeds the size limit.")
        return result


def validate_epub(path):
    with ZipFile(path) as book:
        if book.testzip() is not None or book.read("mimetype").strip() != b"application/epub+zip":
            raise ValueError("Invalid EPUB archive.")
        for name in book.namelist():
            if name.endswith((".xhtml", ".opf", ".ncx")):
                ElementTree.fromstring(book.read(name))
    return describe(path)


def baseline(number, master):
    check_disk()
    title, url = CASES[number]
    folder = WORK / f"{number:02}"
    folder.mkdir(exist_ok=True)
    input_path = folder / "input.pdf"
    data = dict(title=title, url=url, master=master, paths={})
    result = dict(started=now())
    try:
        if not input_path.exists():
            pdf = request(url)
            if b"%PDF-" not in pdf[:1024]:
                raise ValueError("The origin returned something other than a PDF.")
            input_path.write_bytes(pdf)
        pdf_info = subprocess.check_output(["pdfinfo", str(input_path)], text=True, timeout=15)
        data.update(pdf_bytes=input_path.stat().st_size,
                    pdf_sha256=sha256(input_path.read_bytes()).hexdigest(),
                    pages=int(next(line.split(":")[1] for line in pdf_info.splitlines() if line.startswith("Pages:"))))
        api = f"http://127.0.0.1:{os.environ['DALA_PARITY_PORT']}"
        job_id = json.loads(request(api + "/jobs", {"sources": [{"url": url}], "no_images": True,
                                                    "output_format": "epub"}))["job_id"]
        result["job_id"] = job_id
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            status = json.loads(request(f"{api}/jobs/{job_id}"))
            result["server_status"] = status["status"]
            if status["status"] == "completed":
                target = folder / "master.epub"
                target.write_bytes(request(f"{api}/jobs/{job_id}/download"))
                result.update(bytes=target.stat().st_size, **validate_epub(target))
                if not any(line == "Original PDF" for chapter in read_book(target).chapters
                           for line in chapter.lines):
                    target.replace(folder / "unmatched-master.epub")
                    raise ValueError("Master completed without extracting the PDF.")
                break
            if status["status"] in {"failed", "interrupted", "cancelled", "user_browser_required", "verification_required"}:
                raise RuntimeError(f"Master job ended with {status['status']}.")
            time.sleep(0.5)
        else:
            raise TimeoutError("Master job did not finish within three minutes.")
    except Exception as error:
        (folder / "master.epub").unlink(missing_ok=True)
        result["error"] = str(error).splitlines()[0]
    result["finished"] = now()
    data["paths"]["master"] = result
    (folder / "run.json").write_text(json.dumps(data, indent=2) + "\n")
    print(f"{number:02} master: {result.get('error', result.get('bytes'))}", flush=True)


def baselines(rows):
    os.environ.setdefault("DALA_PARITY_PORT", "8881")
    master = git("rev-parse", "master^{commit}")
    with tempfile.TemporaryDirectory(dir=WORK, prefix="server-") as temp:
        with server(Path(temp), master), ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(baseline, rows, [master] * len(rows)))


class LocalBundle(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=SITE, **kwargs)

    def do_GET(self):
        if self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<!doctype html><meta charset=utf-8>")
        else:
            super().do_GET()

    def log_message(self, *_):
        pass


def browsers(rows):
    bundle = SITE / "lib" / "dala.js"
    if not bundle.is_file():
        raise FileNotFoundError("Build web/build/site/lib/dala.js before running the browser comparison.")
    bundle_hash = sha256(bundle.read_bytes()).hexdigest()
    with ThreadingHTTPServer(("127.0.0.1", 0), LocalBundle) as assets, sync_playwright() as playwright:
        local_origin = f"http://127.0.0.1:{assets.server_port}"
        Thread(target=assets.serve_forever, daemon=True).start()
        chromium = playwright.chromium.launch(
            headless=True, executable_path=os.getenv("CHROMIUM_BIN", "/usr/bin/chromium"),
            args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
        )
        try:
            context = chromium.new_context(accept_downloads=True, service_workers="block")
            for number in rows:
                check_disk()
                folder = WORK / f"{number:02}"
                data = json.loads((folder / "run.json").read_text())
                if data["url"] != CASES[number][1]:
                    raise ValueError(f"Baseline URL disagrees with case {number:02}.")
                result = dict(started=now(), bundle_sha256=bundle_hash)
                target = folder / "browser.epub"
                if not (folder / "input.pdf").exists():
                    result["error"] = "No downloaded source PDF."
                else:
                    tab = context.new_page()

                    def local_asset(route):
                        address = route.request.url
                        if not address.startswith(local_origin + "/"):
                            route.abort()
                        elif address == local_origin + "/input.pdf":
                            route.fulfill(path=folder / "input.pdf", content_type="application/pdf")
                        else:
                            route.continue_()

                    try:
                        tab.route("**/*", local_asset)
                        tab.goto(local_origin, wait_until="domcontentloaded")
                        with tab.expect_download(timeout=65000) as saved:
                            details = tab.evaluate("""async (url) => {
                                const dala = await import('/lib/dala.js')
                                const convert = async () => {
                                    const input = new Uint8Array(await (await fetch('/input.pdf')).arrayBuffer())
                                    const capture = await dala.fromPdf(input, {url})
                                    const {epub, omitted} = await dala.makeEpub([capture], {images:'none'})
                                    const link = document.createElement('a')
                                    link.href = URL.createObjectURL(new Blob([epub], {type:'application/epub+zip'}))
                                    link.download = 'browser.epub'
                                    link.click()
                                    return {bundle_version: dala.describe().version, omitted}
                                }
                                let timer
                                try {
                                    return await Promise.race([convert(), new Promise((_, reject) => {
                                        timer = setTimeout(() => reject(new Error('PDF conversion timed out')), 60000)
                                    })])
                                } finally {
                                    clearTimeout(timer)
                                }
                            }""", data["url"])
                        saved.value.save_as(target)
                        result.update(bytes=target.stat().st_size, **details, **validate_epub(target))
                    except Exception as error:
                        target.unlink(missing_ok=True)
                        result["error"] = str(error).splitlines()[0]
                    finally:
                        tab.close()
                result["finished"] = now()
                data["paths"]["browser"] = result
                (folder / "run.json").write_text(json.dumps(data, indent=2) + "\n")
                print(f"{number:02} browser: {result.get('error', result.get('bytes'))}", flush=True)
        finally:
            chromium.close()
            assets.shutdown()


def review(rows):
    cells = []
    folders = []
    for number in rows:
        check_disk()
        folder = WORK / f"{number:02}"
        record = folder / "run.json"
        data = json.loads(record.read_text())
        old, new = (data["paths"][name] for name in ("master", "browser"))
        links = [f'<a href="{escape(data["url"], quote=True)}">Original URL</a>', '<a href="run.json">Run details</a>']
        if (folder / "input.pdf").is_file():
            links.append('<a href="input.pdf">Downloaded PDF</a>')
        for name, artifact in (("master", old), ("browser", new)):
            if "error" in artifact:
                links.append(f"{name.title()}: {escape(artifact['error'])}")
            else:
                links.append(f'<a href="{name}.epub">{name.title()} EPUB</a>')
        navigation = '<p><a href="../index.html">All cases</a> · ' + " · ".join(links) + "</p>"
        diff = folder / "diff.html"
        stats = {}
        if "error" not in old and "error" not in new:
            stats = compare(folder / "master.epub", folder / "browser.epub", diff)
            diff.write_text(diff.read_text().replace("<header>", "<header>" + navigation, 1))
        else:
            diff.write_text(page("PDF comparison unavailable", navigation))
        result, reason = verdict(stats, old, new)
        data["comparison"] = dict(verdict=result, reason=reason, stats=stats)
        record.write_text(json.dumps(data, indent=2) + "\n")
        words = f"{stats['left_words']:,} → {stats['right_words']:,}" if stats else "—"
        coverage = f"{stats['coverage']:.1%}" if stats else "—"
        cells.append(
            f'<tr><td><a href="{number:02}/diff.html">{escape(data["title"])}</a></td>'
            f'<td>{data.get("pages", "—")}</td><td>{words}</td><td>{coverage}</td><td>{escape(reason)}</td></tr>'
        )
        folders.append(folder)
    index = page("PDF input EPUB parity",
                 '<p>Both conversions disable images. Word coverage measures case-insensitive baseline word '
                 'occurrences retained in the browser EPUB independently of order.</p>'
                 '<table><tr><th>Source</th><th>PDF pages</th><th>Words</th><th>Coverage</th><th>Review</th></tr>'
                 + "".join(cells) + "</table>")
    names = ("input.pdf", "master.epub", "browser.epub", "run.json", "diff.html")
    if sum((folder / name).stat().st_size for folder in folders for name in names
           if (folder / name).is_file()) + len(index.encode()) > 70_000_000:
        raise RuntimeError("The PDF evidence would exceed the checkout write limit.")
    OUT.mkdir(parents=True, exist_ok=True)
    for folder in folders:
        destination = OUT / folder.name
        destination.mkdir(exist_ok=True)
        for name in names:
            if (folder / name).is_file():
                shutil.copy2(folder / name, destination / name)
            else:
                (destination / name).unlink(missing_ok=True)
    (OUT / "index.html").write_text(index)
    print(f"Review: {OUT / 'index.html'}", flush=True)


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=int, nargs="+", choices=CASES, default=list(CASES))
    parser.add_argument("--phase", choices=("all", "master", "browser"), default="all",
                        help="Run only the master or browser phase to reuse collected evidence.")
    args = parser.parse_args()
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "OPENROUTER_API_KEY", "DALA_PAID_LEDGER"):
        os.environ.pop(key, None)
    os.environ["BROWSER"] = "/bin/false"
    check_disk()
    WORK.mkdir(exist_ok=True)
    if args.phase in {"all", "master"}:
        baselines(args.rows)
    if args.phase in {"all", "browser"}:
        browsers(args.rows)
        review(args.rows)


if __name__ == "__main__":
    run()
