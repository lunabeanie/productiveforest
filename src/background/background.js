// Service worker entry point.
//
// Two jobs: (1) open the forest page on demand, and (2) register the tracking
// brain that accrues PP from real productive browsing. Listeners are added
// synchronously at startup so the worker can be woken by any of them.

import { register } from '../adapters/tracking.js';

// Opens the forest page in a new tab. Both the toolbar button click and the
// keyboard shortcut (_execute_action) fire this same handler.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/newtab/newtab.html') });
});

// Wire up active-tab + idle tracking → PP → forest growth.
register();
