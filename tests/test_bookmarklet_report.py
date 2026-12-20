import json

from scripts import bookmarklet_report


def test_report_distinguishes_access_from_final_images_and_unavailable_books(tmp_path, monkeypatch):
    folder = tmp_path / "parity-out" / "bookmarklet"
    for key in ("01", "02"):
        row = folder / key
        row.mkdir(parents=True)
        (row / "master.epub").touch()
    (folder / "01/bookmarklet.epub").touch()
    monkeypatch.setattr(bookmarklet_report, "describe", lambda path: {})
    monkeypatch.setattr(bookmarklet_report, "verdict", lambda *args: ("worse", "1 unmatched image"))
    reference = type("Book", (), {"chapters": [type("Chapter", (), {"lines": ["one two"]})]})
    monkeypatch.setattr(bookmarklet_report, "read_book", lambda path: reference)
    image = dict(path="a.png", url="https://example.org/cover?private=1", category="cors",
                 readable=True, method="filename")
    stats = dict(left_words=8, right_words=9, coverage=.75, left_images=2, right_images=1,
                 images=dict(missing=1))
    (folder / "01/run.json").write_text(json.dumps(dict(stats=stats, images=[
        image, dict(image, path="b.png", category="blocked", readable=False)])))
    (folder / "02/run.json").write_text(json.dumps(dict(error="timeout", images=[])))
    bookmarklet_report.report(tmp_path)
    summary = (tmp_path / "docs/bookmarklet-results.md").read_text()
    assert "75.0% (6/8" in summary
    assert "60.0% of reference words (6/10)" in summary
    assert "read 1/2" in summary
    assert "worse — no bookmarklet EPUB" in summary
    assert "private" not in (folder / "01/index.html").read_text()
