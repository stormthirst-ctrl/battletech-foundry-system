import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDamage,
  attackDirection,
  bearing,
  blowOffLimb,
  calculateToHit,
  clusterHits,
  consciousnessTarget,
  criticalDetermination,
  damageGroups,
  facingFromRotation,
  firingAngle,
  heatFiringModifier,
  heatMovementPenalty,
  hitLocation,
  rangeBracket,
  resolveHeatPhase,
  shutdownAvoidTarget,
  ammoExplosionAvoidTarget,
  worstAmmoBin
} from "../module/combat.js";

function freshMech() {
  const a = (front, rear) => (rear === undefined
    ? { front, maxFront: front }
    : { front, maxFront: front, rear, maxRear: rear });
  const s = value => ({ value, max: value });
  return {
    armor: {
      head: a(9), centerTorso: a(20, 6), leftTorso: a(16, 5), rightTorso: a(16, 5),
      leftArm: a(12), rightArm: a(12), leftLeg: a(16), rightLeg: a(16)
    },
    structure: {
      head: s(3), centerTorso: s(16), leftTorso: s(12), rightTorso: s(12),
      leftArm: s(8), rightArm: s(8), leftLeg: s(12), rightLeg: s(12)
    }
  };
}

test("attack direction follows MegaMek BattleMech arcs", () => {
  assert.equal(attackDirection(0), "front");
  assert.equal(attackDirection(60), "front");
  assert.equal(attackDirection(90), "front");
  assert.equal(attackDirection(120), "right");
  assert.equal(attackDirection(150), "right");
  assert.equal(attackDirection(180), "rear");
  assert.equal(attackDirection(210), "left");
  assert.equal(attackDirection(240), "left");
  assert.equal(attackDirection(270), "front");
  assert.equal(attackDirection(300), "front");
});

test("firing angle rotates the bearing into the target's facing", () => {
  // Target faces north; attacker directly south of it is behind it.
  const target = { x: 0, y: 0 };
  const south = { x: 0, y: 100 };
  assert.equal(firingAngle(bearing(target, south), 0), 180);
  assert.equal(attackDirection(firingAngle(bearing(target, south), 0)), "rear");
  // Same attacker, target turned to face south: now a front attack.
  assert.equal(attackDirection(firingAngle(bearing(target, south), 3)), "front");
  // Attacker south-east of a north-facing target hits its right side;
  // due east lies exactly on the dividing line and defaults to front.
  const southEast = { x: 86.6, y: 50 };
  assert.equal(attackDirection(firingAngle(bearing(target, southEast), 0)), "right");
  assert.equal(attackDirection(firingAngle(bearing(target, { x: 100, y: 0 }), 0)), "front");
  // Foundry art faces down at rotation 0: a token moved north is rotated 180.
  assert.equal(facingFromRotation(0), 3);
  assert.equal(facingFromRotation(180), 0);
  assert.equal(facingFromRotation(-120), 1);
  assert.equal(facingFromRotation(240), 1);
  assert.equal(facingFromRotation(120), 5);
  assert.equal(facingFromRotation(179), 0);
});

test("hit location table rows", () => {
  assert.deepEqual(hitLocation(2, "front"), { roll: 2, location: "centerTorso", rear: false, tac: true });
  assert.equal(hitLocation(4, "front").location, "rightArm");
  assert.equal(hitLocation(9, "front").location, "leftLeg");
  assert.equal(hitLocation(12, "rear").location, "head");
  assert.equal(hitLocation(7, "rear").rear, true);
  assert.equal(hitLocation(2, "left").location, "leftTorso");
  assert.equal(hitLocation(8, "left").location, "centerTorso");
  assert.equal(hitLocation(11, "right").location, "leftLeg");
  assert.throws(() => hitLocation(13, "front"));
});

test("range brackets and minimum range", () => {
  const lrm = { short: 7, medium: 14, long: 21 };
  assert.deepEqual(rangeBracket(3, lrm, 6), { bracket: "short", modifier: 0, minimumModifier: 4, inRange: true, distance: 3 });
  assert.equal(rangeBracket(6, lrm, 6).minimumModifier, 1);
  assert.equal(rangeBracket(7, lrm, 6).minimumModifier, 0);
  assert.equal(rangeBracket(10, lrm).modifier, 2);
  assert.equal(rangeBracket(21, lrm).modifier, 4);
  assert.equal(rangeBracket(22, lrm).inRange, false);
});

test("heat scale thresholds", () => {
  assert.equal(heatFiringModifier(7), 0);
  assert.equal(heatFiringModifier(8), 1);
  assert.equal(heatFiringModifier(13), 2);
  assert.equal(heatFiringModifier(17), 3);
  assert.equal(heatFiringModifier(24), 4);
  assert.equal(heatMovementPenalty(4), 0);
  assert.equal(heatMovementPenalty(15), 3);
  assert.equal(shutdownAvoidTarget(13), null);
  assert.equal(shutdownAvoidTarget(14), 4);
  assert.equal(shutdownAvoidTarget(22), 8);
  assert.equal(shutdownAvoidTarget(30), "auto");
  assert.equal(ammoExplosionAvoidTarget(18), null);
  assert.equal(ammoExplosionAvoidTarget(19), 4);
  assert.equal(ammoExplosionAvoidTarget(28), 8);
});

test("heat phase dissipates and reports rolls", () => {
  const result = resolveHeatPhase({ current: 5, movementHeat: 2, weaponHeat: 20, sinks: 10 });
  assert.equal(result.heat, 17);
  assert.equal(result.generated, 22);
  assert.equal(result.shutdownTarget, 4);
  assert.equal(resolveHeatPhase({ current: 18, sinks: 0 }).shutdownTarget, 6);
  assert.equal(result.firingModifier, 3);
  assert.equal(resolveHeatPhase({ current: 3, sinks: 10 }).heat, 0);
  assert.equal(resolveHeatPhase({ current: 10, sinks: 10, shutdown: true }).restartTarget, "auto-restart");
});

test("to-hit sums modifiers and rejects impossible shots", () => {
  const range = rangeBracket(5, { short: 3, medium: 6, long: 9 });
  const shot = calculateToHit({
    gunnery: 4, range, attackerMovement: 1, targetMovement: 2, attackerHeat: 9, targetWoods: 1
  });
  assert.equal(shot.target, 4 + 2 + 1 + 2 + 1 + 1);
  assert.equal(calculateToHit({ gunnery: 4, range: rangeBracket(8, { short: 3, medium: 6, long: 9 }), attackerMovement: 3, targetMovement: 2 }).possible, false);
  assert.equal(shot.possible, true);
  assert.equal(calculateToHit({ gunnery: 4, range: rangeBracket(20, { short: 3, medium: 6, long: 9 }) }).possible, false);
  assert.equal(calculateToHit({ gunnery: 4, range, interveningWoods: 3 }).possible, false);
  const prone = calculateToHit({ gunnery: 4, range: rangeBracket(1, { short: 3, medium: 6, long: 9 }), targetProne: true, distance: 1 });
  assert.equal(prone.target, 2);
});

test("cluster hits table columns", () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(r => clusterHits(5, r)), [1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5]);
  assert.deepEqual([2, 7, 12].map(r => clusterHits(20, r)), [6, 12, 20]);
  assert.deepEqual([2, 7, 12].map(r => clusterHits(6, r)), [2, 4, 6]);
  assert.deepEqual(damageGroups(12, 1, 5), [5, 5, 2]);
  assert.deepEqual(damageGroups(3, 2, 1), [2, 2, 2]);
});

test("damage fills armour, then structure, then transfers inward", () => {
  const mech = freshMech();
  const hit = applyDamage(mech, { location: "rightArm", damage: 25 });
  assert.equal(hit.armor.rightArm.front, 0);
  assert.equal(hit.structure.rightArm.value, 0);
  assert.deepEqual(hit.destroyed, ["rightArm"]);
  assert.equal(hit.armor.rightTorso.front, 11);
  assert.deepEqual(hit.structureDamaged, ["rightArm"]);
  // Original state untouched.
  assert.equal(mech.armor.rightArm.front, 12);
});

test("rear hits use rear armour and transfer to the same side", () => {
  const hit = applyDamage(freshMech(), { location: "leftTorso", damage: 20, rear: true });
  assert.equal(hit.armor.leftTorso.rear, 0);
  assert.equal(hit.structure.leftTorso.value, 0);
  assert.equal(hit.armor.leftTorso.front, 0, "a destroyed location loses all its armour");
  const partial = applyDamage(freshMech(), { location: "leftTorso", damage: 7, rear: true });
  assert.equal(partial.armor.leftTorso.front, 16);
  assert.equal(partial.structure.leftTorso.value, 10);
  assert.ok(hit.destroyed.includes("leftTorso"));
  assert.ok(hit.destroyed.includes("leftArm"), "side torso loss takes the arm");
  assert.equal(hit.armor.centerTorso.rear, 3);
});

test("hits on destroyed locations transfer, head and CT end the 'Mech", () => {
  let mech = applyDamage(freshMech(), { location: "leftArm", damage: 20 });
  mech = applyDamage(mech, { location: "leftArm", damage: 5 });
  assert.equal(mech.armor.leftTorso.front, 11);
  const head = applyDamage(freshMech(), { location: "head", damage: 12 });
  assert.equal(head.headHits, 1);
  assert.equal(head.mechDestroyed, true);
  const ammo = applyDamage(freshMech(), { location: "centerTorso", damage: 10, internalOnly: true });
  assert.equal(ammo.armor.centerTorso.front, 20);
  assert.equal(ammo.structure.centerTorso.value, 6);
});

test("critical determination and limb loss", () => {
  assert.equal(criticalDetermination(7, "leftTorso").crits, 0);
  assert.equal(criticalDetermination(8, "leftTorso").crits, 1);
  assert.equal(criticalDetermination(11, "leftTorso").crits, 2);
  assert.equal(criticalDetermination(12, "leftTorso").crits, 3);
  assert.equal(criticalDetermination(12, "leftArm").blownOff, true);
  assert.equal(criticalDetermination(12, "head").headDestroyed, true);
  const blown = blowOffLimb(freshMech(), "rightLeg");
  assert.equal(blown.structure.rightLeg.value, 0);
  assert.equal(blown.mechDestroyed, false);
});

test("pilot consciousness and ammo bins", () => {
  assert.equal(consciousnessTarget(0), null);
  assert.equal(consciousnessTarget(1), 3);
  assert.equal(consciousnessTarget(4), 10);
  assert.equal(consciousnessTarget(6), "dead");
  const bin = worstAmmoBin([
    { id: "a", shots: 24, damagePerShot: 1 },
    { id: "b", shots: 10, damagePerShot: 5 },
    { id: "c", shots: 0, damagePerShot: 20 }
  ]);
  assert.equal(bin.id, "b");
  assert.equal(bin.explosionDamage, 50);
});

test("async critical slot picks match the sync rules", async () => {
  const { rollCriticalSlot, rollCriticalSlotAsync } = await import("../module/criticals.js");
  const slots = Array.from({ length: 12 }, (_, i) => ({ name: `S${i}`, hittable: i !== 0 && i !== 7, destroyed: i === 3 }));
  const sequence = [1, 1, 2, 4, 5, 2, 6, 6];
  const syncDice = [...sequence];
  const asyncDice = [...sequence];
  const sync = rollCriticalSlot(slots, () => syncDice.shift());
  const viaAsync = await rollCriticalSlotAsync(slots, async () => asyncDice.shift());
  assert.deepEqual(viaAsync, sync);
  // (1,1) slot 0 not hittable, (2,4) slot 3 destroyed, (5,2) slot 7 not hittable, (6,6) slot 11.
  assert.deepEqual(sync, { index: 11, rolls: [1, 1, 2, 4, 5, 2, 6, 6] });
});
