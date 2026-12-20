export function isSetupPage(url: URL): boolean {
  return url.origin === "https://anaxonda.github.io" && url.pathname === "/dala/lib/bookmarklet-test.html"
}

export const setupAdvice = "Open the test page and use your bookmarklet or the Dala extension to add it."
