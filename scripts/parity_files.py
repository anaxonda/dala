"""Run time-grouped live downloads. See docs/parity-files.md for setup and scope."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
import json
import os
import re
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "web" / "real"))
from collect import CORPUS

OUT = ROOT / "parity-out"
SCRATCH = Path("/tmp/dala-browser-scratch")
PATHS = ("cli", "master", "extension", "bookmarklet", "paste")
URLS = dict(enumerate(CORPUS, start=1))
URLS[24] = ("YouTube", "https://www.youtube.com/watch?v=UF8uR6Z6KLc")
URLS[25] = ("Short translation", "https://simple.wikipedia.org/wiki/Drainage_basin")
URLS[26] = ("Second translation", URLS[25][1])
URLS[27] = ("Third translation", URLS[25][1])
URLS[28] = ("Standard parameter routing", URLS[25][1])
URLS[29] = ("After banner removal", URLS[25][1])
CASES = {f"{i:02}-default": (i, "default") for i in range(1, 25)}
for i, opt in [(23, "no-comments"), (23, "comments-only"), (6, "no-images"),
               (6, "grayscale"), (25, "translated"), (26, "translated"), (27, "translated"), (28, "translated"),
               (29, "translated")]:
    CASES[f"{i:02}-{opt}"] = i, opt


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


@contextmanager
def server(work, ref):
    checkout = work / "master"
    checkout.mkdir()
    with subprocess.Popen(["git", "archive", ref], cwd=ROOT, stdout=subprocess.PIPE) as archive:
        with tarfile.open(fileobj=archive.stdout, mode="r|") as tar:
            tar.extractall(checkout, filter="data")
        if archive.wait():
            raise RuntimeError("Could not export master")
    addr = ("127.0.0.1", int(os.environ.get("DALA_PARITY_PORT", "8814")))
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(addr)
    env = dict(os.environ, HOME=str(work), XDG_CONFIG_HOME=str(work), DALA_JOB_STATE_DIR=str(work / "jobs"),
               DALA_BROWSER_PROFILE_DIR=str(work / "server-profile"))
    with subprocess.Popen([sys.executable, "server.py", "--no-open", "--host", addr[0], "--port", str(addr[1])],
                          cwd=checkout, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT) as process:
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Master server stopped")
                try:
                    socket.create_connection(addr, timeout=1).close()
                    break
                except OSError:
                    time.sleep(.25)
            else:
                raise TimeoutError("Master server startup timed out")
            yield checkout
        finally:
            process.terminate()
            try:
                process.wait(10)
            except subprocess.TimeoutExpired:
                process.kill()


class Runner:
    """Keep each synchronous Playwright client on its own thread and in a fresh profile."""

    def __init__(self, name, work, checkout):
        self.name, self.work, self.checkout = name, work, checkout
        self.stack = ExitStack()
        self.client = None

    def run(self, url, option, folder, delay):
        from file_browser import Browser
        from file_master import Master, cli
        time.sleep(delay)
        target = folder / (self.name + ".epub")
        record = {"started": now()}
        try:
            if self.name == "cli":
                cli(self.checkout, url, option, target)
            else:
                if not self.client:
                    profile = self.work / (self.name + "-profile")
                    client = Master(self.checkout, profile) if self.name == "master" else Browser(self.name, profile)
                    self.client = self.stack.enter_context(client)
                self.client.download(url, option, target)
            with ZipFile(target) as book:
                if book.testzip() or book.read("mimetype").strip() != b"application/epub+zip":
                    raise ValueError("Invalid EPUB")
            record["bytes"] = target.stat().st_size
        except Exception as exc:
            target.unlink(missing_ok=True)
            detail = str(exc).splitlines()[0][:220] if str(exc) else type(exc).__name__
            detail = re.sub(r"https?://\S+", "[publisher page]", detail)
            record["error"] = type(exc).__name__ if option == "translated" else detail
            if self.name == "paste" and "marked pages" in detail:
                record["finished"] = now()
                print(folder.name, self.name, detail, flush=True)
                return record
            self.client = None
            try:
                self.stack.close()
            except Exception:
                pass
        record["finished"] = now()
        print(folder.name, self.name, record.get("bytes", record.get("error")), flush=True)
        return record


def collect(keys, work, checkout, reference):
    version = git("rev-parse", "HEAD")
    with ExitStack() as stack:
        clients = []
        for name in PATHS:
            executor = stack.enter_context(ThreadPoolExecutor(max_workers=1))
            runner = Runner(name, work, checkout)
            stack.callback(executor.submit, runner.stack.close)
            clients.append((executor, runner))
        for key in keys:
            if shutil.disk_usage(ROOT).free < 5.5e9 or shutil.disk_usage(work).free < 600e6:
                raise RuntimeError("Insufficient space for another set")
            i, option = CASES[key]
            kind, url = URLS[i]
            print(now(), key, url, flush=True)
            # Keep the previous set usable if collection is interrupted. Publish
            # the run metadata last so the report never mixes two time windows.
            with tempfile.TemporaryDirectory(dir=OUT, prefix=f".{key}-") as staging:
                folder = Path(staging)
                jobs = {r.name: pool.submit(r.run, url, option, folder, n * .8)
                        for n, (pool, r) in enumerate(clients)}
                data = dict(model=os.getenv("DALA_PARITY_MODEL") if option == "translated" else None,
                            url=url, source=kind, option=option, master=reference, branch=version,
                            paths={name: job.result() for name, job in jobs.items()})
                (folder / "run.json").write_text(json.dumps(data, indent=2) + "\n")
                publish_case(folder, OUT / key)


def publish_case(folder, destination):
    destination.mkdir(parents=True, exist_ok=True)
    (destination / "run.json").unlink(missing_ok=True)
    for name in PATHS:
        book = folder / (name + ".epub")
        previous = destination / book.name
        if book.exists():
            book.replace(previous)
        else:
            previous.unlink(missing_ok=True)
    (folder / "run.json").replace(destination / "run.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", nargs="+", choices=CASES)
    parser.add_argument("--reference", default="master")
    parser.add_argument("--openrouter-env", type=Path, help="Enable capped paid cases")
    parser.add_argument("--report-only", action="store_true")
    parser.add_argument("--collect-only", action="store_true")
    args = parser.parse_args()
    if not args.report_only:
        ref = git("rev-parse", args.reference + "^{commit}")
        SCRATCH.mkdir(exist_ok=True, parents=True)
        OUT.mkdir(exist_ok=True)
        keys = args.cases or list(CASES)
        free = [key for key in keys if CASES[key][1] != "translated"]
        for key in ("OPENROUTER_API_KEY", "DISPLAY", "WAYLAND_DISPLAY"):
            os.environ.pop(key, None)
        os.environ["BROWSER"] = "/bin/false"
        from file_budget import MODELS
        paid = [[key] for key in keys if CASES[key][1] == "translated" and args.openrouter_env]
        for batch in [free, *paid]:
            if not batch:
                continue
            with tempfile.TemporaryDirectory(dir=SCRATCH) as directory:
                work = Path(directory)
                os.environ.update(DALA_DEBUG_DIR=str(work / "debug"), DALA_TRANSLATION_CACHE=str(work / "cache"),
                                  DALA_BROWSER_PROFILE_DIR=str(work / "cli-profile"))
                if batch in paid:
                    number = CASES[batch[0]][0]
                    os.environ["DALA_PARITY_MODEL"] = MODELS[number]
                    os.environ["DALA_PARITY_STRICT"] = "0" if number >= 28 else "1"
                    from file_budget import enable
                    enable(work, OUT, args.openrouter_env)
                with server(work, ref) as checkout:
                    collect(batch, work, checkout, ref)
    if not args.collect_only:
        from file_report import report
        report(ROOT, CASES, URLS, PATHS)


if __name__ == "__main__":
    main()
