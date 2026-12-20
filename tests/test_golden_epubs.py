"""Replay portable inputs against the Python driver and EPUB writer."""

import asyncio
import json
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import aiohttp
import pytest
import requests
from bs4 import BeautifulSoup
from PIL import Image

from dala.core.dispatcher import DriverDispatcher
from dala.core.profiles import ProfileManager
from dala.core.writer import EpubWriter, prepare_book_for_output
from dala.fetch import FetchResponse
from dala.models import ConversionContext, ConversionOptions, Source


GOLDEN = Path(__file__).parent / "fixtures" / "golden"
DRIVERS = ("forum", "generic", "hn", "reddit", "substack", "wordpress", "youtube")
NAMESPACES = {
    "dc": "http://purl.org/dc/elements/1.1/",
    "opf": "http://www.idpf.org/2007/opf",
}


class ReplaySession:
    def __init__(self, directory, responses):
        self.directory = directory
        self.responses = responses
        self.requested = set()
        self.unrecorded = set()

    async def fetch(self, request):
        url = request.url
        entry = self.responses.get(url)
        if request.method != "GET" or entry is None:
            self.unrecorded.add((request.method, url))
            return FetchResponse(url, 404)
        self.requested.add(url)
        status = entry.get("status", 200)
        body = b""
        if request.read_body and (status < 400 or request.read_error_body):
            body = (self.directory / entry["file"]).read_bytes()
        return FetchResponse(entry.get("final_url", url), status, {"Content-Type": entry["content_type"]}, body)

    def assert_consumed(self):
        assert not self.unrecorded, f"Unrecorded fetches: {sorted(self.unrecorded)}"
        assert self.requested == set(self.responses), f"Unused fixtures: {sorted(set(self.responses) - self.requested)}"


def _navigation(items):
    entries = []
    for item in items.find_all("li", recursive=False):
        link = item.find("a", recursive=False)
        entry = {"title": " ".join(link.stripped_strings), "href": link["href"]}
        children = item.find("ol", recursive=False)
        if children:
            entry["children"] = _navigation(children)
        entries.append(entry)
    return entries


def normalize_epub(output):
    """Keep reader-visible contents and omit volatile archive and package identifiers."""
    with ZipFile(output) as epub:
        container = ET.fromstring(epub.read("META-INF/container.xml"))
        package_path = Path(container.find(".//{*}rootfile").attrib["full-path"])

        def read_item(item):
            return epub.read((package_path.parent / item.attrib["href"]).as_posix())

        package = ET.fromstring(epub.read(package_path.as_posix()))
        manifest = {
            item.attrib["id"]: item
            for item in package.findall("opf:manifest/opf:item", NAMESPACES)
        }
        nav = next(item for item in manifest.values() if "nav" in item.get("properties", "").split())
        nav_doc = BeautifulSoup(read_item(nav), "xml")
        chapters = []
        for ref in package.findall("opf:spine/opf:itemref", NAMESPACES):
            item = manifest[ref.attrib["idref"]]
            if item is nav:
                continue
            doc = BeautifulSoup(read_item(item), "xml")
            chapters.append({
                "href": item.attrib["href"],
                "title": doc.title.get_text(),
                "body_html": doc.body.decode_contents().strip(),
            })
        images = []
        for item in manifest.values():
            media_type = item.attrib["media-type"]
            if media_type.startswith("image/"):
                with Image.open(BytesIO(read_item(item))) as image:
                    images.append({
                        "href": item.attrib["href"],
                        "media_type": media_type,
                        "width": image.width,
                        "height": image.height,
                    })
        return {
            "metadata": {
                field: package.findtext(f"opf:metadata/dc:{field}", namespaces=NAMESPACES)
                for field in ("title", "creator", "language")
            },
            "chapters": chapters,
            "navigation": _navigation(nav_doc.nav.ol),
            "images": images,
        }


@pytest.mark.asyncio
@pytest.mark.parametrize("driver_name", DRIVERS)
async def test_driver_epub_golden(driver_name, tmp_path, monkeypatch):
    directory = GOLDEN / driver_name
    case = json.loads((directory / "case.json").read_text(encoding="utf-8"))
    session = ReplaySession(directory, case.get("responses", {}))
    blocked_requests = []

    def block_requests(_session, method, url, **_):
        blocked_requests.append((method, url))
        raise RuntimeError(f"Unrecorded synchronous request: {method} {url}")

    async def block_aiohttp(*args, **kwargs):
        block_requests(*args, **kwargs)

    monkeypatch.setattr(requests.Session, "request", block_requests)
    monkeypatch.setattr(aiohttp.ClientSession, "_request", block_aiohttp)
    source = Source(
        url=case["url"],
        html=(directory / case["html"]).read_text(encoding="utf-8") if "html" in case else None,
    )
    options = ConversionOptions(**case.get("options", {}))
    profile = ProfileManager.get_instance().get_profile(source.url)
    driver = DriverDispatcher.get_driver(source, profile)
    assert type(driver).__name__ == case["driver"]

    book = await asyncio.wait_for(
        driver.prepare_book_data(ConversionContext(session, options, profile), source), timeout=20,
    )
    assert not blocked_requests
    session.assert_consumed()
    assert book is not None and book.chapters
    output = tmp_path / "book.epub"
    EpubWriter.write(prepare_book_for_output(book, options), str(output))
    expected = json.loads((directory / "expected.json").read_text(encoding="utf-8"))
    assert normalize_epub(output) == expected
