# AGENTS.md

This file is the single source of truth for coding-agent guidance in this
repository. Codex/ChatGPT read it by convention; Claude Code loads the same
content via an `@AGENTS.md` import in `CLAUDE.md`. **Make all documentation edits
here, not in `CLAUDE.md`.**

## Commands

```sh
# Run all unit tests (Node 18+ required, no install needed)
node --test
# or
npm test

# Run a single test FILE (pass a file path, not a directory)
node --test test/forest.test.js

# Run tests whose name matches a pattern
node --test --test-name-pattern="generateTheme"

# Dev preview (serves over http so ES module imports work)
node tools/serve.mjs
# open http://localhost:8123/src/newtab/newtab.html      # the forest viewer (settings are now an in-page panel, no separate options page)
# open http://localhost:8123/src/astronomy/viewer.html   # standalone star-map sandbox

# Rebuild the bundled astronomy data (one-time / when the source data changes).
# Order matters: the catalog must exist before constellations resolve against it.
node tools/build-catalog.mjs        # HYG CSV  -> src/astronomy/catalog.json
node tools/build-constellations.mjs # IAU lines -> src/astronomy/constellations.json
node tools/build-messier.mjs        # M1–M110  -> src/astronomy/messier.json
```

Important test gotcha: use `node --test` or `node --test test/<file>.js`.
Do not run `node --test test/`; passing the directory errors on Node 24.

To load in Chrome: `chrome://extensions` -> Developer mode -> Load unpacked ->
select this folder. The forest page opens on demand via the toolbar action or
`Alt+Shift+F` (rebindable at `chrome://extensions/shortcuts`); it is not a
new-tab override, despite the `src/newtab/` folder name.

## Architecture

The codebase has three strict layers. Keep these boundaries intact. Minigame
rules also follow Layer-1 discipline: `src/battle/battle.js`,
`src/eartraining/eartraining.js`, and `src/astronomy/astronomy.js` are pure,
Node-tested rules modules (no `chrome.*`/DOM/Canvas/`Date`) for the battle,
ear-training, and night-sky features — see "Battle rules module", "Ear-training
rules module", and "Astronomy module & night sky". The pattern for any new
mechanic: put its rules in a pure module with tests; keep only DOM/audio/canvas
in the page.

The service worker entry point is `src/background/background.js` (registered as
the MV3 module service worker in `manifest.json`): it opens the forest page on
toolbar/shortcut click and calls `register()` from `src/adapters/tracking.js`.

### Layer 1: Pure Core (`src/core/`)

No `chrome.*`, no DOM, no Canvas. Deterministic functions over plain
JSON-serializable data, tested in Node.

- `economy.js`: `PP_PER_MINUTE = 96`, `DRIP_MS = 8000`, `GROWTH_STEPS_PER_DRIP`, `ppFromActiveMs`, `spend(forest, pp, { maxSteps })`, `earn(state, pp, { maxSteps })`, `isForestComplete`, `prestige`, `UNLOCKABLE_PLANTS`.
  Tracking uses capped earns so real growth appears in small bursts; debug earns can stay uncapped. `GROWTH_STEPS_PER_DRIP` (= `round(PLOT_COUNT / 162)`, the count the 1-step/8s cadence was tuned at) scales the steps released per drip tick so the much larger ring field still fills in roughly the same wall-clock time; each step costs proportionally less PP (`GROWTH_COST_SCALE`), so PP drained per tick stays ~constant.
- `forest.js`: entity model, **looping ring** grid (`GRID_COLS = 104`, `GRID_ROWS = 7`, ~4 screens wide; `WORLD_WIDTH = GRID_COLS * 28`; no trimmed corners — a ring has no edges), deterministic growth ordered by a **seeded golden-ratio sweep around the ring** (`buildPlots`) so pioneers appear evenly all the way around and densify (not centre-out), plus some full-field scatter plantings, per-forest theming, unlock-gated plants, layout migration for older saves (`FOREST_LAYOUT_VERSION = 6`), and the single source of plant taxonomy in `PLANT_CATEGORIES`. `TREE_OLD_GROWTH_CHANCE = 0.2` gates which tree-category entities may exceed stage 2; maturity is capped to `0..1` against the normal mature-tree baseline, so old-growth stages are bonus visual detail, not required for completion.
- `tracking.js`: pure event-bounded session reducer. `MAX_FLUSH_MS = 120_000` caps sleep/suspend farming.
- `whitelist.js`: default whitelist/blacklist plus exact, subdomain, and wildcard matching.
- `rng.js`: mulberry32 PRNG, `mixSeed`, `hashString`.
- `productivity.js`: pure contribution/time formatting helpers shared by the
  settings panel and reward detail views (`ppToMinutes`,
  `formatPPDuration`, `mainDomainFromHost` for subdomain-stripped display, and
  `summarizeContributions`). Time is always derived from PP via `PP_PER_MINUTE`,
  never tracked directly. Tested in `test/productivity.test.js`.

Current plants:
- Base: `tree`, `shrub`, `flower`, `tulip`, `grass`.
- Prestige unlocks: `birch`, `maple`, `blossom`, `pine`, `sunflower`, `rose`, `lavender`, `cleome`, `berry`, `fern`, `dandelion`.
  `dandelion` is a 5-stage flower whose stage-4 poof ball detaches and floats
  around the scene (renderer-only effect) for the rest of the growth cycle.
- `cleome` is a 4-stage prestige flower: palmate seedling, rising bud, first
  spider-flower bloom, then a tall raceme with whiskery stamens and seed pods.
- Growth stages: tree-category plants have 5 authored stages, but about 80%
  stop at stage 2 and about 20% are old-growth eligible for stages 3/4. Most
  flowers/bushes are 2 stages, with special multi-stage flowers like
  `dandelion` and `cleome`; grass is 1 stage.
- `maxStageForEntity(forest, entity)` is the effective cap used by growth
  planning and completion. Future tree-category additions inherit the old-growth
  rule unless changed deliberately.

### Layer 2: Adapters (`src/adapters/`)

The only place `chrome.*` is called.

- `storage.js`: `chrome.storage.local`/`session` reads, writes, subscriptions, and local dev fallbacks for game state, status, whitelist, blacklist, focus settings, task mode, session, productivity contributions (current-cycle + lifetime), and the viewer-side battle party (`loadBattleParty`/`saveBattleParty`/`subscribeBattleParty`).
- `tracking.js`: service-worker brain and single writer of game state. It resolves the current earning mode, computes accrued time, converts to PP, spends growth, applies blacklist withering, prestiges, and persists. Writes are serialized through an async lock. It also attributes each earn to a productivity source (Focus domain vs Task activity) and accumulates the contribution summaries.

Tracking cadence:
- **Open-page gate (privacy):** tracking and growth happen **only while a forest
  page is open in some tab**. Every `flush()` first checks `isForestPageOpen()`
  (a `chrome.tabs.query` for the newtab URL — chosen over a page heartbeat because
  it stays accurate even when Chrome throttles/freezes a backgrounded forest
  tab's timers, and fails *closed* if the tabs API is unavailable). With no forest
  page open, the qualifying domain is forced to `null` (closing any in-progress
  session, crediting only the small tail up to that flush) and growth release is
  skipped — so a forest left closed accrues nothing and nothing grows in the
  background. `chrome.tabs.onRemoved` also triggers a flush so closing the last
  forest tab stops tracking immediately (the active-tab case already re-evaluates
  via `onActivated`; this covers a closed *background* forest tab too).
- Recurring Chrome alarm period is `TRACKING_ALARM_PERIOD_MINUTES = 0.5` (30 seconds, Chrome's minimum recurring alarm interval).
- The alarm (and tab/idle events) accrue PP and bank it in `state.pp` (no immediate spending — `maxSteps: 0`) — but only when a forest page is open (per the gate above).
- Growth is released on a separate drip cadence: `DRIP_MS = 8000` (a drip tick every 8 seconds). Each tick releases `GROWTH_STEPS_PER_DRIP` steps (`maxSteps: stepsDue * GROWTH_STEPS_PER_DRIP`), scaled to the ring's plot count so the larger world still fills in ~30–40 min. While the forest page is **open**, `newtab.js` sends a `grow-tick` message to the SW every 8 s and the SW calls `_releaseGrowthUnlocked(now)`; the 30 s alarm also releases growth while a forest page is open (covering a forest tab sitting in the **background**, whose own `grow-tick` pauses while hidden). While **no forest page is open**, growth does **not** release and the drip clock is held at `now` (so no backlog builds up to burst-release on the next open). `lastGrowAt` (persisted in `chrome.storage.session`) tracks when the last release happened; the backlog is capped at `DRIP_MS * 8`.
- Task Mode uses the same PP rate but ignores normal Focus Options while active — it is still subject to the open-page gate, so a task timer running with every forest tab closed earns nothing (closing the forest always stops tracking).

UI pages drive the worker through `chrome.runtime` messages (the worker stays the single writer): `debug-earn`, `debug-reset`, `start-task-mode` (carries `durationMinutes` + `name`), and `cancel-task-mode`.

### Layer 3: Render + UI

- `src/render/sprites.js`: palette and text-grid pixel sprites. `.` is transparent; every other character must be in `PALETTE`. Creature sprites have two animation frames.
- `src/render/gfx.js`: pure pixel/color helpers shared by the scene renderer and sky renderer (clamp/lerp/smoothstep, hex color mixing, alpha strings). No DOM, Canvas, or `chrome.*`.
- `src/sky/atmosphere.js`: pure sky lighting + weather model, Node-tested in `test/atmosphere.test.js`. Exports `DAY_NIGHT_CYCLE_MS`, `SKY_RESUME_MS`, `atmosphereAt`, `cloudCoverAt`, `skyPhaseAt`, and `lerpCircularPhase`. The lighting phase (day/night/dawn/dusk) is intentionally separate from the celestial sphere phase so dev lighting overrides do not freeze real sky rotation, and manual sky exploration can pause/resume cleanly.
- `src/render/sky.js`: Canvas backdrop renderer created with `createSkyRenderer(ctx)`. It owns sky painting and interaction state: multi-stop day/dusk/night gradients, blocky sun/moon/stars, real catalog stars, constellation lines, Messier objects, layered parallax clouds, cloud-cover override, final atmosphere tint, sky zoom, drag-to-pan manual mode, and resume-to-real-time interpolation. `setWorldAzimuth(deg)` aims the sky to match the player's facing around the world ring (driven by the land-turn pan; one full loop of the ring = one full 360° turn) — independent of and additive to the stargaze look-around (`skyAzOffset`), and untouched by its resume easing. The **sun** (like the moon and stars) is projected through `currentSkyLook`, so it arcs through a real sky position and leaves view when you turn away from it (still daytime — lighting is time-based, not direction-based); **clouds** drift with your facing too, with per-layer parallax depth, wrapping over their drift span. It consumes the pure model from `src/sky/atmosphere.js` and astronomy helpers/data from `src/astronomy/astronomy.js`; it never touches game state or `chrome.*`.
- `src/render/renderer.js`: Canvas scene renderer. The world is a **looping ring** ~`RING_SCREENS` (4) screens wide; the camera frames one screen-wide slice (`VIEW_WIDTH = WORLD_WIDTH / RING_SCREENS`) and the player drags the land to turn around the ring. A `worldHeading` (world units, `[0, WORLD_WIDTH)`) offsets the camera, and `project` draws every entity/creature at its **shortest wrapped offset** to the heading, so the seam is invisible and a full drag-around returns to the start; items off the slice are culled. It owns creature runtime state (free-roam now **wraps** `wx` around the ring instead of bouncing), painter-sorts by world Y, draws ground + plants + creatures + renderer-only effects, and delegates all backdrop/tint/celestial work to `src/render/sky.js` (driving `sky.setWorldAzimuth` from the heading so the sky turns with the land). Runtime-only visual effects (no game-state writes, reset on forest seed change — which also resets `worldHeading` to 0) live in closure-level state: `strippedBerryIds`, `poofParticles`, `noteParticles`, and battle floating text. It exposes the renderer-only `renderer.battle.*` API (battle locks `worldHeading` to 0 and disables pan, framing both sides in one slice) plus pan controls `panWorld`/`getHeading`/`setHeading`/`getHorizonY`/`isBattleActive` and thin sky-control proxies: `setStarCatalog`/`setConstellationCatalog`/`setMessierCatalog`, `setStarLabels`/`setShowConstellationLines`/`setShowMessier`, `setDayNightPhase`/`setCloudCoverOverride`, and `setStargaze`/`setSkyZoom`/`beginSkyInteraction`/`resumeSkyAutomation`/`panSky`. All of it is renderer-only and never touches game state.
- `src/newtab/newtab.js`: forest viewer. It never writes game state directly in extension mode; debug `+PP`, reset, and the dev **Unlock All** button go through the service worker (or local fallback). Shows Task Mode countdown, PP-disabled warning, the plant-only Almanac HUD modal, the Animals/Party window, and the Battle minigame. Almanac/Animals entries are clickable/expandable (sprite, unlock date, per-reward productivity history); each creature is its own row keyed by id, so duplicates of a type show individually. It `fetch`es the three astronomy JSONs and feeds them to the renderer, and wires the night-sky HUD controls (Messier, star-labels, constellation-lines toggles, the sky-zoom slider, drag-to-pan, resume rotation, and dev lighting/weather buttons). **Canvas drags are region-gated** (`renderer.getHorizonY()`): pressing **above** the horizon (or while stargazing) explores the **sky** (`panSky`); pressing **below** the horizon turns the **world** (`panWorld`), scrolling the ring and rotating the sky with it. A land turn never opens the stargaze rail, and pan is disabled while a battle is staged (`renderer.isBattleActive()`). It is **decomposed into per-feature panel modules** rather than holding all UI itself: `almanac-panel.js`, `animals-panel.js`, `battle-controller.js`, `eartraining-panel.js`, `settings-panel.js` (in-forest settings overlay: rate readout, whitelist, Focus Options, Task Mode, and the "Your Productivity" lifetime summary — the same controls as the options page, surfaced via the HUD ⚙ button), `creature-popup.js` (click an animal in the forest or battle to see its name, sprite, HP, ability/passive descriptions, and live buffs/debuffs), `onboarding.js` (the first-run tutorial — see below), and `reward-detail.js` (shared sprite + history detail view). `newtab.js` stays the thin host that loads/subscribes state and constructs the panels; the self-contained ear-training and battle minigames never touch game state.
- **Settings live in-forest, not on a separate options page.** There is no
  `src/options/` page anymore (the manifest declares no options UI); its controls
  moved into `src/newtab/settings-panel.js`, opened via the HUD ⚙ button.
  Whitelist edits save immediately; Focus Options use pending state and apply only
  on "Save Settings". Task Mode requires a non-empty Activity name before "Lock In
  Task" enables. A "Your Productivity" card renders the lifetime contribution
  summary (total/focus/task time plus a per-activity and per-main-domain
  breakdown). The same card strips subdomains to the main domain for display.
  **Card order (A7):** the Focus Options / Task Mode card sits **above** the
  whitelist ("What should we count?") card. The panel ends with a danger-styled
  **Reset Progress** card (`#settings-reset-progress-btn`, `.scard--danger`) that
  wipes all saved progress behind a **double confirmation**.
- **Pixel UI theme**: every menu/button/window on both pages shares a retro
  pixel-art skin — stepped notched-corner outlines (clip-path), hard 2px ink
  borders, inset bevels, zero border-radius, hard offset drop shadows, and the
  bundled Press Start 2P font (`src/newtab/fonts/`, OFL license included) for
  chrome text (body copy keeps readable fonts). It lives as a clearly-marked
  **override layer appended to the end of `newtab.css`** (the single stylesheet
  now that the options page is gone)
  ("PIXEL THEME") that only touches visual treatment; layout/behavior rules in
  the upper sections stay authoritative. Shared palette/clip-paths are `--px-*`
  custom properties on `:root`. New UI should reuse those variables and the
  existing button/panel recipes rather than inventing one-off styles.
- **Type scale**: every `font-size` in `newtab.css` is a `--fs-*` token defined
  on `:root` (e.g. `--fs-7`, `--fs-12`), never a raw px value. The tokens are
  legibility-bumped from the original hardcoded sizes (smallest text gains the
  most, since the tiny Press Start 2P chrome was unreadable on laptops) and all
  multiply a single `--ui-scale` master knob — raise it to enlarge ALL game text
  uniformly. New UI must use these tokens so sizing stays consistent everywhere.

## Current State Shape

```js
{
  version: 1,
  pp: number,
  totalPPEarned: number,
  prestigeCount: number,
  creatures: [
    // unlockedAt = ms timestamp; history = that forest's contribution summary
    // (or null for pre-feature rewards). Types cycle through PRESTIGE_CREATURES.
    { id: number, type: string, unlockedAt: number, history: object|null }
  ],
  unlockedPlants: string[],
  // Per-plant-unlock log, parallel to creatures, for Almanac detail views.
  plantHistory: [{ type: string, unlockedAt: number, history: object|null }],
  forest: {
    version: 1,
    seed,
    stepCount,
    nextId,
    unlockedPlants: string[],
    theme: { weights: { type: number }, category, featured },
    plots: [{ x, y }], // ring grid (104x7), golden-ratio fill order around the ring
    entities: [{ id, type, stage, plot }]
  }
}
```

Stored separately:

- `blacklist`: distracting domains; defaults to `["facebook.com"]`. Exact,
  subdomain, and wildcard matching mirror whitelist rules.
- `focusSettings`: `{ idleTracker, whitelistTracking, taskDuration, idleEnabled, idleThreshold }`.
  `idleEnabled` is retained for compatibility and is kept aligned with `idleTracker`; the visible UI is `idleTracker`, `whitelistTracking`, `idleThreshold`, and Task Mode duration.
- `taskMode`: `{ endsAt: number | null, name?: string }`, stored in `storage.local` so an active timer (and its activity name) survives browser restart.
- `contributions` (`productive-forest:contributions`): the current prestige cycle's productivity summary. Cleared on prestige (after being snapshotted onto the reward) and on debug reset.
- `lifetime` (`productive-forest:lifetime`): the same shape, accumulated for all time and never auto-cleared. Both use:
  `{ focusPP: number, domains: [{ domain, pp }], tasks: [{ name, pp }] }`.
  `focusPP` is idle-tracker/unattributed focus PP; `domains` stores full hostnames internally (the settings panel's "Your Productivity" card strips subdomains to the main domain for display); `tasks` accumulates PP per Task Mode activity name. Time is derived from PP via `PP_PER_MINUTE`, not tracked directly.
- `battle-party` (`productive-forest:battle-party`): viewer-side only, an array of creature ids selected for the battle minigame (capped at 5). Owned by `newtab.js`, not the service worker; never affects core game state. See "Battle, Party & Animals Window".
- `onboarding` (`productive-forest:onboarding`): viewer-side first-run flag (`loadOnboarding`/`saveOnboarding`/`subscribeOnboarding`). Marks whether the tutorial has been completed so it only auto-starts once. See "First-Run Onboarding".
- `contributions`/`lifetime` also carry `reading: [{ title, source, url, sections: string[], pp, words }]` — one entry per typed work (article or book title), built by `addReadingContribution` in `src/core/productivity.js`. Older records without `reading` summarize fine.
- `reading-progress` (`productive-forest:reading-progress`): viewer-side typing bookmarks (`loadReadingProgress`/`saveReadingProgress`). Shape `{ last: { kind: 'wiki'|'book', id }, works: { ['wiki:Title'|'book:id']: { section, para } } }`. Never affects core game state. See "Typing & Reading".
- `research` (`productive-forest:research`): viewer-side research-journal progress (`loadResearch`/`saveResearch`/`subscribeResearch`). Shape `{ entries: { [category:itemKey]: { values, locked, completedAt } } }`. Never affects core game state. See "Research Journal & Busy Badges".

## Typing & Reading

Read a Wikipedia article or a public-domain book by typing it; every correctly
typed word grows the forest. Ported from Starlight Meadow (its lane battle was
left behind on purpose — typing is the engine, not a combat input).

- **Rules — `src/typing/typing.js` (pure, tested in `test/typing.test.js`).**
  `TYPING_PP_PER_CHAR = 0.5` (~40 WPM ≈ one focus-minute per minute; a forest
  ≈ 700–1,400 words), `TYPING_STEPS_PER_WORD = 4` (immediate-spend cap per word),
  `analyzePassage` (a word is finished once a Space ends it, or the passage's
  last word reaches full length; case-insensitive unless `strict`),
  `newlyCreditedWords(analysis, creditedSet)` (each correct word credited once,
  worth its length + its trailing space), `charStates` (render states
  ok/err/miss/cur/rem, 1:1 with the normalized passage), `splitTypedWords`
  (an early Space stays inside the word as a typo), `wordsPerMinute`.
- **Loaders — `src/reading/wiki.js`, `src/reading/books.js`.** Copied from
  Starlight Meadow almost verbatim: `fetchWikipediaArticle(title)` (sections of
  paragraphs + per-section images with `paraHint`, offline fallbacks),
  `fetchRandomWikipediaArticle`, `PRESET_TOPICS`, `BOOKS` + `fetchBook(id)`
  (Wikisource, parsed with `DOMParser` — page context only, never the SW).
  Wikipedia/Wikisource APIs are called with `origin=*`, so no
  `host_permissions` are needed.
- **Panel — `src/newtab/typing-panel.js` + `#typing-dock` in `newtab.html`.**
  Docked top-centre over the sky (so the forest it grows stays visible); hidden
  while stargazing (`body.stargazing`). Chooser (continue / search / random /
  preset topics / books) and reader (passage, section picker, skip, the section
  picture nearest the current paragraph). A visually-hidden `<textarea>` captures
  keys; paste/drop/Enter are blocked. It only reports credits via `onCredit`.
- **Earning — `typing-earn` message → `typingEarn()` in `src/adapters/tracking.js`.**
  `{ chars, words, title, section, source, url, focus }`. Typing **always earns**
  (explicit effort, like Task Mode — independent of Focus Options), records the
  reading on `contributions` + `lifetime`, then spends **immediately** with
  `maxSteps: TYPING_STEPS_PER_WORD * words` and the `focus` window; leftover PP
  banks and drips as usual. `MAX_TYPING_CHARS_PER_MESSAGE = 400` guards a bad
  message. Dev preview (no SW) does the same locally in `creditTyping()` in
  `newtab.js`. Tested in `test/typing-adapter.test.js` with a fake `chrome`.
- **Focused growth.** `planNextStep(forest, { focus: { x, halfWidth } })` (and
  `spend`/`earn` options) narrows plant/advance candidates to plots within the
  window around `x` (same axis as `plot.x` and `renderer.getHeading()`, wrapped
  via `wrappedDeltaX`). If nothing in view qualifies it falls back to the whole
  ring, so a focused forest still completes. No focus = identical to before.
  The page aims it with `renderer.getHeading()` and `renderer.getViewHalfWidth() * 0.85`.
- **History surfaces.** Reward detail ("Grew from") shows a Typing stat and a
  "Read" list in words; Settings → Your Productivity shows "words typed" and
  readings first in the activity list. Research cards get a "✍ Type this
  article" button (`onTypeArticle` on `createResearchView`, title from
  `wikipediaTitle()` in `src/research/research.js`).
- With both passive trackers off, `#pp-disabled-warning` now reads "Typing only —
  trackers are off" (typing still grows the forest).

## Research Journal & Busy Badges

A research/journaling layer over the collectibles, in the spirit of encouraging
Wikipedia surfing. Each item shows **pre-filled** fields (data the game already
has) plus **blank** fields the player fills in after reading a specific linked
Wikipedia article, and a free-text **"Neat fact"**. Filling every blank lets the
player **lock in** the entry and earn one **Busy Badge** (a tracked count in the
HUD — no shop/sink yet). Like the minigames it is **viewer-side only**; its sole
persistence is the `research` storage key above.

- **Pure rules — `src/research/research.js`** (Node-tested in
  `test/research.test.js`; no DOM/`chrome.*`/`Date`): `RESEARCH_SCHEMAS`
  (`plant`/`animal`/`star`/`messier`, each split into `prefill` read-only rows,
  required `blanks`, and never-gating `optional` fields — the "Neat fact" leads
  the blanks in every schema, so the player finds something fun before the data).
  For **stars**, `prefill` is distance/magnitude/constellation (distance is
  auto-known from `starFacts.js`, passed in by the caller, and also shown in the
  click tooltip) and **spectral class is a blank**, not prefill. `WIKI_TITLES` +
  `wikipediaUrl` (per-type overrides for generic
  plant/animal names; derived `…/wiki/<name>` for stars and `…/wiki/Messier_<n>`
  for Messier), `prefillValues`, `starKey`/`itemKeyFor`/`entryKey`,
  `filledBlankCount`/`entryComplete`, `normalizeResearchProgress`,
  `busyBadgeCount` (one badge per locked-and-complete entry, recomputed against
  the schema), and the immutable `setEntryValues`/`lockInEntry` (the latter takes
  an injected `now`). Variable data like a star's radius is `optional`, so items
  that lack it stay completable.
- **Shared view — `src/newtab/research-panel.js`** (`createResearchView`):
  DOM-only; reads/writes only through `getProgress`/`setProgress`. Renders the
  pre-filled rows, the Wikipedia link, blank/optional inputs with a live
  "X of N filled" indicator + a "Lock in research" button (enabled only when
  complete), and a read-only "Researched ✓" state once locked. The completed
  view also carries an **"✏ Edit research"** button that reopens the form (the
  lock button then reads "Save changes") so locked-in notes can be revised.
- **Surfaces:** plants embed the view inline in the **Almanac** expand
  (`buildResearchView` seam); animals get a 📔 **journal icon** per row in the
  **Animals** window that opens the view in the `#research-overlay` modal; and
  both sky objects use the **same flow** — clicking a **star** *or* a **Messier
  object** opens the floating info panel (the shared `#star-panel` shell), and
  its **Research** button opens the modal. `newtab.js` owns the in-memory
  progress + the HUD **Busy Badges** readout (`#badge-count`).
- **Sky-object info panels (`newtab.js`):** the star panel shows the star
  **type** (derived from spectral class via `_spectralInfo`), **distance** (from
  `starFacts.js` when known), and **constellation** — spectral class and
  magnitude moved into the research journal. The Messier panel mirrors it
  (type / constellation / magnitude / apparent size). Once an object's research
  is **locked in**, both panels fold the player's notes (Neat fact + the filled
  fields) into a **"Your Research 📔"** section via `_researchSectionHtml`, so the
  data shows in the tooltip without reopening the modal.
- **Messier hit-testing:** `sky.js` caches each drawn Messier object
  (`projectedMessierCache`) and exposes `getMessierAt(canvasX, canvasY)`
  (proxied through `renderer.js`, mirroring `hitTestStar`). Like stars, Messier
  objects have **no hover tooltip** — clicking one opens the themed info panel.
  (The battle status-icon tooltip element is now used only for battle effects.)
- Deferred (per owner): constellation-art unlock + transparent overlay,
  size-matched Messier pixel-art canvas, and any reward that *spends* badges.

## First-Run Onboarding

`src/newtab/onboarding.js` (`createOnboarding({...seams})`) drives the first-run
tutorial. Like the minigames it is viewer-side and **never touches core game
state except through the passed seams** (`getState`/`setState`/`saveState`,
`grantPP`, `grantReward`, `saveFocusSettings`, `saveWhitelist`, `saveOnboarding`,
`startTaskMode`, the `settingsPanel`, etc.). `newtab.js` calls
`onboarding.maybeStart()` after load; it runs only when the `onboarding` flag
(above) shows the tutorial has never completed.

The flow is a fixed `STEPS` spine: welcome → tracking choice → (idle-timer
explainer **or** timer setup, depending on the choice) → watch it grow →
prestige expectation → reward (a free plant + choose 1 of 3 animals) → release.
The **tracking choice has four options**: *Track my activity* (idle tracker →
idle-info card), *Whitelist a site* (opens the settings panel), *Set a
productivity timer* (the `TIMER` step — a minutes input defaulting to 10 + an
activity field pre-filled "Starting my forest!"; "Lock In & Save" calls
`startTaskMode` then advances), and *Not right now* (skips straight to the grow
beat with a note that the forest won't grow until a tracker is set up).
Presentation is hybrid: modal cards (`#onboarding-overlay`) for narrative beats
and a coachmark pointer bubble (`#onboarding-coach`) for the "find this button"
moments. A dev `#onboarding-skip-dev` button bypasses the whole flow.

Polish locked in for launch (A4): the overlay **never dims** the forest (its
background is `transparent`, not just during the grow beat), the first growth
burst happens **immediately and uncapped** (`grantPP` → `debug-earn`, which
spends without the drip cap), the animal-picker cards no longer stretch for long
names, all card buttons are centered, and the old battle-nudge coachmark at the
end of the flow was removed (`finish()` just saves the flag and exits).

## Focus and Task Mode Semantics

- **Precondition for all of the below: a forest page must be open in some tab.**
  With no forest page open, nothing is tracked and nothing grows — see the
  open-page gate under "Tracking cadence" and "Key Invariants".
- Whitelist Tracking ON, Idle Activity Tracking OFF: earns while Chrome is focused on an approved site; keyboard/mouse activity is not required.
- Whitelist Tracking ON, Idle Activity Tracking ON: earns only while Chrome is focused on an approved site and the user is active.
- Whitelist Tracking OFF, Idle Activity Tracking ON: earns from general keyboard/mouse activity, regardless of current site.
- Task Mode active: earns PP for the timer regardless of Focus Options, idle state, current site, or focused window. Canceling Task Mode keeps already-earned growth and resumes normal Focus Options.
- Blacklist override: a focused blacklisted site stops all PP growth, including
  active Task Mode growth, without canceling the task timer. Blacklisted time
  converts to negative PP at the normal rate, consuming banked PP first and then
  withering visible forest growth in capped small steps. Default blacklist:
  `facebook.com`.

## Key Invariants

- The service worker is the single writer of game state in extension mode.
- **Tracking and growth require an open forest page.** No forest tab open ⇒ zero
  PP accrual and zero growth, regardless of Focus Options or Task Mode. This is a
  deliberate privacy/UX choice (no surprise background tracking after the page is
  closed). Enforced by the `isForestPageOpen()` gate in `flush()`.
- When all passive sources are off (no whitelist tracking, no idle tracking, no
  active task), the worker never reads the active tab's URL or queries idle state
  — `resolveDomain` short-circuits before touching those APIs. Toggling a source
  off truly stops its data access; nothing is collected "waiting" for the toggle.
- `src/core/*` stays pure.
- `PP_PER_MINUTE = 96` with `DRIP_MS = 8000` targets ~30–40 min average to fill a forest. Growth costs are normalized against the older 84-plot layout (`GROWTH_COST_SCALE`) so total PP cost stays put, and `GROWTH_STEPS_PER_DRIP` releases proportionally more steps per drip on the larger ring so fill *time* stays constant; the extra steps spread around the ring, so the per-screen visible cadence still reads as roughly one growth step every 8 seconds. Individual forests vary by theme.
- `spend` and `earn` are deterministic for a given state and PP budget.
- Each prestige awards exactly one plant reward from locked plants, plus **at most** one creature. The creature is drawn only from `PRESTIGE_CREATURES` types the player does **not** already own (`squirrel`, `bunny`, `fox`, `butterfly`, `bumblebee`, `hedgehog`, `deer`, `cardinal`, `owl`, `songbird`, `frog`, `fairy`, `eldritch-horror`) — **no duplicate creatures**. Once every type is owned, prestige grants no creature (the intended "collection complete" end state); callers must handle a creature-less prestige gracefully.
- On prestige, the completed forest's contribution summary is snapshotted onto the specific reward (`creatures[].history` / `plantHistory[].history`); rewards from before this feature carry `null` history and must be handled gracefully.
- Unlocked plants and creatures persist across prestiges.
- Special plants only appear in forests whose snapshot `forest.unlockedPlants` includes them.
- Add plants through `PLANT_CATEGORIES`; do not hand-edit `UNLOCKABLE_PLANTS` or plant selection pools.
- Sprite rows must be equal-width within each stage and use only `PALETTE` keys or `.`. `test/sprites.test.js` enforces this.
- Avoid canvas circles/ellipses for in-world art unless intentionally changing
  style; recent art direction is consistent pixel art.

## Almanac State

Current Almanac:

- Lives in the forest HUD as a book button. It is now **plant-only** — animals
  moved to their own Animals window (see "Battle, Party & Animals Window").
- **New-reward indicator (A2):** when a prestige actually grants something, the
  relevant HUD button gets a soft pulsing glow (`prestige-reward--glow`) —
  `applyPrestigeRewardGlow` adds it to the Almanac button for a new plant and the
  Animals button for a new creature (gated on the count actually increasing, so
  nothing glows at collection-complete). Opening that panel removes its glow.
- Each unlocked plant is its own row; clicking a row expands it to a pixel-art
  sprite (rendered from the sprite system), unlock date, and the forest-specific
  productivity summary that earned that reward.
- The Animals window applies the same row/expansion treatment to creatures
  (duplicate animals of one type show individually as `#1`, `#2`, ...) and adds
  battle stats plus party controls. Animals stay nameless for now.

Contribution-tracking framework (now implemented, see "Stored separately"):

- Task Mode requires a non-empty Activity name before locking in.
- Each earn is attributed to a source — Task activity or Focus domain — and
  accumulated into both the current-cycle `contributions` and the all-time
  `lifetime` summaries. Subdomains are kept internally and stripped to main
  domains only for display.
- On prestige, the completed forest's `contributions` summary is snapshotted
  onto the specific reward (`creatures[].history` / `plantHistory[].history`),
  then the per-cycle accumulator resets. Rewards from before this feature carry
  `null` history and must be handled gracefully.

- The lifetime summary is surfaced on the options "Your Productivity" card; the
  per-reward `history` is surfaced in Almanac detail views using the same
  duration, main-domain, and task/domain summary rules.

Keep storage bounded: summarize durations/domains/tasks rather than keeping raw
event logs.

## MIDI Keyboard & Ear Training

A self-contained mini-game, independent of the core game loop. It never reads or
writes game state; its only persistence is two `localStorage` keys (interval +
chord stats, below).

**Its ♫ HUD button is removed for the Chrome-store ship (A6).** The button markup
stays in `newtab.html` as a commented-out block and all the keyboard/trainer code
is left intact and dormant so it can be re-enabled later — do not delete it. The
synth + instrument picker it shares are still live, driven from the battle drill
UI (see "Battle flow").

The **pure ear-training rules live in `src/eartraining/eartraining.js`** (a
Node-tested module, like `src/core/*`): taxonomy, the level ladder, prompt
generation, grading, scoring, and weak-spot stats. The piano canvas, synth
playback, status text, multiple-choice buttons, round sequencing, and
`localStorage` persistence stay in `src/newtab/newtab.js`. See "Ear-training
rules module".

### `src/midi/` — browser-audio adapters

- `midi.js`: Web MIDI input wrapper. `initMidi()` (idempotent), `on`/`off`
  subscriptions for `NOTE_ON`/`NOTE_OFF`/`CC`/`PITCH_BEND`/`DEVICE_CHANGE`,
  `getDevices()`, and `noteName(midi)`. No `chrome.*`, no DOM, no game state — a
  mini-game pays nothing until it calls `initMidi()`. A velocity-0 note-on is
  normalized to a note-off per the MIDI spec.
- `synth.js`: `createSynth()` returns a polyphonic Web Audio synth with four dry
  chiptune voices (`INSTRUMENTS`: `woodwind`/`strings`/`bass`/`lead`), each an
  oscillator + ADSR envelope + optional sub-oscillator and low-pass filter.
  Exposes `noteOn`, `noteOff`, `allNotesOff`, `setVolume`, `resume`. Because it is
  polyphonic, chords are just simultaneous `noteOn`/`playTone` calls.

### Ear-training minigame (in `src/newtab/newtab.js`)

A functional-ear trainer: scored, in-key rounds that lean on heard harmony, then
strip it away as levels rise. A round (`ROUND_LENGTH = 8`) plays a prompt, the
player answers, each prompt is graded, and score/streak accumulate. The page
stays a viewer — none of this touches forest state.

- Interval taxonomy: `INTERVAL_NAMES` (1–12 semitones, direction-agnostic) read
  via `nameForSemitones`. Pools: `DIATONIC_DEGREES`, `MINOR_DISCRIM`,
  `ALL_INTERVALS`; `MAJOR_SCALE` + `isInKey` gate diatonic membership.
- Levels (`LEVELS`, manually selected, no gating): Degrees (fixed tonic) →
  In-key (roving diatonic root) → Minor (chromatic root, discrimination pool) →
  All (chromatic, every interval). Each carries `rootMode`, `pool`, `keyContext`;
  the active level is snapshotted onto the round so a mid-round change only takes
  effect next round.
- `buildPrompt(level, keyTonic, rng?)` returns `{ rootNote, semitones, name }`
  for the level's root mode and pool (`rng` injectable for tests).
- A second exercise, **chord-quality ID** (`exerciseType: 'chords'`), quizzes
  major/minor/diminished triads. `buildChordPrompt(keyTonic, chordLevel, rng?)`
  builds `{ rootNote, quality, notes, name }`; `chordLevel` is `'diatonic'`
  (triads from the key, with the cadence primer) or `'free'` (any root/quality).
- Cadence primer: `playPrimer(keyTonic)` plays an I–IV–V–I triad cadence to
  establish the key before tonal-level rounds (gated by `primerEnabled`; the
  "♪ Key" button replays it anytime). Chromatic levels skip the key label
  (scoreboard reads "Free").
- Answer modes (`answerMode`): **Reproduce** — play your two notes on the piano,
  graded by interval magnitude so octave and direction are free; and **Name** —
  multiple-choice buttons built from the current level's pool. `gradePrompt`
  takes an optional `selectedSemitones` and branches on the mode.
- Direction toggle (`trainDirection`: `asc`/`desc`/`both`) affects melodic
  playback order only; grading stays magnitude-based and names stay
  direction-agnostic.
- Per-interval stats persist in `localStorage` under
  `productive-forest:eartraining` =
  `{ byInterval: { [semitones]: { attempts, correct } }, recent: [{ s, c }] }`
  (`recent` capped at 50). Chord-quality stats use a parallel key,
  `productive-forest:eartraining:chords` =
  `{ byQuality: { [quality]: { attempts, correct } }, recent: [{ q, c }] }`.
  Every grade updates the relevant key; a weak-spot readout under the status
  surfaces the lowest-accuracy intervals/qualities (≥3 attempts, <85%).

### Ear-training rules module (`src/eartraining/eartraining.js`)

Pure, deterministic, unit-tested in `test/eartraining.test.js`. No DOM, audio,
`localStorage`, or game-state writes; randomness is an injectable `rng`. Exports:

- Taxonomy/constants: `ROUND_LENGTH`, `INTERVAL_NAMES`, `DIATONIC_DEGREES`,
  `MINOR_DISCRIM`, `ALL_INTERVALS`, `MAJOR_SCALE`, `PITCH_NAMES`, `LEVELS`,
  `TRIAD_INTERVALS`, `CHORD_QUALITY_NAMES`, `MAJOR_SCALE_DEGREES`,
  `DIATONIC_TRIAD_QUALITIES`.
- Minor-key + extended-chord vocabulary: `MINOR_SCALE`,
  `MINOR_DIATONIC_DEGREES`, `MINOR_SCALE_DEGREES`,
  `MINOR_DIATONIC_TRIAD_QUALITIES`, `DIATONIC_SEVENTH_QUALITIES`,
  `scaleForMode`/`diatonicDegreesForMode`, and the full chord registry
  `CHORD_INTERVALS`/`ALL_CHORD_QUALITIES`/`CHORD_DISPLAY_NAMES`/
  `chordDisplayName` (triads incl. augmented, plus dominant/major/minor/
  half-diminished/diminished sevenths). `keyName`, `isInKey`,
  `validDegreesForRoot`, and `inKeyNotesAbove` take an optional trailing
  `mode` (`'major'` default, `'minor'` = natural minor).
- Chord progressions: `PROGRESSIONS` registry (common major + minor diatonic
  progressions, each `{ id, name, degrees, modes }` with en-dash Roman-numeral
  names), `romanNumeralForDegree`, `progressionById`/`progressionName`/
  `progressionsForMode`, and `buildProgressionPrompt(keyTonic, keyMode, pool?,
  rng?)` → `{ id, name, mode, chords: [{ root, quality, notes }], degrees }`.
- Chord-function dictation (the core functional-ear drill — "that was the IV"):
  `buildChordFunctionPrompt({ keyTonic, keyMode, pool (degree indices 0-6),
  stats? }, rng?)` → `{ degree, rootNote, quality, notes, name }` where `name`
  is the Roman numeral. Weak-spot stats are keyed by Roman numeral (naturally
  mode-distinct, e.g. "ii" vs "ii°") via `recordFunctionResult`/
  `emptyFunctionStats`.
- Weak-spot biasing: `weightForAccuracy(stat)` (inverse-accuracy weight — unseen
  = 1, mastered → `floor` 0.3, struggled → up to `floor + strength`). When a
  `stats` map (`{ [key]: { attempts, correct } }`) is passed,
  `buildIntervalPrompt` and `buildChordPromptFromPool` draw weighted toward the
  player's weak items instead of uniformly.
- Music helpers: `nameForSemitones`, `keyName`, `isInKey`, `validDegreesForRoot`,
  `inKeyNotesAbove`, `mcPoolForLevel`.
- Prompts: `buildPrompt`, `buildChordPrompt`, `resolveDirection`, plus the
  pool-driven builders the journey curriculum uses: `buildIntervalPrompt`
  (explicit semitone pool, `rootMode` tonic/roving/chromatic, key mode),
  `buildChordPromptFromPool`, and `buildDiatonicChordPrompt` (either mode,
  optional `sevenths`).
- Grading/scoring: `reproductionSemitones`, `scoreForStreak`,
  `applyRoundResult(round, correct)` (returns a NEW round, marks `phase`
  `'complete'` at the end).
- Stats (immutable): `recordIntervalResult`, `computeWeakSpots`,
  `recordChordResult`, `computeChordWeakSpots`, `recordProgressionResult`, plus
  `emptyIntervalStats`/`emptyChordStats`/`emptyProgressionStats`/`RECENT_CAP`.

The battle minigame's UI also imports `LEVELS`/`buildPrompt`/`nameForSemitones`/
`mcPoolForLevel` from here (shared music-theory seam). `playPrimer(keyTonic,
mode?)` in `eartraining-panel.js` plays I–IV–V–I, or i–iv–V–i (harmonic-minor V)
when `mode === 'minor'`.

### Journey curriculum module (`src/eartraining/curriculum.js`)

Pure, deterministic, unit-tested in `test/curriculum.test.js` — the progression
ladder behind the battle's **Journey** mode. Same discipline as the other rules
modules (no DOM/audio/localStorage/game state; injectable `rng`).

- `JOURNEY_STAGES`: 9 themed stages (First Steps → Wandering Roots → Shades of
  Minor → Minor Keys → Triads → Chord Functions → Seventh Chords → Grand Mix →
  Progressions), each with an `enemies` count that sizes every battle in the
  stage (2 → 5). Chord Functions is the hinge between naming qualities and
  following progressions; Progressions is the capstone, pointed at hearing
  chord movement / jamming.
- `JOURNEY_LEVELS`: ~29 levels, each `{ id, stage, name, blurb, drill }`. A
  `drill` spec is `type: 'intervals'` (semitone `pool`, `rootMode`
  tonic/roving/chromatic, `keyMode`, `keyContext`), `type: 'chords'`
  (`chordMode: 'pool'|'diatonic'`, quality `pool`, optional `sevenths`),
  `type: 'function'` (scale-degree `pool` 0-6, `keyMode`, always key context),
  `type: 'progression'` (progression-id `pool`, `keyMode`, `keyContext`), or
  `type: 'mixed'` (one of two inner specs picked per prompt). The answer
  buttons come from the drill's own pool, so early levels stay small.
  Inserting levels mid-ladder is safe: progress is per-level-id and
  `normalizeJourneyProgress` moves `current` back to the new frontier.
- Progress (`{ current, levels: { [id]: { stars, bestAccuracy, clears } } }`):
  `defaultJourneyProgress`, `normalizeJourneyProgress` (repairs junk),
  `isLevelUnlocked` (every earlier level cleared), `firstUnclearedLevelId`,
  `starsForResult` (win + accuracy ≥90% = 3★, ≥70% = 2★, else 1★; loss = 0),
  `recordJourneyResult` (immutable; keeps best stars/accuracy, counts clears,
  advances `current`; losses are no-ops).
- Drills: `buildJourneyDrill(level, keyTonic, rng?, stats?)` →
  `{ kind, prompt, choices }` (`kind` is `'intervals'`/`'chords'`/
  `'functions'`/`'progressions'`). When the optional `stats` bundle
  (`{ intervals, chords, functions }` of `{ [key]: { attempts, correct } }`
  maps) is passed, interval, free-chord, and chord-function picks are
  weak-spot biased via `weightForAccuracy`. Also `drillChoices`,
  `keyContextForLevel` (whether the cadence primer plays, and in which mode),
  `enemyCountForLevel`, plus
  `stageById`/`levelById`/`levelIndexById`/`nextLevelId`.

Next (Stage 3): bias `buildPrompt`'s interval pick toward weak intervals via
inverse-accuracy weighting from the `recent` stats — grow it in this module with
tests, without auto-changing levels (consistent with the manual-progression
decision). The piano/audio/round-flow presentation in `newtab.js` is the
remaining un-unit-tested part; verify those in the dev preview.

## Battle, Party & Animals Window

A turn-based battle minigame in the forest HUD (the Battle button). Like the
ear-training trainer, it is **viewer-side only**: it never reads or writes core
game state. Its persistence is `productive-forest:battle-party`
(`storage.local`, an array of creature ids) plus `localStorage` keys: journey
progress (`productive-forest:eartraining:journey`) and the shared weak-spot
stats keys it co-writes with the trainer (`productive-forest:eartraining`,
`…:chords`, `…:functions`, `…:progressions`). Battle resolution reuses the ear-training
primitives (`LEVELS`, `buildPrompt`, `playPrimer`, `playTone`, `synth`) and the
journey curriculum (`src/eartraining/curriculum.js`).

The **pure battle rules live in `src/battle/battle.js`** (a tested module, like
`src/core/*`); the DOM, audio, animation, and async turn-sequencing stay in
`src/newtab/battle-controller.js`. See "Battle rules module" below.

HP is the only per-creature stat so far: most units use `BATTLE_DEFAULTS =
{ maxHp: 100 }`, but `BATTLE_TYPE_STATS` overrides a few (`deer: 120`,
`cardinal: 110`, `eldritch-horror: 90`) — `statsForType` merges the override over
the default. **There is no "Attack" stat** — see the terminology guide below.
Damage comes entirely from each ability's Base Damage (plus the buff/debuff
modifiers below). No other per-creature stats (speed, defense, …) are modeled yet.

**Battle terminology (use these exact terms in code + docs):**
- **Ability** — the active ability a creature is assigned and executes as its
  action. **Passive abilities** are a separate thing (always say "passive
  ability", never just "ability").
- **Base Damage** — the raw, hardcoded damage number on an ability (e.g. Kick's
  Base Damage is 30). The `baseDamage` field on a skill.
- **Turn / Action** — a creature's opportunity to execute an ability.
- **Attack** — *verb only*: the act of executing a damaging ability. It is **not**
  a noun, a stat, or a number. (So `resolveSkillAttack` / `afterAttack` are fine —
  they name the act — but there is no attack stat/field anywhere.)

### Animals window (split out of the Almanac)

- The Almanac is now **plant-only**. Animals moved to their own HUD button.
- The Animals window shows two columns: **Current Party** and **Owned Animals**.
  Each owned animal row renders its sprite, unlock date, productivity history,
  battle stats, and add/remove-party controls.
- Each creature is keyed by id, so duplicate rewards of one type are individually
  selectable. Party is capped at `BATTLE_PARTY_MAX = 5`.
- Starter party: `BATTLE_PARTY_TYPES = ['squirrel', 'bunny']`.
  `withStarterBattleCreatures` injects a squirrel/bunny (preferred ids 1/2,
  `unlockedAt: null`) into the in-memory creature list when missing, so a new
  player always has a party. `normalizeBattlePartyIds` drops invalid/duplicate
  ids and falls back to the starter types.

### Battle flow (in `src/newtab/battle-controller.js`)

- Supports a selected player party vs a generated enemy roster, up to 5 per side.
  Enemies reuse existing animal sprite types (`buildBattleEnemyTypes`).
- Clicking Battle **stages** units (`renderer.battle.start`) and shows the
  **ready menu**, a **two-step mode choice** (remembered across battles via
  `battleMode`): top level is **Normal** (`'auto'` — no drills, just fight) vs
  **Ear Training**; choosing Ear Training reveals a submenu of **Free Play**
  (`'free'` — the pick-your-own Intervals/Chords toggles) and **Journey**
  (`'journey'` — the progression mode, the default). The fight does not begin
  until Start. There are no Attack/Heal action buttons — after Start it goes
  straight into prompts. (The old 1×/2×/instant **battle-speed** toggle was
  removed in A1; there is no `productive-forest:battle-speed` key anymore.)
- **Instrument picker.** Below the drill replay buttons sits an instrument
  picker (`#battle-instrument-picker`, woodwind/strings/bass/lead) that sets the
  synth voice for drill playback. It is persisted under
  `productive-forest:battle-instrument` (`BATTLE_INSTRUMENT_KEY`, also exported
  from `eartraining-panel.js`) and shared with the dormant MIDI keyboard, so the
  chosen voice carries across both.
- **Journey mode**: a level picker (stage name, level x/y, name, earned stars,
  blurb, ◀/▶ among unlocked levels) drives the curriculum module above. Start
  re-stages the renderer with the stage's enemy count, and tonal levels play the
  cadence primer first ("Listen — the key is …", minor cadence in minor keys).
  Drill accuracy is tracked on `battle.journey`; the result screen shows stars +
  accuracy and, on a win with a successor, a **Next: <level>** button that
  chains straight into the next battle (continuous play). "Battle Again"
  replays the same level. Progress persists in `localStorage` under
  `productive-forest:eartraining:journey`. Every graded battle answer (journey
  or free play) also feeds the trainer's shared weak-spot stats keys
  (`productive-forest:eartraining` / `…:chords` / `…:functions` /
  `…:progressions`). Journey
  drills load those interval/chord stats (`loadDrillStats`) and pass them to
  `buildJourneyDrill` so picks lean toward the player's weak spots.
- Each turn presents a drill via `presentBattleDrill()`: journey battles use
  `buildJourneyDrill` (the level decides intervals / chords / chord function /
  progression and
  the answer pool); free play keeps an interval (`buildPrompt(LEVELS[0], …)`) or
  diatonic chord (`buildChordPrompt(…, 'diatonic')`) with the classic pools. It
  auto-plays once (intervals melodic; chords and progressions harmonic, with
  progressions played as block chords in sequence); the **In a row** /
  **Together** buttons replay it either way
  (`playBattleDrill('melodic'|'harmonic')`, which returns its playback duration
  so the answer buttons unlock only once the drill finishes), and **Key**
  replays the cadence.
  A correct answer grants the active side more actions (player: 2 vs 1 on miss;
  enemy turn inverts). Actions delegate to random living actor/target pairs
  that lunge, deal ability damage, and can be `killed`. A side wiped out ends
  the battle (win/lose); `endBattle` is idempotent so duplicate end-of-battle
  checks can't double-record journey progress.
- Battle UI is a transparent full-screen layer (`#battle-bar`, `pointer-events:
  none`) so the forest stays visible; only its children opt back in. Controls
  (phase label, MC buttons, Start/Replay/Key) float as a translucent cluster at
  the **upper-center**, near the animals; the result screen takes the same spot.
  The history log is shrunk and tucked into the **bottom-left** corner at low
  opacity. The centered **Correct/Wrong** pop-up (`showBattleFeedback`) shows
  after each answer and, on a miss, stacks the correct interval name under
  "Wrong!" (lingering a touch longer so it can be read). Floating "Attack!" /
  `-10` damage text drifts above units (renderer-side).

### Renderer battle API (`src/render/renderer.js`)

`renderer.battle.*` is renderer-only runtime state (never touches game state,
resets on forest-seed change): `start`/`end`, `setHp`, `setEffects(id, effects)`
(status-effect icons above the HP bar, with stack badges — placeholder art),
`lunge` (melee: moves toward the real target and stops short to avoid overlap;
allies already in the battle zone keep their position, others walk in),
`projectile(attackerId,
targetId, { key }, onImpact)` (ranged: attacker stays put, an arcing projectile
flies to the target and fires `onImpact` on arrival; pending ones resolve on
end/seed-change), `killed`, `listEnemies`/enemy-type reporting, `showActionText`,
`showDamageText`, and `setAura(id, color)` (a charge-up glow behind a unit's
sprite, used to color-code who is acting — attack/counter/passive/condition; see
the `AURA` palette in the controller). The renderer also exposes
`getStatusIconAt(canvasX, canvasY)` so `newtab.js` can show a hover tooltip for
the status-effect icons above each HP bar. HP bars, in-flight projectiles
(`battleProjectiles`), and battle text effects (`battleTextEffects`) are drawn on
top of the atmosphere tint.

### Dev helper

`unlockAllForDev` (the **Unlock All** button in the HUD debug row) unlocks all
animal types and prestige plants (adding missing creature instances once per
type and plant-history entries with `history: null`, and updating the forest's
unlocked-plant snapshot). It is intentionally isolated and **should be removed
before production release**.

### Battle rules module (`src/battle/battle.js`)

The deterministic rules are extracted here and unit-tested in
`test/battle.test.js`. No DOM, no audio, no renderer, no game-state writes;
randomness is an injectable `rng` (default `Math.random`) so tests pin it down.
Exports:

- Constants: `BATTLE_PARTY_TYPES`, `BATTLE_PARTY_MAX`, `BATTLE_DEFAULTS`,
  `BATTLE_TYPE_STATS` (per-type HP overrides), `BATTLE_ENEMY_TYPES`
  (= `PRESTIGE_CREATURES`).
- Party: `normalizeBattlePartyIds(ids, creatures)` (drop invalid/duplicate ids,
  cap at 5, fall back to starter types), `withStarterBattleCreatures(saved)`,
  `idsEqual`.
- Construction: `battleUnitName`, `buildBattleEnemyTypes(count, rng?, types?)`,
  `createBattle({ id, partyCreatures, enemies, displayName?, rng? })`. Each unit
  carries `type`, `actives`/`passives` (skill-id arrays from `skills.js`,
  assigned by creature type), and an empty `effects` list (active
  buffs/debuffs/status from `statusEffects.js`).
- Targeting/selection: `livingUnits`, `hasHideaway`, `targetableUnits`,
  `attackTargetPoolFor(actor, actors, targets)` (applies Hideaway/target-weight
  rules), `pickRandomLiving`, `pickRandomTargetable`, `pickWeightedUnit`,
  `pickRandomUnitsWithReplacement`, `pickRandomTargetableWithReplacement`, and the
  bounce/chain helpers `pickRandomBounceTarget`/`pickBounceTarget` (nearest-within-
  radius, excluding already-hit ids). All take an injectable `rng`.
- Combat: `actionCountFor(isPlayerTurn, correct)` (correct → 2 vs 1 for the
  player, inverted on the enemy turn), `battleOutcome(allies, enemies)`
  (`"win"`/`"lose"`/`null`, enemies checked first). Damage resolution lives in
  `skills.resolveSkillAttack` (driven by an ability's Base Damage); there is no
  attack-stat `resolveAttack` anymore. **Note:** most damage *modifiers* are
  applied in the controller, not here — see the rule-leak note above.

The async turn flow lives in `src/newtab/battle-controller.js` (the
**presentation/orchestration**): the `els.*` buttons and log, `synth`/drill
playback, the `renderer.battle.*` ability/HP/text calls, and the per-turn loop
(`startBattle` → `gradeBattlePrompt` → `performAbility`). It keeps thin wrappers
(`normalizeBattlePartyIds` supplying `state.creatures`, `randomLiving` over
`pickRandomLiving`).

### Skills, abilities & status effects (`src/battle/skills.js`, `statusEffects.js`)

Animal abilities are a data-driven framework, pure and tested
(`test/skills.test.js`, `test/statusEffects.test.js`). One-directional
dependency: `skills.js` → `statusEffects.js` (skills reference effect ids),
never the reverse, so no import cycle.

- **`skills.js`** — the skill registry + per-creature assignment. Each animal
  has `actives`/`passives` arrays (one of each today; arrays so multiples need no
  rewrite). Active skills carry `{ id, name, kind:'active', range:'melee'|'ranged',
  baseDamage, animationKey, projectileKey, effects, targeting }`; passives carry
  `{ kind:'passive', triggers, handlers, effects }`. Active skills may also carry
  a `modifier:'swift'` (uncounterable/undodgeable, bypasses modifiers), a
  `damageType:'pure'` (bypasses all modifiers and shields), and a `meta` bag the
  controller reads via config helpers (`bounceConfigForSkill`, `chainConfigForSkill`,
  `aoeConfigForSkill`, `multiTargetConfigForSkill`, `swindleConfigForSkill`,
  `bigPokeConfigForSkill`, `supportConfigForSkill`, `randomDebuffConfigForSkill`,
  `postHitDebuffConfigForSkill`, plus `isSwiftSkill`/`isPureDamageSkill`/
  `isRangedSkill`). **Damage = the ability's Base Damage** (`skillDamage(skill)` =
  `skill.baseDamage`); there is no Attack stat.
  `resolveSkillAttack(skill, attacker, target, opts?)` (and `resolveSkillHeal`) is
  the damage seam, but **it is only a partial one** — it applies the attacker's
  Bleed/Fluttered and the target's Joy Guard multipliers (skipping all of them for
  swift/pure). The *other* modifiers (Empowered, Swindle bonus, Big Poke +50%,
  Spiky Boi's incoming ×0.5, Scrappy Shield absorption, dodge) are currently
  computed in the controller's `applyAbilityImpact`, not here — see the rule-leak
  note in "Next". A skill's `effects` are normalized to
  `{ id, stacks, target:'target'|'self' }` and applied on hit. Skills (every named
  creature now has a signature pair — Strike/Shoot are unknown-type fallbacks
  only):
  - **Strike** (melee, placeholder hop) and **Shoot** (ranged, placeholder
    projectile) are the generic defaults (Base Damage 10).
  - **Bouncing Acorn** (ranged) is the **Squirrel's signature**: `baseDamage: 40`,
    up to 2 bounces, 20-world-unit bounce radius, and per-hit damage 40 -> 20 ->
    10. Bounces chain from the last target hit, not the primary target.
  - **Sonatina** (ranged) is the **Songbird's signature**: `baseDamage: 20`,
    fires two music-note projectiles at random targetable enemies (with
    replacement, so the same target can be hit twice), then fires two music-note
    projectiles at random living allies for `healAmount: 20` each (with
    replacement, self allowed, capped at max HP).
  - **Kick** (melee) is the **Bunny's signature**: `baseDamage: 30` and applies
    1 stack of **Stun** to the target.
  - **Gore** (melee) is the **Deer's signature**: `baseDamage: 20` and applies
    2 stacks of **Bleed** to the target. Deer uses `BATTLE_TYPE_STATS.deer`
    (`maxHp: 120`) instead of the default 100 HP.
  - **Silly Sting** (melee) is the **Bumblebee's signature**: `baseDamage: 20`
    and applies one non-stacking **Silly** debuff.
  - **Spread Joy** (ranged support, not an attack) is the **Butterfly's
    signature**: heals every living ally for 10% max HP, shows joy projectiles to
    three healed allies, and gives one random living ally **Joy Guard** via a
    special projectile.
  - **Swift Wing** (melee, `modifier:'swift'`) is the **Cardinal's signature**:
    `baseDamage: 50`; cannot be dodged or countered and ignores all modifiers.
  - **Swindle** (melee) is the **Fox's signature**: `baseDamage: 35`. Before
    damage it pushes one random debuff from Fox onto the target and steals one
    random buff off the target; each transfer adds +15 damage (`meta.swindle`).
  - **Big Poke** (melee) is the **Hedgehog's signature**: `baseDamage: 40` + 2
    Bleed; if the target already has Bleed, +1 extra stack and +50% damage
    (`meta.bigPoke`).
  - **Fast Feather** (ranged, `damageType:'pure'`) is the **Owl's signature**:
    `baseDamage: 40`; at full HP it chains once to another enemy in bounce radius
    with no decay (`meta.chain.requireFullHp`).
  - **Fairy Dust** (ranged) is the **Fairy's signature**: `baseDamage: 10`, chains
    twice (3 hits); each hit applies one random debuff from {bleed, paralyze,
    stun, silly} (`meta.chain` + `meta.randomDebuff`).
  - **Blep** (melee) is the **Frog's signature**: `baseDamage: 30` + 2 **Paralyze**
    (paralyzed units can't perform/counter with melee; one stack burned per
    blocked action).
  - **Unsettling Aura** (ranged, swift + pure AoE) is the **Eldritch Horror's
    signature**: `baseDamage: 10` to *every* living enemy (`meta.aoe`), then
    applies Silly to one random opponent (`meta.postHitDebuff`).
  - **Spikes** (`spiky-counter`, ranged, pure) is an internal counter skill fired
    by the Spiky Boi passive: 5 pure damage + 1 Bleed.
  - Passives: **`instinct`** (placeholder, no-op), **Hideaway** (Squirrel's
    direct target selection skips it unless it is the last living targetable
    unit on that side; AoE/chaining still hits), **Performer** (Songbird's:
    counters melee or ranged attacks with Sonatina; counter actions cannot be
    countered again), **Bad Attitude** (Deer's: 1.3x direct-target weight and
    counters melee attacks with Gore), **Busy Guy** (Bumblebee's: 20% dodge
    chance against melee or ranged attacks, avoiding damage and effects),
    **Flutter** (Butterfly's: after it is successfully attacked, the attacker
    gets **Fluttered**, halving damage on its next attack), and
    **Lucky Paws** (Bunny's:
    its `afterAttack` handler rolls a 50% chance — via injectable `rng` — to
    repeat the attack once on the same target),
    **Scrappy** (Cardinal's: `afterAttack` grants a 10-damage **Scrappy Shield**
    stack, up to 3 = 30 HP, absorbed before HP),
    **Sweet and Spicy** (Fox's: `onTurnStart`, heals a random ally 20% max HP and
    deals 20% max HP as pure damage to a random enemy),
    **Spiky Boi** (Hedgehog's: `beforeAttack` halves incoming ranged damage;
    `onAttacked` counters melee with Spikes),
    **Bad Friend** (Owl's: `onTurnStart`, if below full HP swaps HP% with a random
    full-HP ally),
    **Cleanse** (Fairy's: `onTurnStart`, removes a random debuff stack from a
    random debuffed ally and heals them 20% max HP),
    **Positive Mentality** (Frog's: any debuff that would land on Frog is
    intercepted by the controller and converted into 1 **Empowered** stack +50%
    next attack and a Joy Guard), and
    **Creepy** (Eldritch Horror's: 0.5× target weight; counters any melee/ranged
    attack with Unsettling Aura).
  - `CREATURE_ABILITIES` (every creature has a signature pair — there are **no**
    generic-Shoot/Strike creatures anymore): **squirrel → Bouncing Acorn +
    Hideaway**; **songbird → Sonatina + Performer**; **deer → Gore + Bad
    Attitude**; **bumblebee → Silly Sting + Busy Guy**; **fox → Swindle + Sweet
    and Spicy**; **hedgehog → Big Poke + Spiky Boi**; **owl → Fast Feather + Bad
    Friend**; **fairy → Fairy Dust + Cleanse**; **frog → Blep + Positive
    Mentality**; **butterfly → Spread Joy + Flutter**; **cardinal → Swift Wing +
    Scrappy**; **eldritch-horror → Unsettling Aura + Creepy**; **bunny → Kick +
    Lucky Paws**. `RANGED_TYPES`/`MELEE_TYPES` are currently empty; only unknown
    types fall back to Strike + `instinct`.
  - Selection: `pickActiveSkill(unit, rng)` picks a random active from the
    unit's pool (one today, scales to many). `skillEffectApplications(skill)`,
    `resolveSkillAttack`. The melee/ranged **counter rule** is `canCounter(
    attackRange, counterRange, { anyRange })` (melee counterable by melee or
    ranged; ranged only by ranged; override for exceptions) — rule exists, the
    controller calls `onAttacked` after direct damage resolves. Only the primary
    target can counter, and counter actions pass `wasCounter: true` so they
    cannot be countered again. The counter system **is wired up now**
    (`maybePerformCounter` in the controller): Performer, Bad Attitude, Spiky Boi,
    and Creepy all counter. Target-influencing effects (via `attackTargetPoolFor`
    / target weights) currently include Hideaway, Bad Attitude (1.3×), and Creepy
    (0.5×); counter effects are not target-influencing.
    `runPassiveTrigger(unit, trigger, ctx)` runs passive handlers for a trigger
    (`beforeAttack`, `onAttacked`, `afterAttack`, `onTurnStart`) and merges their
    results into `ctx` — used by Lucky Paws, Performer, Bad Attitude, Busy Guy,
    Flutter, Scrappy, Spiky Boi, Sweet and Spicy, Bad Friend, Cleanse, and Creepy.
- **`statusEffects.js`** — buff/debuff/status registry. **Round lifecycle:**
  every effect is wiped at the end of a round (= one player turn + one enemy
  turn) via `clearRoundEnd`, *unless* its def sets `persistsThroughRound`.
  **Stun** is `persistsThroughRound` + `stacking:'stack'`, `duration:null` — it
  is not time-based; it is consumed one stack per lost action (`stacksOf`,
  `consumeStack`). **Bleed** is also persistent + stacking: at the start of the
  bleeding unit's side turn it deals 10 damage per stack, then loses 1 stack;
  each remaining stack reduces that unit's outgoing damage by 20%. **Silly** is
  unique/non-stacking and makes the holder's next attack add its living allies
  (not itself) to the target pool; it clears after that attack or when the
  holder's side turn ends. **Paralyze** mirrors Stun but blocks only melee
  actions/counters (persistent + stacking, one stack burned per blocked melee
  action). **Joy Guard** and **Fluttered** are unique one-shot 50% damage
  modifiers for next incoming/outgoing attack respectively. **Scrappy Shield**
  (buff, stacks to 3) absorbs 10 HP per stack before HP is reduced. **Empowered**
  (buff, stacking) adds +50% outgoing damage and is consumed one stack per attack.
  Other API: `applyStatus`/`removeStatus`/`tickStatuses`/`clearRoundEnd`/
  `clearSideTurnEnd`/`consumeStack`/`stacksOf`/`getStatusEffect`/
  `createStatusInstance` (all non-mutating), the shared `EFFECT_HOOKS` vocabulary
  (reused by passive triggers), and example/unused effects (poison/guard/regen)
  alongside the live ones (stun/bleed/silly/paralyze/joy-guard/fluttered/
  scrappy-shield/empowered). Effect instances are `{ id, name, kind, remaining,
  stacks, source }`.

### Ability execution flow (`battle-controller.js` + renderer)

At the start of each side's turn the controller runs two check-up phases before
the drill/action prompt: `applyStartTurnStatuses` (persistent start-turn statuses
such as **Bleed**) and `applyOnTurnStartPassives` (the `onTurnStart` passives —
Sweet and Spicy, Bad Friend, Cleanse). Per action, `takeAction(actors, targets,
id)`: pick a **random** living actor; if it has **Stun** (`stacksOf > 0`) the
action is lost — burn one stack, float "Stunned!", and skip; otherwise pick a
**random active** (`pickActiveSkill`) and a target from `attackTargetPoolFor`
(weighted by target-influencing passives; **Silly** temporarily adds the
attacker's living allies to this pool) and call `performAbility`. After a hit it
runs the `afterAttack` passive trigger; **Lucky Paws** may grant a single
immediate repeat on the same target (if still alive), and `maybePerformCounter`
lets the primary target counter. At the end of the enemy turn the controller
calls `clearRoundEffects` (round boundary).

`performAbility(actor, target, skill, id, { repeat })` delegates animation to
`performAbilityAnimation`, which branches on `range`/`meta`:
**melee** → `renderer.battle.lunge` (move → hop → `onImpact` → return); **ranged**
→ `renderer.battle.projectile(attackerId, targetId, { key }, onImpact)` (attacker
stays put; an arcing projectile fires `onImpact` on arrival), with bounce/chain/
AoE/multi-target variants for those `meta` configs. `onImpact` runs
`applyAbilityImpact` (the full damage pipeline — see the rule-leak note) or
`applyAbilityHeal`/`applySupportBuff` for support skills, and applies the skill's
status effects to the recipient (`applyStatus` via `applyEffectOrConvert`, which
honors Positive Mentality's debuff→buff conversion), syncing each change to the
renderer via `renderer.battle.setEffects(id, effects)`. The skill name floats over the
attacker, damage over the target. The renderer draws **status-effect icons**
above each HP bar (`drawStatusIcon`) with a stack-count badge — these are
**placeholder** colored-square icons (by kind) with a `TODO(art)` note; real
pixel-art icons key off the effect id later (same pattern as `abilityFrames.js`).
Projectiles draw via `drawAbilityProjectile` using `projectileFramesFor(key)`
from **`src/render/abilityFrames.js`** when custom art exists, else a procedural
default acorn. Pending projectiles resolve on battle end / seed change so awaits
never hang.

**Aura system (who-is-acting glow).** Split across the same renderer/controller
boundary: the renderer owns *how* to draw a colored energy field behind a unit
(`renderer.battle.setAura(id, color)` → unit `aura`/`auraColor` state →
`drawBattleAura`, painted behind the shadow + sprite); the controller owns *what
the colors mean and when*. The semantic palette is the `AURA` constant in
`battle-controller.js` — five role colors, keyed by role, **not** by status id:
`attack` (blue — acting on its own turn), `counter` (yellow — a counter-passive
reacting), `negative` (red — a negative condition activating/consuming),
`positive` (green — a positive condition activating), `passive` (purple — a
non-counter passive triggering). Most auras flash for one beat via the `aura`
option on `announce(...)`; two cases hold an aura across an animation instead —
the attack telegraph in `performAbilityAnimation` (`attack`/`counter`) and the
held counter glow in `maybePerformCounter` (`counter`). The renderer stays
semantics-blind: it only ever receives a CSS color string.

Next / known debt:
- **Damage-modifier rule leak.** `applyAbilityImpact` (~160 lines in
  `battle-controller.js`) computes most of the damage pipeline inline — dodge
  ordering, Spiky Boi's incoming ×0.5, Swindle transfers/bonus, Big Poke +50%,
  Empowered, Scrappy Shield absorption, random-debuff application — interleaved
  with `queueAnnounce`/`renderer.battle.setHp` presentation calls, while
  `resolveSkillAttack` only handles Bleed/Fluttered/Joy Guard. The result is that
  combat math is split across the seam and the controller half is untested. The
  intended fix is to fold the modifier math down into `resolveSkillAttack` (the
  `modifyDamage` hook) / `battle.js` so it can be unit-tested, leaving the
  controller to do only animation + announcements.
- **Per-creature stats.** HP overrides exist (`BATTLE_TYPE_STATS`); other stats
  (speed/defense) are still unmodeled.
- **Controller size.** `battle-controller.js` is ~1730 lines in a single
  `createBattleController` closure (announce system, drill presentation, turn
  loop, ability execution, picker/result UI). Splitting it (e.g. drill
  presentation vs turn-loop vs animation orchestration) is the obvious next
  refactor.
- Custom ability + status-icon art goes in the `render/` frames modules (a
  skill's `animationKey`/`projectileKey`, an effect's id) — today most signature
  skills have `animationKey: null`/`projectileKey: null` and fall back to
  procedural defaults.

## Astronomy module & night sky

The forest's night sky shows the **real sky**, not decorative dots. Like the
other minigames it is split into a pure rules module and a presentation layer,
and it **never reads or writes game state** — it is a renderer-only backdrop.

### Pure module (`src/astronomy/astronomy.js`)

Pure, deterministic, unit-tested in `test/astronomy.test.js`. No DOM, no
`chrome.*`, no Canvas, **no `Date`**, no network — same discipline as `src/core/*`
and `src/eartraining/eartraining.js`; randomness is an injectable `rng`.

- **The model is deliberately tiny.** Stars sit at fixed J2000 RA/Dec on the
  celestial sphere. The only things that change the view are (1) **latitude** and
  (2) **time**, and time does nothing but *spin* the sphere — so real clocks and
  geolocation are dropped entirely and the spin is exposed as `lst` (local
  sidereal time, in degrees): a free control (slider / auto-rotate / animate-to).
  The result is physically correct for the chosen latitude at *some* moment, just
  not "right now".
- Coordinate math: `equatorialToHorizontal(ra, dec, latitude, lst)` →
  `{ altitude, azimuth }`. Projections: `projectDome` (looking-straight-up disk),
  `projectHorizon` (side-view sky band), and `projectSkyCamera` (gnomonic 3D
  camera that can aim anywhere — what the forest renderer uses). `STAR_VIEW` is
  the renderer's default camera (mid-north latitude, looking south and up, wide
  FOV); `LATITUDE_PRESETS` and `BIG_DIPPER` are starter data; `projectCatalog`
  projects a whole catalog; `norm360` is the angle helper.
- **Deep-sky procedural art** (data-driven footprint, decorative interior):
  `generateCluster(seed, kind)` for open/globular clusters,
  `generateGalaxy(seed, type, id)` and `generateNebula(seed, type, id)` for the
  Messier objects, with `galaxyKindForType`/`nebulaKindForType` classifiers. Each
  is seeded so an object looks unique but stable run-to-run; a few famous objects
  (M31, M42, M57, M27, M20, …) get hand-tuned profiles.
- **Quiz seam (stub):** `buildStarPrompt(catalog, rng)` mirrors
  `buildPrompt`/`buildChordPrompt` — the shape a future "name this star" drill or
  astronomy battle would plug into. Not wired into any UI yet.

### Bundled data + build tools

The three JSON files in `src/astronomy/` are **generated, not hand-edited** — never
hand-type coordinates. Regenerate with the `tools/build-*.mjs` scripts (see
Commands); the catalog must be built before constellations resolve against it.

- `catalog.json` — naked-eye star catalog, filtered/converted from the HYG
  database (`tools/hygdata_v42.csv.gz`) by `build-catalog.mjs` (RA hours → degrees).
- `constellations.json` — IAU constellation-line figures from
  `tools/iau-constellations.raw.json`, whose SIMBAD-ish star ids are resolved
  against the catalog by `build-constellations.mjs` (+ `constellation-resolver.mjs`).
- `messier.json` — M1–M110 parsed from the embedded table in `build-messier.mjs`,
  with a coarse `category` (globular/open/galaxy/nebula/other) for the art above.

Data integrity is guarded by `test/constellations.test.js` and
`test/messier.test.js` (in addition to the pure-math `test/astronomy.test.js`).

### Presentation (`render/sky.js` + `newtab.js`)

The sky renderer (`src/render/sky.js`, created by `renderer.js` via
`createSkyRenderer(ctx)`) draws stars/lines/Messier art at night and owns the
sky camera and its pan/zoom/phase state (reset on seed change); `renderer.js`
just delegates the backdrop to it. `newtab.js` fetches
the three JSONs, hands them to the renderer (which forwards them to the sky
renderer), and wires the HUD. The 🔭 **Stargaze** toggle pans up to fill the
screen; the rest of the sky controls (A5) are condensed into a single
**right-edge vertical button rail** (`#sky-rail`, `.sky-rail-btn`) that is shown
only while stargazing: the **sky-zoom** slider plus the **Messier**,
**star-labels**, and **constellation-lines** toggles and a close/resume control.
Drag-to-pan and keyboard zoom shortcuts still work. The far-return animation now
eases home over a **fixed duration regardless of distance** (no more
distance-scaled zip). There is also a standalone `src/astronomy/viewer.html`
sandbox for the dome projection, independent of the extension.

## In-Game Pixel Editor & Custom Sprites

A forest-HUD tool (the 🎨 button) that lets the player redraw any sprite frame
and override the default art with their own drawing. Like the minigames it is
**viewer-side only and renderer-only**: it never reads or writes core game
state. Its sole persistence is `productive-forest:custom-sprites`
(`storage.local`).

Two sprite representations are in play:

- **char-grid** — the authored format in `src/render/sprites.js` (equal-length
  strings, each char a `PALETTE` key, `.` = transparent). This stays the source
  of the *default* art.
- **pixel-grid** — the editor/override format: a 2D array `pixels[y][x]` whose
  cells are a CSS color string or `null` (transparent). Decoupled from `PALETTE`
  so custom art can use **any** color (the reason we chose pixel-grid over
  char-grid for overrides).

### Pure model (`src/render/spriteModel.js`)

Pure, deterministic, Node-tested in `test/spriteModel.test.js` — same discipline
as `src/core/*` (no DOM/Canvas/`chrome.*`). Exports the conversions and editing
primitives shared by the editor and the renderer: `dimsOf`/`pixelDims`,
`gridToPixels` (char-grid → pixel-grid; unknown glyphs → `#f0f` like the
renderer), `blankPixels`, `clonePixels`, `paletteColorsInGrid` (a sprite's own
colors, for the starter swatches) / `paletteSwatches` (the whole palette, for
"all game colors"), immutable `setPixel`/`floodFill`, `frameKey`,
`isValidPixels`/`normalizeOverrides` (sanitize saved data), and
`resolveFramePixels` (the override-vs-default resolver).

### Override storage + renderer integration

- `storage.js`: `loadCustomSprites`/`saveCustomSprites`/`subscribeCustomSprites`
  over a flat map keyed `${type}:${frame}` → `{ pixels, enabled }`. Keeping
  `pixels` while `enabled` is false is what lets a frame toggle freely between
  its default and custom version.
- `renderer.js`: the single rasterizer `getSprite(type, stage, pixel)` resolves
  through `resolveFramePixels` against an in-renderer override map. The renderer
  holds it via `setCustomSprites(map)` (exposed on the renderer API, like the sky
  catalog setters); setting it clears the raster cache so edits show live. The
  stage is clamped to the authored frame count so an override keyed at that frame
  matches what `spriteFor` would draw. Because `getSprite` serves **both** plants
  and creatures, overrides apply to every world sprite for free.
- `newtab.js` owns the in-memory `customSprites` map (loaded at startup, shared
  with the editor), pushes it into the renderer, and re-persists on editor saves.

### Editor panel (`src/newtab/pixel-editor-panel.js`)

`createPixelEditor({ overlay, closeButton, body, getOverrides, setOverrides,
displayName })` — DOM/canvas presentation only; all rules come from the pure
model. Flow: **picker** (pick a sprite type, a frame, and "load current sprite"
vs "blank canvas") → **editor** (a scaled canvas grid with pencil / eraser /
fill / eyedropper / undo / redo / clear, a palette of the sprite's own colors
expandable to all game colors plus a free color picker, a "Show custom in game"
toggle = the override's `enabled`, **Save**, and **Discard custom**). Frames are
currently labeled generically ("Frame N") rather than plant-stage / animation
names — a known refinement. Custom-FX art (impacts/projectiles) is not wired to
the editor yet; only the unified `getSprite` path (plants + creatures) resolves
overrides so far. A future **export-to-source** step (quantize a pixel-grid back
to a char-grid + palette additions) would let in-game drawings be committed into
`sprites.js`.

## Extending the Game

Add a prestige animal:

1. Append its name to `PRESTIGE_CREATURES` in `src/core/economy.js`.
2. Add two sprite frames and palette keys in `src/render/sprites.js`.
3. Register it in `SPRITES`.
4. Add behavior only if it needs more than the shared ground/flying logic in `renderer.js`.

Add a plant:

1. Add an `ENTITY.*` in `src/core/forest.js`.
2. Add `MAX_STAGE`, `STAGE_MATURITY`, `PLANT_COST`, and `ADVANCE_COST`.
3. Add it under the right `PLANT_CATEGORIES` category, with `unlock: true` for prestige plants.
4. Add sprite stages and palette keys in `src/render/sprites.js` (see "Authoring sprites").
5. Add a `swayByType` entry in `renderer.js`.

### Authoring sprites (don't hand-count pixel widths)

Each sprite stage is an array of strings; **every row in a stage must be the
exact same length.** The renderer takes the grid width from row 0 and indexes
every other row up to it, so a row that is one character short renders
`undefined` → magenta `#f0f` error pixels (the classic "magenta tree" bug), and
a stray space (not `.` and not a palette key) does the same. Manually counting
trailing dots to keep rows equal is the single biggest source of sprite bugs.
Don't do it. Instead:

- **Start from a blank.** Copy the stage you need from `TREE_TEMPLATE` in
  `src/render/sprites.js` (canopy blanks at the standard 5 / 9 / 13 / 17 / 19
  widths, trunk already centred).
- **Only swap characters in place.** Repaint `o` canopy cells to your palette
  glyphs, and carve detail by flipping cells between a glyph and `.` (e.g. turn
  interior `.`s into `l` for drooping fronds). **Never insert or delete a
  character in a row** — same-count substitution keeps the width correct for
  free, so counting never enters the process.
- **Wrap each authored stage in `rect()`** (also exported from `sprites.js`). It
  pads every row's *right* edge out to the widest row, so trailing-dot miscounts
  can't produce magenta. It does **not** fix the left edge or stray non-padding
  characters, so keep leading dots aligned by eye and use only palette keys / `.`.
- `test/sprites.test.js` is the backstop: it fails on unequal row widths and on
  any character that isn't `.` or a `PALETTE` key. Run `node --test` before
  calling a sprite done.

Verify with `node --test`. For visuals, run `node tools/serve.mjs`, open the newtab preview, and seed or debug-grow a populated forest. Cache-bust ES module imports in the preview when edits don't show up. Seeding snippet for the dev-preview console:

```js
const economy = await import('/src/core/economy.js?v=' + Date.now());
let s = economy.createGameState('preview');
s.creatures = [
  { id: 1, type: 'squirrel' },
  { id: 2, type: 'cardinal' },
  { id: 3, type: 'deer' },
];
for (let i = 0; i < 120; i++) s = economy.earn(s, 80);
localStorage.setItem('productive-forest:state', JSON.stringify(s));
window.location.reload();
```

## Open Design Questions

- Whether Task Mode should eventually earn at a different PP multiplier (today it uses the same `PP_PER_MINUTE = 96`).
- Whether prestige reward odds need rebalancing as the unlock pool grows.
- The simplest custom-plant authoring path: source-code sprites first, text-file import second, in-app upload later.
- Which non-tree plants deserve 3+ authored growth stages during the real-art pass.

## Current Docs

- `PROJECT_OUTLINE.md`: human-facing change history + future scope (not agent
  guidance; written for the project owner). At each `/init`, add a dated entry to
  its Change History summarizing what changed since the last entry — focus on
  player-facing content, not under-the-hood plumbing (mention plumbing only when
  it blocks further work) — and refresh the Future Scope list.
- `CLAUDE.md`: a thin shim that imports this file (`@AGENTS.md`) so Claude Code
  auto-loads the same guidance. It holds no content of its own — edit `AGENTS.md`.
- `Lunas Tools/ADD_A_PLANT.md`: beginner-facing, copy-paste recipe for adding a
  plant (the same 4-file pattern as the "Add a plant" steps above, written for
  the project owner). Keep it in sync if the plant-authoring steps change.
- `Lunas Tools/palette.html`: open in a browser for a visual sheet of every
  sprite-palette character → color. Generated by hand; update it if `PALETTE` in
  `src/render/sprites.js` changes.
