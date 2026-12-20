// A book's chapters: read from its own table of contents (EPUB 3 nav or
// EPUB 2 NCX), mapped onto the translation units, so a translation can be
// limited to chosen chapters and readers can show a table of contents.

import type { Element } from "@xmldom/xmldom";
import { DOMParser, MIME_TYPE } from "@xmldom/xmldom";
import JSZip from "jszip";
export { epubTableOfContents };
export type { TocEntry };

type TocEntry = {
	label: string;
	/** Zip path of the document the entry points to. */
	path: string;
	/** The id after "#", if any. */
	fragment: string;
	/** 0 for top-level entries. */
	depth: number;
};
/** Reads the table of contents; empty when the book has none. */
async function epubTableOfContents(
	epubBytes: ArrayBuffer | Uint8Array,
): Promise<TocEntry[]> {
	const zip = await JSZip.loadAsync(epubBytes);
	const parser = new DOMParser({ onError: () => {} });
	const container = await zip.file("META-INF/container.xml")?.async("string");
	const opfPath =
		container?.match(/full-path="([^"]+)"/)?.[1] ??
		Object.keys(zip.files).find((name) => name.endsWith(".opf"));
	const opfText = opfPath ? await zip.file(opfPath)?.async("string") : null;
	if (!opfPath || !opfText) {
		return [];
	}
	const opf = parser.parseFromString(opfText, MIME_TYPE.XML_TEXT);
	const items = Array.from(opf.getElementsByTagName("item"));
	const navItem = items.find((item) =>
		(item.getAttribute("properties") ?? "").split(/\s+/).includes("nav"),
	);
	const tocId = opf.getElementsByTagName("spine")[0]?.getAttribute("toc");
	const ncxItem =
		items.find((item) => tocId && item.getAttribute("id") === tocId) ??
		items.find(
			(item) => item.getAttribute("media-type") === "application/x-dtbncx+xml",
		);
	const fromNav = navItem
		? await readNav(
				zip,
				parser,
				resolve(opfPath, navItem.getAttribute("href") ?? ""),
			)
		: [];
	if (fromNav.length > 0) {
		return fromNav;
	}
	return ncxItem
		? readNcx(zip, parser, resolve(opfPath, ncxItem.getAttribute("href") ?? ""))
		: [];
}

async function readNav(
	zip: JSZip,
	parser: DOMParser,
	navPath: string,
): Promise<TocEntry[]> {
	const text = await zip.file(navPath)?.async("string");
	if (!text) {
		return [];
	}
	const doc = parser.parseFromString(text, MIME_TYPE.XML_TEXT);
	const navs = Array.from(doc.getElementsByTagName("nav"));
	const toc =
		navs.find((nav) => (nav.getAttribute("epub:type") ?? "").includes("toc")) ??
		navs[0];
	if (!toc) {
		return [];
	}
	const entries: TocEntry[] = [];
	const walk = (list: Element, depth: number) => {
		for (let li = list.firstChild; li; li = li.nextSibling) {
			if (li.nodeType !== 1 || (li as Element).tagName.toLowerCase() !== "li") {
				continue;
			}
			const element = li as Element;
			const link = Array.from(element.childNodes).find(
				(child) =>
					child.nodeType === 1 &&
					(child as Element).tagName.toLowerCase() === "a",
			) as Element | undefined;
			if (link) {
				const [path, fragment] = splitHref(
					navPath,
					link.getAttribute("href") ?? "",
				);
				entries.push({
					label: cleanLabel(link.textContent ?? ""),
					path,
					fragment,
					depth,
				});
			}
			for (const child of Array.from(element.childNodes)) {
				if (
					child.nodeType === 1 &&
					/^[ou]l$/i.test((child as Element).tagName)
				) {
					walk(child as Element, depth + 1);
				}
			}
		}
	};
	const list = Array.from(toc.childNodes).find(
		(child) =>
			child.nodeType === 1 && /^[ou]l$/i.test((child as Element).tagName),
	) as Element | undefined;
	if (list) {
		walk(list, 0);
	}
	return entries.filter((entry) => entry.label);
}

async function readNcx(
	zip: JSZip,
	parser: DOMParser,
	ncxPath: string,
): Promise<TocEntry[]> {
	const text = await zip.file(ncxPath)?.async("string");
	if (!text) {
		return [];
	}
	const doc = parser.parseFromString(text, MIME_TYPE.XML_TEXT);
	const entries: TocEntry[] = [];
	const walk = (parent: Element, depth: number) => {
		for (let node = parent.firstChild; node; node = node.nextSibling) {
			if (node.nodeType !== 1 || (node as Element).tagName !== "navPoint") {
				continue;
			}
			const point = node as Element;
			const label = point.getElementsByTagName("text")[0]?.textContent ?? "";
			const src =
				point.getElementsByTagName("content")[0]?.getAttribute("src") ?? "";
			const [path, fragment] = splitHref(ncxPath, src);
			entries.push({ label: cleanLabel(label), path, fragment, depth });
			walk(point, depth + 1);
		}
	};
	const navMap = doc.getElementsByTagName("navMap")[0];
	if (navMap) {
		walk(navMap, 0);
	}
	return entries.filter((entry) => entry.label);
}

function cleanLabel(label: string): string {
	return label.replace(/\s+/g, " ").trim();
}

function splitHref(base: string, href: string): [string, string] {
	const [file = "", fragment = ""] = href.split("#");
	return [file ? resolve(base, decodeURIComponent(file)) : base, fragment];
}

/** Resolves `href` relative to the file at `base` (both zip paths). */
function resolve(base: string, href: string): string {
	const parts = base.split("/").slice(0, -1);
	for (const part of href.split("/")) {
		if (part === "..") {
			parts.pop();
		} else if (part && part !== ".") {
			parts.push(part);
		}
	}
	return parts.join("/");
}
