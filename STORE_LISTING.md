# Chrome Web Store Listing — Productive Forest

Copy-paste-ready text and the developer-dashboard answers for submitting
Productive Forest. Fill in the bracketed placeholders before submitting.

- **Publisher / Studio:** Asterism Studio
- **Category:** Productivity
- **Language:** English
- **Contact email:** joelestoecklin@gmail.com
- **Privacy policy URL:** [host PRIVACY.md somewhere public and paste the URL]

---

## Name

```
Productive Forest
```

## Short description (max 132 characters)

```
Time on the sites you choose quietly grows a calm pixel-art forest. Private, on-device, no accounts, no nagging.
```

(110 characters — within the 132 limit.)

## Detailed description

```
Productive Forest turns your focused browsing time into a calm, living pixel-art woodland.

Open your forest from the toolbar (or press Alt+Shift+F) and watch it grow. The more time you spend on the sites and tasks you've chosen to count, the more your forest fills in — seedlings sprout, trees mature, flowers bloom, and visiting woodland creatures arrive.

It's a window into your progress, not a nagging dashboard. There are no streaks to break, no guilt, and no decay.

WHAT MAKES IT GROW
• Pick the sites that count with a simple whitelist, or just track general activity.
• Block distracting sites with a blacklist — focused time there pauses your forest.
• Start a Task Mode timer for focused work away from the browser.
• Fill a forest to "prestige" and earn a permanent new plant and woodland creature.

THINGS TO DISCOVER
• A growing almanac of unlocked plants and animals, each with the story of how you earned it.
• A real, astronomically-accurate night sky with constellations and deep-sky objects.
• Optional musical minigames: an ear-training trainer and a turn-based creature battle.

PRIVATE BY DESIGN
Everything stays on your own device. Productive Forest has no servers, makes no network requests, uses no analytics, and has no account to sign up for. Your data never leaves your computer. See the privacy policy for details.

Calm, ambient, honest, and free.
```

## Permission justifications (paste into the dashboard prompts)

The store asks you to justify each permission and your data use. These are
written to match exactly what the extension does.

**`storage`**
```
Used to save the player's game progress (forest, points, unlocked plants and
creatures) and settings (site whitelist/blacklist, focus options, task timer)
locally on the user's device. No data is sent anywhere.
```

**`tabs`**
```
Used to read the active tab's URL to determine whether the current site is on
the user's whitelist or blacklist, which decides whether the forest grows. The
URL is reduced to a domain for this check and then discarded — it is never
stored or transmitted.
```

**`idle`**
```
Used to detect whether the computer is active or idle so the forest can pause
growth while the user is away, when the optional Idle Activity Tracking setting
is enabled.
```

**`alarms`**
```
Used to run a lightweight periodic check (roughly every 30 seconds) so that
productivity tracking and forest growth continue in the background via the
service worker.
```

**Single purpose description**
```
Productive Forest is a single-purpose productivity tool: it tracks the time a
user spends on sites and tasks they choose, and visualizes that time as a
growing pixel-art forest to encourage focus.
```

**Are you using remote code?**
```
No. All code is included in the extension package. The extension loads no
remote scripts and makes no network requests.
```

**Data usage disclosures (toggle in the dashboard)**

The extension collects no data that leaves the device. For the data-use
checklist, the honest answers are:

```
- We do NOT sell or transfer user data to third parties.
- We do NOT use or transfer user data for purposes unrelated to the item's core functionality.
- We do NOT use or transfer user data to determine creditworthiness or for lending purposes.
- Website content / web history is read locally to match against the user's
  own whitelist/blacklist and is never stored or transmitted off the device.
```

If the dashboard requires selecting data categories, the only item that touches
user activity is "Website content" (the active tab URL), used locally and not
collected/stored in raw form. Everything persisted is an aggregate point total.

---

## Assets checklist (handled separately in B2 / B5)

These are NOT in this file — they are produced during the icon and listing
steps. Listed here so nothing is forgotten at submission:

- [ ] Store icon: 128×128 PNG (the same icon used in the manifest).
- [ ] Screenshots: at least 1, up to 5, at 1280×800 or 640×400.
      Suggested shots: the forest growing, the night-sky / stargaze view, the
      almanac detail view, the settings panel, the battle minigame.
- [ ] Optional small promo tile: 440×280 PNG.
- [ ] Privacy policy hosted at a public URL (paste link into the dashboard).
- [ ] $5 one-time developer registration fee paid.
- [ ] Extension packaged as a .zip of the project folder (excluding dev-only
      files such as `test/`, `tools/`, and `node_modules` if present).

## Notes for review

Productive Forest reads the active tab URL and idle state, which commonly draws
extra review scrutiny. The defense is simple and true: **all processing is
local, nothing is transmitted, and only aggregate point totals are stored.**
Point reviewers to `PRIVACY.md` and the permission justifications above.
