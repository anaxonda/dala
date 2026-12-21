# PDF input parity

The reference is the master Dala server at `a975bc462bf00d33d665c0571142cf4b6d29779a`. It fetched each original public URL and returned a finished EPUB from `/jobs/{id}/download`. The browser run passed the separately downloaded PDF bytes and the original URL to `dala.fromPdf`, then passed its capture to `dala.makeEpub` in headless Chromium. Both runs disabled images. Chromium loaded the bundle and PDF.js worker from loopback.

[Open the comparison index](../parity-out/pdf-input/index.html) for the source PDFs, EPUBs, side-by-side text, navigation, package metadata, exact ZIP inventory, and UTC timestamps. The artifacts are generated locally and ignored by Git. The browser bundle SHA-256 and source PDF SHA-256 are recorded per case in `run.json`. The server fetched its own copy of each PDF, so the recorded input digest applies to the browser copy.

| Case | Source | PDF pages | Layout checked |
| --- | --- | ---: | --- |
| 01 | [Fun Facts About the Moon](https://nightsky.jpl.nasa.gov/media/documents/attachments/Fun_Facts_About_the_Moon.pdf) | 2 | Short single-column handout with a row of diagrams and a longer second page |
| 02 | [Observation of Gravitational Waves from a Binary Black Hole Merger](https://dcc-llo.ligo.org/public/0122/P150914/014/LIGO-P150914_Detection_of_GW150914.pdf) | 16 | Two-column journal article with a full-width abstract, figures, equations, and references |
| 03 | [NASA’s Readiness for the Artemis II Crewed Mission to Lunar Orbit](https://oig.nasa.gov/wp-content/uploads/2024/05/ig-24-011.pdf) | 43 | Audit report with a contents page, native outlines, text wrapping around callouts, and numbered footnotes |
| 04 | [Moon lithograph](https://science.nasa.gov/wp-content/uploads/2024/01/62217main-moon-lithograph.pdf) | 2 | Image-led first page and a dense second page with parallel text and a facts table |
| 05 | [The Moon’s phases in Oreos](https://spaceplace.nasa.gov/review/oreo-moon/oreo-moon.pdf) | 2 | Illustrated handout and activity sheet with mixed reading order and small labels |

The LIGO paper is by B. P. Abbott et al. (LIGO Scientific Collaboration and Virgo Collaboration), *Physical Review Letters* **116**, 061102 (2016), DOI [10.1103/PhysRevLett.116.061102](https://doi.org/10.1103/PhysRevLett.116.061102), CC BY 3.0.

## Results

The final browser rerun used `39ddab57778a41ead7f3fa73549a1698a16ac6b1`. All five pairs produced EPUB archives with well-formed XHTML. The median was 98.9%. Cases 01 and 05 graded same. Cases 02 and 04 graded worse on words, and 03 graded worse on contents structure. The final chapter link check found no unresolved internal targets. The word coverage column counts case-insensitive occurrences retained from the master reading text, including generated source metadata. Reading order and links were inspected separately.

| Case | Master words | Browser words | Master word coverage | Chapters, master → browser |
| --- | ---: | ---: | ---: | ---: |
| [01 · Moon facts](../parity-out/pdf-input/01/diff.html) | 1,384 | 1,385 | 99.9% | 1 → 1 |
| [02 · LIGO paper](../parity-out/pdf-input/02/diff.html) | 12,846 | 13,326 | 97.2% | 1 → 1 |
| [03 · Artemis II audit](../parity-out/pdf-input/03/diff.html) | 16,824 | 16,927 | 98.9% | 1 → 3 |
| [04 · Moon lithograph](../parity-out/pdf-input/04/diff.html) | 917 | 1,081 | 96.1% | 1 → 5 |
| [05 · Oreo moons](../parity-out/pdf-input/05/diff.html) | 298 | 299 | 99.3% | 1 → 1 |

- The Moon facts and Oreo moons had near-total text agreement. Much of the measured difference comes from generated source and save-time labels. The illustrations and the worksheet's visual layout were outside the text-only comparison.
- The final browser run keeps dense citations and affiliations in place after an earlier build incorrectly moved them into footnotes. The LIGO EPUB opens with the full-width abstract and continues into the introduction. Equation glyphs and tightly spaced author affiliations remain fragmented. The browser excludes repeated journal header words that appear throughout the master EPUB. An earlier browser build emitted PDF character codes U+0014 and U+0015 in chapter XHTML. The final browser EPUB passed XML validation after the invalid characters were stripped.
- The Artemis II audit uses three browser chapters with 37 links between chapter files. A detached marker can occupy a row by itself next to the smaller note text. Matching those rows restored links to notes 25 and 26 on PDF page 24. The browser EPUB has all 36 notes with return links. Master separates 33 notes and skips labels 4–6 in the footnote list. The browser now uses the report title instead of the production cover filename. Later chapters keep the publisher's outline labels.
- The Moon lithograph has the lowest word coverage. The browser creates short chapters around headings, repeats source metadata, and resolves some words that the master joins together. The significant dates heading is absent as a separate browser block. Both EPUBs flatten the facts table into text.

## Reproduce

From the repository root, run `uv run python scripts/pdf_parity.py` with the site bundle already built. The script starts the master server on loopback, downloads PDFs and stages results under `/tmp/dala-browser-scratch/pdf-trial`, and publishes the review to `parity-out/pdf-input`. It requires Chromium and Poppler's `pdfinfo`. To rebuild only the browser comparison after a bundle update, use `--phase browser`. Add `--rows 2 3` to focus on the two-column and footnote cases.

An initial arXiv candidate exceeded the download limit, A&A returned HTTP 403, and the GAO alternative yielded a Wayback wrapper in the master EPUB. These sources were replaced before comparing the five PDFs above.
