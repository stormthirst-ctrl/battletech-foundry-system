import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { explosionTimeline, particleState, seededRandom, seedFrom, timelineDuration } from "../module/destruction-fx.js";

test("seeded explosions are the same on every client", () => {
  assert.deepEqual(explosionTimeline(42), explosionTimeline(42));
  assert.notDeepEqual(explosionTimeline(42), explosionTimeline(43));
  assert.equal(seedFrom("token:3"), seedFrom("token:3"));
  const random = seededRandom(5);
  for (let i = 0; i < 100; i += 1) {
    const value = random();
    assert.ok(value >= 0 && value < 1);
  }
});

test("explosion has a flash, fire, smoke, sparks and debris, and ends", () => {
  const particles = explosionTimeline(7);
  const kinds = new Set(particles.map(p => p.texture.replace(/-\d$/, "")));
  for (const kind of ["flash", "shockwave", "fireball", "smoke", "spark", "debris"]) assert.ok(kinds.has(kind), kind);
  const end = timelineDuration(particles);
  assert.ok(end > 3 && end < 7, `duration ${end}`);
  for (const p of particles) {
    assert.equal(particleState(p, p.delay - 0.01), null);
    assert.equal(particleState(p, p.delay + p.duration + 0.01), null);
  }
  for (const layer of particles.map(p => p.layer).reduce((a, l, i, all) => (i && l < all[i - 1] ? [...a, l] : a), [])) {
    assert.fail(`layers out of order at ${layer}`);
  }
});

test("particles fade out and move outward", () => {
  const particles = explosionTimeline(9);
  const flash = particles.find(p => p.texture === "flash");
  assert.ok(particleState(flash, 0.01).alpha > 0.9);
  assert.ok(particleState(flash, flash.duration * 0.95).alpha < 0.05);
  const spark = particles.find(p => p.texture === "spark");
  const early = particleState(spark, spark.delay + 0.05);
  const late = particleState(spark, spark.delay + spark.duration * 0.9);
  assert.ok(Math.hypot(late.x, late.y) > Math.hypot(early.x, early.y));
  const smoke = particles.find(p => p.fade === "smoke");
  assert.ok(particleState(smoke, smoke.delay + smoke.duration * 0.8).scale > smoke.scale[0]);
});

test("effect files exist", () => {
  const root = new URL("../assets/", import.meta.url);
  for (const name of ["flash", "shockwave", "fireball-1", "fireball-2", "fireball-3", "smoke-1", "smoke-2", "spark", "debris"]) {
    assert.ok(existsSync(new URL(`fx/${name}.webp`, root)), name);
  }
  assert.ok(existsSync(new URL("sounds/mech-explosion.ogg", root)));
});
