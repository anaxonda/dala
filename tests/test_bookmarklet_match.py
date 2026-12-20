from io import BytesIO
from zipfile import ZipFile

from PIL import Image, ImageDraw

from scripts.bookmarklet_match import match, score


def test_matches_reference_filenames_and_responsive_urls():
    assert score(
        "EPUB/images/120px-Edit-clear.svg.webp",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Edit-clear.svg/40px-Edit-clear.svg.png",
    ) > 0
    assert score(
        "EPUB/images/500px-Tablet_of_Uruk_2C_Iraq.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Tablet_of_Uruk,_Iraq.jpg/40px-Tablet_of_Uruk,_Iraq.jpg",
    ) > 0
    assert score(
        "EPUB/images/webb-nebula-1440x1380_1.jpg",
        "https://cdn.arstechnica.net/wp-content/uploads/2022/07/webb-nebula-640x613.jpg",
    ) > 0
    assert score(
        "EPUB/images/https_3A_2F_2Fsubstack-post-media.s3.amazonaws.com_2Fpublic_2Fimages_2F3fdbc53e-3634-4bbe-8e42-5516e06b7ea2_3818x3818.jpg",
        "https://substackcdn.com/image/fetch/f_auto,q_auto/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F3fdbc53e-3634-4bbe-8e42-5516e06b7ea2_3818x3818.jpg",
    ) > 0
    assert score(
        "EPUB/images/image_4f9361fdac.webp",
        "https://blog.cloudflare.com/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW478NR8JDP31XYX9DW80ZN4.jpg&w=128&h=128&f=webp&fit=cover&position=center",
    ) > 0
    assert score("EPUB/images/logo.webp", "https://example.org/logo.png") == 0
    assert score("EPUB/images/150720_a19287.webp", "https://media.newyorker.com/photos/other/150720_a19289.png") == 0


def _png(foreground: str, mask: str, size: int = 64) -> bytes:
    image = Image.new("RGB", (size, size), foreground)
    draw = ImageDraw.Draw(image)
    draw.rectangle((size // 4, size // 8, size // 2, size * 3 // 4), fill=mask)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def _epub(path, assets):
    manifest = "".join(
        f'<item id="img{index}" href="{name}" media-type="image/png"/>'
        for index, name in enumerate(assets)
    )
    with ZipFile(path, "w") as epub:
        epub.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>')
        epub.writestr("book.opf", f"<package><manifest>{manifest}</manifest></package>")
        for name, data in assets.items():
            epub.writestr(name, data)


def test_inventory_uses_observed_bytes_and_omits_ambiguous_names(tmp_path):
    master = tmp_path / "master.epub"
    _epub(master, {
        "author.png": _png("white", "black"),
        "charts.png": _png("black", "white"),
        "nebula.png": _png("red", "blue"),
        "panel.png": _png("yellow", "white"),
    })
    exact = tmp_path / "exact.png"
    exact.write_bytes(_png("white", "black"))
    scaled = tmp_path / "scaled.png"
    scaled.write_bytes(_png("black", "white", 128))
    first = "https://one.example/wp-content/uploads/nebula-640x480.png?quality=90"
    second = "https://one.example/wp-content/uploads/nebula-320x240.png?quality=60"
    candidates = {
        "https://one.example/opaque?id=1": exact,
        "https://one.example/opaque?id=2": scaled,
        first: None,
        second: None,
        "https://one.example/panel.png": None,
        "https://two.example/panel.png": None,
    }
    results = match(master, candidates)
    assert results == [
        {"path": "author.png", "urls": ["https://one.example/opaque?id=1"], "method": "bytes"},
        {"path": "charts.png", "urls": ["https://one.example/opaque?id=2"], "method": "visual"},
        {"path": "nebula.png", "urls": [first, second], "method": "filename"},
        {"path": "panel.png", "urls": [], "method": "unmatched"},
    ]


def test_wikimedia_escaped_punctuation_with_years_and_svg_renditions():
    thumb = "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/"
    assert score("250px-European_Output_of_Books_500_E2_80_931800.png",
                 thumb + "120px-European_Output_of_Books_500%E2%80%931800.png")
    assert score("FileCommons-logo.svg", thumb + "40px-Commons-logo.svg.png")
    assert score("Nanha_2C_Album_ca._1620.jpg", thumb + "250px-Nanha%2C_Album_ca._1620.jpg")
