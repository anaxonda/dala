export const verificationAdvice = "Open the page, wait for the check to finish, then add it again."

// Also serialized into the inline bookmark and injected into already-open tabs.
// Keep this self-contained and avoid treating a CAPTCHA on a comment form or
// an article about verification as a page-wide check.
export function verificationPending(waiting = false, doc: Document = document): boolean {
  const check = /^(?:just a moment(?:[. …!]*$| *[|–-])|verif(?:y|ying)(?: that)? you(?: are|'re|’re) (?:a )?human\b|checking (?:your )?browser\b|performing security verification\b)/i
  const title = doc.title?.trim() || ""
  const heading = doc.querySelector("h1, [role=heading], #challenge-running")?.textContent?.trim() || ""
  const marker = doc.querySelector('#challenge-form,#challenge-stage,#cf-challenge-running,#challenge-running,.cf-challenge,script[src*="/cdn-cgi/challenge-platform/"],iframe[src*="challenges.cloudflare.com"]')
  const article = doc.querySelector('article, [itemprop="articleBody"], .article-body, .entry-content')
  const text = (article || doc.querySelector("main") || doc.body)?.textContent?.trim() || ""
  const blocked = check.test(title) || check.test(heading) || check.test(text.slice(0,100))
  if (!waiting && !blocked && !marker) return false
  const prose = (article || doc).querySelector("p")?.textContent?.trim() || ""
  if (article && prose && !check.test(prose) && (!blocked || text.length >= 120)) return false
  if (blocked || (marker && (article || text.length < 500 || !prose))) return true
  // Between the check and the article a reload can briefly show an empty shell.
  return waiting && !prose && text.length < 120
}
