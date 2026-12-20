"""Match reference EPUB images to observed page addresses without fetching them."""

from hashlib import sha1
from math import log
from mimetypes import guess_type
from pathlib import Path
import posixpath
import re
from urllib.parse import parse_qsl, unquote, urlsplit

from PIL import ImageChops, ImageStat

if __package__:
    from .file_images import Asset, _assets, _inspect
else:
    from file_images import Asset, _assets, _inspect


_EXTENSIONS = re.compile(r"\.(?:avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$", re.I)
_THUMBNAIL = re.compile(r"^(?:(?:lossy|lossless)-)?(?:page\d+-)?\d+px-")
_WORDPRESS_SIZE = re.compile(r"-\d{2,5}x\d{2,5}$")
_PREFIX_ESCAPE = re.compile(r"_([\da-f]{2})", re.I)
_GENERIC = re.compile(r"(?:image|img|photo|picture|pic|graphic|avatar|logo|icon|file|asset|media|download|thumb(?:nail)?|default|placeholder|untitled|unnamed|inline[ _-]?svg)[ _-]*\d*", re.I)
_DOCUMENT = re.compile(r"\.(?:pdf|djvu)$", re.I)


def _decoded(value: str) -> str:
    for _ in range(3):
        result = unquote(value)
        if result == value:
            return result
        value = result
    return value


def _stem(name: str) -> str:
    while _EXTENSIONS.search(name):
        name = _EXTENSIONS.sub("", name)
    return name


def _meaningful(name: str) -> bool:
    return len(name) >= 5 and any(char.isalpha() for char in name) and not _GENERIC.fullmatch(name)


def _name_variants(name: str, *, reference: bool, wordpress: bool = True) -> dict[str, int]:
    name = _stem(_decoded(name)).casefold()
    if _DOCUMENT.search(name):
        # Different pages of a PDF/DjVu have the same underlying filename.
        return {name: 100}
    variants = [(name, 100)]
    thumb = _THUMBNAIL.sub("", name)
    if thumb != name:
        variants.append((thumb, 85))
    if reference:
        suffixes = [(re.sub(r"_\d{1,3}$", "", value), min(quality, 76)) for value, quality in variants]
        variants.extend(suffixes)
    if wordpress:
        sizes = [(_WORDPRESS_SIZE.sub("", value), min(quality, 72)) for value, quality in variants]
        variants.extend(sizes)
    result: dict[str, int] = {}
    for value, quality in variants:
        normalized = re.sub(r"[\s_]+", "_", value).strip("_")
        if _meaningful(normalized):
            result[normalized] = max(quality, result.get(normalized, 0))
    return result


def reference_names(path: str) -> dict[str, int]:
    name = posixpath.basename(path)
    literal = _name_variants(name, reference=True)
    if name.startswith("File") and name.endswith(".svg"):
        literal.update(_name_variants(name[4:], reference=True))
    # Older ZIP member names replace percent escapes with underscores.
    decoded = _decoded(_PREFIX_ESCAPE.sub(r"%\1", name))
    if decoded.startswith(("http://", "https://")):
        # Keep the original basename's literal underscores.
        decoded = re.split(r"_2F", name, flags=re.I)[-1]
    if decoded == name or not decoded.isprintable() or "\ufffd" in decoded:
        return literal
    for value, weight in _name_variants(decoded, reference=True).items():
        literal[value] = max(weight, literal.get(value, 0))
    return literal


def _url_sources(url: str) -> list[str]:
    """Include the original URL carried inside common responsive proxies."""
    sources = [url]
    parts = urlsplit(url)
    for _, value in parse_qsl(parts.query):
        nested = _decoded(value)
        if nested.startswith(("http://", "https://")):
            sources.append(nested)
    if parts.hostname == "substackcdn.com" and "/fetch/" in parts.path:
        embedded = _decoded(parts.path.split("/", 4)[-1])
        if embedded.startswith(("http://", "https://")):
            sources.append(embedded)
    return sources


def _candidate_names(url: str) -> dict[str, int]:
    names: dict[str, int] = {}
    for value in _url_sources(url):
        parts = urlsplit(value)
        if parts.scheme not in {"http", "https"}:
            continue
        filename = posixpath.basename(parts.path)
        wordpress = "/wp-content/" in parts.path
        variants = _name_variants(filename, reference=False, wordpress=wordpress)
        for name, weight in variants.items():
            names[name] = max(weight, names.get(name, 0))
        stem = _stem(filename)
        safe = re.sub(r"[^\w.-]", "", stem.replace("%", "_").replace("#", "_")).strip("_")
        # Preserve literal years and underscores alongside percent escapes.
        if parts.hostname in {"thumb.wikimedia.org", "upload.wikimedia.org"}:
            names.update(_name_variants(safe, reference=False, wordpress=False))
        if len(safe) < 3:
            safe = "image"
        digest = sha1(value.encode("utf-8")).hexdigest()[:10]
        names[f"{safe.casefold()}_{digest}"] = 110
    return names


def score(path: str, url: str) -> int:
    return _score(reference_names(path), _candidate_names(url))


def _score(reference: dict[str, int], candidate: dict[str, int]) -> int:
    return max((min(weight, candidate.get(name, 0)) for name, weight in reference.items()), default=0)


def _resource_key(url: str) -> tuple[str, str]:
    parts = urlsplit(_url_sources(url)[-1])
    path = _decoded(parts.path)
    wikimedia = parts.hostname in {"thumb.wikimedia.org", "upload.wikimedia.org"}
    if wikimedia and "/thumb/" in path:
        path = "/".join(path.split("/")[:-1]).replace("/thumb/", "/")
    if "/wp-content/" in path:
        filename, extension = posixpath.splitext(path)
        path = _WORDPRESS_SIZE.sub("", filename) + extension
    if parts.hostname == "media.newyorker.com" and path.startswith(("/photos/", "/cartoons/")):
        path = "/".join(path.split("/")[:3])
    # Proxies can identify a distinct resource only by query parameters.
    if not _EXTENSIONS.search(path) and parts.query:
        path += "?" + parts.query
    return ("wikimedia.org" if wikimedia else parts.netloc.casefold()), path


def _measure(url: str, path: Path) -> Asset | None:
    try:
        return _inspect(url, path.read_bytes(), guess_type(urlsplit(url).path)[0] or "")
    except OSError:
        return None


def _visual_distance(reference: Asset, candidate: Asset) -> float | None:
    if reference.signature is None or candidate.signature is None:
        return None
    if any(min(map(int, image.dimensions.split(" × "))) < 16 for image in (reference, candidate)):
        return None
    if abs(log(reference.aspect / candidate.aspect)) > 0.18:
        return None
    if min(ImageStat.Stat(image.signature).stddev[0] for image in (reference, candidate)) < 8:
        return None
    delta = ImageChops.difference(reference.signature, candidate.signature)
    distance = ImageStat.Stat(delta).mean[0] / 255
    return distance if distance <= 0.045 else None


def match(master: Path, candidates: dict[str, Path | None]) -> list[dict]:
    """Return a record for every master asset in chapter order."""
    names = {url: _candidate_names(url) for url in candidates}
    keys = {url: _resource_key(url) for url in candidates}
    measured = [image for url, path in candidates.items() if path is not None
                if (image := _measure(url, path)) is not None]
    results = []
    for reference in _assets(master):
        ref_names = reference_names(reference.path)
        ranked = {url: _score(ref_names, candidate) for url, candidate in names.items()}
        strongest = max(ranked.values(), default=0)
        by_name = [url for url, rank in ranked.items() if strongest and rank == strongest]
        exact = [image.path for image in measured if reference.digest == image.digest]
        urls = exact
        method = "bytes" if exact else "unmatched"
        if not urls and by_name and len({keys[url] for url in by_name}) == 1:
            urls, method = by_name, "filename"
        if not urls:
            distances = sorted((distance, image.path) for image in measured
                               if (distance := _visual_distance(reference, image)) is not None)
            if distances:
                nearest, url = distances[0]
                close = [candidate for distance, candidate in distances if distance <= nearest + 0.01]
                if len({keys[candidate] for candidate in close}) == 1:
                    urls, method = [url], "visual"
        selected = set(urls)
        # Keep the observed variants of an identified URL for the CORS report.
        matched_keys = {keys[url] for url in selected}
        results.append({"path": reference.path,
                        "urls": [url for url in candidates if keys[url] in matched_keys],
                        "method": method})
    return results
