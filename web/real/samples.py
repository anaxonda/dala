"""Prepare five sets of recorded EPUBs and render their opening pages with MuPDF."""
import argparse
from pathlib import Path
from shutil import copyfile

import pymupdf


def render(book, target):
    with pymupdf.open(book) as doc:
        doc.layout(width=520, height=690, fontsize=14)
        toc = doc.get_toc()
        # Python includes its navigation document in the spine. Open the
        # first actual chapter, as a reader following the contents would.
        for number, (_, _, page) in enumerate(toc[:2], 1):
            if page < 1:
                raise ValueError(f"Unresolved TOC in {book}")
            doc[page - 1].get_pixmap().save(target / f"{book.stem}-chapter{number}.png")
        if not toc:
            raise ValueError(f"No navigation in {book}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", type=Path, required=True, help="Directory of server outputs")
    parser.add_argument("--browser", type=Path, required=True, help="Directory of browser downloads")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--extra", type=Path, nargs="*", default=[])
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for case in ("generic", "forum", "hn", "substack", "youtube"):
        for engine in ("python", "extension", "bookmarklet"):
            name = f"{case}-{engine}.epub"
            source = args.python / f"{case}.epub" if engine == "python" else args.browser / name
            target = args.out / name
            copyfile(source, target)
            render(target, args.out)
    for book in args.extra:
        render(book, args.out)


if __name__ == "__main__":
    main()
