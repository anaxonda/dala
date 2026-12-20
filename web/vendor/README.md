# Bitextual reader

[Bitextual's published browser bundle](https://anaxonda.github.io/bitextual-epub/lib/bitextual.js)
is pinned to [7d80538bc0724888e7c993b122611ddf297508cb](https://github.com/anaxonda/bitextual-epub/commit/7d80538bc0724888e7c993b122611ddf297508cb),
the bundle's exported `version`. The SHA-256 of `bitextual.js` is
`59f56f36b2599d8082732653aeef5edee78d10785c5b03ea86b6c3eed74d5039`.
`bitextual.js.LEGAL.txt` is the companion notice from the same published directory.

Dala builds and serves this local copy for the website and both extension
packages. Dala calls `readerHtml` with the saved EPUB. The build uses a tiny
EPUB to obtain the shared reader script, calculates its CSP hash for the site,
and writes the same script to `reader.js` for extension packages. Update the
pin and checksum together when replacing the bundle.
