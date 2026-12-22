# Bitextual reader

[Bitextual's published browser bundle](https://anaxonda.github.io/bitextual-epub/lib/bitextual.js)
is pinned to [6a8592f2231658453e5d0b6027c1669ced03fc21](https://github.com/anaxonda/bitextual-epub/commit/6a8592f2231658453e5d0b6027c1669ced03fc21),
the bundle's exported `version`. The SHA-256 of `bitextual.js` is
`be6be2f483352a778aa835d3c25ecdd33df4c83ac66a63198833c3132fb490f2`.
`bitextual.js.LEGAL.txt` is the companion notice from the same published directory.

Dala builds and serves this local copy for the website and both extension
packages. Dala calls `readerHtml` with the saved EPUB. The build uses a tiny
EPUB to obtain the shared reader script, calculates its CSP hash for the site,
and writes the same script to `reader.js` for extension packages. Update the
pin and checksum together when replacing the bundle.
