// View model for the record-sheet style 'Mech sheet: armour and structure
// diagrams with one circle per point, the heat scale, MechWarrior hit boxes
// and the critical hit table. Pure functions so they can be unit-tested.
import {
  CONSCIOUSNESS_TABLE,
  LOCATIONS,
  ammoExplosionAvoidTarget,
  heatFiringModifier,
  heatMovementPenalty,
  shutdownAvoidTarget
} from "./combat.js";

// An original, simple 'Mech silhouette (viewBox 0 0 300 360). Each location has
// an outline, an inner box where its circles are laid out, and a label spot.
export const FRONT_SHAPES = Object.freeze({
  head: { points: "126,8 174,8 180,48 120,48", box: [130, 13, 40, 31], label: [150, 6] },
  centerTorso: { points: "120,52 180,52 186,172 114,172", box: [124, 58, 52, 108], label: [150, 186] },
  leftTorso: { points: "68,52 116,52 110,158 74,166", box: [74, 58, 38, 92], label: [92, 48] },
  rightTorso: { points: "184,52 232,52 226,166 190,158", box: [188, 58, 38, 92], label: [208, 48] },
  leftArm: { points: "16,58 64,54 68,150 54,212 26,212 12,150", box: [20, 64, 42, 140], label: [40, 226] },
  rightArm: { points: "236,54 284,58 288,150 274,212 246,212 232,150", box: [238, 64, 42, 140], label: [260, 226] },
  leftLeg: { points: "80,194 112,196 142,198 138,338 94,338 78,270", box: [88, 206, 46, 126], label: [114, 354] },
  rightLeg: { points: "158,198 188,196 220,194 222,270 206,338 162,338", box: [166, 206, 46, 126], label: [186, 354] }
});

export const REAR_SHAPES = Object.freeze({
  leftTorso: { points: "40,14 108,14 104,104 46,104", box: [48, 22, 52, 74], label: [74, 118] },
  centerTorso: { points: "116,14 184,14 180,104 120,104", box: [124, 22, 52, 74], label: [150, 118] },
  rightTorso: { points: "192,14 260,14 254,104 196,104", box: [200, 22, 52, 74], label: [226, 118] }
});

/**
 * Lay out `count` circles in a box [x, y, width, height]: as square a grid as
 * fits, centred, filled row by row from the top.
 */
export function pipGrid(count, [x, y, width, height], { maxRadius = 5.5 } = {}) {
  const n = Math.max(0, Math.trunc(count));
  if (!n) return { radius: 0, pips: [] };
  let best = null;
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    const cell = Math.min(width / cols, height / rows);
    if (!best || cell > best.cell) best = { cols, rows, cell };
  }
  const { cols, rows, cell } = best;
  const radius = Math.min(cell * 0.38, maxRadius);
  const usedWidth = cols * cell;
  const usedHeight = rows * cell;
  const left = x + (width - usedWidth) / 2;
  const top = y + (height - usedHeight) / 2;
  const pips = [];
  for (let index = 0; index < n; index += 1) {
    const row = Math.floor(index / cols);
    // Centre a short last row.
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const shift = (cols - inRow) * cell / 2;
    const col = index % cols;
    pips.push({
      index,
      cx: Math.round((left + shift + col * cell + cell / 2) * 10) / 10,
      cy: Math.round((top + row * cell + cell / 2) * 10) / 10
    });
  }
  return { radius: Math.round(radius * 10) / 10, pips };
}

function diagramLocation(key, shape, current, max, face) {
  const { radius, pips } = pipGrid(max, shape.box);
  return {
    key,
    face,
    label: LOCATIONS[key].short,
    points: shape.points,
    labelX: shape.label[0],
    labelY: shape.label[1],
    current,
    max,
    radius,
    pips: pips.map(pip => ({ ...pip, intact: pip.index < current }))
  };
}

export function armorDiagram(system) {
  const destroyed = key => Number(system.structure?.[key]?.value ?? 1) <= 0;
  const front = Object.entries(FRONT_SHAPES).map(([key, shape]) => ({
    ...diagramLocation(key, shape, system.armor[key].front, system.armor[key].maxFront, "front"),
    destroyed: destroyed(key)
  }));
  const rear = Object.entries(REAR_SHAPES).map(([key, shape]) => ({
    ...diagramLocation(key, shape, system.armor[key].rear ?? 0, system.armor[key].maxRear ?? 0, "rear"),
    destroyed: destroyed(key)
  }));
  return { front, rear };
}

export function structureDiagram(system) {
  return Object.entries(FRONT_SHAPES).map(([key, shape]) => ({
    ...diagramLocation(key, shape, system.structure[key].value, system.structure[key].max, "structure"),
    destroyed: Number(system.structure[key].value) <= 0
  }));
}

/** Pip click: clicking an intact circle marks it and those after it damaged; clicking a damaged one repairs up to it. */
export function pipClickValue(current, index) {
  return index < current ? index : index + 1;
}

// ------------------------------------------------------------- heat scale

export function heatEffectsAt(heat) {
  const effects = [];
  if (heat === 30) effects.push("Shutdown");
  const shutdown = shutdownAvoidTarget(heat);
  if (typeof shutdown === "number" && shutdown !== shutdownAvoidTarget(heat - 1)) effects.push(`Shutdown, avoid ${shutdown}+`);
  const ammo = ammoExplosionAvoidTarget(heat);
  if (ammo && ammo !== ammoExplosionAvoidTarget(heat - 1)) effects.push(`Ammo explosion, avoid ${ammo}+`);
  const fire = heatFiringModifier(heat);
  if (fire && fire !== heatFiringModifier(heat - 1)) effects.push(`+${fire} to-hit`);
  const mp = heatMovementPenalty(heat);
  if (mp && heat % 5 === 0) effects.push(`−${mp} MP`);
  return effects;
}

export function heatScale(current = 0, projected = null, top = 30) {
  const rows = [];
  for (let heat = top; heat >= 0; heat -= 1) {
    rows.push({
      heat,
      effects: heatEffectsAt(heat).join(", "),
      current: heat === Math.min(current, top),
      projected: projected !== null && projected !== current && heat === Math.min(projected, top),
      filled: heat > 0 && heat <= current
    });
  }
  return rows;
}

// -------------------------------------------------------- warrior hit boxes

export function warriorHitBoxes(hits = 0) {
  return [1, 2, 3, 4, 5, 6].map(box => ({
    box,
    consciousness: box === 6 ? "Dead" : String(CONSCIOUSNESS_TABLE[box]),
    marked: box <= hits
  }));
}

// ------------------------------------------------------ critical hit table

// Record-sheet arrangement: left side, centre, right side.
export const CRIT_COLUMNS = Object.freeze([
  ["leftArm", "leftTorso", "leftLeg"],
  ["head", "centerTorso"],
  ["rightArm", "rightTorso", "rightLeg"]
]);

const SYSTEM_KINDS = new Set(["engine", "gyro", "cockpit", "lifeSupport", "sensors", "shoulder", "upperArm",
  "lowerArm", "hand", "hip", "upperLeg", "lowerLeg", "foot"]);

export function critTable(slots = {}, critCounts = {}, structure = {}) {
  return CRIT_COLUMNS.map(column => column.map(key => {
    const list = slots[key] ?? [];
    const rows = list.map((slot, index) => ({
      index,
      number: (index % 6) + 1,
      name: slot.kind === "empty" ? "Roll Again" : slot.name,
      empty: slot.kind === "empty",
      filler: slot.kind === "filler",
      system: SYSTEM_KINDS.has(slot.kind),
      destroyed: slot.destroyed,
      clickable: slot.kind !== "empty",
      // Consecutive slots of one item share a bracket.
      continues: Boolean(slot.mount) && list[index + 1]?.mount === slot.mount,
      continued: Boolean(slot.mount) && list[index - 1]?.mount === slot.mount
    }));
    const groups = rows.length > 6
      ? [{ label: "1-3", rows: rows.slice(0, 6) }, { label: "4-6", rows: rows.slice(6) }]
      : [{ label: "", rows }];
    return {
      key,
      label: LOCATIONS[key].label,
      hasSlots: rows.length > 0,
      crits: critCounts[key] ?? 0,
      destroyed: Number(structure[key]?.value ?? 1) <= 0,
      groups
    };
  }));
}

// ----------------------------------------------------- weapons inventory

export function damageLabel(weapon) {
  const cluster = weapon.cluster ?? {};
  if (cluster.size > 1) {
    return `${cluster.damagePerMissile}/Msl${weapon.streak ? " [S]" : " [C]"}`;
  }
  return String(weapon.damage);
}
