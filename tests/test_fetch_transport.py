import asyncio

import pytest
from aioresponses import aioresponses

from dala.core.http_transport import HttpTransport
from dala.core.image_processor import ImageProcessor
from dala.core.session import SourceAccessDenied, fetch_with_retry, get_session
from dala.fetch import FetchConnectionError, FetchRequest, FetchResponse


class RecordingTransport:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.requests = []

    async def fetch(self, request):
        self.requests.append(request)
        response = next(self.responses)
        if isinstance(response, BaseException):
            raise response
        return response


@pytest.mark.asyncio
async def test_fetch_with_retry_uses_injected_transport_for_json_and_redirects():
    url = "https://example.test/item"
    final_url = "https://example.test/api/item"
    transport = RecordingTransport(
        FetchConnectionError("transient connection error"),
        FetchResponse(final_url, 200, {"content-type": "application/json"}, b'{"item": 42}'),
    )

    assert await fetch_with_retry(
        transport, url, referer="https://example.test", max_retries=2, backoff=0, timeout=3,
    ) == ({"item": 42}, final_url)
    first, second = transport.requests
    assert first == second
    assert first.timeout == 3
    assert first.headers["Referer"] == "https://example.test"


@pytest.mark.asyncio
async def test_fetch_preserves_pdf_bytes_and_access_denial():
    url = "https://example.test/article"
    body = b"%PDF-1.7\n\xff"
    transport = RecordingTransport(
        FetchResponse(url, 200, {"content-type": "application/pdf"}, body),
        FetchResponse(url, 403),
    )

    assert await fetch_with_retry(transport, url, response_type="article") == (body, url)
    with pytest.raises(SourceAccessDenied) as error:
        await fetch_with_retry(transport, url, report_access_denied=True)
    assert error.value.status == 403
    assert len(transport.requests) == 2


@pytest.mark.asyncio
async def test_image_fallback_stays_with_injected_transport():
    url = "https://example.test/image.png"
    referer = "https://example.test/article"
    body = b"image"
    transport = RecordingTransport(
        FetchResponse(url, 403),
        FetchResponse(url, 200, {"content-type": "image/png"}, body),
    )

    headers, data, error = await ImageProcessor.fetch_image_data(transport, url, referer)

    assert headers["Content-Type"] == "image/png"
    assert data == body
    assert error is None
    first, second = transport.requests
    assert not first.fallback
    assert second.fallback
    assert second.headers["Referer"] == referer


@pytest.mark.asyncio
async def test_transport_does_not_retry_cancelled_requests():
    transport = RecordingTransport(asyncio.CancelledError())
    with pytest.raises(asyncio.CancelledError):
        await fetch_with_retry(transport, "https://example.test", max_retries=2)
    assert len(transport.requests) == 1


@pytest.mark.asyncio
async def test_native_transport_can_return_headers_without_reading_body():
    url = "https://example.test/redirect"
    location = "https://example.test/article"
    with aioresponses() as mock:
        mock.get(url, status=302, headers={"Location": location}, body="redirect body")
        async with get_session() as session:
            response = await HttpTransport(session).fetch(FetchRequest(
                url, allow_redirects=False, read_body=False,
            ))

    assert response.url == url
    assert response.status == 302
    assert response.headers["location"] == location
    assert response.body == b""


@pytest.mark.asyncio
async def test_fallback_includes_captured_cookies_only_for_their_origin(monkeypatch):
    from unittest.mock import Mock

    from dala.core.http_transport import store_browser_cookies

    fetch = Mock()
    fetch.return_value.status_code = 200
    fetch.return_value.headers = {}
    fetch.return_value.content = b"body"
    fetch.return_value.url = "https://example.test/item"
    monkeypatch.setattr("requests.get", fetch)

    async def run_inline(operation):
        return operation()

    monkeypatch.setattr("dala.core.http_transport.asyncio.to_thread", run_inline)

    async with get_session() as session:
        store_browser_cookies(
            session, "https://example.test/article", {"session": "local", "version": "extra"},
            jar_cookies={"session": "local"},
        )
        transport = HttpTransport(session)
        for url in [
            "https://example.test/item",
            "https://other.example.test/elsewhere",
            "http://example.test:8080/elsewhere",
        ]:
            await transport.fetch(FetchRequest(url, fallback=True))

    first, second, third = [call.kwargs for call in fetch.call_args_list]
    assert first["headers"]["Cookie"] == "session=local; version=extra"
    assert "Cookie" not in second["headers"]
    assert "version=extra" not in third["headers"].get("Cookie", "")
