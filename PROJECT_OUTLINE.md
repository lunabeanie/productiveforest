# Productive Forest — Project Outline

A calm browser companion where productive time grows a pixel-art forest. It
should feel like a quiet window into effort already spent, not a coercive
productivity app.

> This outline is for **humans** (the project owner), not coding agents — it is a
> readable history of where the project has been and where it's going. The dense
> technical reference for agents lives in `AGENTS.md`. This file is refreshed at
> each `/init`.

## The Idea

Spend time working or learning → earn Productivity Points → grow a forest →
complete the forest → prestige into a permanent new plant or creature. Then do
it again, with a slightly richer world each time.

It runs as a Chrome extension. The forest opens on demand from the toolbar
button or `Alt+Shift+F`; normal new tabs stay normal.

## Design Pillars

1. **Calm, not coercive.** No streaks, decay, or punishment.
2. **Ambient, not demanding.** The forest is a place to glance at, not a task list.
3. **Honest and private.** Tracking is transparent and stays on your device.
4. **Generous.** The core loop stays free; any future paid content is cosmetic only.
5. **Pixel-art charm.** Plants, animals, sky, and motion are the reward.

## Change History

Newest first. Focused on what changed for the experience; deep technical
plumbing is only noted when it gates further work.

### 2026-12-18 — 3.0 begins: type to grow your forest

Productive Forest and Starlight Meadow are merging. The best part of Starlight
Meadow was reading books and Wikipedia by typing them, and the best part of
Productive Forest is the forest, so now the typing grows the forest.

- **A ✍ button opens a reading window** at the top of the screen, over the sky,
  so the forest stays in view below. Pick any Wikipedia article (search, a
  random one, or a quick topic) or a public-domain book: *The Odyssey*,
  *Treasure Island*, *The Raven*, *The Music of Erich Zann*.
- **Every word you type right grows something where you're looking.** Typos
  show in red and don't count until you fix them. Roughly one long Wikipedia
  article fills a forest. Typing always counts, even with the activity trackers
  switched off, so you can make it a pure typing game.
- **Your animals and plants remember what you read.** Each reward's "Grew from"
  card now lists the books and articles you typed for that forest, in words.
  Settings shows your lifetime words typed.
- **The pictures came along.** Wikipedia articles show the section's picture
  nearest the paragraph you're on.
- **It remembers your place.** "Continue" picks up the exact paragraph you left.
- **Click anything to read about it.** Every field-guide card (plants, animals,
  stars, Messier objects) now has a "Type this article" button.
- Under the hood: the project now lives in git (github.com/lunabeanie/productiveforest),
  starting from 2.7 as the baseline.

### 2026-06-16 — Tracking only while the forest is open

Productive Forest no longer tracks anything or grows in the background. The
forest only earns and grows **while a forest page is actually open in a tab**.
Close the tab and everything stops at once — leave and come back an hour later
and nothing accrued in between. This is both a privacy choice (no quiet
background watching of your browsing after you've closed the forest) and a
focus choice (the forest is a place you visit, not a daemon you forget about).
The service worker checks for an open forest tab on every tracking pass and on
tab close. Also confirmed and documented that turning off Whitelist or Idle
tracking genuinely stops that data access — the worker never peeks at your
active tab or idle state when the relevant toggle is off.

### 2026-06-15 — A research journal and Busy Badges

Your collectibles now double as a little field guide. Expanding a plant in the
Almanac, tapping the new 📔 journal icon on an animal in the Animals window, or
clicking a star or deep-sky object in the night sky opens a research card. It
shows what the game already knows (a star's spectral class and constellation, a
Messier object's type and size, …), a button straight to that exact Wikipedia
article, and a few blanks to fill in yourself — distance, family, habitat, and
an open "Neat fact". It's an honor system: anything non-empty counts, the point
is to go read. Fill in every blank and "Lock in" the entry to earn a **Busy
Badge** (counted in the HUD). Badges are just collected for now — no shop yet.

Messier objects also got **hover tooltips** in the sky (name, type,
constellation, magnitude), and clicking one opens its research card.

Still on the wishlist (intentionally not built yet): unlockable pixel-art for
constellations that overlays the figure, a size-matched canvas for drawing
Messier objects, and something to actually *spend* Busy Badges on.

### 2026-06-14 — A 360° wraparound world

The biggest change to how the forest *feels* since the core loop. The world is
no longer a single screen.

- **The forest loops all the way around.** It's now a panorama roughly four
  screens wide that wraps into a full circle. Drag the ground left or right to
  turn in place; keep dragging and you come right back to where you started. The
  seam where the ends meet is invisible.
- **The sky turns with you.** As you turn the land, the whole sky turns to match.
  At night the stars and moon swing across; in daytime the sun and clouds drift
  with your facing — turn away from the sun and it slips out of view (it's still
  daytime, the light just comes from where the sun is). Clouds move with a sense
  of depth, the near ones sliding faster than the high wispy ones.
- **Drag the sky, or drag the land — on purpose.** Where you press now decides
  what moves: above the horizon (or while stargazing) looks around the sky; below
  it turns the world. Dragging over the forest no longer accidentally yanks the
  stars around.
- **Animals roam the whole ring.** They wander past the seam continuously instead
  of bouncing off an invisible wall, so the world feels inhabited all the way
  around.
- **Growth fills the whole circle evenly.** New plants sprout all around the ring
  and gradually thicken, rather than marching outward from one spot — and even
  though the world is several times bigger, a forest still takes about the same
  time to fill.

### 2026-06-14 — Draw your own sprites

- **An in-game pixel editor.** A new 🎨 button opens a small drawing tool where
  you can redraw any plant or animal frame — pencil, eraser, fill, eyedropper,
  undo/redo, and any color — then toggle your custom version on or off in the
  world. Your drawings save on your device and show up live in the forest.
  (Exporting a drawing back into the game's built-in art is still planned.)

### 2026-06-13 — Pre-launch polish pass

The first round of "before we put it in the Chrome store" cleanup. Mostly
sanding down rough edges rather than new content.

- **A simpler battle setup.** The 1×/2×/instant speed toggle is gone. The
  ready menu is now a clean two-step choice: **Normal** (just fight, no
  ear-training) or **Ear Training**, which then offers **Free Play** or
  **Journey**. While answering a drill you can also pick the instrument
  (woodwind / strings / bass / lead) right under the replay buttons, and that
  choice is shared with the keyboard and remembered.
- **No more duplicate rewards.** Prestige now only ever gives you an animal you
  don't already own. Once you've collected every creature, prestige simply
  stops handing out animals — the intended "you've got them all" end state.
  When a prestige does hand you something new, the matching HUD button (Almanac
  for a plant, Animals for a creature) gently glows until you open it to see it.
- **A cleaner, calmer first run.** The tutorial cards are less wordy, the screen
  no longer dims while you're watching the forest take root, and that first
  growth happens right away instead of after a wait. The animal-picker cards no
  longer stretch out of shape for long names. Setup also gained two more ways to
  start — **Set a productivity timer** (lock in a session straight from the
  tutorial) and **Not right now** — and all the tutorial buttons are centered.
- **Tidier stargazing.** The night-sky controls (zoom, names, Messier objects,
  constellation lines) are collected into a single vertical button rail on the
  right edge that only appears when you're stargazing, and the swoop back from a
  far-off corner of the sky now eases home at a steady speed instead of zipping.
- **Quieter HUD.** The ♫ MIDI-keyboard button was removed from the toolbar for
  launch. The keyboard itself still exists in the code, just hidden for now.
- **Settings that read top-to-bottom.** Focus Options and Task Mode now sit
  above the site whitelist, and there's a **Reset Progress** button at the
  bottom (with a double "are you sure?" so it can't be hit by accident).

### 2026-06-12 — Bigger, more readable menu text

- **The menus are easier to read.** All of the game's interface text was sized
  up for legibility — the small retro pixel-font labels (rate readouts, button
  captions, status lines) that used to be a squint on a laptop are now
  noticeably larger, and body copy grew a step too. The chunky pixel-art look is
  unchanged; the text is just bigger where it was too small.
- **One knob controls it all.** Behind the scenes every text size now flows from
  a single shared scale, so the whole game's text can be enlarged or shrunk
  uniformly from one setting, and new menus stay consistent automatically.

### 2026-06-11 — A guided first run, in-forest settings, and battles with real moves

- **A first-run tutorial.** New players are now walked through the whole loop:
  a welcome, choosing how to track (activity vs whitelisted sites) with the idle
  timer explained, watching the forest grow, the prestige payoff, then a reward
  where you get a free plant and pick one of three animals to start with — ending
  on a nudge toward the Battle button. It uses a mix of pop-up cards and little
  pointer bubbles that highlight the actual ⚙ and ⚒ buttons, and it only ever
  runs once.
- **Settings without leaving the forest.** A ⚙ button in the HUD opens a settings
  panel right over the forest — your earning rate, the site whitelist, Focus
  Options, Task Mode, and the "Your Productivity" lifetime summary — the same
  controls that used to live only on the separate options page.
- **Click an animal to learn about it.** Clicking any creature in the forest (or
  in battle) now pops up its card: name, sprite, HP, what its ability and passive
  ability do, and — mid-fight — its live buffs and debuffs with descriptions.
- **Battles with signature moves.** Animals are no longer interchangeable
  attackers. Each has its own ability: the squirrel's Bouncing Acorn ricochets
  between foes, the songbird's Sonatina fires healing notes at allies, the
  bunny's Kick stuns and may strike twice, the deer's Gore makes targets bleed,
  the bumblebee's Silly Sting and the butterfly's Spread Joy support the team —
  plus passive abilities like counters, dodges, and damage shields. Status
  effects (stun, bleed, joy guard, and more) now play out over a turn, with
  little icons above each health bar.
- **Journey mode — a real ladder to climb.** The battle minigame's default mode
  is now a curated progression of ~29 levels across nine themed stages, from
  first intervals up through minor keys, chord qualities, "name the chord
  function," seventh chords, and finally hearing whole chord progressions. You
  earn up to three stars per level, weak spots get drilled more often
  automatically, and winning chains straight into the next battle. (Free Play and
  Auto modes are still there.)

### 2026-06-08 — A living daytime sky

- **Dawn, midday, and dusk all look different now.** The old daytime sky was a
  flat two-tone wash with a stray bit of warmth bleeding into noon. It's now a
  rich vertical gradient that changes through the day: a clean deep-blue-to-pale
  midday, an indigo→mauve→pink→gold sunrise, and a navy→violet→magenta→ember
  sunset. Night is unchanged (the starfield still rules after dark).
- **Real clouds, not one or two blobs.** The sky now has a layered, drifting
  cloud field — high wispy cirrus streaks plus two depths of fluffy cumulus that
  scroll at different speeds for a sense of distance. Each cloud is shaded with a
  sunlit crown and a shadowed underside.
- **Changing weather, and a real range of cloud sizes.** The sky now drifts
  through its own slow weather, independent of the time of day: sometimes clear
  blue, sometimes scattered fair-weather clouds, sometimes a heavy overcast of
  big sweeping cloud banks. Individual clouds range from small puffs to large
  multi-headed masses, so the sky composes differently every time you look. (A
  dev `sky:` toggle cycles clear/cloudy/overcast for testing, beside the light
  toggle.)
- **Golden-hour light on everything.** At dawn and dusk the clouds catch a warm
  rim of light (rosy at sunrise, peach at sunset) and the low sun swells into a
  bigger, redder glow, so the whole scene feels lit by the rising or setting sun.
- **A handier dev light switch.** The debug light toggle now cycles
  auto → dawn → day → dusk → night so the new skies are easy to preview.

### 2026-06-08 — A real night sky overhead

- **The stars are real.** When the forest turns to night, the sky now shows an
  actual naked-eye star field at a fixed northern latitude, drawn from a bundled
  astronomy catalog rather than scattered decorative dots. Time gently spins the
  sky the way the real sky turns.
- **Constellations.** The official IAU constellation line-figures connect the
  stars, toggleable from the HUD, so you can pick out the familiar shapes.
- **Deep-sky objects.** All 110 Messier objects appear in their true sky
  positions — galaxies, nebulae, and star clusters, each drawn as a small,
  procedurally generated piece of pixel art (spiral arms, glowing nebula clouds,
  dense globular cores) that stays the same every time you look.
- **Stargazing controls.** A 🔭 Stargaze button tips the view up to fill the
  screen with sky; you can drag to look around, zoom in and out, switch star
  name labels on, and toggle the constellation lines and Messier objects. A small
  "resume" control hands the slow auto-rotation back when you're done exploring.
- **A standalone sky sandbox.** A separate star-map page (`astronomy/viewer.html`)
  for experimenting with the dome projection outside the extension.
- **Under the hood (so it can grow safely).** The sky math lives in its own pure,
  tested module — the same pattern as the battle and ear-training rules — and the
  star/constellation/Messier data is generated by build scripts from real source
  catalogs, never hand-typed. A "name this star" quiz hook is stubbed in for a
  future astronomy drill. The forest viewer was also split into per-feature panels
  (almanac, animals, battle, ear-training) to keep it maintainable.

### 2026-06-07 — Party battles against woodland foes

- **Bring a party into battle.** The battle minigame now fields a team you
  choose instead of just the bunny — up to five animals a side, against a band
  of enemies drawn from the same animal cast. New players start with a squirrel
  and a bunny.
- **A new Animals window.** Animals moved out of the Almanac (now plant-only)
  into their own panel with two columns — your Current Party and your Owned
  Animals. Each animal shows its sprite, unlock date, productivity history, and
  battle stats, with buttons to add or remove it from the party. Duplicates of
  the same animal are tracked separately, so you can field the exact one you
  want. Your party is remembered between sessions.
- **A clearer battle setup.** Opening Battle now stages your animals and the
  enemies first and waits for a **Start** button — no more instant scramble.
  The old Attack/Heal buttons are gone; once you Start, you go straight into the
  ear-training prompts that drive the fight.
- **Battles that move and react.** Animals already standing in the battle area
  stay put; the rest walk into formation. Attacks lunge at the actual target and
  stop just short, then slide back home. A big centered **Correct/Wrong**
  appears after each answer, an "Attack!" shout floats over the attacker, and
  damage numbers like `-10` drift up off whoever got hit.
- **A temporary "Unlock All" dev button.** A debug shortcut that grants every
  animal and plant at once, for testing — it will be removed before release.

### 2026-06-07 — A playable keyboard and an ear-training trainer

- **MIDI keyboard panel.** A new ♫ button in the HUD opens an 88-key pixel-art
  piano you can play with the mouse or a connected MIDI keyboard, with four
  chiptune voices (woodwind, strings, bass, lead) and a volume control.
- **Ear-training minigame.** Inside that panel, a scored interval trainer built
  for a functional ear — it leans on the harmony you already hear, then takes it
  away. Each round plays a key-establishing I–IV–V–I cadence (toggleable, with a
  "♪ Key" replay), then quizzes you on intervals and tracks score and streak.
- **Four difficulty levels you choose yourself.** Degrees (against a fixed
  tonic) → In-key (any two notes of the key) → Minor (chromatic, no key to lean
  on) → All (every interval, any root). No forced gating — pick where you want
  to train.
- **Two ways to answer.** *Reproduce* the interval by playing two notes on the
  piano (any octave or direction counts), or *Name it* from multiple-choice
  buttons drawn from the level you're on.
- **Ascending / descending / both** playback, plus together-or-in-a-row, as free
  toggles at any level.
- **It remembers your weak spots.** Per-interval accuracy is saved on your
  device, and a readout calls out the intervals you miss most (e.g.
  "Weak: Tritone 20% · Minor 6th 25%") so you know what to drill.

### 2026-06-05 — Productivity memory + a richer Almanac

- **Four new animals.** A **deer**, an **owl** with slow perching movement, a
  **cardinal** that can fly, perch, and strip the berries from a berry bush,
  and a **songbird** that flies, sheds drifting music notes, and sings a
  C4-rooted interval when clicked.
- **New dandelion flower.** It grows through extra stages, and at full bloom its
  seed-puff detaches and drifts lazily around the scene until the forest resets.
- **New cleome flower.** A tall spider-flower unlock with palmate leaves,
  whiskery stamens, and slender seed pods tucked below the blooms.
- **Task Mode asks what you're working on.** You now name your activity before
  you can lock in a timed session; clearing the name un-locks it.
- **Blacklist consequences.** Focused time on blacklisted sites, starting with
  Facebook by default, pauses all growth including active Task Mode growth and
  can wither banked forest progress without canceling the timer.
- **Day/night atmosphere.** The forest now moves through a ten-minute
  day-to-night loop with pixel sun, moon, stars, dimmed clouds, and gentle
  scene tinting.
- **Almanac entries explain their forest.** Click any unlocked plant or animal
  to reveal its pixel art, unlock date, and the tasks/sites/focus activity that
  grew the forest that earned it. Duplicate animals each get their own entry
  (e.g. Squirrel #1, Squirrel #2) with their own unlock histories.
- **New "Your Productivity" panel in Settings.** Shows your total productive
  time, split into Focus time vs Task time, plus a breakdown by activity and by
  website. Sites are shown as their main domain only (never subdomains) for
  privacy.
- **Unlock histories are attached to rewards.** Each completed forest remembers
  which tasks and sites grew it, attached to the specific reward it unlocked and
  visible in that reward's Almanac detail view.

### Foundation (earlier work)

- **The core loop.** Productive time becomes points, which a self-growing forest
  spends in small frequent bursts until it's full and prestiges.
- **The forest.** A 12×7 field that grows from the center outward, with a
  different plant theme each time.
- **Plants.** Base set — oak, shrub, daisy, tulip, grass — plus prestige unlocks:
  birch, maple, blossom, pine, sunflower, rose, lavender, cleome, berry,
  dandelion, and fern.
- **First creatures.** Squirrel, bunny, fox, butterfly, bumblebee, hedgehog.
  Later prestige animals added deer, cardinal, owl, and songbird.
- **Focus Options.** Whitelisted-site tracking, idle-activity tracking, an idle
  threshold, and Task Mode timed sessions that earn regardless of the other
  settings.
- **Polish.** An editable site whitelist, the Almanac collection view, and a
  consistent pixel-art pass for clouds, shadows, ground detail, and atmosphere.

## Future Scope

Where the project is headed from here, roughly in priority order:

- **The 3.0 rehaul, in order.** (1) Typing as growth — *done, first pass*.
  (2) A voxel renderer built alongside the 2D one behind a toggle: extrude the
  existing pixel sprites into voxels, make the 360° ring a real circular
  island, add bloom, god rays, fog, and shadows; put the sky on a dome first,
  then real 3D stars. (3) Little witches and other NPCs; words you type shaping
  what grows.
- **Typing polish.** Starlight Meadow extras not ported yet: starred words and
  glossary, the key guide, strict-case toggle, more books. Decide whether
  passive tracking and typing should stack or be separate modes, and add typing
  to the first-run tutorial.

- **What to put around the walkable world.** Now that the forest wraps a full
  360°, the open question is what fills it. The leading idea is turning the menus
  (Almanac, Animals, Battle, Settings, Stargaze) into buildings or landmarks you
  walk to — old Club House / Putt-Putt edutainment style — **but this may change
  to something else** (discoverable points of interest, distinct biome regions
  around the ring, roaming events, etc.). The looping panorama is the foundation;
  the specific destinations are still being decided.
- **Deeper battles.** Signature abilities, passives, and status effects
  (stun/bleed/joy guard/…) now exist, and a few animals already have custom HP.
  The remaining gap is **real per-creature stats** to replace the shared 100-HP
  default, then wiring up the last few effect/passive hooks and a full counter
  system. The battle *rules* live in their own tested module, so this can grow
  safely; lifting the battle *UI* out of the forest-viewer file is an optional
  cleanup.
- **Smarter ear training — now largely in place.** Chord-quality ID, "name the
  scale degree" (chord function), minor keys, seventh chords, progression ID, and
  automatic weak-spot drilling all shipped via Journey mode. From here:
  custom-ability and status-effect art, and continued tuning of the level ladder.
- **A sky to learn from.** The real night sky is now in place; the natural next
  step is an astronomy quiz (a "name this star / constellation / Messier object"
  drill — the rules seam is already stubbed), and optionally exposing latitude and
  a faster time-of-night control so you can deliberately watch the sky turn.
- **The research journal, expanded.** Busy Badges now exist but only get
  counted. The open threads: something to *spend* them on (a shop, titles, or
  cosmetic unlocks); unlockable pixel-art for **constellations** that overlays
  the figure transparently when toggled (drawn in the pixel editor); and a
  **size-matched canvas** for painting Messier objects so a drawing scales to how
  big that object appears in the sky.
- **Almanac polish.** Refine the per-unlock history view as the reward catalog
  grows, with clearer grouping if task/site lists become long.
- **More content.** More creatures and plants, and more growth stages and art
  polish for selected plants.
- **Make-your-own art.** An in-game pixel editor now lets you redraw existing
  plant and animal frames with your own colors. The next steps are authoring
  entirely new custom plants and an export path that bakes a drawing back into
  the game's source sprites.
- **Possible Task Mode bonus.** Decide whether committed timed sessions should
  earn at a higher rate than passive tracking.
- **Atmosphere.** Weather, a quick-status popup, optional alternate biomes, and
  cosmetic packs.
- **Other browsers.** Firefox / Edge portability.
