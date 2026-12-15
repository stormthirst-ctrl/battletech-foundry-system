import test from "node:test";
import assert from "node:assert/strict";
import {
  classifySlot,
  findAmmo,
  findWeapon,
  internalStructure,
  mtfToActorData,
  parseMtf
} from "../module/mtf.js";
import {
  deriveCriticalEffects,
  destroyLocationSlots,
  destroyMount,
  hasCase,
  legMovement,
  lifeSupportPilotDamage,
  rollCriticalSlot,
  weaponToHitModifier
} from "../module/criticals.js";

// A made-up 'Mech in MegaMek's .mtf layout (no published unit data bundled).
const TEST_MTF = `# comment line
chassis:Testbed
model:TST-1R
Config:Biped
techbase:Inner Sphere
mass:55
engine:275 XL Engine
structure:IS Standard
heat sinks:11 IS Double
walk mp:5
jump mp:3
armor:Standard(Inner Sphere)
LA armor:16
RA armor:16
LT armor:20
RT armor:20
CT armor:24
HD armor:9
LL armor:20
RL armor:20
RTL armor:6
RTR armor:6
RTC armor:8

Weapons:5
LRM 10, Left Torso
Medium Laser, Right Arm
Medium Laser, Right Arm
ER Medium Laser (R), Center Torso
Hatchet, Left Arm

Left Arm:
Shoulder
Upper Arm Actuator
Lower Arm Actuator
Hand Actuator
Hatchet
Hatchet
Hatchet
Hatchet
-Empty-
-Empty-
-Empty-
-Empty-

Right Arm:
Shoulder
Upper Arm Actuator
Lower Arm Actuator
Hand Actuator
Medium Laser
Medium Laser
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-

Left Torso:
Fusion Engine
Fusion Engine
Fusion Engine
LRM 10
LRM 10
IS Ammo LRM-10
IS Ammo LRM-10
ISCASE
Jump Jet
ISDoubleHeatSink
ISDoubleHeatSink
ISDoubleHeatSink

Right Torso:
Fusion Engine
Fusion Engine
Fusion Engine
IS Endo Steel
Jump Jet
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-
-Empty-

Center Torso:
Fusion Engine
Fusion Engine
Fusion Engine
Gyro
Gyro
Gyro
Gyro
Fusion Engine
Fusion Engine
Fusion Engine
ISERMediumLaser (R)
Jump Jet

Head:
Life Support
Sensors
Cockpit
-Empty-
Sensors
Life Support

Left Leg:
Hip
Upper Leg Actuator
Lower Leg Actuator
Foot Actuator
-Empty-
-Empty-

Right Leg:
Hip
Upper Leg Actuator
Lower Leg Actuator
Foot Actuator
-Empty-
-Empty-
`;

test("internal structure table", () => {
  assert.deepEqual(internalStructure(55), {
    head: 3, centerTorso: 18, leftTorso: 13, rightTorso: 13, leftArm: 9, rightArm: 9, leftLeg: 13, rightLeg: 13
  });
  assert.equal(internalStructure(100).centerTorso, 31);
  assert.throws(() => internalStructure(57));
});

test("weapon and ammo names resolve across MegaMek spellings and tech bases", () => {
  assert.equal(findWeapon("Medium Laser").damage, 5);
  assert.equal(findWeapon("ISMediumLaser").id, "IS:LaserMedium");
  assert.equal(findWeapon("ER Large Laser", "CL").damage, 10);
  assert.equal(findWeapon("ER Large Laser", "IS").damage, 8);
  assert.equal(findWeapon("CLERLargeLaser", "IS").damage, 10, "explicit Clan prefix wins");
  assert.equal(findWeapon("Autocannon/20").slots, 10);
  assert.equal(findWeapon("ISLBXAC10").name, "LB 10-X AC");
  assert.equal(findWeapon("CLLRM20").slots, 4);
  assert.equal(findWeapon("LRM 20").slots, 5);
  assert.equal(findWeapon("ISMediumPulseLaser").toHitModifier, -2);
  assert.equal(findWeapon("CLStreakSRM6").streak, true);
  assert.equal(findWeapon("Hatchet"), null);
  assert.equal(findAmmo("IS Ammo AC/5").weapon.name, "AC/5");
  assert.equal(findAmmo("IS Ammo LRM-15 Artemis-capable").weapon.name, "LRM 15");
  assert.equal(findAmmo("IS Gauss Ammo").weapon.explosion, 20);
  assert.equal(findAmmo("IS LB 10-X Cluster Ammo").weapon.name, "LB 10-X AC");
  assert.equal(findAmmo("Clan Ammo LRM-20 (Clan) Artemis-capable").weapon.tech, "CL");
  assert.equal(findAmmo("IS Ammo MG - Half").half, true);
  assert.equal(findAmmo("ISRotaryAC5 Ammo").weapon.shotsPerTon, 20);
});

test("slot classification", () => {
  assert.equal(classifySlot("-Empty-").kind, "empty");
  assert.equal(classifySlot("Fusion Engine").kind, "engine");
  assert.equal(classifySlot("IS Endo Steel").hittable, false);
  assert.equal(classifySlot("Clan Ferro-Fibrous").kind, "filler");
  assert.deepEqual([classifySlot("ISDoubleHeatSink").size, classifySlot("CLDoubleHeatSink", "CL").size], [3, 2]);
  assert.equal(classifySlot("Heat Sink").dissipation, 1);
  assert.equal(classifySlot("Medium Laser (R)").rear, true);
  assert.equal(classifySlot("CLERMediumLaser (OMNIPOD)", "CL").weapon.damage, 7);
});

test("parse the test 'Mech header, armour and weapons list", () => {
  const unit = parseMtf(TEST_MTF);
  assert.equal(unit.chassis, "Testbed");
  assert.equal(unit.mass, 55);
  assert.deepEqual(unit.heatSinks, { count: 11, type: "Double" });
  assert.deepEqual(unit.armor.centerTorso, { front: 24, rear: 8 });
  assert.equal(unit.weapons.length, 5);
  assert.equal(unit.slots.head.length, 6);
  assert.equal(unit.slots.leftTorso[7], "ISCASE");
});

test("build actor data: items, mounts and slot table", () => {
  const data = mtfToActorData(TEST_MTF);
  assert.equal(data.name, "Testbed TST-1R");
  assert.deepEqual(data.system.movement, { walk: 5, run: 8, jump: 3 });
  assert.equal(data.system.heat.sinks, 22);
  assert.equal(data.system.structure.centerTorso.max, 18);
  assert.deepEqual(data.system.armor.centerTorso, { front: 24, maxFront: 24, rear: 8, maxRear: 8 });

  const weapons = data.items.filter(item => item.type === "weapon");
  assert.deepEqual(weapons.map(w => w.name).sort(), ["ER Medium Laser (R)", "Hatchet", "LRM 10", "Medium Laser", "Medium Laser"]);
  const lrm = weapons.find(w => w.name === "LRM 10");
  assert.equal(lrm.system.ammoType, "IS LRM 10");
  assert.equal(lrm.system.cluster.size, 10);
  assert.equal(lrm.system.minRange, 6);
  const lasers = weapons.filter(w => w.name === "Medium Laser");
  assert.notEqual(lasers[0].system.mountId, lasers[1].system.mountId, "two adjacent 1-slot lasers are two mounts");
  const hatchet = weapons.find(w => w.name === "Hatchet");
  assert.equal(hatchet.system.weaponType, "other");
  assert.deepEqual(data.report.unsupported, ["Hatchet"]);

  const ammo = data.items.filter(item => item.type === "ammo");
  assert.equal(ammo.length, 2);
  assert.equal(ammo[0].system.shots, 12);
  assert.equal(ammo[0].system.damagePerShot, 10);
  assert.ok(data.items.some(item => item.type === "equipment" && item.name === "ISCASE"));

  const lt = data.system.slots.leftTorso;
  assert.equal(lt[3].mount, lt[4].mount, "LRM 10 is one two-slot mount");
  assert.equal(lt[9].mount, lt[11].mount, "IS double heat sink is one three-slot mount");
  assert.equal(lt[9].dissipation, 2);
  assert.equal(data.system.slots.rightTorso[3].hittable, false);
});

test("quads are rejected with a clear message", () => {
  assert.throws(() => mtfToActorData(TEST_MTF.replace("Config:Biped", "Config:Quad")), /not supported/);
});

test("critical slot roll: halves, rerolls and empty locations", () => {
  const { system } = mtfToActorData(TEST_MTF);
  const dice = seq => () => seq.shift();
  // 12-slot location: 4-6 picks the lower half, then slot 2 -> index 7 (CASE).
  assert.equal(rollCriticalSlot(system.slots.leftTorso, dice([5, 2])).index, 7);
  // Right torso: slot 4 is Endo Steel and 6+ are empty, so roll again until a hit.
  const result = rollCriticalSlot(system.slots.rightTorso, dice([1, 4, 4, 1, 1, 5]));
  assert.equal(result.index, 4);
  assert.deepEqual(result.rolls, [1, 4, 4, 1, 1, 5]);
  // 6-slot location: a single die.
  assert.equal(rollCriticalSlot(system.slots.head, dice([3])).index, 2);
  const allGone = system.slots.head.map(slot => ({ ...slot, destroyed: true }));
  assert.equal(rollCriticalSlot(allGone, dice([1])), null);
});

test("critical effects derived from damaged slots", () => {
  const { system } = mtfToActorData(TEST_MTF);
  let slots = structuredClone(system.slots);
  slots.centerTorso[0].destroyed = true;
  slots.leftTorso[0].destroyed = true;
  slots.centerTorso[3].destroyed = true;
  slots.head[1].destroyed = true;
  slots.rightArm[1].destroyed = true;
  slots.leftArm[0].destroyed = true;
  slots.leftLeg[2].destroyed = true;
  slots = destroyMount(slots, system.slots.leftTorso[9].mount);
  let effects = deriveCriticalEffects(slots, { gyro: "Standard Gyro", structure: system.structure });
  assert.equal(effects.engineHits, 2);
  assert.equal(effects.engineHeat, 10);
  assert.equal(effects.engineDestroyed, false);
  assert.equal(effects.gyroHits, 1);
  assert.equal(effects.gyroPilotingModifier, 3);
  assert.equal(effects.sensorToHit, 2);
  assert.equal(effects.dissipationLost, 2, "one double heat sink, counted once");
  assert.equal(weaponToHitModifier("rightArm", effects), 1);
  assert.equal(weaponToHitModifier("leftArm", effects), 4, "shoulder replaces other actuator modifiers");
  assert.equal(weaponToHitModifier("leftTorso", effects), 0);
  assert.deepEqual(legMovement(5, effects.legs), { walk: 4, canRun: true });

  // Losing the right torso of an XL engine adds three engine slots: destroyed.
  slots = destroyLocationSlots(slots, ["rightTorso"]);
  effects = deriveCriticalEffects(slots, { structure: system.structure });
  assert.equal(effects.engineDestroyed, true);
  assert.equal(effects.jumpJetsLost, 1);
});

test("leg damage, CASE and life support", () => {
  assert.deepEqual(legMovement(5, { hips: 1, actuators: 0, destroyed: 0 }), { walk: 3, canRun: true });
  assert.deepEqual(legMovement(5, { hips: 2, actuators: 0, destroyed: 0 }), { walk: 2, canRun: true });
  assert.deepEqual(legMovement(5, { hips: 0, actuators: 0, destroyed: 1 }), { walk: 1, canRun: false });
  const { system } = mtfToActorData(TEST_MTF);
  assert.equal(hasCase(system.slots.leftTorso), true);
  assert.equal(hasCase(system.slots.rightTorso), false);
  assert.equal(lifeSupportPilotDamage(16, 1), 1);
  assert.equal(lifeSupportPilotDamage(25, 1), 2);
  assert.equal(lifeSupportPilotDamage(30, 0), 0);
});
