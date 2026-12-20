// A bilingual book as one self-contained HTML file for reading in a
// browser: original and translation paragraph by paragraph, with a table of
// contents, search, three layouts and remembered position. It is built from
// a footnote EPUB (either kind: aligned or machine-translated), so the
// book's own formatting, headings and images carry over.

import type { Element, Node } from "@xmldom/xmldom";
import { DOMParser, MIME_TYPE } from "@xmldom/xmldom";
import JSZip from "jszip";
import { epubTableOfContents, type TocEntry } from "./chapters.ts";
import { READER_CSS, READER_SCRIPT } from "./reader-assets.ts";

export { createReaderHtml, languageName, READER_SCRIPT };

type Block = (
	| {
			kind: "pair";
			source: string;
			target: string;
			machine: boolean;
			tag: string;
	  }
	| { kind: "text"; html: string; tag: string }
	| { kind: "image"; src: string; alt: string }
) & { anchors?: string[]; footnote?: boolean };

/** Links inside the book: each kept link's target, by its marker number. */
type LinkContext = { base: string; keys: string[] };

type Section = { title: string; depth: number; blocks: Block[] };

const INLINE_TAGS = new Set([
	"em",
	"i",
	"b",
	"strong",
	"u",
	"small",
	"sup",
	"sub",
	"span",
	"a",
	"cite",
	"abbr",
	"q",
	"s",
	"del",
	"ins",
	"mark",
	"code",
	"var",
	"dfn",
	"bdi",
	"bdo",
]);
const KEEP_INLINE = new Set([
	"em",
	"i",
	"b",
	"strong",
	"u",
	"small",
	"sup",
	"sub",
	"cite",
	"q",
	"s",
	"del",
	"mark",
	"code",
]);
const BLOCK_TAGS = new Set([
	"p",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"li",
	"dd",
	"dt",
	"figcaption",
	"caption",
	"td",
	"th",
	"pre",
]);
const MAX_IMAGE_BYTES = 1_500_000;

const SITE = "https://anaxonda.github.io/bitextual-epub/";

// Long books: paragraphs go in blocks of BLOCK_SIZE, and the browser lays out
// a block only when it's scrolled near (content-visibility). A block's height
// is estimated from its text (data-h, in em; the script applies it, as the
// website's security policy refuses inline styles) until it has been shown once. Whole blocks rather
// than single paragraphs keep fast scrolling smooth.
const BLOCK_SIZE = 50;

function inBlocks(items: string[]): string {
	const out: string[] = [];
	for (let start = 0; start < items.length; start += BLOCK_SIZE) {
		const chunk = items.slice(start, start + BLOCK_SIZE);
		const ems = chunk.reduce((sum, item) => {
			const text = item.replace(/<[^>]*>/gu, "").length;
			const images = (item.match(/<img/gu) ?? []).length;
			return sum + Math.ceil(text / 2 / 50) * 1.6 + 0.8 + images * 15;
		}, 0);
		out.push(
			`<div class="blk" data-h="${Math.max(5, Math.round(ems))}">${chunk.join("\n")}</div>`,
		);
	}
	return out.join("\n");
}

async function createReaderHtml(
	footnoteEpub: Uint8Array | ArrayBuffer,
	options: {
		/** A banner under the toolbar, e.g. on the website's example. */
		banner?: { text: string; href: string };
	} = {},
): Promise<string> {
	const zip = await JSZip.loadAsync(footnoteEpub);
	const parser = new DOMParser({ onError: () => {} });
	const container = await zip.file("META-INF/container.xml")?.async("string");
	const opfPath = container?.match(/full-path="([^"]+)"/)?.[1] ?? "";
	const opfText = (await zip.file(opfPath)?.async("string")) ?? "";
	const opf = parser.parseFromString(opfText, MIME_TYPE.XML_TEXT);
	const meta = (tag: string) =>
		(opf.getElementsByTagName(tag)[0]?.textContent ?? "").trim();
	const title = meta("dc:title") || "Book";
	const author = meta("dc:creator");
	const sourceLang = meta("dc:language");

	const manifest = new Map<string, { href: string; type: string }>();
	for (const item of Array.from(opf.getElementsByTagName("item"))) {
		manifest.set(item.getAttribute("id") ?? "", {
			href: resolve(opfPath, item.getAttribute("href") ?? ""),
			type: item.getAttribute("media-type") ?? "",
		});
	}
	const spinePaths = Array.from(opf.getElementsByTagName("itemref"))
		.map((ref) => manifest.get(ref.getAttribute("idref") ?? "")?.href ?? "")
		.filter((path) => path && !path.includes(".bitextual-notes."));

	// Every note, by "<notes file>#<id>".
	const notes = new Map<
		string,
		{ html: string; machine: boolean; lang: string }
	>();
	for (const name of Object.keys(zip.files)) {
		if (!name.includes(".bitextual-notes.")) {
			continue;
		}
		const doc = parser.parseFromString(
			(await zip.file(name)?.async("string")) ?? "",
			MIME_TYPE.XML_APPLICATION,
		);
		for (const aside of Array.from(doc.getElementsByTagName("aside"))) {
			const p = aside.getElementsByTagName("p")[0];
			const html = p ? inlineHtml(p) : "";
			notes.set(`${name}#${aside.getAttribute("id") ?? ""}`, {
				// books made before the break was marked: " / " in a note is
				// the same join
				html: html.includes(PARAGRAPH_BREAK)
					? html
					: html.replaceAll(" / ", PARAGRAPH_BREAK),
				machine: (aside.getAttribute("class") ?? "").includes(
					"bitextual-machine-translation",
				),
				lang: p?.getAttribute("lang") ?? "",
			});
		}
	}

	const toc = (await epubTableOfContents(footnoteEpub)).filter(
		(entry) => entry.depth <= 1,
	);
	const sections: Section[] = [{ title: "", depth: 0, blocks: [] }];
	let targetLang = "";
	let machine = false;
	const links: string[] = [];
	// Ids met since the last block; they all point at the next block.
	let pending: string[] = [];
	const push = (block: Block) => {
		block.anchors = pending;
		pending = [];
		(sections.at(-1) as Section).blocks.push(block);
	};
	const idsWithin = (element: Element, path: string) => {
		for (const inner of Array.from(element.getElementsByTagName("*"))) {
			const innerId = inner.getAttribute("id");
			if (innerId) {
				pending.push(`${path}#${innerId}`);
			}
		}
	};

	const startSection = (entry: TocEntry) => {
		const last = sections.at(-1);
		if (last && last.blocks.length === 0 && !last.title) {
			last.title = entry.label;
			last.depth = entry.depth;
			return;
		}
		sections.push({ title: entry.label, depth: entry.depth, blocks: [] });
	};

	for (const path of spinePaths) {
		const text = await zip.file(path)?.async("string");
		if (!text) {
			continue;
		}
		const doc = parser.parseFromString(text, MIME_TYPE.XML_APPLICATION);
		const body = doc.getElementsByTagName("body")[0];
		if (!body) {
			continue;
		}
		pending.push(path);
		const ctx: LinkContext = { base: path, keys: links };
		const entriesHere = toc.filter((entry) => entry.path === path);
		const byFragment = new Map(
			entriesHere.filter((e) => e.fragment).map((e) => [e.fragment, e]),
		);
		for (const entry of entriesHere.filter((e) => !e.fragment)) {
			startSection(entry);
		}
		const visit = (node: Node, inNote = false) => {
			if (node.nodeType !== 1) {
				return;
			}
			const element = node as Element;
			const tag = element.tagName.toLowerCase();
			const footnote = inNote || isFootnote(element);
			// Project Gutenberg's own header and licence
			if ((element.getAttribute("class") ?? "").includes("pg-boilerplate")) {
				return;
			}
			const id = element.getAttribute("id");
			const entry = id ? byFragment.get(id) : undefined;
			if (entry) {
				startSection(entry);
				byFragment.delete(id ?? "");
			}
			if (id) {
				pending.push(`${path}#${id}`);
			}
			if (tag === "img" || tag === "image") {
				const src = imageRef(element, path);
				if (src) {
					push({
						kind: "image",
						src,
						alt: element.getAttribute("alt") ?? "",
					});
				}
				return;
			}
			const ref = noteRef(element);
			if (ref && (BLOCK_TAGS.has(tag) || !hasBlockChild(element))) {
				const href = ref.getAttribute("href") ?? "";
				const [file = "", fragment = ""] = href.split("#");
				const note = notes.get(`${resolve(path, file)}#${fragment}`);
				if (note) {
					targetLang ||= note.lang;
					machine ||= note.machine;
				}
				pushImages(element, path);
				idsWithin(element, path);
				push({
					kind: "pair",
					source: inlineHtml(element, ref, ctx),
					target: note?.html ?? "",
					machine: note?.machine ?? false,
					tag: /^h[1-6]$/.test(tag) ? tag : "p",
					footnote,
				});
				return;
			}
			if (BLOCK_TAGS.has(tag) && !hasBlockChild(element)) {
				pushImages(element, path);
				idsWithin(element, path);
				const html = inlineHtml(element, undefined, ctx);
				if (html.replace(/<[^>]+>/g, "").trim()) {
					push({
						kind: "text",
						html,
						tag: /^h[1-6]$/.test(tag) ? tag : "p",
						footnote,
					});
				}
				return;
			}
			for (let child = element.firstChild; child; child = child.nextSibling) {
				visit(child, footnote);
			}
		};
		const pushImages = (element: Element, base: string) => {
			for (const img of [
				...Array.from(element.getElementsByTagName("img")),
				...Array.from(element.getElementsByTagName("image")),
			]) {
				const src = imageRef(img, base);
				if (src) {
					push({
						kind: "image",
						src,
						alt: img.getAttribute("alt") ?? "",
					});
				}
			}
		};
		for (let child = body.firstChild; child; child = child.nextSibling) {
			visit(child);
		}
	}

	withoutGutenbergBoilerplate(sections);
	// Without a usable table of contents, headings make the chapters.
	const kept = sections.filter((section) => section.blocks.length > 0);
	for (const section of kept) {
		if (
			!section.title &&
			section.blocks.every((block) => block.kind === "image")
		) {
			section.title = "Cover";
		}
	}
	const finalSections =
		kept.length > 1 ? kept : splitAtHeadings(kept[0]?.blocks ?? []);
	await embedImages(finalSections, zip);
	return renderHtml({
		title,
		author,
		sourceLang,
		targetLang,
		machine,
		sections: finalSections,
		links,
		...(options.banner ? { banner: options.banner } : {}),
	});
}

/**
 * Leaves out Project Gutenberg's header and licence: everything up to its
 * "*** START OF ..." line and from its "*** END OF ..." line. The book
 * itself is in the public domain; the reader is not Gutenberg's edition.
 */
function withoutGutenbergBoilerplate(sections: Section[]): void {
	const textOf = (block: Block) =>
		block.kind === "image"
			? ""
			: plain(block.kind === "pair" ? block.source : block.html);
	const all = sections.flatMap((section) =>
		section.blocks.map((block) => ({ section, block })),
	);
	const start = all.findIndex(({ block }) =>
		/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG/i.test(textOf(block)),
	);
	const end = all.findIndex(({ block }) =>
		/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i.test(textOf(block)),
	);
	if (start < 0 && end < 0) {
		return;
	}
	const drop = new Set(
		all
			.filter((_, index) => index <= start || (end >= 0 && index >= end))
			.map(({ block }) => block),
	);
	for (const section of sections) {
		section.blocks = section.blocks.filter((block) => !drop.has(block));
	}
}

function splitAtHeadings(blocks: Block[]): Section[] {
	const sections: Section[] = [];
	for (const block of blocks) {
		const heading =
			block.kind !== "image" && /^h[1-3]$/.test(block.tag)
				? plain(block.kind === "pair" ? block.source : block.html)
				: "";
		if (heading || sections.length === 0) {
			sections.push({ title: heading, depth: 0, blocks: [] });
		}
		sections.at(-1)?.blocks.push(block);
	}
	return sections;
}

const NOTE_TYPES = /\b(foot|end|rear)notes?\b|\bdoc-(foot|end)notes?\b/i;

/** The book's own note: by class, epub:type or role. */
function isFootnote(element: Element): boolean {
	const kinds = [
		element.getAttribute("class") ?? "",
		element.getAttribute("epub:type") ?? "",
		element.getAttribute("role") ?? "",
	].join(" ");
	return NOTE_TYPES.test(kinds) && !/bitextual/.test(kinds);
}

/**
 * A marker a note starts with, written as plain text in the running text
 * too: [1], [a], (3) or asterisks. Bare numbers are left alone: they are
 * too common to find reliably.
 */
const NOTE_MARKER = /^\s*(\[[^\]\s]{1,4}\]|\(\d{1,3}\)|\*{1,3})(?=\s)/;

function noteRef(element: Element): Element | undefined {
	for (const a of Array.from(element.getElementsByTagName("a"))) {
		if ((a.getAttribute("class") ?? "").includes("bitextual-note-ref")) {
			return a;
		}
	}
	return undefined;
}

function hasBlockChild(element: Element): boolean {
	for (let child = element.firstChild; child; child = child.nextSibling) {
		if (child.nodeType === 1) {
			const tag = (child as Element).tagName.toLowerCase();
			if (
				!INLINE_TAGS.has(tag) &&
				tag !== "br" &&
				tag !== "img" &&
				tag !== "image"
			) {
				return true;
			}
		}
	}
	return false;
}

/** The element's contents as safe inline HTML: emphasis kept, the rest as text. */
function inlineHtml(
	element: Element,
	skip?: Element,
	ctx?: LinkContext,
): string {
	let out = "";
	for (let child = element.firstChild; child; child = child.nextSibling) {
		if (child === skip) {
			continue;
		}
		if (child.nodeType === 3 || child.nodeType === 4) {
			out += escapeHtml(child.nodeValue ?? "");
			continue;
		}
		if (child.nodeType !== 1) {
			continue;
		}
		const tag = (child as Element).tagName.toLowerCase();
		if (tag === "br") {
			out += "<br>";
			continue;
		}
		if (
			((child as Element).getAttribute("class") ?? "").includes(
				"bitextual-paragraph-break",
			)
		) {
			out += PARAGRAPH_BREAK;
			continue;
		}
		if (tag === "img" || tag === "image") {
			continue;
		}
		const inner = inlineHtml(child as Element, skip, ctx);
		if (tag === "a") {
			out += linkHtml(child as Element, inner, ctx);
			continue;
		}
		out += KEEP_INLINE.has(tag) ? `<${tag}>${inner}</${tag}>` : inner;
	}
	return out
		.replace(/\s+/g, " ")
		.replace(/\s*<br>\s*/g, "<br>")
		.trim();
}

/** A paragraph break within one passage's translation. */
const PARAGRAPH_BREAK = '<span class="pb"> <span>/</span> </span>';

const LINK_START = "\uE000";
const LINK_END = "\uE001";

/**
 * A link inside the book becomes a marker, swapped for the reader's own
 * anchor once every block has one; web links are kept as they are.
 */
function linkHtml(element: Element, inner: string, ctx?: LinkContext): string {
	const href = (element.getAttribute("href") ?? "").trim();
	if (!ctx || !href || !inner) {
		return inner;
	}
	if (/^https?:\/\//i.test(href)) {
		return `<a href="${escapeAttr(href)}" rel="noopener noreferrer">${inner}</a>`;
	}
	if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
		return inner;
	}
	const [file = "", fragment = ""] = href.split("#");
	let path = ctx.base;
	try {
		path = file ? resolve(ctx.base, file) : ctx.base;
	} catch {
		return inner;
	}
	ctx.keys.push(fragment ? `${path}#${fragment}` : path);
	return `<a href="${LINK_START}${ctx.keys.length - 1}${LINK_END}">${inner}</a>`;
}

/** A placeholder "zip:<path>" for the image, embedded later. */
function imageRef(element: Element, base: string): string | undefined {
	const href =
		element.getAttribute("src") ??
		element.getAttribute("xlink:href") ??
		element.getAttribute("href") ??
		"";
	if (!href || href.startsWith("data:")) {
		return href || undefined;
	}
	return `zip:${resolve(base, href)}`;
}

const IMAGE_TYPES: Record<string, string> = {
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	png: "image/png",
	gif: "image/gif",
	svg: "image/svg+xml",
	webp: "image/webp",
};

/** Replaces "zip:" image placeholders with data URIs; drops missing or huge ones. */
async function embedImages(sections: Section[], zip: JSZip): Promise<void> {
	const cache = new Map<string, string | undefined>();
	for (const section of sections) {
		const kept: Block[] = [];
		for (const block of section.blocks) {
			if (block.kind !== "image" || !block.src.startsWith("zip:")) {
				kept.push(block);
				continue;
			}
			const path = block.src.slice(4);
			if (!cache.has(path)) {
				const file = zip.file(path);
				const bytes = file ? await file.async("base64") : "";
				const type = IMAGE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
				cache.set(
					path,
					bytes && type && bytes.length * 0.75 <= MAX_IMAGE_BYTES
						? `data:${type};base64,${bytes}`
						: undefined,
				);
			}
			const src = cache.get(path);
			if (src) {
				kept.push({ ...block, src });
			}
		}
		section.blocks = kept;
	}
}

function plain(html: string): string {
	return html
		.replace(/<[^>]+>/g, "")
		.replace(/&[a-z#0-9]+;/gi, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function escapeAttr(text: string): string {
	return escapeHtml(text).replaceAll('"', "&quot;");
}

// A path inside the EPUB, from a link written as a URL ("Capitulo%201.xhtml").
function resolve(base: string, href: string): string {
	const parts = base.split("/").slice(0, -1);
	let decoded = href;
	try {
		decoded = decodeURIComponent(href);
	} catch {
		// a stray "%": use it as written
	}
	for (const part of decoded.split("/")) {
		if (part === "..") {
			parts.pop();
		} else if (part && part !== ".") {
			parts.push(part);
		}
	}
	return parts.join("/");
}

const LANGUAGE_NAMES: Record<string, string> = {
	en: "English",
	eng: "English",
	fr: "French",
	fra: "French",
	es: "Spanish",
	spa: "Spanish",
	de: "German",
	deu: "German",
	it: "Italian",
	ita: "Italian",
	pt: "Portuguese",
	por: "Portuguese",
	nl: "Dutch",
	nld: "Dutch",
	ru: "Russian",
	rus: "Russian",
	ja: "Japanese",
	jpn: "Japanese",
	zh: "Chinese",
	cmn: "Chinese",
	tr: "Turkish",
	tur: "Turkish",
	pl: "Polish",
	pol: "Polish",
	sv: "Swedish",
	swe: "Swedish",
};

function languageName(code: string): string {
	const key = code.toLowerCase().split("-")[0] ?? "";
	return LANGUAGE_NAMES[key] ?? code;
}

function renderHtml(book: {
	title: string;
	author: string;
	sourceLang: string;
	targetLang: string;
	machine: boolean;
	sections: Section[];
	links?: string[];
	banner?: { text: string; href: string };
}): string {
	// Every block's id, then where each in-book link lands.
	const blockIds = new Map<Block, string>();
	const anchorIds = new Map<string, string>();
	let counter = 0;
	for (const section of book.sections) {
		for (const block of section.blocks) {
			const id =
				block.kind === "pair"
					? `p${++counter}`
					: `${block.kind === "image" ? "f" : "s"}${blockIds.size + 1}`;
			blockIds.set(block, id);
			for (const anchor of block.anchors ?? []) {
				if (!anchorIds.has(anchor)) {
					anchorIds.set(anchor, id);
				}
			}
		}
	}
	// Plain-text markers ("[1]" in the running text, a note starting "[1]"
	// soon after) become links to the note.
	const plainRefs = new Map<Block, Map<string, string>>();
	for (const section of book.sections) {
		section.blocks.forEach((block, index) => {
			if (!block.footnote || block.kind === "image") {
				return;
			}
			const marker = plain(
				block.kind === "pair" ? block.source : block.html,
			).match(NOTE_MARKER)?.[1];
			if (!marker) {
				return;
			}
			for (let back = index - 1; back >= 0 && back >= index - 30; back--) {
				const before = section.blocks[back];
				if (!before || before.footnote || before.kind === "image") {
					continue;
				}
				const html = before.kind === "pair" ? before.source : before.html;
				if (html.includes(escapeHtml(marker))) {
					const refs = plainRefs.get(before) ?? new Map<string, string>();
					if (!refs.has(marker)) {
						refs.set(marker, blockIds.get(block) ?? "");
						plainRefs.set(before, refs);
					}
					return;
				}
			}
		});
	}
	const footnoteIds = new Set(
		book.sections.flatMap((section) =>
			section.blocks
				.filter((block) => block.footnote)
				.map((block) => blockIds.get(block) ?? ""),
		),
	);
	// The first reference to each note, for its way back.
	const backRefs = new Map<string, string>();
	let refCounter = 0;
	const refLink = (noteId: string, inner: string) => {
		const refId = `r${++refCounter}`;
		if (!backRefs.has(noteId)) {
			backRefs.set(noteId, refId);
		}
		return `<a class="fnref" id="${refId}" href="#${noteId}">${inner}</a>`;
	};
	const withPlainRefs = (block: Block, html: string) => {
		let out = html;
		for (const [marker, noteId] of plainRefs.get(block) ?? []) {
			const escaped = escapeHtml(marker);
			const at = out.indexOf(escaped);
			if (at >= 0) {
				out = `${out.slice(0, at)}${refLink(noteId, escaped)}${out.slice(at + escaped.length)}`;
			}
		}
		return out;
	};
	const links = book.links ?? [];
	const markers = new RegExp(
		`<a href="${LINK_START}(\\d+)${LINK_END}">(.*?)</a>`,
		"gs",
	);
	const fixLinks = (html: string) =>
		html.replace(markers, (_, n: string, inner: string) => {
			const id = anchorIds.get(links[Number(n)] ?? "");
			if (!id) {
				return inner;
			}
			// a marker, not a sentence such as "see page 172"
			return footnoteIds.has(id) &&
				/^[[(]?[\p{L}\p{N}*†‡]{1,4}[\])]?\.?$/u.test(plain(inner).trim())
				? refLink(id, inner)
				: `<a class="inlink" href="#${id}">${inner}</a>`;
		});
	// Bodies first, so every reference is known before its note is written.
	const bodies = new Map<Block, string>();
	for (const section of book.sections) {
		for (const block of section.blocks) {
			if (block.kind !== "image") {
				const html = block.kind === "pair" ? block.source : block.html;
				bodies.set(block, fixLinks(withPlainRefs(block, html)));
			}
		}
	}
	const backLink = (id: string) => {
		const ref = backRefs.get(id);
		return ref
			? ` <a class="fnback" href="#${ref}" aria-label="Back to the text">↩</a>`
			: "";
	};
	// A published translation with some notes machine-translated: say which.
	const allPairs = book.sections.flatMap((section) =>
		section.blocks.filter((block) => block.kind === "pair" && block.target),
	) as Array<Extract<Block, { kind: "pair" }>>;
	const machinePairs = allPairs.filter((block) => block.machine).length;
	const mixed = machinePairs > 0 && machinePairs < allPairs.length;
	let pairIndex = 0;
	const sectionsHtml = book.sections
		.map((section, index) => {
			const items = section.blocks.map((block) => {
				const id = blockIds.get(block) ?? "";
				if (block.kind === "image") {
					return `<figure class="img" id="${id}"><img src="${escapeAttr(block.src)}" alt="${escapeAttr(block.alt)}" loading="lazy"></figure>`;
				}
				if (block.kind === "text") {
					if (block.footnote) {
						return `<aside class="fn solo" id="${id}">${bodies.get(block) ?? ""}${backLink(id)}</aside>`;
					}
					return `<${block.tag} class="solo" id="${id}">${bodies.get(block) ?? ""}</${block.tag}>`;
				}
				pairIndex += 1;
				const heading = block.footnote
					? " fn"
					: block.tag !== "p"
						? ` heading ${block.tag}`
						: "";
				const target = block.target
					? `<div class="tgt${mixed && block.machine ? " mt" : ""}" lang="${escapeAttr(book.targetLang)}">${block.target}</div>`
					: `<div class="tgt none"></div>`;
				return `<div class="pair${heading}" id="p${pairIndex}"><div class="src" lang="${escapeAttr(book.sourceLang)}">${bodies.get(block) ?? ""}${block.footnote ? backLink(`p${pairIndex}`) : ""}</div>${target}</div>`;
			});
			return `<section class="chapter" id="c${index + 1}" data-title="${escapeAttr(section.title || `Part ${index + 1}`)}">\n${inBlocks(items)}\n</section>`;
		})
		.join("\n");
	const tocHtml = book.sections
		.map(
			(section, index) =>
				`<li class="d${section.depth}"><a href="#c${index + 1}">${escapeHtml(section.title || `Part ${index + 1}`)}</a></li>`,
		)
		.join("");
	const languages = [book.sourceLang, book.targetLang]
		.filter(Boolean)
		.map(languageName)
		.join(" → ");
	return `<!DOCTYPE html>
<html lang="${escapeAttr(book.sourceLang || "en")}" data-theme="auto" data-source-code="${escapeAttr(book.sourceLang)}" data-source-language="${escapeAttr(languageName(book.sourceLang))}" data-target-language="${escapeAttr(languageName(book.targetLang))}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="generator" content="bitextual-epub">
<title>${escapeHtml(book.title)}</title>
<style>${READER_CSS}</style>
</head>
<body class="layout-side">
<div id="progress"><div></div></div>
<header class="bar">
<button id="toc-toggle" title="Contents (T)" aria-label="Contents">☰</button>
<div class="bar-title">${escapeHtml(book.title)}</div>
<input id="search" type="search" placeholder="Search" aria-label="Search both languages">
<span id="search-count"></span>
<div class="seg" role="group" aria-label="Layout">
<button data-layout="side" title="Side by side">Side</button><button data-layout="alt" title="Alternating">Alternate</button><button data-layout="reveal" title="Tap a paragraph to reveal its translation (R)">Reveal</button>
</div>
<button id="breaks" title="Paragraph breaks in translations (P)" aria-label="Paragraph breaks in translations">¶</button>
<button id="define" title="Definitions: off (D)" aria-label="Definitions" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg></button><button id="lookup-settings" title="Definitions and translations: settings" aria-label="Definitions and translations: settings">⚙</button>
<button id="text-settings" title="Text: size, font, spacing, theme" aria-label="Text settings" aria-expanded="false">Aa</button>
</header>
${book.banner ? `<a class="banner" href="${escapeAttr(book.banner.href)}">${escapeHtml(book.banner.text)}</a>` : ""}
<nav id="toc" aria-label="Contents"><div class="toc-head">Contents</div><ol>${tocHtml}</ol></nav>
<main>
<div class="titlepage">
<h1>${escapeHtml(book.title)}</h1>
${book.author ? `<p class="author">${escapeHtml(book.author)}</p>` : ""}
${languages ? `<p class="langs">${escapeHtml(languages)}</p>` : ""}
${
	mixed
		? `<p class="mt-note">Published translation; passages it lacks are machine-translated and marked <span class="mt-tag">MT</span>.</p>`
		: book.machine
			? `<p class="mt-note">The translation is machine-made: a reading aid, not a published translation.</p>`
			: ""
}
<p class="made-with">Made with <a href="${SITE}">bitextual-epub</a></p>
</div>
${sectionsHtml}
<div class="chapter-nav"><button id="prev-ch">← Previous chapter</button><button id="next-ch">Next chapter →</button></div>
<footer>Made with <a href="https://github.com/anaxonda/bitextual-epub">bitextual-epub</a></footer>
</main>
<script>${READER_SCRIPT}</script>
</body>
</html>
`;
}
