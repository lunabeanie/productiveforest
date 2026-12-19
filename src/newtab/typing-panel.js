// Typing panel — read a Wikipedia article or a public-domain book by typing it,
// and every correctly typed word grows the forest.
//
// DOM/presentation only. Scoring rules live in ../typing/typing.js, loaders in
// ../reading/. The panel never touches game state: it reports credited words
// through `onCredit` and the host routes them to the service worker (or the
// dev-preview fallback).
//
// createTypingPanel({ els, onCredit }) -> {
//   open(), close(), isOpen(), openArticle(title), openBook(id), showChooser()
// }
// onCredit({ chars, words, title, section, source, url })

import {
  analyzePassage,
  newlyCreditedWords,
  charStates,
  normalizePassage,
  wordsPerMinute,
} from "../typing/typing.js";
import { fetchWikipediaArticle, fetchRandomWikipediaArticle, PRESET_TOPICS } from "../reading/wiki.js";
import { BOOKS, BOOK_BY_ID, fetchBook } from "../reading/books.js";
import { loadReadingProgress, saveReadingProgress } from "../adapters/storage.js";

// Pause after finishing a paragraph before the next one slides in.
const PARAGRAPH_ADVANCE_MS = 350;
// Typing time needed before a WPM figure is shown for the paragraph.
const MIN_WPM_SAMPLE_MS = 3000;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function normalizeProgress(p) {
  return {
    last: p?.last && typeof p.last.id === "string" ? p.last : null,
    works: p?.works && typeof p.works === "object" ? p.works : {},
  };
}

export function createTypingPanel({ els, onCredit }) {
  // The loaded work: { key, kind: 'wiki'|'book', id, title, source, url, sections }
  let reading = null;
  let sectionIdx = 0;
  let paraIdx = 0;
  let passage = "";
  let credited = new Set();
  let advanceTimer = null;
  let loadToken = 0;
  // WPM for the current paragraph: first keystroke time + credited chars.
  let paraStartedAt = null;
  let paraCreditedChars = 0;
  let sittingWords = 0;
  let progress = normalizeProgress(null);

  loadReadingProgress()
    .then((p) => {
      progress = normalizeProgress(p);
      renderChooser();
    })
    .catch(() => {});

  // ── Open / close ──────────────────────────────────────────────────────────

  function isOpen() {
    return !els.dock.hidden;
  }

  function open() {
    els.dock.hidden = false;
    els.openBtn?.classList.add("active");
    if (reading) {
      showTyping();
    } else {
      showChooser();
    }
  }

  function close() {
    els.dock.hidden = true;
    els.openBtn?.classList.remove("active");
    els.input.blur();
  }

  function showChooser(message = "") {
    els.dock.hidden = false;
    els.openBtn?.classList.add("active");
    els.chooser.hidden = false;
    els.reader.hidden = true;
    setStatus(message);
    renderChooser();
    requestAnimationFrame(() => els.search.focus());
  }

  function showTyping() {
    els.chooser.hidden = true;
    els.reader.hidden = false;
    renderPassage();
    focusInput();
  }

  function focusInput() {
    requestAnimationFrame(() => {
      if (!els.reader.hidden) els.input.focus({ preventScroll: true });
    });
  }

  function setStatus(text, { error = false } = {}) {
    els.status.textContent = text;
    els.status.hidden = !text;
    els.status.classList.toggle("is-error", error);
  }

  // ── Chooser ───────────────────────────────────────────────────────────────

  function renderChooser() {
    // "Continue" shortcut for the last thing you were typing.
    els.continueRow.innerHTML = "";
    const last = progress.last;
    if (last) {
      const label = last.kind === "book" ? BOOK_BY_ID[last.id]?.title : last.id;
      if (label) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "typing-chip typing-chip--continue";
        btn.textContent = `▶ Continue: ${label}`;
        btn.addEventListener("click", () => (last.kind === "book" ? openBook(last.id) : openArticle(last.id)));
        els.continueRow.appendChild(btn);
      }
    }

    if (!els.topics.childElementCount) {
      for (const topic of PRESET_TOPICS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "typing-chip";
        btn.textContent = topic.title;
        btn.title = topic.tag;
        btn.addEventListener("click", () => openArticle(topic.title));
        els.topics.appendChild(btn);
      }
    }

    if (!els.books.childElementCount) {
      for (const book of BOOKS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "typing-book";
        btn.innerHTML = `<span class="typing-book-title">${escapeHtml(book.title)}</span><span class="typing-book-author">${escapeHtml(book.author)}</span>`;
        btn.addEventListener("click", () => openBook(book.id));
        els.books.appendChild(btn);
      }
    }
  }

  els.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = els.search.value.trim();
    if (title) openArticle(title);
  });
  els.random.addEventListener("click", () => openRandom());

  // ── Loading ───────────────────────────────────────────────────────────────

  async function load(kind, id, fetcher) {
    const token = ++loadToken;
    showChooser(kind === "book" ? `Opening ${BOOK_BY_ID[id]?.title ?? "book"}…` : `Fetching "${id}" from Wikipedia…`);
    try {
      const work = await fetcher();
      if (token !== loadToken) return;
      const sections = (work.sections || [])
        .map((s) => ({
          title: s.title || "",
          paragraphs: (s.sentences || []).map(normalizePassage).filter(Boolean),
          images: Array.isArray(s.images) ? s.images : [],
        }))
        .filter((s) => s.paragraphs.length > 0);
      if (!sections.length) throw new Error("Nothing typeable in that one — try another.");

      const workId = kind === "book" ? id : work.title;
      const key = `${kind}:${workId}`;
      reading = {
        key,
        kind,
        id: workId,
        title: work.title,
        author: work.author || "",
        source: work.source || (kind === "book" ? "wikisource" : "wikipedia"),
        url: work.articleUrl || "",
        licenseName: work.licenseName || "",
        licenseUrl: work.licenseUrl || "",
        sections,
      };

      const mark = progress.works[key];
      sectionIdx = Math.min(Math.max(0, mark?.section ?? 0), sections.length - 1);
      paraIdx = Math.min(Math.max(0, mark?.para ?? 0), sections[sectionIdx].paragraphs.length - 1);
      renderSectionPicker();
      startParagraph();
      saveBookmark();
      showTyping();
    } catch (err) {
      if (token !== loadToken) return;
      setStatus(err?.message || "Couldn't load that — check your connection and try again.", { error: true });
    }
  }

  function openArticle(title) {
    els.dock.hidden = false;
    return load("wiki", title, () => fetchWikipediaArticle(title, { allowFallbackAny: false }));
  }

  function openBook(bookId) {
    els.dock.hidden = false;
    return load("book", bookId, () =>
      fetchBook(bookId, {
        onProgress: (done, total) => setStatus(`Opening ${BOOK_BY_ID[bookId]?.title ?? "book"}… ${done}/${total}`),
      }),
    );
  }

  function openRandom() {
    const token = ++loadToken;
    showChooser("Finding a random article…");
    fetchRandomWikipediaArticle()
      .then((art) => {
        if (token !== loadToken) return;
        return openArticle(art.title);
      })
      .catch(() => {
        if (token === loadToken) setStatus("Couldn't reach Wikipedia right now.", { error: true });
      });
  }

  function renderSectionPicker() {
    els.sectionSelect.innerHTML = "";
    reading.sections.forEach((s, i) => {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = s.title || `Part ${i + 1}`;
      els.sectionSelect.appendChild(opt);
    });
    els.sectionSelect.value = String(sectionIdx);
  }

  els.sectionSelect.addEventListener("change", () => {
    if (!reading) return;
    sectionIdx = Number(els.sectionSelect.value) || 0;
    paraIdx = 0;
    startParagraph();
    saveBookmark();
    focusInput();
  });

  // ── Typing ────────────────────────────────────────────────────────────────

  function currentSection() {
    return reading?.sections[sectionIdx] ?? null;
  }

  function startParagraph() {
    clearTimeout(advanceTimer);
    advanceTimer = null;
    passage = currentSection()?.paragraphs[paraIdx] ?? "";
    credited = new Set();
    paraStartedAt = null;
    paraCreditedChars = 0;
    els.input.value = "";
    els.sectionSelect.value = String(sectionIdx);
    renderPassage();
    renderFigure();
  }

  function saveBookmark() {
    if (!reading) return;
    progress = {
      last: { kind: reading.kind, id: reading.id },
      works: { ...progress.works, [reading.key]: { section: sectionIdx, para: paraIdx } },
    };
    saveReadingProgress(progress);
  }

  // Move to the next paragraph (or section). Returns false at the very end.
  function advance() {
    if (!reading) return false;
    const sec = currentSection();
    if (paraIdx + 1 < sec.paragraphs.length) {
      paraIdx++;
    } else if (sectionIdx + 1 < reading.sections.length) {
      sectionIdx++;
      paraIdx = 0;
    } else {
      // Finished the whole work — next time it starts over from the top.
      progress = {
        ...progress,
        works: { ...progress.works, [reading.key]: { section: 0, para: 0 } },
      };
      saveReadingProgress(progress);
      const title = reading.title;
      reading = null;
      showChooser(`Finished ${title}! Pick something new to read.`);
      return false;
    }
    startParagraph();
    saveBookmark();
    return true;
  }

  function handleInput() {
    if (!reading || !passage) return;
    // Typing is single-line prose; newlines never count.
    if (els.input.value.includes("\n")) els.input.value = els.input.value.replace(/\n/g, "");
    const typed = els.input.value;
    if (paraStartedAt == null && typed.length > 0) paraStartedAt = performance.now();

    const analysis = analyzePassage(typed, passage);
    const fresh = newlyCreditedWords(analysis, credited);
    if (fresh.length) {
      let chars = 0;
      for (const w of fresh) {
        credited.add(w.index);
        chars += w.chars;
      }
      paraCreditedChars += chars;
      sittingWords += fresh.length;
      onCredit?.({
        chars,
        words: fresh.length,
        title: reading.title,
        section: currentSection()?.title ?? "",
        source: reading.source,
        url: reading.url,
      });
    }

    renderPassage(typed);
    if (analysis.complete && !advanceTimer) {
      advanceTimer = setTimeout(() => {
        advanceTimer = null;
        advance();
      }, PARAGRAPH_ADVANCE_MS);
    }
  }

  els.input.addEventListener("input", handleInput);
  els.input.addEventListener("paste", (event) => event.preventDefault());
  els.input.addEventListener("drop", (event) => event.preventDefault());
  els.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  els.reader.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, select, a")) return;
    event.preventDefault();
    focusInput();
  });
  els.skip.addEventListener("click", () => {
    advance();
    focusInput();
  });
  els.change.addEventListener("click", () => showChooser());
  els.close.addEventListener("click", close);
  els.chooserClose.addEventListener("click", close);

  // ── Rendering ─────────────────────────────────────────────────────────────

  function renderPassage(typed = els.input.value) {
    if (!reading) return;
    const sec = currentSection();
    els.source.textContent = reading.title;
    els.source.title = reading.author ? `${reading.title} — ${reading.author}` : reading.title;
    if (reading.url) els.source.href = reading.url;

    const states = charStates(typed, passage);
    let html = "";
    for (let i = 0; i < passage.length; i++) {
      html += `<span class="tp-${states[i] ?? "rem"}">${escapeHtml(passage[i])}</span>`;
    }
    els.passage.innerHTML = html;

    // Keep the caret line in view inside the scrolling passage box (the box is
    // position: relative, so offsetTop is measured from its top).
    const cur = els.passage.querySelector(".tp-cur");
    if (cur) {
      const top = cur.offsetTop;
      const box = els.passage.clientHeight;
      if (top < els.passage.scrollTop || top > els.passage.scrollTop + box - 28) {
        els.passage.scrollTop = Math.max(0, top - box / 3);
      }
    } else if (!typed.length) {
      els.passage.scrollTop = 0;
    }

    // WPM only once there's enough to measure, so it never flashes nonsense.
    const elapsed = paraStartedAt == null ? 0 : performance.now() - paraStartedAt;
    const wpm = elapsed >= MIN_WPM_SAMPLE_MS ? Math.round(wordsPerMinute(paraCreditedChars, elapsed)) : null;
    const paraLabel = `¶ ${paraIdx + 1}/${sec.paragraphs.length}`;
    els.stats.textContent = `${wpm == null ? "—" : wpm} WPM · ${sittingWords} words · ${paraLabel}`;
  }

  // The section picture nearest the paragraph you're on (if the article has any).
  function renderFigure() {
    const imgs = currentSection()?.images ?? [];
    if (!imgs.length) {
      els.figure.hidden = true;
      els.figureImg.removeAttribute("src");
      return;
    }
    let best = imgs[0];
    let bestD = Infinity;
    for (const img of imgs) {
      const d = Math.abs((img.paraHint ?? 0) - paraIdx);
      if (d < bestD) {
        best = img;
        bestD = d;
      }
    }
    if (els.figureImg.getAttribute("src") !== best.url) {
      els.figureImg.src = best.url;
      els.figureImg.alt = best.caption || "";
    }
    els.figureCaption.textContent = best.caption || "";
    els.figure.hidden = false;
  }
  els.figureImg.addEventListener("error", () => {
    els.figure.hidden = true;
  });

  return { open, close, isOpen, openArticle, openBook, showChooser };
}
