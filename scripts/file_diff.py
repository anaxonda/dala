"""Render a standalone comparison of two EPUB archives."""

from bisect import bisect_left
from collections import Counter, deque
from dataclasses import dataclass
from difflib import SequenceMatcher
from hashlib import sha256
from html import escape
from itertools import zip_longest
from pathlib import Path, PurePosixPath
import posixpath
import re
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as XML
from zipfile import ZipFile

from bs4 import BeautifulSoup, NavigableString, Tag
from bs4.element import Comment, Declaration, Doctype, ProcessingInstruction

if __package__:
    from .file_images import images
else:
    from file_images import images


WORDS = re.compile(r"[^\W_]+(?:[’'][^\W_]+)*", re.UNICODE)
TOKENS = re.compile(r"\s+|[^\W_]+(?:[’'][^\W_]+)*|[^\w\s]|_", re.UNICODE)
BLOCKS = frozenset(
    "address article aside blockquote br caption dd div dl dt figcaption figure "
    "footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split()
)
NON_TEXT = frozenset({"script", "style", "template"})


@dataclass
class Member:
    path: str
    size: int
    compressed: int
    digest: str


@dataclass
class Chapter:
    path: str
    title: str
    lines: list[str]


@dataclass
class Book:
    title: str
    members: dict[tuple[str, int], Member]
    chapters: list[Chapter]
    metadata: list[str]
    manifest: list[str]
    spine: list[str]
    navigation: dict[str, list[str]]
    stylesheets: dict[str, list[str]]
    inline_styles: dict[str, list[str]]


def local(tag):
    return tag.rsplit("}", 1)[-1]


def child(node, name):
    return next((element for element in node if local(element.tag) == name), None)


def resolve(container, reference):
    return posixpath.normpath(posixpath.join(
        posixpath.dirname(container), unquote(urlsplit(reference).path)
    ))


def xml_lines(node):
    if node is None:
        return []
    XML.indent(node)
    return XML.tostring(node, encoding="unicode").splitlines()


def read_text(tree):
    """Keep the rendered order and block breaks without injecting EPUB markup."""
    parts = []
    lines = []

    def flush():
        line = " ".join("".join(parts).split())
        if line:
            lines.append(line)
        parts.clear()

    def visit(element):
        if isinstance(element, (Comment, Declaration, Doctype, ProcessingInstruction)):
            return
        if isinstance(element, NavigableString):
            parts.append(str(element))
            return
        if not isinstance(element, Tag) or element.name in NON_TEXT or element.has_attr("hidden"):
            return
        is_block = element.name in BLOCKS
        if is_block:
            flush()
        if element.name == "pre":
            lines.extend(element.get_text().strip("\n").splitlines())
        else:
            for descendant in element.children:
                visit(descendant)
        if is_block:
            flush()

    visit(tree.body or tree)
    flush()
    return lines


def nav_rows(tree):
    sections = tree.find_all("nav") or [tree]
    rows = []

    def entries(container, prefix=""):
        for index, item in enumerate(container.find_all("li", recursive=False), start=1):
            number = f"{prefix}{index}"
            heading = item.find(["a", "span"], recursive=False)
            label = heading.get_text(" ", strip=True) if heading else ""
            href = heading.get("href") if heading else None
            target = f" → {href}" if href is not None else ""
            rows.append(f"{'  ' * prefix.count('.')}{number}  {label}{target}")
            for nested in item.find_all(["ol", "ul"], recursive=False):
                entries(nested, f"{number}.")

    for section in sections:
        heading = section.find(["h1", "h2", "h3", "h4", "h5", "h6"], recursive=False)
        kind = section.get("epub:type") or section.get("role") or "Navigation"
        if isinstance(kind, list):
            kind = " ".join(kind)
        rows.append(f"[{kind}]" + (f" {heading.get_text(' ', strip=True)}" if heading else ""))
        for listing in section.find_all(["ol", "ul"], recursive=False):
            entries(listing)
    return rows


def ncx_rows(tree):
    rows = []

    def entries(container, prefix=""):
        items = [node for node in container if local(node.tag) in {"navPoint", "pageTarget", "navTarget"}]
        for index, item in enumerate(items, start=1):
            number = f"{prefix}{index}"
            label = child(item, "navLabel")
            text = " ".join("".join(label.itertext()).split()) if label is not None else ""
            content = child(item, "content")
            target = f" → {content.get('src', '')}" if content is not None else ""
            order = f" [playOrder {item.get('playOrder')}]" if item.get("playOrder") is not None else ""
            rows.append(f"{'  ' * prefix.count('.')}{number}  {text}{target}{order}")
            entries(item, f"{number}.")

    for section in tree:
        if local(section.tag) in {"navMap", "navList", "pageList"}:
            rows.append(f"[{local(section.tag)}]")
            entries(section)
    return rows


def inline_rows(tree):
    rows = []
    for index, element in enumerate(tree.find_all(["style", "link"]), start=1):
        if element.name == "style":
            rows.append(f"<style> #{index}")
            rows.extend(element.get_text().strip("\n").splitlines())
        elif "stylesheet" in element.get("rel", []):
            rows.append(f"Stylesheet link → {element.get('href', '')}")
    for element in tree.find_all(style=True):
        binding = element.get("id")
        if binding:
            binding = f"#{binding}"
        else:
            binding = "".join(f".{name}" for name in element.get("class", []))
        rows.append(f"{element.name}{binding}  style=\"{element['style']}\"")
    return rows


def read_book(path):
    with ZipFile(path) as archive:
        members = {}
        names = Counter()
        for info in archive.infolist():
            names[info.filename] += 1
            digest = sha256()
            with archive.open(info) as stream:
                while chunk := stream.read(1024 * 1024):
                    digest.update(chunk)
            members[info.filename, names[info.filename]] = Member(
                info.filename, info.file_size, info.compress_size, digest.hexdigest()
            )

        container = XML.fromstring(archive.read("META-INF/container.xml"))
        rootfile = next(node for node in container.iter() if local(node.tag) == "rootfile")
        opf_path = rootfile.attrib["full-path"]
        package = XML.fromstring(archive.read(opf_path))
        metadata = child(package, "metadata")
        title = child(metadata, "title") if metadata is not None else None
        book_title = "".join(title.itertext()).strip() if title is not None else path.stem
        manifest = child(package, "manifest")
        items = {
            item.get("id"): (resolve(opf_path, item.attrib["href"]), item)
            for item in manifest
            if "href" in item.attrib
        } if manifest is not None else {}
        spine = child(package, "spine")
        spine_paths = [
            items[entry.get("idref")][0]
            for entry in (list(spine) if spine is not None else [])
            if entry.get("idref") in items
        ]
        existing = set(archive.namelist())
        stylesheets = {
            name: archive.read(name).decode("utf-8-sig", "replace").splitlines()
            for name in sorted(existing)
            if name.lower().endswith(".css")
        }
        navigation = {}
        inline_styles = {}
        chapters = {}
        for name, entry in items.values():
            if name not in existing:
                continue
            media = entry.get("media-type")
            properties = entry.get("properties", "").split()
            if media == "text/css" and name not in stylesheets:
                stylesheets[name] = archive.read(name).decode("utf-8-sig", "replace").splitlines()
            if media == "application/x-dtbncx+xml" or name.lower().endswith(".ncx"):
                navigation[name] = ncx_rows(XML.fromstring(archive.read(name)))
            if media not in {"application/xhtml+xml", "text/html"}:
                continue
            tree = BeautifulSoup(archive.read(name), "html.parser")
            styles = inline_rows(tree)
            if styles:
                inline_styles[name] = styles
            if "nav" in properties:
                navigation[name] = nav_rows(tree)
                continue
            heading = tree.title or tree.find(["h1", "h2"])
            title = heading.get_text(" ", strip=True) if heading else PurePosixPath(name).stem
            chapters[name] = Chapter(name, title, read_text(tree))
        ordered = [chapters.pop(name) for name in spine_paths if name in chapters]
        ordered.extend(chapters.values())

        attrs = [f"{name}={value!r}" for name, value in package.attrib.items()]
        return Book(
            book_title, members, ordered, ["Package " + " ".join(attrs), *xml_lines(metadata)],
            xml_lines(manifest), xml_lines(spine), navigation, stylesheets, inline_styles,
        )


def unique_anchors(left, right, left_counts, right_counts):
    """Find a longest ordered set of positions that are unique in both inputs."""
    positions = {
        value: index for index, value in enumerate(right) if right_counts[value] == 1
    }
    pairs = [
        (index, positions[value])
        for index, value in enumerate(left)
        if left_counts[value] == 1 and value in positions
    ]
    tails = []
    tail_pairs = []
    previous = []
    for index, (_, right_index) in enumerate(pairs):
        slot = bisect_left(tails, right_index)
        previous.append(tail_pairs[slot - 1] if slot else -1)
        if slot == len(tails):
            tails.append(right_index)
            tail_pairs.append(index)
        else:
            tails[slot] = right_index
            tail_pairs[slot] = index
    anchors = []
    index = tail_pairs[-1] if tail_pairs else -1
    while index >= 0:
        anchors.append(pairs[index])
        index = previous[index]
    return reversed(anchors)


def opcodes(left, right):
    if left == right:
        return [("equal", 0, len(left), 0, len(right))] if left else []
    left_counts = Counter(left)
    right_counts = Counter(right)
    if len(left) + len(right) <= 2000 and (
        sum(count * right_counts[value] for value, count in left_counts.items()) <= 100_000
    ):
        return SequenceMatcher(None, left, right, autojunk=False).get_opcodes()

    # On long or repetitive inputs, align unique anchors in O(n log n) and
    # extend them across equal neighbors. All intervening text stays visible.
    output = []
    old_start = new_start = 0
    for old_anchor, new_anchor in [
        *unique_anchors(left, right, left_counts, right_counts), (len(left), len(right))
    ]:
        old_end, new_end = old_anchor, new_anchor
        prefix = 0
        while (
            old_start + prefix < old_end and new_start + prefix < new_end
            and left[old_start + prefix] == right[new_start + prefix]
        ):
            prefix += 1
        if prefix:
            output.append(("equal", old_start, old_start + prefix, new_start, new_start + prefix))
            old_start += prefix
            new_start += prefix
        while old_start < old_end and new_start < new_end and left[old_end - 1] == right[new_end - 1]:
            old_end -= 1
            new_end -= 1
        if old_start < old_end and new_start < new_end:
            output.append(("replace", old_start, old_end, new_start, new_end))
        elif old_start < old_end:
            output.append(("delete", old_start, old_end, new_start, new_end))
        elif new_start < new_end:
            output.append(("insert", old_start, old_end, new_start, new_end))
        anchor_size = int(old_anchor < len(left))
        old_start, new_start = old_anchor + anchor_size, new_anchor + anchor_size
        if old_end < old_start:
            output.append(("equal", old_end, old_start, new_end, new_start))
    return output


def highlighted(left, right):
    left_tokens = TOKENS.findall(left)
    right_tokens = TOKENS.findall(right)
    left_html, right_html = [], []
    for operation, i, j, k, l in opcodes(left_tokens, right_tokens):
        old = escape("".join(left_tokens[i:j]))
        new = escape("".join(right_tokens[k:l]))
        left_html.append(f"<del>{old}</del>" if old and operation != "equal" else old)
        right_html.append(f"<ins>{new}</ins>" if new and operation != "equal" else new)
    return "".join(left_html), "".join(right_html)


def diff_rows(left, right):
    rows = []
    for operation, i, j, k, l in opcodes(left, right):
        for old, new in zip_longest(left[i:j], right[k:l]):
            if operation == "replace":
                old_html, new_html = highlighted(old or "", new or "")
            elif operation == "delete":
                old_html, new_html = f"<del>{escape(old)}</del>", ""
            elif operation == "insert":
                old_html, new_html = "", f"<ins>{escape(new)}</ins>"
            else:
                old_html, new_html = escape(old), escape(new)
            rows.append(
                f'<div class="diff-row {operation}"><div>{old_html}</div><div>{new_html}</div></div>'
            )
    return "".join(rows) or '<p class="empty">No content in either EPUB.</p>'


def columns(left, right):
    return f'<div class="columns"><div>{escape(left)}</div><div>{escape(right)}</div></div>'


def panel(title, names, left, right, *, opened=False):
    if names[0] == "Absent":
        change = "Added"
    elif names[1] == "Absent":
        change = "Missing"
    else:
        change = "Same" if left == right else "Changed"
    open_attr = " open" if opened else ""
    return (
        f'<details{open_attr}><summary>{escape(title)} <span>{change}</span></summary>'
        f'{columns(*names)}<div class="diff">{diff_rows(left, right)}</div></details>'
    )


def chapter_pairs(left, right):
    """Match paths and titles before falling back to the remaining reading order."""
    matched = {}
    unmatched = set(range(len(right)))
    for field in ("path", "title"):
        positions = {}
        for index in sorted(unmatched):
            chapter = right[index]
            key = getattr(chapter, field).casefold()
            positions.setdefault(key, deque()).append(index)
        for index, chapter in enumerate(left):
            key = getattr(chapter, field).casefold()
            candidates = positions.get(key)
            if index not in matched and candidates:
                match = candidates.popleft()
                matched[index] = match
                unmatched.remove(match)
    remainder = [index for index in range(len(left)) if index not in matched]
    if len(remainder) == len(unmatched):
        matched.update(zip(remainder, sorted(unmatched)))
    for index, chapter in enumerate(left):
        match = matched.get(index)
        yield chapter, right[match] if match is not None else None
    for index in sorted(set(range(len(right))) - set(matched.values())):
        yield None, right[index]


def resource_panels(left, right):
    if not left and not right:
        return '<p class="empty">No files or declarations in either EPUB.</p>'
    blocks = []
    old_paths = left.keys() - right.keys()
    new_paths = right.keys() - left.keys()
    old_names = Counter(PurePosixPath(name).name for name in old_paths)
    new_names = Counter(PurePosixPath(name).name for name in new_paths)
    moved = {
        PurePosixPath(name).name: name for name in new_paths
        if new_names[PurePosixPath(name).name] == old_names[PurePosixPath(name).name] == 1
    }
    pairs = {name: name for name in left.keys() & right.keys()}
    pairs.update({name: moved.get(PurePosixPath(name).name) for name in old_paths})
    for old_name, new_name in sorted(pairs.items()):
        blocks.append(panel(
            old_name, (old_name, new_name or "Absent"), left[old_name], right.get(new_name, []),
        ))
    for name in sorted(new_paths - set(pairs.values())):
        blocks.append(panel(name, ("Absent", name), [], right[name]))
    return "".join(blocks)


def inventory(left, right):
    def cells(member):
        if member is None:
            return '<td colspan="3" class="empty">Absent</td>'
        return (
            f'<td class="number">{member.size:,}</td><td class="number">{member.compressed:,}</td>'
            f'<td class="digest"><code>{member.digest}</code></td>'
        )

    counts = Counter()
    rows = []
    for key in sorted(left.keys() | right.keys()):
        old, new = left.get(key), right.get(key)
        if old is None:
            status = "Added"
        elif new is None:
            status = "Missing"
        elif old.digest != new.digest:
            status = "Changed"
        elif old.compressed != new.compressed:
            status = "Repacked"
        else:
            status = "Same"
        counts[status] += 1
        name, occurrence = key
        if occurrence > 1:
            name += f" (copy {occurrence})"
        rows.append(
            f'<tr><th scope="row"><code>{escape(name)}</code></th>'
            f'<td>{status}</td>{cells(old)}{cells(new)}</tr>'
        )
    header = '<th scope="col">Bytes</th><th scope="col">ZIP bytes</th><th scope="col">SHA-256</th>'
    return (
        '<div class="table-scroll"><table><thead><tr><th rowspan="2" scope="col">Member</th>'
        '<th rowspan="2" scope="col">Status</th><th colspan="3" scope="colgroup">Baseline</th>'
        '<th colspan="3" scope="colgroup">Compared EPUB</th></tr>'
        f'<tr>{header}{header}</tr></thead><tbody>{"".join(rows)}</tbody></table></div>',
        counts,
    )

STYLE = """
:root{
  color-scheme:light;--ink:#162435;--muted:#506175;--paper:#fff;
  --line:#d8e1eb;--canvas:#eef3f8;--navy:#10263c;--accent:#256180;
  font:16px/1.55 system-ui,sans-serif;
}
*{box-sizing:border-box}
body{margin:0;background:var(--canvas);color:var(--ink)}
header{background:var(--navy);color:white;padding:3rem max(4vw,1.25rem) 2rem}
header p{margin:.5rem 0}
header code{color:#d7e8f7;overflow-wrap:anywhere}
h1{font-size:clamp(2rem,4vw,3.5rem);line-height:1.12;margin:0;letter-spacing:-.04em}
h2{margin:0 0 .75rem;font-size:1.5rem;letter-spacing:-.025em}
h3{margin:1.5rem 0 .5rem;font-size:1rem}
nav,main{max-width:1620px;margin:auto}
nav{padding:1rem max(4vw,1.25rem);display:flex;gap:1.2rem;flex-wrap:wrap}
a{color:var(--accent);text-underline-offset:.2em;font-weight:600}
main{padding:0 max(4vw,1.25rem) 3rem}
section{padding:clamp(1rem,3vw,2rem);margin:1rem 0;border:1px solid var(--line);
  border-radius:1rem;background:var(--paper);scroll-margin-top:1rem}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.75rem;margin:0}
.metrics div{border-radius:.6rem;background:var(--canvas);padding:.8rem 1rem}
.metrics dt{font-size:.87rem;color:var(--muted)}
.metrics dd{font-weight:650;font-size:1.35rem;margin:0;font-variant-numeric:tabular-nums}
.explainer,.empty{color:var(--muted);font-size:.9rem}
details{border:1px solid var(--line);border-radius:.6rem;margin:.65rem 0;overflow:hidden}
summary{padding:.65rem .8rem;font-weight:650;background:#f6f9fc;cursor:pointer}
summary span{font-size:.78rem;font-weight:500;color:var(--muted);margin-left:.55rem}
.columns,.diff-row{display:grid;grid-template-columns:1fr 1fr}
.columns{background:var(--canvas);font:600 .81rem/1.5 ui-monospace,monospace}
.columns div,.diff-row div{min-width:0;padding:.36rem .8rem;overflow-wrap:anywhere}
.columns div+div,.diff-row div+div{border-left:1px solid var(--line)}
.diff-row{border-top:1px solid #ecf0f5}
.diff-row div{white-space:pre-wrap}
.diff>.empty{padding:0 .8rem}
.package .diff,.navigation .diff,.styles .diff{font: .81rem/1.55 ui-monospace,monospace}
.diff-row.delete div:first-child,.diff-row.replace div:first-child{background:#fff6f6}
.diff-row.insert div+div,.diff-row.replace div+div{background:#f1fcf5}
del{background:#ffdadb;color:#7c2430;text-decoration-thickness:1px}
ins{background:#c9f0d6;color:#145330;text-decoration:none}
.table-scroll{overflow:auto}
table{border-collapse:collapse;width:100%;font-size:.87rem}
th,td{border-bottom:1px solid var(--line);padding:.6rem .65rem;text-align:left;vertical-align:top}
thead th{color:var(--muted);background:#f6f9fc}
.number{font-variant-numeric:tabular-nums;white-space:nowrap}
.digest{font-size:.74rem;overflow-wrap:anywhere;min-width:11rem}
figure{margin:0}
figure img{max-width:100%;height:auto}
code{font-family:ui-monospace,monospace}
@media(max-width:650px){.columns div,.diff-row div{padding:.35rem .45rem}}
"""


def compare(left: Path, right: Path, out: Path) -> dict:
    """Write a standalone HTML report and return a compact comparison summary."""
    old = read_book(left)
    new = read_book(right)
    old_words, new_words = [
        Counter(
            match.group().casefold()
            for chapter in book.chapters
            for line in chapter.lines
            for match in WORDS.finditer(line)
        )
        for book in (old, new)
    ]
    old_total = sum(old_words.values())
    new_total = sum(new_words.values())
    retained = sum((old_words & new_words).values())
    coverage = retained / old_total if old_total else 1.0
    chapter_html = []
    inline_html = []
    changed_chapters = 0
    for old_chapter, new_chapter in chapter_pairs(old.chapters, new.chapters):
        chapter = old_chapter or new_chapter
        names = tuple(
            value.path if value else "Absent" for value in (old_chapter, new_chapter)
        )
        old_lines = old_chapter.lines if old_chapter else []
        new_lines = new_chapter.lines if new_chapter else []
        changed_chapters += old_lines != new_lines or old_chapter is None or new_chapter is None
        chapter_html.append(panel(chapter.title, names, old_lines, new_lines, opened=True))
        old_styles = old.inline_styles.get(names[0], [])
        new_styles = new.inline_styles.get(names[1], [])
        if old_styles or new_styles:
            inline_html.append(panel(chapter.title, names, old_styles, new_styles))

    chapter_paths = {
        chapter.path for book in (old, new) for chapter in book.chapters
    }
    extra_inline = resource_panels(
        {name: value for name, value in old.inline_styles.items() if name not in chapter_paths},
        {name: value for name, value in new.inline_styles.items() if name not in chapter_paths},
    )
    image_html, stats = images(left, right)
    inventory_html, member_counts = inventory(old.members, new.members)
    changes = [
        f"{count:,} {state.lower()} archive members"
        for state in ("Added", "Missing", "Changed", "Repacked")
        if (count := member_counts[state])
    ]
    if changed_chapters:
        changes.append(f"{changed_chapters:,} chapters with text changes")
    for label, attribute in (
        ("Package metadata", "metadata"), ("Manifest", "manifest"), ("Spine", "spine"),
        ("Navigation", "navigation"), ("Stylesheets", "stylesheets"), ("Inline styles", "inline_styles"),
    ):
        if getattr(old, attribute) != getattr(new, attribute):
            changes.append(f"{label} changed")
    if stats.get("missing", 0) or stats.get("extra", 0):
        changes.append(f"{stats.get('missing', 0)} missing and {stats.get('extra', 0)} added images")

    metrics = {
        "Words": f"{old_total:,} → {new_total:,}",
        "Baseline word coverage": f"{coverage:.1%}",
        "Chapters": f"{len(old.chapters):,} → {len(new.chapters):,}",
        "Images": f"{stats['left_images']:,} → {stats['right_images']:,}",
        "EPUB bytes": f"{left.stat().st_size:,} → {right.stat().st_size:,}",
        "ZIP members": f"{len(old.members):,} → {len(new.members):,}",
    }
    sections = [
        ("overview", "Overview",
         '<dl class="metrics">' + "".join(f"<div><dt>{label}</dt><dd>{value}</dd></div>"
                                         for label, value in metrics.items()) + "</dl>"
         '<p class="explainer">Word coverage counts case-insensitive baseline word occurrences found '
         'in the compared EPUB, independent of their order. Text is shown in reading order below.</p>'
         + ("<ul>" + "".join(f"<li>{escape(change)}</li>" for change in changes) + "</ul>"
            if changes else '<p class="empty">No differences in the comparison summary.</p>')),
        ("chapters", "Chapter text",
         '<p class="explainer">Baseline on the left, compared EPUB on the right. '
         '<del>Removed text</del> and <ins>added text</ins> are highlighted.</p>'
         + ("".join(chapter_html) or '<p class="empty">No chapters in either EPUB.</p>')),
        ("package", "EPUB package",
         panel("Package attributes and metadata", (left.name, right.name), old.metadata, new.metadata, opened=True)
         + panel("Spine", (left.name, right.name), old.spine, new.spine, opened=True)
         + panel("Manifest", (left.name, right.name), old.manifest, new.manifest)),
        ("navigation", "Table of contents and navigation",
         resource_panels(old.navigation, new.navigation)),
        ("styles", "Styles",
         "<h3>Stylesheets</h3>" + resource_panels(old.stylesheets, new.stylesheets)
         + "<h3>Styles within chapters</h3>"
         + ("".join(inline_html) or '<p class="empty">No chapter style declarations in either EPUB.</p>')
         + ("<h3>Styles in navigation files</h3>" + extra_inline
            if (old.inline_styles.keys() | new.inline_styles.keys()) - chapter_paths else "")),
        ("images", "Images", image_html),
        ("members", "Archive members", inventory_html),
    ]
    nav = "".join(f'<a href="#{key}">{title}</a>' for key, title, _ in sections)
    content = "".join(
        f'<section id="{key}" class="{key}"><h2>{title}</h2>{body}</section>'
        for key, title, body in sections
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    page_title = f"{old.title} EPUB comparison"
    out.write_text(
        f'<!doctype html><html lang="en"><head><meta charset="utf-8">'
        f'<meta name="viewport" content="width=device-width, initial-scale=1">'
        f'<title>{escape(page_title)}</title><style>{STYLE}</style></head><body>'
        f'<header><h1>{escape(old.title)}</h1>'
        f'<p>Baseline <code>{escape(left.name)}</code> · '
        f'Compared EPUB <code>{escape(right.name)}</code></p>'
        f'<p>{escape(old.title)} → {escape(new.title)}</p></header>'
        f'<nav aria-label="Report sections">{nav}</nav><main>{content}</main></body></html>',
        encoding="utf-8",
    )
    return {
        "left_words": old_total, "right_words": new_total, "coverage": coverage,
        "left_images": stats["left_images"], "right_images": stats["right_images"],
        "images": stats, "left_chapters": len(old.chapters), "right_chapters": len(new.chapters),
        "left_title": old.title, "right_title": new.title, "changes": changes,
    }
