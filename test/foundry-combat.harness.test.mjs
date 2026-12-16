// Run with `node --test`: stubs Foundry globals and drives attacks, damage and the End Phase.
// Stubbed Foundry globals to exercise foundry-combat.js end to end.
let dice = [];
const nextDie = () => (dice.length ? dice.shift() : 7);
globalThis.Roll = class { constructor(f){this.f=f;} async evaluate(){ this.total = nextDie(); return this; } };
const chat = [];
globalThis.ChatMessage = { create: async d => { chat.push(d); return d; }, getSpeaker: () => ({}) };
const notes = [];
globalThis.ui = { notifications: { warn: m => notes.push(["warn", m]), info: m => notes.push(["info", m]), error: m => notes.push(["error", m]) } };
globalThis.Hooks = { on(){} };
let dialogAnswer = null;
globalThis.foundry = {
  utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) },
  applications: {
    api: { DialogV2: { wait: async () => dialogAnswer } },
    ux: { FormDataExtended: class {} }
  }
};
const setPath = (obj, path, value) => {
  const keys = path.split("."); let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
};
function makeItem(type, name, system, actor) {
  const item = { id: name, name, type, system: structuredClone(system),
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(item, k, v); } };
  return item;
}
function makeMech(name) {
  const a = (f, r) => r === undefined ? { front: f, maxFront: f } : { front: f, maxFront: f, rear: r, maxRear: r };
  const s = v => ({ value: v, max: v });
  const system = {
    pilot: { name: "", gunnery: 4, piloting: 5, hits: 0, conscious: true },
    movement: { walk: 4, run: 6, jump: 0, mode: "walk", hexesMoved: 4, mpSpent: 4, attackerModifier: 1, targetModifier: 1, heatGenerated: 1, terrain: {} },
    heat: { current: 0, sinks: 10, weapons: 0, other: 0, overflow: 0, shutdown: false },
    armor: { head: a(9), centerTorso: a(20, 6), leftTorso: a(16, 5), rightTorso: a(16, 5), leftArm: a(12), rightArm: a(12), leftLeg: a(16), rightLeg: a(16) },
    structure: { head: s(3), centerTorso: s(16), leftTorso: s(12), rightTorso: s(12), leftArm: s(8), rightArm: s(8), leftLeg: s(12), rightLeg: s(12) },
    crits: { head: 0, centerTorso: 0, leftTorso: 0, rightTorso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 },
    status: { prone: false, destroyed: false }
  };
  system.toObject = () => { const { toObject, ...rest } = system; return structuredClone(rest); };
  const items = [];
  const actor = { id: name, name, type: "mech", uuid: `Actor.${name}`, isOwner: true, system,
    items: Object.assign(items, { get: id => items.find(i => i.id === id) }),
    async update(u) { for (const [k, v] of Object.entries(u)) setPath(actor, k, v); },
    async updateEmbeddedDocuments(t, ups) { for (const up of ups) { const it = items.get(up._id); for (const [k, v] of Object.entries(up)) if (k !== "_id") setPath(it, k, v); } },
    getActiveTokens: () => [] };
  return actor;
}
globalThis.game = { user: { targets: new Set() }, settings: { get: () => false } };
globalThis.canvas = {
  tokens: { controlled: [] },
  grid: {
    measurePath: ([a, b]) => ({ spaces: Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 100) }),
    getDirectPath: () => { throw new Error("no direct path in harness"); },
    getCenterPoint: o => o
  }
};

const fc = await import(new URL("../module/foundry-combat.js", import.meta.url));
const attacker = makeMech("Hunchback");
const target = makeMech("Locust");
const ac20 = makeItem("weapon", "AC/20", { weaponType: "autocannon", location: "rightTorso", rearMounted: false, damage: 20, heat: 7, minRange: 0, ammoType: "AC/20", ammoPerShot: 1, shots: 0, range: { short: 3, medium: 6, long: 9 }, cluster: { size: 0, damagePerMissile: 1, groupSize: 5 }, firedThisTurn: false });
const lrm = makeItem("weapon", "LRM 10", { weaponType: "missile", location: "leftTorso", rearMounted: false, damage: 1, heat: 4, minRange: 6, ammoType: "LRM-10", ammoPerShot: 1, shots: 0, range: { short: 7, medium: 14, long: 21 }, cluster: { size: 10, damagePerMissile: 1, groupSize: 5 }, firedThisTurn: false });
const bin = makeItem("ammo", "AC/20 Ammo", { ammoType: "AC/20", location: "leftTorso", shots: 5, maxShots: 5, damagePerShot: 20 });
const lrmBin = makeItem("ammo", "LRM Ammo", { ammoType: "LRM-10", location: "leftTorso", shots: 12, maxShots: 12, damagePerShot: 10 });
attacker.items.push(ac20, lrm, bin, lrmBin);
const aTok = { actor: attacker, center: { x: 0, y: 500 }, document: { uuid: "Tok.a", rotation: 0, elevation: 0, parent: { regions: [] } } };
const tTok = { name: "Locust", actor: target, center: { x: 0, y: 0 }, document: { uuid: "Tok.t", rotation: 0, elevation: 0, parent: { regions: [] } } };
attacker.getActiveTokens = () => [aTok];
game.user.targets = new Set([tTok]);
const check = (cond, msg) => { if (!cond) { console.log("FAIL:", msg); process.exitCode = 1; } else console.log("ok  ", msg); };

// 1. AC/20 at 5 hexes from the south of a north-facing Locust: rear attack.
dialogAnswer = { direction: "rear", targetWoods: 0, interveningWoods: 0, secondaryTarget: "0", other: 0, partialCover: false };
dice = [10, 7]; // attack, location (CT rear)
await fc.fireWeapon(attacker, ac20);
const card = chat.at(-1);
check(card?.flags?.["battletech-foundry-system"]?.attack?.hits?.[0]?.location === "centerTorso", "AC/20 hit centre torso");
check(card.flags["battletech-foundry-system"].attack.hits[0].rear === true, "rear attack flagged");
check(attacker.system.heat.weapons === 7, "weapon heat recorded");
check(bin.system.shots === 4, "one AC/20 shot used");
const acSound = card.flags["battletech-foundry-system"].attack.sound;
check(acSound.key === "ac-heavy" && acSound.fired && acSound.impacts.join() === "20", "AC/20 card carries a heavy AC shot and one 20-point impact");
check(ac20.system.firedThisTurn, "weapon marked fired");
check(/Needs <strong>8\+/.test(card.content), "to-hit 8: gunnery 4, medium +2, own walk +1, target +1");

// 2. Fire again blocked
const before = chat.length;
await fc.fireWeapon(attacker, ac20);
check(chat.length === before && notes.at(-1)[1].includes("already fired"), "second shot blocked");

// 3. Apply the damage: 20 to CT rear (6 armour) -> 14 internal, crit roll
dice = [9];
const res = await fc.applyHitsToMech(target, card.flags["battletech-foundry-system"].attack.hits);
check(target.system.armor.centerTorso.rear === 0 && target.system.structure.centerTorso.value === 2, "CT rear armour gone, internal 2 left");
check(target.system.crits.centerTorso === 1, "crit roll 9 gives one crit");
check(!target.system.status.destroyed, "Locust survives");

// 4. LRM inside minimum range with cluster
dialogAnswer = { direction: "front", targetWoods: 1, interveningWoods: 0, secondaryTarget: "0", other: 0, partialCover: true };
dice = [12, 7, 5, 9]; // attack, cluster(7 -> 6 missiles), loc 5 (RL - cover), loc 9 (LL - cover)
await fc.fireWeapon(attacker, lrm);
const lcard = chat.at(-1);
check(/Minimum range \+2/.test(lcard.content), "LRM at 5 hexes: minimum range +2");
check(/6 of 10 hit/.test(lcard.content), "cluster 7 on 10 = 6 missiles");
check(lcard.flags["battletech-foundry-system"].attack.hits.length === 0, "leg hits strike partial cover");
const lrmSound = lcard.flags["battletech-foundry-system"].attack.sound;
check(lrmSound.key === "lrm" && lrmSound.impacts.length === 2, "missiles that strike cover still explode");

// 5. Head hit and pilot
dice = [2]; // consciousness roll fails vs 3
await fc.applyHitsToMech(target, [{ location: "head", damage: 3, rear: false, tac: false }]);
check(target.system.pilot.hits === 1 && target.system.pilot.conscious === false, "head hit: pilot hit and knocked out on 2");

// 6. End Phase: attacker heat 0 + 1 move + 11 weapons - 10 = 2
dice = [];
await fc.endTurn(attacker);
check(attacker.system.heat.current === 2, "end phase heat " + attacker.system.heat.current);
check(!ac20.system.firedThisTurn && attacker.system.heat.weapons === 0 && attacker.system.movement.mode === "stand", "turn state cleared");

// 7. Overheat: heat 25 -> shutdown roll and ammo explosion roll
attacker.system.heat.current = 20; attacker.system.heat.weapons = 15; // 20+15-10 = 25
dice = [5, 3]; // shutdown target 8 -> fail; ammo target 6 -> fail; then crits etc default 7
await fc.endTurn(attacker);
check(attacker.system.heat.current === 25 && attacker.system.heat.shutdown, "heat 25 shutdown on failed roll");
check(lrmBin.system.shots === 0 || bin.system.shots === 0, "worst bin emptied");
check(attacker.system.structure.leftTorso.value === 0, "ammo explosion destroyed left torso");
check(attacker.system.structure.leftArm.value === 0, "left arm lost with torso");
check(attacker.system.pilot.hits === 2, "pilot takes 2 hits from ammo explosion");


// 8. Unconscious target end phase wake-up
dice = [4];
await fc.endTurn(target);
check(target.system.pilot.conscious === true, "pilot wakes on 4 vs 3");

