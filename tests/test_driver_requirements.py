import pytest

from dala.core.dispatcher import DriverDispatcher
from dala.models import Source


@pytest.mark.parametrize("url,forum,cross_site,headless", [
    ("https://news.ycombinator.com/item?id=1", False, True, True),
    ("https://www.reddit.com/r/test/comments/abc", False, True, True),
    ("https://test.substack.com/p/example", False, True, True),
    ("https://youtu.be/example", False, True, False),
    ("https://test.wordpress.com/post", False, False, True),
    ("https://example.org/thread", True, False, False),
    ("https://example.org/article", False, True, True),
])
def test_driver_capabilities(url, forum, cross_site, headless):
    needs = DriverDispatcher.get_driver(Source(url=url, is_forum=forum)).requirements
    assert needs.cross_site is cross_site
    assert needs.cookies
    assert needs.headless_browser is headless
