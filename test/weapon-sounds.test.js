import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as weaponData from "../module/weapon-data.js";
import { attackSoundPlan, IMPACT_SOUND_KEYS, impactSound, WEAPON_SOUND_KEYS, weaponSound } from "../module/weapon-sounds.js";

const weapons = Object.values(weaponData).find(v => Array.isArray(v)) ?? Object.values(Object.values(weaponData)[0]);

test("every known weapon has a sound that exists", () => {
  for (const w of weapons) {
    const sound = weaponSound({ weaponType: w.type, damage: w.damage }, w.name);
    assert.ok(WEAPON_SOUND_KEYS.includes(sound.key), `${w.name}: ${sound.key}`);
  }
  for (const key of [...WEAPON_SOUND_KEYS, ...IMPACT_SOUND_KEYS]) {
    assert.ok(existsSync(new URL(`../assets/sounds/weapons/${key}.ogg`, import.meta.url)), key);
  }
});

test("weapon families sound right", () => {
  const sound = (type, name, damage) => weaponSound({ weaponType: type, damage }, name);
  assert.equal(sound("laser", "Medium Laser").key, "laser-medium");
  assert.equal(sound("laser", "ER Large Laser").key, "laser-large");
  assert.equal(sound("laser", "Small Pulse Laser").key, "laser-pulse");
  assert.equal(sound("ppc", "ER PPC").key, "ppc");
  assert.deepEqual(sound("autocannon", "AC/20", 20), { key: "ac-heavy", shots: 1 });
  assert.deepEqual(sound("autocannon", "Ultra AC/5", 5), { key: "ac-light", shots: 2 });
  assert.deepEqual(sound("autocannon", "Rotary AC/2", 2), { key: "ac-light", shots: 6 });
  assert.equal(sound("missile", "LRM 20").key, "lrm");
  assert.equal(sound("missile", "Streak SRM 4").key, "srm");
  assert.equal(sound("other", "TAG").key, "laser-small");
  assert.equal(sound("other", "Arrow IV").key, "srm");
});

test("impacts are smaller than a destroyed 'Mech and scale with damage", () => {
  assert.equal(impactSound(2), "impact-small");
  assert.equal(impactSound(5), "impact-medium");
  assert.equal(impactSound(20), "impact-large");
});

test("sound plan: shot, then staggered impacts; nothing when it didn't fire", () => {
  const miss = attackSoundPlan({ key: "laser-medium", shots: 1, fired: true, impacts: [] });
  assert.equal(miss.fire.length, 1);
  assert.equal(miss.impacts.length, 0);
  assert.deepEqual(attackSoundPlan({ key: "srm", shots: 1, fired: false, impacts: [] }), { fire: [], impacts: [] });
  const lrm = attackSoundPlan({ key: "lrm", shots: 1, fired: true, impacts: [5, 5, 2] });
  assert.equal(lrm.impacts.length, 3);
  assert.ok(lrm.impacts[0].at > lrm.fire[0].at);
  assert.ok(lrm.impacts[1].at > lrm.impacts[0].at);
  assert.match(lrm.impacts[2].src, /impact-small\.ogg$/);
  const rotary = attackSoundPlan({ key: "ac-light", shots: 6, fired: true, impacts: Array(20).fill(2) });
  assert.equal(rotary.fire.length, 6);
  assert.equal(rotary.impacts.length, 8, "capped so a big salvo doesn't become a wall of noise");
});
