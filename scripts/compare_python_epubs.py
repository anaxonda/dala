"""Compare the checkout's CLI and HTTP conversion outputs to a Git revision offline."""

import argparse
import asyncio
from datetime import datetime
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
from unittest.mock import patch
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CASES = ROOT / "tests" / "fixtures" / "golden"
SCRATCH = Path("/tmp/dala-browser-scratch")
SAVED_AT = "2026-01-01T12:00:00+00:00"
CLI_FLAGS = {
    "no_comments": "--no-comments",
    "no_images": "--no-images",
    "youtube_timestamps": "--yt-timestamps",
}


class FixedDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        fixed = cls.fromisoformat(SAVED_AT)
        return fixed.astimezone(tz) if tz else fixed.replace(tzinfo=None)


async def server_epub(case, html, output):
    import anyio
    import httpx

    from dala.server import app

    async def run_file_operation(operation, *args):
        return operation(*args)

    payload = {
        **case.get("options", {}),
        "sources": [{"url": case["url"], "html": html, "saved_at": SAVED_AT}],
        "server_save_dir": str(output.parent),
        "source_timeout_seconds": 10,
    }

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://dala.test") as client:
        with patch.object(anyio.to_thread, "run_sync", run_file_operation):
            response = await asyncio.wait_for(client.post("/convert", json=payload), timeout=15)
    if response.status_code != 200 or response.headers.get("Content-Type") != "application/epub+zip":
        raise RuntimeError(f"/convert returned {response.status_code} and {response.headers.get('Content-Type')}")
    output.write_bytes(response.content)


def cli_epub(case, html, output):
    from dala import cli
    from dala.core.browser import BrowserFetchResult

    async def captured_page(url, _options):
        if url != case["url"] or html is None:
            raise AssertionError(f"No browser capture for {url}")
        return BrowserFetchResult(url, html, {})

    argv = ["dala", case["url"], "-o", str(output), "--source-timeout-seconds", "10"]
    if html is not None:
        argv.append("--browser")
    for option, enabled in case.get("options", {}).items():
        if option not in CLI_FLAGS or not isinstance(enabled, bool):
            raise ValueError(f"Missing CLI flag mapping for {option}")
        if enabled:
            argv.append(CLI_FLAGS[option])
    with patch.object(sys, "argv", argv), patch.object(cli, "datetime", FixedDatetime):
        with patch.object(cli, "fetch_rendered_source", captured_page):
            cli.main()


def replay_case(source, mode, case_dir, output):
    from aioresponses import aioresponses
    from aioresponses.compat import normalize_url
    import requests

    sys.path.insert(0, str(source))
    case = json.loads((case_dir / "case.json").read_text(encoding="utf-8"))
    html = (case_dir / case["html"]).read_text(encoding="utf-8") if "html" in case else None
    recorded = case.get("responses", {})
    expected = {("GET", normalize_url(url)) for url in recorded}
    blocked = []
    expanduser = os.path.expanduser

    def deny(description):
        blocked.append(description)
        raise RuntimeError(f"Offline replay blocked {description}")

    def guard_network(event, args):
        if event == "socket.__new__" and args[1] != socket.AF_UNIX:
            deny(f"socket family {args[1]}")
        if event in {"socket.connect", "socket.getaddrinfo", "socket.gethostbyname", "socket.gethostbyaddr"}:
            deny(event)
        if event == "subprocess.Popen":
            if args[1] == ["xdg-user-dir", "DOWNLOAD"]:
                raise FileNotFoundError(args[0])
            deny("a child process")
        if event in {"os.exec", "os.fork", "os.posix_spawn", "os.system"}:
            deny(event)

    def isolated_expanduser(path):
        if path == "~" or (isinstance(path, str) and path.startswith("~/")):
            return str(output.parent / path[2:])
        return expanduser(path)

    async def run_in_replay_loop(_loop, _executor, operation, *args):
        # Local fixture operations are small. Inline work also keeps this replay
        # independent of worker scheduling in the environment running it.
        return operation(*args)

    sys.addaudithook(guard_network)
    with (
        patch.object(requests.Session, "request", lambda self, method, url, **kw: deny(f"{method} {url}")),
        patch.object(os.path, "expanduser", isolated_expanduser),
        patch.object(asyncio.BaseEventLoop, "run_in_executor", run_in_replay_loop),
        aioresponses() as replay,
    ):
        for url, response in recorded.items():
            if response.get("final_url", url) != url:
                raise ValueError(f"Redirect replay is unavailable for {url}")
            replay.get(
                url,
                body=(case_dir / response["file"]).read_bytes(),
                content_type=response["content_type"],
                status=response.get("status", 200),
                repeat=True,
            )
        if mode == "cli":
            cli_epub(case, html, output)
        else:
            asyncio.run(server_epub(case, html, output))

    missed = set(replay.requests) - expected
    unused = expected - set(replay.requests)
    if blocked or missed or unused:
        raise AssertionError(f"Blocked: {blocked}, unrecorded: {sorted(missed)}, unused: {sorted(unused)}")
    if not output.is_file():
        raise RuntimeError(f"{mode} did not write an EPUB")


def normalized_members(path):
    with ZipFile(path) as epub:
        members = {item.filename: epub.read(item) for item in epub.infolist()}
        if len(members) != len(epub.infolist()) or members["mimetype"] != b"application/epub+zip":
            raise ValueError(f"Invalid EPUB: {path}")
    container = ElementTree.fromstring(members["META-INF/container.xml"])
    opf = container.find(".//{*}rootfile").attrib["full-path"]
    members[opf] = re.sub(
        rb'(<meta property="dcterms:modified">)[^<]+(</meta>)',
        rb'\g<1>1970-01-01T00:00:00Z\g<2>',
        members[opf],
    )
    return members


def compare(reference, checkout, keep_epubs):
    revision = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", f"{reference}^{{commit}}"], cwd=ROOT, text=True,
    ).strip()
    cases = sorted(CASES.glob("*/case.json"))
    if not cases:
        raise RuntimeError(f"No fixture cases found in {CASES}")
    print(f"Comparing {checkout} to {revision}", flush=True)
    SCRATCH.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="python-epub-parity-", dir=SCRATCH) as temp:
        work = Path(temp)
        baseline = work / "baseline"
        archive = subprocess.check_output(["git", "archive", revision, "dala", "sites.yaml"], cwd=ROOT)
        with tarfile.open(fileobj=BytesIO(archive)) as tree:
            tree.extractall(baseline, filter="data")

        failures = []
        for case in cases:
            name = case.parent.name
            for mode in ("cli", "server"):
                books = {}
                for label, source in (("baseline", baseline), ("checkout", checkout)):
                    run_dir = work / "runs" / label / mode / name
                    run_dir.mkdir(parents=True)
                    output = run_dir / "result.epub"
                    result = subprocess.run(
                        [sys.executable, __file__, "--replay", str(source), mode, str(case.parent), str(output)],
                        cwd=source, capture_output=True, text=True, timeout=40,
                        env={
                            "PATH": os.defpath,
                            "TMPDIR": str(run_dir),
                            "PYTHONHASHSEED": "0",
                            "PYTHONDONTWRITEBYTECODE": "1",
                            "PYTHON_DOTENV_DISABLED": "1",
                            "TZ": "UTC",
                            "DALA_JOB_STATE_DIR": str(run_dir / "jobs"),
                        },
                    )
                    if result.returncode:
                        raise RuntimeError(f"{label} {mode} {name}\n{result.stdout}{result.stderr}")
                    books[label] = normalized_members(output)
                    if keep_epubs:
                        saved = keep_epubs / label / mode / f"{name}.epub"
                        saved.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(output, saved)
                base, current = books["baseline"], books["checkout"]
                changed = [key for key in sorted(base.keys() | current.keys()) if base.get(key) != current.get(key)]
                if changed:
                    failures.append((name, mode))
                status = f"differing members: {', '.join(changed)}" if changed else f"{len(base)} members identical"
                print(f"{name:10} {mode:6} {status}", flush=True)
    return bool(failures)


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--replay":
        source, mode, case_dir, output = sys.argv[2:]
        replay_case(Path(source), mode, Path(case_dir), Path(output))
        return 0

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", default="master")
    parser.add_argument("--keep-epubs", type=Path, help="Copy the compared EPUBs to this directory")
    args = parser.parse_args()
    return compare(args.reference, ROOT, args.keep_epubs)


if __name__ == "__main__":
    raise SystemExit(main())
