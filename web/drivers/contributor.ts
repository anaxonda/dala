import { hostMatches, plainText, webUrl } from "./shared.ts"

interface Contributor {
  name: string
  href: string
  placement: "byline" | "end"
  portrait?: Element
  role?: string
  bio?: Element
}

function portraitFrom(group: Element, url: string): Element | undefined {
  for (const image of group.querySelectorAll("img[src]")) {
    const src = webUrl(image.getAttribute("src"), url)
    if (!src || /(?:\.svgz?$|(?:^|[/_.-])(?:placeholder|spacer|transparent|pixel|blank|default-avatar)(?:$|[/_.-]))/i.test(src.pathname)) continue
    if (["width", "height"].some(attr => {
      const size = parseInt(image.getAttribute(attr) ?? "", 10)
      return Number.isFinite(size) && size < 16
    })) continue
    const portrait = group.ownerDocument.createElement("img")
    for (const attr of ["src", "alt", "width", "height", "data-dala-image-fallback"]) {
      const value = image.getAttribute(attr)
      if (value) portrait.setAttribute(attr, value)
    }
    portrait.setAttribute("src", src.href)
    return portrait
  }
}

export function takeContributors(doc: Document, url: string): Contributor[] {
  const host = new URL(url).hostname
  const contributors = new Map<string, Contributor>()
  function collect(
    group: Element, link: Element | null, placement: Contributor["placement"],
    role?: string, bio?: Element | null,
  ) {
    const name = plainText(link)
    const href = webUrl(link?.getAttribute("href"), url)?.href
    if (!name || !href) return
    const contributor = contributors.get(href) ?? { name, href, placement }
    contributor.portrait ??= portraitFrom(group, url)
    contributor.role ??= role || undefined
    if (!contributor.bio && plainText(bio)) contributor.bio = bio!.cloneNode(true) as Element
    if (contributor.portrait || contributor.bio || contributor.role) contributors.set(href, contributor)
  }

  if (hostMatches(host, "arstechnica.com")) {
    for (const group of doc.querySelectorAll("article .author-mini-bio")) {
      const link = Array.from(group.querySelectorAll("a[href*='/author/']"))
        .find(link => plainText(link)) ?? null
      collect(group, link, "end", plainText(group.querySelector("span.italic") ?? link?.nextElementSibling), group.querySelector("[itemprop='description']"))
      group.remove()
    }
  } else if (host === "blog.cloudflare.com") {
    for (const group of doc.querySelectorAll("article header .avatar-stack")) {
      const links = Array.from(group.parentElement?.querySelectorAll("a[data-byline-author]:not([data-byline-avatar])") ?? [])
      for (const avatar of group.querySelectorAll("a[data-byline-avatar]")) {
        const link = links.find(link => link.getAttribute("href") === avatar.getAttribute("href")) ?? null
        collect(avatar, link, "byline")
      }
      group.remove()
    }
  } else if (hostMatches(host, "newyorker.com")) {
    const contributorLinks = (group: Element, selector: string) =>
      Array.from(group.querySelectorAll(selector)).filter(link => {
        const profile = webUrl(link.getAttribute("href"), url)
        return profile && hostMatches(profile.hostname, "newyorker.com") && profile.pathname.startsWith("/contributors/")
      })
    for (const header of doc.querySelectorAll("main header.content-header")) {
      const links = contributorLinks(header, ".byline__name-link[href]")
      for (const image of header.querySelectorAll("[class*='ContentHeaderContributorImage-']")) {
        // The header shows a single portrait. For co-authors, associate each
        // portrait with its linked biography instead.
        if (links.length === 1) collect(image, links[0], "byline")
        image.remove()
      }
    }
    for (const group of doc.querySelectorAll("main .contributors [data-testid='contributor-bio-wrapper']")) {
      const bio = group.querySelector("[class*='ContributorBioBio-']")
      const link = bio ? contributorLinks(bio, "a[href]")[0] ?? null : null
      collect(group, link, "end", undefined, bio)
      group.remove()
    }
  }
  return [...contributors.values()]
}

function imageIdentities(image: Element, url: string): string[] {
  const identities: string[] = []
  for (const attr of ["src", "data-dala-image-fallback"]) {
    const src = webUrl(image.getAttribute(attr), url)
    if (!src) continue
    const original = webUrl(src.searchParams.get("href"), url) ?? src
    identities.push(original.origin + original.pathname)
  }
  return identities
}

export function restoreContributors(doc: Document, url: string, contributors: Contributor[]): void {
  if (!contributors.length) return
  const images = new Set(Array.from(doc.querySelectorAll("img")).flatMap(image => imageIdentities(image, url)))
  const text = plainText(doc.body)
  const bylines = doc.createDocumentFragment()
  for (const { name, href, placement, portrait, role, bio } of contributors) {
    const section = doc.createElement("section")
    const author = doc.createElement("a")
    author.setAttribute("href", href)
    author.textContent = name

    if (portrait) {
      const identities = imageIdentities(portrait, url)
      if (!identities.some(identity => images.has(identity))) {
        const image = portrait.cloneNode(true) as Element
        if (!image.getAttribute("alt")?.trim()) image.setAttribute("alt", `Photo of ${name}`)
        const paragraph = doc.createElement("p")
        paragraph.append(image)
        if (placement === "byline" && !text.includes(name)) paragraph.append(" ", author.cloneNode(true))
        section.append(paragraph)
        identities.forEach(identity => images.add(identity))
      }
    }
    if (placement === "end" && (role || !plainText(bio).includes(name))) {
      const p = doc.createElement("p")
      p.append(author)
      if (role) p.append(" · ", role)
      section.append(p)
    }
    if (placement === "byline" && section.childNodes.length) {
      bylines.append(section)
    }
    if (bio && !text.includes(plainText(bio))) {
      if (placement === "byline") doc.body.append(bio.cloneNode(true))
      else section.append(bio.cloneNode(true))
    }
    if (placement === "end" && section.childNodes.length) doc.body.append(section)
  }
  doc.body.prepend(bylines)
}
