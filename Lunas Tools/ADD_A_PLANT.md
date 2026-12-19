# Add a Plant — Copy-Paste Cheat Sheet

A fill-in-the-blanks recipe for adding a new plant, written for someone who just
wants the pattern (no coding background needed). It's like editing a template:
you paste small snippets into 4 files and only ever change **two words**.

> Colors: open **`palette.html`** (double-click it) for a visual sheet of every
> character → color. `.` always means transparent/empty.

---

## The only two things you change

In every snippet below, swap these two words for your plant's name:

- **`bluebell`** — the lowercase id (use *your* name, lowercase, no spaces)
- **`BLUEBELL`** — the same name in ALL CAPS

The example here makes a **2-stage prestige bush** (the simplest kind). Notes at
the bottom say how to make a flower, or add more growth stages.

---

## File 1 — `src/core/forest.js` (the rules)

Six small spots. Use `Ctrl+F` to jump to each landmark, then add your line.

1. Find `DELPHINIUM: 'delphinium',` → add after it:
   ```js
     BLUEBELL: 'bluebell',
   ```
2. Find the line starting `birch: 4, maple: 4,` → add `bluebell: 1,` into it.
   *(`1` = two stages: 0 and 1.)*
3. Find `delphinium:[1, 1, 2, 3],` → add below it:
   ```js
     bluebell:  [1, 2],
   ```
4. Find the line starting `birch: 10, maple: 11,` → add `bluebell: 6,` into it.
5. Find `delphinium:[0, 4, 6, 7],` → add below it:
   ```js
     bluebell:  [0, 9],
   ```
6. Find `bush:   { base: 0.15` → add with the other bush members:
   ```js
       { type: ENTITY.BLUEBELL, unlock: true },
   ```

## File 2 — `src/render/sprites.js` (the art)

1. Find `const SQUIRREL = [` → paste this **above** it (this is the part you
   repaint; it's just a plain green bush to start):
   ```js
   const BLUEBELL = [
     // stage 0 — small
     rect([
       '..bbb..',
       '.bBbBb.',
       'bBbbbBb',
       '.BBBBB.',
     ]),
     // stage 1 — full
     rect([
       '...bbb...',
       '..bbbbb..',
       '.bBbbbBb.',
       'bBbbbbbBb',
       '.BBbbbBB.',
       '..BBBBB..',
     ]),
   ];
   ```
2. Find `peony: PEONY, lilac: LILAC,` → add `bluebell: BLUEBELL,` into that line.

## File 3 — `src/render/renderer.js` (how it sways)

Find `const swayByType = {` → add `bluebell: 0.02,` into the list.
*(Higher number = sways more in the wind.)*

## File 4 — `test/forest.test.js` (the safety check)

Find the long alphabetical list of plant names in quotes → add `"bluebell",`
in alphabetical order. This list must match your plants; the test reminds you
if you forget a step.

---

## What the numbers mean

| Snippet | Plain English |
|---|---|
| `bluebell: 1` (MAX_STAGE) | highest stage number — `1` = two stages |
| `[1, 2]` (STAGE_MATURITY) | how "grown" each stage counts toward a full forest |
| `bluebell: 6` (PLANT_COST) | points to plant the first one |
| `[0, 9]` (ADVANCE_COST) | points to grow into each stage |
| `unlock: true` | makes it a **prestige reward** (earned, not free from the start) |

## Variations

- **More stages:** add more numbers to the two lists and more `rect([...])`
  art blocks. Example for 4 stages: `[1, 1, 2, 3]`, `[0, 4, 6, 7]`, and
  `bluebell: 3` in MAX_STAGE.
- **Make it a flower** instead of a bush: in File 1 step 6, paste into the
  `flower:` block instead of `bush:`.
- **Trees** are more advanced (5 stages + an "old-growth" rule) — ask for help
  with those.

## Check your work

Open a terminal in the project folder and run:

```sh
node --test
```

It tells you exactly which file and line is wrong if you missed something. When
it says `fail 0`, you're good — then view it in the browser preview
(`node tools/serve.mjs`).

## Drawing the art

Repaint the `rect([...])` blocks in File 2. Rules:

1. Every row inside one stage must be the same length (use a monospaced font and
   the right edges will line up — that's your ruler).
2. Only use characters from the color sheet (`palette.html`), or `.` for empty.

Keep each `rect([...])` wrapper — it auto-pads the right edge so a miscount
can't break the picture.
