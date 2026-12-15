// Pure Classic BattleTech combat rules. No Foundry globals here, so everything
// in this file is unit-tested with `node --test`.
//
// Tables follow A Game of Armored Combat / Total Warfare and were checked
// against MegaMek's implementation (Mek.rollHitLocation, Entity.sideTable,
// Compute.clusterHitsTable, Entity.getHeatFiringModifier, HeatResolver).

export const LOCATIONS = Object.freeze({
  head: Object.freeze({ label: "Head", short: "HD", hasRear: false, transfer: null }),
  centerTorso: Object.freeze({ label: "Center Torso", short: "CT", hasRear: true, transfer: null }),
  leftTorso: Object.freeze({ label: "Left Torso", short: "LT", hasRear: true, transfer: "centerTorso" }),
  rightTorso: Object.freeze({ label: "Right Torso", short: "RT", hasRear: true, transfer: "centerTorso" }),
  leftArm: Object.freeze({ label: "Left Arm", short: "LA", hasRear: false, transfer: "leftTorso" }),
  rightArm: Object.freeze({ label: "Right Arm", short: "RA", hasRear: false, transfer: "rightTorso" }),
  leftLeg: Object.freeze({ label: "Left Leg", short: "LL", hasRear: false, transfer: "leftTorso" }),
  rightLeg: Object.freeze({ label: "Right Leg", short: "RL", hasRear: false, transfer: "rightTorso" })
});

// A destroyed side torso takes the arm on that side with it.
const DEPENDENT_LIMBS = Object.freeze({ leftTorso: "leftArm", rightTorso: "rightArm" });
const LIMBS = new Set(["leftArm", "rightArm", "leftLeg", "rightLeg"]);
const LEGS = new Set(["leftLeg", "rightLeg"]);

export const ATTACK_DIRECTIONS = Object.freeze({
  front: "Front",
  left: "Left Side",
  right: "Right Side",
  rear: "Rear"
});

// BattleMech Hit Location Table, indexed by 2d6 roll. A roll of 2 is a
// possible Through-Armor Critical (TAC).
const HL = (front, left, right, rear) => ({ front, left, right, rear });
export const HIT_LOCATION_TABLE = Object.freeze({
  2: HL("centerTorso", "leftTorso", "rightTorso", "centerTorso"),
  3: HL("rightArm", "leftLeg", "rightLeg", "rightArm"),
  4: HL("rightArm", "leftArm", "rightArm", "rightArm"),
  5: HL("rightLeg", "leftArm", "rightArm", "rightLeg"),
  6: HL("rightTorso", "leftLeg", "rightLeg", "rightTorso"),
  7: HL("centerTorso", "leftTorso", "rightTorso", "centerTorso"),
  8: HL("leftTorso", "centerTorso", "centerTorso", "leftTorso"),
  9: HL("leftLeg", "rightTorso", "leftTorso", "leftLeg"),
  10: HL("leftArm", "rightArm", "leftArm", "leftArm"),
  11: HL("leftArm", "rightLeg", "leftLeg", "leftArm"),
  12: HL("head", "head", "head", "head")
});

// Cluster Hits Table: [weaponSize, roll2 .. roll12]
const CLUSTER_ROWS = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [2, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  [3, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3], [4, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4],
  [5, 1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5], [6, 2, 2, 3, 3, 4, 4, 4, 5, 5, 6, 6],
  [7, 2, 2, 3, 4, 4, 4, 4, 6, 6, 7, 7], [8, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 8],
  [9, 3, 3, 4, 5, 5, 5, 5, 7, 7, 9, 9], [10, 3, 3, 4, 6, 6, 6, 6, 8, 8, 10, 10],
  [11, 4, 4, 5, 7, 7, 7, 7, 9, 9, 11, 11], [12, 4, 4, 5, 8, 8, 8, 8, 10, 10, 12, 12],
  [13, 4, 4, 5, 8, 8, 8, 8, 11, 11, 13, 13], [14, 5, 5, 6, 9, 9, 9, 9, 11, 11, 14, 14],
  [15, 5, 5, 6, 9, 9, 9, 9, 12, 12, 15, 15], [16, 5, 5, 7, 10, 10, 10, 10, 13, 13, 16, 16],
  [17, 5, 5, 7, 10, 10, 10, 10, 14, 14, 17, 17], [18, 6, 6, 8, 11, 11, 11, 11, 14, 14, 18, 18],
  [19, 6, 6, 8, 11, 11, 11, 11, 15, 15, 19, 19], [20, 6, 6, 9, 12, 12, 12, 12, 16, 16, 20, 20],
  [21, 7, 7, 9, 13, 13, 13, 13, 17, 17, 21, 21], [22, 7, 7, 9, 14, 14, 14, 14, 18, 18, 22, 22],
  [23, 7, 7, 10, 15, 15, 15, 15, 19, 19, 23, 23], [24, 8, 8, 10, 16, 16, 16, 16, 20, 20, 24, 24],
  [25, 8, 8, 10, 16, 16, 16, 16, 21, 21, 25, 25], [26, 9, 9, 11, 17, 17, 17, 17, 21, 21, 26, 26],
  [27, 9, 9, 11, 17, 17, 17, 17, 22, 22, 27, 27], [28, 9, 9, 11, 17, 17, 17, 17, 23, 23, 28, 28],
  [29, 10, 10, 12, 18, 18, 18, 18, 23, 23, 29, 29], [30, 10, 10, 12, 18, 18, 18, 18, 24, 24, 30, 30],
  [40, 12, 12, 18, 24, 24, 24, 24, 32, 32, 40, 40]
];
export const CLUSTER_HITS_TABLE = Object.freeze(Object.fromEntries(
  CLUSTER_ROWS.map(([size, ...rolls]) => [size, Object.freeze(rolls)])
));

// Pilot consciousness: hits taken -> number needed on 2d6 to stay conscious.
export const CONSCIOUSNESS_TABLE = Object.freeze({ 1: 3, 2: 5, 3: 7, 4: 10, 5: 11 });

function assertRoll(roll) {
  if (!Number.isInteger(roll) || roll < 2 || roll > 12) {
    throw new RangeError(`A 2d6 roll must be an integer from 2 to 12 (got ${roll}).`);
  }
  return roll;
}

function int(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

export function locationLabel(key) {
  return LOCATIONS[key]?.label ?? key;
}

// ---------------------------------------------------------------- direction

// Bearing in degrees (0 = north/up, clockwise) from one canvas point to another.
// Canvas y grows downward.
export function bearing(from, to) {
  const degrees = Math.atan2(to.x - from.x, -(to.y - from.y)) * 180 / Math.PI;
  return (degrees + 360) % 360;
}

// Facing 0-5 (0 = north, clockwise by hexside) from a Foundry token rotation.
// Foundry token art faces down (south) at rotation 0, so rotation 0 is facing 3;
// this matches core auto-rotation, which turns that side toward the movement.
export function facingFromRotation(rotation = 0) {
  return ((Math.round((Number(rotation) + 180) / 60) % 6) + 6) % 6;
}

// Firing angle: direction from the target to the attacker, relative to the
// target's facing. Matches MegaMek's `degree(src) + (6 - face) * 60`.
export function firingAngle(bearingToAttacker, targetFacing) {
  const angle = (bearingToAttacker - (targetFacing * 60)) % 360;
  const normalised = (angle + 360) % 360;
  // Snap floating-point noise onto exact hexside lines.
  const snapped = Math.round(normalised * 100) / 100;
  return snapped === 360 ? 0 : snapped;
}

// Attack direction for a BattleMech target. Exactly on a dividing line the
// defender normally chooses; this default matches MegaMek when no line-of-sight
// preference applies, and the attack dialog allows an override.
export function attackDirection(angle) {
  if (angle > 90 && angle <= 150) return "right";
  if (angle > 150 && angle < 210) return "rear";
  if (angle >= 210 && angle < 270) return "left";
  return "front";
}

export function hitLocation(roll, direction = "front") {
  assertRoll(roll);
  if (!(direction in ATTACK_DIRECTIONS)) throw new RangeError(`Unknown attack direction: ${direction}`);
  const location = HIT_LOCATION_TABLE[roll][direction];
  return {
    roll,
    location,
    rear: direction === "rear",
    tac: roll === 2
  };
}

// ------------------------------------------------------------------- range

export function rangeBracket(distance, range = {}, minimum = 0) {
  const hexes = Math.max(0, int(distance));
  const short = int(range.short);
  const medium = int(range.medium);
  const long = int(range.long);
  const min = Math.max(0, int(minimum));

  let bracket = null;
  let modifier = 0;
  if (hexes <= short) { bracket = "short"; modifier = 0; }
  else if (hexes <= medium) { bracket = "medium"; modifier = 2; }
  else if (hexes <= long) { bracket = "long"; modifier = 4; }

  if (!bracket) return { bracket: "out", modifier: null, minimumModifier: 0, inRange: false, distance: hexes };

  // Minimum range: +1 at the minimum, +1 more per hex closer.
  const minimumModifier = min > 0 && hexes <= min ? (min - hexes) + 1 : 0;
  return { bracket, modifier, minimumModifier, inRange: true, distance: hexes };
}

// -------------------------------------------------------------------- heat

export function heatFiringModifier(heat) {
  const h = int(heat);
  if (h >= 24) return 4;
  if (h >= 17) return 3;
  if (h >= 13) return 2;
  if (h >= 8) return 1;
  return 0;
}

export function heatMovementPenalty(heat) {
  return Math.max(0, Math.floor(int(heat) / 5));
}

// Number needed on 2d6 to avoid shutdown; `null` = no roll, "auto" = automatic.
export function shutdownAvoidTarget(heat) {
  const h = int(heat);
  if (h >= 30) return "auto";
  if (h >= 26) return 10;
  if (h >= 22) return 8;
  if (h >= 18) return 6;
  if (h >= 14) return 4;
  return null;
}

export function ammoExplosionAvoidTarget(heat) {
  const h = int(heat);
  if (h >= 28) return 8;
  if (h >= 23) return 6;
  if (h >= 19) return 4;
  return null;
}

// Heat phase arithmetic. Returns the new heat level and which rolls are due.
export function resolveHeatPhase({
  current = 0,
  movementHeat = 0,
  weaponHeat = 0,
  otherHeat = 0,
  sinks = 10,
  shutdown = false
}) {
  const generated = int(movementHeat) + int(weaponHeat) + int(otherHeat);
  const dissipation = Math.max(0, int(sinks));
  const heat = Math.max(0, int(current) + generated - dissipation);
  const shutdownTarget = shutdownAvoidTarget(heat);
  return {
    previous: int(current),
    generated,
    dissipation,
    heat,
    movementPenalty: heatMovementPenalty(heat),
    firingModifier: heatFiringModifier(heat),
    shutdownTarget,
    // An already shut-down 'Mech restarts automatically below 14 heat,
    // otherwise rolls the same number to restart.
    restartTarget: shutdown ? (shutdownTarget ?? "auto-restart") : null,
    ammoExplosionTarget: ammoExplosionAvoidTarget(heat)
  };
}

// ----------------------------------------------------------------- to-hit

export function calculateToHit({
  gunnery = 4,
  range,
  attackerMovement = 0,
  targetMovement = 0,
  attackerHeat = 0,
  attackerProne = false,
  targetProne = false,
  targetImmobile = false,
  distance = 1,
  targetWoods = 0,
  interveningWoods = 0,
  partialCover = false,
  secondaryTarget = 0,
  weaponModifier = 0,
  sensorDamage = 0,
  actuatorDamage = 0,
  other = 0
}) {
  const modifiers = [{ label: "Gunnery skill", value: int(gunnery) }];
  const add = (label, value) => { if (value) modifiers.push({ label, value }); };

  if (!range?.inRange) {
    return { target: null, possible: false, reason: "Target is out of range.", modifiers };
  }
  add(`${range.bracket[0].toUpperCase()}${range.bracket.slice(1)} range`, range.modifier);
  add("Minimum range", range.minimumModifier);
  add("Attacker movement", int(attackerMovement));
  add("Target movement", int(targetMovement));
  add("Heat", heatFiringModifier(attackerHeat));
  add("Attacker prone", attackerProne ? 2 : 0);
  if (targetProne) add(int(distance) <= 1 ? "Target prone (adjacent)" : "Target prone", int(distance) <= 1 ? -2 : 1);
  add("Target immobile", targetImmobile ? -4 : 0);
  add("Target in woods", int(targetWoods));
  add("Intervening woods", int(interveningWoods));
  add("Partial cover", partialCover ? 1 : 0);
  add("Secondary target", int(secondaryTarget));
  add("Weapon", int(weaponModifier));
  add("Sensor damage", int(sensorDamage));
  add("Arm actuator damage", int(actuatorDamage));
  add("Other", int(other));

  const target = modifiers.reduce((total, modifier) => total + modifier.value, 0);
  if (int(interveningWoods) >= 3) {
    return { target, possible: false, reason: "Line of sight is blocked by woods.", modifiers };
  }
  if (target > 12) return { target, possible: false, reason: "To-hit number exceeds 12.", modifiers };
  return { target, possible: true, reason: null, modifiers };
}

// ---------------------------------------------------------------- clusters

export function clusterHits(size, roll) {
  assertRoll(roll);
  const n = int(size);
  if (n <= 1) return 1;
  const row = CLUSTER_HITS_TABLE[n];
  if (!row) throw new RangeError(`No Cluster Hits Table column for weapon size ${n}.`);
  return row[roll - 2];
}

// Split missiles that hit into damage groups, each rolling its own location
// (5-point groups for LRMs, single missiles for SRMs).
export function damageGroups(missilesHit, damagePerMissile = 1, groupSize = 5) {
  const groups = [];
  let remaining = Math.max(0, int(missilesHit));
  const size = Math.max(1, int(groupSize, 1));
  while (remaining > 0) {
    const missiles = Math.min(size, remaining);
    groups.push(missiles * int(damagePerMissile, 1));
    remaining -= missiles;
  }
  return groups;
}

// -------------------------------------------------------------- crit rolls

export function criticalDetermination(roll, location) {
  assertRoll(roll);
  if (roll <= 7) return { roll, crits: 0, blownOff: false, headDestroyed: false };
  if (roll <= 9) return { roll, crits: 1, blownOff: false, headDestroyed: false };
  if (roll <= 11) return { roll, crits: 2, blownOff: false, headDestroyed: false };
  if (LIMBS.has(location)) return { roll, crits: 0, blownOff: true, headDestroyed: false };
  if (location === "head") return { roll, crits: 0, blownOff: false, headDestroyed: true };
  return { roll, crits: 3, blownOff: false, headDestroyed: false };
}

export function consciousnessTarget(hits) {
  const h = int(hits);
  if (h <= 0) return null;
  if (h >= 6) return "dead";
  return CONSCIOUSNESS_TABLE[h];
}

// ------------------------------------------------------------------ damage

function cloneState(state) {
  return {
    armor: structuredClone(state.armor ?? {}),
    structure: structuredClone(state.structure ?? {})
  };
}

export function isLocationDestroyed(state, location) {
  return int(state.structure?.[location]?.value) <= 0;
}

function destroyLocation(state, location, log) {
  const armor = state.armor[location];
  if (armor) {
    armor.front = 0;
    if ("rear" in armor) armor.rear = 0;
  }
  if (state.structure[location]) state.structure[location].value = 0;
  log.destroyed.add(location);
  const limb = DEPENDENT_LIMBS[location];
  if (limb && !isLocationDestroyed(state, limb)) destroyLocation(state, limb, log);
}

/**
 * Apply one hit to a 'Mech's armour and structure.
 * @param {{armor:object, structure:object}} state   Current values (not mutated).
 * @param {object} hit
 * @param {string} hit.location        Location key from LOCATIONS.
 * @param {number} hit.damage          Damage points.
 * @param {boolean} [hit.rear]         Hit came from the rear arc.
 * @param {boolean} [hit.internalOnly] Skip armour (ammunition explosions).
 */
export function applyDamage(state, { location, damage, rear = false, internalOnly = false, noTransfer = false }) {
  if (!(location in LOCATIONS)) throw new RangeError(`Unknown location: ${location}`);
  const next = cloneState(state);
  const log = {
    steps: [],
    structureDamaged: [],
    destroyed: new Set(),
    headHits: 0,
    overflow: 0
  };

  let remaining = Math.max(0, int(damage));
  let current = location;
  if (current === "head" && remaining > 0) log.headHits += 1;

  while (remaining > 0 && current) {
    const info = LOCATIONS[current];
    if (isLocationDestroyed(next, current)) {
      log.steps.push({ location: current, transferred: remaining, note: "already destroyed" });
      current = info.transfer;
      continue;
    }

    const step = { location: current, armor: 0, structure: 0, rear: false };
    const armor = next.armor[current];
    const useRear = rear && info.hasRear && armor && "rear" in armor;
    const armorKey = useRear ? "rear" : "front";
    step.rear = useRear;

    if (!internalOnly && armor) {
      const absorbed = Math.min(int(armor[armorKey]), remaining);
      armor[armorKey] = int(armor[armorKey]) - absorbed;
      remaining -= absorbed;
      step.armor = absorbed;
    }

    if (remaining > 0) {
      const structure = next.structure[current];
      const absorbed = Math.min(int(structure.value), remaining);
      structure.value = int(structure.value) - absorbed;
      remaining -= absorbed;
      step.structure = absorbed;
      if (absorbed > 0) log.structureDamaged.push(current);
      if (structure.value <= 0) destroyLocation(next, current, log);
    }

    log.steps.push(step);
    if (remaining > 0) {
      // CASE vents an ammunition explosion instead of passing it inward.
      if (noTransfer) break;
      step.transferred = remaining;
      current = info.transfer;
    }
  }
  log.overflow = remaining;

  return {
    ...next,
    steps: log.steps,
    structureDamaged: [...new Set(log.structureDamaged)],
    destroyed: [...log.destroyed],
    headHits: log.headHits,
    mechDestroyed: isMechDestroyed(next)
  };
}

export function blowOffLimb(state, location) {
  const next = cloneState(state);
  const log = { destroyed: new Set() };
  destroyLocation(next, location, log);
  return { ...next, destroyed: [...log.destroyed], mechDestroyed: isMechDestroyed(next) };
}

export function isMechDestroyed(state) {
  return isLocationDestroyed(state, "head") || isLocationDestroyed(state, "centerTorso");
}

export function isLegHit(location) {
  return LEGS.has(location);
}

// Ammunition bin that would do the most damage (heat-induced explosions).
export function worstAmmoBin(bins = []) {
  return bins
    .filter(bin => int(bin.shots) > 0 && int(bin.damagePerShot) > 0)
    .map(bin => ({ ...bin, explosionDamage: int(bin.shots) * int(bin.damagePerShot) }))
    .sort((a, b) => b.explosionDamage - a.explosionDamage)[0] ?? null;
}
