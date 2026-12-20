import html
import re
import hashlib
import mimetypes
import os
from urllib.parse import urldefrag, urljoin, urlparse
from itertools import islice
from bs4 import BeautifulSoup
from ebooklib import epub
from typing import List, Dict, Optional, Any, Tuple

from .base import BaseDriver, DriverRequirements
from ..models import (
    log, BookData, ConversionContext, Source, Chapter, ImageAsset, IMAGE_DIR_IN_EPUB, sanitize_filename
)
from ..core.image_processor import ForumImageProcessor
from ..core.extractor import ArticleExtractor
from ..core.browser import BrowserRecoveryRequired, detect_browser_challenge
from ..core.session import SourceAccessDenied, fetch_with_retry
from ..utils.llm import LLMHelper

class ForumDriver(BaseDriver):
    requirements = DriverRequirements(
        cross_site=False, cookies=True, headless_browser=False,
    )

    async def prepare_book_data(self, context: ConversionContext, source: Source) -> Optional[BookData]:
        session = context.session
        options = context.options
        base_url = self._normalize_url(source.url)
        log.info(f"Forum Driver processing: {base_url}")

        assets: List[ImageAsset] = []
        page_blocks: List[Tuple[int, List[Dict[str, Any]]]] = []
        title = None

        target_pages = options.page_spec or []
        pages_sequence = list(dict.fromkeys(target_pages))
        max_pages = options.max_pages
        max_posts = options.max_posts

        page = 1
        seen_urls = set()
        browser_pages = self._browser_page_map(source)
        captured_page = self._extract_page_number(source.url) or 1
        page_urls = {}
        pagination_reference = source.url

        # Seed preloaded assets once so they are available for every page
        if source.assets:
            seeded = 0
            for a in source.assets:
                raw = a.get("content")
                if isinstance(raw, str):
                    import base64
                    try:
                        raw = base64.b64decode(raw)
                    except Exception:
                        raw = None
                if not raw:
                    continue
                url_like = a.get("canonical_url") or a.get("original_url") or a.get("viewer_url") or ""
                if not isinstance(url_like, str) or not url_like.startswith("http"):
                    continue
                parsed = urlparse(url_like)
                path_val = parsed.path if parsed else ""
                mime = a.get("media_type") or a.get("content_type") or "image/jpeg"
                fname_base = sanitize_filename(os.path.splitext(os.path.basename(path_val))[0])
                if len(fname_base) < 3:
                    fname_base = f"img_{abs(hash(a.get('original_url') or a.get('viewer_url') or seeded))}"
                ext = os.path.splitext(path_val)[1]
                if not ext or not ext.startswith("."):
                    ext = mimetypes.guess_extension(mime) or ".img"
                fname = f"{IMAGE_DIR_IN_EPUB}/{fname_base}{ext}"
                count = 0
                while any(existing.filename == fname for existing in assets):
                    count += 1
                    fname = f"{IMAGE_DIR_IN_EPUB}/{fname_base}_{count}{ext}"
                uid = f"img_{abs(hash(fname))}"
                alt_urls = []
                viewer = a.get("viewer_url")
                canonical = a.get("canonical_url")
                orig = a.get("original_url")
                for u in (orig, viewer, canonical):
                    if u and isinstance(u, str):
                        alt_urls.append(u)
                        if "?" in u:
                            alt_urls.append(u.split("?", 1)[0])
                assets.append(ImageAsset(uid=uid, filename=fname, media_type=mime, content=raw, original_url=url_like, alt_urls=alt_urls))
                seeded += 1
            log.info(f"Seeded {seeded} preloaded assets into EPUB.")

        while True:
            if target_pages:
                if not pages_sequence:
                    break
                page = pages_sequence.pop(0)
            else:
                if max_pages and page > max_pages:
                    break

            page_url = page_urls.get(page) or self._build_page_url(base_url, page, pagination_reference)
            if page in browser_pages:
                page_info = browser_pages[page]
                html_content = page_info.get("html") or ""
                final_url = page_info.get("url") or page_url
                log.info(f"Using browser-fetched forum HTML for page {page}.")
            elif page == captured_page and source.html:
                html_content = source.html
                final_url = source.url
                log.info("Using pre-fetched forum HTML content.")
            else:
                try:
                    html_content, final_url = await fetch_with_retry(
                        session, page_url, 'text',
                        report_access_denied=options.browser_challenge_action == "user_browser",
                    )
                except SourceAccessDenied as exc:
                    raise BrowserRecoveryRequired(page_url, f"HTTP {exc.status}", "forum", page) from exc
            if not html_content:
                if target_pages:
                    log.warning(f"Page {page} missing.")
                    continue
                else:
                    break
            final_url = final_url or page_url
            if options.browser_challenge_action == "user_browser":
                marker = detect_browser_challenge(html_content)
                if marker:
                    raise BrowserRecoveryRequired(page_url, marker, "forum", page)
            page_key = urldefrag(final_url).url
            if page_key in seen_urls:
                log.info(f"Final URL for page {page} already seen. Stopping to avoid loop: {final_url}")
                break
            seen_urls.add(page_key)

            soup = BeautifulSoup(html_content, 'lxml')
            if not title:
                title = self._extract_title(soup, base_url)

            if source.assets and page == 1:
                log.debug(f"Preloaded assets received: {len(source.assets)}")
                for a in source.assets[:3]:
                    log.debug(f"Asset sample original={a.get('original_url')} viewer={a.get('viewer_url')} canonical={a.get('canonical_url')} type={a.get('content_type')}")

            if not options.no_images:
                base_for_imgs = final_url or base_url
                await ForumImageProcessor.process_images(session, soup, base_for_imgs, assets, preloaded_assets=source.assets, options=options)

            posts = self._extract_posts(soup)
            if posts:
                if max_posts:
                    remaining = max_posts - sum(len(b[1]) for b in page_blocks)
                    if remaining <= 0:
                        break
                    posts = list(islice(posts, remaining))
                page_blocks.append((page, posts))
            if max_posts and sum(len(b[1]) for b in page_blocks) >= max_posts:
                break

            has_next, next_url = self._next_page(soup, page, final_url)
            if next_url:
                next_page = self._extract_page_number(next_url) or page + 1
                page_urls[next_page] = next_url
                pagination_reference = next_url
            if target_pages:
                continue

            next_browser_page = page + 1
            if next_browser_page in browser_pages and (not max_pages or next_browser_page <= max_pages):
                page = next_browser_page
                continue

            if not has_next:
                break
            page += 1

        if not page_blocks:
            log.error("Forum extraction produced no posts.")
            return None

        summary_html = None
        if options.summary:
            log.info("Generating AI summary for Forum Thread...")
            sample_text = []
            count = 0
            for _, posts in page_blocks:
                for p in posts:
                    clean = BeautifulSoup(p.get("html", ""), "html.parser").get_text(separator=" ", strip=True)
                    sample_text.append(f"Post by {p.get('author')}: {clean}")
                    count += 1
                    if count >= 5: break
                if count >= 5: break
            
            if sample_text:
                summary_html = await LLMHelper.generate_summary("\n\n".join(sample_text), options.llm_model, options.llm_api_key, options.llm_provider)

        chapter_html = self._render_thread_html(title or "Forum Thread", source.url, page_blocks, summary_html=summary_html)
        assets, chapter_html = self._dedupe_assets(assets, chapter_html)
        chapter = Chapter(
            title=title or "Forum Thread",
            filename="thread.xhtml",
            content_html=chapter_html,
            uid="forum_thread",
            is_article=True
        )

        page_links = [
            epub.Link(f"thread.xhtml#page_{page_no}", f"Page {page_no}", f"forum_page_{page_no}")
            for page_no, _ in page_blocks
        ]
        toc_links = [(epub.Link("thread.xhtml", "Thread", "forum_thread"), page_links)] if page_links else [
            epub.Link("thread.xhtml", "Thread", "forum_thread")
        ]
        return BookData(
            title=title or "Forum Thread",
            author="Forum",
            uid=f"urn:forum:{abs(hash(base_url))}",
            language="en",
            description=f"Forum thread from {base_url}",
            source_url=source.url,
            chapters=[chapter],
            images=assets,
            toc_structure=toc_links
        )

    def _normalize_url(self, url: str) -> str:
        parsed = urlparse(url)
        path = re.sub(r'/page[-/]\d+/?$', '', parsed.path.rstrip('/'), flags=re.IGNORECASE)
        query_parts = parsed.query.split('&')
        if query_parts[0].startswith('threads/'):
            query_parts[0] = re.sub(r'/page-\d+/?$', '', query_parts[0].rstrip('/'), flags=re.IGNORECASE)
        query = '&'.join(part for part in query_parts if part and not re.fullmatch(r'page=\d+', part, re.IGNORECASE))
        return parsed._replace(path=path, query=query, fragment='').geturl()

    def _build_page_url(self, base_url: str, page: int, reference_url: str = "") -> str:
        if page <= 1:
            return base_url
        parsed = urlparse(base_url)
        path = parsed.path or ""
        query = parsed.query or ""
        reference = urlparse(reference_url)
        if re.search(r'(?:^|&)page=\d+(?:&|$)', reference.query, re.IGNORECASE) or (
            path.endswith('/showthread.php') and query
        ):
            return parsed._replace(query=f"{query}&page={page}" if query else f"page={page}").geturl()
        if query.startswith("threads/"):
            route, separator, params = query.partition("&")
            return parsed._replace(query=f"{route.rstrip('/')}/page-{page}{separator}{params}").geturl()
        separator = "/page/" if re.search(r'/page/\d+/?$', reference.path, re.IGNORECASE) else "/page-"
        return parsed._replace(path=f"{path.rstrip('/')}{separator}{page}").geturl()

    def _browser_page_map(self, source: Source) -> Dict[int, Dict[str, str]]:
        pages: Dict[int, Dict[str, str]] = {}
        for item in source.page_htmls or []:
            if not isinstance(item, dict):
                continue
            html_value = item.get("html")
            if not isinstance(html_value, str) or not html_value.strip():
                continue
            page_value = item.get("page")
            url_value = item.get("url") if isinstance(item.get("url"), str) else ""
            try:
                page_num = self._extract_page_number(url_value) or int(page_value)
            except (TypeError, ValueError):
                page_num = 1
            if page_num < 1 or page_num in pages:
                continue
            pages[page_num] = {"html": html_value, "url": url_value}
        if pages:
            log.info(f"Browser-fetched forum pages available: {sorted(pages.keys())}")
        return pages

    def _extract_title(self, soup, url):
        og = soup.find("meta", attrs={"property": "og:title"})
        if og and og.get("content"):
            return og.get("content")
        if soup.title and soup.title.string:
            return soup.title.string.strip()
        return url

    def _extract_posts(self, soup):
        posts = []
        seen_ids = set()
        containers = soup.select("article.message.message--post, li.message, article.message")
        if not containers:
            containers = soup.find_all(lambda tag: tag.get("class") and any("message" in c for c in tag.get("class")))
        for c in containers:
            pid_raw = c.get("id") or c.get("data-content") or ""
            if pid_raw in ("messageList",):
                continue
            anchor_id = sanitize_filename(pid_raw) if pid_raw else f"post_{len(posts)+1}"
            num_id = None
            try:
                m = re.search(r'(\d+)', pid_raw)
                if m:
                    num_id = m.group(1)
            except Exception:
                pass
            key = anchor_id or num_id
            if key and key in seen_ids:
                continue
            seen_ids.add(key)

            author = None
            author_tag = c.find(lambda t: t.get("class") and any("username" in x or "author" in x for x in t.get("class")))
            if not author and c.has_attr("data-author"):
                author = c.get("data-author")
            if author_tag:
                author = author_tag.get_text(strip=True)
            if author and author.endswith(","):
                author = author.rstrip(",").strip()

            content_tag = c.select_one(".message-body") or c.select_one(".message-content") or c.select_one(".messageContent")
            if not content_tag:
                content_tag = c.find(lambda t: t.get("class") and any("messageContent" in x or "bbWrapper" in x or "content" == x for x in t.get("class")))
            if not content_tag:
                continue
            time_val = None
            time_tag = c.find("time")
            if time_tag:
                time_val = time_tag.get("datetime") or time_tag.get("title") or time_tag.get_text(strip=True)
            posts.append({
                "id": pid_raw or anchor_id,
                "anchor_id": anchor_id,
                "numeric_id": num_id,
                "author": author or "Anonymous",
                "html": str(content_tag),
                "time": time_val
            })
        return posts

    def _extract_page_number(self, href: str) -> Optional[int]:
        parsed = urlparse(href)
        match = re.search(r'(?:^|&)page=(\d+)(?:&|$)', parsed.query, re.IGNORECASE)
        if not match:
            route = parsed.query.split('&', 1)[0] if parsed.query.startswith("threads/") else parsed.path
            match = re.search(r'/page[-/](\d+)/?$', route, re.IGNORECASE)
        return int(match.group(1)) if match else None

    def _next_page(self, soup, current_page: int, current_url: str) -> tuple[bool, Optional[str]]:
        if current_page > 500:
            return False, None
        links = soup.select("link[rel~='next'][href], a[rel~='next'][href], a.pageNav-jump--next[href], a.pageNavSimple-el--next[href]")
        next_labels = {"next", "next >", "next>", str(current_page + 1)}
        links.extend(a for a in soup.select("a[href]") if a.get_text(strip=True).lower() in next_labels)
        current_url = urldefrag(current_url).url
        current_host = urlparse(current_url).netloc
        for link in links:
            href = urldefrag(urljoin(current_url, link["href"])).url
            parsed = urlparse(href)
            if parsed.scheme not in {"http", "https"} or parsed.netloc != current_host:
                continue
            number = self._extract_page_number(href)
            if href != current_url and (number is None or number == current_page + 1):
                return True, href
        for link in soup.select("li.pageNav-page, a.pageNav-page"):
            label = link.get_text(strip=True)
            if label.isdecimal() and int(label) > current_page:
                return True, None
        return False, None

    def _render_thread_html(self, title, url, page_blocks: List[Tuple[int, List[Dict[str, Any]]]], summary_html: Optional[str] = None):
        anchor_map: Dict[str, str] = {}
        for _, posts in page_blocks:
            for p in posts:
                anchor = p.get("anchor_id") or sanitize_filename(p.get("id") or "")
                pid_raw = p.get("id")
                num = p.get("numeric_id")
                if pid_raw:
                    anchor_map[pid_raw] = anchor
                if num:
                    anchor_map[num] = anchor
                    anchor_map[f"post-{num}"] = anchor

        def rewrite_quote_links(html_snippet: str) -> str:
            if not html_snippet:
                return html_snippet
            try:
                soup = BeautifulSoup(html_snippet, 'html.parser')
                links = soup.find_all("a")
                for a in links:
                    cls = " ".join(a.get("class", [])) if a.get("class") else ""
                    target = None
                    if "bbCodeBlock-sourceJump" in cls or "AttributionLink" in cls:
                        sel = a.get("data-content-selector")
                        if sel and isinstance(sel, str):
                            sel = sel.lstrip("#")
                            if sel:
                                target = sel
                        if not target:
                            href = a.get("href")
                            if href:
                                m = re.search(r'id=(\d+)', href)
                                if m:
                                    target = m.group(1)
                                else:
                                    m2 = re.search(r'post-(\d+)', href)
                                    if m2:
                                        target = m2.group(1)
                    if target and target in anchor_map:
                        anchor = anchor_map[target]
                        a['href'] = f"#p_{anchor}"
                        if a.has_attr("data-xf-click"):
                            del a["data-xf-click"]
                        if a.has_attr("data-content-selector"):
                            del a["data-content-selector"]
                return str(soup)
            except Exception as e:
                return html_snippet

        chunks = []
        
        if summary_html:
            chunks.append(f"<div class='ai-summary'><h3>AI Summary</h3>{summary_html}</div><hr/>")

        post_counter = 1
        for page_no, posts in page_blocks:
            chunks.append(f"<div class='page-label' id='page_{page_no}'>Page {page_no}</div>")
            for post in posts:
                anchor_id = post.get("anchor_id") or sanitize_filename(post.get("id") or f"post_{post_counter}")
                pid = anchor_id
                author = html.escape(post.get("author") or "Anonymous")
                when = html.escape(post.get("time") or "")
                chunks.append(f"<div class='forum-post' id='p_{pid}'>")
                chunks.append(f"<div class='forum-post-header'><span class='forum-author'>{author}</span>")
                if when: chunks.append(f"<span class='forum-time'>{when}</span>")
                chunks.append("</div>")
                body_html = rewrite_quote_links(post.get('html',''))
                chunks.append(f"<div class='forum-post-body'>{body_html}</div>")
                chunks.append("</div>")
                post_counter += 1
        body_html = "".join(chunks)
        meta_html = ArticleExtractor.build_meta_block(url, {"sitename": urlparse(url).netloc})
        return ArticleExtractor.build_article_html(title, body_html, meta_html=meta_html)

    def _dedupe_assets(self, assets: List[ImageAsset], html: str) -> Tuple[List[ImageAsset], str]:
        seen: Dict[str, ImageAsset] = {}
        keep: List[ImageAsset] = []
        replace_map: Dict[str, str] = {}

        for a in assets:
            if not a.content:
                keep.append(a)
                continue
            try:
                h = hashlib.sha1(a.content).hexdigest()
            except Exception:
                keep.append(a)
                continue
            if h in seen:
                replace_map[a.filename] = seen[h].filename
            else:
                seen[h] = a
                keep.append(a)

        if replace_map and html:
            for old, new in replace_map.items():
                html = html.replace(old, new)

        return keep, html
