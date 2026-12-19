import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DAY_NIGHT_CYCLE_MS,
  SKY_RESUME_MS,
  atmosphereAt,
  cloudCoverAt,
  lerpCircularPhase,
  skyPhaseAt,
} from "../src/sky/atmosphere.js";

test("day/night atmosphere uses a ten-minute loop", () => {
  assert.equal(DAY_NIGHT_CYCLE_MS, 10 * 60 * 1000);
  assert.deepEqual(atmosphereAt(0), atmosphereAt(DAY_NIGHT_CYCLE_MS));
});

test("sky phase keeps rotating independently of lighting overrides", () => {
  assert.equal(SKY_RESUME_MS, 1800);
  assert.equal(skyPhaseAt(0), 0);
  assert.equal(skyPhaseAt(DAY_NIGHT_CYCLE_MS), 0);
  assert.equal(skyPhaseAt(DAY_NIGHT_CYCLE_MS * 0.25), 0.25);
});

test("lerpCircularPhase takes the short path across wraparound", () => {
  const mid = lerpCircularPhase(0.95, 0.05, 0.5);
  assert.ok(mid < 0.01 || mid > 0.99, `expected near wrap point, got ${mid}`);
  assert.equal(Math.round(lerpCircularPhase(0.2, 0.4, 0.5) * 100) / 100, 0.3);
});

test("day/night atmosphere reaches day and night peaks", () => {
  const day = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.25);
  const dusk = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.5);
  const night = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.75);

  assert.ok(day.day > 0.99);
  assert.ok(day.night < 0.01);
  assert.ok(dusk.twilight > 0.9);
  assert.ok(night.night > 0.99);
  assert.ok(night.day < 0.01);
});

test("dawn and dusk are separate warm bands, clean at noon and midnight", () => {
  const sunrise = atmosphereAt(0);
  const noon = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.25);
  const sunset = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.5);
  const midnight = atmosphereAt(DAY_NIGHT_CYCLE_MS * 0.75);

  assert.ok(sunrise.dawn > 0.9, `dawn at sunrise: ${sunrise.dawn}`);
  assert.ok(sunrise.dusk < 0.01, `dusk at sunrise: ${sunrise.dusk}`);
  assert.ok(sunset.dusk > 0.9, `dusk at sunset: ${sunset.dusk}`);
  assert.ok(sunset.dawn < 0.01, `dawn at sunset: ${sunset.dawn}`);

  assert.ok(noon.twilight < 0.01, `noon twilight should be ~0, got ${noon.twilight}`);
  assert.ok(midnight.twilight < 0.01, `midnight twilight should be ~0, got ${midnight.twilight}`);
});

test("cloud cover stays in range, varies, and is continuous", () => {
  let lo = Infinity;
  let hi = -Infinity;
  let prev = cloudCoverAt(0);
  for (let t = 0; t <= 30 * 60 * 1000; t += 1000) {
    const c = cloudCoverAt(t);
    assert.ok(c >= 0 && c <= 1, `cover out of range at ${t}: ${c}`);
    assert.ok(Math.abs(c - prev) < 0.2, `cover jumped at ${t}: ${prev} -> ${c}`);
    prev = c;
    lo = Math.min(lo, c);
    hi = Math.max(hi, c);
  }
  assert.ok(lo < 0.15, `expected a clear spell, lowest was ${lo}`);
  assert.ok(hi > 0.85, `expected an overcast spell, highest was ${hi}`);
});
