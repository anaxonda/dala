"""Render the bookmarklet feasibility run records and their local evidence."""

from collections import Counter
from dataclasses import dataclass
from html import escape
import json
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit, urlunsplit

if __package__:
    from .file_diff import read_book, WORDS
    from .file_report import page, verdict, describe
else:
    from file_diff import read_book, WORDS
    from file_report import page, verdict, describe


CATEGORIES = ("same", "cors", "blocked", "absent")
CASES = tuple(f"{number:02}" for number in range(1, 24) if number not in (11, 16))
TITLE = "Bookmarklet capture results"
COLUMNS = (
    "Page", "Master words", "Bookmarklet words", "Word retention",
    "Same", "CORS", "Blocked", "Absent", "Readable", "Final pictures",
    "Matched master pictures", "Handoff", "Loader", "Result",
)
METHOD = (
    "Word retention counts master word occurrences found in the bookmarklet EPUB, "
    "ignoring case and order. Capture readability counts recorded master pictures "
    "whose pixels the bookmarklet could read. Final pictures count images in the "
    "bookmarklet EPUB. Matched pictures count the master images paired by the EPUB "
    "diff. The final aggregate also counts unavailable downloads against their references."
)


@dataclass(frozen=True)
class Comparison:
    master_words: int
    bookmarklet_words: int
    coverage: float
    master_images: int
    bookmarklet_images: int
    matched_images: int

    @classmethod
    def from_stats(cls, stats: dict) -> "Comparison":
        return cls(
            stats["left_words"], stats["right_words"], stats["coverage"],
            stats["left_images"], stats["right_images"],
            stats["left_images"] - stats["images"]["missing"],
        )


def count(numerator: int, denominator: int) -> str:
    return f"{numerator:,}/{denominator:,}"


def percentage(numerator: float, denominator: int) -> str:
    return f"{numerator / denominator:.1%}" if denominator else "—"


def publisher_url(value: str, *, include_query: bool = False) -> str:
    try:
        parsed = urlsplit(value)
        if parsed.scheme in ("http", "https") and parsed.hostname and not parsed.username and not parsed.password:
            return urlunsplit((
                parsed.scheme, parsed.netloc, parsed.path,
                parsed.query if include_query else "", "",
            ))
    except ValueError:
        pass
    return ""


def html_link(label: str, url: str) -> str:
    return f'<a href="{escape(url)}">{escape(label)}</a>' if url else escape(label)


def html_table(headers: tuple[str, ...], rows: list[list[str]]) -> str:
    head = "".join(f'<th scope="col">{escape(label)}</th>' for label in headers)
    body = "".join("<tr>" + "".join(f"<td>{value}</td>" for value in row) + "</tr>" for row in rows)
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def markdown_row(values: list[str]) -> str:
    return "| " + " | ".join(" ".join(value.splitlines()).replace("|", r"\|") for value in values) + " |"


def picture_details(directory: Path, info: dict, values: list[str]) -> None:
    links = [html_link("All cases", "../index.html"), html_link("Run details", "run.json")]
    for label, artifact in (
        ("Master EPUB", "master.epub"),
        ("Bookmarklet EPUB", "bookmarklet.epub"),
        ("EPUB diff", "diff.html"),
    ):
        if (directory / artifact).is_file():
            links.append(html_link(label, artifact))
    image_rows = []
    for image in info.get("images", []):
        url = publisher_url(image.get("url") or "")
        image_rows.append([
            escape(image["path"]), escape(image["category"]), escape(image["method"]),
            "Yes" if image["readable"] else "No", html_link(url, url) if url else "—",
        ])
    publisher = publisher_url(info.get("url") or "", include_query=True)
    title = f"Case {directory.name}"
    body = '<nav aria-label="Artifacts">' + " · ".join(links) + "</nav>"
    if publisher:
        body += f"<p>{html_link(publisher, publisher)}</p>"
    body += html_table(COLUMNS[1:], [[escape(value) for value in values]])
    body += "<h2>Master pictures</h2>"
    if image_rows:
        body += html_table(("Reference path", "Category", "Method", "Readable", "Publisher image URL"), image_rows)
    else:
        body += "<p>No picture observations recorded.</p>"
    (directory / "index.html").write_text(page(title, body), encoding="utf-8")


def report(root: Path) -> None:
    folder = root / "parity-out" / "bookmarklet"
    folder.mkdir(parents=True, exist_ok=True)
    comparisons: list[Comparison] = []
    failed_words = 0
    categories: Counter[str] = Counter()
    readable: Counter[str] = Counter()
    html_rows = []
    markdown_rows = []
    missing = []
    for case in CASES:
        directory = folder / case
        record = directory / "run.json"
        if not record.is_file():
            missing.append(case)
            continue
        try:
            info = json.loads(record.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            info = {"error": "Invalid run.json"}
        stats = info.get("stats")
        error = info.get("error")
        images = info.get("images", [])
        category_counts = Counter(image["category"] for image in images)
        readable_counts = Counter(image["category"] for image in images if image["readable"])
        categories.update(category_counts)
        readable.update(readable_counts)
        if stats and not error:
            comparison = Comparison.from_stats(stats)
            comparisons.append(comparison)
            words = [
                f"{comparison.master_words:,}", f"{comparison.bookmarklet_words:,}",
                f"{comparison.coverage:.1%}" if comparison.master_words else "—",
            ]
            final = f"{comparison.bookmarklet_images:,}"
            matched = count(comparison.matched_images, comparison.master_images)
            pair = [directory / name for name in ("master.epub", "bookmarklet.epub")]
            if all(path.is_file() for path in pair):
                word, reason = verdict(stats, *(describe(path) for path in pair))
                result = f"{word} — {reason}"
            else:
                result = "Missing EPUB files"
            if len(images) != comparison.master_images or info.get("inventory_error"):
                result += " (incomplete picture survey)"
        else:
            words = ["—"] * 3
            final = matched = "—"
            result = f"Failed — {error}" if error else "No EPUB comparison recorded"
            if (directory / "master.epub").is_file() and not (directory / "bookmarklet.epub").exists():
                reference = read_book(directory / "master.epub")
                total = sum(len(WORDS.findall(line)) for chapter in reference.chapters for line in chapter.lines)
                failed_words += total
                words = [f"{total:,}", "—", "0% (no book)"]
                matched = count(0, len(images))
                result = "worse — no bookmarklet EPUB"
        values = [
            *words, *(f"{category_counts[category]:,}" for category in CATEGORIES),
            count(sum(readable_counts.values()), len(images)), final, matched,
            info.get("handoff") or "—", info.get("loader") or "—", result,
        ]
        picture_details(directory, info, values)
        publisher = publisher_url(info.get("url") or "", include_query=True)
        details = case + "/index.html"
        site = f"<br>{html_link(publisher, publisher)}" if publisher else ""
        html_rows.append([html_link(case, details) + site, *(escape(value) for value in values)])
        source = f" <{publisher.replace('<', '%3C').replace('>', '%3E')}>" if publisher else ""
        markdown_rows.append(markdown_row([
            f"[{case}](../parity-out/bookmarklet/{details}){source}",
            *(escape(value, quote=False) for value in values),
        ]))

    master_words = sum(item.master_words for item in comparisons)
    bookmarklet_words = sum(item.bookmarklet_words for item in comparisons)
    retained_words = sum(round(item.master_words * item.coverage) for item in comparisons)
    coverages = [item.coverage for item in comparisons if item.master_words]
    median_coverage = f"{median(coverages):.1%}" if coverages else "—"
    final_pictures = sum(item.bookmarklet_images for item in comparisons)
    master_pictures = sum(item.master_images for item in comparisons)
    matched_pictures = sum(item.matched_images for item in comparisons)
    captures = sum(categories.values())
    captures_readable = sum(readable.values())
    summary = [
        f"{len(comparisons)} of {len(html_rows)} recorded cases had a completed EPUB comparison. "
        f"{len(missing)} of {len(CASES)} expected cases have no run record.",
        f"Across completed comparisons, word retention was {percentage(retained_words, master_words)} "
        f"({count(retained_words, master_words)} master word occurrences). "
        f"The median per-page retention was {median_coverage}. "
        f"Word totals were {master_words:,} master and {bookmarklet_words:,} bookmarklet.",
        f"The completed bookmarklet EPUBs contained {final_pictures:,} final pictures "
        f"and matched {count(matched_pictures, master_pictures)} master pictures.",
        f"The capture could read {count(captures_readable, captures)} recorded pictures "
        f"({percentage(captures_readable, captures)}).",
    ]
    if failed_words:
        summary.append(
            f"Including failed downloads as zero, the bookmarklet retained "
            f"{percentage(retained_words, master_words + failed_words)} of reference words "
            f"({count(retained_words, master_words + failed_words)}) and matched "
            f"{count(matched_pictures, captures)} recorded pictures ({percentage(matched_pictures, captures)})."
        )
    if missing:
        summary.append("Cases without a run record: " + ", ".join(missing) + ".")
    category_headers = ("Category", "Pictures", "Readable pictures", "Readability")
    category_rows = [
        [category, f"{categories[category]:,}", count(readable[category], categories[category]),
         percentage(readable[category], categories[category])]
        for category in CATEGORIES
    ]
    html = "".join(f"<p>{escape(line)}</p>" for line in [METHOD, *summary])
    html += "<h2>Capture readability by category</h2>" + html_table(category_headers, category_rows)
    html += "<h2>Page results</h2>" + html_table(COLUMNS, html_rows)
    (folder / "index.html").write_text(page(TITLE, html), encoding="utf-8")

    markdown = [
        f"# {TITLE}", "",
        "Open the [local review index](../parity-out/bookmarklet/index.html) from the checkout "
        "for EPUBs, diffs, and per-picture evidence.", "",
        METHOD, "", *[line for statement in summary for line in (statement, "")],
        "## Capture readability by category", "", markdown_row(list(category_headers)),
        markdown_row(["---"] * len(category_headers)), *map(markdown_row, category_rows), "",
        "## Page results", "", markdown_row(list(COLUMNS)),
        markdown_row(["---"] * len(COLUMNS)), *markdown_rows, "",
    ]
    docs = root / "docs"
    docs.mkdir(exist_ok=True)
    (docs / "bookmarklet-results.md").write_text("\n".join(markdown), encoding="utf-8")
