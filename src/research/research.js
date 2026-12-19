// Research Journal ("Busy Badges") — pure rules.
//
// A research/journaling layer over the collectibles already in the game: plants
// (Almanac), animals (Animals window), and sky objects (named stars + Messier
// deep-sky objects). Each item shows some PRE-FILLED fields (data the game
// already has) and some BLANK fields the player fills in after reading a
// specific linked Wikipedia article, plus a free-text "Neat fact". When every
// blank is filled the player can lock the entry in and earn one Busy Badge.
//
// This module is PURE: no DOM, no chrome.*, no Date, no network — the same
// discipline as src/core/* and the other rules modules. Presentation lives in
// src/newtab/research-panel.js; persistence in the storage adapter. Busy Badges
// are only a tracked count for now (no shop/sink yet).
//
// Field-design note: rather than author per-item field lists, each category has
// a fixed schema split into `prefill` (read-only, from existing data), `blanks`
// (required to research — gate the badge), and `optional` (variable data such as
// a star's radius that not every item has — never gates completion). The "Neat
// fact" is just the last blank.

export const RESEARCH_SCHEMAS = {
  plant: {
    label: "Plant",
    prefill: [
      { key: "common", label: "Common name" },
      { key: "category", label: "Type" },
    ],
    // "Neat fact" comes first by design — find something fun before the data.
    blanks: [
      { key: "neat", label: "Neat fact", hint: "Anything that caught your eye", multiline: true },
      { key: "family", label: "Family", hint: "e.g. Rosaceae" },
      { key: "region", label: "Native range", hint: "Where it grows naturally" },
      { key: "season", label: "Bloom / season", hint: "When it flowers or fruits" },
    ],
    optional: [],
  },
  animal: {
    label: "Animal",
    prefill: [{ key: "common", label: "Common name" }],
    blanks: [
      { key: "neat", label: "Neat fact", hint: "Anything that caught your eye", multiline: true },
      { key: "classOrder", label: "Class / order", hint: "e.g. Mammalia · Rodentia" },
      { key: "habitat", label: "Habitat", hint: "Where it lives" },
      { key: "diet", label: "Diet", hint: "What it eats" },
    ],
    optional: [{ key: "lifespan", label: "Lifespan", hint: "Typical years in the wild" }],
  },
  star: {
    label: "Star",
    // Distance + magnitude are data the game already knows (distance also shows
    // in the click tooltip). Spectral class moved to a blank — it's something to
    // look up. "Neat fact" leads the blanks.
    prefill: [
      { key: "distance", label: "Distance" },
      { key: "mag", label: "Magnitude" },
      { key: "con", label: "Constellation" },
    ],
    blanks: [
      { key: "neat", label: "Neat fact", hint: "Anything that caught your eye", multiline: true },
      { key: "spect", label: "Spectral class", hint: "e.g. A1V, M2Iab" },
    ],
    optional: [
      { key: "mass", label: "Mass", hint: "In solar masses (M☉)" },
      { key: "radius", label: "Radius", hint: "In solar radii (R☉)" },
      { key: "temperature", label: "Surface temp", hint: "Kelvin" },
    ],
  },
  messier: {
    label: "Deep-sky object",
    prefill: [
      { key: "type", label: "Type" },
      { key: "con", label: "Constellation" },
      { key: "mag", label: "Magnitude" },
      { key: "size", label: "Apparent size" },
    ],
    blanks: [
      { key: "neat", label: "Neat fact", hint: "Anything that caught your eye", multiline: true },
      { key: "distance", label: "Distance", hint: "Light-years from Earth" },
      { key: "discovered", label: "Discovered by", hint: "Who first catalogued it (and when)" },
    ],
    optional: [],
  },
};

export const RESEARCH_CATEGORIES = Object.keys(RESEARCH_SCHEMAS);

export function schemaFor(category) {
  return RESEARCH_SCHEMAS[category] ?? null;
}

// ── Wikipedia links ─────────────────────────────────────────────────────────
// Plant/animal types are generic engine names (e.g. "blossom", "shrub",
// "eldritch-horror"), so they're pinned to a real article by hand. Stars derive
// from their proper name; Messier objects from their catalogue number.

export const WIKI_TITLES = {
  plant: {
    tree: "Tree", birch: "Birch", maple: "Maple", oak: "Oak", apple: "Apple",
    willow: "Willow", blossom: "Cherry_blossom", pine: "Pine",
    flower: "Bellis_perennis", tulip: "Tulip", sunflower: "Common_sunflower",
    rose: "Rose", lavender: "Lavandula", cleome: "Cleome", dandelion: "Taraxacum",
    shrub: "Shrub", berry: "Berry", fern: "Fern", peony: "Peony", lilac: "Syringa",
    delphinium: "Delphinium", mushroom: "Mushroom", grass: "Poaceae",
  },
  animal: {
    squirrel: "Squirrel", bunny: "Rabbit", fox: "Fox", butterfly: "Butterfly",
    bumblebee: "Bumblebee", hedgehog: "Hedgehog", deer: "Deer",
    cardinal: "Northern_cardinal", owl: "Owl", songbird: "Songbird", frog: "Frog",
    fairy: "Fairy", "eldritch-horror": "Lovecraftian_horror",
  },
};

function wikiTitleFromName(name) {
  return String(name).trim().replace(/\s+/g, "_");
}

// Resolve the exact Wikipedia article URL for an item, or null when we can't pin
// one (e.g. an unnamed star). Linking to one exact page is what lets the player
// gather data without guessing the wrong species/object.
export function wikipediaUrl(category, item) {
  const title = wikipediaPageName(category, item);
  if (!title) return null;
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;
}

// The same article as a readable title ("Northern cardinal"), for loading it
// into the typing panel. Null when wikipediaUrl would be null.
export function wikipediaTitle(category, item) {
  const page = wikipediaPageName(category, item);
  return page ? page.replace(/_/g, " ") : null;
}

function wikipediaPageName(category, item) {
  let title = null;
  if (category === "plant" || category === "animal") {
    const type = typeof item === "string" ? item : item?.type;
    title = WIKI_TITLES[category]?.[type] || (type ? wikiTitleFromName(type) : null);
  } else if (category === "star") {
    const name = typeof item === "string" ? item : item?.name;
    title = name ? wikiTitleFromName(name) : null;
  } else if (category === "messier") {
    const id = typeof item === "string" ? item : item?.id;
    const m = id && /^M(\d+)$/.exec(id);
    title = m ? `Messier_${m[1]}` : null;
  }
  return title || null;
}

// ── Item keys ───────────────────────────────────────────────────────────────

// A stable per-star key (the catalog has no single id field). Tries Hipparcos,
// then Henry Draper, then the proper name — mirrors factsForStar in starFacts.js.
export function starKey(star) {
  if (!star) return null;
  if (star.hip != null) return `hip:${star.hip}`;
  if (star.hd != null) return `hd:${star.hd}`;
  if (star.name) return `name:${star.name}`;
  return null;
}

export function itemKeyFor(category, item) {
  if (item == null) return null;
  if (category === "plant" || category === "animal") {
    return typeof item === "string" ? item : item?.type ?? null;
  }
  if (category === "star") return starKey(item);
  if (category === "messier") return typeof item === "string" ? item : item?.id ?? null;
  return null;
}

// Composite progress key: "category:itemKey".
export function entryKey(category, itemKey) {
  return `${category}:${itemKey}`;
}

// ── Pre-filled values ───────────────────────────────────────────────────────
// Best-effort pull from the item's own fields. Constellation accepts a resolved
// full name (`conFull`) when the caller has one, falling back to the raw code.

export function prefillValues(category, item) {
  if (!item) return {};
  switch (category) {
    case "plant":
      return { common: item.common ?? "", category: item.category ?? "" };
    case "animal":
      return { common: item.common ?? "" };
    case "star":
      return {
        // Distance is auto-known from starFacts (passed in by the caller) when
        // available; spectral class is now a blank, not prefill.
        distance: item.distance != null && item.distance !== "" ? `${item.distance} ly` : "",
        mag: item.mag != null ? Number(item.mag).toFixed(2) : "",
        con: item.conFull ?? item.con ?? "",
      };
    case "messier":
      return {
        type: item.type ?? "",
        con: item.conFull ?? item.con ?? "",
        mag: item.mag != null ? Number(item.mag).toFixed(1) : "",
        size: item.size ?? (item.sizeArcmin != null ? `${item.sizeArcmin}′` : ""),
      };
    default:
      return {};
  }
}

// ── Completion + progress ───────────────────────────────────────────────────

function nonEmpty(value) {
  return String(value ?? "").trim() !== "";
}

// How many required blanks are filled.
export function filledBlankCount(values, schema) {
  if (!schema) return 0;
  const v = values || {};
  return schema.blanks.reduce((n, f) => n + (nonEmpty(v[f.key]) ? 1 : 0), 0);
}

// True once every required blank (incl. the Neat fact) is non-empty.
export function entryComplete(values, schema) {
  if (!schema) return false;
  return schema.blanks.every((f) => nonEmpty((values || {})[f.key]));
}

export function defaultResearchProgress() {
  return { entries: {} };
}

// Sanitize saved/foreign data into the canonical shape. Drops junk, keeps only
// string values, coerces flags.
export function normalizeResearchProgress(raw) {
  const out = { entries: {} };
  const entries = raw && typeof raw === "object" ? raw.entries : null;
  if (entries && typeof entries === "object") {
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== "object") continue;
      const values = {};
      if (entry.values && typeof entry.values === "object") {
        for (const [k, val] of Object.entries(entry.values)) {
          if (typeof val === "string") values[k] = val;
        }
      }
      out.entries[key] = {
        values,
        locked: !!entry.locked,
        completedAt: typeof entry.completedAt === "number" ? entry.completedAt : null,
      };
    }
  }
  return out;
}

// One Busy Badge per locked-and-complete entry. Completeness is recomputed
// against the schema so a stale `locked` flag can't inflate the count.
export function busyBadgeCount(progress) {
  const entries = progress?.entries || {};
  let n = 0;
  for (const [key, entry] of Object.entries(entries)) {
    if (!entry?.locked) continue;
    const schema = RESEARCH_SCHEMAS[key.split(":")[0]];
    if (schema && entryComplete(entry.values, schema)) n++;
  }
  return n;
}

// Immutable upsert of an entry's draft values (does not lock). Returns a NEW
// progress object.
export function setEntryValues(progress, key, values) {
  const base = progress?.entries || {};
  const prev = base[key] || { values: {}, locked: false, completedAt: null };
  return {
    ...progress,
    entries: { ...base, [key]: { ...prev, values: { ...values } } },
  };
}

// Immutable lock-in: saves values, marks locked + records completedAt. Only
// succeeds when the entry is complete; otherwise returns the progress unchanged.
// `now` is injected (module stays Date-free).
export function lockInEntry(progress, key, values, schema, now) {
  if (!entryComplete(values, schema)) return progress;
  const base = progress?.entries || {};
  return {
    ...progress,
    entries: {
      ...base,
      [key]: { values: { ...values }, locked: true, completedAt: now ?? null },
    },
  };
}
