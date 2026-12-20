"""Compare actual EPUB spine text and embedded resources for the paired corpus."""
import argparse
from collections import Counter
from statistics import median
import json
from pathlib import Path
import posixpath
import re
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from bs4 import BeautifulSoup


def read_book(path, hn_comments_only=False):
    texts = []
    spine = []
    navigation = []
    with ZipFile(path) as book:
        container = ET.fromstring(book.read("META-INF/container.xml"))
        package = container.find(".//{*}rootfile").get("full-path")
        doc = ET.fromstring(book.read(package))
        manifest = {i.get("id"): i for i in doc.findall(".//{*}manifest/{*}item")}
        metadata = {
            name: [e.text or "" for e in doc.findall(f".//{{*}}metadata/{{*}}{name}")]
            for name in ("title", "creator", "language")
        }
        images = set()
        for item in manifest.values():
            if item.get("media-type", "").startswith("image/"):
                target = posixpath.join(posixpath.dirname(package), item.get("href"))
                if book.getinfo(target).file_size:
                    images.add(target)
        for ref in doc.findall(".//{*}spine/{*}itemref"):
            item = manifest[ref.get("idref")]
            if "nav" in item.get("properties", "").split():
                continue
            file = posixpath.join(posixpath.dirname(package), item.get("href"))
            root = BeautifulSoup(book.read(file).decode(), "xml").body
            heading = root.find(["h1", "h2", "h3"])
            spine.append(heading.get_text(" ", strip=True) if heading else "")
            for node in root.select("script,style,nav,.post-meta,.nav-bar"):
                node.decompose()
            for p in root.find_all("p"):
                if p.get_text(strip=True) == "Source" or re.fullmatch(
                    r"\d+ images? (?:was|were) left out of this chapter .*", p.get_text(strip=True)
                ):
                    p.decompose()
            if hn_comments_only:
                texts.extend(node.get_text(" ", strip=True) for node in root.select(".comment-body"))
            else:
                texts.append(root.get_text(" ", strip=True))
        nav_item = next((i for i in manifest.values() if "nav" in i.get("properties", "").split()), None)
        if nav_item is not None:
            nav_path = posixpath.join(posixpath.dirname(package), nav_item.get("href"))
            nav = ET.fromstring(book.read(nav_path))
            toc = next((e for e in nav.findall(".//{*}nav") if "toc" in (
                e.get("{http://www.idpf.org/2007/ops}type") or ""
            ).split()), None)
            if toc is not None:
                def collect(list_element, depth):
                    for item in list_element.findall("{*}li"):
                        label = next((e for e in item if e.tag.split("}")[-1] in ("a", "span")), None)
                        if label is not None:
                            navigation.append({"depth": depth, "title": "".join(label.itertext()).strip()})
                        nested = item.find("{*}ol")
                        if nested is not None:
                            collect(nested, depth + 1)

                for nodes in toc.findall("{*}ol"):
                    collect(nodes, 0)
    text = unicodedata.normalize("NFKC", " ".join(texts)).casefold()
    return re.findall(r"\w+", text), {**metadata, "images": len(images), "spine": spine, "toc": navigation}


def shingles(words):
    return Counter(zip(words, words[1:], words[2:], words[3:]))


def percentage(value):
    return f"{value:.1%}" if value is not None else "—"


def print_details(reports, modes):
    keys = ["python", *modes]

    def metadata_cell(book):
        if "title" not in book:
            return "—"
        values = ["; ".join(book[name]) or "∅" for name in ("title", "creator", "language")]
        return " / ".join(value.replace("|", r"\|").replace("\n", " ") for value in values)

    print("\n### EPUB metadata\n")
    print("| Row | " + " | ".join(keys) + " |")
    print("| --- | " + " | ".join("---" for _ in keys) + " |")
    for number, row in reports.items():
        print("| " + " | ".join([number, *(metadata_cell(row.get(key, {})) for key in keys)]) + " |")
    print("\n### Chapter and TOC differences\n")
    for number, row in reports.items():
        reference = row.get("python", {})
        for mode in modes:
            actual = row.get(mode, {})
            if "toc" not in reference or "toc" not in actual:
                continue
            for metric in ("spine", "toc"):
                if reference[metric] == actual[metric]:
                    continue
                print(f"- **{number} {mode} {metric}** — Python {reference[metric]!r}. Browser {actual[metric]!r}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("/tmp/dala-browser-scratch/round"))
    parser.add_argument("--book", action="append", metavar="EPUB",
                        help="Compare this filename with python.epub, repeat to add paths")
    parser.add_argument("--json", type=Path, help="Save per-row measurements and metadata")
    parser.add_argument("--hn-comments-only", action="store_true", help="Compare HN comment bodies without authors or linked articles")
    parser.add_argument("--details", action="store_true", help="Print per-row metadata and navigation differences")
    args = parser.parse_args()
    modes = [Path(book).stem for book in (args.book or ["extension.epub", "bookmarklet.epub"])]
    files = dict(zip(modes, args.book or ["extension.epub", "bookmarklet.epub"]))
    percentages = {mode: [] for mode in modes}
    reports = {}
    paths = "/".join(["Python", *modes])
    headers = ["Page", f"Words ({paths})", *[f"Coverage / precision ({mode})" for mode in modes],
               f"Images ({paths})", f"Chapters ({paths})", f"TOC entries ({paths})", "Loader"]
    print("| " + " | ".join(headers) + " |")
    print("| " + " | ".join(["---", *(["---:"] * (len(headers) - 2)), "---"]) + " |")
    for folder in sorted(args.root.glob("[0-9][0-9]")):
        if not (folder / "meta.json").exists():
            continue
        meta = json.loads((folder / "meta.json").read_text())
        if args.hn_comments_only and meta["category"] != "HN thread":
            continue
        label = f"[{folder.name} {meta['category']}]({meta['finalUrl']})"
        row = reports[folder.name] = {"capture": meta}
        reference = folder / "python.epub"
        reference_shingles = None
        if reference.is_file():
            words, metrics = read_book(reference, args.hn_comments_only)
            reference_shingles = shingles(words)
            row["python"] = {**metrics, "words": len(words)}
        for mode, filename in files.items():
            path = folder / filename
            stats = folder / f"{mode}-requests.json"
            row[mode] = {"replay": json.loads(stats.read_text())} if stats.is_file() else {}
            if not path.exists():
                continue
            words, metrics = read_book(path, args.hn_comments_only)
            row[mode].update(metrics, words=len(words))
            if reference_shingles is not None:
                observed = shingles(words)
                matches = sum((reference_shingles & observed).values())
                coverage = matches / max(1, sum(reference_shingles.values()))
                precision = matches / max(1, sum(observed.values()))
                row[mode].update(coverage=coverage, precision=precision)
                if meta.get("captureType") != "reddit-api":
                    percentages[mode].append(coverage)

        def joined(metric):
            values = [row.get(key, {}).get(metric, "—") for key in ["python", *modes]]
            return " / ".join(str(len(value)) if isinstance(value, list) else str(value) for value in values)

        scores = [
            f"{percentage(row[mode].get('coverage'))} / {percentage(row[mode].get('precision'))}"
            for mode in modes
        ]
        loader = row.get("bookmarklet", {}).get("replay", {}).get("loader", "—")
        cells = [label, joined("words"), *scores, joined("images"), joined("spine"), joined("toc"), loader]
        print("| " + " | ".join(cells) + " |")
    for mode, values in percentages.items():
        if values:
            print(f"\n{mode} median live text coverage is {median(values):.1%} ({len(values)} pairs).")
    if args.details:
        print_details(reports, modes)
    if args.json:
        args.json.write_text(json.dumps(reports, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
