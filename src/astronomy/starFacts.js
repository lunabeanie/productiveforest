// Supplemental, hand-authored star data — merged into the star-click panel.
//
// The bundled catalog (catalog.json) only carries position, brightness, and
// spectral class. Everything richer the panel can show — distance, mass,
// radius, luminosity, temperature, age, a description, and multi-star / planet
// *system* breakdowns — lives HERE and is keyed to a catalog star at runtime.
// It is renderer-only flavor text: it never touches game state, and there is no
// build step. Edit this file, reload the page, done.
//
// ─────────────────────────────────────────────────────────────────────────────
// HOW TO ADD DATA  (you only ever edit STAR_FACTS below)
//
//   1. Find the star's Hipparcos number — the `hip` field in catalog.json
//      (e.g. Sirius = 32349). That number, AS A STRING, is the key.
//        • No Hipparcos number? Key by  'hd:<number>'  (Henry Draper id) or
//          'name:<Exact Catalog Name>'  instead. Lookup tries hip → hd → name.
//   2. Copy the Sirius block, paste it under your new key, fill in what you know,
//      and DELETE any field you don't have. EVERY FIELD IS OPTIONAL — the panel
//      renders only what's present, in the order defined by the *_FIELDS arrays.
//   3. Reload the forest page. That's it.
//
// To add a brand-new KIND of fact (say "rotation period"), add one line to the
// matching *_FIELDS array below and start using the key in STAR_FACTS — the
// panel picks it up automatically.
// ─────────────────────────────────────────────────────────────────────────────

// Physical-property rows for the star itself, in display order.
//   key    — property name on a STAR_FACTS entry
//   label  — left-hand label shown in the panel
//   unit   — text appended after the value (omit / '' for none)
//   digits — fixed decimal places (omit to print the number exactly as typed)
// Units use solar baselines: M☉ = solar masses, R☉ = solar radii,
// L☉ = solar luminosities. Distance is in light-years, age in Gyr (billions of
// years), temperature in kelvin.
export const STAR_FACT_FIELDS = [
  { key: 'distance',    label: 'Distance',    unit: ' ly' },
  { key: 'mass',        label: 'Mass',        unit: ' M☉' },
  { key: 'radius',      label: 'Radius',      unit: ' R☉' },
  { key: 'luminosity',  label: 'Luminosity',  unit: ' L☉' },
  { key: 'temperature', label: 'Temperature', unit: ' K' },
  { key: 'age',         label: 'Age',         unit: ' Gyr' },
];

// Per-component rows shown for each star in a multi-star `system.stars` entry.
export const SYSTEM_STAR_FIELDS = [
  { key: 'spect',       label: 'Class' },
  { key: 'mass',        label: 'Mass',        unit: ' M☉' },
  { key: 'radius',      label: 'Radius',      unit: ' R☉' },
  { key: 'luminosity',  label: 'Luminosity',  unit: ' L☉' },
  { key: 'note',        label: 'Type' },
];

// Per-planet rows shown for each `system.planets` entry. Planet units use
// Earth baselines: M⊕ = Earth masses, R⊕ = Earth radii; period in days,
// distance (semi-major axis) in AU.
export const PLANET_FIELDS = [
  { key: 'mass',     label: 'Mass',     unit: ' M⊕' },
  { key: 'radius',   label: 'Radius',   unit: ' R⊕' },
  { key: 'period',   label: 'Period',   unit: ' d' },
  { key: 'distance', label: 'Distance', unit: ' AU' },
  { key: 'note',     label: 'Notes' },
];

export const STAR_FACTS = {
  // ─── Sirius · α Canis Majoris (HIP 32349) — fully filled EXAMPLE ───
  '32349': {
    distance: 8.6,
    mass: 2.06,
    radius: 1.71,
    luminosity: 25.4,
    temperature: 9940,
    age: 0.24,
    description:
      'The brightest star in the night sky. A hot white main-sequence star ' +
      'orbited by a faint white-dwarf companion, Sirius B ("the Pup").',
    system: {
      // starCount / planetCount default to the array lengths below if omitted.
      // Set either explicitly to override the headline number (e.g. a known
      // planet you haven't listed individually yet).
      planetCount: 0,
      stars: [
        { name: 'Sirius A', spect: 'A1V', mass: 2.06, radius: 1.71,   luminosity: 25.4,  note: 'Main sequence' },
        { name: 'Sirius B', spect: 'DA2', mass: 1.02, radius: 0.0084, luminosity: 0.056, note: 'White dwarf' },
      ],
      planets: [
        // { name: 'Example b', mass: 1.2, radius: 1.1, period: 88, distance: 0.4, note: 'rocky' },
      ],
    },
  },

  // ─── Nearby bright systems (distances in light-years, masses in M☉) ───
  // Only stars that actually appear in catalog.json are listed — faint red /
  // brown dwarfs from the same neighbourhood aren't in the naked-eye catalog,
  // so they're never clickable. Data: "List of nearest stars" (J2000).

  // Alpha Centauri A · Rigil Kentaurus (HIP 71683) — primary of the nearest
  // triple system. A & B share the same system breakdown.
  '71683': {
    distance: 4.34,
    mass: 1.079,
    description:
      'The Sun-like primary of Alpha Centauri, the nearest star system to our ' +
      'own. Bound with the orange dwarf Toliman (B) and the faint red dwarf ' +
      'Proxima Centauri (C), the closest individual star to the Sun.',
    system: {
      starCount: 3,
      stars: [
        { name: 'Rigil Kentaurus (A)', spect: 'G2V', mass: 1.079, note: 'Sun-like primary' },
        { name: 'Toliman (B)', spect: 'K1V', mass: 0.909, note: 'Orange dwarf' },
        { name: 'Proxima Centauri (C)', spect: 'M5.5Ve', mass: 0.122, note: 'Red dwarf flare star' },
      ],
      planets: [
        { name: 'Proxima b', note: 'Confirmed (2016), habitable-zone' },
        { name: 'Proxima d', note: 'Confirmed (2025)' },
        { name: 'Alpha Centauri Ab', note: 'Directly-imaged habitable-zone candidate (2021)' },
      ],
    },
  },
  // Alpha Centauri B · Toliman (HIP 71681).
  '71681': {
    distance: 4.34,
    mass: 0.909,
    description:
      'The orange-dwarf secondary of Alpha Centauri, slightly cooler and ' +
      'smaller than the Sun. A proposed planet "b" was refuted in 2015.',
    system: {
      starCount: 3,
      stars: [
        { name: 'Rigil Kentaurus (A)', spect: 'G2V', mass: 1.079, note: 'Sun-like primary' },
        { name: 'Toliman (B)', spect: 'K1V', mass: 0.909, note: 'Orange dwarf' },
        { name: 'Proxima Centauri (C)', spect: 'M5.5Ve', mass: 0.122, note: 'Red dwarf flare star' },
      ],
      planets: [
        { name: 'Toliman b', note: 'Refuted (2015)' },
      ],
    },
  },
  // Procyon A (HIP 37279) — binary with a white dwarf.
  '37279': {
    distance: 11.46,
    mass: 1.499,
    description:
      'A bright yellow-white subgiant, the eighth-brightest star in the night ' +
      'sky, orbited by a faint white-dwarf companion, Procyon B.',
    system: {
      planetCount: 0,
      stars: [
        { name: 'Procyon A', spect: 'F5IV–V', mass: 1.499, note: 'Subgiant' },
        { name: 'Procyon B', spect: 'DQZ', mass: 0.602, note: 'White dwarf' },
      ],
    },
  },
  // Altair (HIP 97649) — single, rapidly rotating star.
  '97649': {
    distance: 16.73,
    mass: 1.79,
    description:
      'A rapidly rotating white main-sequence star, visibly flattened by its ' +
      'spin. One of the three vertices of the Summer Triangle.',
  },
  // Achird · Eta Cassiopeiae A (HIP 3821) — Sun-like binary.
  '3821': {
    distance: 19.33,
    mass: 0.972,
    description:
      'A nearby Sun-like star (Eta Cassiopeiae A) paired with a cooler ' +
      'orange-dwarf companion in a centuries-long orbit.',
    system: {
      stars: [
        { name: 'Achird (A)', spect: 'G3V', mass: 0.972, note: 'Sun-like' },
        { name: 'Eta Cassiopeiae B', spect: 'K7V', mass: 0.57, note: 'Orange dwarf' },
      ],
    },
  },
  // Tau Ceti (HIP 8102) — single Sun-like star with a debris disk + planets.
  '8102': {
    distance: 11.91,
    mass: 0.783,
    description:
      'A single Sun-like star with a wide debris disk and evidence for several ' +
      'planets — a longtime target in the search for life.',
    system: {
      planetCount: 4,
      planets: [
        { name: 'Tau Ceti e', note: 'Near the habitable zone' },
        { name: 'Tau Ceti f', note: 'Outer habitable zone' },
        { name: 'Tau Ceti g', note: 'Confirmed' },
        { name: 'Tau Ceti h', note: 'Confirmed' },
      ],
    },
  },
  // Delta Pavonis (HIP 99240) — bright Sun-like subgiant.
  '99240': {
    distance: 19.89,
    mass: 1.051,
    description:
      'A bright Sun-like subgiant, frequently cited as one of the most ' +
      'promising nearby targets for hosting life. Has one candidate planet.',
  },
  // Ran · Epsilon Eridani (HIP 16537) — young K dwarf with dust disks.
  '16537': {
    distance: 10.47,
    mass: 0.82,
    description:
      'A young orange dwarf encircled by multiple dust disks — the nearest ' +
      'star known to host a planet.',
    system: {
      planets: [
        { name: 'AEgir (b)', note: 'Confirmed gas giant (2000)' },
        { name: 'Epsilon Eridani c', note: 'Candidate (2002)' },
      ],
    },
  },
  // 82 G. Eridani · HD 20794 (HIP 15510) — small-planet system + dust disks.
  '15510': {
    distance: 19.70,
    mass: 0.70,
    description:
      'A nearby Sun-like star with hot and cold dust disks and a compact ' +
      'system of small, low-mass planets.',
    system: {
      planetCount: 3,
      planets: [
        { name: '82 G. Eridani b', note: 'Confirmed' },
        { name: '82 G. Eridani c', note: 'Confirmed' },
        { name: '82 G. Eridani d', note: 'Confirmed' },
      ],
    },
  },
  // Keid · 40 Eridani A (HIP 19849) — triple system with a famous white dwarf.
  '19849': {
    distance: 16.33,
    mass: 0.84,
    description:
      'The primary of the 40 Eridani triple system, accompanied by an easily ' +
      'observed white dwarf (B) and a red-dwarf flare star (C).',
    system: {
      starCount: 3,
      stars: [
        { name: 'Keid (A)', spect: 'K0.5V', mass: 0.84, note: 'Orange dwarf' },
        { name: '40 Eridani B', spect: 'DA4', mass: 0.573, note: 'White dwarf' },
        { name: '40 Eridani C', spect: 'M4V', mass: 0.2036, note: 'Red dwarf' },
      ],
    },
  },
  // Alsafi · Sigma Draconis (HIP 96100) — single nearby dwarf.
  '96100': {
    distance: 18.80,
    mass: 0.85,
    description: 'A nearby single orange-to-yellow dwarf, slightly cooler than the Sun.',
  },
  // 36 Ophiuchi (HIP 84405) — triple orange-dwarf system. The catalog stores a
  // second component under HD 155886, keyed below.
  '84405': {
    distance: 19.42,
    mass: 0.85,
    description: 'Part of the 36 Ophiuchi system, a trio of orange dwarfs bound together.',
    system: {
      starCount: 3,
      stars: [
        { name: '36 Ophiuchi A', spect: 'K1.5V', mass: 0.85 },
        { name: '36 Ophiuchi B', spect: 'K1V', mass: 0.85 },
        { name: '36 Ophiuchi C', spect: 'K5V', mass: 0.71 },
      ],
    },
  },
  'hd:155886': {
    distance: 19.42,
    mass: 0.85,
    description: 'A component of the 36 Ophiuchi system, a trio of nearby orange dwarfs.',
    system: {
      starCount: 3,
      stars: [
        { name: '36 Ophiuchi A', spect: 'K1.5V', mass: 0.85 },
        { name: '36 Ophiuchi B', spect: 'K1V', mass: 0.85 },
        { name: '36 Ophiuchi C', spect: 'K5V', mass: 0.71 },
      ],
    },
  },
};

// Find the hand-authored facts for a catalog star, or null. Tries the
// Hipparcos id, then the Henry Draper id, then the catalog name.
export function factsForStar(star) {
  if (!star) return null;
  if (star.hip != null && STAR_FACTS[String(star.hip)]) return STAR_FACTS[String(star.hip)];
  if (star.hd != null && STAR_FACTS['hd:' + star.hd]) return STAR_FACTS['hd:' + star.hd];
  if (star.name && STAR_FACTS['name:' + star.name]) return STAR_FACTS['name:' + star.name];
  return null;
}

// Format one value for display per its field spec: optional fixed decimals,
// then the unit suffix. Returns null for missing values so callers skip the row.
export function formatFactValue(value, field) {
  if (value == null || value === '') return null;
  const text = typeof value === 'number' && field && field.digits != null
    ? value.toFixed(field.digits)
    : String(value);
  return text + ((field && field.unit) || '');
}

// Resolve the headline "N stars / N planets" counts for a system, falling back
// to the listed-array lengths when an explicit count isn't given.
export function systemCounts(system) {
  if (!system) return { starCount: null, planetCount: null };
  const stars = Array.isArray(system.stars) ? system.stars : [];
  const planets = Array.isArray(system.planets) ? system.planets : [];
  return {
    starCount: system.starCount != null ? system.starCount : (stars.length || null),
    planetCount: system.planetCount != null ? system.planetCount : (planets.length || null),
  };
}
