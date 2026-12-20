import os
import re
import asyncio
import logging
import mimetypes
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Callable, List, Dict, Optional, Any, Tuple
from urllib.parse import parse_qs, unquote, urldefrag, urlparse
from bs4 import BeautifulSoup

from .fetch import FetchTransport

if TYPE_CHECKING:
    from aiohttp import ClientSession

# --- Constants ---
HN_API_BASE_URL = "https://hacker-news.firebaseio.com/v0/"
HN_ITEM_URL_BASE = "https://news.ycombinator.com/item?id="
HN_ALGOLIA_SEARCH_URL = "https://hn.algolia.com/api/v1/search"
REQUEST_TIMEOUT = 45
IMAGE_TIMEOUT = 2
MAX_RETRIES = 5
IMG_MAX_RETRIES = 1
RETRY_DELAY = 2.0
IMG_RETRY_DELAY = 1.5
IMG_MAX_CANDIDATES = 2
IMG_MAX_PER_IMAGE_SEC = 6
IMAGE_DIR_IN_EPUB = "images"
ALLOWED_IMAGE_MIMES = {'image/jpeg', 'image/png', 'image/gif', 'image/webp'}
ARCHIVE_ORG_API_BASE = "https://archive.org/wayback/available"

# Image Optimization Settings
MAX_IMAGE_DIMENSION = 1000
JPEG_QUALITY = 65

# Concurrency Control
GLOBAL_SEMAPHORE = asyncio.Semaphore(5)

# --- Logging ---
_LOGLEVEL = os.getenv("LOGLEVEL", "INFO").upper()
logging.basicConfig(level=getattr(logging, _LOGLEVEL, logging.INFO),
                    format='%(asctime)s - %(levelname)s - %(message)s')
log = logging.getLogger(__name__)

# --- Data Structures ---

@dataclass
class ConversionOptions:
    """Configuration passed from CLI or Server to Drivers."""
    no_article: bool = False
    no_comments: bool = False
    hn_comments: bool = False
    no_images: bool = False
    archive: bool = False
    compact_comments: bool = False
    max_depth: Optional[int] = None
    max_pages: Optional[int] = None
    max_posts: Optional[int] = None
    page_spec: Optional[List[int]] = None
    llm_format: bool = False
    llm_provider: str = "auto"
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    summary: bool = False
    translation_enabled: bool = False
    translation_provider: str = "llm"
    translation_target_lang: Optional[str] = None
    translation_source_lang: str = "auto"
    translation_display: str = "underneath"
    translation_scope: str = "article-captions"
    translation_glossary: Optional[str] = None
    translation_cache: bool = True
    thumbnails: bool = False
    youtube_lang: str = "en"
    youtube_prefer_auto: bool = False
    youtube_timestamps: bool = False
    youtube_max_comments: int = 25
    youtube_comment_sort: str = "top"
    image_preset: str = "balanced"
    image_color: str = "color"
    max_bundle_images: Optional[int] = None
    max_image_bytes_mb: Optional[int] = None
    output_format: str = "epub"
    pdf_preset: str = "document"
    pdf_page_size: str = "letter"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    date_sort: str = "asc"
    date_fallback: str = "auto"
    include_undated: bool = False
    max_discovery_pages: int = 20
    max_discovered_posts: int = 200
    browser_fallback: bool = False
    browser_extension_path: Optional[str] = None
    browser_profile_dir: Optional[str] = None
    browser_executable: Optional[str] = None
    browser_timeout_ms: int = 30000
    browser_wait_until: str = "load"
    browser_settle_ms: int = 1000
    browser_challenge_action: str = "archive"
    source_timeout_seconds: float = 180

    @property
    def date_range_active(self) -> bool:
        return bool(self.start_date or self.end_date)


def normalize_image_preset(value: Optional[str]) -> str:
    preset = (value or "balanced").strip().lower().replace("_", "-")
    if preset == "baseline":
        return "balanced"
    if preset == "optimized":
        return "compact"
    if preset in {"compact", "balanced", "full"}:
        return preset
    return "balanced"


@dataclass
class Source:
    """Represents an input source: URL and optional pre-fetched HTML."""
    url: str
    html: Optional[str] = None
    page_htmls: Optional[List[Dict[str, Any]]] = None
    cookies: Optional[Dict[str, str]] = None
    assets: Optional[List[Dict[str, Any]]] = None
    is_forum: bool = False
    published_date: Optional[str] = None
    saved_at: Optional[str] = None

    def captured_html_for(self, url: str) -> Optional[str]:
        target = urldefrag(url).url
        if target == urldefrag(self.url).url and self.html:
            return self.html
        for page in self.page_htmls or []:
            captured_url = page.get("url")
            if isinstance(captured_url, str) and urldefrag(captured_url).url == target:
                return page.get("html")
        return None

@dataclass
class SiteProfile:
    name: str
    domain_patterns: List[str]
    driver_alias: Optional[str] = None
    content_selector: Optional[str] = None
    remove_selectors: List[str] = field(default_factory=list)
    headers: Dict[str, str] = field(default_factory=dict)
    image_proxy_pattern: Optional[str] = None

@dataclass
class ConversionContext:
    """Context object holding state for the conversion process."""
    session: "FetchTransport | ClientSession | None"
    options: ConversionOptions
    profile: Optional[SiteProfile] = None

    profile_lookup: Optional[Callable[[str], Optional[SiteProfile]]] = None

    def profile_for(self, url: str) -> Optional[SiteProfile]:
        if self.profile_lookup is not None:
            return self.profile_lookup(url)
        from .core.profiles import ProfileManager

        return ProfileManager.get_instance().get_profile(url)

@dataclass
class ImageAsset:
    uid: str
    filename: str
    media_type: str
    content: bytes
    original_url: str
    alt_urls: Optional[List[str]] = None

@dataclass
class Chapter:
    title: str
    filename: str
    content_html: str
    uid: str
    is_article: bool = False
    is_comments: bool = False
    toc_title: Optional[str] = None
    saved_at: Optional[str] = None

@dataclass
class BookData:
    title: str
    author: str
    uid: str
    language: str
    description: str
    source_url: str
    chapters: List[Chapter] = field(default_factory=list)
    images: List[ImageAsset] = field(default_factory=list)
    toc_structure: List[Any] = field(default_factory=list)
    extra_metadata: Dict[str, str] = field(default_factory=dict)
    media_warnings: List[Dict[str, str]] = field(default_factory=list)

# --- Helper Functions ---

def normalize_url_for_matching(url: str) -> str:
    """Create a canonical form for URL matching."""
    if not url or not isinstance(url, str):
        return ""
    try:
        parsed = urlparse(url)
        qs = parse_qs(parsed.query)
        for key in ("url", "src", "original", "image", "img"):
            values = qs.get(key)
            if not values:
                continue
            embedded = unquote(values[0] or "")
            if embedded.startswith(("http://", "https://")):
                return normalize_url_for_matching(embedded)
    except Exception:
        pass
    cleaned = url.replace("https://", "").replace("http://", "")
    if cleaned.startswith("www."):
        cleaned = cleaned[4:]
    cleaned = cleaned.split("?", 1)[0].split("#", 1)[0]
    cleaned = cleaned.rstrip("/")
    return cleaned.lower()

def urls_match(url1: str, url2: str) -> bool:
    """Check if two URLs represent the same resource."""
    if not url1 or not url2:
        return False
    return normalize_url_for_matching(url1) == normalize_url_for_matching(url2)

def sanitize_filename(filename):
    if not filename: return "untitled"
    filename = re.sub(r'[\x00-\x1f]', '', filename)
    sanitized = re.sub(r'[<>:"/\\|?*]', '', filename)
    sanitized = re.sub(r'\s+', '_', sanitized).strip('_')
    return sanitized[:150]

def parse_page_spec(spec: str) -> Optional[List[int]]:
    if not spec: return None
    pages = set()
    for part in spec.split(','):
        part = part.strip()
        if not part: continue
        if '-' in part:
            try:
                start, end = part.split('-')
                start, end = int(start), int(end)
                if start > end: start, end = end, start
                pages.update(range(start, end + 1))
            except: continue
        else:
            try:
                pages.add(int(part))
            except: continue
    if not pages: return None
    return sorted(p for p in pages if p > 0)
