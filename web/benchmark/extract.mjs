import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';

const corpus = process.argv[2];
const pages = JSON.parse(readFileSync(0, 'utf8'));
const blockTags = new Set(
  'address article aside blockquote br dd div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul'.split(' '),
);
const ignoredTags = new Set(['iframe', 'noscript', 'script', 'style', 'template']);
const virtualConsole = new VirtualConsole();
const browser = new JSDOM('', { virtualConsole });
globalThis.window = browser.window;
globalThis.DOMParser = browser.window.DOMParser;
const { extractGeneric } = await import('../drivers/generic.ts');

function readableText(node) {
  if (node.nodeType === 3) return node.data;
  if (ignoredTags.has(node.localName)) return '';
  const text = Array.from(node.childNodes, readableText).join('');
  return blockTags.has(node.localName) ? ` ${text} ` : text;
}

function fragmentText(html) {
  return html ? readableText(JSDOM.fragment(html)).trim() : '';
}

const results = {};
for (const { id, url, trafilatura } of pages) {
  const html = gunzipSync(readFileSync(join(corpus, 'html', `${id}.html.gz`))).toString();
  const body = { trafilatura: fragmentText(trafilatura) };
  const errors = {};
  const dom = new JSDOM(html, { url, virtualConsole });
  try {
    const result = new Readability(dom.window.document).parse();
    body.readability = fragmentText(result?.content);
  } catch (error) {
    body.readability = '';
    errors.readability = String(error);
  } finally {
    dom.window.close();
  }

  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    body.dala = fragmentText(extractGeneric(doc, url).html);
  } catch (error) {
    body.dala = '';
    errors.dala = String(error);
  }

  results[id] = { body, errors };
}

browser.window.close();
process.stdout.write(JSON.stringify(results));
