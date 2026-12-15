// Exercises the Argon Combat HUD adaptation against minimal stand-ins for
// Argon's base classes (the real ones live in the enhancedcombathud module).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const hooks = {};
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); }, once: (name, fn) => { (hooks[name] ??= []).push(fn); } };
globalThis.console.info = () => {};
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.foundry = { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) } };
const settings = { autoEndPhase: true };
globalThis.game = { system: { id: "battletech-foundry-system" }, settings: { get: (_, key) => settings[key] }, user: { targets: new Set() } };

class Base { constructor() { this.element = { classList: { toggle() {} } }; } get actor() { return globalThis.currentActor; } async _renderInner() {} }
class ItemButton extends Base { constructor({ item }) { super(); this._item = item; } get item() { return this._item; } }
const registered = {};
const CoreHUD = {
  ARGON: {
    MAIN: { ActionPanel: class extends Base {}, BUTTONS: { ActionButton: class extends Base {}, ItemButton } },
    PORTRAIT: { PortraitPanel: class extends Base {} },
    DRAWER: { DrawerPanel: class extends Base {}, DrawerButton: class { constructor(cells) { this.cells = cells; } } },
    MovementHud: class extends Base {},
    WeaponSets: class extends Base {},
    PREFAB: { PassTurnPanel: class PassTurnPanel {} }
  },
  defineSupportedActorTypes: t => (registered.types = t),
  definePortraitPanel: c => (registered.portrait = c),
  defineMovementHud: c => (registered.movement = c),
  defineWeaponSets: c => (registered.weaponSets = c),
  defineDrawerPanel: c => (registered.drawer = c),
  defineMainPanels: list => (registered.main = list)
};

const { mtfToActorData } = await import("../module/mtf.js");
const hud = await import("../module/argon-hud.js");
const mtfText = fs.readFileSync(new URL("./mtf.test.js", import.meta.url), "utf8").match(/const TEST_MTF = `([\s\S]*?)`;/)[1];

function mech() {
  const data = mtfToActorData(mtfText);
  const system = structuredClone(data.system);
  Object.assign(system, {
    pilot: { name: "Kai", gunnery: 3, piloting: 4, hits: 1, conscious: true },
    movement: { ...system.movement, mode: "walk", mpSpent: 0, heatGenerated: 1 },
    heat: { ...system.heat, current: 6, weapons: 9, other: 0, shutdown: false },
    status: { prone: false, destroyed: false }
  });
  const items = data.items.map((it, i) => ({ id: `i${i}`, ...it, sheet: { render() {} } }));
  const actor = { name: "Testbed", system, items, updates: [], async update(u) { this.updates.push(u); } };
  return actor;
}

test("the HUD registers for 'Mechs and builds every panel", async () => {
  hud.registerArgonHud();
  hooks.argonInit[0](CoreHUD);
  assert.deepEqual(registered.types, ["mech"]);
  assert.equal(registered.main.length, 4);
  assert.equal(registered.main[3].name, "PassTurnPanel");

  const actor = mech();
  globalThis.currentActor = actor;

  const portrait = new registered.portrait();
  assert.match(portrait.description, /55 tons · Gunnery 3 \/ Piloting 4 · Kai/);
  const blocks = await portrait.getStatBlocks();
  assert.equal(blocks[0][1].text, "6");
  const totals = hud.damageTotals(actor.system);
  assert.equal(blocks[1][1].text, `${totals.armor}/${totals.armorMax}`);
  assert.equal(portrait.isDead, false);

  assert.equal(new registered.movement().movementMax, 4, "walk 5 minus 1 MP for heat 6");
  actor.system.movement.mode = "jump";
  assert.equal(new registered.movement().movementMax, 3);
  actor.system.movement.mode = "walk";

  const modes = await new registered.main[0]()._getButtons();
  assert.deepEqual(modes.map(b => b.label), ["Stand Still", "Walk 4", "Run 6", "Jump 3"]);
  assert.deepEqual(modes.map(b => b.colorScheme), [0, 1, 0, 0]);
  assert.equal((await modes[2].getTooltipData()).details[1].value, "+2");
  await modes[2]._onLeftClick();
  assert.deepEqual(actor.updates.at(-1), { "system.movement.mode": "run" });

  const weapons = await new registered.main[1]()._getButtons();
  assert.deepEqual(weapons.map(b => b.label), ["ER Medium Laser (R)", "LRM 10", "Medium Laser", "Medium Laser", "Hatchet"]);
  const lrm = weapons[1];
  assert.equal(lrm.quantity, 24, "two LRM 10 bins of 12");
  assert.equal(weapons[2].quantity, null);
  assert.equal(lrm.icon, "systems/battletech-foundry-system/assets/icons/missile.svg");
  const tip = await lrm.getTooltipData();
  assert.equal(tip.details[0].value, "1/Msl [C]");
  assert.equal(tip.details[2].value, "6");
  assert.deepEqual(lrm.ranges, { normal: 14, long: 21 });

  const end = (await new registered.main[2]()._getButtons())[0];
  const endTip = await end.getTooltipData();
  assert.deepEqual(endTip.details.slice(0, 4).map(d => d.value), ["6", "+10", "−22", "0"]);

  const drawer = new registered.drawer();
  const cats = drawer.categories;
  assert.equal(cats[0].buttons.length, 8);
  assert.deepEqual(cats[0].buttons[1].cells.map(c => c.label), ["Center Torso", "24/24", "8/8", "18/18"]);
  actor.system.slots.centerTorso[0].destroyed = true;
  assert.equal(drawer.categories[1].buttons[0].cells[0].label, "Engine hits 1 (+5 heat per turn)");
});

test("Argon's missing-module warning is skipped for this system only", () => {
  let warned = 0;
  class FakeCoreHud { performModuleCheck() { warned += 1; } }
  globalThis.CONFIG = { ARGON: { CORE: { CoreHud: FakeCoreHud } } };
  hooks.setup[0]();
  new FakeCoreHud().performModuleCheck();
  assert.equal(warned, 0);
  assert.equal(hud.skipArgonModuleCheck(), false, "patched only once");
  game.system.id = "dnd5e";
  new FakeCoreHud().performModuleCheck();
  assert.equal(warned, 1);
  game.system.id = "battletech-foundry-system";
});
