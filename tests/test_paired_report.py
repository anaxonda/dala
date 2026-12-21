import json
from zipfile import ZipFile

from bs4 import BeautifulSoup

from scripts import paired_report
from test_file_diff import write_epub


def write_row(folder, case, paths):
    directory = folder / case
    directory.mkdir(parents=True)
    (directory / "run.json").write_text(json.dumps({
        "url": "https://example.com/article",
        "paths": paths,
        "handoff": "browser",
        "loader": "page",
    }))
    for name, record in paths.items():
        if not record:
            path = directory / f"{name}.epub"
            write_epub(path, updated=name != "master")
            with ZipFile(path, "a") as book:
                book.writestr("figure.svg", '<svg width="8" height="8"/>')
    return directory


def test_paired_report_counts_failures_and_keeps_book_and_diff_links(tmp_path):
    folder = tmp_path / "paired"
    markdown = tmp_path / "docs" / "results.md"
    write_row(folder, "01", {"master": {}, "bookmarklet": {}, "extension": {"error": "Timed out"}})
    write_row(folder, "02", {"master": {}, "bookmarklet": {"error": "Blocked"}, "extension": {"error": "Timed out"}})
    write_row(folder, "03", {"master": {"error": "Blocked"}, "bookmarklet": {}, "extension": {}})

    paired_report.report(folder, markdown)

    summary = markdown.read_text()
    assert "3 of 21 expected pages" in summary
    assert "| Bookmarklet | 2/21 | 1 | 45.0% (9/20) | 90.0% | 1/2 (50.0%) | 1/1 (100.0%) | better 1, worse 2 |" in summary
    assert "| Standalone extension | 1/21 | 0 | 0.0% (0/20)" in summary
    assert "| 04 | Awaiting run |" in summary
    assert "[local review index](../paired/index.html)" in summary
    assert "Handoff · browser" in summary
    index = BeautifulSoup((folder / "index.html").read_text(), "html.parser")
    assert index.select_one('a[href="01/master.epub"]')
    assert index.select_one('a[href="01/bookmarklet.epub"]')
    assert index.select_one('a[href="03/extension.epub"]')
    assert index.select_one('a[href="01/master-bookmarklet.html"]')
    assert not index.select_one('a[href="01/master-extension.html"]')
    diff = BeautifulSoup((folder / "01/master-bookmarklet.html").read_text(), "html.parser")
    assert diff.select_one('a[href="master.epub"]')
    assert diff.select_one('a[href="bookmarklet.epub"]')


def test_paired_report_reuses_cache_and_detects_a_replaced_epub(tmp_path, monkeypatch):
    folder = tmp_path / "paired"
    markdown = tmp_path / "report.md"
    directory = write_row(folder, "01", {"master": {}, "bookmarklet": {}})
    paired_report.report(folder, markdown)
    first = (directory / "paired-summary.json").read_text()

    original = paired_report.compare
    calls = []

    def count_calls(*args):
        calls.append(args)
        return original(*args)

    monkeypatch.setattr(paired_report, "compare", count_calls)
    paired_report.report(folder, markdown)
    assert not calls
    write_epub(directory / "bookmarklet.epub", updated=False)
    paired_report.report(folder, markdown)
    assert len(calls) == 1
    assert (directory / "paired-summary.json").read_text() != first


def test_reading_review_expires_if_either_epub_changes(monkeypatch):
    monkeypatch.setattr(paired_report, "REVIEWS", [{
        "master": "a", "candidates": ["b", "c"],
        "verdict": "better", "reason": "Includes full replies.",
    }])

    def review(a, b):
        return paired_report.reading_review({"sha256": a}, {"sha256": b}, "worse", "TOC changed")

    for candidate in ("b", "c"):
        result, reason = review("a", candidate)
        assert result == "better"
        assert "full replies" in reason and "worse (TOC changed)" in reason
    assert review("a", "d") == review("x", "c") == ("worse", "TOC changed")


def test_unmatched_svg_annotation_checks_each_member(tmp_path):
    path = tmp_path / "reference.epub"
    with ZipFile(path, "w") as book:
        book.writestr("FileCommons-logo.svg", b"<!DOCTYPE html>\n<html>File description</html>")
        book.writestr("drawing.svg", b"<svg/>")
    assert paired_report.mislabeled_html(path, ["FileCommons-logo.svg"])
    assert not paired_report.mislabeled_html(path, ["FileCommons-logo.svg", "drawing.svg"])
    assert not paired_report.mislabeled_html(path, [])
