# Import a PDF from a browser tab

**Dala’s browser extension** can add a PDF from an HTTP or HTTPS tab. Use **Add Page** to put it in the reading queue, or **Download Page** to export it. You can also paste the PDF link into the reading queue. The browser engine fetches the document and reads its PDF text. If access requires a sign-in, use the extension with **Use site cookies** enabled.

On a normal webpage that contains a stand-alone PDF embed, **Add to Dala** can hand off the PDF’s URL. The browser’s built-in PDF viewer can block bookmarklets and content scripts. If tapping the bookmarklet does nothing, copy the PDF URL from the address bar and paste it into Dala, or use the extension toolbar. If the address is a local file, an internal viewer URL, or a temporary blob URL, save the PDF and import it through **Open file**.

A public PDF can use the relay after consent when Dala cannot read it directly. The relay’s PDF limit is 10 MB. Keep signed or private document URLs out of the public relay.
