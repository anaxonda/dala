# Bitextual reader

[Bitextual's published browser bundle](https://anaxonda.github.io/bitextual-epub/lib/bitextual.js)
is pinned to [b79059dff4c3f39a7751b0c3bb3111b8bbcda504](https://github.com/anaxonda/bitextual-epub/commit/b79059dff4c3f39a7751b0c3bb3111b8bbcda504),
the bundle's exported `version`. The SHA-256 of `bitextual.js` is
`cb4e25df3b5eecd48629415f6e2c4d6fcfce3f3485851b721638c74baa15cce4`.
`bitextual.js.LEGAL.txt` is the companion notice from the same published directory.

Dala builds and serves this local copy for the website and both extension
packages. Dala calls `readerHtml` with the saved EPUB. The build uses a tiny
EPUB to obtain the shared reader script, calculates its CSP hash for the site,
and writes the same script to `reader.js` for extension packages. Update the
pin and checksum together when replacing the bundle.
