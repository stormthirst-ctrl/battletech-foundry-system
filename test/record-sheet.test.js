import test from "node:test";
import assert from "node:assert/strict";
import {
  FRONT_SHAPES, armorDiagram, critTable, damageLabel, heatEffectsAt, heatScale,
  pipClickValue, pipGrid, structureDiagram, warriorHitBoxes
} from "../module/record-sheet.js";
import { mtfToActorData } from "../module/mtf.js";
import fs from "node:fs";

const mtfText = fs.readFileSync(new URL("./mtf.test.js", import.meta.url), "utf8").match(/const TEST_MTF = `([\s\S]*?)`;/)[1];

test("pip grid fits every circle inside its box without overlap", () => {
  for (const [key, shape] of Object.entries(FRONT_SHAPES)) {
    for (const count of [1, 2, 7, 20, 34, 47]) {
      const { radius, pips } = pipGrid(count, shape.box);
      const [x, y, w, h] = shape.box;
      assert.equal(pips.length, count);
      for (const pip of pips) {
        assert.ok(pip.cx - radius >= x - 0.1 && pip.cx + radius <= x + w + 0.1, `${key} ${count} x`);
        assert.ok(pip.cy - radius >= y - 0.1 && pip.cy + radius <= y + h + 0.1, `${key} ${count} y`);
      }
      for (let i = 1; i < pips.length; i += 1) {
        const d = Math.hypot(pips[i].cx - pips[i - 1].cx, pips[i].cy - pips[i - 1].cy);
        assert.ok(d >= radius * 2 - 0.2 || pips[i].cy !== pips[i - 1].cy, `${key} ${count} overlap`);
      }
    }
  }
  assert.deepEqual(pipGrid(0, [0, 0, 10, 10]).pips, []);
});

test("armour and structure diagrams mark lost points", () => {
  const { system } = mtfToActorData(mtfText);
  system.armor.centerTorso.front = 20;
  system.structure.leftArm.value = 0;
  const armor = armorDiagram(system);
  const ct = armor.front.find(l => l.key === "centerTorso");
  assert.equal(ct.pips.length, 24);
  assert.equal(ct.pips.filter(p => p.intact).length, 20);
  assert.equal(armor.rear.find(l => l.key === "centerTorso").max, 8);
  assert.equal(armor.front.find(l => l.key === "leftArm").destroyed, true);
  const structure = structureDiagram(system);
  assert.equal(structure.find(l => l.key === "centerTorso").max, 18);
});

test("clicking circles damages from that circle on, or repairs up to it", () => {
  assert.equal(pipClickValue(10, 7), 7);
  assert.equal(pipClickValue(10, 0), 0);
  assert.equal(pipClickValue(5, 8), 9);
});

test("heat scale effects and markers", () => {
  assert.deepEqual(heatEffectsAt(5), ["−1 MP"]);
  assert.deepEqual(heatEffectsAt(8), ["+1 to-hit"]);
  assert.deepEqual(heatEffectsAt(14), ["Shutdown, avoid 4+"]);
  assert.deepEqual(heatEffectsAt(19), ["Ammo explosion, avoid 4+"]);
  assert.deepEqual(heatEffectsAt(30), ["Shutdown", "−6 MP"]);
  const rows = heatScale(9, 15);
  assert.equal(rows.length, 31);
  assert.equal(rows.find(r => r.current).heat, 9);
  assert.equal(rows.find(r => r.projected).heat, 15);
  assert.equal(rows.filter(r => r.filled).length, 9);
});

test("warrior hit boxes and crit table layout", () => {
  assert.deepEqual(warriorHitBoxes(2).map(b => [b.consciousness, b.marked]),
    [["3", true], ["5", true], ["7", false], ["10", false], ["11", false], ["Dead", false]]);
  const { system } = mtfToActorData(mtfText);
  const table = critTable(system.slots, system.crits ?? {}, system.structure);
  assert.deepEqual(table.map(col => col.map(l => l.key)), [["leftArm", "leftTorso", "leftLeg"], ["head", "centerTorso"], ["rightArm", "rightTorso", "rightLeg"]]);
  const lt = table[0][1];
  assert.deepEqual(lt.groups.map(g => [g.label, g.rows.length]), [["1-3", 6], ["4-6", 6]]);
  assert.equal(lt.groups[0].rows[3].continues, true, "LRM 10 bracket");
  assert.equal(table[1][0].groups.length, 1, "head has one group of six");
  assert.equal(table[0][0].groups[1].rows[2].name, "Roll Again");
  assert.equal(damageLabel({ damage: 1, cluster: { size: 10, damagePerMissile: 1 } }), "1/Msl [C]");
  assert.equal(damageLabel({ damage: 5, cluster: { size: 0 } }), "5");
});
