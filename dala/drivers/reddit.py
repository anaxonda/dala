import html
import json
import re
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse
from bs4 import BeautifulSoup
from ebooklib import epub
from pygments.formatters import HtmlFormatter
from typing import List, Dict, Optional, Any

from .base import BaseDriver, DriverRequirements
from ..core.browser import BrowserRecoveryRequired
from ..models import (
    log, BookData, ConversionContext, Source, Chapter
)
from ..core.extractor import ArticleExtractor
from ..core.image_processor import ImageProcessor
from ..core.session import SourceAccessDenied, fetch_with_retry
from ..utils.llm import LLMHelper
from ..utils.formatting import _enrich_comment_tree, format_comment_html

class RedditDriver(BaseDriver):
    requirements = DriverRequirements(
        cross_site=True, cookies=True, headless_browser=True,
    )

    @staticmethod
    def is_post_host(host: str) -> bool:
        return host in {"reddit.com", "redd.it"} or host.endswith(".reddit.com")

    async def prepare_book_data(self, context: ConversionContext, source: Source) -> Optional[BookData]:
        session = context.session
        options = context.options
        post_url = source.url
        if re.fullmatch(r"/(?:(?:r|user)/[^/]+/)?s/[^/]+/?", urlparse(post_url).path):
            headers, post_url = await fetch_with_retry(session, post_url, "headers")
            parsed = urlparse(post_url)
            if headers is None or not self.is_post_host(parsed.hostname or "") or not re.match(
                r"/(?:(?:r|user)/[^/]+/)?comments/[^/]+", parsed.path
            ):
                log.error(f"Could not resolve Reddit share link: {source.url}")
                return None

        api_url = self._build_api_url(post_url)
        browser_url = self._browser_capture_url(post_url)
        log.info(f"Reddit Driver processing: {api_url}")

        denied = None
        try:
            payload, _ = await fetch_with_retry(
                session, api_url, "json", non_retry_statuses={401, 403},
                report_access_denied=options.browser_challenge_action == "user_browser",
            )
        except SourceAccessDenied as exc:
            denied = exc
            payload = None
        post_listing = payload[0].get("data", {}).get("children", []) if isinstance(payload, list) and len(payload) >= 2 else []
        if post_listing:
            post_data = post_listing[0].get("data", {})
            comments_listing = payload[1].get("data", {}).get("children", [])
        else:
            capture_options = {
                "include_article": not options.no_article,
                "include_comments": not options.no_comments and options.max_depth != 0,
            }
            post_data, comments_listing = self.parse_usable_capture(
                source.html, post_url, **capture_options,
            )
            if not post_data and browser_url != source.url:
                post_data, comments_listing = self.parse_usable_capture(
                    source.captured_html_for(browser_url), browser_url, **capture_options,
                )
            if not post_data and source.html:
                log.warning("Captured Reddit page for %s had no readable thread (%d chars)", source.url, len(source.html))
            if post_data:
                log.info("Using captured Reddit thread data for %s", source.url)
            elif denied:
                raise BrowserRecoveryRequired(browser_url, f"Reddit JSON HTTP {denied.status}", "reddit") from denied
            else:
                log.error("Could not read Reddit thread JSON or captured HTML for %s", source.url)
                return None

        # Handle crossposts: if it's a crosspost, use the original post's data
        if post_data.get("crosspost_parent_list"):
            log.info(f"Detected crosspost for {source.url}. Using original post data.")
            # Reddit API returns a list of crosspost parents, usually just one
            post_data = post_data["crosspost_parent_list"][0]

        post_id = post_data.get("id") or abs(hash(source.url))
        title = post_data.get("title") or "Reddit Thread"
        author = f"u/{post_data.get('author')}" if post_data.get("author") else "Reddit"
        subreddit = post_data.get("subreddit")

        chapters, assets = [], []
        art_chap = None

        if not options.no_article:
            selftext_html = post_data.get("selftext_html")
            link_url = self._content_url(post_data.get("url"), post_url)
            video_url = post_data.get("video_url")
            if not video_url and link_url and urlparse(link_url).hostname == "v.redd.it":
                video_url = link_url
            preview_image = post_data.get("preview_image")
            article_html = ""
            chapter_title = title
            is_image_link = link_url and re.search(r'\.(jpe?g|png|webp|gif)(\?|$)', link_url, re.IGNORECASE)
            summary_html = None

            if selftext_html:
                decoded = html.unescape(selftext_html)
                soup = BeautifulSoup(decoded, 'html.parser')
                
                if options.summary:
                    log.info("Generating AI summary for Reddit Selftext...")
                    summary_html = await LLMHelper.generate_summary(soup.get_text(separator=" ", strip=True), options.llm_model, options.llm_api_key, options.llm_provider)

                if not options.no_images:
                    await ImageProcessor.process_images(session, soup, source.url, assets, options=options)
                article_html = soup.prettify()
                if summary_html:
                    article_html = f"<div class='ai-summary'><h3>AI Summary</h3>{summary_html}</div><hr/>{article_html}"

            elif is_image_link:
                img_html = f"""<div class="img-block"><img class="epub-image" src="{link_url}" alt="{title}"/></div>"""
                soup = BeautifulSoup(img_html, 'html.parser')
                if not options.no_images:
                    await ImageProcessor.process_images(session, soup, link_url, assets, options=options)
                article_html = soup.prettify()
                context_html = f"<p><strong>Reddit Link:</strong> <a href=\"{source.url}\">{source.url}</a></p>"
                meta_html = ArticleExtractor.build_meta_block(link_url, {"author": None, "date": None, "sitename": urlparse(link_url).netloc}, context=context_html)
                article_html = f"{meta_html}<hr/>{article_html}"
            elif video_url or preview_image:
                if preview_image and not options.no_images:
                    soup = BeautifulSoup("", "html.parser")
                    soup.append(soup.new_tag("img", src=preview_image, alt=title))
                    await ImageProcessor.process_images(session, soup, source.url, assets, options=options)
                    article_html = str(soup)
                target = video_url or link_url or source.url
                label = "Open Reddit video" if video_url else "Open Reddit media"
                article_html += f'<p><a href="{html.escape(target, quote=True)}">{label}</a></p>'
            elif link_url and not self.is_post_host(urlparse(link_url).hostname or ""):
                browser_options = ArticleExtractor.browser_options_from_conversion_options(options)
                art_data = await ArticleExtractor.get_article_content(
                    session,
                    link_url,
                    force_archive=options.archive,
                    raw_html=source.captured_html_for(link_url),
                    profile=context.profile,
                    browser_options=browser_options,
                    include_pdf_images=not options.no_images,
                    pdf_image_options=options,
                )
                if art_data['success']:
                    chapter_title = art_data.get('title') or chapter_title
                    soup = BeautifulSoup(art_data['html'], 'html.parser')
                    body = soup.body if soup.body else soup
                    
                    if options.summary:
                        log.info("Generating AI summary for Reddit Link...")
                        summary_html = await LLMHelper.generate_summary(body.get_text(separator=" ", strip=True), options.llm_model, options.llm_api_key, options.llm_provider)

                    if not options.no_images:
                        if art_data.get('input_format') == 'pdf':
                            assets.extend(art_data.get('images') or [])
                        else:
                            base = art_data.get('archive_url') if art_data.get('was_archived') else link_url
                            await ImageProcessor.process_images(session, body, base, assets, options=options)
                    article_html = body.prettify()
                    context_html = f"<p><strong>Reddit Link:</strong> <a href=\"{source.url}\">{source.url}</a></p>"
                    meta_html = ArticleExtractor.build_meta_block(link_url, art_data, context=context_html, summary_html=summary_html)
                    article_html = f"{meta_html}<hr/>{article_html}"
                else:
                    article_html = f"<p>Original link: <a href=\"{link_url}\">{link_url}</a></p>"
            elif link_url:
                safe_link = html.escape(link_url, quote=True)
                article_html = f'<p><a href="{safe_link}">Open Reddit post media</a></p>'

            if article_html:
                final_art_html = ArticleExtractor.build_article_html(chapter_title, article_html)
                art_chap = Chapter(title=chapter_title, filename="article.xhtml", content_html=final_art_html, uid=f"reddit_art_{post_id}", is_article=True)
                chapters.append(art_chap)

        com_chap = None
        if not options.no_comments:
            normalized = self._normalize_comments(comments_listing, options.max_depth)
            enriched_roots = _enrich_comment_tree(normalized)

            fmt = HtmlFormatter(style='default', cssclass='codehilite', noclasses=False)
            chunks = []
            for comment in enriched_roots:
                chunks.append("<div class='thread-container'>")
                chunks.append(format_comment_html(comment, fmt))
                chunks.append("</div>")
            comments_html = "".join(chunks)

            if comments_html and not options.no_images:
                try:
                    com_soup = BeautifulSoup(comments_html, 'html.parser')
                    for a in com_soup.find_all('a'):
                        href = a.get('href')
                        if href and re.search(r'\.(jpe?g|png|webp|gif)(\?|$)', href, re.IGNORECASE):
                            # Skip non-file wiki pages masquerading with extensions
                            if "://commons.wikimedia.org/wiki/" in href:
                                continue
                            img = com_soup.new_tag('img', src=href, alt=a.get_text(strip=True) or "Image")
                            a.replace_with(img)
                    await ImageProcessor.process_images(session, com_soup, source.url, assets, options=options)
                    comments_html = com_soup.prettify()
                except Exception as e:
                    log.debug(f"Reddit comment image embed failed: {e}")

            if comments_html:
                full_com_html = ArticleExtractor.build_article_html("Reddit Comments", comments_html)
                com_chap = Chapter(title="Reddit Comments", filename="comments.xhtml", content_html=full_com_html, uid=f"reddit_com_{post_id}", is_comments=True)
                chapters.append(com_chap)

        toc_links = []
        if art_chap: toc_links.append(epub.Link(art_chap.filename, "Post", art_chap.uid))
        if art_chap and com_chap:
            toc_links = [(epub.Link(art_chap.filename, "Post", art_chap.uid), [epub.Link(com_chap.filename, "Reddit Comments", com_chap.uid)])]
        elif art_chap:
            toc_links = [epub.Link(art_chap.filename, "Post", art_chap.uid)]
        elif com_chap:
            toc_links = [epub.Link(com_chap.filename, "Reddit Comments", com_chap.uid)]

        desc = f"Reddit thread r/{subreddit}" if subreddit else "Reddit thread"
        if not chapters:
            log.warning("Reddit source has no requested post content or readable comments: %s", source.url)
            return None
        return BookData(title=title, author=author, uid=f"urn:reddit:{post_id}", language='en', description=desc, source_url=source.url, chapters=chapters, images=assets, toc_structure=toc_links)

    @classmethod
    def parse_usable_capture(
        cls, raw_html: Optional[str], url: str, *, include_article: bool = True, include_comments: bool = True,
    ) -> tuple[dict, list]:
        post, comments = cls._parse_captured_thread(raw_html, url)
        has_article = any(post.get(field) for field in ("selftext_html", "url", "video_url", "preview_image"))
        if (include_article and has_article) or (include_comments and comments):
            return post, comments
        return {}, []

    @staticmethod
    def _browser_capture_url(url: str) -> str:
        parsed = urlparse(url)
        if parsed.hostname == "old.reddit.com" and re.search(r"/comments/[^/]+", parsed.path):
            return parsed._replace(scheme="https", netloc="www.reddit.com", fragment="").geturl()
        return url

    @staticmethod
    def _content_url(value: Optional[str], post_url: str) -> Optional[str]:
        if not value:
            return None
        try:
            resolved = urljoin(post_url, value.strip())
            target = urlparse(resolved)
        except ValueError:
            return None
        thread = urlparse(post_url)
        if target.scheme not in {"https", "http"} or not target.hostname:
            return None
        if target.hostname == thread.hostname and target.path.rstrip("/") == thread.path.rstrip("/"):
            return None
        if RedditDriver.is_post_host(target.hostname) and RedditDriver.is_post_host(thread.hostname):
            match = r"/comments/([^/]+)"
            target_id = re.search(match, target.path)
            thread_id = re.search(match, thread.path)
            if target_id and thread_id and target_id[1] == thread_id[1]:
                return None
        return resolved

    @staticmethod
    def _parse_listing_json(raw: str) -> Optional[tuple[dict, list]]:
        """Parse a thread .json body fetched by the extension with the user's session."""
        text = raw.lstrip()
        if not text.startswith("["):
            return None
        try:
            payload = json.loads(text)
        except ValueError:
            return None
        if not isinstance(payload, list) or len(payload) < 2:
            return {}, []
        try:
            posts = payload[0].get("data", {}).get("children", [])
            comments = payload[1].get("data", {}).get("children", [])
        except AttributeError:
            return {}, []
        post = posts[0].get("data", {}) if posts and isinstance(posts[0], dict) else {}
        if not isinstance(post, dict) or not post.get("title"):
            return {}, []
        return post, comments if isinstance(comments, list) else []

    @classmethod
    def _parse_captured_thread(cls, raw_html: Optional[str], post_url: str) -> tuple[dict, list]:
        if not raw_html:
            return {}, []
        listing = cls._parse_listing_json(raw_html)
        if listing is not None:
            return listing
        soup = BeautifulSoup(raw_html, "html.parser")
        for node in soup.select("script, style, template, iframe, object, embed, form"):
            node.decompose()
        for node in soup.find_all(True):
            for attr, value in list(node.attrs.items()):
                if attr.startswith("on") or (
                    attr in {"href", "src", "xlink:href"}
                    and isinstance(value, str)
                    and re.match(r"\s*(?:javascript|vbscript|data):", value, re.IGNORECASE)
                ):
                    del node[attr]

        post = soup.select_one("shreddit-post, .sitetable > .thing.link")
        if not post:
            return {}, []
        modern = post.name == "shreddit-post"
        title_node = post.select_one("h1, a.title")
        title = post.get("post-title") or (title_node.get_text(" ", strip=True) if title_node else "")
        if not title:
            return {}, []
        author = post.get("author") or post.get("data-author")
        body = post.select_one('[slot="text-body"], .usertext-body .md')
        title_link = post.select_one("a.title[href], a[slot='title'][href]")
        url = next(filter(None, (
            cls._content_url(value, post_url) for value in
            (post.get("content-href"), post.get("data-url"), title_link.get("href") if title_link else None)
        )), None)
        media = post
        expando = post.select_one(".expando[data-cachedhtml]")
        if expando and expando.get("data-cachedhtml"):
            media = BeautifulSoup(expando["data-cachedhtml"], "html.parser")
        player = media.select_one("video, shreddit-player, reddit-video-player")
        video_url = None
        preview_image = None
        if player:
            file = player.select_one("source[src]")
            video_url = cls._content_url(player.get("src") or (file.get("src") if file else None), post_url)
            preview_image = cls._content_url(player.get("poster") or player.get("preview"), post_url)
        if player and not preview_image:
            thumbnail = media.select_one("img.preview[src], a.thumbnail > img[src]")
            preview_image = cls._content_url(thumbnail.get("src") if thumbnail else None, post_url)
        if not url:
            photo = media.select_one("img.preview[src], img[slot='post-media'][src], faceplate-img[slot='post-media'][src]")
            url = cls._content_url(photo.get("src") if photo else None, post_url)

        has_body = body and (body.get_text(strip=True) or body.select_one("img[src]"))
        post_data = {
            "id": (post.get("data-fullname") or post.get("id") or "").removeprefix("thing_").removeprefix("t3_"),
            "title": title,
            "author": author,
            "subreddit": post.get("subreddit-name") or post.get("data-subreddit"),
            "selftext_html": html.escape(body.decode_contents()) if has_body else None,
            "url": url,
            "video_url": video_url,
            "preview_image": preview_image,
        }

        comments = []
        by_node = {}
        selector = "shreddit-comment" if modern else ".commentarea .thing.comment"
        for node in soup.select(selector):
            if modern:
                body = node.select_one('[slot="comment"]')
                if body and body.find_parent("shreddit-comment") is not node:
                    body = None
                parent = node.find_parent("shreddit-comment")
            else:
                entry = node.find(class_="entry", recursive=False)
                body = entry.select_one(".usertext-body .md") if entry else None
                parent = node.find_parent(class_="comment")
            # Hidden or deleted comment shells can still have readable replies.
            siblings = by_node.get(id(parent), comments)
            if not body or not body.get_text(strip=True):
                by_node[id(node)] = siblings
                continue
            replies = []
            siblings.append({"kind": "t1", "data": {
                "id": (node.get("thingid") or node.get("data-fullname") or "").removeprefix("t1_"),
                "author": node.get("author") or node.get("data-author"),
                "body_html": html.escape(body.decode_contents()),
                "replies": {"data": {"children": replies}},
            }})
            by_node[id(node)] = replies
        return post_data, comments

    def _build_api_url(self, url: str) -> str:
        parsed = urlparse(url)
        path = parsed.path.rstrip("/")
        if parsed.hostname == "redd.it":
            parsed = parsed._replace(scheme="https", netloc="www.reddit.com")
            path = f"/comments{path}"
        elif re.fullmatch(r"/gallery/[^/]+", path):
            path = path.replace("/gallery/", "/comments/", 1)
        params = [(key, value) for key, value in parse_qsl(parsed.query, keep_blank_values=True) if key != "raw_json"]
        params.append(("raw_json", "1"))
        return parsed._replace(path=path.removesuffix(".json") + ".json", query=urlencode(params), fragment="").geturl()

    def _normalize_comments(self, children, max_depth, depth=0):
        if not children: return []
        results = []
        for child in children:
            if child.get("kind") != "t1": continue
            data = child.get("data", {})
            if max_depth is not None and depth >= max_depth: continue

            body_html = data.get("body_html") or ""
            text = html.unescape(body_html) if body_html else "<p>[deleted]</p>"
            author = data.get("author")
            timestamp = data.get("created_utc") or 0
            comment_id = data.get('id') or f"c_{abs(hash(text))}"

            norm = {
                'id': str(comment_id),
                'by': f"u/{author}" if author else "[deleted]",
                'text': text,
                'time': timestamp,
                'children_data': []
            }
            replies = data.get("replies")
            if isinstance(replies, dict):
                rep_children = replies.get("data", {}).get("children", [])
                norm['children_data'] = self._normalize_comments(rep_children, max_depth, depth + 1)
            results.append(norm)
        return results
