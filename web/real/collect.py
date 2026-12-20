"""Cache public article snapshots and run Dala's Python /convert reference."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Lock
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zipfile import ZipFile

CORPUS = (
    ("news", "https://www.theguardian.com/science/2022/jul/11/nasa-james-webb-telescope-ancient-galaxy-images"),
    ("news", "https://arstechnica.com/science/2022/07/the-other-firsts-the-rest-of-the-first-five-webb-telescope-images/"),
    ("news", "https://science.nasa.gov/asset/webb/webbs-first-deep-field-unveiled-nircam-image/"),
    ("blog", "https://danluu.com/navigate-url/"),
    ("blog", "https://simonwillison.net/2024/Dec/31/llms-in-2024/"),
    ("blog", "https://jvns.ca/blog/2024/09/12/reasons-i--still--love-fish/"),
    ("blog", "https://jakearchibald.com/2021/cors/"),
    ("blog", "https://blog.cloudflare.com/how-we-scaled-nginx-and-saved-the-world-54-years-every-day/"),
    ("Substack", "https://www.astralcodexten.com/p/book-review-contest-2024-winners"),
    ("Substack", "https://www.experimental-history.com/p/the-experimental-history-experiment"),
    ("Medium", "https://rasimsen.medium.com/svg-support-in-email-9e1297fa5a13"),
    ("Wikipedia", "https://en.wikipedia.org/wiki/History_of_the_book"),
    ("Wikipedia", "https://en.wikipedia.org/wiki/Apollo_11"),
    ("HN thread", "https://news.ycombinator.com/item?id=8863"),
    ("HN thread", "https://news.ycombinator.com/item?id=36160198"),
    ("Reddit thread", "https://www.reddit.com/r/redditdev/comments/2gmzqe/praw_https_enabled_praw_testing_needed/"),
    ("forum thread", "https://discourse.julialang.org/t/simple-approachable-example-highlighting-the-usage-of-a-stiff-ode-solver-in-diffeq/102741"),
    ("long-form magazine", "https://www.quantamagazine.org/the-year-in-math-20241216/"),
    ("long-form magazine", "https://aeon.co/essays/why-language-might-be-the-optimal-self-regulating-system"),
    ("long-form magazine", "https://www.newyorker.com/magazine/2015/07/20/the-really-big-one"),
    ("long-form magazine", "https://www.smithsonianmag.com/smithsonian-institution/laptops-powered-american-revolution-180958253/"),
    ("WordPress", "https://wordpress.com/blog/2012/07/12/around-the-carousel-again/"),
    ("HN thread", "https://news.ycombinator.com/item?id=50945257"),
)
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
REDDIT_RECORDING = (
    "https://raw.githubusercontent.com/praw-dev/praw/22f647ded1f49d77d4a09f653a6cfe437b6368e3/"
    "tests/integration/cassettes/TestSubmission.test_comments.json"
)
MAX_HTML_BYTES = 8 * 1024 * 1024
MAX_EPUB_BYTES = 12 * 1024 * 1024


def reddit_listing(recording: dict, url: str) -> str:
    for interaction in recording["interactions"]:
        body = interaction["response"]["body"].get("string")
        if not isinstance(body, str) or not body.lstrip().startswith("["):
            continue
        entries = json.loads(body)
        if not isinstance(entries, list) or len(entries) < 2:
            continue
        posts = entries[0]["data"]["children"]
        if posts and posts[0]["data"].get("permalink") == urlsplit(url).path:
            return body
    raise ValueError("Recorded Reddit listing does not match the corpus URL")


def fetch_html(folder: Path, category: str, url: str) -> None:
    page = folder / "page.html"
    metadata = folder / "meta.json"
    if metadata.exists() and page.exists():
        if json.loads(metadata.read_text())["url"] == url:
            return
        raise ValueError(f"{folder} already contains a different URL")
    is_reddit = category == "Reddit thread"
    target = REDDIT_RECORDING if is_reddit else url
    request = Request(target, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=25) as response:
        if not is_reddit and response.headers.get_content_type() not in {"text/html", "application/xhtml+xml"}:
            raise ValueError(f"unexpected media type {response.headers.get_content_type()}")
        data = response.read(MAX_HTML_BYTES + 1)
        if not data or len(data) > MAX_HTML_BYTES:
            raise ValueError(f"HTML size out of range: {len(data)} bytes")
        html = data.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
        final_url = response.url
        csp = response.headers.get_all("Content-Security-Policy", [])
        csp_report_only = response.headers.get_all("Content-Security-Policy-Report-Only", [])
    meta = {"url": url, "finalUrl": final_url, "category": category,
            "csp": csp, "cspReportOnly": csp_report_only}
    if is_reddit:
        html = reddit_listing(json.loads(html), url)
        meta.update(finalUrl=url, captureType="reddit-api", snapshotSource=REDDIT_RECORDING)
    page.write_text(html, encoding="utf-8")
    metadata.write_text(
        json.dumps(meta, indent=2) + "\n",
        encoding="utf-8",
    )


def convert_python(folder: Path, server: str) -> None:
    output = folder / "python.epub"
    if output.exists():
        return
    metadata = json.loads((folder / "meta.json").read_text())
    url = metadata["finalUrl"]
    source = {"url": url, "html": (folder / "page.html").read_text(encoding="utf-8")}
    payload = {
        "sources": [source],
        "hn_comments": metadata["category"] == "HN thread",
        "max_image_bytes_mb": 10,
        "source_timeout_seconds": 180,
    }
    with TemporaryDirectory(dir=folder) as server_copy:
        payload["server_save_dir"] = str(Path(server_copy).resolve())
        request = Request(f"{server.rstrip('/')}/convert", json.dumps(payload).encode(), {
            "Content-Type": "application/json",
        })
        with urlopen(request, timeout=210) as response:
            data = response.read(MAX_EPUB_BYTES + 1)
    if not 0 < len(data) <= MAX_EPUB_BYTES:
        raise ValueError(f"EPUB size out of range: {len(data)} bytes")
    with ZipFile(BytesIO(data)) as book:
        if book.read("mimetype") != b"application/epub+zip" or book.testzip():
            raise ValueError("Invalid EPUB")
    output.write_bytes(data)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("/tmp/dala-browser-scratch/round"))
    parser.add_argument("--phase", choices=("fetch", "convert"), required=True)
    parser.add_argument("--server", default="http://127.0.0.1:8801")
    parser.add_argument("ids", nargs="*", type=int)
    args = parser.parse_args()
    selected = args.ids or list(range(1, len(CORPUS) + 1))
    if any(not 1 <= i <= len(CORPUS) for i in selected):
        parser.error(f"IDs must be between 1 and {len(CORPUS)}")
    host_locks: dict[str, Lock] = {}
    job_list = []
    for i in dict.fromkeys(selected):
        category, url = CORPUS[i - 1]
        host = urlsplit(url).hostname
        host_locks.setdefault(host, Lock())
        job_list.append((i, args.root / f"{i:02d}", category, url, host_locks[host]))

    def run(job):
        i, folder, category, url, host_lock = job
        try:
            with host_lock:
                folder.mkdir(exist_ok=True, parents=True)
                if args.phase == "fetch":
                    fetch_html(folder, category, url)
                else:
                    convert_python(folder, args.server)
            print(f"{i:02d} {args.phase} OK {url}", flush=True)
            return True
        except HTTPError as exc:
            detail = exc.read(1000).decode(errors="replace") if args.phase == "convert" else exc.reason
            print(f"{i:02d} {args.phase} failed {url} ({exc.code} {detail})", file=sys.stderr, flush=True)
        except Exception as exc:
            print(f"{i:02d} {args.phase} failed {url} ({exc})", file=sys.stderr, flush=True)
        return False

    with ThreadPoolExecutor(max_workers=6 if args.phase == "fetch" else 4) as executor:
        results = list(executor.map(run, job_list))
    if not all(results):
        sys.exit(1)


if __name__ == "__main__":
    main()
