import test from "node:test";
import assert from "node:assert/strict";
import { defaultSprite, spriteFile, spritePath, tokenSpritePath } from "../module/sprites.js";

const index = {
  exact: { "atlas as7-k": "Atlas_7K.webp", "black hawk (nova) a": "BlackHawk_A.webp" },
  chassis: { atlas: "Atlas.webp", "black hawk (nova)": "BlackHawk.webp" }
};

test("sprite lookup: exact, chassis, Clan names, weight-class default", () => {
  assert.equal(spriteFile(index, { chassis: "Atlas", model: "AS7-K" }), "Atlas_7K.webp");
  assert.equal(spriteFile(index, { chassis: "Atlas", model: "AS7-D" }), "Atlas.webp");
  assert.equal(spriteFile(index, { chassis: "Black Hawk", clanName: "Nova", model: "A" }), "BlackHawk_A.webp");
  assert.equal(spriteFile(index, { chassis: "Black Hawk", clanName: "Nova", model: "Z" }), "BlackHawk.webp");
  assert.equal(spriteFile(index, { chassis: "Nobody", model: "X", tonnage: 35 }), "default_light.webp");
  assert.deepEqual([15, 20, 40, 60, 80, 120].map(defaultSprite),
    ["default_ultra_light.webp", "default_light.webp", "default_medium.webp", "default_heavy.webp", "default_assault.webp", "default_super_heavy.webp"]);
  assert.equal(spritePath(index, { chassis: "Atlas" }), "systems/battletech-foundry-system/assets/mechs/Atlas.webp");
  assert.equal(tokenSpritePath(index, { chassis: "Atlas" }), "systems/battletech-foundry-system/assets/mechs/tokens/Atlas.webp");
});
