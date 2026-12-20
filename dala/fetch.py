"""HTTP request and response types shared by conversion transports."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Mapping, Protocol, runtime_checkable

from multidict import CIMultiDict, CIMultiDictProxy


class FetchError(RuntimeError):
    """A transport could not complete an HTTP request."""


class FetchConnectionError(FetchError):
    """A connection could not be established or was lost."""


class FetchPayloadError(FetchError):
    """A response body could not be read."""


@dataclass(frozen=True)
class FetchRequest:
    url: str
    method: str = "GET"
    headers: Mapping[str, str] = field(default_factory=dict)
    timeout: float | None = None
    allow_redirects: bool = True
    json: Any = None
    fallback: bool = False
    read_body: bool = True
    read_error_body: bool = False
    detect_encoding: bool = False


@dataclass(frozen=True)
class FetchResponse:
    url: str
    status: int
    headers: Mapping[str, str] = field(default_factory=dict)
    body: bytes = b""
    encoding: str = "utf-8"

    def __post_init__(self):
        object.__setattr__(self, "headers", CIMultiDictProxy(CIMultiDict(self.headers)))

    def text(self, encoding: str | None = None, errors: str = "strict") -> str:
        return self.body.decode(encoding or self.encoding, errors=errors)

    def json(self, *, check_content_type: bool = True) -> Any:
        content_type = self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        is_json = content_type == "application/json" or content_type.endswith("+json")
        if check_content_type and not is_json:
            raise FetchError(f"Unexpected JSON content type: {content_type}")
        body = self.body.strip()
        return json.loads(body.decode(self.encoding)) if body else None


@runtime_checkable
class FetchTransport(Protocol):
    """A conversion can supply any implementation, including captured responses."""

    async def fetch(self, request: FetchRequest) -> FetchResponse:
        ...
