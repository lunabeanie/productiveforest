# Making Battle Art (glyphs, projectiles, strike poses)

All three kinds of battle art use the **exact same format** — once you can draw
one, you can draw all of them. This is the same text-grid pixel format as the
plants and creatures.

## The format (read this once)

A frame is a list of strings. Each character is one pixel:

- `.` = transparent (nothing drawn)
- any other letter/number = a color from the **palette**

```js
[
  ".4.",   // a tiny 3x3 sparkle
  "4w4",
  ".4.",
],
```

**The two rules (and the safety net):**

1. **Every row in a frame must be the same length.** The renderer reads the
   width from row 0; a short row paints magenta `#f0f` error pixels.
2. **Only use palette characters or `.`** — anything else also paints magenta.

You don't have to count by eye: run `node --test test/abilityFrames.test.js`
(for glyphs/projectiles) or `node --test test/sprites.test.js` (for creature
frames). They fail loudly on a mismatched width or unknown character. Run them
before calling a piece done and the magenta bug can't reach the game.

## The palette

Open **`Lunas Tools/palette.html`** in a browser for the full character → color
sheet. The master list lives at the top of `src/render/sprites.js`. Handy ones
for FX:

| key | color | key | color |
|-----|-------|-----|-------|
| `w` | cream / near-white | `4` | spark yellow |
| `W` | shadow grey | `o` `O` | gold (light/dark) |
| `5` | fairy teal | `6` | fairy purple |
| `S` `z` | reds | `n` | bright yellow |

Want a color that doesn't exist yet? Add a new key to the `PALETTE` object in
`src/render/sprites.js` (e.g. `P: '#ff3030', // fx hot red`) and it's instantly
usable everywhere. (Update `palette.html` to match.)

---

## 1. Impact glyphs — the burst that pops ON the target

The little flash where a hit lands. Lives in **`src/render/abilityFrames.js`** in
`IMPACT_FRAMES`. We use a small **shared library**, picked by *type of hit*:

| glyph | feel | used by |
|-------|------|---------|
| `impact-blunt` | round "pow" starburst | Kick, Bouncing Acorn, Strike |
| `impact-slash` | diagonal gash | Gore, Swindle, Swift Wing |
| `impact-jab` | sharp diamond spike | Silly Sting, Big Poke, Fast Feather, Spikes |
| `impact-splat` | gloopy smack | Blep |
| `impact-magic` | scattered sparkles | Sonatina, Fairy Dust, Unsettling Aura |

**To add a new glyph:** add an entry to `IMPACT_FRAMES`, then point a skill at it.

```js
// in abilityFrames.js -> IMPACT_FRAMES
"impact-crack": [[
  ".4...",
  "44o..",
  ".o44.",
  "..o4.",
]],
```

```js
// in skills.js, on the skill you want
animationKey: "impact-crack",
```

That's the whole loop — the renderer pops it at the contact moment automatically
(works for melee *and* ranged, fired when the hit lands). The glyph also gets a
free scale-up + fade, so even a small drawing reads as a snappy pop.

---

## 2. Projectiles — the thing that flies (ranged attacks)

Same file, the `PROJECTILE_FRAMES` table; picked by a skill's `projectileKey`.
Today `music-note`, `joy`, and `joy-guard` are authored; `acorn` is intentionally
the procedural default. Several ranged attacks (owl, fairy, eldritch) currently
fall back to that default acorn — that's the "everyone shoots acorns" gap.

**To give a character its own projectile:**

```js
// in abilityFrames.js -> PROJECTILE_FRAMES
feather: [[
  "..4",
  ".4w",
  "4w.",
  "w..",
]],
```

```js
// in skills.js, on the ranged skill
projectileKey: "feather",
```

The wiring (setting `projectileKey` on each skill) is code — tell me which
characters you want and I'll set the keys; you just draw the frames.

**Direction:** draw projectiles **facing RIGHT** (same as every creature sprite).
The renderer auto-mirrors them when the shot travels left, so a feather/arrow
drawn pointing right will point the correct way for both sides. Symmetric art
(orbs, sparkles) looks the same either way, so direction doesn't matter for those.
Note: only **frame 0** is drawn — provide one frame; the motion is the travel arc.

---

## 3. Strike poses — the attacker's own animation (melee only)

These are extra **creature frames** in `src/render/sprites.js` (not abilityFrames).
A creature normally has 2 frames: `0` idle, `1` walk. Add two more for a kick:

- frame **2** = wind-up (shown rising during the battle hop)
- frame **3** = strike (shown falling + held on contact)

The bunny is the worked example — see `BUNNY` in `sprites.js`. Any melee creature
with frames 2 & 3 automatically plays them on its attack hop (the renderer checks
`spriteFrameCount(type) > 2`); creatures with only 2 frames keep the plain hop, so
you can add poses one creature at a time. Draw them in that creature's own size
and style (a deer headbutt, a hedgehog spike-jab, etc.).

Melee creatures still wanting a pose: deer, bumblebee, fox, hedgehog, frog,
cardinal. (Bunny is done.)

---

## Seeing your work

1. Edit the file, save.
2. Run the preview (`node tools/serve.mjs`) and open the forest, or reload the
   loaded extension.
3. Start a battle and watch the attack. (If an edit doesn't show, add `?v=123` to
   the import URL in the preview to bust the cache, or hard-reload.)
4. Run the relevant test before considering it final.

## Division of labor

- **You:** the pixel art — glyphs, projectile frames, strike-pose frames.
- **Me:** the wiring — mapping a skill's `animationKey`/`projectileKey`, adding
  creature frames into the sprite array, palette keys if you need a new color.

Hand me a frame (even pasted in chat — alignment looks off there but the content
is what counts) and I'll drop it in.
