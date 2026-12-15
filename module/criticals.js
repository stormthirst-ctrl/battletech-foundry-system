// Critical slots: which slot a critical hit strikes, and what the damaged
// slots mean for the 'Mech. Pure functions, unit-tested.

const ARM_LOCATIONS = new Set(["leftArm", "rightArm"]);
const LEG_LOCATIONS = new Set(["leftLeg", "rightLeg"]);
const LEG_ACTUATORS = new Set(["upperLeg", "lowerLeg", "foot"]);

export const SLOT_KIND_LABELS = Object.freeze({
  engine: "Engine", gyro: "Gyro", cockpit: "Cockpit", lifeSupport: "Life Support", sensors: "Sensors",
  shoulder: "Shoulder", upperArm: "Upper Arm Actuator", lowerArm: "Lower Arm Actuator", hand: "Hand Actuator",
  hip: "Hip", upperLeg: "Upper Leg Actuator", lowerLeg: "Lower Leg Actuator", foot: "Foot Actuator",
  heatSink: "Heat Sink", jumpJet: "Jump Jet", weapon: "Weapon", ammo: "Ammunition", case: "CASE",
  equipment: "Equipment", unknownWeapon: "Weapon", filler: "Armour/Structure", empty: "Empty"
});

export function hittableSlots(slots = []) {
  return slots.map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.hittable && !slot.destroyed);
}

/**
 * Choose the slot a critical hit strikes. `d6` returns 1-6 on each call.
 * 12-slot locations roll once for the upper or lower half, then for the slot;
 * 6-slot locations roll once. Empty, armour/structure and already destroyed
 * slots are rolled again. Returns { index, rolls } or null if nothing can be hit.
 */
// The slot-picking rules as a generator: it yields each time it needs a d6, so
// the same rules run with instant dice (tests) or awaited Foundry rolls.
function* pickCriticalSlot(slots) {
  if (!hittableSlots(slots).length) return null;
  const rolls = [];
  for (let attempt = 0; attempt < 200; attempt += 1) {
    let index;
    if (slots.length > 6) {
      const half = yield;
      const slot = yield;
      rolls.push(half, slot);
      index = (half <= 3 ? 0 : 6) + (slot - 1);
    } else {
      const slot = yield;
      rolls.push(slot);
      index = slot - 1;
    }
    const target = slots[index];
    if (target && target.hittable && !target.destroyed) return { index, rolls };
  }
  // Pathological dice: fall back to the first hittable slot.
  return { index: hittableSlots(slots)[0].index, rolls };
}

export function rollCriticalSlot(slots = [], d6) {
  const picker = pickCriticalSlot(slots);
  let step = picker.next();
  while (!step.done) step = picker.next(d6());
  return step.value;
}

/** Same as rollCriticalSlot, but d6 may return a promise (Foundry dice). */
export async function rollCriticalSlotAsync(slots = [], d6) {
  const picker = pickCriticalSlot(slots);
  let step = picker.next();
  while (!step.done) step = picker.next(await d6());
  return step.value;
}

function countDestroyed(slots, kind) {
  return slots.filter(slot => slot.kind === kind && slot.destroyed).length;
}

export function gyroHitsToDestroy(gyroName = "") {
  return /heavy duty/i.test(gyroName) ? 3 : 2;
}

/**
 * What the damaged slots mean. `slotsByLocation` maps location -> slot list,
 * `structure` gives destroyed locations (value 0).
 */
export function deriveCriticalEffects(slotsByLocation = {}, { gyro = "", structure = {} } = {}) {
  const all = Object.values(slotsByLocation).flat();
  const effects = {
    engineHits: countDestroyed(all, "engine"),
    gyroHits: countDestroyed(all, "gyro"),
    sensorHits: countDestroyed(all, "sensors"),
    lifeSupportHits: countDestroyed(all, "lifeSupport"),
    cockpitHit: countDestroyed(all, "cockpit") > 0,
    dissipationLost: 0,
    jumpJetsLost: 0,
    destroyedMounts: new Set(),
    arms: {},
    legs: { hips: 0, actuators: 0, destroyed: 0 }
  };

  // Heat sinks and jump jets count once per item, not per slot.
  const mountsSeen = new Map();
  for (const slot of all) {
    if (!slot.mount) continue;
    const seen = mountsSeen.get(slot.mount) ?? { kind: slot.kind, destroyed: false, dissipation: slot.dissipation };
    seen.destroyed ||= slot.destroyed;
    mountsSeen.set(slot.mount, seen);
  }
  for (const [mount, info] of mountsSeen) {
    if (!info.destroyed) continue;
    effects.destroyedMounts.add(mount);
  }
  // Heat sinks and jump jets without mount ids (manual sheets) count per slot.
  for (const slot of all) {
    if (!slot.destroyed) continue;
    if (slot.kind === "heatSink" && !slot.mount) effects.dissipationLost += slot.dissipation || 1;
    if (slot.kind === "jumpJet" && !slot.mount) effects.jumpJetsLost += 1;
  }
  for (const [, info] of mountsSeen) {
    if (!info.destroyed) continue;
    if (info.kind === "heatSink") effects.dissipationLost += info.dissipation || 1;
    if (info.kind === "jumpJet") effects.jumpJetsLost += 1;
  }

  for (const location of ARM_LOCATIONS) {
    const slots = slotsByLocation[location] ?? [];
    const shoulder = countDestroyed(slots, "shoulder") > 0;
    const actuators = countDestroyed(slots, "upperArm") + countDestroyed(slots, "lowerArm");
    // A shoulder hit replaces the other arm actuator modifiers.
    effects.arms[location] = { shoulder, toHit: shoulder ? 4 : actuators };
  }
  for (const location of LEG_LOCATIONS) {
    const slots = slotsByLocation[location] ?? [];
    if (Number(structure[location]?.value ?? 1) <= 0) { effects.legs.destroyed += 1; continue; }
    if (countDestroyed(slots, "hip")) effects.legs.hips += 1;
    else effects.legs.actuators += slots.filter(slot => LEG_ACTUATORS.has(slot.kind) && slot.destroyed).length;
  }

  effects.engineDestroyed = effects.engineHits >= 3;
  effects.gyroDestroyed = effects.gyroHits >= gyroHitsToDestroy(gyro);
  effects.sensorToHit = effects.sensorHits >= 1 ? 2 : 0;
  effects.cannotFire = effects.sensorHits >= 2;
  effects.engineHeat = 5 * Math.min(effects.engineHits, 2);
  effects.gyroPilotingModifier = effects.gyroDestroyed ? null : effects.gyroHits * 3;
  return effects;
}

/**
 * Walking MP after leg damage (before heat). A hip halves Walking MP (round
 * up) and replaces that leg's other actuator penalties; other leg actuators
 * cost 1 MP each; a destroyed leg leaves 1 MP and no running.
 */
export function legMovement(walk, legs) {
  let mp = Number(walk) || 0;
  if (legs.destroyed >= 2) return { walk: 0, canRun: false };
  if (legs.destroyed === 1) return { walk: Math.min(1, mp), canRun: false };
  for (let i = 0; i < legs.hips; i += 1) mp = Math.ceil(mp / 2);
  mp = Math.max(0, mp - legs.actuators);
  return { walk: mp, canRun: true };
}

export function weaponToHitModifier(location, effects) {
  return ARM_LOCATIONS.has(location) ? (effects.arms[location]?.toHit ?? 0) : 0;
}

// Slots of locations that have been destroyed are all destroyed.
export function destroyLocationSlots(slotsByLocation, destroyedLocations) {
  const next = structuredClone(slotsByLocation);
  for (const location of destroyedLocations) {
    for (const slot of next[location] ?? []) if (slot.kind !== "empty") slot.destroyed = true;
  }
  return next;
}

// Mark every slot of a mount destroyed (a hit on any slot of a weapon destroys it).
export function destroyMount(slotsByLocation, mountId) {
  const next = structuredClone(slotsByLocation);
  for (const slots of Object.values(next)) {
    for (const slot of slots) if (slot.mount === mountId) slot.destroyed = true;
  }
  return next;
}

export function hasCase(slots = []) {
  return slots.some(slot => slot.kind === "case" || /\bcase\b/i.test(slot.name ?? ""));
}

// Life support: pilot damage each End Phase from heat once life support is hit.
export function lifeSupportPilotDamage(heat, lifeSupportHits) {
  if (!lifeSupportHits) return 0;
  if (heat >= 25) return 2;
  if (heat >= 15) return 1;
  return 0;
}
