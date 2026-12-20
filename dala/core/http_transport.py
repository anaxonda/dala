"""Default network transport for the CLI and server."""

import asyncio
from dataclasses import dataclass

from typing import Optional

import aiohttp
from yarl import URL

from ..fetch import FetchConnectionError, FetchError, FetchPayloadError, FetchRequest, FetchResponse, FetchTransport
from ..models import log


@dataclass
class HttpTransport:
    session: aiohttp.ClientSession

    async def fetch(self, request: FetchRequest) -> FetchResponse:
        if request.fallback:
            return await self._fallback_fetch(request)

        kwargs = {"headers": request.headers, "allow_redirects": request.allow_redirects}
        if request.timeout is not None:
            kwargs["timeout"] = aiohttp.ClientTimeout(total=request.timeout)
        if request.json is not None:
            kwargs["json"] = request.json
        try:
            async with self.session.request(request.method, request.url, **kwargs) as response:
                read_body = request.read_body and (response.status < 400 or request.read_error_body)
                body = await response.read() if read_body else b""
                encoding = response.get_encoding() if read_body else "utf-8"
                return FetchResponse(str(response.url), response.status, response.headers, body, encoding)
        except aiohttp.ClientConnectionError as exc:
            raise FetchConnectionError(str(exc)) from exc
        except aiohttp.ClientPayloadError as exc:
            raise FetchPayloadError(str(exc)) from exc
        except aiohttp.ClientError as exc:
            raise FetchError(str(exc)) from exc

    async def _fallback_fetch(self, request: FetchRequest) -> FetchResponse:
        import requests

        url = URL(request.url)
        try:
            jar = self.session.cookie_jar.filter_cookies(url)
            cookies = {key: value.coded_value for key, value in jar.items()}
        except (AttributeError, TypeError, ValueError):
            cookies = {}
        captured = getattr(self.session, "_extra_cookies_by_origin", {})
        cookies.update(captured.get(url.origin(), {}))
        headers = dict(request.headers)
        if cookies:
            # Requests discards the explicit Cookie header when following redirects.
            # Passing a cookie dict would reapply those cookies to unrelated hosts.
            headers["Cookie"] = "; ".join(f"{name}={value}" for name, value in cookies.items())

        def fetch():
            kwargs = {
                "headers": headers,
                "timeout": request.timeout,
                "allow_redirects": request.allow_redirects,
            }
            if request.json is not None:
                kwargs["json"] = request.json
            response = (
                requests.get(request.url, **kwargs) if request.method == "GET"
                else requests.request(request.method, request.url, **kwargs)
            )
            try:
                read_body = request.read_body and (response.status_code < 400 or request.read_error_body)
                body = response.content if read_body else b""
                encoding = (response.encoding or response.apparent_encoding) if request.detect_encoding else None
                return FetchResponse(response.url, response.status_code, response.headers, body, encoding or "utf-8")
            finally:
                response.close()

        try:
            return await asyncio.to_thread(fetch)
        except requests.exceptions.Timeout as exc:
            raise asyncio.TimeoutError(str(exc)) from exc
        except requests.exceptions.ConnectionError as exc:
            raise FetchConnectionError(str(exc)) from exc
        except requests.exceptions.RequestException as exc:
            raise FetchError(str(exc)) from exc


def using_native_http(session) -> bool:
    return isinstance(session, HttpTransport) or not isinstance(session, FetchTransport)


def store_browser_cookies(
    session, url: str, cookies: dict[str, str], *, jar_cookies: Optional[dict[str, str]] = None,
) -> None:
    if not cookies or not using_native_http(session):
        return
    if isinstance(session, HttpTransport):
        session = session.session
    try:
        session.cookie_jar.update_cookies(
            cookies if jar_cookies is None else jar_cookies, response_url=URL(url),
        )
    except Exception as exc:
        log.debug(f"Could not store browser cookies in aiohttp jar for {url}: {exc}")
    try:
        by_origin = getattr(session, "_extra_cookies_by_origin", {})
        by_origin.setdefault(URL(url).origin(), {}).update(cookies)
        session._extra_cookies_by_origin = by_origin
    except Exception as exc:
        log.debug(f"Could not store browser cookies for requests fallback for {url}: {exc}")


async def fetch_http(session, request: FetchRequest) -> FetchResponse:
    """Send a request through a transport or adapt a legacy aiohttp session."""
    transport = session if isinstance(session, FetchTransport) else HttpTransport(session)
    return await transport.fetch(request)
