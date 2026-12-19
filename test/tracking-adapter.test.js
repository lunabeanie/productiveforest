import { test } from "node:test";
import assert from "node:assert/strict";

import { TRACKING_ALARM_PERIOD_MINUTES } from "../src/adapters/tracking.js";
import { DRIP_MS } from "../src/core/economy.js";

test("tracking uses Chrome's minimum 30-second recurring alarm cadence", () => {
  assert.equal(TRACKING_ALARM_PERIOD_MINUTES, 0.5);
});

test("drip interval releases one growth step every 8 seconds", () => {
  assert.equal(DRIP_MS, 8000);
});
