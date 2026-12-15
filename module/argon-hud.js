// Argon - Combat HUD adaptation for Classic BattleTech.
// Registers on Argon's "argonInit" hook, so it only runs when the Argon Combat
// HUD (CORE) module is active; nothing else is needed.
//
//   Portrait  — sprite, tonnage, skills, heat, armour, internal structure, pilot hits.
//   Movement  — the MP bar for the chosen movement mode (Argon's movement tracker).
//   Panels    — Movement mode (Stand Still / Walk / Run / Jump), Weapons (fire at
//               your target), End Phase, and Argon's Pass Turn.
//   Drawer    — armour and structure by location, and critical damage.
import { LOCATIONS, heatFiringModifier, heatMovementPenalty, locationLabel } from "./combat.js";
import { MOVEMENT_MODES, movementAllowance } from "./movement.js";
import { criticalEffects, effectiveMovementRatings, endTurn, fireWeapon, weaponBlockedReason } from "./foundry-combat.js";
import { damageLabel } from "./record-sheet.js";

const SYSTEM_ID = "battletech-foundry-system";
const ICON = name => `systems/${SYSTEM_ID}/assets/icons/${name}.svg`;
const WEAPON_ICONS = {
  laser: "laser", missile: "missile", autocannon: "autocannon", ppc: "ppc",
  gauss: "gauss", machinegun: "machinegun", flamer: "flamer", other: "other"
};
const MODE_BUTTONS = [
  { mode: "stand", label: "Stand Still", icon: "stand" },
  { mode: "walk", label: "Walk", icon: "walk" },
  { mode: "run", label: "Run", icon: "run" },
  { mode: "jump", label: "Jump", icon: "jump" }
];
// Weapons are listed by location, as on a record sheet.
const LOCATION_ORDER = ["head", "centerTorso", "rightTorso", "leftTorso", "rightArm", "leftArm", "rightLeg", "leftLeg"];

const signed = value => (value >= 0 ? `+${value}` : `${value}`);

export function damageTotals(system) {
  let armor = 0;
  let armorMax = 0;
  let structure = 0;
  let structureMax = 0;
  for (const key of Object.keys(LOCATIONS)) {
    const a = system.armor[key];
    armor += (a.front ?? 0) + (a.rear ?? 0);
    armorMax += (a.maxFront ?? 0) + (a.maxRear ?? 0);
    structure += system.structure[key].value;
    structureMax += system.structure[key].max;
  }
  return { armor, armorMax, structure, structureMax };
}

function heatColor(heat) {
  if (heat >= 14) return "var(--ech-danger, #c0392b)";
  if (heat >= 5) return "var(--ech-movement-dashMovement-background, #e2a400)";
  return "var(--ech-success, #3c9a4b)";
}

// Shots left for a weapon: the matching ammunition bins that can still feed it.
export function weaponShots(actor, weapon) {
  if (!weapon.system.ammoPerShot) return null;
  const type = weapon.system.ammoType.trim().toLowerCase();
  const destroyed = criticalEffects(actor.system).destroyedMounts;
  return actor.items
    .filter(item => item.type === "ammo" && item.system.ammoType.trim().toLowerCase() === type
      && !(item.system.mountId && destroyed.has(item.system.mountId))
      && actor.system.structure[item.system.location]?.value > 0)
    .reduce((total, item) => total + item.system.shots, 0);
}

export function sortedWeapons(actor) {
  return actor.items
    .filter(item => item.type === "weapon")
    .sort((a, b) => (LOCATION_ORDER.indexOf(a.system.location) - LOCATION_ORDER.indexOf(b.system.location))
      || a.name.localeCompare(b.name));
}

function refreshHud(actor) {
  const hud = ui.ARGON;
  if (!hud?.rendered || hud._actor !== actor) return;
  for (const panel of hud.components?.main ?? []) {
    if (panel.bmfsRefresh) panel.render();
  }
  hud.components?.movement?.render?.();
}

// Argon CORE warns at startup unless a module called
// "enhancedcombathud-<system id>" is active. This adaptation is built into the
// system instead, so skip that check for this system only. It runs before
// Argon creates its HUD on "ready".
export function skipArgonModuleCheck() {
  const CoreHud = globalThis.CONFIG?.ARGON?.CORE?.CoreHud;
  if (!CoreHud?.prototype?.performModuleCheck || CoreHud.prototype.performModuleCheck.bmfs) return false;
  const original = CoreHud.prototype.performModuleCheck;
  const patched = function performModuleCheck(...args) {
    if (game.system.id === SYSTEM_ID) return undefined;
    return original.apply(this, args);
  };
  patched.bmfs = true;
  CoreHud.prototype.performModuleCheck = patched;
  return true;
}

export function registerArgonHud() {
  Hooks.once("setup", () => skipArgonModuleCheck());
  Hooks.on("argonInit", CoreHUD => {
    if (game.system.id !== SYSTEM_ID) return;
    console.info("BMFS | Registering the BattleTech Argon Combat HUD");
    const ARGON = CoreHUD.ARGON;
    const { ActionPanel } = ARGON.MAIN;
    const { ActionButton, ItemButton } = ARGON.MAIN.BUTTONS;

    CoreHUD.defineSupportedActorTypes(["mech"]);

    // ------------------------------------------------------------ portrait
    class BattleMechPortrait extends ARGON.PORTRAIT.PortraitPanel {
      get description() {
        const { mech, pilot } = this.actor.system;
        const skills = `Gunnery ${pilot.gunnery} / Piloting ${pilot.piloting}`;
        return [`${mech.tonnage} tons`, skills, pilot.name].filter(Boolean).join(" · ");
      }

      get isDead() {
        return this.actor.system.status.destroyed;
      }

      get isDying() {
        return false;
      }

      async getStatBlocks() {
        const system = this.actor.system;
        const totals = damageTotals(system);
        const heat = system.heat.current;
        const blocks = [
          [{ text: "Heat" }, { text: String(heat), color: heatColor(heat) }],
          [{ text: "Armor" }, { text: `${totals.armor}/${totals.armorMax}`, color: totals.armor < totals.armorMax ? "var(--ech-movement-dashMovement-background, #e2a400)" : undefined }],
          [{ text: "IS" }, { text: `${totals.structure}/${totals.structureMax}`, color: totals.structure < totals.structureMax ? "var(--ech-danger, #c0392b)" : undefined }],
          [{ text: "Hits" }, { text: `${system.pilot.hits}`, color: system.pilot.hits ? "var(--ech-danger, #c0392b)" : undefined }]
        ];
        const status = [];
        if (system.heat.shutdown) status.push("Shut down");
        if (system.status.prone) status.push("Prone");
        if (!system.pilot.conscious) status.push("Unconscious");
        if (status.length) blocks.push([{ text: status.join(" · "), color: "var(--ech-danger, #c0392b)" }]);
        return blocks;
      }
    }

    // ------------------------------------------------------------ movement
    class BattleMechMovementHud extends ARGON.MovementHud {
      get movementMax() {
        const system = this.actor?.system;
        if (!system) return 0;
        const mode = system.movement.mode === "stand" ? "walk" : system.movement.mode;
        return movementAllowance(mode, effectiveMovementRatings(system)) || 0;
      }
    }

    class BattleMechWeaponSets extends ARGON.WeaponSets {
      get visible() {
        return false;
      }
    }

    // ---------------------------------------------------- movement modes
    class MovementModeButton extends ActionButton {
      constructor(spec) {
        super();
        this.spec = spec;
      }

      get ratings() {
        return effectiveMovementRatings(this.actor.system);
      }

      get label() {
        if (this.spec.mode === "stand") return this.spec.label;
        return `${this.spec.label} ${this.ratings[this.spec.mode]}`;
      }

      get icon() {
        return ICON(this.spec.icon);
      }

      get visible() {
        return this.spec.mode !== "jump" || this.ratings.jump > 0;
      }

      get colorScheme() {
        return this.actor?.system.movement.mode === this.spec.mode ? 1 : 0;
      }

      get hasTooltip() {
        return true;
      }

      async getTooltipData() {
        const info = MOVEMENT_MODES[this.spec.mode];
        const mp = this.spec.mode === "stand" ? 0 : this.ratings[this.spec.mode];
        const heat = this.spec.mode === "jump" ? "1 per MP (min 3)" : String(info.heat);
        return {
          title: info.label,
          subtitle: this.actor.system.movement.mode === this.spec.mode ? "Current movement mode" : "Movement mode",
          description: this.spec.mode === "stand"
            ? "Stay in place. No movement modifier, no movement heat."
            : `Choose before moving the token. Terrain and facing costs are counted as it moves.`,
          details: [
            { label: "MP", value: String(mp) },
            { label: "Own to-hit", value: signed(info.attackerModifier) },
            { label: "Heat", value: heat }
          ]
        };
      }

      async _onLeftClick() {
        const system = this.actor.system;
        if (this.spec.mode !== "stand" && (system.heat.shutdown || !system.pilot.conscious)) {
          return ui.notifications.warn(`${this.actor.name} cannot move: ${system.heat.shutdown ? "shut down" : "MechWarrior unconscious"}.`);
        }
        if (this.spec.mode !== "stand" && system.movement.mpSpent > 0 && system.movement.mode !== this.spec.mode) {
          ui.notifications.info("Movement mode changed after moving; the move so far is recounted for the new mode.");
        }
        await this.actor.update({ "system.movement.mode": this.spec.mode });
      }
    }

    class MovementModePanel extends ActionPanel {
      get bmfsRefresh() {
        return true;
      }

      get label() {
        return "Movement";
      }

      async _getButtons() {
        return MODE_BUTTONS.map(spec => new MovementModeButton(spec));
      }
    }

    // ------------------------------------------------------------- weapons
    class WeaponButton extends ItemButton {
      get label() {
        return this.item.name;
      }

      get icon() {
        return ICON(WEAPON_ICONS[this.item.system.weaponType] ?? "other");
      }

      get quantity() {
        return weaponShots(this.actor, this.item);
      }

      get ranges() {
        const range = this.item.system.range;
        return { normal: range.medium, long: range.long };
      }

      get targets() {
        return 1;
      }

      get colorScheme() {
        return this.item.system.firedThisTurn ? 2 : 0;
      }

      get hasTooltip() {
        return true;
      }

      async getTooltipData() {
        const weapon = this.item.system;
        const blocked = weaponBlockedReason(this.actor, this.item);
        const properties = [];
        if (weapon.toHitModifier) properties.push({ label: `${signed(weapon.toHitModifier)} to-hit`, isPrimary: true });
        if (weapon.cluster.size > 1) properties.push({ label: weapon.streak ? `Streak ${weapon.cluster.size}` : `Cluster ${weapon.cluster.size}` });
        if (weapon.rearMounted) properties.push({ label: "Rear-mounted" });
        if (weapon.explosion) properties.push({ label: `Explodes for ${weapon.explosion}` });
        if (weapon.ammoType) properties.push({ label: weapon.ammoType });
        return {
          title: this.item.name,
          subtitle: `${locationLabel(weapon.location)}${weapon.firedThisTurn ? " · fired this turn" : ""}`,
          description: blocked ?? (weapon.notes || "Target one token, then click to fire. Right-click opens the weapon."),
          details: [
            { label: "Damage", value: damageLabel(weapon) },
            { label: "Heat", value: String(weapon.heat) },
            { label: "Min", value: weapon.minRange ? String(weapon.minRange) : "—" },
            { label: "Short", value: String(weapon.range.short) },
            { label: "Medium", value: String(weapon.range.medium) },
            { label: "Long", value: String(weapon.range.long) }
          ],
          propertiesLabel: "Properties",
          properties
        };
      }

      async _onLeftClick() {
        await fireWeapon(this.actor, this.item);
      }

      async _onRightClick() {
        this.item.sheet.render(true);
      }

      async _renderInner() {
        await super._renderInner();
        if (this.item && this.element) {
          this.element.classList.toggle("bmfs-hud-blocked", Boolean(weaponBlockedReason(this.actor, this.item)));
        }
      }
    }

    class WeaponsPanel extends ActionPanel {
      get label() {
        return "Weapons";
      }

      async _getButtons() {
        return sortedWeapons(this.actor).map(item => new WeaponButton({ item, inActionPanel: true }));
      }
    }

    // ----------------------------------------------------------- end phase
    class EndPhaseButton extends ActionButton {
      get label() {
        return "End Phase";
      }

      get icon() {
        return ICON("endphase");
      }

      get colorScheme() {
        return 4;
      }

      get hasTooltip() {
        return true;
      }

      async getTooltipData() {
        const system = this.actor.system;
        const effects = criticalEffects(system);
        const generated = system.movement.heatGenerated + system.heat.weapons + system.heat.other + effects.engineHeat;
        const sinks = Math.max(0, system.heat.sinks - effects.dissipationLost);
        const projected = Math.max(0, system.heat.current + generated - sinks);
        const auto = game.settings.get(SYSTEM_ID, "autoEndPhase");
        return {
          title: "End Phase",
          subtitle: auto ? "Runs automatically when the round advances" : "Resolve heat for this 'Mech",
          description: "Adds this turn's heat, dissipates it, rolls for shutdown, ammunition explosions and pilot recovery, then clears movement and fired weapons.",
          details: [
            { label: "Heat now", value: String(system.heat.current) },
            { label: "Generated", value: `+${generated}` },
            { label: "Dissipation", value: `−${sinks}` },
            { label: "After", value: String(projected) },
            { label: "To-hit", value: signed(heatFiringModifier(projected)) },
            { label: "MP", value: `−${heatMovementPenalty(projected)}` }
          ]
        };
      }

      async _onLeftClick() {
        await endTurn(this.actor);
      }
    }

    class EndPhasePanel extends ActionPanel {
      get label() {
        return "Heat";
      }

      async _getButtons() {
        return [new EndPhaseButton()];
      }
    }

    // -------------------------------------------------------------- drawer
    class BattleMechDrawer extends ARGON.DRAWER.DrawerPanel {
      get title() {
        return "Damage";
      }

      get categories() {
        const system = this.actor.system;
        const rows = Object.entries(LOCATIONS).map(([key, info]) => {
          const armor = system.armor[key];
          const structure = system.structure[key];
          const destroyed = structure.value <= 0;
          const style = destroyed ? "color: var(--ech-danger, #c0392b); text-decoration: line-through;" : "";
          return new ARGON.DRAWER.DrawerButton([
            { label: info.label, style },
            { label: `${armor.front}/${armor.maxFront}`, style },
            { label: info.hasRear ? `${armor.rear}/${armor.maxRear}` : "—", style },
            { label: `${structure.value}/${structure.max}`, style }
          ]);
        });
        const categories = [{
          gridCols: "5fr 3fr 3fr 3fr",
          captions: [{ label: "Location" }, { label: "Armor", align: "center" }, { label: "Rear", align: "center" }, { label: "Internal", align: "center" }],
          buttons: rows
        }];

        const effects = criticalEffects(system);
        const notes = [];
        if (effects.engineHits) notes.push(`Engine hits ${effects.engineHits} (+${effects.engineHeat} heat per turn)`);
        if (effects.gyroHits) notes.push(`Gyro hits ${effects.gyroHits}${effects.gyroDestroyed ? " (destroyed)" : ""}`);
        if (effects.sensorHits) notes.push(`Sensor hits ${effects.sensorHits}`);
        if (effects.lifeSupportHits) notes.push("Life support damaged");
        if (effects.dissipationLost) notes.push(`Heat sinks −${effects.dissipationLost} dissipation`);
        if (effects.jumpJetsLost) notes.push(`Jump jets lost ${effects.jumpJetsLost}`);
        for (const [arm, info] of Object.entries(effects.arms)) {
          if (info.toHit) notes.push(`${locationLabel(arm)} weapons +${info.toHit} to-hit`);
        }
        if (notes.length) {
          categories.push({
            gridCols: "1fr",
            captions: [{ label: "Critical damage" }],
            buttons: notes.map(note => new ARGON.DRAWER.DrawerButton([{ label: note }]))
          });
        }
        return categories;
      }
    }

    CoreHUD.definePortraitPanel(BattleMechPortrait);
    CoreHUD.defineMovementHud(BattleMechMovementHud);
    CoreHUD.defineWeaponSets(BattleMechWeaponSets);
    CoreHUD.defineDrawerPanel(BattleMechDrawer);
    CoreHUD.defineMainPanels([MovementModePanel, WeaponsPanel, EndPhasePanel, ARGON.PREFAB.PassTurnPanel]);
  });

  // Keep mode buttons, ammunition counts and the MP bar current.
  Hooks.on("updateActor", actor => refreshHud(actor));
  Hooks.on("updateItem", item => {
    if (item.type !== "ammo" || !item.parent) return;
    const hud = ui.ARGON;
    if (hud?._actor === item.parent) hud.updateItemButtons?.(item.parent.items.filter(i => i.type === "weapon"));
  });
}
