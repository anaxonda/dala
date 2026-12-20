# Dala browser privacy

Updated December 20, 2026

## Page capture

When you add a page, Dala handles its URL, rendered HTML, images and any additional pages or discussion data needed to build the book. A capture may contain private material visible in your signed-in browser. Add only pages you want to save.

The extension can convert on your device. It checks whether the configured Python server is available for server-backed commands. If reachable, that server can receive URLs, page content, settings and captured assets. The default address is `http://127.0.0.1:8000`. If you configure a remote server, that operator and network must be trusted. The server's **Include Cookies** option can send cookies for the selected site to the server.

When the bookmarklet detects the extension it requests a capture of the current page. Otherwise it transfers the capture between tabs to the site where you installed the bookmarklet. This site's JavaScript runs locally in your browser. The static host receives normal site requests. Install the bookmarklet only from a site you trust.

## Local storage

The browser app keeps the queue, including captured content, and saved books in IndexedDB on your device. Remove entries in the app or clear the corresponding site or extension data. Turning off storage keeps new additions in memory. Previously saved data remains until removed. Exported EPUBs and library ZIPs remain wherever you save them.

The extension also uses browser storage for preferences, the server queue and temporary transfers to its app tab. The Python server can retain job metadata and completed articles for retries. Files written to a download folder remain there until you remove them.

## Network services

Dala requests content from article sites, image hosts and relevant APIs, including Hacker News and Wikipedia. Browser requests can include the cookies applicable to the destination. Pages can block access to some resources.

Enabling translation sends text to the provider you choose. The browser edition holds provider keys in the current tab and sends them to the selected endpoint. Server options for third-party processing, including summaries, can also send content to those services. Check your provider's data policy before using these features with sensitive material.

Dala includes no analytics or advertising services. For questions use the GitHub issue tracker. Please omit private URLs, credentials and captures from public reports.
