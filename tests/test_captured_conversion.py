import json
from io import BytesIO
from zipfile import ZipFile

import aiohttp
import pytest
import requests
from PIL import Image

from dala.conversion import convert_captured_epub
from dala.core.profiles import ProfileManager
from dala.fetch import FetchResponse
from dala.models import HN_API_BASE_URL, ConversionOptions, SiteProfile, Source


@pytest.fixture(autouse=True)
def forbid_live_requests(monkeypatch):
    def unexpected_call(*args, **kwargs):
        pytest.fail("Captured conversion tried to use a live client or local profiles")

    monkeypatch.setattr(aiohttp.ClientSession, "_request", unexpected_call)
    monkeypatch.setattr(requests.sessions.Session, "request", unexpected_call)
    monkeypatch.setattr(ProfileManager, "get_instance", unexpected_call)


async def test_convert_captured_html_and_image():
    url = "https://example.com/story"
    photo_url = "https://example.com/photo.png"
    html = """
        <html><head><title>Captured Story</title></head>
        <body><article>
          <h1>Captured Story</h1>
          <p>The article was collected before conversion. The reader can open the saved story and view its illustration without a connection.</p>
          <img src="/photo.png" alt="Embedded photograph">
          <img src="/missing.png" alt="Missing photograph">
        </article></body></html>
    """
    with BytesIO() as image:
        Image.new("RGB", (320, 180), "red").save(image, "PNG")
        responses = {photo_url: FetchResponse(photo_url, 200, {"content-type": "image/png"}, image.getvalue())}
    profile = SiteProfile(name="Example", domain_patterns=[r"example\.com"], content_selector="article")

    result = await convert_captured_epub(Source(url, html=html), responses=responses, profiles=[profile])

    with ZipFile(BytesIO(result)) as archive:
        assert archive.read("mimetype") == b"application/epub+zip"
        assert b"Captured Story" in archive.read("EPUB/content.opf")
        chapter = archive.read("EPUB/index.xhtml")
        assert b"The article was collected before conversion." in chapter
        image_files = [name for name in archive.namelist() if name.startswith("EPUB/images/")]
        assert len(image_files) == 1
        assert image_files[0].removeprefix("EPUB/").encode() in chapter


async def test_convert_captured_hn_json_and_comments():
    payloads = {
        123: {"title": "Ask HN", "by": "writer", "text": "<p>A captured discussion.</p>", "kids": [456, 789]},
        456: {"id": 456, "text": "A captured reply.", "by": "reader", "time": 1},
    }
    responses = {}
    for item_id, payload in payloads.items():
        url = f"{HN_API_BASE_URL}item/{item_id}.json"
        responses[url] = FetchResponse(url, 200, {"Content-Type": "application/json"}, json.dumps(payload).encode())

    result = await convert_captured_epub(Source("https://news.ycombinator.com/item?id=123"), responses=responses)

    with ZipFile(BytesIO(result)) as archive:
        assert b"A captured discussion." in archive.read("EPUB/article.xhtml")
        assert b"A captured reply." in archive.read("EPUB/hn_comments.xhtml")
        assert b"hn_comments.xhtml" in archive.read("EPUB/nav.xhtml")


async def test_no_capture_reports_error():
    with pytest.raises(ValueError, match="No readable content"):
        await convert_captured_epub(Source("https://example.com/missing"), options=ConversionOptions(no_images=True))


async def test_captured_conversion_rejects_live_options():
    with pytest.raises(ValueError, match="translation"):
        await convert_captured_epub(
            Source("https://example.com/story"),
            options=ConversionOptions(translation_enabled=True),
        )
