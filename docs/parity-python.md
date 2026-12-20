# Python CLI and server EPUB comparison

All 14 comparisons passed against `master` (`a975bc462bf00d33d665c0571142cf4b6d29779a`). For each of the seven [recorded driver cases](../tests/fixtures/golden/README.md), the checkout's CLI and `POST /convert` output matched the corresponding output from `master`.

Run from the repository root with the development dependencies installed.

```sh
uv run --locked python scripts/compare_python_epubs.py --reference a975bc462bf00d33d665c0571142cf4b6d29779a
```

The runner exports the reference's Python package and site profiles with `git archive`, then uses the checkout's Python environment for both versions. Each CLI replay calls the installed command's Python entry point with real arguments. Each server replay sends a JSON request to FastAPI through an in-process ASGI client and reads the EPUB from the HTTP response. The replay performs the small local extraction and file operations on the event loop, avoiding worker-thread stalls in the test environment. Network serving and background job routes are outside this comparison.

Cases with captured HTML pass it in the server request or return it through the CLI's `--browser` capture hook. All remaining recorded HTTP responses replay at the `aiohttp` boundary. The runner checks that the drivers consumed all recorded request URLs and made no unrecorded requests. The child process blocks external sockets, DNS lookups, synchronous HTTP requests and child process launches. Live sites, real browser capture, and translation providers are outside this replay.

The comparison checks EPUB member paths and decompressed bytes, including XHTML, CSS, navigation, package metadata and image assets. It ignores ZIP container details and normalizes the generated OPF modification time. Both runs use a fixed source save time and the same Python hash seed. The runner prints the differing member names and exits nonzero if a comparison fails. Temporary files are removed after the run. Pass `--keep-epubs` with a directory to retain the output books.
