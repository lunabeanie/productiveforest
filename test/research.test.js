import { test } from "node:test";
import assert from "node:assert/strict";

import {
  RESEARCH_SCHEMAS,
  RESEARCH_CATEGORIES,
  schemaFor,
  wikipediaUrl,
  WIKI_TITLES,
  starKey,
  itemKeyFor,
  entryKey,
  prefillValues,
  filledBlankCount,
  entryComplete,
  defaultResearchProgress,
  normalizeResearchProgress,
  busyBadgeCount,
  setEntryValues,
  lockInEntry,
} from "../src/research/research.js";

test("every schema leads with a multiline Neat fact blank", () => {
  for (const cat of RESEARCH_CATEGORIES) {
    const schema = schemaFor(cat);
    assert.ok(schema, `schema exists for ${cat}`);
    const first = schema.blanks[0];
    assert.equal(first.key, "neat", `${cat} starts with neat fact`);
    assert.ok(first.multiline, `${cat} neat fact is multiline`);
  }
});

test("wikipediaUrl pins plant/animal types via the override map", () => {
  assert.equal(wikipediaUrl("plant", "rose"), "https://en.wikipedia.org/wiki/Rose");
  assert.equal(wikipediaUrl("plant", { type: "blossom" }), "https://en.wikipedia.org/wiki/Cherry_blossom");
  assert.equal(wikipediaUrl("animal", "bunny"), "https://en.wikipedia.org/wiki/Rabbit");
  assert.equal(wikipediaUrl("animal", "eldritch-horror"), "https://en.wikipedia.org/wiki/Lovecraftian_horror");
});

test("wikipediaUrl falls back to the type name when unmapped", () => {
  assert.equal(wikipediaUrl("plant", "marigold"), "https://en.wikipedia.org/wiki/marigold");
});

test("wikipediaUrl derives star + messier titles", () => {
  assert.equal(wikipediaUrl("star", { name: "Sirius" }), "https://en.wikipedia.org/wiki/Sirius");
  assert.equal(wikipediaUrl("star", { name: "Alpha Centauri" }), "https://en.wikipedia.org/wiki/Alpha_Centauri");
  assert.equal(wikipediaUrl("star", { hip: 12345 }), null); // unnamed → no article
  assert.equal(wikipediaUrl("messier", { id: "M31" }), "https://en.wikipedia.org/wiki/Messier_31");
  assert.equal(wikipediaUrl("messier", "M1"), "https://en.wikipedia.org/wiki/Messier_1");
});

test("every plant/animal type in the WIKI maps is non-empty", () => {
  for (const cat of ["plant", "animal"]) {
    for (const [type, title] of Object.entries(WIKI_TITLES[cat])) {
      assert.ok(title && title.length, `${cat}:${type} has a title`);
    }
  }
});

test("starKey prefers hip, then hd, then name", () => {
  assert.equal(starKey({ hip: 32349, hd: 48915, name: "Sirius" }), "hip:32349");
  assert.equal(starKey({ hd: 48915, name: "Sirius" }), "hd:48915");
  assert.equal(starKey({ name: "Sirius" }), "name:Sirius");
  assert.equal(starKey({}), null);
});

test("itemKeyFor + entryKey build composite keys per category", () => {
  assert.equal(itemKeyFor("plant", "rose"), "rose");
  assert.equal(itemKeyFor("animal", { type: "fox" }), "fox");
  assert.equal(itemKeyFor("star", { hip: 32349 }), "hip:32349");
  assert.equal(itemKeyFor("messier", { id: "M42" }), "M42");
  assert.equal(entryKey("plant", "rose"), "plant:rose");
});

test("prefillValues pulls known fields and formats numbers", () => {
  const star = prefillValues("star", { distance: 8.6, spect: "A0m...", mag: -1.44, con: "CMa", conFull: "Canis Major" });
  assert.deepEqual(star, { distance: "8.6 ly", mag: "-1.44", con: "Canis Major" });
  // distance is omitted (blank) when the game doesn't know it
  assert.equal(prefillValues("star", { mag: 2, con: "CMa" }).distance, "");

  const m = prefillValues("messier", { type: "Globular cluster", con: "Aqr", mag: 6.5, sizeArcmin: 16 });
  assert.equal(m.type, "Globular cluster");
  assert.equal(m.con, "Aqr"); // no conFull → raw code
  assert.equal(m.mag, "6.5");
  assert.equal(m.size, "16′");
});

test("entryComplete requires every blank; optional fields never gate", () => {
  const schema = RESEARCH_SCHEMAS.star;
  assert.equal(filledBlankCount({}, schema), 0);
  assert.equal(entryComplete({ neat: "Brightest star in the sky" }, schema), false);
  // both required blanks (neat + spectral class) filled → complete, no optionals
  const done = { neat: "Brightest star in the sky", spect: "A1V" };
  assert.equal(filledBlankCount(done, schema), 2);
  assert.equal(entryComplete(done, schema), true);
  // whitespace-only does not count
  assert.equal(entryComplete({ neat: "x", spect: "   " }, schema), false);
});

test("normalizeResearchProgress repairs junk and keeps strings only", () => {
  const norm = normalizeResearchProgress({
    entries: {
      "plant:rose": { values: { family: "Rosaceae", bad: 5 }, locked: "yes", completedAt: 123 },
      junk: null,
      "star:bad": "nope",
    },
  });
  assert.deepEqual(Object.keys(norm.entries), ["plant:rose"]);
  assert.deepEqual(norm.entries["plant:rose"].values, { family: "Rosaceae" });
  assert.equal(norm.entries["plant:rose"].locked, true);
  assert.equal(norm.entries["plant:rose"].completedAt, 123);
  assert.deepEqual(normalizeResearchProgress(null), { entries: {} });
});

test("busyBadgeCount counts only locked-and-complete entries", () => {
  const progress = {
    entries: {
      "star:hip:1": { values: { spect: "M1V", neat: "close" }, locked: true },
      "star:hip:2": { values: { spect: "M1V" }, locked: true }, // locked but incomplete
      "star:hip:3": { values: { spect: "M1V", neat: "x" }, locked: false }, // complete but not locked
    },
  };
  assert.equal(busyBadgeCount(progress), 1);
  assert.equal(busyBadgeCount(defaultResearchProgress()), 0);
});

test("setEntryValues is an immutable draft upsert (no lock)", () => {
  const p0 = defaultResearchProgress();
  const p1 = setEntryValues(p0, "plant:rose", { family: "Rosaceae" });
  assert.notEqual(p1, p0);
  assert.equal(p0.entries["plant:rose"], undefined); // original untouched
  assert.equal(p1.entries["plant:rose"].locked, false);
  assert.deepEqual(p1.entries["plant:rose"].values, { family: "Rosaceae" });
});

test("lockInEntry locks only when complete and stamps the time", () => {
  const schema = RESEARCH_SCHEMAS.star;
  const incomplete = lockInEntry(defaultResearchProgress(), "star:hip:1", { spect: "M1V" }, schema, 999);
  assert.equal(incomplete.entries["star:hip:1"], undefined); // unchanged

  const complete = lockInEntry(
    defaultResearchProgress(),
    "star:hip:1",
    { spect: "M1V", neat: "close" },
    schema,
    999,
  );
  assert.equal(complete.entries["star:hip:1"].locked, true);
  assert.equal(complete.entries["star:hip:1"].completedAt, 999);
  assert.equal(busyBadgeCount(complete), 1);
});
