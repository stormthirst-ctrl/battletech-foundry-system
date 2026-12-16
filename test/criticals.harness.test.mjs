// Drives import → attack → slot criticals → explosions → End Phase with
// stubbed Foundry globals. Run with `node --test`.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

let dice = [];
let slotDice = [];
globalThis.Roll = class {
  constructor(formula) { this.formula = formula; }
  async evaluate() {
    await Promise.resolve(); // like manual or physical dice entry: never instant
    if (this.formula === "12d6") {
      this.dice = [{ results: Array.from({ length: 12 }, () => ({ result: slotDice.length ? slotDice.shift() : 1 })) }];
      this.total = this.dice[0].results.reduce((sum, die) => sum + die.result, 0);
    } else {
      this.total = dice.length ? dice.shift() : 7;
    }
    return this;
  }
  // Foundry throws this when the dice can't be rolled instantly; the system must not rely on it.
  evaluateSync() { throw new Error("This Roll contains terms that cannot be synchronously evaluated."); }
};
const chat = [];
globalThis.ChatMessage = { create: async data => { chat.push(data); return data; }, getSpeaker: () => ({}) };
const notes = [];
globalThis.ui = { notifications: { warn: m => notes.push(m), info: m => notes.push(m), error: m => notes.push(m) } };
globalThis.Hooks = { on() {} };
let dialogAnswer = null;
globalThis.foundry = {
  utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) },
  applications: { api: { DialogV2: { wait: async () => dialogAnswer } }, ux: { FormDataExtended: class {} } }
};
globalThis.game = { user: { targets: new Set() }, settings: { get: () => false } };
globalThis.canvas = {
  tokens: { controlled: [] },
  grid: {
    measurePath: ([a, b]) => ({ spaces: Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 100) }),
    getDirectPath: () => [],
    getCenterPoint: o => o
  }
};

const setPath = (obj, path, value) => {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
};

const { mtfToActorData } = await import("../module/mtf.js");
const fc = await import("../module/foundry-combat.js");
const mtfText = fs.readFileSync(new URL("./mtf.test.js", import.meta.url), "utf8").match(/const TEST_MTF = `([\s\S]*?)`;/)[1];

function importedMech(name) {
  const data = mtfToActorData(mtfText);
  const system = structuredClone(data.system);
  Object.assign(system, {
    pilot: { name: "", gunnery: 4, piloting: 5, hits: 0, conscious: true },
    movement: { ...system.movement, mode: "stand", hexesMoved: 0, mpSpent: 0, attackerModifier: 0, targetModifier: 0, heatGenerated: 0, terrain: {} },
    heat: { ...system.heat, current: 0, weapons: 0, other: 0, shutdown: false },
    status: { prone: false, destroyed: false },
    crits: Object.fromEntries(Object.keys(system.armor).map(k => [k, 0]))
  });
  Object.defineProperty(system, "toObject", { value: () => structuredClone(system), enumerable: false });
  const items = data.items.map((item, i) => {
    const doc = { id: `i${i}`, name: item.name, type: item.type, system: structuredClone(item.system) };
    doc.update = async u => { for (const [k, v] of Object.entries(u)) setPath(doc, k, v); };
    return doc;
  });
  items.get = id => items.find(item => item.id === id);
  const actor = {
    id: name, name, type: "mech", uuid: `Actor.${name}`, isOwner: true, system, items,
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(actor, k, v); },
    async updateEmbeddedDocuments(type, updates) {
      for (const u of updates) { const it = items.get(u._id); for (const [k, v] of Object.entries(u)) if (k !== "_id") setPath(it, k, v); }
    },
    getActiveTokens: () => []
  };
  return actor;
}

test("ammunition critical explodes, CASE stops it spreading", async () => {
  const mech = importedMech("Testbed");
  // 4 damage internal to the left torso (armour stripped), crit roll 8 = 1 crit,
  // slot roll lower half (4) slot 1 -> index 6: the second LRM 10 ammo bin.
  mech.system.armor.leftTorso.front = 0;
  dice = [8, 7];
  slotDice = [4, 1];
  const { lines } = await fc.applyHitsToMech(mech, [{ location: "leftTorso", damage: 4 }]);
  const text = lines.join("\n");
  assert.match(text, /LRM 10 Ammo explodes/);
  assert.match(text, /CASE stops it spreading/);
  assert.equal(mech.system.structure.leftTorso.value, 0, "120 damage destroys the left torso");
  assert.equal(mech.system.structure.centerTorso.value, 18, "CASE: nothing transfers to the CT");
  assert.equal(mech.system.pilot.hits, 2);
  assert.equal(mech.items.filter(i => i.type === "ammo").find(i => i.system.mountId === mech.system.slots.leftTorso[6].mount).system.shots, 0);
  // The XL engine's three left-torso slots are gone with the location: destroyed.
  assert.equal(mech.system.status.destroyed, true);
  assert.match(text, /engine destroyed/);
});

test("weapon critical destroys the weapon and blocks firing; sensors and actuators add to-hit", async () => {
  const mech = importedMech("Testbed2");
  mech.system.armor.rightArm.front = 0;
  dice = [9];             // one crit in the right arm
  slotDice = [1, 5];      // upper half, slot 5 -> Medium Laser (first)
  await fc.applyHitsToMech(mech, [{ location: "rightArm", damage: 2 }]);
  const lasers = mech.items.filter(i => i.name === "Medium Laser");
  const blocked = lasers.map(l => fc.weaponBlockedReason(mech, l));
  assert.match(blocked[0], /destroyed by a critical hit/);
  assert.equal(blocked[1], null, "the other laser still works");

  // Upper arm actuator hit: +1 for the surviving arm laser.
  mech.system.slots.rightArm[1].destroyed = true;
  mech.system.slots.head[1].destroyed = true;   // one sensor hit: +2
  const attacker = { actor: mech, center: { x: 0, y: 300 }, document: { uuid: "a", rotation: 0, elevation: 0, parent: { regions: [] } } };
  const target = importedMech("Target");
  const targetToken = { name: "Target", actor: target, center: { x: 0, y: 0 }, document: { uuid: "t", rotation: 0, elevation: 0, parent: { regions: [] } } };
  mech.getActiveTokens = () => [attacker];
  game.user.targets = new Set([targetToken]);
  dialogAnswer = { direction: "front", targetWoods: 0, interveningWoods: 0, secondaryTarget: "0", other: 0, partialCover: false };
  dice = [2];             // miss
  await fc.fireWeapon(mech, lasers[1]);
  const card = chat.at(-1).content;
  assert.match(card, /Needs <strong>7\+/, "gunnery 4 + 3 hexes short 0 + sensors 2 + actuator 1");
  assert.match(card, /Sensor damage \+2/);
  assert.match(card, /Arm actuator damage \+1/);
});

test("Streak without a lock costs nothing; pulse lasers get -2", async () => {
  const mech = importedMech("Streaker");
  const streak = {
    id: "s1", name: "Streak SRM 6", type: "weapon",
    system: { location: "leftTorso", damage: 2, heat: 4, minRange: 0, ammoType: "IS Streak SRM 6", ammoPerShot: 1,
      range: { short: 3, medium: 6, long: 9 }, cluster: { size: 6, damagePerMissile: 2, groupSize: 1 },
      streak: true, toHitModifier: 0, explosion: 0, mountId: "", firedThisTurn: false },
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(streak, k, v); }
  };
  const bin = { id: "b1", name: "Streak Ammo", type: "ammo",
    system: { ammoType: "IS Streak SRM 6", location: "leftTorso", shots: 15, maxShots: 15, damagePerShot: 12, mountId: "" },
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(bin, k, v); } };
  mech.items.push(streak, bin);
  const attacker = { actor: mech, center: { x: 0, y: 300 }, document: { uuid: "a", rotation: 0, elevation: 0, parent: { regions: [] } } };
  mech.getActiveTokens = () => [attacker];
  dice = [3];
  await fc.fireWeapon(mech, streak);
  assert.equal(mech.system.heat.weapons, 0);
  assert.equal(bin.system.shots, 15);
  assert.match(chat.at(-1).content, /No lock/);

  streak.system.firedThisTurn = false;
  dice = [11, 8, 7, 6, 5, 4, 9];
  await fc.fireWeapon(mech, streak);
  const attack = chat.at(-1).flags["battletech-foundry-system"].attack;
  assert.equal(attack.hits.length, 6, "all six missiles hit, no cluster roll");
  assert.equal(mech.system.heat.weapons, 4);
  assert.equal(bin.system.shots, 14);
});

test("End Phase: engine heat, lost heat sinks, life support", async () => {
  const mech = importedMech("Hot");
  mech.system.slots.centerTorso[0].destroyed = true;                   // engine hit: +5
  const sinkMount = mech.system.slots.leftTorso[9].mount;
  for (const slot of mech.system.slots.leftTorso) if (slot.mount === sinkMount) slot.destroyed = true;  // -2
  mech.system.slots.head[0].destroyed = true;                          // life support
  mech.system.heat.weapons = 10;
  dice = [12, 12];                                                     // shutdown avoid, consciousness
  await fc.endTurn(mech);
  // 0 + 10 + 5 engine - (22 - 2) = 0 ... so add more heat to test life support
  assert.equal(mech.system.heat.current, 0);
  mech.system.heat.weapons = 40;
  dice = [12, 12, 12];
  await fc.endTurn(mech);
  assert.equal(mech.system.heat.current, 25, "40 + 5 engine - 20 dissipation");
  assert.equal(mech.system.pilot.hits, 2, "life support at heat 25: 2 hits");
  const end = chat.at(-1).content;
  assert.match(end, /Engine damage adds 5 heat/);
  assert.match(end, /Destroyed heat sinks: −2 dissipation/);
});

test("movement with leg and jump jet damage", () => {
  const mech = importedMech("Legs");
  mech.system.slots.leftLeg[0].destroyed = true;                       // hip: 5 -> 3
  const jumpJet = mech.system.slots.centerTorso[11];
  jumpJet.destroyed = true;
  let ratings = fc.effectiveMovementRatings(mech.system);
  assert.deepEqual([ratings.walk, ratings.run, ratings.jump], [3, 5, 2]);
  mech.system.structure.rightLeg.value = 0;
  ratings = fc.effectiveMovementRatings(mech.system);
  assert.deepEqual([ratings.walk, ratings.run], [1, 1]);
});

test("automatic damage: off, GM applies once, other clients stay out, no-GM fallback", async () => {
  const target = importedMech("AutoTarget");
  globalThis.fromUuid = async uuid => (uuid === "Token.t" ? { actor: target } : null);
  let auto = false;
  let gm = { isSelf: true };
  game.settings = { get: (_, key) => (key === "autoApplyDamage" ? auto : false) };
  game.users = { get activeGM() { return gm; } };
  game.user.id = "me";
  const makeMessage = id => {
    const flags = { attack: { targetTokenUuid: "Token.t", attacker: "A", weapon: "AC/20", applied: false,
      hits: [{ location: "centerTorso", damage: 20, rear: false, tac: false }] } };
    return {
      id, author: { id: "me" },
      getFlag: (_, key) => flags[key],
      async setFlag(_, key, value) { flags[key] = value; },
      canUserModify: () => true
    };
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));
  const armor = () => target.system.armor.centerTorso.front;

  const start = armor();
  fc.autoApplyAttack(makeMessage("m1"));
  await settle();
  assert.equal(armor(), start, "setting off: nothing happens");

  auto = true;
  const m2 = makeMessage("m2");
  fc.autoApplyAttack(m2);
  await settle();
  assert.equal(armor(), start - 20, "GM client applies");
  assert.equal(m2.getFlag("x", "attack").applied, true);
  fc.autoApplyAttack(m2);
  assert.equal(await fc.applyAttackMessage(m2, { quiet: true }), false, "never twice");
  await settle();
  assert.equal(armor(), start - 20);

  gm = { isSelf: false };
  fc.autoApplyAttack(makeMessage("m3"));
  await settle();
  assert.equal(armor(), start - 20, "a non-GM client leaves it to the GM");

  gm = null;
  fc.autoApplyAttack(makeMessage("m4"));
  await settle();
  assert.equal(target.system.armor.centerTorso.front, Math.max(0, start - 40), "no GM: the attacker applies to a 'Mech it owns");
});

test("only fire on the 'Mech's turn", async () => {
  const mech = importedMech("TurnTaker");
  const other = importedMech("Enemy");
  const weapon = mech.items.find(item => item.type === "weapon");
  let on = true;
  game.settings = { get: (_, key) => (key === "fireOnlyOnTurn" ? on : false) };
  const combatants = [
    { actorId: "TurnTaker", tokenId: "t1", name: "TurnTaker" },
    { actorId: "Enemy", tokenId: "t2", name: "Enemy" }
  ];
  const combat = { started: true, combatants, combatant: combatants[1] };
  game.combat = combat;

  assert.equal(fc.turnBlockedReason(mech), "It's not TurnTaker's turn (Enemy is up).");
  assert.equal(fc.weaponBlockedReason(mech, weapon), "It's not TurnTaker's turn (Enemy is up).", "sheet and HUD grey it out");
  assert.equal(fc.weaponBlockedReason(mech, weapon, { ignoreTurn: true }), null);
  assert.equal(fc.turnBlockedReason(other), null);
  combat.combatant = combatants[0];
  assert.equal(fc.turnBlockedReason(mech), null, "its own turn");
  assert.equal(fc.turnBlockedReason(importedMech("Bystander")), "Bystander isn't in the combat.");
  // An unlinked token's actor is matched by its token, not the shared base actor.
  const tokenActor = Object.assign(importedMech("TurnTaker"), { isToken: true, token: { id: "t2" } });
  assert.match(fc.turnBlockedReason(tokenActor), /not TurnTaker's turn/);
  combat.started = false;
  assert.equal(fc.turnBlockedReason(mech), null, "combat not started: fire freely");
  combat.started = true;
  combat.combatant = combatants[1];
  on = false;
  assert.equal(fc.turnBlockedReason(mech), null, "setting off");
  on = true;

  // A player is stopped; the GM is asked.
  const chatBefore = chat.length;
  notes.length = 0;
  game.user.isGM = false;
  await fc.fireWeapon(mech, weapon);
  assert.match(notes.at(-1), /not TurnTaker's turn/);
  assert.equal(chat.length, chatBefore);
  assert.ok(!weapon.system.firedThisTurn, "nothing was spent");

  let asked = 0;
  let answer = false;
  foundry.applications.api.DialogV2.confirm = async () => { asked += 1; return answer; };
  game.user.isGM = true;
  await fc.fireWeapon(mech, weapon);
  assert.equal(asked, 1);
  assert.equal(chat.length, chatBefore, "GM said no");
  answer = true;
  notes.length = 0;
  await fc.fireWeapon(mech, weapon);
  assert.equal(asked, 2);
  assert.ok(!notes.some(note => /turn/.test(note)), "GM said yes: carries on to the attack");
  game.combat = null;
  game.user.isGM = false;
});
