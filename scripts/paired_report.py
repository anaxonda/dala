"""Report the master popup, bookmarklet, and standalone EPUB runs."""

import argparse
from collections import Counter
from hashlib import file_digest, sha256
from html import escape
import json
from os.path import relpath
from pathlib import Path
from statistics import median
from urllib.parse import quote, urlsplit
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile, ZipFile

if __package__:
    from .bookmarklet_report import CASES, count, html_link, html_table, markdown_row, percentage, publisher_url
    from .file_diff import WORDS, compare, read_book
    from .file_images import _assets
    from .file_report import describe, page, verdict
else:
    from bookmarklet_report import CASES, count, html_link, html_table, markdown_row, percentage, publisher_url
    from file_diff import WORDS, compare, read_book
    from file_images import _assets
    from file_report import describe, page, verdict


ROOT = Path(__file__).resolve().parents[1]
LABELS = {"master": "Master popup", "bookmarklet": "Bookmarklet", "extension": "Standalone extension"}
CANDIDATES = ("bookmarklet", "extension")
TITLE = "Paired browser EPUB results"
METHOD = (
    "Each browser download is compared with the master popup from the same row. "
    "Word retention counts matching master word occurrences, ignoring case and order. "
    "Picture matches combine identical bytes and approximate visual matches. "
    "The all-reference totals use every available master EPUB and give failed or unavailable "
    "candidate comparisons zero credit. Paired totals use rows with a completed diff. "
    "Pages without master words are omitted from the paired median. "
    "Availability counts inspectable EPUBs, including captured block pages. "
    "The reading verdict accounts for block pages, missing content, and TOC changes. "
    "Reading reviews apply only to the two exact EPUB hashes reviewed. Same allows omitted "
    "controls and repeated labels. Better requires additional readable material without an "
    "editorial loss. Each review retains the automatic verdict and unmodified counts."
)
FILE_ERRORS = (OSError, BadZipFile, ParseError, KeyError, ValueError, AttributeError)


def diff_name(name):
    return f"master-{name}.html"


REVIEWS = json.loads(Path(__file__).with_name("paired_reviews.json").read_text())


def reading_review(source, candidate, result, reason):
    for review in REVIEWS:
        if source["sha256"] == review["master"] and candidate["sha256"] in review["candidates"]:
            return review["verdict"], f"Reading review · {review['reason']} Automatic check · {result} ({reason})."
    return result, reason


def mislabeled_html(path, missing):
    if not missing or any(not name.lower().endswith(".svg") for name in missing):
        return False
    with ZipFile(path) as book:
        for name in missing:
            with book.open(name) as member:
                if not member.read(256).lstrip().lower().startswith(b"<!doctype html>"):
                    return False
    return True


def analyze(directory, raw):
    paths = {}
    for name in LABELS:
        path = directory / f"{name}.epub"
        record = raw.get("paths", {}).get(name)
        if record is None:
            paths[name] = {"error": "No outcome recorded", "pending": True}
        elif record.get("error"):
            paths[name] = {"error": str(record["error"])}
        elif not path.is_file():
            paths[name] = {"error": "EPUB file missing"}
        else:
            try:
                paths[name] = describe(path)
            except FILE_ERRORS as error:
                paths[name] = {"error": f"Cannot inspect EPUB ({type(error).__name__})"}

    pairs = {}
    source = paths["master"]
    for name in CANDIDATES:
        candidate = paths[name]
        html = directory / diff_name(name)
        stats, reason = {}, ""
        if "error" not in source and "error" not in candidate:
            try:
                stats = compare(directory / "master.epub", directory / f"{name}.epub", html)
            except FILE_ERRORS as error:
                reason = f"Cannot compare EPUBs ({type(error).__name__})"
        if stats:
            result, reason = verdict(stats, source, candidate)
            result, reason = reading_review(source, candidate, result, reason)
            if mislabeled_html(directory / "master.epub", stats["images"]["missing_paths"]):
                reason += ". All unmatched master files are HTML pages named .svg. No real pictures were lost."
            detail = f'<p>{escape(result.title())} · {escape(reason)}</p>'
            contents = html.read_text(encoding="utf-8")
            for key in ("master", name):
                link = html_link(LABELS[key] + " EPUB", key + ".epub")
                contents = contents.replace(f"<code>{key}.epub</code>", link, 1)
            back = html_link("All cases", "../index.html")
            contents = contents.replace('<nav aria-label="Report sections">', f'<nav aria-label="Report sections">{back}', 1)
            html.write_text(contents.replace("</header>", detail + "</header>", 1), encoding="utf-8")
        else:
            html.unlink(missing_ok=True)
            if source.get("pending") or candidate.get("pending"):
                result, reason = "pending", "Awaiting a recorded outcome"
            elif reason:
                result = "unavailable"
            else:
                result, reason = verdict(stats, source, candidate)
        pairs[name] = {"stats": stats, "verdict": result, "reason": reason}

    reference = {}
    if "error" not in source:
        stats = next((pair["stats"] for pair in pairs.values() if pair["stats"]), None)
        if stats:
            reference = {"words": stats["left_words"], "images": stats["left_images"]}
        else:
            book = read_book(directory / "master.epub")
            reference["words"] = sum(len(WORDS.findall(line)) for ch in book.chapters for line in ch.lines)
            try:
                reference["images"] = len(_assets(directory / "master.epub"))
            except FILE_ERRORS:
                reference["images"] = None
    return {"paths": paths, "pairs": pairs, "reference": reference}


def cached_row(directory, raw, log, version):
    fingerprint = sha256(version + log)
    for name in LABELS:
        path = directory / f"{name}.epub"
        if path.is_file():
            with path.open("rb") as file:
                fingerprint.update(name.encode() + file_digest(file, "sha256").digest())
    signature = fingerprint.hexdigest()
    cache = directory / "paired-summary.json"
    try:
        result = json.loads(cache.read_text(encoding="utf-8"))
    except (FileNotFoundError, UnicodeDecodeError, json.JSONDecodeError):
        result = {}
    if result.get("signature") == signature and all(
        (directory / diff_name(name)).is_file()
        for name in CANDIDATES if result["pairs"][name]["stats"]
    ):
        return result
    result = analyze(directory, raw)
    result["signature"] = signature
    cache.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def aggregate(rows, name):
    available = sum("error" not in row["paths"][name] for row in rows)
    if name == "master":
        return [LABELS[name], count(available, len(CASES)), *["—"] * 6]
    pairs = [row["pairs"][name] for row in rows]
    stats = [pair["stats"] for pair in pairs if pair["stats"]]
    base_words = sum(row["reference"].get("words", 0) for row in rows)
    base_images = sum(row["reference"].get("images") or 0 for row in rows)
    retained = sum(round(item["left_words"] * item["coverage"]) for item in stats)
    matched = sum(item["images"]["matched"] for item in stats)
    paired_images = sum(item["left_images"] for item in stats)
    coverages = [item["coverage"] for item in stats if item["left_words"]]
    verdicts = Counter(pair["verdict"] for pair in pairs)
    return [
        LABELS[name], count(available, len(CASES)), str(len(stats)),
        f"{percentage(retained, base_words)} ({count(retained, base_words)})",
        f"{median(coverages):.1%}" if coverages else "—",
        f"{count(matched, base_images)} ({percentage(matched, base_images)})",
        f"{count(matched, paired_images)} ({percentage(matched, paired_images)})",
        ", ".join(f"{label} {verdicts[label]}" for label in ("better", "same", "worse", "pending", "unavailable")
                  if verdicts[label]) or "—",
    ]


def book_details(record):
    if "error" in record:
        return record["error"]
    return "Block page" if record["blocked"] else record["title"]


def metrics(reference, pair):
    stats = pair["stats"]
    words = reference.get("words")
    images = reference.get("images")
    if stats:
        return (
            f"{words:,} → {stats['right_words']:,} words · {percentage(round(words * stats['coverage']), words)} retained",
            f"{images:,} → {stats['right_images']:,} pictures · {count(stats['images']['matched'], images)} matched",
        )
    if words is None:
        return "—", "—"
    pictures = f"{images:,} master pictures" if images is not None else "Master picture count unavailable"
    return f"{words:,} master words", pictures


def report(folder: Path, markdown: Path):
    folder.mkdir(parents=True, exist_ok=True)
    markdown.parent.mkdir(parents=True, exist_ok=True)
    local_url = quote(relpath(folder, markdown.parent))
    version = sha256()
    for source in ("paired_reviews.json", "paired_report.py", "file_report.py", "file_diff.py", "file_images.py"):
        version.update(Path(__file__).with_name(source).read_bytes())
    stats_rows, html_rows, markdown_rows = [], [], []
    revisions, starts, finishes = set(), [], []
    for case in CASES:
        directory = folder / case
        record = directory / "run.json"
        label = case
        try:
            log = record.read_bytes()
            raw = json.loads(log)
        except (FileNotFoundError, json.JSONDecodeError, UnicodeDecodeError) as error:
            status = "Awaiting run" if isinstance(error, FileNotFoundError) else "Unreadable run record"
            html_rows.append([label, status, "—", "—"])
            markdown_rows.append([label, status, "—", "—"])
            continue

        parsed = cached_row(directory, raw, log, version.digest())
        stats_rows.append(parsed)
        source = publisher_url(raw.get("url") or "", include_query=True)
        if source:
            label += " · " + urlsplit(source).netloc
        md_dir = f"{local_url}/{case}"
        html_cells = [html_link(label, source) + "<br>" + html_link("Run details", f"{case}/run.json")]
        markdown_cells = [f"[{label}](<{source}>)" if source else label]
        master = parsed["paths"]["master"]
        for name, path in parsed["paths"].items():
            detail = book_details(path)
            html_cell = escape(detail)
            md_cell = escape(detail, quote=False) if "error" in path else (
                "Block page" if path["blocked"] else "EPUB saved"
            )
            if "error" not in path:
                html_cell = html_link("EPUB", f"{case}/{name}.epub") + f"<small>{html_cell}</small>"
            if name == "master" and "error" not in master:
                reference = parsed["reference"]
                pictures = reference["images"]
                picture_count = f"{pictures:,} pictures" if pictures is not None else "picture count unavailable"
                detail = f"{reference['words']:,} words · {picture_count}"
                html_cell += f"<small>{escape(detail)}</small>"
                md_cell += f" · {detail}"
            if name in CANDIDATES:
                pair = parsed["pairs"][name]
                outcome = f"{pair['verdict'].title()} · {pair['reason']}"
                if pair["stats"]:
                    html_cell += "<br>" + html_link("Side-by-side diff", f"{case}/{diff_name(name)}")
                    md_cell = f"[{md_cell}]({md_dir}/{diff_name(name)})"
                words, pictures = metrics(parsed["reference"], pair)
                html_cell += "".join(f"<small>{escape(line)}</small>" for line in (words, pictures, outcome))
                md_cell += " · " + escape(" · ".join((words, pictures, outcome)), quote=False)
            html_cells.append(html_cell)
            markdown_cells.append(md_cell)

        for key in ("handoff", "loader"):
            if raw.get(key) is not None:
                value = raw[key] if isinstance(raw[key], str) else json.dumps(raw[key], ensure_ascii=False)
                detail = f"{key.title()} · {value}"
                html_cells[2] += f"<small>{escape(detail)}</small>"
                markdown_cells[2] += " · " + escape(detail, quote=False)
        html_rows.append(html_cells)
        markdown_rows.append(markdown_cells)
        if isinstance(raw.get("master"), str) and isinstance(raw.get("branch"), str):
            revisions.add((raw["master"], raw["branch"]))
        if raw.get("started"):
            starts.append(raw["started"])
        if raw.get("finished"):
            finishes.append(raw["finished"])

    context = [f"{len(stats_rows)} of {len(CASES)} expected pages have a run record."]
    if starts and finishes:
        context.append(f"Recorded runs span {min(starts)} to {max(finishes)}.")
    for master, branch in sorted(revisions):
        context.append(f"Master {master} · browser branch {branch}")
    summary_heads = (
        "Path", "EPUBs", "Paired diffs", "Weighted words, all references", "Median words, paired",
        "Matched pictures, all references", "Matched pictures, paired", "Verdicts",
    )
    summary_rows = [aggregate(stats_rows, name) for name in LABELS]
    headers = ("Source page", *LABELS.values())
    body = "".join(f"<p>{escape(line)}</p>" for line in (*context, METHOD))
    body += html_table(summary_heads, [[escape(value) for value in row] for row in summary_rows])
    body += "<h2>Page results</h2>" + html_table(headers, html_rows)
    (folder / "index.html").write_text(page(TITLE, body), encoding="utf-8")

    lines = [
        f"# {TITLE}", "",
        f"Open the [local review index]({local_url}/index.html) in the checkout for the "
        "three EPUBs, side-by-side diffs, and run details.", "",
        *[line for statement in context for line in (escape(statement, quote=False), "")],
        METHOD, "", "## Summary", "",
        markdown_row(summary_heads), markdown_row(["---"] * len(summary_heads)),
        *map(markdown_row, summary_rows), "", "## Page results", "",
        markdown_row(headers), markdown_row(["---"] * len(headers)), *map(markdown_row, markdown_rows), "",
    ]
    markdown.write_text("\n".join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "parity-out" / "paired")
    parser.add_argument("--markdown", type=Path, default=ROOT / "docs" / "parity-paired.md")
    args = parser.parse_args()
    report(args.input, args.markdown)


if __name__ == "__main__":
    main()
