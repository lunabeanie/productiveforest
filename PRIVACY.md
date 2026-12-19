# Privacy Policy — Productive Forest

_Last updated: June 13, 2026_

Productive Forest is a Chrome extension that grows a pixel-art forest from the
time you spend on sites you choose. This policy explains exactly what the
extension does and does not do with your information.

**The short version: everything stays on your own device. Productive Forest has
no servers, makes no network requests, and sends your data to no one — including
us.**

## What the extension stores

All data is kept locally on your computer using the browser's own storage
(`chrome.storage` and `localStorage`). None of it ever leaves your machine.

The extension stores:

- **Your game progress** — points earned (PP), forest layout, prestige count,
  and the plants and creatures you have unlocked.
- **Your settings** — your whitelist and blacklist of sites, your Focus Options
  (idle tracking, whitelist tracking, idle threshold), and any active Task Mode
  timer and its activity name.
- **Productivity summaries** — to show you which sites and tasks grew your
  forest, the extension keeps running totals of points attributed to each site
  domain and each named task. These are aggregate point totals only, not a
  browsing history. There is no log of individual visits, no timestamps of where
  you went, and no page contents.
- **Minigame state** — local preferences and scores for the optional in-forest
  ear-training and battle minigames.

## How the extension uses your browser activity

To decide whether to grow your forest, the extension needs to know whether you
are currently on a site you have chosen to count. To do this it:

- Reads the URL of your **active tab** and reduces it to a domain (for example,
  `en.wikipedia.org`) to check it against your whitelist and blacklist. The full
  URL is used only for this check and is then discarded — it is never stored.
- Checks whether your computer is **active or idle** (when you have enabled Idle
  Activity Tracking), so it can pause growth while you are away.

These checks happen entirely on your device. The extension only ever stores the
*result* (points earned, and a per-domain point total for the "Your
Productivity" summary) — never your raw browsing.

## What the extension does NOT do

- It does **not** send any data off your device.
- It makes **no** network or API requests, to us or to any third party.
- It uses **no** analytics, telemetry, advertising, or tracking pixels.
- It has **no** account, login, or sync — there is nothing to sign up for.
- It does **not** read, store, or transmit the contents of web pages.
- It does **not** sell, share, or transfer your data to anyone, because the data
  never leaves your computer in the first place.

## Permissions and why they are needed

| Permission | Why it is used |
| --- | --- |
| `storage` | Save your game progress and settings locally on your device. |
| `tabs` | Read the active tab's URL to check it against your whitelist/blacklist; the URL is reduced to a domain and then discarded. |
| `idle` | Detect whether the computer is active or idle so growth can pause when you step away (only when Idle Activity Tracking is on). |
| `alarms` | Run a periodic (about every 30 seconds) check so tracking and growth continue in the background. |

The extension requests no host permissions and injects no content scripts into
the pages you visit.

## Your control over your data

- You can edit or clear your whitelist and blacklist at any time from the
  in-forest Settings panel.
- You can wipe all saved progress at any time using **Reset Progress** in
  Settings (behind a double confirmation).
- Removing the extension from Chrome deletes all of its locally stored data.

## Children's privacy

Productive Forest does not collect any personal information from anyone,
including children.

## Changes to this policy

If this policy changes, the updated version will be published with the
extension and the "Last updated" date above will change.

## Contact

Questions about this policy can be sent to **joelestoecklin@gmail.com**.
