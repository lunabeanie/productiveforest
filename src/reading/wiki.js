// Ported from Starlight Meadow. Loads Wikipedia articles as typeable sections.
// Wikipedia article fetcher with consecutive named Sections, related page links,
// clean ASCII prose normalization, and structured offline fallbacks.

export const PRESET_TOPICS = [
  { title: 'Octopus', tag: 'Nature' },
  { title: 'Roman Empire', tag: 'History' },
  { title: 'Volcano', tag: 'Science' },
  { title: 'Jazz', tag: 'Music' },
  { title: 'Chess', tag: 'Games' },
  { title: 'Constellation', tag: 'Space' },
  { title: 'Samurai', tag: 'History' },
  { title: 'Coffee', tag: 'Culture' },
];

const CURATED_RANDOM_FALLBACKS = [
  'Octopus',
  'Roman Empire',
  'Volcano',
  'Jazz',
  'Chess',
  'Constellation',
  'Samurai',
  'Coffee',
  'Aurora',
  'Honey bee',
  'Silk Road',
  'Lighthouse',
  'Coral reef',
  'Viking Age',
  'Library of Alexandria',
  'Origami',
  'Bioluminescence',
  'Pompeii',
  'Great Barrier Reef',
  'Machu Picchu',
  'Monarch butterfly',
  'Northern lights',
  'Geyser',
  'Nautilus',
  'Firefly',
  'Renaissance',
  'Cathedral',
  'Glacier',
  'Bonsai',
  'Milky Way',
  'Hummingbird',
  'Alchemy',
  'Stonehenge',
  'Jellyfish',
  'Telescope',
  'Tea',
  'Stained glass',
  'Labyrinth',
  'Fireworks',
  'Solar eclipse',
];

export function pickRandomStarterTopic() {
  let last = '';
  try {
    last = localStorage.getItem('productive-forest:last-starter') || '';
  } catch {}
  const pool = CURATED_RANDOM_FALLBACKS.filter((t) => t !== last);
  const list = pool.length ? pool : CURATED_RANDOM_FALLBACKS;
  const pick = list[Math.floor(Math.random() * list.length)];
  try {
    localStorage.setItem('productive-forest:last-starter', pick);
  } catch {}
  return pick;
}

export const FALLBACK_ARTICLES = {
  Octopus: {
    related: ['Squid', 'Cuttlefish', 'Nautilus', 'Camouflage', 'Kraken'],
    sections: [
      {
        title: 'Overview',
        text: `An octopus is a soft-bodied, eight-limbed mollusc of the order Octopoda. Around 300 species are recognized, and the order is grouped within the class Cephalopoda with squids, cuttlefish, and nautiloids. Like other cephalopods, an octopus is bilaterally symmetric with two eyes and a beaked mouth at the center point of the eight limbs.`,
      },
      {
        title: 'Anatomy',
        text: `The soft body can radically alter its shape, enabling octopuses to squeeze through small gaps. They trail their eight appendages behind them as they swim. The siphon is used both for respiration and for locomotion, by expelling a jet of water. Octopuses have three hearts: two pump blood through the gills, while the third circulates blood to the rest of the body.`,
      },
      {
        title: 'Intelligence',
        text: `Octopuses have a complex nervous system and excellent sight, and are among the most intelligent and behaviorally diverse of all invertebrates. Roughly two-thirds of an octopus's neurons are found in the nerve cords of its arms. The arms show a wide variety of complex reflex actions that persist even when they have no input from the brain.`,
      },
      {
        title: 'Defense',
        text: `Strategies to defend themselves against predators include the expulsion of ink, the use of camouflage and threat displays, the ability to jet quickly through the water and hide, and even deceit. Specialized skin cells allow them to shift color and texture within a fraction of a second. All octopuses are venomous, though only the blue-ringed octopuses are known to be deadly to humans.`,
      },
      {
        title: 'Mythology',
        text: `Octopuses appear in mythology as sea monsters like the Kraken of Norway and the Akkorokamui of the Ainu, and probably the Gorgon of ancient Greece. A battle with an octopus appears in Victor Hugo's book Toilers of the Sea, inspiring other works across literature and film.`,
      },
    ],
  },
  'Roman Empire': {
    related: ['Julius Caesar', 'Byzantine Empire', 'Colosseum', 'Aqueduct', 'Augustus'],
    sections: [
      {
        title: 'Overview',
        text: `The Roman Empire was the post-Republican state of ancient Rome following Octavian's assumption of sole rule in 27 BC. It included territory across Europe, North Africa, and Western Asia, and was ruled by emperors. The fall of the Western Roman Empire in 476 AD conventionally marks the end of classical antiquity.`,
      },
      {
        title: 'Pax Romana',
        text: `The first two centuries of the Empire saw a period of unprecedented stability and prosperity known as the Pax Romana, meaning Roman Peace. Rome reached its greatest territorial extent under Trajan in 117 AD, stretching from Scotland to Mesopotamia. Trade flourished across the Mediterranean under a single currency and legal system.`,
      },
      {
        title: 'Engineering',
        text: `Roman engineering left a lasting mark across the continent. Paved roads linked distant legions to the capital, while stone aqueducts carried fresh spring water over valleys into crowded cities. Public baths, amphitheaters, and forums became the daily center of urban life across the provinces.`,
      },
    ],
  },
  Volcano: {
    related: ['Magma', 'Plate tectonics', 'Ring of Fire', 'Pompeii', 'Geyser'],
    sections: [
      {
        title: 'Overview',
        text: `A volcano is a rupture in the crust of a planetary-mass object, such as Earth, that allows hot lava, volcanic ash, and gases to escape from a magma chamber below the surface. On Earth, volcanoes are most often found where tectonic plates are diverging or converging, and most of this activity happens underwater.`,
      },
      {
        title: 'Hazards',
        text: `Volcanic eruptions can pose many hazards beyond the immediate vicinity of the peak. Volcanic ash is a serious threat to jet aircraft, where fine particles can melt inside hot engines. Large eruptions can also cool Earth's atmosphere as sulfuric droplets reflect sunlight back into space.`,
      },
      {
        title: 'Fertility',
        text: `Historically, huge eruptions have triggered volcanic winters and famines. Yet volcanic soils are also among the richest on Earth. Over centuries, weathered lava breaks down into dark minerals that support dense forests, vineyards, and farms along dormant slopes.`,
      },
    ],
  },
};

export function normalizeProse(raw, keepTechnicalSymbols = false) {
  let text = raw || '';
  text = text.replace(/\[[^\]]{1,40}\]/g, '');
  text = text.replace(/\([^()]*[ˈˌɪʊəɛɔæŋθðʃʒɑɒʌɾː][^()]*\)/g, '');
  if (!keepTechnicalSymbols) {
    text = text.replace(
      /\([^()]*(?:listen|pronunciation|pl\.:|pl\.|plural:|Greek:|Latin:|lit\.|IPA|French:|German:|Japanese:|Chinese:|Arabic:|Ancient Greek|IUPAC|CAS|formula|MW\b)[^()]*\)/gi,
      ''
    );
    // Strip technical / chemical-formula parentheticals like (C6H12O6) or (2,3-dimethyl...)
    text = text.replace(/\(([^()]{1,60})\)/g, (full, inner) => {
      const trimmed = inner.trim();
      if (!trimmed) return '';
      // Keep simple years/ranges like (1969) or (1890-1945) or clean everyday words
      if (/^\d{3,4}(?:\s*[-–]\s*\d{2,4})?$/.test(trimmed)) return full;
      if (/[=\/\\\[\]{}|^~]/.test(trimmed)) return '';
      if ((trimmed.match(/-/g) || []).length >= 2) return '';
      if (/[A-Z][a-z]?\d/.test(trimmed) || /\d[A-Za-z]/.test(trimmed)) return '';
      return full;
    });
  } else {
    text = text.replace(/\([^()]*(?:listen|pronunciation|IPA)[^()]*\)/gi, '');
  }
  text = text.replace(/\(\s*[,;:\-–—]*\s*\)/g, '');
  text = text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
  text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  text = text.replace(/[^\x20-\x7E\n]/g, '');
  text = text
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/[ \t]{2,}/g, ' ');
  return text.trim();
}

function isReadableTypingSentence(s, keepTechnicalSymbols = false) {
  if (s.length < 24) return false;
  if (keepTechnicalSymbols) {
    // Allow chemical formulas, parentheses, hyphens, and numbers — only reject broken markup
    if (/[~|\\{}<>@#]/.test(s)) return false;
    const openP = (s.match(/\(/g) || []).length;
    const closeP = (s.match(/\)/g) || []).length;
    if (openP !== closeP || openP > 4) return false;
    const nonSpace = s.replace(/\s/g, '');
    if (!nonSpace.length) return false;
    const letters = (nonSpace.match(/[a-zA-Z]/g) || []).length;
    if (letters / nonSpace.length < 0.45) return false;
    return true;
  }

  // Reject math, code, chemical notation, or ugly brackets
  if (/[=^~|\\{}\[\]<>@#*+]/.test(s)) return false;

  const openP = (s.match(/\(/g) || []).length;
  const closeP = (s.match(/\)/g) || []).length;
  if (openP !== closeP || openP > 1) return false;

  const nonSpace = s.replace(/\s/g, '');
  if (!nonSpace.length) return false;
  const letters = (nonSpace.match(/[a-zA-Z]/g) || []).length;
  const digits = (nonSpace.match(/[0-9]/g) || []).length;
  if (letters / nonSpace.length < 0.72) return false;
  if (digits / nonSpace.length > 0.12) return false;

  const tokens = s.split(/\s+/);
  for (const tok of tokens) {
    // Parentheses embedded inside a word, e.g. 2-(dimethylamino)ethyl or poly(methyl)
    if (/[a-zA-Z0-9][()]|[()][a-zA-Z0-9]/.test(tok.replace(/^\(/, '').replace(/\)[.,;:!?]*$/, ''))) {
      return false;
    }
    const core = tok.replace(/^["'(]+|["'),.;:!?]+$/g, '');
    if (!core) continue;
    // Reject insanely long jargon / IUPAC chemical words
    if (core.length > 20) return false;
    // Reject multi-hyphen chemical/technical chains (allow normal 1-hyphen words like eight-limbed or short 2-hyphen like up-to-date)
    const hyphens = (core.match(/-/g) || []).length;
    if (hyphens >= 3 || (hyphens >= 2 && (core.length >= 15 || /\d/.test(core)))) {
      return false;
    }
    // Reject mixed letters+digits like CH3, C6H12O6, 2-methyl, 1,3-diene (allow ordinals/decades/basic units)
    if (/[a-zA-Z]/.test(core) && /\d/.test(core)) {
      const okMixed = /^\d{1,4}(?:st|nd|rd|th|s|BC|AD|km|cm|mm|kg|mg|m|g|ft|lb|mph)$/i.test(core);
      if (!okMixed) return false;
    }
  }
  return true;
}

function splitLongSentence(sentence, maxLen) {
  if (sentence.includes('; ')) {
    const parts = sentence.split('; ').map((p) => p.trim());
    if (parts.every((p) => p.length >= 24 && p.length <= maxLen + 20)) {
      return parts.map((p, idx) => (idx < parts.length - 1 ? p + ';' : p));
    }
  }
  const mid = Math.floor(sentence.length / 2);
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 28; i < sentence.length - 28; i++) {
    if (sentence[i] === ',' && sentence[i + 1] === ' ') {
      const dist = Math.abs(i - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }
  if (bestIdx !== -1) {
    return [sentence.slice(0, bestIdx + 1).trim(), sentence.slice(bestIdx + 2).trim()];
  }
  const spaceIdx = sentence.indexOf(' ', mid);
  if (spaceIdx > 25 && spaceIdx < sentence.length - 25) {
    return [sentence.slice(0, spaceIdx).trim(), sentence.slice(spaceIdx + 1).trim()];
  }
  return [sentence];
}

export function extractParagraphs(cleanedText, keepTechnicalSymbols = false) {
  const rawParas = cleanedText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 30);

  const paragraphs = [];
  const abbrev =
    /\b(Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|ca|approx|No|Vol|Ch|Fig|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec|U\.S|U\.K|B\.C|A\.D)\.$/i;

  for (const para of rawParas) {
    const alphaCount = (para.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / para.length < (keepTechnicalSymbols ? 0.45 : 0.65)) continue;

    const rawParts = para.split(/(?<=[.!?])\s+(?=[A-Z"'])/);
    const merged = [];
    for (const part of rawParts) {
      if (merged.length > 0 && abbrev.test(merged[merged.length - 1])) {
        merged[merged.length - 1] += ' ' + part;
      } else {
        merged.push(part);
      }
    }

    const cleanSents = [];
    for (let s of merged) {
      s = s.replace(/\s+/g, ' ').trim();
      if ((s.match(/"/g) || []).length % 2 === 1) s = s.replace(/"/g, '');
      if (!isReadableTypingSentence(s, keepTechnicalSymbols)) continue;
      cleanSents.push(s);
    }
    if (!cleanSents.length) continue;

    // Keep real paragraphs intact (flowing naturally with Spaces between sentences!).
    // Only split very long paragraphs (> 520 chars) cleanly at full sentence boundaries.
    let buf = '';
    for (const s of cleanSents) {
      if (buf && buf.length + 1 + s.length > 520) {
        paragraphs.push(buf);
        buf = s;
      } else {
        buf = buf ? `${buf} ${s}` : s;
      }
    }
    if (buf) paragraphs.push(buf);
  }
  return paragraphs;
}

export function extractSentences(cleanedText) {
  const paragraphs = cleanedText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 30);

  const sentences = [];
  const abbrev =
    /\b(Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|ca|approx|No|Vol|Ch|Fig|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec|U\.S|U\.K|B\.C|A\.D)\.$/i;

  for (const para of paragraphs) {
    const alphaCount = (para.match(/[a-zA-Z]/g) || []).length;
    if (alphaCount / para.length < 0.65) continue;

    const rawParts = para.split(/(?<=[.!?])\s+(?=[A-Z"'])/);
    const merged = [];
    for (const part of rawParts) {
      if (merged.length > 0 && abbrev.test(merged[merged.length - 1])) {
        merged[merged.length - 1] += ' ' + part;
      } else {
        merged.push(part);
      }
    }

    for (let s of merged) {
      s = s.replace(/\s+/g, ' ').trim();
      if ((s.match(/"/g) || []).length % 2 === 1) s = s.replace(/"/g, '');
      if (!isReadableTypingSentence(s)) continue;
      sentences.push(s);
    }
  }
  return sentences;
}

/**
 * Parse raw Wikipedia extract (exsectionformat=wiki) into consecutive named Sections!
 */
export function parseWikipediaSections(rawText, keepTechnicalSymbols = false) {
  if (!rawText) return [];
  const skipTitles =
    /^(see also|references|notes|external links|further reading|bibliography|sources|citations|gallery|footnotes|works cited|explanatory notes)$/i;

  const lines = rawText.split('\n');
  const rawSections = [];
  let curTitle = 'Overview';
  let curBuf = [];
  let stopped = false;

  for (const line of lines) {
    const hMatch = line.match(/^==\s*([^=]+?)\s*==\s*$/);
    if (hMatch) {
      // Top-level == Section ==
      if (curBuf.length > 0) {
        rawSections.push({ title: curTitle, raw: curBuf.join('\n') });
      }
      const nextTitle = hMatch[1].trim();
      if (skipTitles.test(nextTitle)) {
        stopped = true;
        break;
      }
      curTitle = nextTitle;
      curBuf = [];
    } else if (/^===+/.test(line)) {
      // Sub-heading: keep prose flowing inside the parent top-level section
      continue;
    } else {
      curBuf.push(line);
    }
  }
  if (!stopped && curBuf.length > 0) {
    rawSections.push({ title: curTitle, raw: curBuf.join('\n') });
  }

  // Clean each section and assign a unique short typeable command keyword
  const sections = [];
  const usedCmds = new Set();

  for (const sec of rawSections) {
    const cleaned = normalizeProse(sec.raw, keepTechnicalSymbols);
    const paragraphs = extractParagraphs(cleaned, keepTechnicalSymbols);
    if (paragraphs.length < 1) continue;
    const totalChars = paragraphs.reduce((acc, p) => acc + p.length, 0);
    if (totalChars < 80) continue;

    // Make a crisp lowercase 1-word keyword from the section title (e.g. "In mythology" -> "mythology")
    const words = sec.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'into'].includes(w));
    let cmd = words[0] || sec.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'part';
    if (cmd.length > 15) cmd = cmd.slice(0, 15);
    let baseCmd = cmd;
    let n = 2;
    while (usedCmds.has(cmd)) {
      cmd = `${baseCmd}${n++}`;
    }
    usedCmds.add(cmd);

    sections.push({
      title: sec.title,
      cmd,
      sentences: paragraphs, // Each entry is a real continuous Wikipedia paragraph!
      cursor: 0,
    });
  }

  return sections.slice(0, 10);
}

const WIKI_API_HEADERS = {
  'Api-User-Agent': 'ProductiveForest/3.0 (typing reader; Wikipedia CC BY-SA client)',
};

const WIKI_CC_LICENSE_NAME = 'CC BY-SA 4.0';
const WIKI_CC_LICENSE_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

function wikiArticleUrl(title) {
  return 'https://en.wikipedia.org/wiki/' + encodeURIComponent(String(title || '').trim().replace(/ /g, '_'));
}

const SKIP_IMG_RE =
  /(?:ambox|padlock|lock-|symbol_|wiki_letter|question_book|commons-logo|wiktionary|wikiquote|wikisource|wikibooks|wikinews|wikiversity|speaker_icon|loudspeaker|edit-clear|folder_hexa|magnify-clip|red_pog|blue_pog|green_pog|oojs_ui|icon_|stub|disambig|increase2|decrease2|steady2|star_full|star_empty|gnome-|crystal_clear|nuvola_|media-playback|audio|play_button)/i;

const DIAGRAM_IMG_RE =
  /(?:\.svg\.png|diagram|anatomy|scheme|schema|chart|graph|map|cross[_-]?section|structure|labeled|labelled|morphology|cycle|timeline|plan\b)/i;

function extractWikiFileTitle(imgEl, srcUrl) {
  // Prefer the enclosing <a href="/wiki/File:..."> link from Wikipedia HTML
  const link = imgEl?.closest?.('a[href]');
  if (link) {
    const href = link.getAttribute('href') || '';
    const m = href.match(/(?:\/wiki\/|\.\/)?(File:[^#?]+)/i);
    if (m && m[1]) {
      try {
        return decodeURIComponent(m[1]).replace(/_/g, ' ');
      } catch {
        return m[1].replace(/_/g, ' ');
      }
    }
  }

  // Fallback: extract original Wikimedia filename from upload.wikimedia.org URL
  if (srcUrl) {
    const thumbMatch = srcUrl.match(/\/thumb\/[^/]+\/[^/]+\/([^/?#]+)\/\d+px-/i);
    if (thumbMatch && thumbMatch[1]) {
      try {
        return 'File:' + decodeURIComponent(thumbMatch[1]).replace(/_/g, ' ');
      } catch {
        return 'File:' + thumbMatch[1].replace(/_/g, ' ');
      }
    }
    const directMatch = srcUrl.match(/\/wikipedia\/(?:commons|en)\/[^/]+\/[^/]+\/([^/?#]+)$/i);
    if (directMatch && directMatch[1]) {
      try {
        return 'File:' + decodeURIComponent(directMatch[1]).replace(/_/g, ' ');
      } catch {
        return 'File:' + directMatch[1].replace(/_/g, ' ');
      }
    }
  }
  return '';
}

function stripMetaHtml(rawHtml, maxLen = 42) {
  if (!rawHtml) return '';
  const doc = new DOMParser().parseFromString(String(rawHtml), 'text/html');
  let txt = (doc.body?.textContent || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:original uploader was|uploaded by|own work by|photo by|photograph by|image by|author:)\s*/i, '')
    .replace(/\s*\(talk\)\s*/gi, ' ')
    .replace(/\s*at\s+[a-z]{2,3}\.wikipedia(?:\.org)?\b/gi, '')
    .trim();
  if (txt.length > maxLen) {
    txt = txt.slice(0, maxLen - 1).trimEnd() + '…';
  }
  return txt;
}

function parseCommercialSafeCredit(info) {
  if (!info || !info.extmetadata) return null;
  const meta = info.extmetadata;

  // Reject any non-free / fair-use media
  const nonFree = String(meta.NonFree?.value || '').trim().toLowerCase();
  if (nonFree === 'true' || nonFree === '1' || nonFree === 'yes') return null;

  const shortName = stripMetaHtml(meta.LicenseShortName?.value || '', 48);
  const licenseCode = String(meta.License?.value || '').trim();
  const combined = `${shortName} ${licenseCode}`.toLowerCase();
  if (!shortName) return null;

  // Explicitly reject non-commercial, no-derivatives, fair use, or restricted licenses
  if (/(?:fair[\s-]*use|non[\s-]*free|non[\s-]*commercial|\bnc\b|(?:-| )nc(?:\b|-| )|no[\s-]*deriv|\bnd\b|(?:-| )nd(?:\b|-| )|all rights reserved)/i.test(combined)) {
    return null;
  }

  // Strict commercial-safe allowlist (Public Domain, CC0, CC BY, CC BY-SA, GFDL, MIT, BSD, Apache, FAL)
  const isAllowed =
    /\b(?:cc0|public\s*domain|pd(?:-[a-z0-9-]+)?|cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?|gfdl|mit|bsd|apache|free art license|fal)\b/i.test(
      shortName
    ) ||
    /^(?:cc0|pd|cc-by|cc-by-sa|gfdl|mit|bsd|apache|fal)/i.test(licenseCode);

  if (!isAllowed) return null;

  const isPublicDomain = /\b(?:public\s*domain|pd\b|cc0)\b/i.test(shortName);
  const artist =
    stripMetaHtml(meta.Artist?.value || '', 40) ||
    stripMetaHtml(meta.Attribution?.value || '', 40) ||
    (isPublicDomain ? '' : 'Wikimedia Commons');

  const rawLicUrl = String(meta.LicenseUrl?.value || '').trim();
  const licenseUrl = /^https?:\/\//i.test(rawLicUrl) ? rawLicUrl : '';
  const fileUrl = /^https?:\/\//i.test(info.descriptionurl || '') ? info.descriptionurl : '';
  const thumbUrl = /^https?:\/\//i.test(info.thumburl || '')
    ? info.thumburl
    : /^https?:\/\//i.test(info.url || '')
      ? info.url
      : '';
  const thumbAspect =
    info.thumbwidth > 0 && info.thumbheight > 0
      ? info.thumbwidth / info.thumbheight
      : info.width > 0 && info.height > 0
        ? info.width / info.height
        : 0;

  return {
    artist,
    licenseName: shortName,
    licenseUrl: licenseUrl || fileUrl,
    fileUrl,
    thumbUrl,
    thumbAspect,
  };
}

/**
 * Batch-query Wikimedia imageinfo extmetadata for a list of File: titles.
 * Returns a map of lowercase normalized File: title -> commercial-safe credit object (or null if unsafe).
 */
async function fetchImageLicenseCredits(fileTitles) {
  const result = new Map();
  const unique = Array.from(new Set(fileTitles.filter(Boolean)));
  if (unique.length === 0) return result;

  // MediaWiki supports up to 50 titles per query; batch in chunks of 40
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40);
    const url =
      'https://en.wikipedia.org/w/api.php?' +
      new URLSearchParams({
        action: 'query',
        titles: batch.join('|'),
        prop: 'imageinfo',
        iiprop: 'extmetadata|url|size',
        iiurlwidth: '960',
        redirects: '1',
        format: 'json',
        origin: '*',
      }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: WIKI_API_HEADERS });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const query = data?.query || {};

      // Build reverse alias chains from normalized + redirects so lookups match our original keys
      const aliases = new Map();
      const addAlias = (from, to) => {
        if (!from || !to) return;
        const kTo = to.toLowerCase();
        if (!aliases.has(kTo)) aliases.set(kTo, new Set());
        aliases.get(kTo).add(from.toLowerCase());
      };
      for (const n of query.normalized || []) addAlias(n.from, n.to);
      for (const r of query.redirects || []) addAlias(r.from, r.to);

      const pages = Object.values(query.pages || {});
      for (const page of pages) {
        const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
        const credit = parseCommercialSafeCredit(info);
        const key = (page.title || '').toLowerCase();
        if (!key) continue;
        result.set(key, credit);
        const set = aliases.get(key);
        if (set) {
          for (const alias of set) {
            result.set(alias, credit);
            const nested = aliases.get(alias);
            if (nested) {
              for (const n2 of nested) result.set(n2, credit);
            }
          }
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return result;
}

function normalizeWikiImgUrl(img) {
  let src = img.getAttribute('src') || '';
  const srcset = img.getAttribute('srcset') || '';
  // Prefer a crisp 1.5x or 2x thumbnail from srcset when available
  if (srcset) {
    const candidates = srcset
      .split(',')
      .map((s) => s.trim().split(/\s+/))
      .filter((p) => p[0]);
    if (candidates.length > 0) {
      src = candidates[candidates.length - 1][0];
    }
  }
  if (!src) return '';
  if (src.startsWith('//')) src = 'https:' + src;
  else if (src.startsWith('/')) src = 'https://en.wikipedia.org' + src;
  // Keep Wikimedia's genuine srcset/src URL intact (synthesizing arbitrary /640px- widths causes 404s)
  return src;
}

function cleanCaptionText(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('sup, .reference, .mw-editsection, style, script').forEach((n) => n.remove());
  return (clone.textContent || '')
    .replace(/\[[^\]]{1,24}\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/**
 * Fetch section-mapped Wikipedia illustrations & diagrams (with captions and paragraph positions).
 * Uses Wikipedia's action=parse HTML so every image maps accurately to its exact section & paragraph!
 */
export async function fetchWikipediaSectionImages(title) {
  const url =
    'https://en.wikipedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'parse',
      page: title,
      prop: 'text',
      redirects: '1',
      format: 'json',
      origin: '*',
    }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: WIKI_API_HEADERS });
    clearTimeout(timer);
    if (!res.ok) return {};
    const data = await res.json();
    const html = data?.parse?.text?.['*'];
    if (!html) return {};

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const root = doc.querySelector('.mw-parser-output') || doc.body;
    const bySection = {};
    const seenUrls = new Set();
    const collectedFileTitles = [];

    let curSec = 'overview';
    let paraCount = 0;

    const addImage = (secKey, imgEl, captionText, pIdx) => {
      if (!imgEl) return;
      const w = parseInt(imgEl.getAttribute('width') || '0', 10);
      const h = parseInt(imgEl.getAttribute('height') || '0', 10);
      if ((w > 0 && w < 85) || (h > 0 && h < 60)) return;
      const src = normalizeWikiImgUrl(imgEl);
      if (!src || SKIP_IMG_RE.test(src) || seenUrls.has(src)) return;
      const fileTitle = extractWikiFileTitle(imgEl, src);
      if (!fileTitle) return;
      seenUrls.add(src);
      collectedFileTitles.push(fileTitle);

      const alt = (imgEl.getAttribute('alt') || '').trim();
      const caption = captionText || alt || '';
      const isDiagram = DIAGRAM_IMG_RE.test(src) || DIAGRAM_IMG_RE.test(caption);
      const aspect = w > 0 && h > 0 ? w / h : 1.25;

      if (!bySection[secKey]) bySection[secKey] = [];
      bySection[secKey].push({
        url: src,
        fileTitle,
        caption,
        aspect,
        paraHint: pIdx,
        isDiagram,
      });
    };

    const children = Array.from(root.children);
    for (const node of children) {
      // Detect top-level <h2> section headings (both legacy <h2> and newer .mw-heading2 wrappers)
      const h2 = node.tagName === 'H2' ? node : node.classList?.contains('mw-heading2') ? node.querySelector('h2') : null;
      if (h2) {
        const clone = h2.cloneNode(true);
        clone.querySelectorAll('.mw-editsection').forEach((n) => n.remove());
        const heading = (clone.textContent || '').trim().toLowerCase();
        if (heading) {
          curSec = heading;
          paraCount = 0;
        }
        continue;
      }

      // Skip navigation boxes, reference lists, and collapsed tables
      if (
        node.classList?.contains('navbox') ||
        node.classList?.contains('reflist') ||
        node.classList?.contains('metadata') ||
        node.classList?.contains('sistersitebox')
      ) {
        continue;
      }

      if (node.tagName === 'P') {
        const txt = (node.textContent || '').trim();
        if (txt.length >= 45) paraCount++;
        continue;
      }

      // Infobox hero image(s) in Overview
      if (node.classList?.contains('infobox')) {
        const imgs = Array.from(node.querySelectorAll('img'));
        for (const imgEl of imgs) {
          const w = parseInt(imgEl.getAttribute('width') || '0', 10);
          if (w >= 140) {
            const capEl = imgEl.closest('td')?.querySelector('.infobox-caption') || node.querySelector('.infobox-caption');
            addImage('overview', imgEl, cleanCaptionText(capEl), 0);
            if ((bySection.overview?.length || 0) >= 2) break;
          }
        }
        continue;
      }

      // Standard Wikipedia <figure>, .thumb, .tmulti, and gallery items
      const figs = node.matches('figure, .thumb')
        ? [node]
        : Array.from(node.querySelectorAll('figure, .thumb, .gallerybox'));

      for (const fig of figs) {
        const capEl = fig.querySelector('figcaption, .thumbcaption, .gallerytext');
        const capText = cleanCaptionText(capEl);
        const imgs = Array.from(fig.querySelectorAll('img'));
        for (const imgEl of imgs) {
          addImage(curSec, imgEl, capText, paraCount);
        }
      }
    }

    // Verify licenses in a single batched Wikimedia query; drop any non-free or unverified files
    const creditMap = await fetchImageLicenseCredits(collectedFileTitles);
    const verifiedBySection = {};
    for (const [secKey, list] of Object.entries(bySection)) {
      const safe = [];
      for (const item of list) {
        const credit = creditMap.get(item.fileTitle.toLowerCase());
        if (!credit) continue;
        // Prefer Wikimedia's guaranteed-valid 960px thumbUrl (with original srcset URL as fallback)
        const bestUrl = credit.thumbUrl || item.url;
        const bestAspect = credit.thumbAspect || item.aspect;
        safe.push({
          ...item,
          url: bestUrl,
          fallbackUrl: item.url !== bestUrl ? item.url : '',
          aspect: bestAspect,
          credit,
        });
      }
      if (safe.length > 0) verifiedBySection[secKey] = safe;
    }

    return verifiedBySection;
  } catch {
    clearTimeout(timer);
    return {};
  }
}

/**
 * Fetch a Wikipedia article + its named Sections + related Wikipedia page links + section images.
 */
export async function fetchWikipediaArticle(title, opts = {}) {
  const keepTechnicalSymbols = !!opts.keepTechnicalSymbols;
  const trimmed = (title || 'Octopus').trim();
  const url =
    'https://en.wikipedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      prop: 'extracts|links',
      explaintext: '1',
      exsectionformat: 'wiki',
      plnamespace: '0',
      pllimit: 'max',
      redirects: '1',
      format: 'json',
      origin: '*',
      titles: trimmed,
    }).toString();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(url, { signal: controller.signal, headers: WIKI_API_HEADERS });
    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const pages = data?.query?.pages || {};
    const page = Object.values(pages)[0];
    if (!page || page.missing !== undefined || !page.extract) {
      throw new Error(`No Wikipedia article found for "${trimmed}"`);
    }

    const sections = parseWikipediaSections(page.extract, keepTechnicalSymbols);
    if (sections.length === 0) {
      throw new Error(`"${page.title}" is too short or technical (maybe a disambiguation page).`);
    }

    // Pick 5 interesting, clean related Wikipedia page titles
    const rawLinks = (page.links || [])
      .map((l) => l.title)
      .filter(
        (t) =>
          t &&
          t.length >= 3 &&
          t.length <= 24 &&
          !/[:()0-9]/.test(t) &&
          t.toLowerCase() !== page.title.toLowerCase() &&
          !/^(List of|ISBN|DOI|ISSN|Wayback|Bibcode|PMID|S2CID)/i.test(t)
      );
    // Shuffle raw links and pick up to 5 varied, unique-prefix Wikipedia page titles
    const shuffled = rawLinks.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const related = [];
    const seenCmd = new Set();
    for (const cand of shuffled) {
      const cmd = cand.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/)[0].slice(0, 11);
      if (!cmd || seenCmd.has(cmd)) continue;
      seenCmd.add(cmd);
      related.push(cand);
      if (related.length >= 5) break;
    }

    // Fetch section-mapped images in parallel (non-fatal if slow or blocked)
    const imgMap = await fetchWikipediaSectionImages(page.title).catch(() => ({}));
    for (const sec of sections) {
      const key = sec.title.trim().toLowerCase();
      sec.images = imgMap[key] || [];
    }

    return {
      title: page.title,
      articleUrl: wikiArticleUrl(page.title),
      licenseName: WIKI_CC_LICENSE_NAME,
      licenseUrl: WIKI_CC_LICENSE_URL,
      sections,
      related,
      source: 'wikipedia',
    };
  } catch (err) {
    const fbKeys = Object.keys(FALLBACK_ARTICLES);
    let fbKey = fbKeys.find((k) => k.toLowerCase() === trimmed.toLowerCase());
    if (!fbKey && opts.allowFallbackAny && fbKeys.length) {
      fbKey = fbKeys[Math.floor(Math.random() * fbKeys.length)];
    }
    if (fbKey) {
      const fb = FALLBACK_ARTICLES[fbKey];
      const rel = (fb.related || []).slice();
      for (let i = rel.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rel[i], rel[j]] = [rel[j], rel[i]];
      }
      const sections = fb.sections.map((s) => ({
        title: s.title,
        cmd: s.title.toLowerCase().replace(/[^a-z0-9]/g, ''),
        sentences: extractParagraphs(normalizeProse(s.text)),
        cursor: 0,
      }));
      return {
        title: fbKey,
        articleUrl: wikiArticleUrl(fbKey),
        licenseName: WIKI_CC_LICENSE_NAME,
        licenseUrl: WIKI_CC_LICENSE_URL,
        sections,
        related: rel,
        source: 'offline',
      };
    }
    throw err;
  }
}

const UNREADABLE_TITLE_RE =
  /(?:^(?:List|Index|Outline|Timeline|Glossary|Bibliography) of\b|\((?:disambiguation|chemistry|gene|protein|enzyme|compound|mineral|genus|species|molecule|drug|chemical)\)|\d|[^\x20-\x7E]|--)/i;

const UNREADABLE_INTRO_RE =
  /\b(?:chemical compound|organic compound|inorganic compound|molecular formula|molar mass|IUPAC|stereoisomer|enantiomer|functional group|chemical formula|gene that in humans|protein that in humans|is an enzyme|is a protein|is a gene|genus of|species of|subspecies of|family of|may refer to:|is a disambiguation)\b/i;

function scoreRandomCandidate(page) {
  const title = (page.title || '').trim();
  const raw = page.extract || '';
  if (!title || !raw || title.length > 42) return -1;
  if (UNREADABLE_TITLE_RE.test(title)) return -1;
  if ((title.match(/-/g) || []).length >= 2) return -1;
  if (UNREADABLE_INTRO_RE.test(raw.slice(0, 500))) return -1;

  const cleaned = normalizeProse(raw);
  if (cleaned.length < 300) return -1;
  const sentences = extractSentences(cleaned);
  if (sentences.length < 3) return -1;

  // Prefer rich, clean everyday English prose with minimal punctuation noise
  const joined = sentences.join(' ');
  const parens = (joined.match(/[()]/g) || []).length;
  const digits = (joined.match(/\d/g) || []).length;
  return sentences.length * 14 + Math.min(cleaned.length / 40, 20) - parens * 5 - digits * 1.5;
}

export async function fetchRandomWikipediaArticle() {
  for (let attempt = 0; attempt < 2; attempt++) {
    const url =
      'https://en.wikipedia.org/w/api.php?' +
      new URLSearchParams({
        action: 'query',
        generator: 'random',
        grnnamespace: '0',
        grnlimit: '20',
        prop: 'extracts',
        exintro: '1',
        exlimit: '20',
        explaintext: '1',
        format: 'json',
        origin: '*',
      }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(url, { signal: controller.signal, headers: WIKI_API_HEADERS });
    clearTimeout(timer);
    if (!res.ok) throw new Error('Could not reach Wikipedia');
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});

    const scored = pages
      .map((p) => ({ title: p.title, score: scoreRandomCandidate(p) }))
      .filter((c) => c.score > 25)
      .sort((a, b) => b.score - a.score);

    // Pick among the top 3 clean candidates so Random stays surprising & varied
    for (const cand of scored.slice(0, 3)) {
      try {
        const art = await fetchWikipediaArticle(cand.title);
        const totalChars = art.sections.reduce(
          (acc, s) => acc + s.sentences.reduce((a, p) => a + p.length, 0),
          0
        );
        if (totalChars >= 500) return art;
      } catch {
        // Try next candidate
      }
    }
  }

  const pick = CURATED_RANDOM_FALLBACKS[Math.floor(Math.random() * CURATED_RANDOM_FALLBACKS.length)];
  return fetchWikipediaArticle(pick);
}
