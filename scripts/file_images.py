"""Inventory and compare image assets in two finished EPUBs."""

from base64 import b64decode, b64encode
from binascii import Error as Base64Error
from copy import copy
from dataclasses import dataclass, field
from hashlib import sha256
from html import escape
from io import BytesIO
from math import log
from mimetypes import guess_type
from pathlib import Path
import posixpath
from urllib.parse import unquote, unquote_to_bytes, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from PIL import Image, ImageChops, ImageStat


@dataclass
class Placement:
    chapter: str
    path: str
    alt: str
    before: str
    after: str


@dataclass
class Asset:
    path: str
    size: int
    digest: bytes
    format: str
    dimensions: str = "Unknown dimensions"
    grayscale: bool | None = None
    thumbnail: str = ""
    signature: Image.Image | None = None
    aspect: float = 0
    placements: list[Placement] = field(default_factory=list)


def _member_path(origin: str, target: str) -> str:
    url = urlsplit(target)
    if url.scheme or url.netloc or not url.path:
        return ""
    path = unquote(url.path)
    if path.startswith("/"):
        return posixpath.normpath(path.lstrip("/"))
    return posixpath.normpath(posixpath.join(posixpath.dirname(origin), path))


def _inspect(path: str, data: bytes, media_type: str) -> Asset:
    asset = Asset(path, len(data), sha256(data).digest(), media_type.removeprefix("image/").upper())
    if media_type == "image/svg+xml":
        asset.format = "SVG"
        try:
            root = ET.fromstring(data)
            if root.get("width") and root.get("height"):
                asset.dimensions = f"{root.get('width')} × {root.get('height')}"
            elif root.get("viewBox"):
                bounds = root.get("viewBox").replace(",", " ").split()
                if len(bounds) == 4:
                    asset.dimensions = f"{bounds[2]} × {bounds[3]} (viewBox)"
        except ET.ParseError:
            pass
        return asset

    try:
        with Image.open(BytesIO(data)) as source:
            asset.format = source.format or asset.format
            asset.dimensions = f"{source.width} × {source.height}"
            asset.aspect = source.width / source.height
            rgba = source.convert("RGBA")
            rgb = Image.new("RGB", rgba.size, "white")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
            red, green, blue = rgb.split()
            asset.grayscale = (
                ImageChops.difference(red, green).getbbox() is None
                and ImageChops.difference(green, blue).getbbox() is None
            )
            rgb.thumbnail((256, 160), Image.Resampling.LANCZOS)
            asset.signature = rgb.convert("L").resize((24, 24), Image.Resampling.LANCZOS)
            buffer = BytesIO()
            rgb.save(buffer, format="JPEG", quality=78)
            asset.thumbnail = b64encode(buffer.getvalue()).decode("ascii")
    except (OSError, ValueError, Image.DecompressionBombError):
        pass
    return asset


def _snippet(value: str, leading: bool) -> str:
    words = value.split()
    if leading:
        return ("… " if len(words) > 20 else "") + " ".join(words[-20:])
    return " ".join(words[:20]) + (" …" if len(words) > 20 else "")


def _chapter_images(data: bytes, chapter_path: str):
    chapter = ET.fromstring(data)
    title = chapter.find(".//{*}title")
    body = chapter.find(".//{*}body")
    name = "".join(title.itertext()).strip() if title is not None else ""
    if body is None:
        return
    if not name:
        heading = body.find(".//{*}h1")
        name = "".join(heading.itertext()).strip() if heading is not None else chapter_path

    parts = []
    references = []

    def visit(element):
        tag = element.tag.rsplit("}", 1)[-1]
        if tag in {"script", "style", "template"} or "hidden" in element.attrib:
            return
        if tag in {"img", "image"}:
            target = (
                element.get("src") or element.get("href")
                or element.get("{http://www.w3.org/1999/xlink}href")
            )
            if target:
                references.append((target, element.get("alt", ""), len(parts), None))
        if tag == "svg":
            label = element.find("./{*}title")
            alt = "".join(label.itertext()).strip() if label is not None else ""
            vector = copy(element)
            vector.tail = None
            references.append(("", alt, len(parts), ET.tostring(vector, encoding="utf-8")))
            return
        block = tag in {
            "p", "li", "br", "div", "section", "figure", "figcaption", "blockquote", "td",
            "h1", "h2", "h3", "h4", "h5", "h6",
        }
        if block:
            parts.append(" ")
        if element.text:
            parts.append(element.text)
        for child in element:
            visit(child)
            if child.tail:
                parts.append(child.tail)
        if block:
            parts.append(" ")

    visit(body)
    offsets = [0]
    for part in parts:
        offsets.append(offsets[-1] + len(part))
    content = "".join(parts)
    for number, (target, alt, index, vector) in enumerate(references, start=1):
        offset = offsets[index]
        before = _snippet(content[max(0, offset - 500):offset], leading=True)
        after = _snippet(content[offset:offset + 500], leading=False)
        placement = Placement(name, chapter_path, alt, before, after)
        if vector is not None:
            yield f"{chapter_path}#image-{number}", placement, (vector, "image/svg+xml")
        elif target.startswith("data:image/"):
            metadata, comma, payload = target.removeprefix("data:").partition(",")
            media_type = metadata.split(";", 1)[0]
            if comma:
                try:
                    data = unquote_to_bytes(payload)
                    if metadata.lower().endswith(";base64"):
                        data = b64decode(data, validate=True)
                except Base64Error:
                    continue
                yield f"{chapter_path}#image-{number}", placement, (data, media_type)
        else:
            yield _member_path(chapter_path, target), placement, None


def _assets(epub_path: Path) -> list[Asset]:
    with ZipFile(epub_path) as epub:
        members = set(epub.namelist())
        container = ET.fromstring(epub.read("META-INF/container.xml"))
        opf_path = container.find(".//{*}rootfile").attrib["full-path"]
        opf = ET.fromstring(epub.read(opf_path))
        manifest = {
            item.attrib["id"]: (_member_path(opf_path, item.attrib["href"]), item.attrib["media-type"])
            for item in opf.findall("./{*}manifest/{*}item")
        }
        inventory = {
            path: media for path, media in manifest.values()
            if path in members and media.startswith("image/")
        }
        for path in sorted(members):
            if path not in inventory:
                media, _ = guess_type(path)
                if media and media.startswith("image/"):
                    inventory[path] = media
        placements = {}
        inline_assets = {}
        spine_ids = [item.get("idref") for item in opf.findall("./{*}spine/{*}itemref")]
        chapter_ids = dict.fromkeys(spine_ids + list(manifest))
        for chapter_id in chapter_ids:
            path, media = manifest.get(chapter_id, ("", ""))
            if media != "application/xhtml+xml" or path not in members:
                continue
            for image_path, placement, inline in _chapter_images(epub.read(path), path):
                if inline is not None:
                    inline_assets[image_path] = inline
                if inline is not None or image_path in inventory:
                    placements.setdefault(image_path, []).append(placement)

        assets = []
        for path in dict.fromkeys([*placements, *inventory]):
            data, media = inline_assets[path] if path in inline_assets else (epub.read(path), inventory[path])
            asset = _inspect(path, data, media)
            asset.placements = placements.get(path, [])
            assets.append(asset)
        return assets


def _pair(left: list[Asset], right: list[Asset]) -> dict[int, tuple[int, str]]:
    pairs = {}
    unmatched = set(range(len(right)))
    for i, image in enumerate(left):
        equal = [j for j in unmatched if image.digest == right[j].digest]
        if equal:
            j = min(equal, key=lambda j: (abs(i - j), j))
            pairs[i] = (j, "Identical bytes")
            unmatched.remove(j)

    candidates = []
    for i, first in enumerate(left):
        if i in pairs or first.signature is None:
            continue
        for j in unmatched:
            second = right[j]
            if second.signature is None or abs(log(first.aspect / second.aspect)) > 0.2:
                continue
            delta = ImageChops.difference(first.signature, second.signature)
            distance = ImageStat.Stat(delta).mean[0] / 255
            if distance <= 0.075:
                candidates.append((distance, abs(i - j), i, j))
    for _, _, i, j in sorted(candidates):
        if i not in pairs and j in unmatched:
            pairs[i] = (j, "Visual match")
            unmatched.remove(j)
    return pairs


def _cell(asset: Asset | None) -> str:
    if asset is None:
        return "<td><em>No matching image</em></td>"
    if asset.thumbnail:
        thumbnail = (
            f'<img loading="lazy" src="data:image/jpeg;base64,{asset.thumbnail}" '
            f'alt="{escape(asset.path)} thumbnail">'
        )
    else:
        thumbnail = "<em>Thumbnail unavailable</em>"
    grayscale = {True: "Grayscale", False: "Color", None: "Grayscale unknown"}[asset.grayscale]
    metadata = f"{asset.format} · {asset.dimensions} · {asset.size:,} bytes · {grayscale}"
    locations = []
    for placement in asset.placements:
        locations.append(
            f'<div class="image-location"><strong>{escape(placement.chapter)}</strong>'
            f" <code>{escape(placement.path)}</code><br>"
            f"{escape(placement.before)} <mark>{escape(placement.alt or 'image')}</mark> "
            f"{escape(placement.after)}</div>"
        )
    placement_html = "".join(locations) or "<p>Unreferenced in chapter markup</p>"
    return (
        f"<td><figure>{thumbnail}<figcaption><code>{escape(asset.path)}</code></figcaption></figure>"
        f'<p class="image-meta">{escape(metadata)}</p>{placement_html}</td>'
    )


def images(left: Path, right: Path) -> tuple[str, dict]:
    """Return a thumbnail inventory with the left EPUB as the reference."""
    reference, comparison = _assets(left), _assets(right)
    pairs = _pair(reference, comparison)
    matched_right = {j for j, _ in pairs.values()}
    missing = [asset.path for i, asset in enumerate(reference) if i not in pairs]
    extra = [asset.path for j, asset in enumerate(comparison) if j not in matched_right]
    exact = sum(label == "Identical bytes" for _, label in pairs.values())
    stats = {
        "left_images": len(reference),
        "right_images": len(comparison),
        "missing": len(missing),
        "extra": len(extra),
        "matched": len(pairs),
        "left_color": sum(asset.grayscale is False for asset in reference),
        "right_gray": sum(asset.grayscale is True for asset in comparison),
        "exact_matches": exact,
        "visual_matches": len(pairs) - exact,
        "missing_paths": missing,
        "extra_paths": extra,
    }
    rows = []
    for i, asset in enumerate(reference):
        j, label = pairs.get(i, (None, "Missing from comparison"))
        other = comparison[j] if j is not None else None
        rows.append(f'<tr><th colspan="2" scope="rowgroup">{label}</th></tr><tr>{_cell(asset)}{_cell(other)}</tr>')
    for j, asset in enumerate(comparison):
        if j not in matched_right:
            rows.append(
                '<tr><th colspan="2" scope="rowgroup">Extra in comparison</th></tr>'
                f"<tr>{_cell(None)}{_cell(asset)}</tr>"
            )
    summary = (
        f"<p>{len(reference)} reference images · {len(comparison)} comparison images · "
        f"{len(missing)} missing · {len(extra)} extra</p>"
    )
    if not rows:
        return summary, stats
    table = (
        '<table class="image-comparison"><thead><tr><th scope="col">Reference</th>'
        f'<th scope="col">Comparison</th></tr></thead><tbody>{"".join(rows)}</tbody></table>'
    )
    return summary + table, stats
