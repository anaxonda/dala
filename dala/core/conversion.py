"""Extract and assemble a single source's book data."""
from dataclasses import replace
from pathlib import PurePosixPath
from typing import Optional

from ebooklib import epub

from ..models import BookData, Chapter, ConversionContext, Source, log
from .dispatcher import DriverDispatcher
from .image_layout import validate_book_media
from .runtime import report_source_stage


def _dedupe_comment_chapter_identity(book: BookData, chapter: Chapter) -> None:
    filenames = {chap.filename for chap in book.chapters}
    uids = {chap.uid for chap in book.chapters}

    if chapter.filename in filenames:
        path = PurePosixPath(chapter.filename)
        stem = path.stem
        suffix = path.suffix or ".xhtml"
        idx = 2
        while f"{stem}_{idx}{suffix}" in filenames:
            idx += 1
        chapter.filename = f"{stem}_{idx}{suffix}"

    if chapter.uid in uids:
        base = chapter.uid
        idx = 2
        while f"{base}_{idx}" in uids:
            idx += 1
        chapter.uid = f"{base}_{idx}"


def _append_comment_to_toc(book: BookData, chapter: Chapter, title: str) -> None:
    link = epub.Link(chapter.filename, title, chapter.uid)
    article_chapter = next((chap for chap in book.chapters if chap.is_article), None)
    if not article_chapter:
        book.toc_structure.append(link)
        return

    for idx, item in enumerate(book.toc_structure):
        if isinstance(item, tuple):
            parent, children = item
            if getattr(parent, "href", None) == article_chapter.filename:
                if not any(getattr(child, "href", None) == chapter.filename for child in children):
                    children.append(link)
                return
        elif getattr(item, "href", None) == article_chapter.filename:
            book.toc_structure[idx] = (item, [link])
            return

    article_title = article_chapter.toc_title or article_chapter.title or book.title
    book.toc_structure.append((epub.Link(article_chapter.filename, article_title, article_chapter.uid), [link]))


async def _append_hn_comments_if_available(context: ConversionContext, source: Source, book: BookData) -> None:
    if context.options.no_comments or not context.options.hn_comments:
        return
    try:
        from dala.drivers.hn import HackerNewsDriver

        chapter = await HackerNewsDriver.build_comments_chapter_for_url(context, source.url)
    except Exception as exc:
        log.warning(f"HN comment lookup failed for {source.url}: {exc}")
        return
    if not chapter:
        return

    _dedupe_comment_chapter_identity(book, chapter)
    book.chapters.append(chapter)
    _append_comment_to_toc(book, chapter, "HN Comments")
    log.info(f"Added Hacker News comments for {source.url}")


def _mark_book_saved_at(book: BookData, saved_at: str) -> None:
    book.extra_metadata["saved_at"] = saved_at
    has_article = any(chapter.is_article for chapter in book.chapters)
    for chapter in book.chapters:
        if chapter.is_article or not has_article:
            chapter.saved_at = chapter.saved_at or saved_at
            return


async def prepare_source_book(context: ConversionContext, source: Source) -> Optional[BookData]:
    driver = DriverDispatcher.get_driver(source, context.profile)
    book = await driver.prepare_book_data(context, source)
    if book is None and source.is_forum:
        from dala.drivers.forum import ForumDriver
        from dala.drivers.generic import GenericDriver

        if isinstance(driver, ForumDriver):
            log.warning(f"Forum driver found no posts for {source.url}; retrying generic extraction.")
            book = await GenericDriver().prepare_book_data(context, replace(source, is_forum=False))
    if book is None:
        return None
    await report_source_stage("comments")
    await _append_hn_comments_if_available(context, source, book)
    if source.published_date:
        book.extra_metadata["published_date"] = source.published_date
    if source.saved_at:
        _mark_book_saved_at(book, source.saved_at)
    validate_book_media(book, context.options)
    return book
