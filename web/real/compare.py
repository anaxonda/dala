"""Compare actual EPUB spine text and embedded resources for the paired corpus."""
import argparse
from collections import Counter
import json
from pathlib import Path
import posixpath
import re
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from bs4 import BeautifulSoup


def read_book(path):
    texts = []
    with ZipFile(path) as book:
        container = ET.fromstring(book.read("META-INF/container.xml"))
        package = container.find(".//{*}rootfile").get("full-path")
        doc = ET.fromstring(book.read(package))
        manifest = {i.get("id"): i for i in doc.findall(".//{*}manifest/{*}item")}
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
            for node in root.select("script,style,nav,.post-meta,.nav-bar"):
                node.decompose()
            for p in root.find_all("p"):
                if p.get_text(strip=True) == "Source" or re.fullmatch(
                    r"\d+ images? (?:was|were) left out of this chapter .*", p.get_text(strip=True)
                ):
                    p.decompose()
            texts.append(root.get_text(" ", strip=True))
    text = unicodedata.normalize("NFKC", " ".join(texts)).casefold()
    return re.findall(r"\w+", text), len(images)


def shingles(words):
    return Counter(zip(words, words[1:], words[2:], words[3:]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("/tmp/dala-browser-scratch/round"))
    parser.add_argument("--book", default="extension.epub")
    args = parser.parse_args()
    print("| URL | Python words | Extension words | Coverage | Precision | Images Python / extension |")
    print("| --- | ---: | ---: | ---: | ---: | ---: |")
    for folder in sorted(args.root.glob("[0-9][0-9]")):
        if not (folder / "meta.json").exists():
            continue
        meta = json.loads((folder / "meta.json").read_text())
        label = f"[{folder.name} {meta['category']}]({meta['finalUrl']})"
        if not (folder / args.book).exists() or not (folder / "python.epub").exists():
            print(f"| {label} | — | — | — | — | — |")
            continue
        ref, py_images = read_book(folder / "python.epub")
        actual, ts_images = read_book(folder / args.book)
        expected, observed = shingles(ref), shingles(actual)
        matches = sum((expected & observed).values())
        coverage = matches / max(1, sum(expected.values()))
        precision = matches / max(1, sum(observed.values()))
        print(f"| {label} | {len(ref)} | {len(actual)} | {coverage:.1%} | {precision:.1%} | {py_images} / {ts_images} |")


if __name__ == "__main__":
    main()
