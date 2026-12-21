"""Measure both local browser paths against a concurrent master popup download."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
from urllib.parse import unquote
from zipfile import ZipFile

from bookmarklet_live import BASE, CORE, SITE_DIR, handoff, local_asset
from file_browser import Browser, EXTENSION, SITE
import file_master
from parity_files import OUT, ROOT, SCRATCH, URLS, Runner, git, now, server

DEST = Path(os.environ.get("DALA_PARITY_DEST", OUT / "paired")).resolve()
HOME_RESERVE = 2 * 1024**3 if DEST.is_relative_to(SCRATCH.resolve()) else 5.5e9


def bookmark(url, folder, data):
    record = {"started": now()}
    target = folder / "bookmarklet.epub"
    try:
        with tempfile.TemporaryDirectory(dir=SCRATCH) as tmp, Browser("bookmarklet", Path(tmp)/"profile") as browser:
            context = browser.context
            context.route(BASE + "**", local_asset)
            app = context.new_page()
            app.goto(SITE, wait_until="domcontentloaded")
            code = app.locator("#bookmark[href]").get_attribute("href")
            article = context.new_page()
            nav = article.goto(url, wait_until="domcontentloaded", timeout=45000)
            data["coop"] = nav.headers.get("cross-origin-opener-policy", "") if nav else ""
            article.evaluate("""() => {
                window.loaderStatus = 'pending'
                for (const event of ['load','error']) document.addEventListener(event, e=>{
                    if (e.target?.src === 'https://anaxonda.github.io/dala/capture.js')
                        window.loaderStatus = event === 'load' ? 'loaded' : 'blocked'
                },true)
            }""")
            article.evaluate(unquote(code.removeprefix("javascript:")))
            try:
                downloaded = handoff(app, article, data, Path(tmp))
                downloaded.save_as(target)
                downloaded.delete()
            finally:
                if not article.is_closed() and data["handoff"] != "verification":
                    data["loader"] = article.evaluate("window.loaderStatus || 'unknown'")
            with ZipFile(target) as book:
                if book.testzip() or book.read("mimetype").strip() != b"application/epub+zip":
                    raise ValueError("Invalid EPUB")
            record["bytes"] = target.stat().st_size
    except Exception as error:
        target.unlink(missing_ok=True)
        record["error"] = re.sub(r"https?://\S+", "[publisher]", str(error).splitlines()[0][:160] or type(error).__name__)
        if data["handoff"] == "pending":
            data["handoff"] = "failed"
    record["finished"] = now()
    print("bookmarklet", record.get("bytes", record.get("error")), flush=True)
    return record


def collect(rows):
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "OPENROUTER_API_KEY", "DALA_PAID_LEDGER"):
        os.environ.pop(key, None)
    os.environ["BROWSER"] = "/bin/false"
    SCRATCH.mkdir(exist_ok=True, parents=True)
    DEST.mkdir(exist_ok=True, parents=True)
    file_master.CONVERSION_TIMEOUT_SECONDS = 240
    ref, branch = git("rev-parse", "master^{commit}"), git("rev-parse", "HEAD")
    builds = {f.name:sha256(f.read_bytes()).hexdigest() for f in
              (SITE_DIR / "capture.js", SITE_DIR / "app.js", EXTENSION / "background.js", EXTENSION / "content.js")}
    with tempfile.TemporaryDirectory(dir=SCRATCH) as tmp, ExitStack() as stack:
        work = Path(tmp)
        os.environ["DALA_DEBUG_DIR"] = str(work / "debug")
        checkout = stack.enter_context(server(work, ref))
        threads = {}
        for name in ("master", "extension"):
            pool = stack.enter_context(ThreadPoolExecutor(1))
            runner = Runner(name, work, checkout)
            stack.callback(pool.submit, runner.stack.close)
            threads[name] = pool, runner
        for n in rows:
            if shutil.disk_usage(ROOT).free < HOME_RESERVE or shutil.disk_usage(work).free < 650e6:
                raise RuntimeError("Disk limit reached")
            url = URLS[n][1]
            data = dict(master=ref, branch=branch, url=url, started=now(), builds=builds, handoff="pending", loader="unknown")
            print(now(), n, url, flush=True)
            target = DEST / f"{n:02}"
            target.mkdir(exist_ok=True)
            with tempfile.TemporaryDirectory(dir=DEST) as staging:
                folder = Path(staging)
                jobs = {name:pool.submit(runner.run, url, "default", folder, 0)
                        for name,(pool,runner) in threads.items()}
                saved = bookmark(url, folder, data)
                paths = {name:job.result() for name,job in jobs.items()}
                paths["bookmarklet"] = saved
                data.update(paths=paths,finished=now())
                (folder / "run.json").write_text(json.dumps(data,indent=2)+"\n")
                (target / "run.json").unlink(missing_ok=True)
                for name in paths:
                    book = folder / f"{name}.epub"
                    if book.exists():
                        book.replace(target/book.name)
                    else:
                        (target/book.name).unlink(missing_ok=True)
                (folder / "run.json").replace(target/"run.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=int, nargs="+", choices=CORE)
    collect(parser.parse_args().rows or CORE)
