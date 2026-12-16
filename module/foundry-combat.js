// Foundry-side combat workflow: weapon attacks, damage application and the
// Heat Phase. Rules arithmetic lives in combat.js; this file handles tokens,
// dice, dialogs, chat cards and document updates.
import { weaponSound } from "./weapon-sounds.js";
import {
  ATTACK_DIRECTIONS,
  LOCATIONS,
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
  heatMovementPenalty,
  hitLocation,
  isLegHit,
  isLocationDestroyed,
  locationLabel,
  rangeBracket,
  resolveHeatPhase,
  worstAmmoBin
} from "./combat.js";
import {
  deriveCriticalEffects,
  destroyLocationSlots,
  destroyMount,
  hasCase,
  legMovement,
  lifeSupportPilotDamage,
  rollCriticalSlotAsync,
  weaponToHitModifier
} from "./criticals.js";

export const SYSTEM_ID = "battletech-foundry-system";
const escape = value => foundry.utils.escapeHTML(String(value ?? ""));
const signed = value => (value >= 0 ? `+${value}` : `${value}`);

async function roll2d6(label) {
  const roll = await new Roll("2d6").evaluate();
  roll.bmfsLabel = label;
  return roll;
}

function damageState(actor) {
  const source = actor.system.toObject();
  return { armor: source.armor, structure: source.structure };
}

// ------------------------------------------------------------- canvas help

export function tokenForActor(actor) {
  if (actor.token?.object) return actor.token.object;
  const controlled = canvas?.tokens?.controlled?.find(token => token.actor?.id === actor.id);
  return controlled ?? actor.getActiveTokens(true, false)[0] ?? null;
}

function hexDistance(a, b) {
  const path = canvas.grid.measurePath([a.center, b.center]);
  return Math.round(path.spaces ?? path.distance ?? 0);
}

function terrainKeysAt(scene, point, elevation = 0) {
  const elevated = { x: point.x, y: point.y, elevation };
  return [...(scene?.regions ?? [])]
    .filter(region => {
      try { return region.testPoint(elevated); } catch { return false; }
    })
    .map(region => region.getFlag(SYSTEM_ID, "terrain"))
    .filter(Boolean);
}

function woodsValue(keys) {
  if (keys.includes("heavyWoods")) return 2;
  if (keys.includes("lightWoods")) return 1;
  return 0;
}

// Woods in the target hex and in hexes between the two tokens, read from
// Regions tagged with the BattleTech terrain presets.
function measureWoods(attacker, target) {
  const scene = target.document.parent;
  const result = { targetWoods: 0, interveningWoods: 0, automatic: false };
  try {
    result.targetWoods = woodsValue(terrainKeysAt(scene, target.center, target.document.elevation));
    const path = canvas.grid.getDirectPath([attacker.center, target.center]) ?? [];
    for (const offset of path.slice(1, -1)) {
      const center = canvas.grid.getCenterPoint(offset);
      result.interveningWoods += woodsValue(terrainKeysAt(scene, center, 0));
    }
    result.automatic = true;
  } catch (error) {
    console.warn("BMFS | Could not measure woods automatically", error);
  }
  return result;
}

// --------------------------------------------------------------- attacks

// ------------------------------------------------------------ turn order

function combatantIsActor(combatant, actor) {
  if (!combatant) return false;
  if (actor.isToken) return combatant.tokenId === actor.token?.id;
  return combatant.actorId === actor.id;
}

/**
 * With "Only fire on the 'Mech's turn" on and a combat running, why this 'Mech
 * can't fire now, or null if it can.
 */
export function turnBlockedReason(actor, combat = game.combat) {
  if (!game.settings.get(SYSTEM_ID, "fireOnlyOnTurn")) return null;
  if (!combat?.started) return null;
  if (!combat.combatants.some(combatant => combatantIsActor(combatant, actor))) {
    return `${actor.name} isn't in the combat.`;
  }
  const current = combat.combatant;
  if (combatantIsActor(current, actor)) return null;
  return `It's not ${actor.name}'s turn${current?.name ? ` (${current.name} is up)` : ""}.`;
}

export function weaponBlockedReason(actor, weapon, { ignoreTurn = false } = {}) {
  const system = actor.system;
  if (system.status.destroyed) return `${actor.name} is destroyed.`;
  if (system.heat.shutdown) return `${actor.name} is shut down.`;
  if (!system.pilot.conscious) return `${actor.name}'s MechWarrior is unconscious.`;
  if (weapon.system.firedThisTurn) return `${weapon.name} has already fired this turn.`;
  if (isLocationDestroyed(system, weapon.system.location)) {
    return `${weapon.name} is in a destroyed location (${locationLabel(weapon.system.location)}).`;
  }
  const effects = criticalEffects(system);
  if (weapon.system.mountId && effects.destroyedMounts.has(weapon.system.mountId)) {
    return `${weapon.name} has been destroyed by a critical hit.`;
  }
  if (effects.cannotFire) return `${actor.name}'s sensors are destroyed: no weapon attacks.`;
  if (system.pilot.hits >= 6) return `${actor.name}'s MechWarrior is dead.`;
  return ignoreTurn ? null : turnBlockedReason(actor);
}

function findAmmoBin(actor, weapon) {
  const needed = Math.max(1, weapon.system.ammoPerShot);
  const type = weapon.system.ammoType.trim().toLowerCase();
  return actor.items.find(item => item.type === "ammo"
    && item.system.ammoType.trim().toLowerCase() === type
    && item.system.shots >= needed
    && !isLocationDestroyed(actor.system, item.system.location)
    && !(item.system.mountId && criticalEffects(actor.system).destroyedMounts.has(item.system.mountId))) ?? null;
}

function attackDialogContent({ actor, weapon, target, distance, range, direction, angle, facing, woods, base }) {
  const directionOptions = Object.entries(ATTACK_DIRECTIONS)
    .map(([key, label]) => `<option value="${key}" ${key === direction ? "selected" : ""}>${label}</option>`)
    .join("");
  const rows = base.modifiers
    .map(m => `<li>${escape(m.label)} <strong>${signed(m.value)}</strong></li>`)
    .join("");
  return `<div class="bmfs-attack-dialog">
    <p><strong>${escape(actor.name)}</strong> fires <strong>${escape(weapon.name)}</strong> at <strong>${escape(target.name)}</strong>.</p>
    <p>Range ${distance} hexes (${escape(range.bracket)}). Attack from the ${escape(ATTACK_DIRECTIONS[direction])}
      (angle ${angle}°, target facing ${facing}).</p>
    <p class="hint">Automatic modifiers:</p>
    <ul class="bmfs-modifier-list">${rows}</ul>
    <div class="grid grid-2">
      <label>Attack direction <select name="direction">${directionOptions}</select></label>
      <label>Target hex woods <input name="targetWoods" type="number" value="${woods.targetWoods}"></label>
      <label>Intervening woods <input name="interveningWoods" type="number" value="${woods.interveningWoods}"></label>
      <label>Secondary target
        <select name="secondaryTarget">
          <option value="0">No</option>
          <option value="1">Yes, in front arc (+1)</option>
          <option value="2">Yes, side or rear arc (+2)</option>
        </select>
      </label>
      <label>Other modifier <input name="other" type="number" value="0"></label>
      <label class="bmfs-checkbox"><input name="partialCover" type="checkbox"> Partial cover (+1, leg hits strike cover)</label>
    </div>
    ${woods.automatic ? "" : `<p class="hint">Woods could not be read from Regions; enter them by hand.</p>`}
  </div>`;
}

export async function fireWeapon(actor, weapon) {
  const blocked = weaponBlockedReason(actor, weapon, { ignoreTurn: true });
  if (blocked) return ui.notifications.warn(blocked);
  const notTurn = turnBlockedReason(actor);
  if (notTurn) {
    // The GM may need to fire out of turn (fixing a mistake, a house rule), so ask instead.
    if (!game.user.isGM) return ui.notifications.warn(notTurn);
    const fireAnyway = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Out of turn" },
      content: `<p>${escape(notTurn)}</p><p>Fire ${escape(weapon.name)} anyway?</p>`,
      rejectClose: false
    });
    if (!fireAnyway) return;
  }

  const attackerToken = tokenForActor(actor);
  if (!attackerToken) return ui.notifications.warn(`Place ${actor.name} on the scene before attacking.`);
  const targets = [...game.user.targets];
  if (targets.length !== 1) return ui.notifications.warn("Target exactly one token (T key) before firing.");
  const targetToken = targets[0];
  if (targetToken === attackerToken) return ui.notifications.warn("A 'Mech cannot target itself.");
  const targetActor = targetToken.actor;

  let ammoBin = null;
  if (weapon.system.ammoPerShot > 0) {
    ammoBin = findAmmoBin(actor, weapon);
    if (!ammoBin) {
      return ui.notifications.warn(`No usable ${weapon.system.ammoType || "matching"} ammunition for ${weapon.name}.`);
    }
  }

  const distance = hexDistance(attackerToken, targetToken);
  const range = rangeBracket(distance, weapon.system.range, weapon.system.minRange);
  const facing = facingFromRotation(targetToken.document.rotation);
  const angle = firingAngle(bearing(targetToken.center, attackerToken.center), facing);
  const autoDirection = attackDirection(angle);
  const woods = measureWoods(attackerToken, targetToken);
  const targetSystem = targetActor?.type === "mech" ? targetActor.system : null;

  const toHitInput = {
    gunnery: actor.system.pilot.gunnery,
    range,
    distance,
    attackerMovement: actor.system.movement.attackerModifier,
    targetMovement: targetSystem?.movement.targetModifier ?? 0,
    attackerHeat: actor.system.heat.current,
    attackerProne: actor.system.status.prone,
    targetProne: targetSystem?.status.prone ?? false,
    targetImmobile: Boolean(targetSystem && (targetSystem.heat.shutdown || !targetSystem.pilot.conscious)),
    targetWoods: woods.targetWoods,
    interveningWoods: woods.interveningWoods,
    weaponModifier: weapon.system.toHitModifier,
    sensorDamage: criticalEffects(actor.system).sensorToHit,
    actuatorDamage: weaponToHitModifier(weapon.system.location, criticalEffects(actor.system))
  };
  const base = calculateToHit({ ...toHitInput, targetWoods: 0, interveningWoods: 0 });
  if (!range.inRange) {
    return ui.notifications.warn(`${targetToken.name} is ${distance} hexes away, beyond ${weapon.name}'s long range.`);
  }

  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: `Fire ${weapon.name}` },
    position: { width: 520 },
    content: attackDialogContent({
      actor, weapon, target: targetToken, distance, range,
      direction: autoDirection, angle, facing, woods, base
    }),
    buttons: [
      {
        action: "fire",
        label: "Fire",
        icon: "fa-solid fa-crosshairs",
        default: true,
        callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object
      },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  if (!choice || choice === "cancel") return;

  const direction = choice.direction in ATTACK_DIRECTIONS ? choice.direction : autoDirection;
  const partialCover = Boolean(choice.partialCover);
  const toHit = calculateToHit({
    ...toHitInput,
    targetWoods: Number(choice.targetWoods) || 0,
    interveningWoods: Number(choice.interveningWoods) || 0,
    partialCover,
    secondaryTarget: Number(choice.secondaryTarget) || 0,
    other: Number(choice.other) || 0
  });

  // An impossible shot is never declared, so it costs no heat or ammunition.
  if (!toHit.possible) {
    return ui.notifications.warn(`${weapon.name} cannot hit: ${toHit.reason} (needs ${toHit.target}).`);
  }

  const rolls = [];
  const attackRoll = await roll2d6("Attack");
  rolls.push(attackRoll);
  const hit = attackRoll.total >= toHit.target;

  // A Streak launcher that fails to lock on does not fire: no heat, no ammo.
  const fired = hit || !weapon.system.streak;
  await weapon.update({ "system.firedThisTurn": true });
  if (fired) {
    await actor.update({ "system.heat.weapons": actor.system.heat.weapons + weapon.system.heat });
    if (ammoBin) {
      await ammoBin.update({ "system.shots": ammoBin.system.shots - Math.max(1, weapon.system.ammoPerShot) });
    }
  }

  const hits = [];
  let clusterText = "";
  if (hit) {
    let groups = [weapon.system.damage];
    if (weapon.system.cluster.size > 1 && weapon.system.streak) {
      groups = damageGroups(weapon.system.cluster.size, weapon.system.cluster.damagePerMissile, weapon.system.cluster.groupSize);
      clusterText = `<p>Streak lock: all ${weapon.system.cluster.size} missiles hit.</p>`;
    } else if (weapon.system.cluster.size > 1) {
      const clusterRoll = await roll2d6("Cluster");
      rolls.push(clusterRoll);
      const missiles = clusterHits(weapon.system.cluster.size, clusterRoll.total);
      groups = damageGroups(missiles, weapon.system.cluster.damagePerMissile, weapon.system.cluster.groupSize);
      clusterText = `<p>Cluster roll ${clusterRoll.total}: ${missiles} of ${weapon.system.cluster.size} hit.</p>`;
    }
    for (const damage of groups) {
      const locationRoll = await roll2d6("Location");
      rolls.push(locationRoll);
      const location = hitLocation(locationRoll.total, direction);
      const coverHit = partialCover && isLegHit(location.location);
      hits.push({ ...location, damage, coverHit });
    }
  }

  const modifierList = toHit.modifiers
    .map(m => `<li>${escape(m.label)} ${signed(m.value)}</li>`).join("");
  const hitList = hits.map(h => `<li>${h.damage} damage → ${escape(locationLabel(h.location))}${h.rear ? " (rear)" : ""}`
    + `${h.tac ? " <em>possible TAC</em>" : ""}${h.coverHit ? " — <em>strikes cover, no damage</em>" : ""}`
    + ` <span class="hint">(roll ${h.roll})</span></li>`).join("");
  const appliedHits = hits.filter(h => !h.coverHit && h.damage > 0);

  const content = `<section class="bmfs-chat-card bmfs-attack-card">
    <h3>${escape(actor.name)}: ${escape(weapon.name)} → ${escape(targetToken.name)}</h3>
    <p>${distance} hexes, ${escape(range.bracket)} range, ${escape(ATTACK_DIRECTIONS[direction])} attack.
      Needs <strong>${toHit.target}+</strong>, rolled <strong>${attackRoll.total}</strong>:
      <strong class="${hit ? "bmfs-hit" : "bmfs-miss"}">${hit ? "HIT" : "MISS"}</strong></p>
    <details><summary>To-hit modifiers</summary><ul>${modifierList}</ul></details>
    ${clusterText}
    ${hits.length ? `<ul class="bmfs-hit-list">${hitList}</ul>` : ""}
    ${appliedHits.length && targetSystem
      ? `<button type="button" class="bmfs-apply-damage"><i class="fa-solid fa-burst"></i> Apply damage to ${escape(targetToken.name)}</button>`
      : ""}
    <p class="hint">${fired
      ? `Heat +${weapon.system.heat}${ammoBin ? `; ${escape(ammoBin.name)} ${ammoBin.system.shots} shots left` : ""}.`
      : "No lock: the Streak launcher does not fire (no heat or ammunition used)."}</p>
  </section>`;

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token: attackerToken.document }),
    content,
    rolls,
    flags: {
      [SYSTEM_ID]: {
        attack: {
          targetTokenUuid: targetToken.document.uuid,
          targetActorUuid: targetActor?.uuid ?? null,
          weapon: weapon.name,
          attacker: actor.name,
          hits: appliedHits.map(({ location, rear, damage, tac }) => ({ location, rear, damage, tac })),
          applied: false,
          // Every hit explodes, including ones that strike cover.
          sound: { ...weaponSound(weapon.system, weapon.name), fired, impacts: hits.map(h => h.damage) }
        }
      }
    }
  });
}

// --------------------------------------------------------- damage + pilot

async function pilotDamage(actor, hitsTaken, rolls, lines) {
  const before = actor.system.pilot.hits;
  const hits = Math.min(6, before + hitsTaken);
  const result = { "system.pilot.hits": hits };
  const target = consciousnessTarget(hits);
  if (target === "dead") {
    lines.push(`<li><strong>MechWarrior killed</strong> (${hits} hits).</li>`);
    result["system.pilot.conscious"] = false;
  } else if (actor.system.pilot.conscious && target) {
    const roll = await roll2d6("Consciousness");
    rolls.push(roll);
    const conscious = roll.total >= target;
    lines.push(`<li>MechWarrior takes ${hitsTaken} hit(s) (${hits} total). Consciousness ${target}+: rolled ${roll.total}, `
      + `${conscious ? "stays conscious" : "<strong>knocked unconscious</strong>"}.</li>`);
    if (!conscious) result["system.pilot.conscious"] = false;
  } else {
    lines.push(`<li>MechWarrior takes ${hitsTaken} hit(s) (${hits} total).</li>`);
  }
  return result;
}

// Dice for critical slot rolls. rollCriticalSlotAsync asks for dice one at a time, so a
// pool of d6 results is rolled up front and refilled when it runs out.
// Rolled with evaluate(), not evaluateSync(): synchronous rolls fail when dice
// can't be rolled instantly (manual or physical dice entry, dice modules).
function d6Pool(rolls) {
  let pool = [];
  return async () => {
    if (!pool.length) {
      const roll = await new Roll("12d6").evaluate();
      roll.bmfsLabel = "Critical slot";
      rolls.push(roll);
      pool = roll.dice[0].results.map(result => result.result);
    }
    return pool.shift();
  };
}

const SLOT_EFFECT_TEXT = {
  engine: "engine hit (+5 heat per turn; 3 hits destroy the 'Mech)",
  gyro: "gyro hit (+3 to Piloting Skill Rolls; 2 hits and the 'Mech falls)",
  sensors: "sensor hit (+2 to-hit; 2 hits and no weapon attacks)",
  lifeSupport: "life support hit (pilot damage from heat 15+)",
  cockpit: "cockpit destroyed",
  shoulder: "shoulder destroyed (+4 to-hit for this arm's weapons)",
  upperArm: "upper arm actuator destroyed (+1 to-hit for this arm's weapons)",
  lowerArm: "lower arm actuator destroyed (+1 to-hit for this arm's weapons)",
  hand: "hand actuator destroyed",
  hip: "hip destroyed (Walking MP halved; +2 to Piloting Skill Rolls)",
  upperLeg: "upper leg actuator destroyed (−1 Walking MP; +1 to Piloting Skill Rolls)",
  lowerLeg: "lower leg actuator destroyed (−1 Walking MP; +1 to Piloting Skill Rolls)",
  foot: "foot actuator destroyed (−1 Walking MP; +1 to Piloting Skill Rolls)",
  heatSink: "heat sink destroyed",
  jumpJet: "jump jet destroyed (−1 Jumping MP)",
  case: "CASE hit (no effect)"
};

/**
 * Apply a list of hits to a 'Mech actor: armour and structure, criticals on
 * the slot table (or counted per location for hand-built 'Mechs), ammunition
 * and Gauss explosions, CASE, pilot damage and destruction. Updates the actor
 * once and returns chat-ready results.
 */
export async function applyHitsToMech(actor, hits, { internalOnly = false } = {}) {
  let state = damageState(actor);
  const source = actor.system.toObject();
  let slots = source.slots ?? {};
  const crits = source.crits ?? {};
  const rolls = [];
  const lines = [];
  const itemUpdates = new Map();
  const d6 = d6Pool(rolls);
  let pilotHits = 0;
  let pilotKilled = false;

  const itemByMount = mount => (mount ? actor.items.find(item => item.system.mountId === mount) : null);
  const currentShots = item => itemUpdates.get(item.id)?.["system.shots"] ?? item.system.shots;
  const queue = hits.map(hit => ({ internalOnly, ...hit }));

  const explode = (location, damage, cause) => {
    const vented = hasCase(slots[location]);
    queue.push({ location, damage, internalOnly: true, noTransfer: vented, cause });
    pilotHits += 2;
    lines.push(`<li class="bmfs-destroyed"><strong>${escape(cause)}</strong>: ${damage} internal damage to `
      + `${escape(locationLabel(location))}${vented ? " (CASE stops it spreading)" : ""}. MechWarrior takes 2 hits.</li>`);
  };

  const resolveSlotCritical = async location => {
    const list = slots[location] ?? [];
    const pick = await rollCriticalSlotAsync(list, d6);
    if (!pick) {
      lines.push(`<li>No critical slots left to hit in ${escape(locationLabel(location))}.</li>`);
      return;
    }
    const slot = list[pick.index];
    const where = `${escape(locationLabel(location))} slot ${pick.index + 1}`;
    if (slot.mount && ["weapon", "unknownWeapon", "equipment", "heatSink", "jumpJet", "case"].includes(slot.kind)) {
      slots = destroyMount(slots, slot.mount);
    } else {
      slots = structuredClone(slots);
      slots[location][pick.index].destroyed = true;
    }
    const item = itemByMount(slot.mount);

    if (slot.kind === "ammo") {
      const shots = item ? currentShots(item) : 0;
      const damage = item ? shots * item.system.damagePerShot : 0;
      lines.push(`<li>Critical hit, ${where}: <strong>${escape(slot.name)}</strong>${damage ? "" : " (empty, no explosion)"}.</li>`);
      if (item) itemUpdates.set(item.id, { _id: item.id, "system.shots": 0 });
      if (damage > 0) explode(location, damage, `${item.name} explodes`);
      return;
    }
    if (["weapon", "unknownWeapon", "equipment"].includes(slot.kind)) {
      lines.push(`<li>Critical hit, ${where}: <strong>${escape(item?.name ?? slot.name)} destroyed</strong>.</li>`);
      if (item?.system.explosion) explode(location, item.system.explosion, `${item.name} explodes`);
      return;
    }
    if (slot.kind === "cockpit") pilotKilled = true;
    lines.push(`<li>Critical hit, ${where}: <strong>${escape(slot.name)}</strong> — ${escape(SLOT_EFFECT_TEXT[slot.kind] ?? "destroyed")}.</li>`);
  };

  let guard = 0;
  while (queue.length && guard++ < 100) {
    const hit = queue.shift();
    const wasDestroyed = isLocationDestroyed(state, hit.location);
    const result = applyDamage(state, hit);
    state = { armor: result.armor, structure: result.structure };
    pilotHits += result.headHits;

    const path = result.steps.map(step => {
      if (step.note) return `${LOCATIONS[step.location].short} destroyed → transfer`;
      const parts = [];
      if (step.armor) parts.push(`${step.armor} armour${step.rear ? " (rear)" : ""}`);
      if (step.structure) parts.push(`${step.structure} internal`);
      return `${LOCATIONS[step.location].short}: ${parts.join(", ") || "0"}`;
    }).join(" → ");
    lines.push(`<li><strong>${hit.damage}</strong> to ${escape(locationLabel(hit.location))}`
      + `${hit.cause ? ` (${escape(hit.cause)})` : ""}: ${escape(path)}${result.overflow ? ` (${result.overflow} lost)` : ""}</li>`);
    if (result.destroyed.length) slots = destroyLocationSlots(slots, result.destroyed);
    for (const destroyed of result.destroyed) {
      lines.push(`<li class="bmfs-destroyed">${escape(locationLabel(destroyed))} destroyed.</li>`);
    }

    // Critical chances: every location whose internal structure was damaged,
    // plus a Through-Armour Critical on a hit-location roll of 2.
    const critLocations = new Set(result.structureDamaged);
    if (hit.tac && !wasDestroyed) critLocations.add(hit.location);
    for (const location of critLocations) {
      if (isLocationDestroyed(state, location)) continue;
      const roll = await roll2d6("Critical");
      rolls.push(roll);
      const crit = criticalDetermination(roll.total, location);
      const label = escape(locationLabel(location));
      if (crit.blownOff || crit.headDestroyed) {
        const blown = blowOffLimb(state, location);
        state = { armor: blown.armor, structure: blown.structure };
        slots = destroyLocationSlots(slots, blown.destroyed);
        lines.push(`<li class="bmfs-destroyed">Critical roll ${roll.total}: ${crit.headDestroyed
          ? "<strong>head destroyed</strong>" : `${label} <strong>blown off</strong>`}.</li>`);
      } else if (crit.crits) {
        crits[location] = (crits[location] ?? 0) + crit.crits;
        lines.push(`<li>Critical roll ${roll.total}: <strong>${crit.crits} critical hit(s)</strong> in ${label}.</li>`);
        if (slots[location]?.length) {
          for (let i = 0; i < crit.crits; i += 1) await resolveSlotCritical(location);
        } else {
          lines.push(`<li class="hint">No slot table for this 'Mech: choose the slot(s) on the record sheet, or import it from an .mtf file.</li>`);
        }
      } else {
        lines.push(`<li>Critical roll ${roll.total}: no critical hit in ${label}.</li>`);
      }
    }
  }

  const before = deriveCriticalEffects(source.slots ?? {}, { gyro: actor.system.mech?.gyro, structure: source.structure });
  const effects = deriveCriticalEffects(slots, { gyro: actor.system.mech?.gyro, structure: state.structure });
  const update = {
    "system.armor": state.armor,
    "system.structure": state.structure,
    "system.crits": crits,
    "system.slots": slots
  };
  if (pilotKilled) {
    update["system.pilot.hits"] = 6;
    update["system.pilot.conscious"] = false;
    lines.push(`<li class="bmfs-destroyed"><strong>MechWarrior killed</strong> by the cockpit hit.</li>`);
  } else if (pilotHits) {
    Object.assign(update, await pilotDamage(actor, pilotHits, rolls, lines));
  }
  if (effects.gyroDestroyed && !before.gyroDestroyed) {
    update["system.status.prone"] = true;
    lines.push(`<li class="bmfs-destroyed"><strong>Gyro destroyed</strong>: the 'Mech falls and cannot stand.</li>`);
  }
  const destroyed = isLocationDestroyed(state, "head") || isLocationDestroyed(state, "centerTorso") || effects.engineDestroyed;
  if (destroyed && !actor.system.status.destroyed) {
    update["system.status.destroyed"] = true;
    lines.push(`<li class="bmfs-destroyed"><strong>${escape(actor.name)} is destroyed${effects.engineDestroyed
      && !isLocationDestroyed(state, "centerTorso") ? " (engine destroyed)" : ""}.</strong></li>`);
  }
  await actor.update(update);
  if (itemUpdates.size) await actor.updateEmbeddedDocuments("Item", [...itemUpdates.values()]);
  return { rolls, lines };
}

// Critical-hit effects for the 'Mech as it stands now.
export function criticalEffects(system) {
  return deriveCriticalEffects(system.slots ?? {}, { gyro: system.mech?.gyro, structure: system.structure });
}

// Messages this client has already applied, in case it may not flag them.
const appliedHere = new Set();

async function attackTarget(data) {
  const tokenDocument = data.targetTokenUuid ? await fromUuid(data.targetTokenUuid) : null;
  return tokenDocument?.actor ?? (data.targetActorUuid ? await fromUuid(data.targetActorUuid) : null);
}

/**
 * Apply the damage recorded on an attack card to its target, once.
 * Returns true if this client applied it. `quiet` suppresses notifications
 * (used by automatic application).
 */
export async function applyAttackMessage(message, { quiet = false } = {}) {
  const say = (level, text) => { if (!quiet) ui.notifications[level](text); };
  const data = message.getFlag(SYSTEM_ID, "attack");
  if (!data || data.applied || appliedHere.has(message.id)) {
    say("info", "That damage has already been applied.");
    return false;
  }
  if (!data.hits?.length) return false;
  const actor = await attackTarget(data);
  if (!actor || actor.type !== "mech") {
    say("warn", "The target 'Mech could not be found.");
    return false;
  }
  if (!actor.isOwner) {
    say("warn", `Only the GM or ${actor.name}'s owner can apply this damage.`);
    return false;
  }

  // Claim the card first so no other click or client applies it twice.
  appliedHere.add(message.id);
  if (message.canUserModify(game.user, "update")) {
    await message.setFlag(SYSTEM_ID, "attack", { ...data, applied: true });
  }
  const { rolls, lines } = await applyHitsToMech(actor, data.hits);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<section class="bmfs-chat-card"><h3>${escape(actor.name)} takes damage</h3>
      <p class="hint">${escape(data.attacker)}'s ${escape(data.weapon)}</p><ul>${lines.join("")}</ul></section>`,
    rolls
  });
  return true;
}

async function onApplyDamageClick(message, button) {
  button.disabled = true;
  const applied = await applyAttackMessage(message);
  if (!applied && !message.getFlag(SYSTEM_ID, "attack")?.applied && !appliedHere.has(message.id)) button.disabled = false;
}

/**
 * With "Apply weapon damage automatically" on, one client applies each new
 * attack card: the active GM's, or with no GM connected the attacker's own
 * client if it owns the target (otherwise the Apply button stays).
 */
export function autoApplyAttack(message) {
  if (!game.settings.get(SYSTEM_ID, "autoApplyDamage")) return;
  const data = message.getFlag(SYSTEM_ID, "attack");
  if (!data || data.applied || !data.hits?.length) return;
  const gm = game.users.activeGM;
  const authorId = message.author?.id ?? message.user?.id;
  if (gm ? !gm.isSelf : authorId !== game.user.id) return;
  void (async () => {
    const applied = await applyAttackMessage(message, { quiet: true });
    if (!applied && !gm && !appliedHere.has(message.id)) {
      ui.notifications.info("No GM is connected to apply that damage automatically; the target's owner can press Apply damage.");
    }
  })().catch(error => {
    console.error("BMFS | Automatic damage failed", error);
    ui.notifications.error(`Damage could not be applied automatically: ${error.message}`);
  });
}

export function registerChatHooks() {
  Hooks.on("createChatMessage", message => autoApplyAttack(message));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const button = html.querySelector?.(".bmfs-apply-damage");
    if (!button) return;
    const data = message.getFlag(SYSTEM_ID, "attack");
    if (data?.applied) {
      button.disabled = true;
      button.innerHTML = `<i class="fa-solid fa-check"></i> Damage applied`;
      return;
    }
    button.addEventListener("click", event => {
      event.preventDefault();
      void onApplyDamageClick(message, button).catch(error => {
        console.error("BMFS | Failed to apply damage", error);
        ui.notifications.error(`Damage could not be applied: ${error.message}`);
        button.disabled = false;
      });
    });
  });
}

// ------------------------------------------------------------- heat phase

export function movementResetUpdate() {
  return {
    "system.movement.mode": "stand",
    "system.movement.hexesMoved": 0,
    "system.movement.mpSpent": 0,
    "system.movement.attackerModifier": 0,
    "system.movement.targetModifier": 0,
    "system.movement.heatGenerated": 0,
    ...Object.fromEntries([
      "roughHexes", "lightWoodsHexes", "heavyWoodsHexes", "rubbleHexes",
      "waterDepth1Hexes", "waterDepth2Hexes", "waterDepth3PlusHexes",
      "levelChanges", "facingChanges", "terrainCost", "requiredMp", "pilotingChecks"
    ].map(field => [`system.movement.terrain.${field}`, 0]))
  };
}

/**
 * End Phase for one 'Mech: resolve heat, shutdown/restart, ammunition
 * explosion and pilot recovery, then clear the turn's movement and firing.
 */
export async function endTurn(actor) {
  if (actor?.type !== "mech") return;
  const system = actor.system;
  const rolls = [];
  const lines = [];
  const update = {};

  const effects = criticalEffects(system);
  const phase = resolveHeatPhase({
    current: system.heat.current,
    movementHeat: system.movement.heatGenerated,
    weaponHeat: system.heat.weapons,
    otherHeat: system.heat.other + effects.engineHeat,
    sinks: Math.max(0, system.heat.sinks - effects.dissipationLost),
    shutdown: system.heat.shutdown
  });
  lines.push(`<li>Heat ${phase.previous} + ${phase.generated} generated − ${phase.dissipation} dissipated = <strong>${phase.heat}</strong>.</li>`);
  if (effects.engineHeat) lines.push(`<li>Engine damage adds ${effects.engineHeat} heat.</li>`);
  if (effects.dissipationLost) lines.push(`<li>Destroyed heat sinks: −${effects.dissipationLost} dissipation.</li>`);
  if (phase.movementPenalty) lines.push(`<li>Movement −${phase.movementPenalty} MP next turn; to-hit +${phase.firingModifier}.</li>`);
  else if (phase.firingModifier) lines.push(`<li>To-hit +${phase.firingModifier} next turn.</li>`);

  let shutdown = system.heat.shutdown;
  const conscious = system.pilot.conscious && system.pilot.hits < 6;
  if (system.status.destroyed) {
    // Nothing else to resolve for a destroyed 'Mech.
  } else if (shutdown) {
    if (phase.restartTarget === "auto-restart") {
      shutdown = false;
      lines.push(`<li>Heat below 14: <strong>restarts</strong>.</li>`);
    } else if (phase.restartTarget === "auto") {
      lines.push(`<li>Heat 30+: remains shut down.</li>`);
    } else if (conscious) {
      const roll = await roll2d6("Restart");
      rolls.push(roll);
      shutdown = roll.total < phase.restartTarget;
      lines.push(`<li>Restart ${phase.restartTarget}+: rolled ${roll.total}, ${shutdown ? "remains shut down" : "<strong>restarts</strong>"}.</li>`);
    } else {
      lines.push(`<li>MechWarrior unconscious: cannot restart.</li>`);
    }
  } else if (phase.shutdownTarget === "auto") {
    shutdown = true;
    lines.push(`<li class="bmfs-destroyed">Heat 30+: <strong>automatic shutdown</strong>. Make a Piloting Skill Roll (+3) or fall.</li>`);
  } else if (phase.shutdownTarget) {
    if (!conscious) {
      shutdown = true;
      lines.push(`<li class="bmfs-destroyed">MechWarrior unconscious: <strong>shuts down</strong>.</li>`);
    } else {
      const roll = await roll2d6("Shutdown");
      rolls.push(roll);
      shutdown = roll.total < phase.shutdownTarget;
      lines.push(`<li>Avoid shutdown ${phase.shutdownTarget}+: rolled ${roll.total}, `
        + `${shutdown ? "<strong>shuts down</strong>. Make a Piloting Skill Roll (+3) or fall" : "stays running"}.</li>`);
    }
  }

  // Heat-induced ammunition explosion: the bin that would do most damage.
  let explosion = null;
  if (phase.ammoExplosionTarget && !system.status.destroyed) {
    const roll = await roll2d6("Ammo explosion");
    rolls.push(roll);
    if (roll.total >= phase.ammoExplosionTarget) {
      lines.push(`<li>Avoid ammunition explosion ${phase.ammoExplosionTarget}+: rolled ${roll.total}, safe.</li>`);
    } else {
      const bins = actor.items.filter(item => item.type === "ammo"
        && !isLocationDestroyed(system, item.system.location)
        && !(item.system.mountId && effects.destroyedMounts.has(item.system.mountId)))
        .map(item => ({ id: item.id, name: item.name, location: item.system.location,
          shots: item.system.shots, damagePerShot: item.system.damagePerShot, mountId: item.system.mountId }));
      explosion = worstAmmoBin(bins);
      lines.push(explosion
        ? `<li class="bmfs-destroyed">Avoid ammunition explosion ${phase.ammoExplosionTarget}+: rolled ${roll.total}. `
          + `<strong>${escape(explosion.name)} explodes</strong> for ${explosion.explosionDamage} internal damage.</li>`
        : `<li>Ammunition explosion rolled ${roll.total}, but no loaded bin with damage per shot is installed.</li>`);
    }
  }

  // Damaged life support hurts the MechWarrior at high heat.
  const lifeSupportDamage = lifeSupportPilotDamage(phase.heat, effects.lifeSupportHits);

  // Unconscious MechWarriors try to wake up in the End Phase.
  if (!system.pilot.conscious && system.pilot.hits < 6) {
    const target = consciousnessTarget(system.pilot.hits) ?? 2;
    const roll = await roll2d6("Recover consciousness");
    rolls.push(roll);
    const awake = roll.total >= target;
    if (awake) update["system.pilot.conscious"] = true;
    lines.push(`<li>Regain consciousness ${target}+: rolled ${roll.total}, ${awake ? "<strong>wakes up</strong>" : "still unconscious"}.</li>`);
  }

  Object.assign(update, movementResetUpdate(), {
    "system.heat.current": phase.heat,
    "system.heat.weapons": 0,
    "system.heat.other": 0,
    "system.heat.shutdown": shutdown
  });
  await actor.update(update);

  const firedWeapons = actor.items.filter(item => item.type === "weapon" && item.system.firedThisTurn);
  if (firedWeapons.length) {
    await actor.updateEmbeddedDocuments("Item", firedWeapons.map(item => ({ _id: item.id, "system.firedThisTurn": false })));
  }
  for (const token of actor.getActiveTokens(true, true)) {
    const document = token.document ?? token;
    await document.clearMovementHistory?.();
  }

  if (explosion) {
    await actor.items.get(explosion.id)?.update({ "system.shots": 0 });
    if (explosion.mountId) await actor.update({ "system.slots": destroyMount(actor.system.toObject().slots, explosion.mountId) });
    const vented = hasCase(actor.system.slots?.[explosion.location]);
    const result = await applyHitsToMech(actor, [{
      location: explosion.location, damage: explosion.explosionDamage, noTransfer: vented,
      cause: vented ? "ammunition explosion, CASE" : "ammunition explosion"
    }], { internalOnly: true });
    rolls.push(...result.rolls);
    lines.push(...result.lines);
    const pilot = {};
    const pilotLines = [];
    Object.assign(pilot, await pilotDamage(actor, 2, rolls, pilotLines));
    await actor.update(pilot);
    lines.push(...pilotLines);
  }

  if (lifeSupportDamage && actor.system.pilot.hits < 6) {
    const pilotLines = [`<li>Damaged life support at heat ${phase.heat}:</li>`];
    await actor.update(await pilotDamage(actor, lifeSupportDamage, rolls, pilotLines));
    lines.push(...pilotLines);
  }

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<section class="bmfs-chat-card"><h3>${escape(actor.name)}: End Phase</h3><ul>${lines.join("")}</ul></section>`,
    rolls
  });
}

// Movement after leg damage, lost jump jets and heat. Heat and leg damage
// reduce Walking MP (Running is recalculated); jump jets lost reduce Jumping.
export function effectiveMovementRatings(system) {
  const penalty = heatMovementPenalty(system.heat.current);
  const effects = system.slots ? criticalEffects(system) : null;
  const legs = effects?.legs ?? { hips: 0, actuators: 0, destroyed: 0 };
  const leg = legMovement(system.movement.walk, legs);
  const walk = Math.max(0, leg.walk - penalty);
  const changed = penalty || leg.walk !== system.movement.walk;
  const run = !leg.canRun ? walk : (changed ? Math.ceil(walk * 1.5) : system.movement.run);
  const jump = Math.max(0, system.movement.jump - (effects?.jumpJetsLost ?? 0));
  return {
    walk, run, jump, penalty,
    legDamage: leg.walk !== system.movement.walk,
    reduced: walk !== system.movement.walk || run !== system.movement.run,
    jumpReduced: jump !== system.movement.jump
  };
}
