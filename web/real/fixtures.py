"""Download the seven recorded EPUB fixtures through Chromium's two browser paths."""

import argparse
from collections import Counter
from difflib import SequenceMatcher
from io import BytesIO
import json
from pathlib import Path
import posixpath
import re
from statistics import median
from tempfile import TemporaryDirectory
import unicodedata
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from bs4 import BeautifulSoup
from PIL import Image
from playwright.sync_api import TimeoutError, sync_playwright

from compare import shingles

ROOT = Path(__file__).resolve().parents[2]
GOLDEN = ROOT / "tests/fixtures/golden"
BUILD = ROOT / "web/build"
SCRATCH = Path("/tmp/dala-browser-scratch")
SITE = "https://dala.example.test"
ASSETS = {
    "/index.html": "text/html",
    "/app.js": "text/javascript",
    "/capture.js": "text/javascript",
    "/reader.js": "text/javascript",
    "/style.css": "text/css",
}


def read_navigation(items):
    entries = []
    for item in items.find_all("li", recursive=False):
        link = item.find("a", recursive=False)
        entry = {"title": link.get_text(" ", strip=True), "href": link["href"]}
        children = item.find("ol", recursive=False)
        if children:
            entry["children"] = read_navigation(children)
        entries.append(entry)
    return entries


def read_book(file):
    with ZipFile(file) as epub:
        assert epub.read("mimetype") == b"application/epub+zip"
        assert epub.testzip() is None
        container = ET.fromstring(epub.read("META-INF/container.xml"))
        package_path = container.find(".//{*}rootfile").attrib["full-path"]
        package = ET.fromstring(epub.read(package_path))
        manifest = {item.attrib["id"]: item for item in package.findall("./{*}manifest/{*}item")}
        spine = [manifest[item.attrib["idref"]] for item in package.findall("./{*}spine/{*}itemref")]

        def read(item):
            target = posixpath.join(posixpath.dirname(package_path), unquote(item.attrib["href"]))
            return epub.read(target)

        chapters, images = [], []
        nav = next(item for item in manifest.values() if "nav" in item.get("properties", "").split())
        for item in spine:
            if item is nav:
                continue
            doc = BeautifulSoup(read(item), "xml")
            chapters.append({
                "href": item.attrib["href"],
                "title": doc.title.get_text(),
                "body_html": doc.body.decode_contents().strip(),
            })
        for item in manifest.values():
            media_type = item.attrib["media-type"]
            if media_type.startswith("image/"):
                with Image.open(BytesIO(read(item))) as image:
                    images.append({
                        "href": item.attrib["href"], "media_type": media_type,
                        "width": image.width, "height": image.height,
                    })
        metadata = {}
        for name in ("title", "creator", "language"):
            values = [node.text for node in package.findall(f"./{{*}}metadata/{{*}}{name}")]
            metadata[name] = "; ".join(values) if values else None
        navigation = read_navigation(BeautifulSoup(read(nav), "xml").nav.ol)
        return {"metadata": metadata, "chapters": chapters, "navigation": navigation, "images": images}


def body(chapter):
    return BeautifulSoup("<body>" + chapter["body_html"] + "</body>", "xml").body


def content(book):
    words, placements = [], []
    for chapter in book["chapters"]:
        doc = body(chapter)
        for tag in doc.select("script, style, nav, .post-meta, .nav-bar"):
            tag.decompose()
        for tag in doc.find_all("p"):
            if tag.get_text(strip=True) == "Source":
                tag.decompose()
        words.extend(doc.get_text(" ", strip=True).split())
        for image in doc.find_all("img", src=True):
            ref = urlsplit(image["src"])
            path = posixpath.normpath(posixpath.join(posixpath.dirname(chapter["href"]), unquote(ref.path)))
            placements.append((path, image.get("alt", "")))
    return words, placements


def structure(book):
    chapters = {chapter["href"]: (index, body(chapter)) for index, chapter in enumerate(book["chapters"])}

    def toc(entries):
        result = []
        for entry in entries:
            target = urlsplit(entry["href"])
            chapter = chapters.get(unquote(target.path))
            valid = chapter is not None and (not target.fragment or
                chapter[1].find(id=unquote(target.fragment)) is not None)
            result.append({
                "title": entry["title"], "spine_index": chapter[0] if chapter else None,
                "fragment": target.fragment, "valid": valid, "children": toc(entry.get("children", [])),
            })
        return result

    return {
        "metadata": book["metadata"],
        "chapters": [chapter["title"] for chapter in book["chapters"]],
        "navigation": toc(book["navigation"]),
    }


def measure(expected, actual):
    e_words, e_refs = content(expected)
    a_words, a_refs = content(actual)

    def tokenize(words):
        return re.findall(r"\w+", unicodedata.normalize("NFKC", " ".join(words)).casefold())

    e_tokens, a_tokens = tokenize(e_words), tokenize(a_words)
    e_text, a_text = shingles(e_tokens), shingles(a_tokens)
    matches = sum((e_text & a_text).values())
    a_images = {image["href"] for image in actual["images"]}

    def image_types(book):
        return Counter((img["media_type"], img["width"], img["height"]) for img in book["images"])

    return {
        "coverage": matches / max(1, sum(e_text.values())),
        "precision": matches / max(1, sum(a_text.values())),
        "text_changes": [
            {"expected": " ".join(e_tokens[i:j]), "actual": " ".join(a_tokens[k:l])}
            for change, i, j, k, l in SequenceMatcher(None, e_tokens, a_tokens).get_opcodes()
            if change != "equal"
        ],
        "image_assets_match": image_types(expected) == image_types(actual),
        "image_placements_match": [alt for _, alt in e_refs] == [alt for _, alt in a_refs]
        and all(path in a_images for path, _ in a_refs),
        "expected_images": expected["images"],
        "actual_images": actual["images"],
        "expected": structure(expected),
        "actual": structure(actual),
    }


def replay(browser, mode, directory, build, work, output_dir):
    case = json.loads((directory / "case.json").read_text())
    url = case["url"]
    offline = case.get("responses", {})
    requests = {}
    extension = build / "extension-chromium"
    flags = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"]
    if mode == "extension":
        flags.extend([f"--load-extension={extension}", f"--disable-extensions-except={extension}"])
    with TemporaryDirectory(dir=work, prefix="profile-") as profile:
        context = browser.launch_persistent_context(
            profile, executable_path="/usr/bin/chromium", service_workers="block",
            headless=True, args=flags,
        )
        context.set_default_timeout(10000)

        def route_request(route):
            address = route.request.url
            method = route.request.method
            if address.startswith(SITE + "/"):
                asset = urlsplit(address).path
                if asset in ASSETS and (build / "site" / asset[1:]).is_file() and method == "GET":
                    return route.fulfill(path=build / "site" / asset[1:], content_type=ASSETS[asset])
            if method == "GET" and address == url and route.request.resource_type == "document":
                # API-only cases have no article HTML. The shell contributes no book text.
                html = case.get("html") or offline.get(url, {}).get("file")
                if html:
                    return route.fulfill(path=directory / html, content_type="text/html; charset=utf-8")
                return route.fulfill(body="<!doctype html><html><body></body></html>", content_type="text/html")
            if method == "GET" and address in offline:
                entry = offline[address]
                status = entry.get("status", 200)
                requests[address] = status
                if entry.get("final_url", address) != address:
                    raise ValueError(f"Fixture response redirects, which this replay does not support: {address}")
                headers = {"Access-Control-Allow-Origin": "*"} if urlsplit(address).hostname == "hacker-news.firebaseio.com" else {}
                return route.fulfill(status=status, path=directory / entry["file"],
                                     content_type=entry["content_type"], headers=headers)
            requests[f"{method} {address}"] = "unrecorded"
            return route.abort()

        context.route("http://**/*", route_request)
        context.route("https://**/*", route_request)
        try:
            site = context.new_page()
            site.goto(SITE + "/index.html")
            site.locator("#bookmark[href^='javascript:']").wait_for()
            bookmark = site.locator("#bookmark").get_attribute("href")
            if mode == "bookmarklet":
                site.locator("#settings > summary").click()
                site.locator("#persist").uncheck()
            article = context.pages[0]
            article.goto(url, wait_until="domcontentloaded")
            if mode == "extension":
                article.locator('html[data-dala="1"]').wait_for(state="attached")
            else:
                assert article.locator("html").get_attribute("data-dala") is None

            dialogs = []

            def on_dialog(dialog):
                dialogs.append(dialog.message)
                dialog.dismiss()

            article.on("dialog", on_dialog)
            article.bring_to_front()
            try:
                with context.expect_page() as opened:
                    article.evaluate("(bookmark) => { location.href = bookmark }", bookmark)
                app = opened.value
            except TimeoutError:
                return {"error": "; ".join(dialogs) or "The bookmarklet did not open Dala.", "requests": requests}

            if mode == "extension":
                app.wait_for_url(re.compile(r"^chrome-extension://"))
            else:
                app.wait_for_url(SITE + "/index.html?receive=*")
            status = app.locator("#status")
            try:
                app.get_by_text("Added ✓", exact=False).wait_for(timeout=10000)
            except TimeoutError:
                return {"error": status.inner_text(), "requests": requests}

            output = output_dir / f"{directory.name}-{mode}.epub"
            try:
                with app.expect_download(timeout=45000) as download:
                    app.locator("#download").click()
            except TimeoutError:
                return {"error": status.inner_text(), "requests": requests}
            download.value.save_as(output)
            app.get_by_text("EPUB ready.", exact=False).wait_for()
            return {"book": read_book(output), "status": status.inner_text(), "requests": requests}
        finally:
            context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=BUILD)
    parser.add_argument("--json", type=Path, help="Write detailed results to this path")
    parser.add_argument("--strict", action="store_true", help="Fail on any recorded text, structure or image mismatch")
    parser.add_argument("--output", type=Path, help="Keep the downloaded EPUB files in this directory")
    parser.add_argument("--mode", choices=("extension", "bookmarklet"), action="append")
    cases = sorted(path.name for path in GOLDEN.iterdir() if (path / "case.json").is_file())
    parser.add_argument("cases", choices=cases, nargs="*")
    args = parser.parse_args()
    build = args.build.resolve()
    modes = args.mode or ["extension", "bookmarklet"]
    required = ["site/index.html"]
    if "extension" in modes:
        required.append("extension-chromium/manifest.json")
    for platform in required:
        if not (build / platform).is_file():
            parser.error(f"Build dependency missing: {build / platform}")

    SCRATCH.mkdir(exist_ok=True)
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    rows = []
    with TemporaryDirectory(dir=SCRATCH, prefix="fixture-replay-") as work, sync_playwright() as playwright:
        work = Path(work)
        for name in args.cases or cases:
            directory = GOLDEN / name
            expected = json.loads((directory / "expected.json").read_text())
            for mode in modes:
                result = replay(playwright.chromium, mode, directory, build, work, args.output or work)
                row = {"case": name, "mode": mode, "coverage": 0.0}
                if book := result.pop("book", None):
                    row.update(measure(expected, book))
                row.update(result)
                rows.append(row)
                print(f"{name} / {mode}: {row['coverage']:.1%} coverage", row.get("error", ""), flush=True)
    for mode in modes:
        selected = [row for row in rows if row["mode"] == mode]
        downloaded = sum("actual" in row for row in selected)
        print(f"{mode}: {downloaded}/{len(selected)} downloaded, "
              f"{median(row['coverage'] for row in selected):.1%} median coverage")
    if args.json:
        args.json.write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")

    if args.strict:
        for row in rows:
            if ("error" in row or row.get("coverage") != 1 or row.get("precision") != 1 or
                    row.get("expected") != row.get("actual") or row.get("text_changes") or
                    not row.get("image_assets_match") or not row.get("image_placements_match")):
                raise SystemExit(f"Recorded parity failed for {row['case']} / {row['mode']}")


if __name__ == "__main__":
    main()
