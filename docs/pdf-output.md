# PDF output

Choose **PDF** as the output format, then select **Letter**, **A4**, or **E-reader (90 × 120 mm)**. Dala opens the browser print dialog with the book title as the document title. Choose **Save as PDF** to save a copy. The browser supplies the filename suggestion and lets you change it.

The PDF starts with a clickable contents page. Each chapter starts on a new page. The running header shows the book and chapter titles, and the footer displays the current page and total as `3 / 42`. Use the selected paper size and turn off the browser’s own headers and footers if the dialog adds a second set.

Dala uses the browser’s CSS print layout where supported and its packaged Paged.js renderer in Firefox. The clickable contents links work in the body of the PDF. Dala generates native PDF bookmarks for the reader’s outline sidebar only in server PDF output.

The `printHtml` and `printCss` bundle API supports a separate stylesheet for shells with a strict content policy. In that mode, the stylesheet provides a shared running header and the page counters on browsers with native CSS margin boxes. The Dala app supplies chapter-specific headers and handles the Firefox pagination step itself. See [the bundle API printing guide](bundle-api.md#printing-under-a-strict-content-policy).
