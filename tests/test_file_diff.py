from hashlib import sha256
from zipfile import ZIP_DEFLATED, ZipFile

from bs4 import BeautifulSoup

from scripts.file_diff import compare, diff_rows


def write_epub(path, *, updated):
    label = "Changed label" if updated else "Original label"
    date = "2026-12-20" if updated else "2026-12-19"
    color = "green" if updated else "red"
    chapter = "draft is complete" if updated else "draft is older"
    path_prefix = "book" if updated else "EPUB"
    with ZipFile(path, "w", ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/epub+zip")
        archive.writestr(
            "META-INF/container.xml",
            f'<container><rootfiles><rootfile full-path="{path_prefix}/book.opf"/></rootfiles></container>',
        )
        archive.writestr(
            f"{path_prefix}/book.opf",
            f'''<package xmlns:dc="http://purl.org/dc/elements/1.1/">
            <metadata><dc:title>Collected &amp; Sorted</dc:title>
            <dc:identifier id="book-id">edition-{date}</dc:identifier>
            <dc:date>{date}</dc:date>
            <meta refines="#book-id" property="identifier-type">catalog</meta></metadata>
            <manifest><item id="main" href="chapter.xhtml" media-type="application/xhtml+xml"/>
            <item id="later" href="appendix.xhtml" media-type="application/xhtml+xml"/>
            <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
            <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
            <item id="style" href="book.css" media-type="text/css"/></manifest>
            <spine toc="ncx"><itemref idref="main"/><itemref idref="later" linear="no"/></spine>
            </package>''',
        )
        archive.writestr(
            f"{path_prefix}/chapter.xhtml",
            f'''<html><head><title>Main</title><style>em {{color: {color}}}</style></head>
            <body><p style="color: {color}">The <em>{chapter}</em> &lt;limit&gt;.</p>
            <p>Last chapter paragraph.</p></body></html>''',
        )
        archive.writestr(
            f"{path_prefix}/appendix.xhtml",
            "<html><head><title>Appendix</title></head><body><p>Appendix ending.</p></body></html>",
        )
        archive.writestr(
            f"{path_prefix}/nav.xhtml",
            f'''<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol><li><a href="chapter.xhtml">{label}</a>
            <ol><li><a href="appendix.xhtml#end">Appendix</a></li></ol></li></ol></nav>''',
        )
        archive.writestr(
            f"{path_prefix}/toc.ncx",
            f'''<ncx><navMap><navPoint playOrder="1"><navLabel><text>{label}</text></navLabel>
            <content src="chapter.xhtml"/></navPoint></navMap></ncx>''',
        )
        archive.writestr(f"{path_prefix}/book.css", f"body {{color: {color};}}")
        archive.writestr("other.bin", b"second" if updated else b"first")


def test_compare_reads_epub_files(tmp_path):
    left, right, report = (tmp_path / name for name in ("base.epub", "updated.epub", "report.html"))
    write_epub(left, updated=False)
    write_epub(right, updated=True)

    result = compare(left, right, report)

    assert result["left_title"] == result["right_title"] == "Collected & Sorted"
    assert result["left_chapters"] == result["right_chapters"] == 2
    assert result["left_words"] == result["right_words"] == 10
    assert result["coverage"] == 0.9
    assert "Package metadata changed" in result["changes"]
    assert result["left_images"] == result["right_images"] == 0
    page = BeautifulSoup(report.read_text(encoding="utf-8"), "html.parser")
    assert page.select_one("#chapters .diff del").get_text() == "older"
    assert page.select_one("#chapters .diff ins").get_text() == "complete"
    assert "<limit>" in page.select_one("#chapters").get_text()
    assert "Appendix ending." in page.select_one("#chapters").get_text()
    package = page.select_one("#package").get_text()
    assert "edition-2026-12-19" in package and "edition-2026-12-20" in package
    assert 'idref="later" linear="no"' in package
    nav = page.select_one("#navigation").get_text()
    assert "1.1  Appendix → appendix.xhtml#end" in nav
    assert "Original label" in nav and "Changed label" in nav
    assert "playOrder 1" in nav
    styles = page.select_one("#styles").get_text()
    assert "body {color: green;}" in styles
    assert "em {color: red}" in styles
    assert 'p  style="color: green"' in styles
    inventory = page.select_one("#members").get_text()
    assert "other.binChanged" in inventory
    assert sha256(b"first").hexdigest() in inventory
    assert sha256(b"second").hexdigest() in inventory
    assert "EPUB/chapter.xhtmlMissing" in inventory
    assert "book/chapter.xhtmlAdded" in inventory


def test_repetitive_diff_preserves_every_line():
    old = ["line"] * 1000 + ["old ending"]
    new = ["line"] * 500 + ["replacement"] + ["line"] * 500 + ["new ending"]

    page = BeautifulSoup(diff_rows(old, new), "html.parser")

    for index, source in enumerate((old, new), start=1):
        cells = page.select(f".diff-row > div:nth-child({index})")
        assert [cell.get_text() for cell in cells if cell.get_text()] == source


def test_interleaved_changes_in_long_chapter():
    left = [f"Paragraph {index} contains baseline text." for index in range(2400)]
    right = [
        line.replace("baseline", "updated") if index % 6 == 0 else line
        for index, line in enumerate(left)
    ]

    html = diff_rows(left, right)

    assert html.count("<ins>updated</ins>") == 400
    assert html.count("Paragraph 2399 contains baseline text.") == 2


def test_publish_case_removes_stale_books_after_failed_retry(tmp_path):
    from scripts.parity_files import publish_case

    fresh, old = tmp_path / "staging", tmp_path / "case"
    fresh.mkdir()
    old.mkdir()
    (fresh / "run.json").write_text("new run")
    (old / "run.json").write_text("old run")
    (old / "cli.epub").write_bytes(b"old")
    (old / "master.epub").write_bytes(b"stale")
    (fresh / "cli.epub").write_bytes(b"fresh")
    publish_case(fresh, old)
    assert (old / "run.json").read_text() == "new run"
    assert (old / "cli.epub").read_bytes() == b"fresh"
    assert not (old / "master.epub").exists()
