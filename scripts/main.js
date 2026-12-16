import {
  AmmoDataModel,
  EquipmentDataModel,
  MechDataModel,
  WeaponDataModel
} from "../module/data-models.js";
import {
  addTerrainProfiles,
  calculateTerrainProfile,
  calculateMovementPlan,
  combineMovementSections,
  MOVEMENT_MODES,
  movementAllowance,
  REGION_TERRAINS,
  summarizeRegionTerrainPath,
  targetMovementModifier
} from "../module/movement.js";
import * as combatRules from "../module/combat.js";
import { registerImportHooks, showImportDialog } from "../module/foundry-import.js";
import { registerArgonHud } from "../module/argon-hud.js";
import { playExplosion, playExplosionSound, registerDestructionEffects } from "../module/destruction-fx.js";
import { registerWeaponSounds } from "../module/weapon-sounds.js";
import { destructionShakeStrength, earthquake, earthquakeDialog, registerScreenShake, registerShakeSocket, shakeScreen } from "../module/screen-shake.js";
import { SLOT_KIND_LABELS } from "../module/criticals.js";
import * as recordSheet from "../module/record-sheet.js";
import { SPRITE_PATH } from "../module/sprites.js";
import {
  criticalEffects,
  effectiveMovementRatings,
  endTurn,
  fireWeapon,
  movementResetUpdate,
  registerChatHooks,
  weaponBlockedReason
} from "../module/foundry-combat.js";

const SYSTEM_ID = "battletech-foundry-system";
const SYSTEM_VERSION = "0.10.1-alpha.0";
const TARGET_FOUNDRY = "14.364";
const pendingTokenMovementPlans = new Map();
const terrainInputFields = [
  "roughHexes",
  "lightWoodsHexes",
  "heavyWoodsHexes",
  "rubbleHexes",
  "waterDepth1Hexes",
  "waterDepth2Hexes",
  "waterDepth3PlusHexes",
  "levelChanges",
  "facingChanges"
];

const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets;
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { DocumentSheetConfig } = foundry.applications.apps;

class BMFSMechSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["bmfs", "bmfs-mech-sheet", "bmfs-sheet-form"],
    position: { width: 1100, height: 900 },
    window: { resizable: true },
    form: {
      handler: BMFSMechSheet.onSubmitForm,
      closeOnSubmit: false,
      submitOnChange: true
    },
    actions: {
      applyMovement: BMFSMechSheet.onApplyMovement,
      resetMovement: BMFSMechSheet.onResetMovement,
      testRoll: BMFSMechSheet.onTestRoll,
      resetHeat: BMFSMechSheet.onResetHeat,
      editItem: BMFSMechSheet.onEditItem,
      deleteItem: BMFSMechSheet.onDeleteItem,
      fireWeapon: BMFSMechSheet.onFireWeapon,
      endTurn: BMFSMechSheet.onEndTurn,
      importMtf: BMFSMechSheet.onImportMtf,
      toggleSlot: BMFSMechSheet.onToggleSlot,
      switchTab: BMFSMechSheet.onSwitchTab,
      armorPip: BMFSMechSheet.onArmorPip,
      structurePip: BMFSMechSheet.onStructurePip,
      heatLevel: BMFSMechSheet.onHeatLevel,
      pilotHit: BMFSMechSheet.onPilotHit
    }
  };

  static PARTS = {
    main: {
      template: `systems/${SYSTEM_ID}/templates/mech-sheet.html`
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.actor.system;
    const movement = system.movement;
    const ratings = effectiveMovementRatings(system);
    const availableMovement = movementAllowance(movement.mode, ratings);
    const heatThisTurn = movement.heatGenerated + system.heat.weapons + system.heat.other;
    const projected = combatRules.resolveHeatPhase({
      current: system.heat.current,
      movementHeat: movement.heatGenerated,
      weaponHeat: system.heat.weapons,
      otherHeat: system.heat.other,
      sinks: Math.max(0, system.heat.sinks - criticalEffects(system).dissipationLost),
      otherHeat: system.heat.other + criticalEffects(system).engineHeat
    });
    const locations = Object.entries(combatRules.LOCATIONS).map(([key, info]) => ({
      key,
      label: info.label,
      armor: system.armor[key],
      structure: system.structure[key],
      crits: system.crits[key],
      hasRear: info.hasRear,
      destroyed: combatRules.isLocationDestroyed(system, key)
    }));
    const locationLabel = key => combatRules.locationLabel(key);
    const effects = criticalEffects(system);
    const slotLocations = Object.entries(combatRules.LOCATIONS)
      .filter(([key]) => system.slots?.[key]?.length)
      .map(([key, info]) => ({
        key,
        label: info.label,
        slots: system.slots[key].map((slot, index) => ({
          ...slot,
          index,
          number: index + 1,
          kindLabel: SLOT_KIND_LABELS[slot.kind] ?? slot.kind,
          isEmpty: slot.kind === "empty"
        }))
      }));
    const damageNotes = [];
    if (effects.engineHits) damageNotes.push(`Engine hits ${effects.engineHits} (+${effects.engineHeat} heat/turn)`);
    if (effects.gyroHits) damageNotes.push(`Gyro hits ${effects.gyroHits}${effects.gyroDestroyed ? " (destroyed)" : ""}`);
    if (effects.sensorHits) damageNotes.push(`Sensor hits ${effects.sensorHits}${effects.cannotFire ? " (cannot fire)" : " (+2 to-hit)"}`);
    if (effects.lifeSupportHits) damageNotes.push("Life support damaged");
    if (effects.cockpitHit) damageNotes.push("Cockpit destroyed");
    if (effects.dissipationLost) damageNotes.push(`Heat sinks −${effects.dissipationLost} dissipation`);
    if (effects.jumpJetsLost) damageNotes.push(`Jump jets lost ${effects.jumpJetsLost}`);
    for (const [arm, info] of Object.entries(effects.arms)) {
      if (info.toHit) damageNotes.push(`${locationLabel(arm)} weapons +${info.toHit} to-hit`);
    }
    if (ratings.legDamage) damageNotes.push(`Leg damage: Walking ${ratings.walk + ratings.penalty} MP before heat`);
    const short = key => combatRules.LOCATIONS[key]?.short ?? key;
    return {
      ...context,
      actor: this.actor,
      system,
      activeTab: this.activeTab ?? "record",
      armor: recordSheet.armorDiagram(system),
      structure: recordSheet.structureDiagram(system),
      heatRows: recordSheet.heatScale(system.heat.current, projected.heat),
      hitBoxes: recordSheet.warriorHitBoxes(system.pilot.hits),
      critColumns: recordSheet.critTable(system.slots ?? {}, system.crits ?? {}, system.structure),
      locations,
      ratings,
      slotLocations,
      damageNotes,
      effectiveSinks: Math.max(0, system.heat.sinks - effects.dissipationLost),
      heatInfo: {
        thisTurn: heatThisTurn,
        projected: projected.heat,
        firingModifier: combatRules.heatFiringModifier(system.heat.current),
        movementPenalty: ratings.penalty,
        projectedShutdown: projected.shutdownTarget === "auto"
          ? "automatic (30+)"
          : projected.shutdownTarget ? `${projected.shutdownTarget}+` : null,
        projectedAmmo: projected.ammoExplosionTarget
      },
      weapons: this.actor.items.filter(item => item.type === "weapon").map(item => ({
        id: item.id,
        name: item.name,
        system: item.system,
        locationLabel: locationLabel(item.system.location),
        blocked: weaponBlockedReason(this.actor, item, { ignoreTurn: game.user.isGM }),
        locShort: `${short(item.system.location)}${item.system.rearMounted ? " (R)" : ""}`,
        damageLabel: recordSheet.damageLabel(item.system),
        toHitLabel: item.system.toHitModifier > 0 ? `+${item.system.toHitModifier}` : String(item.system.toHitModifier),
        destroyed: Boolean(item.system.mountId && effects.destroyedMounts.has(item.system.mountId))
      })),
      equipment: this.actor.items.filter(item => item.type === "equipment").map(item => ({
        id: item.id, name: item.name, system: item.system, locationLabel: locationLabel(item.system.location)
      })),
      ammo: this.actor.items.filter(item => item.type === "ammo").map(item => ({
        id: item.id, name: item.name, system: item.system, locationLabel: locationLabel(item.system.location),
        locShort: short(item.system.location),
        shortName: item.name.replace(/\s*Ammo\b/i, "").replace(/\(Half\)/i, "½"),
        destroyed: Boolean(item.system.mountId && effects.destroyedMounts.has(item.system.mountId))
      })),
      movementModes: MOVEMENT_MODES,
      availableMovement,
      bmfsVersion: SYSTEM_VERSION
    };
  }

  static async onSubmitForm(event, form, formData) {
    const submitData = this._prepareSubmitData(event, form, formData);
    await this._processSubmitData(event, form, submitData);
  }

  static async onTestRoll(event, target) {
    event.preventDefault();
    const roll = await new Roll("2d6").evaluate();
    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      flavor: `${this.actor.name} Test 2D6 Roll`
    });
  }

  static async onResetHeat(event, target) {
    event.preventDefault();
    await this.actor.update({
      "system.heat.current": 0,
      "system.heat.weapons": 0,
      "system.heat.other": 0,
      "system.heat.overflow": 0,
      "system.heat.shutdown": false
    });
  }

  static async onApplyMovement(event, target) {
    event.preventDefault();
    const actor = this.actor;
    const movement = actor.system.movement;
    const form = target.closest("form") ?? this.element;
    const fieldValue = (name, fallback) =>
      form?.querySelector(`[name="${name}"]`)?.value ?? fallback;
    const mode = fieldValue("system.movement.mode", movement.mode);
    const hexesMoved = fieldValue("system.movement.hexesMoved", movement.hexesMoved);
    const mpSpent = fieldValue("system.movement.mpSpent", movement.mpSpent);
    const ratings = effectiveMovementRatings({
      heat: actor.system.heat,
      slots: actor.system.slots,
      structure: actor.system.structure,
      mech: actor.system.mech,
      movement: {
        walk: Number(fieldValue("system.movement.walk", movement.walk)),
        run: Number(fieldValue("system.movement.run", movement.run)),
        jump: Number(fieldValue("system.movement.jump", movement.jump))
      }
    });
    const terrain = Object.fromEntries(terrainInputFields.map(field => [
      field,
      fieldValue(`system.movement.terrain.${field}`, movement.terrain[field])
    ]));

    if (mode !== "stand" && actor.system.status.destroyed) {
      ui.notifications.warn(`${actor.name} is destroyed and cannot move.`);
      return;
    }
    if (mode !== "stand" && actor.system.heat.shutdown) {
      ui.notifications.warn(`${actor.name} is shut down and cannot move.`);
      return;
    }
    if (mode !== "stand" && !actor.system.pilot.conscious) {
      ui.notifications.warn(`${actor.name}'s MechWarrior is unconscious and cannot move.`);
      return;
    }
    if (mode !== "stand" && actor.system.status.prone) {
      ui.notifications.warn(`${actor.name} is prone. Standing-up movement will be added in the next movement build.`);
      return;
    }

    let plan;
    try {
      plan = calculateMovementPlan({
        mode,
        hexesMoved,
        mpSpent,
        ratings,
        terrain
      });
    } catch (error) {
      ui.notifications.error(error.message);
      return;
    }

    // Movement heat is held in movement.heatGenerated until the Heat Phase,
    // so correcting a plan simply replaces it.
    await actor.update({
      "system.movement.mode": plan.mode,
      "system.movement.hexesMoved": plan.hexesMoved,
      "system.movement.mpSpent": plan.mpSpent,
      "system.movement.attackerModifier": plan.attackerModifier,
      "system.movement.targetModifier": plan.targetModifier,
      "system.movement.heatGenerated": plan.heatGenerated,
      ...Object.fromEntries(terrainInputFields.map(field => [
        `system.movement.terrain.${field}`,
        plan.terrain[field]
      ])),
      "system.movement.terrain.terrainCost": plan.terrain.terrainCost,
      "system.movement.terrain.requiredMp": plan.requiredMp,
      "system.movement.terrain.pilotingChecks": plan.terrain.pilotingChecks
    });

    const escape = foundry.utils.escapeHTML;
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<section class="bmfs-chat-card">
        <h3>${escape(actor.name)}: ${plan.modeLabel}</h3>
        <p>${plan.hexesMoved} hexes; ${plan.mpSpent} / ${plan.allowance} MP spent (${plan.terrain.terrainCost} terrain/facing MP).</p>
        <p>Attacker modifier +${plan.attackerModifier}; target modifier +${plan.targetModifier}; heat +${plan.heatGenerated}.</p>
        ${plan.terrain.pilotingChecks
          ? `<p>Piloting checks: ${plan.terrain.pilotingChecks} (${escape(plan.terrain.pilotingSummary.join(", "))}).</p>`
          : ""}
      </section>`
    });

    ui.notifications.info(`${actor.name} movement applied.`);
  }

  static async onFireWeapon(event, target) {
    event.preventDefault();
    const itemId = target?.closest?.("[data-item-id]")?.dataset?.itemId;
    const weapon = itemId ? this.actor.items.get(itemId) : null;
    if (!weapon) return ui.notifications.warn("The selected weapon could not be found.");
    await fireWeapon(this.actor, weapon);
  }

  static async onEndTurn(event, target) {
    event.preventDefault();
    await endTurn(this.actor);
  }

  // Tabs switch in place, without a re-render; the choice survives re-renders.
  static onSwitchTab(event, target) {
    event.preventDefault();
    this.activeTab = target.dataset.tab;
    for (const element of this.element.querySelectorAll("[data-tab]")) {
      element.classList.toggle("active", element.dataset.tab === this.activeTab);
    }
  }

  static async onArmorPip(event, target) {
    event.preventDefault();
    const { location, face } = target.dataset;
    const armor = this.actor.system.armor[location];
    const key = face === "rear" ? "rear" : "front";
    const max = face === "rear" ? armor.maxRear : armor.maxFront;
    const value = Math.min(max, recordSheet.pipClickValue(armor[key], Number(target.dataset.index)));
    await this.actor.update({ [`system.armor.${location}.${key}`]: value });
  }

  static async onStructurePip(event, target) {
    event.preventDefault();
    const { location } = target.dataset;
    const structure = this.actor.system.structure[location];
    const value = Math.min(structure.max, recordSheet.pipClickValue(structure.value, Number(target.dataset.index)));
    await this.actor.update({ [`system.structure.${location}.value`]: value });
  }

  static async onHeatLevel(event, target) {
    event.preventDefault();
    await this.actor.update({ "system.heat.current": Number(target.dataset.heat) });
  }

  // Click a hit box to set hits to it; click the last marked box to clear it.
  static async onPilotHit(event, target) {
    event.preventDefault();
    const box = Number(target.dataset.box);
    const hits = this.actor.system.pilot.hits === box ? box - 1 : box;
    await this.actor.update({ "system.pilot.hits": hits });
  }

  static async onImportMtf(event, target) {
    event.preventDefault();
    await showImportDialog(this.actor);
  }

  // Mark a slot (or the whole item it belongs to) destroyed or repaired.
  static async onToggleSlot(event, target) {
    event.preventDefault();
    const { location, index } = target.dataset;
    const slots = this.actor.system.toObject().slots;
    const slot = slots?.[location]?.[Number(index)];
    if (!slot || slot.kind === "empty") return;
    const destroyed = !slot.destroyed;
    const wholeItem = slot.mount && ["weapon", "unknownWeapon", "equipment", "heatSink", "jumpJet", "case"].includes(slot.kind);
    for (const list of Object.values(slots)) {
      for (const other of list) {
        if (other === slot || (wholeItem && other.mount === slot.mount)) other.destroyed = destroyed;
      }
    }
    await this.actor.update({ "system.slots": slots });
  }

  static async onResetMovement(event, target) {
    event.preventDefault();
    await this.actor.update(movementResetUpdate());
    for (const token of this.actor.getActiveTokens(true, true)) {
      const document = token.document ?? token;
      await document.clearMovementHistory?.();
    }
    ui.notifications.info(`${this.actor.name} movement reset.`);
  }

  static async onEditItem(event, target) {
    event.preventDefault();
    event.stopPropagation();

    const row = target?.closest?.("[data-item-id]");
    const itemId = row?.dataset?.itemId;
    const item = itemId ? this.actor.items.get(itemId) : null;
    if (!item) {
      ui.notifications.warn("The selected embedded item could not be found.");
      return;
    }

    await item.sheet.render({ force: true });
  }

  static async onDeleteItem(event, target) {
    event.preventDefault();
    event.stopPropagation();

    const row = target?.closest?.("[data-item-id]");
    const itemId = row?.dataset?.itemId;
    const item = itemId ? this.actor.items.get(itemId) : null;
    if (!item) {
      ui.notifications.warn("The selected embedded item could not be found.");
      return;
    }

    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Remove Installed Item" },
      content: `<p>Remove <strong>${foundry.utils.escapeHTML(item.name)}</strong> from <strong>${foundry.utils.escapeHTML(this.actor.name)}</strong>?</p>`,
      yes: { label: "Remove", icon: "fa-solid fa-trash" },
      no: { label: "Cancel", icon: "fa-solid fa-xmark" },
      defaultYes: false
    });

    if (!confirmed) return;

    await this.actor.deleteEmbeddedDocuments("Item", [item.id]);
    ui.notifications.info(`${item.name} removed from ${this.actor.name}.`);
    await this.render({ force: true });
  }

}

function terrainKeysForWaypoint(token, waypoint) {
  const point = token.getCenterPoint(waypoint);
  const elevatedPoint = { ...point, elevation: waypoint.elevation ?? token.elevation };
  return [...(token.parent?.regions ?? [])]
    .filter(region => region.testPoint(elevatedPoint))
    .map(region => region.getFlag(SYSTEM_ID, "terrain"))
    .filter(Boolean);
}

function tokenMovementMode(actor) {
  const mode = actor.system.movement.mode === "stand" ? "walk" : actor.system.movement.mode;
  if (!(mode in MOVEMENT_MODES)) throw new RangeError(`Unknown movement mode: ${mode}`);
  return mode;
}

function calculateTokenMovementPlan(token, movement) {
  const actor = token.actor;
  if (actor.system.status.destroyed) throw new RangeError(`${actor.name} is destroyed and cannot move.`);
  if (actor.system.heat.shutdown) throw new RangeError(`${actor.name} is shut down and cannot move.`);
  if (!actor.system.pilot.conscious) throw new RangeError(`${actor.name}'s MechWarrior is unconscious.`);
  if (actor.system.status.prone) {
    throw new RangeError(`${actor.name} is prone. Standing-up movement is not implemented yet.`);
  }
  const previous = actor.system.movement;
  const mode = tokenMovementMode(actor);
  const measured = combineMovementSections(movement.passed, movement.pending);
  if (measured.spaces === 0) return null;
  const operationWaypoints = measured.waypoints.length
    ? measured.waypoints
    : [movement.origin, movement.destination];
  const completePath = token.getCompleteMovementPath(operationWaypoints);
  const movedWaypoints = completePath.slice(1).slice(-measured.spaces);
  const regionTerrain = summarizeRegionTerrainPath(
    movedWaypoints.map(waypoint => terrainKeysForWaypoint(token, waypoint))
  );
  const terrain = addTerrainProfiles(previous.terrain, regionTerrain);
  const levelChanges = movedWaypoints.reduce((total, waypoint, index) => {
    const prior = completePath[index];
    return total + Math.abs((waypoint.elevation ?? 0) - (prior.elevation ?? 0));
  }, 0);
  if (mode !== "jump" && movedWaypoints.some((waypoint, index) =>
    Math.abs((waypoint.elevation ?? 0) - (completePath[index].elevation ?? 0)) > 2
  )) throw new RangeError("Ground movement cannot change more than 2 levels in one hex.");

  terrain.levelChanges = (Number(previous.terrain.levelChanges) || 0) + (mode === "jump" ? 0 : levelChanges);
  const addedHexes = measured.spaces;
  const addedTerrain = calculateTerrainProfile(regionTerrain).terrainCost + (mode === "jump" ? 0 : levelChanges);

  return calculateMovementPlan({
    mode,
    hexesMoved: (Number(previous.hexesMoved) || 0) + addedHexes,
    mpSpent: (Number(previous.mpSpent) || 0) + addedHexes + (mode === "jump" ? 0 : addedTerrain),
    ratings: effectiveMovementRatings(actor.system),
    terrain
  });
}

async function applyTokenMovementPlan(token, plan) {
  const actor = token.actor;

  await actor.update({
    "system.movement.mode": plan.mode,
    "system.movement.hexesMoved": plan.hexesMoved,
    "system.movement.mpSpent": plan.mpSpent,
    "system.movement.attackerModifier": plan.attackerModifier,
    "system.movement.targetModifier": plan.targetModifier,
    "system.movement.heatGenerated": plan.heatGenerated,
    ...Object.fromEntries(terrainInputFields.map(field => [
      `system.movement.terrain.${field}`,
      plan.terrain[field]
    ])),
    "system.movement.terrain.terrainCost": plan.terrain.terrainCost,
    "system.movement.terrain.requiredMp": plan.requiredMp,
    "system.movement.terrain.pilotingChecks": plan.terrain.pilotingChecks
  });

  const escape = foundry.utils.escapeHTML;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<section class="bmfs-chat-card">
      <h3>${escape(actor.name)}: Token Movement Recorded</h3>
      <p>${plan.hexesMoved} total hexes; ${plan.mpSpent} / ${plan.allowance} MP spent.</p>
      <p>Terrain/facing MP +${plan.terrain.terrainCost}; attacker +${plan.attackerModifier}; target +${plan.targetModifier}; heat +${plan.heatGenerated}.</p>
      ${plan.terrain.pilotingChecks
        ? `<p>Piloting checks: ${plan.terrain.pilotingChecks} (${escape(plan.terrain.pilotingSummary.join(", "))}).</p>`
        : ""}
    </section>`
  });
}

async function applyRegionTerrainPreset(key) {
  const preset = REGION_TERRAINS[key];
  const controlled = canvas?.regions?.controlled ?? [];
  if (!controlled.length) {
    ui.notifications.warn("Select one or more Regions before assigning BattleTech terrain.");
    return;
  }
  await Promise.all(controlled.map(region => region.document.update({
    [`flags.${SYSTEM_ID}.terrain`]: key ?? null,
    ...(preset ? { color: preset.color } : {})
  })));
  ui.notifications.info(preset
    ? `${controlled.length} Region(s) set to ${preset.label}.`
    : `BattleTech terrain cleared from ${controlled.length} Region(s).`);
}

Hooks.on("getSceneControlButtons", controls => {
  const tools = controls.regions?.tools;
  if (!tools || !game.user.isGM) return;
  let order = Math.max(0, ...Object.values(tools).map(tool => tool.order ?? 0)) + 1;
  for (const [key, preset] of Object.entries(REGION_TERRAINS)) {
    tools[`bmfsTerrain${key}`] = {
      name: `bmfsTerrain${key}`,
      title: `Set BattleTech Terrain: ${preset.label}`,
      icon: key.startsWith("water") ? "fa-solid fa-water" : "fa-solid fa-mountain-sun",
      order: order++,
      button: true,
      visible: true,
      onChange: () => void applyRegionTerrainPreset(key)
    };
  }
  tools.bmfsTerrainClear = {
    name: "bmfsTerrainClear",
    title: "Clear BattleTech Terrain",
    icon: "fa-solid fa-eraser",
    order,
    button: true,
    visible: true,
    onChange: () => void applyRegionTerrainPreset(null)
  };
});

Hooks.on("preMoveToken", (token, movement) => {
  if (token.actor?.type !== "mech" || !token.isOwner) return;
  pendingTokenMovementPlans.delete(movement.id);
  try {
    const plan = calculateTokenMovementPlan(token, movement);
    if (plan) pendingTokenMovementPlans.set(movement.id, plan);
  } catch (error) {
    ui.notifications.error(error.message);
    return false;
  }
});

Hooks.on("moveToken", (token, movement, operation, user) => {
  if (!user.isSelf) return;
  const plan = pendingTokenMovementPlans.get(movement.id);
  pendingTokenMovementPlans.delete(movement.id);
  if (!plan) return;
  void applyTokenMovementPlan(token, plan).catch(error => {
    console.error("BMFS | Failed to record token movement", error);
    ui.notifications.error(`Token moved, but its BattleMech record could not be updated: ${error.message}`);
  });
});

class BMFSItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["bmfs", "bmfs-item-sheet", "bmfs-sheet-form"],
    position: { width: 560, height: 600 },
    window: { resizable: true },
    form: {
      handler: BMFSItemSheet.onSubmitForm,
      closeOnSubmit: false,
      submitOnChange: true
    }
  };

  static PARTS = {
    main: {
      template: `systems/${SYSTEM_ID}/templates/item-sheet.html`
    }
  };

  static async onSubmitForm(event, form, formData) {
    const submitData = this._prepareSubmitData(event, form, formData);
    await this._processSubmitData(event, form, submitData);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      item: this.item,
      system: this.item.system,
      isWeapon: this.item.type === "weapon",
      isEquipment: this.item.type === "equipment",
      isAmmo: this.item.type === "ammo",
      locationChoices: Object.fromEntries(Object.entries(combatRules.LOCATIONS).map(([key, info]) => [key, info.label])),
      bmfsVersion: SYSTEM_VERSION
    };
  }
}

Hooks.once("init", () => {
  console.log(`BMFS | Initializing ${SYSTEM_VERSION} for Foundry ${TARGET_FOUNDRY}`);

  game.settings.register(SYSTEM_ID, "autoEndPhase", {
    name: "Run the End Phase when the combat round advances",
    hint: "When the GM advances the Combat Tracker to a new round, resolve heat, shutdown, ammunition explosions and pilot recovery for every BattleMech in the combat, then clear movement and fired weapons.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
  game.settings.register(SYSTEM_ID, "autoApplyDamage", {
    name: "Apply weapon damage automatically",
    hint: "Apply hits to the target as soon as an attack card is posted, instead of pressing Apply damage on the card. The GM's client applies it, so players can damage 'Mechs they don't own; with no GM connected, the attacker's client applies damage only to 'Mechs it owns.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
  game.settings.register(SYSTEM_ID, "fireOnlyOnTurn", {
    name: "Only fire on the 'Mech's turn",
    hint: "While a combat is running, a 'Mech's weapons can only fire when it's that 'Mech's turn in the combat tracker. Players are stopped; the GM is asked whether to fire anyway. Outside combat, weapons fire as normal.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => refreshTurnDisplays()
  });
  game.settings.register(SYSTEM_ID, "tokenArtVersion", {
    scope: "world", config: false, type: Number, default: 0
  });
  registerChatHooks();
  registerImportHooks();
  registerArgonHud();
  registerScreenShake();
  registerWeaponSounds();
  registerDestructionEffects();

  CONFIG.Actor.dataModels.mech = MechDataModel;
  CONFIG.Item.dataModels.weapon = WeaponDataModel;
  CONFIG.Item.dataModels.equipment = EquipmentDataModel;
  CONFIG.Item.dataModels.ammo = AmmoDataModel;

  CONFIG.Actor.trackableAttributes = {
    mech: {
      bar: [],
      value: ["heat.current", "pilot.hits"]
    }
  };

  DocumentSheetConfig.registerSheet(foundry.documents.Actor, SYSTEM_ID, BMFSMechSheet, {
    types: ["mech"],
    makeDefault: true,
    label: "BattleMech Sheet"
  });

  DocumentSheetConfig.registerSheet(foundry.documents.Item, SYSTEM_ID, BMFSItemSheet, {
    types: ["weapon", "equipment", "ammo"],
    makeDefault: true,
    label: "BattleMech Item Sheet"
  });
});

// 0.7.1: 'Mech token art now faces down, like all Foundry token art, so core
// auto-rotation turns 'Mechs the right way. Point existing 'Mechs and placed
// tokens at the down-facing images and turn placed tokens round so they keep
// the same facing. Runs once per world, by the GM.
async function migrateTokenArt() {
  if (!game.user.isGM || game.settings.get(SYSTEM_ID, "tokenArtVersion") >= 1) return;
  const prefix = `${SPRITE_PATH}/`;
  const upright = src => typeof src === "string" && src.startsWith(prefix) && !src.startsWith(`${prefix}tokens/`);
  const turned = src => `${prefix}tokens/${src.slice(prefix.length)}`;
  let actors = 0;
  let tokens = 0;
  for (const actor of game.actors) {
    const src = actor.prototypeToken?.texture?.src;
    if (actor.type === "mech" && upright(src)) {
      await actor.update({ "prototypeToken.texture.src": turned(src) });
      actors += 1;
    }
  }
  for (const scene of game.scenes) {
    const updates = scene.tokens
      .filter(token => upright(token.texture?.src))
      .map(token => ({ _id: token.id, "texture.src": turned(token.texture.src), rotation: (token.rotation + 180) % 360 }));
    if (updates.length) {
      await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
      tokens += updates.length;
    }
  }
  await game.settings.set(SYSTEM_ID, "tokenArtVersion", 1);
  if (actors || tokens) ui.notifications.info(`BattleMech token art updated: ${actors} 'Mech(s), ${tokens} placed token(s).`);
}

Hooks.once("ready", () => {
  registerShakeSocket();
  void migrateTokenArt().catch(error => console.error("BMFS | Token art update failed", error));
  const foundryVersion = game.version ?? game.release?.version ?? "unknown";
  const generation = game.release?.generation ?? "unknown";

  game.bmfs = {
    version: SYSTEM_VERSION,
    targetFoundry: TARGET_FOUNDRY,
    movementModes: MOVEMENT_MODES,
    regionTerrains: REGION_TERRAINS,
    calculateMovementPlan,
    calculateTerrainProfile,
    summarizeRegionTerrainPath,
    applyRegionTerrainPreset,
    movementAllowance,
    targetMovementModifier,
    rules: combatRules,
    fireWeapon,
    endTurn,
    importMtf: showImportDialog,
    // Replay the destruction effect on the selected tokens (for testing or drama).
    explode(tokens = canvas.tokens.controlled) {
      for (const token of tokens) void playExplosion(token);
      if (tokens.length) {
        playExplosionSound();
        shakeScreen({ duration: 900, strength: destructionShakeStrength(tokens[0].actor?.system?.mech?.tonnage), frequency: 30, fadeOutDuration: 500 });
      }
    },
    // GM: shake every player on the current scene, with a rumble. See README for options.
    earthquake,
    earthquakeDialog,
    async endTurnAll() {
      const actors = new Set((canvas?.tokens?.placeables ?? [])
        .map(token => token.actor)
        .filter(actor => actor?.type === "mech"));
      for (const actor of actors) await endTurn(actor);
    },
    runDiagnostics() {
      return {
        systemId: game.system.id,
        systemVersion: game.system.version,
        foundryVersion,
        generation,
        actorTypes: Object.keys(game.system.documentTypes?.Actor ?? {}),
        itemTypes: Object.keys(game.system.documentTypes?.Item ?? {}),
        actorDataModels: Object.keys(CONFIG.Actor.dataModels ?? {}),
        itemDataModels: Object.keys(CONFIG.Item.dataModels ?? {}),
        actorSheets: Object.keys(CONFIG.Actor.sheetClasses?.mech ?? {}),
        itemSheets: Object.keys(CONFIG.Item.sheetClasses?.weapon ?? {})
      };
    }
  };

  console.log("BMFS | Ready", game.bmfs.runDiagnostics());
  ui.notifications.info(`BattleMech Foundry System ${SYSTEM_VERSION} loaded.`);
});

// End Phase at the turn of the round, run once by the active GM.
// Weapons greyed out for "not your turn" need redrawing when the turn moves.
function refreshTurnDisplays() {
  for (const app of foundry.applications.instances.values()) {
    if (app instanceof BMFSMechSheet && app.rendered) app.render();
  }
  const hud = ui.ARGON;
  if (hud?.rendered && hud._actor?.type === "mech") {
    for (const panel of hud.components?.main ?? []) if (panel.bmfsRefresh) panel.render();
  }
}
for (const hook of ["updateCombat", "combatStart", "deleteCombat", "createCombatant", "deleteCombatant"]) {
  Hooks.on(hook, () => {
    if (game.settings.get(SYSTEM_ID, "fireOnlyOnTurn")) refreshTurnDisplays();
  });
}

Hooks.on("updateCombat", (combat, changed, options) => {
  if (!("round" in changed) || options?.direction === -1) return;
  if (!game.users.activeGM?.isSelf) return;
  if (!game.settings.get(SYSTEM_ID, "autoEndPhase")) return;
  if ((changed.round ?? 0) <= 1) return;
  const actors = new Set(combat.combatants.map(combatant => combatant.actor).filter(actor => actor?.type === "mech"));
  void (async () => {
    for (const actor of actors) await endTurn(actor);
  })().catch(error => {
    console.error("BMFS | End Phase failed", error);
    ui.notifications.error(`End Phase failed: ${error.message}`);
  });
});
