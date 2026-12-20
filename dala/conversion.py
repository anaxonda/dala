"""Convert captured page content to EPUB data without a server."""

from dataclasses import replace
from typing import Mapping, Optional, Sequence
from urllib.parse import urldefrag

from .core.conversion import prepare_source_book
from .core.pdf_input import is_pdf_response
from .core.profiles import ProfileManager
from .core.writer import EpubWriter, prepare_book_for_output
from .fetch import FetchRequest, FetchResponse
from .models import BookData, ConversionContext, ConversionOptions, SiteProfile, Source


class _CaptureTransport:
    def __init__(self, source: Source, responses: Optional[Mapping[str, FetchResponse]]) -> None:
        self.source = source
        self.responses = {urldefrag(url).url: response for url, response in (responses or {}).items()}

    def _response_for(self, url: str) -> FetchResponse:
        response = self.responses.get(urldefrag(url).url)
        if response is not None:
            return response
        html = self.source.captured_html_for(url)
        if html is not None:
            return FetchResponse(url, 200, {"Content-Type": "text/html"}, html.encode("utf-8"))
        return FetchResponse(url, 404)

    async def fetch(self, request: FetchRequest) -> FetchResponse:
        if request.method not in {"GET", "HEAD"}:
            return FetchResponse(request.url, 405)
        response = self._response_for(request.url)
        if is_pdf_response(response.body, response.headers.get("Content-Type", "")):
            return FetchResponse(response.url, 404)
        if (
            request.method == "HEAD"
            or not request.read_body
            or (response.status >= 400 and not request.read_error_body)
        ):
            return replace(response, body=b"")
        return response


async def extract_captured_book(
    source: Source,
    *,
    responses: Optional[Mapping[str, FetchResponse]] = None,
    options: Optional[ConversionOptions] = None,
    profiles: Sequence[SiteProfile] = (),
) -> BookData:
    """Extract a book from captured HTML, JSON and images.

    Put the main HTML in `Source.html`, additional pages in `Source.page_htmls`,
    and preloaded images in `Source.assets`. Driver requests can also replay
    `responses`, keyed by requested URL, such as JSON API payloads or raw image
    bytes. Include each response's Content-Type and final URL. Missing responses
    are treated as HTTP 404. Pass any site profiles needed for custom domains.
    """
    options = options or ConversionOptions()
    if options.output_format != "epub":
        raise ValueError("Captured conversion supports EPUB output.")
    if options.browser_fallback or options.llm_format or options.summary or options.translation_enabled:
        raise ValueError("Captured conversion requires browser fallback, summaries, LLM formatting and translation to be disabled.")

    transport = _CaptureTransport(source, responses)
    if source.html is None:
        primary = await transport.fetch(FetchRequest(source.url))
        content_type = primary.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if 200 <= primary.status < 300 and content_type in {"text/html", "application/xhtml+xml"}:
            source = replace(source, html=primary.text(errors="replace"))

    manager = ProfileManager()
    manager.profiles.extend(profiles)
    context = ConversionContext(
        session=transport,
        options=options,
        profile=manager.get_profile(source.url),
        profile_lookup=manager.get_profile,
    )
    book = await prepare_source_book(context, source)
    if not book or not book.chapters:
        raise ValueError(f"No readable content in captures for {source.url}")
    return book


async def convert_captured_epub(
    source: Source,
    *,
    responses: Optional[Mapping[str, FetchResponse]] = None,
    options: Optional[ConversionOptions] = None,
    profiles: Sequence[SiteProfile] = (),
    custom_css: Optional[str] = None,
) -> bytes:
    """Build EPUB bytes from captures using the same cleanup as the CLI."""
    book = await extract_captured_book(source, responses=responses, options=options, profiles=profiles)
    return EpubWriter.to_bytes(prepare_book_for_output(book, options), custom_css)
