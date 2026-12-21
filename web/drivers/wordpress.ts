import { extractGeneric } from "./generic.ts"
import { publisherBody } from "./publisher.ts"
import { articleTitle, commentsHtml, meta, parseHtml, plainText } from "./shared.ts"
import type { Comment, Extracted } from "./shared.ts"

const commentList = "ol.comment-list, ul.comment-list, .commentlist"

export function isWordPress(document: Document): boolean {
  return !!document.querySelector(`meta[name="generator" i][content^="WordPress" i], ${commentList}`)
}

function parseComments(list: Element, depth = 0): Comment[] {
  if (depth >= 40) return []
  const comments: Comment[] = []
  for (const entry of list.children) {
    if (entry.matches("ol.children, ul.children")) {
      comments.at(-1)?.replies?.push(...parseComments(entry, depth + 1))
      continue
    }
    if (!entry.matches("li.comment, li.pingback")) continue
    const author = entry.querySelector(".comment-author .fn, .comment-author cite, cite.comment-author")
    const content = entry.querySelector(".comment-content, .comment-body > p, .contenttext")
    const children = entry.querySelector("ol.children, ul.children")
    comments.push({
      author: author?.closest("li") === entry ? plainText(author) : undefined,
      html: content?.closest("li") === entry ? content.outerHTML : undefined,
      replies: children ? parseComments(children, depth + 1) : [],
    })
  }
  return comments
}

export function extractWordPress(document: Document, url: string): Extracted {
  const title = articleTitle(document)
  const author = meta(document, "author") || meta(document, "parsely-author") || plainText(document.querySelector(".byline .author, .author.vcard"))
  const list = document.querySelector(commentList)
  const discussion = list ? commentsHtml(parseComments(list)) : ""
  const body = document.querySelector(".entry-content, .post-content, .post-entry, .article-content, article, .hentry")
  if (!title || !body) {
    const fallbackDoc = document.cloneNode(true) as Document
    for (const comments of fallbackDoc.querySelectorAll(commentList)) comments.remove()
    const article = extractGeneric(fallbackDoc, url)
    return {
      ...article, author: article.author || "WordPress",
      tocTitle: "Article", discussionLayout: "siblings", html: article.html + discussion,
    }
  }

  const publisher = publisherBody(document, url)
  const article = publisher ? parseHtml(publisher).body : body.cloneNode(true) as Element
  const cleanup = [
    "#nav-above", "#nav-below", ".nav-previous", ".nav-next", ".nav-links", ".navigation",
    ".post-navigation", ".posts-navigation", ".comment-navigation", ".sharedaddy", ".sd-sharing-enabled",
    ".jp-relatedposts", ".entry-meta", ".post-meta", ".posted-on", ".byline", "#comments", commentList,
  ]
  for (const node of article.querySelectorAll(cleanup.join(","))) node.remove()
  const normalTitle = title.replace(/\s+/g, " ").trim().toLowerCase()
  for (const node of article.querySelectorAll("h1, h2, h3, .entry-title, .post-title")) {
    if (plainText(node).toLowerCase() === normalTitle) node.remove()
  }
  return {
    title, author: author || "WordPress", tocTitle: "Article", discussionLayout: "siblings",
    html: article.innerHTML + discussion,
  }
}
