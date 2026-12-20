from dataclasses import dataclass
from abc import ABC, abstractmethod
from typing import Optional
from ..models import BookData, ConversionContext, Source


@dataclass(frozen=True)
class DriverRequirements:
    """Capabilities used for full extraction, including optional fallbacks.

    Saved inputs can satisfy these needs offline. Cross-site refers to
    additional content requests, excluding embedded media on arbitrary CDNs.
    """

    cross_site: bool
    cookies: bool
    headless_browser: bool


class BaseDriver(ABC):
    requirements: DriverRequirements

    @abstractmethod
    async def prepare_book_data(self, context: ConversionContext, source: Source) -> Optional[BookData]:
        pass
