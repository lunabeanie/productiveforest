// Ported from Starlight Meadow.
// Public-domain classic books, loaded live from Wikisource (same idea as the Wikipedia articles).
// Each chapter / book of a work becomes one typeable Section, split into real paragraphs.

import { normalizeProse, extractParagraphs } from './wiki.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV'];

const pad2 = (n) => String(n).padStart(2, '0');

// cmd: what you type in the menu to open the book. Chapter commands are zero-padded (ch01, ch10)
// so typing "ch1" never instantly opens Chapter 1 before you can reach Chapter 10.
export const BOOKS = [
  {
    id: 'odyssey',
    cmd: 'odyssey',
    title: 'The Odyssey',
    author: 'Homer · tr. Samuel Butler (1900)',
    indexPage: 'The Odyssey (Butler)',
    parts: ROMAN.map((r, i) => ({
      page: `The Odyssey (Butler)/Book ${r}`,
      title: `Book ${r}`,
      cmd: `book${pad2(i + 1)}`,
    })),
  },
  {
    id: 'treasure',
    cmd: 'treasure',
    title: 'Treasure Island',
    author: 'Robert Louis Stevenson (1883)',
    indexPage: 'Treasure Island (1883)',
    parts: Array.from({ length: 34 }, (_, i) => ({
      page: `Treasure Island (1883)/Chapter ${i + 1}`,
      title: `Chapter ${i + 1}`,
      cmd: `ch${pad2(i + 1)}`,
    })),
  },
  {
    id: 'raven',
    cmd: 'raven',
    title: 'The Raven',
    author: 'Edgar Allan Poe (1845)',
    indexPage: 'The Raven and Other Poems/The Raven',
    parts: [{ page: 'The Raven and Other Poems/The Raven', title: 'The Raven', cmd: 'poem' }],
  },
  {
    id: 'zann',
    cmd: 'zann',
    title: 'The Music of Erich Zann',
    author: 'H. P. Lovecraft (1922)',
    indexPage: 'Weird Tales/Volume 5/Issue 5/The Music of Erich Zann',
    parts: [{ page: 'Weird Tales/Volume 5/Issue 5/The Music of Erich Zann', title: 'The Music of Erich Zann', cmd: 'story' }],
  },
];

export const BOOK_BY_ID = Object.fromEntries(BOOKS.map((b) => [b.id, b]));

const WS_API = 'https://en.wikisource.org/w/api.php';
const WS_HEADERS = {
  'Api-User-Agent': 'ProductiveForest/3.0 (typing reader; Wikisource public-domain texts)',
};

export function wikisourceUrl(page) {
  return 'https://en.wikisource.org/wiki/' + encodeURIComponent(String(page).replace(/ /g, '_')).replace(/%2F/g, '/');
}

async function fetchWikisourceHtml(page) {
  const url =
    WS_API +
    '?' +
    new URLSearchParams({
      action: 'parse',
      page,
      prop: 'text',
      redirects: '1',
      disableeditsection: '1',
      format: 'json',
      origin: '*',
    }).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: WS_HEADERS });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const html = data?.parse?.text?.['*'];
    if (!html) throw new Error(`Wikisource page not found: ${page}`);
    return html;
  } finally {
    clearTimeout(timer);
  }
}

const toTitleCase = (s) =>
  s
    .toLowerCase()
    .replace(/(^|[\s"'(-])([a-z])/g, (m, pre, ch) => pre + ch.toUpperCase())
    .replace(/\b(A|An|And|At|Of|The|In|On|To|With)\b(?!$)/g, (w, _x, offset) => (offset === 0 ? w : w.toLowerCase()));

// Turns one rendered Wikisource page into { heading, paragraphs[] } of clean typeable prose.
function parseWikisourcePage(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.querySelector('.mw-parser-output') || doc.body;

  // Strip page furniture: headers, license boxes, footnote markers, line numbers, page numbers
  root
    .querySelectorAll(
      'style, link, script, .ws-noexport, .ws-header, .licenseContainer, .similar, .noprint, sup, .reference, .references, .mw-references-wrap, .wst-pline, .pagenum, .ws-pagenum, [class*="pagenum"], .mw-editsection, table'
    )
    .forEach((el) => el.remove());

  const blocks = [];
  let heading = '';
  let sawChapterLabel = false;

  for (const el of root.querySelectorAll('p, .poem')) {
    // Skip <p> nested inside a poem block (the poem block is read as a whole)
    if (el.tagName === 'P' && el.closest('.poem')) continue;

    if (el.classList.contains('poem')) {
      // Poems: each blank-line-separated stanza becomes one paragraph
      // <br> = line break, 2+ <br> in a row (or a new <p>) = stanza break. Raw source newlines mean nothing.
      const BR = '\u0001';
      el.querySelectorAll('br').forEach((br) => br.replaceWith(BR));
      el.querySelectorAll('p').forEach((p) => p.append(BR, BR));
      const flat = el.textContent.replace(/\n/g, ' ');
      for (const st of flat.split(new RegExp(`${BR}\\s*(?:${BR}\\s*)+`))) {
        const stanza = st.split(BR).map((l) => l.trim()).filter(Boolean).join(' ');
        if (stanza) blocks.push(stanza);
      }
      continue;
    }

    const text = el.textContent.replace(/\s*\n\s*/g, ' ').trim();
    if (!text) continue;

    // Chapter heading capture (e.g. "CHAPTER I." followed by "THE OLD SEA DOG AT THE ...")
    if (/^chapter\s+[ivxlc\d]+\.?$/i.test(text)) {
      sawChapterLabel = true;
      continue;
    }
    // The line right after "Chapter N." is always the chapter's title, whatever its capitalization
    if (sawChapterLabel && !heading) {
      const clean = text.replace(/[."]+$/g, '').replace(/"/g, '');
      heading = clean === clean.toUpperCase() ? toTitleCase(clean) : clean;
      continue;
    }
    // Magazine bylines like 'Author of "The Festival," etc.'
    if (/^author of\b/i.test(text)) continue;
    const letters = text.replace(/[^A-Za-z]/g, '');
    const upper = text.replace(/[^A-Z]/g, '');
    const mostlyCaps = letters.length > 0 && upper.length / letters.length > 0.7;
    if (mostlyCaps) continue; // Titles / running heads are never typing paragraphs
    blocks.push(text);
  }

  return { heading, paragraphs: blocks };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// Long single-page works (a whole short story) get split into "Part 1, Part 2..." of ~8 paragraphs
const PARAS_PER_PART = 8;

export async function fetchBook(bookId, opts = {}) {
  const book = BOOK_BY_ID[bookId];
  if (!book) throw new Error(`Unknown book: ${bookId}`);
  const keepTechnicalSymbols = !!opts.keepTechnicalSymbols;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};

  let done = 0;
  const results = await mapLimit(book.parts, 6, async (part) => {
    try {
      const html = await fetchWikisourceHtml(part.page);
      const parsed = parseWikisourcePage(html);
      const cleaned = normalizeProse(parsed.paragraphs.join('\n'), keepTechnicalSymbols);
      const paragraphs = extractParagraphs(cleaned, keepTechnicalSymbols);
      return { part, heading: parsed.heading, paragraphs };
    } catch {
      return { part, heading: '', paragraphs: [] };
    } finally {
      onProgress(++done, book.parts.length);
    }
  });

  const sections = [];
  for (const { part, heading, paragraphs } of results) {
    if (!paragraphs.length) continue;
    const baseTitle = heading ? `${part.title} · ${heading}` : part.title;
    if (book.parts.length === 1 && paragraphs.length > PARAS_PER_PART + 3) {
      // Evenly sized parts (e.g. 18 stanzas -> 6/6/6, never 8/8/2)
      const partCount = Math.ceil(paragraphs.length / PARAS_PER_PART);
      const size = Math.ceil(paragraphs.length / partCount);
      for (let p = 0; p < partCount; p++) {
        sections.push({
          title: `Part ${p + 1}`,
          cmd: `part${p + 1}`,
          sentences: paragraphs.slice(p * size, (p + 1) * size),
          cursor: 0,
          images: [],
          sourceUrl: wikisourceUrl(part.page),
        });
      }
    } else {
      sections.push({
        title: baseTitle,
        cmd: part.cmd,
        sentences: paragraphs,
        cursor: 0,
        images: [],
        sourceUrl: wikisourceUrl(part.page),
      });
    }
  }

  if (!sections.length) {
    throw new Error(`Could not load "${book.title}" from Wikisource right now — check your connection and try again.`);
  }

  return {
    title: book.title,
    author: book.author,
    bookId: book.id,
    articleUrl: wikisourceUrl(book.indexPage),
    licenseName: 'Public domain',
    licenseUrl: 'https://en.wikisource.org/wiki/Help:Public_domain',
    sections,
    related: [],
    source: 'wikisource',
  };
}
