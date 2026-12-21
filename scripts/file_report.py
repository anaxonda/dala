"""Build the local review desk and its tracked Markdown index from finished downloads."""

from collections import Counter
from hashlib import sha256
from html import escape
import json
from pathlib import Path

if __package__:
    from .file_diff import compare, read_book
else:
    from file_diff import compare, read_book

LABEL = {"master": "Master popup", "cli": "Master CLI", "extension": "Browser extension",
         "bookmarklet": "Bookmarklet", "paste": "Paste"}
STYLE = """body{max-width:88rem;margin:2em auto;padding:0 1em;color:#16352c;font:16px/1.5 system-ui}
h1{font:2.2em Georgia}a{color:#075f59}table{width:100%;border-collapse:collapse}
td,th{vertical-align:top;padding:.6em;border-bottom:1px solid #bbc9c4;text-align:left}
th{background:#edf5ef}small{display:block}p,td{overflow-wrap:anywhere}
.worse{color:#933805}.better{color:#006b55}.same{color:#385574}"""
INTRO = """The left book is the reference. Each cell links to the local evidence. Open the row to download the books and see UTC timing and failures. A verdict describes the reading result. The member inventory records exact differences even when the reading verdict is the same."""


def page(title, body):
    return ('<!doctype html><html lang="en"><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>{escape(title)}</title><style>{STYLE}</style><h1>{escape(title)}</h1>{body}</html>')


def verdict(stats, old, new, option="default"):
    if old.get("error") and new.get("error"):
        return "same", "Neither produced a book"
    if new.get("error"):
        if old.get("blocked"):
            return "same", "Neither produced a readable book"
        detail = new["error"]
        if "marked pages" in detail:
            return "worse", "Paste needs a manual capture"
        return "worse", "No download · " + detail[:85]
    if old.get("error"):
        if new.get("blocked"):
            return "worse", "Browser saved a block page"
        return "better", "Only the browser produced a book"
    if new["blocked"]:
        return ("same", "Both saved a block page") if old["blocked"] else ("worse", "Browser saved a block page")
    if old["blocked"]:
        return "better", "Replaced a block page"
    if new["missing_article"] and not old["missing_article"]:
        return "worse", "Linked article missing"
    if stats["right_chapters"] < stats["left_chapters"]:
        return "worse", "Fewer chapters"
    missing = stats["images"]["missing"]
    if missing:
        return "worse", f"{missing} unmatched image{'s' if missing != 1 else ''}"
    if stats["coverage"] < .98:
        return "worse", f"{stats['coverage']:.1%} of word occurrences retained"
    if stats["right_words"] > stats["left_words"] * 2 and old["title"] == "Untitled Webpage":
        return "better", "Recovered the title and article opening"
    if old["toc"] != new["toc"]:
        return "worse", "TOC labels or hierarchy differ"
    if old["chapters"] != new["chapters"]:
        return "worse", "Chapter count differs"
    if option == "grayscale" and stats["images"]["left_color"] and stats["images"]["right_gray"] == stats["right_images"]:
        return "better", "All pictures converted to grayscale"
    if stats["right_words"] > stats["left_words"] * 2 and stats["left_words"] > 20:
        return "better", f"More material ({stats['left_words']} → {stats['right_words']} words)"
    return "same", "Comparable text, TOC and illustrations"


def describe(path):
    book = read_book(path)
    lines = [line for ch in book.chapters for line in ch.lines]
    # A publisher may challenge the tab while the server still saves the article.
    sample = " ".join(lines[:8]).lower()
    return dict(
        title=book.title, chapters=len(book.chapters),
        blocked=any(word in sample for word in (
            "attention required! | cloudflare", "sorry, you have been blocked", "blocked by network security", "just a moment...", "access denied", "verify you are human",
            "enable javascript and cookies", "you've been blocked", "before you continue to youtube",
        )),
        missing_article="couldn’t save the linked article" in sample or "the article wasn’t added" in sample,
        toc=[line.split(" → ")[0] for name, rows in book.navigation.items() if not name.endswith(".ncx")
             for line in rows if line.strip()[:1].isdigit()],
        sha256=sha256(path.read_bytes()).hexdigest(),
    )


def compare_case(directory, data, names):
    paths = data["paths"]
    table = []
    for name in names:
        record = paths[name]
        label = LABEL[name]
        if "error" in record:
            text = escape(record["error"])
        else:
            path = directory / (name + ".epub")
            record.update(describe(path))
            text = f'<a href="{path.name}">{escape(record["title"])}</a> · {record["bytes"]:,} bytes'
        table.append(f'<tr><td>{label}</td><td>{text}</td><td>{record["started"]}</td><td>{record["finished"]}</td></tr>')
    results = {}
    case = directory.name
    body = (f'<a href="../index.html">All cases</a> · <a href="{escape(data["url"])}">Original page</a> · '
            f'<a href="run.json">Run details</a><p>{INTRO}</p>'
            '<table><tr><th>Path</th><th>Finished EPUB or failure</th><th>Start</th><th>Finish</th></tr>'
            + "".join(table) + '</table><h2>Comparisons</h2><table><tr><th>Reference</th><th>New path</th>'
            '<th>Verdict</th><th>Reason</th><th>Words</th><th>Images</th></tr>')
    for baseline in ("master", "cli"):
        for name in names[2:]:
            old, new = paths[baseline], paths[name]
            pair = baseline + "-" + name
            html = directory / (pair + ".html")
            stats = {}
            if "error" not in old and "error" not in new:
                stats = compare(directory / (baseline + ".epub"), directory / (name + ".epub"), html)
            result, reason = verdict(stats, old, new, data["option"])
            link = (f'<p><a href="index.html">{case}</a> · <strong>{result.title()}</strong> · {escape(reason)}</p>')
            if stats:
                contents = html.read_text().replace("<header>", "<header>" + link, 1)
                for key in (baseline, name):
                    contents = contents.replace(f"<code>{key}.epub</code>", f'<a href="{key}.epub">{LABEL[key]} EPUB</a>', 1)
                html.write_text(contents)
            else:
                text = link + "<p>No file pair to compare. No fixture substituted.</p>"
                for key in (baseline, name):
                    text += f'<h2>{LABEL[key]}</h2>'
                    text += (escape(paths[key]["error"]) if "error" in paths[key]
                             else f'<a href="{key}.epub">Open EPUB</a>')
                html.write_text(page(LABEL[baseline] + " → " + LABEL[name], text))
            results[pair] = dict(verdict=result, reason=reason, stats=stats)
            body += (f'<tr><td>{LABEL[baseline]}</td><td>{LABEL[name]}</td>'
                     f'<td><a class="{result}" href="{html.name}">{result.title()}</a></td><td>{escape(reason)}</td>')
            for key in ["words", "images"]:
                body += f'<td>{stats["left_"+key]} → {stats["right_"+key]}</td>' if stats else '<td>—</td>'
            body += "</tr>"
    (directory / "index.html").write_text(page(case + " · " + data["source"], body + "</table>"))
    return dict(results=results, paths=paths)


def report(root, cases, urls, names):
    folder = root / "parity-out"
    folder.mkdir(exist_ok=True)
    columns = [ref + "-" + name for name in names[2:] for ref in ("master", "cli")]
    labels = ["URL and options"] + [LABEL[key.split("-")[1]] + " vs " + LABEL[key.split("-")[0]] for key in columns]
    md = ["# Finished EPUBs", "", "The [21-page rerun](parity-paired.md) compares bookmarklet and standalone extension downloads against fresh master popup EPUBs. See the [feasibility decision](bookmarklet-feasibility.md). The original five-path matrix below remains grouped by download time.", "", INTRO, "",
          "The [local review desk](../parity-out/index.html) and EPUBs are gitignored. Open the links in the local checkout. GitHub cannot serve them.", "",
          "| " + " | ".join(labels) + " |", "|" + " --- |" * len(labels)]
    body = f'<p>{INTRO}</p><table><tr>' + ''.join(f'<th>{label}</th>' for label in labels) + '</tr>'
    signature = sha256(b"".join(Path(__file__).with_name(f"file_{part}.py").read_bytes()
                                for part in ["diff", "images", "report"])).hexdigest()
    counts = Counter()
    for case, (i, option) in cases.items():
        directory = folder / case
        log = directory / "run.json"
        if not log.is_file():
            continue
        data = json.loads(log.read_text())
        category, url = urls[i]
        if data["url"] != url or data["option"] != option:
            raise ValueError(f"Rerun stale case {case}")
        summary = directory / "summary.json"
        fingerprint = sha256(signature.encode() + log.read_bytes())
        for name in names:
            if "error" not in data["paths"][name]:
                fingerprint.update((directory / (name + ".epub")).read_bytes())
        cached = json.loads(summary.read_text()) if summary.exists() else {}
        if cached.get("signature") != fingerprint.hexdigest() or not all(
                (directory / (key + ".html")).exists() for key in [*columns, "index"]):
            print("Comparing", case, flush=True)
            cached = compare_case(directory, data, names)
            cached["signature"] = fingerprint.hexdigest()
            summary.write_text(json.dumps(cached, indent=2) + "\n")
        label = f"{i:02} {category} · {option}"
        if option == "translated":
            label += " · " + data.get("model", "openai/gpt-6-luna")
        row = [f"[{label}](../parity-out/{case}/index.html) [source]({url})"]
        body += f'<tr><td><a href="{case}/index.html">{label}</a></td>'
        for pair in columns:
            result = cached["results"][pair]
            word, reason = result["verdict"], result["reason"]
            counts[word] += 1
            name = f"{case}/{pair}.html"
            row.append(f"[{word}](../parity-out/{name}) · " + reason.replace("|", "/").replace("[", "(").replace("]", ")"))
            body += f'<td><a class="{word}" href="{name}">{word.title()}</a><small>{escape(reason)}</small></td>'
        body += "</tr>"
        md.append("| " + " | ".join(row) + " |")
    (folder / "index.html").write_text(page("Dala · Finished EPUB comparisons", body + "</table>"))
    md += ["", "## How to read the results", "",
           "Each group launched within seconds, with a short stagger. The timestamps measure the start and end of each path, including startup, rendering and downloading. Each client contacted the live site independently. Results can change with the time, browser, bot checks and network. No replay or pre-extracted page is substituted.",
           "", "The two references are the unmodified Chrome popup from master with its Python server and the CLI from the same Git export. The popup uses its normal server-saved EPUB. Both Chromium extensions are loaded unpacked in clean profiles. The new popup points at an unreachable server. The bookmarklet is invoked from the deployed site's bookmark code inside Chromium on the publisher page. Paste uses the deployed site directly. Default uses balanced images across paths. Translation is Spanish underneath the English text via OpenRouter with the model named in each row. No Google Translate requests. Rows 25–27 require provider support for all request parameters. Rows 28–29 use standard routing under the same price limits. Row 28 preserves the earlier run with a donation banner. Repeating both rows on the latest revision tests the same settings twice.",
           "", "A file pair has a highlighted chapter diff in reading order, full OPF details, navigation, style and image panels, and member-level sizes and digests. Image pairing uses exact bytes first and then approximate visual similarity. Inspect the thumbnails for crops or false matches. Dates and identifiers remain visible. CSS in the browser books is inline.",
           "", "Verdicts are conservative review aids. An unmatched image, missing article or chapter, changed TOC or less than 98% baseline word occurrence coverage counts against a book. Coverage ignores case and order, while the full diff shows reordering. Larger recoveries and successful downloads against failed paths can count in favor. Same means comparable reading content, never a claim of identical bytes. Same when both failed describes availability only. See the [decision report](parity-report.md) for the review and exceptions.",
           "", "## Regenerate", "",
           "From the repository root with Chromium installed, build the extension and check that the Pages preview serves the same version. Use a private env file containing the authorized OpenRouter key only for the paid cases.",
           "", "```sh", "npm ci --prefix web", "./package_extensions.sh",
           "uv run --locked --extra browser python scripts/parity_files.py --openrouter-env /path/to/authorized.env",
           "uv run --locked --extra browser python scripts/parity_files.py --report-only", "```", "",
           "Omit `--openrouter-env` to skip paid requests. Limit downloads with `--cases 23-default 06-grayscale`. The script replaces only selected cases and rebuilds the index from all complete runs, including any earlier paid cases. Inspect `run.json` for each revision and time. The paid request ledger persists across retries. The local master server binds to 127.0.0.1 on port 8814 unless DALA_PARITY_PORT selects another port. Use only one run per port and case at a time.", ""]
    (root / "docs/parity-files.md").write_text("\n".join(md))
    print(dict(counts))
