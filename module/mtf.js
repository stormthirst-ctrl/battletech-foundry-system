// MegaMek .mtf BattleMech file import. Pure functions: text in, plain data out.
// Unit files are not bundled; players import the ones they own or download.
import { WEAPON_DATA } from "./weapon-data.js";

export const MTF_LOCATIONS = Object.freeze({
  "Left Arm": "leftArm",
  "Right Arm": "rightArm",
  "Left Torso": "leftTorso",
  "Right Torso": "rightTorso",
  "Center Torso": "centerTorso",
  "Head": "head",
  "Left Leg": "leftLeg",
  "Right Leg": "rightLeg"
});

const ARMOR_KEYS = Object.freeze({
  LA: ["leftArm", "front"], RA: ["rightArm", "front"],
  LT: ["leftTorso", "front"], RT: ["rightTorso", "front"], CT: ["centerTorso", "front"],
  HD: ["head", "front"], LL: ["leftLeg", "front"], RL: ["rightLeg", "front"],
  RTL: ["leftTorso", "rear"], RTR: ["rightTorso", "rear"], RTC: ["centerTorso", "rear"]
});

// Standard internal structure by tonnage: [CT, side torso, arm, leg]; head is 3.
export const INTERNAL_STRUCTURE = Object.freeze({
  10: [4, 3, 1, 2], 15: [5, 4, 2, 3],
  20: [6, 5, 3, 4], 25: [8, 6, 4, 6], 30: [10, 7, 5, 7], 35: [11, 8, 6, 8],
  40: [12, 10, 6, 10], 45: [14, 11, 7, 11], 50: [16, 12, 8, 12], 55: [18, 13, 9, 13],
  60: [20, 14, 10, 14], 65: [21, 15, 10, 15], 70: [22, 15, 11, 15], 75: [23, 16, 12, 16],
  80: [25, 17, 13, 17], 85: [27, 18, 14, 18], 90: [29, 19, 15, 19], 95: [30, 20, 16, 20],
  100: [31, 21, 17, 21]
});

export function internalStructure(tonnage) {
  const row = INTERNAL_STRUCTURE[tonnage];
  if (!row) throw new RangeError(`No internal structure table entry for ${tonnage} tons.`);
  const [ct, side, arm, leg] = row;
  return {
    head: 3, centerTorso: ct, leftTorso: side, rightTorso: side,
    leftArm: arm, rightArm: arm, leftLeg: leg, rightLeg: leg
  };
}

// ------------------------------------------------------------ name lookup

const SUFFIXES = /\s*\((R|OMNIPOD|ARMORED|T|SPLIT|FL|FR|RL|RR)\)\s*$/i;

export function cleanSlotName(raw) {
  let name = String(raw ?? "").trim();
  const flags = { rear: false, omnipod: false, armored: false };
  const sizeIndex = name.toUpperCase().indexOf(":SIZE:");
  if (sizeIndex > 0) name = name.slice(0, sizeIndex).trim();
  let match;
  while ((match = name.match(SUFFIXES))) {
    const tag = match[1].toUpperCase();
    if (tag === "R") flags.rear = true;
    if (tag === "OMNIPOD") flags.omnipod = true;
    if (tag === "ARMORED") flags.armored = true;
    name = name.slice(0, match.index).trim();
  }
  return { name, ...flags };
}

// Tech base explicitly named in an equipment name, or null.
export function explicitTech(name) {
  if (/^(Clan\b|CL[A-Z\s])/.test(name)) return "CL";
  if (/^(Inner Sphere\b|IS[A-Z\s])/.test(name)) return "IS";
  return null;
}

export function equipmentKey(name) {
  return String(name)
    .replace(/^(Clan|Inner Sphere)\s+/i, "")
    .replace(/^(CL|IS)(?=[A-Z\s])/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const WEAPON_INDEX = (() => {
  const index = { IS: new Map(), CL: new Map() };
  for (const weapon of WEAPON_DATA) {
    for (const alias of weapon.aliases) {
      const tech = explicitTech(alias) ?? weapon.tech;
      const key = equipmentKey(alias);
      // An alias that explicitly names the other tech base (e.g. "CL Small
      // Laser" on the IS Small Laser) means both share these statistics.
      if (!index[tech].has(key) || tech === weapon.tech) index[tech].set(key, weapon);
      if (!index[weapon.tech].has(key)) index[weapon.tech].set(key, weapon);
    }
  }
  return index;
})();

export function findWeapon(name, techBase = "IS") {
  const tech = explicitTech(name) ?? techBase;
  const other = tech === "CL" ? "IS" : "CL";
  const lookup = key => WEAPON_INDEX[tech].get(key) ?? (explicitTech(name) ? null : WEAPON_INDEX[other].get(key)) ?? null;
  const key = equipmentKey(name.replace(/\s*\(OS\)\s*$/i, "OS"));
  const found = lookup(key);
  if (found) return found;
  // One-shot launchers ("SRM 4 (OS)", "ISSRM4OS") use the base weapon's stats.
  if (key.endsWith("os")) {
    const base = lookup(key.slice(0, -2));
    if (base) {
      return {
        ...base,
        id: `${base.id}:OS`,
        name: `${base.name} (OS)`,
        slots: base.slots,
        shotsPerTon: undefined,
        limited: "One-shot: fires once per game, no ammunition bin."
      };
    }
  }
  return null;
}

export function findAmmo(name, techBase = "IS") {
  if (!/ammo/i.test(name)) return null;
  const tech = explicitTech(name) ?? techBase;
  const half = /-\s*half\b/i.test(name);
  const stripped = name
    .replace(/^(Clan|Inner Sphere|IS|CL)\s*/i, "")
    .replace(/ammo/ig, "")
    .replace(/-\s*(full|half)\b/ig, "")
    .replace(/\((clan|is|inner sphere)\)/ig, "")
    .replace(/\b(artemis v-capable|artemis-capable|narc-capable|cluster)\b/ig, "")
    .replace(/\s+(LRM|SRM|ER|HE)$/i, "")
    .trim();
  const key = equipmentKey(stripped);
  for (const candidate of [key, `${key}ac`, `${key}rifle`, key.replace(/ac$/, "")]) {
    for (const t of [tech, tech === "CL" ? "IS" : "CL"]) {
      const weapon = WEAPON_INDEX[t].get(candidate);
      if (weapon?.shotsPerTon) return { weapon, half };
    }
  }
  return null;
}

// Non-weapon slot kinds. `size` is the number of consecutive slots per item.
const SYSTEM_SLOTS = [
  [/^(XL |Light |Compact |XXL )?Fusion Engine$|^Engine$|^(XL|Light|Compact|XXL) Engine$/i, "engine"],
  [/^(Heavy Duty |Compact |XL )?Gyro$/i, "gyro"],
  [/^(Small |Torso-Mounted )?Cockpit$|^Command Console$/i, "cockpit"],
  [/^Life Support$/i, "lifeSupport"],
  [/^Sensors$/i, "sensors"],
  [/^Shoulder$/i, "shoulder"],
  [/^Upper Arm Actuator$/i, "upperArm"],
  [/^Lower Arm Actuator$/i, "lowerArm"],
  [/^Hand Actuator$/i, "hand"],
  [/^Hip$/i, "hip"],
  [/^Upper Leg Actuator$/i, "upperLeg"],
  [/^Lower Leg Actuator$/i, "lowerLeg"],
  [/^Foot Actuator$/i, "foot"]
];

// Armour and structure slots are never critically hit ("roll again").
const FILLER = /endo[\s-]?steel|endo-composite|ferro[\s-]?fibrous|ferro-lamellor|stealth|reactive|reflective|hardened|impact-resistant|ballistic-reinforced|anti-penetrative|heat-dissipating|composite structure|reinforced structure|industrial structure/i;

export function classifySlot(rawName, techBase = "IS", weaponNames = new Set()) {
  const { name, rear, omnipod, armored } = cleanSlotName(rawName);
  const base = { name, rear, omnipod, armored };
  if (!name || /^-empty-$/i.test(name)) return { ...base, kind: "empty", size: 1, hittable: false };
  for (const [pattern, kind] of SYSTEM_SLOTS) {
    if (pattern.test(name)) return { ...base, kind, size: 1, hittable: true };
  }
  if (FILLER.test(name)) return { ...base, kind: "filler", size: 1, hittable: false };

  const ammo = findAmmo(name, techBase);
  if (ammo) return { ...base, kind: "ammo", size: 1, hittable: true, weapon: ammo.weapon, half: ammo.half };

  const weapon = findWeapon(name, techBase);
  if (weapon) return { ...base, kind: "weapon", size: weapon.slots, hittable: true, weapon };

  const key = equipmentKey(name);
  const tech = explicitTech(name) ?? techBase;
  if (/^(doubleheatsink|doubleheatsinkfreezer)$/.test(key) || /double heat sink/i.test(name)) {
    return { ...base, kind: "heatSink", size: tech === "CL" ? 2 : 3, hittable: true, dissipation: 2 };
  }
  if (/^(heatsink|singleheatsink)$/.test(key)) return { ...base, kind: "heatSink", size: 1, hittable: true, dissipation: 1 };
  if (/^improvedjumpjet$/.test(key)) return { ...base, kind: "jumpJet", size: 2, hittable: true };
  if (/^jumpjet$/.test(key)) return { ...base, kind: "jumpJet", size: 1, hittable: true };
  if (/^case(ii)?$/.test(key)) return { ...base, kind: "case", size: 1, hittable: true };
  if (weaponNames.has(key)) return { ...base, kind: "unknownWeapon", size: 0, hittable: true };
  return { ...base, kind: "equipment", size: 0, hittable: true };
}

// ------------------------------------------------------------------ parser

export function parseMtf(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const unit = {
    chassis: "", clanName: "", model: "", config: "Biped", techBase: "Inner Sphere", mass: 0,
    engine: "", structureType: "", armorType: "", gyro: "Standard Gyro", cockpit: "Standard Cockpit",
    heatSinks: { count: 10, type: "Single" }, walk: 0, jump: 0, role: "",
    armor: {}, weapons: [], slots: {}, quirks: [], warnings: []
  };
  let section = null;
  let weaponsLeft = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("#")) continue;
    if (!line) { section = null; continue; }

    const locationHeader = line.match(/^(Left Arm|Right Arm|Left Torso|Right Torso|Center Torso|Head|Left Leg|Right Leg|Front Left Leg|Front Right Leg|Rear Left Leg|Rear Right Leg|Center Leg):$/i);
    if (locationHeader) {
      const location = MTF_LOCATIONS[locationHeader[1].replace(/\b\w/g, c => c.toUpperCase())];
      section = location ? `slots:${location}` : "slots:unsupported";
      if (location) unit.slots[location] = [];
      continue;
    }
    if (section?.startsWith("slots:")) {
      if (section !== "slots:unsupported") unit.slots[section.slice(6)].push(line);
      continue;
    }
    if (section === "weapons" && weaponsLeft > 0) {
      const match = line.match(/^(?:\d+\s+)?(.+?),\s*(Left Arm|Right Arm|Left Torso|Right Torso|Center Torso|Head|Left Leg|Right Leg)\b/i);
      if (match) {
        unit.weapons.push({ name: match[1].trim(), location: MTF_LOCATIONS[match[2].replace(/\b\w/g, c => c.toUpperCase())] });
        weaponsLeft -= 1;
        continue;
      }
    }

    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    const armorKey = key.match(/^([a-z]+) armor$/);
    if (armorKey && ARMOR_KEYS[armorKey[1].toUpperCase()]) {
      const [location, face] = ARMOR_KEYS[armorKey[1].toUpperCase()];
      unit.armor[location] ??= { front: 0, rear: 0 };
      unit.armor[location][face] = Number.parseInt(value, 10) || 0;
      continue;
    }
    switch (key) {
      case "chassis": unit.chassis = value; break;
      case "clanname": unit.clanName = value; break;
      case "model": unit.model = value; break;
      case "config": unit.config = value; break;
      case "techbase": unit.techBase = value; break;
      case "mass": unit.mass = Number.parseInt(value, 10) || 0; break;
      case "engine": unit.engine = value; break;
      case "structure": unit.structureType = value; break;
      case "armor": unit.armorType = value; break;
      case "gyro": unit.gyro = value; break;
      case "cockpit": unit.cockpit = value; break;
      case "role": unit.role = value; break;
      case "walk mp": unit.walk = Number.parseInt(value, 10) || 0; break;
      case "jump mp": unit.jump = Number.parseInt(value, 10) || 0; break;
      case "quirk": unit.quirks.push(value); break;
      case "heat sinks": {
        const match = value.match(/^(\d+)\s*(.*)$/);
        if (match) unit.heatSinks = { count: Number(match[1]), type: /double/i.test(match[2]) ? "Double" : match[2] || "Single" };
        break;
      }
      case "weapons":
        section = "weapons";
        weaponsLeft = Number.parseInt(value, 10) || 0;
        break;
      default: break;
    }
  }
  return unit;
}

// Tech base used to resolve equipment names without an explicit IS/Clan prefix.
export function defaultTech(techBase) {
  return /clan/i.test(techBase) && !/mixed \(is/i.test(techBase) ? "CL" : "IS";
}

/**
 * Group raw slot names into mounts. Returns per-location slot records
 * ({name, kind, mount, hittable, destroyed, dissipation}) and the mount list.
 */
export function buildMounts(unit) {
  const tech = defaultTech(unit.techBase);
  const weaponCounts = new Map();
  for (const weapon of unit.weapons) {
    const key = `${weapon.location}|${equipmentKey(cleanSlotName(weapon.name).name)}`;
    weaponCounts.set(key, (weaponCounts.get(key) ?? 0) + 1);
  }
  const weaponNames = new Set(unit.weapons.map(weapon => equipmentKey(cleanSlotName(weapon.name).name)));

  const slots = {};
  const mounts = [];
  const partial = [];
  let nextId = 1;
  const newMount = (info, location) => {
    const mount = { id: `m${String(nextId++).padStart(3, "0")}`, ...info, location, slotCount: 0, locations: {} };
    mounts.push(mount);
    return mount;
  };

  for (const [location, rawSlots] of Object.entries(unit.slots)) {
    const classified = rawSlots.map(raw => classifySlot(raw, tech, weaponNames));
    slots[location] = classified.map(info => ({
      name: info.name, kind: info.kind, mount: "", hittable: info.hittable, destroyed: false,
      dissipation: info.dissipation ?? 0
    }));

    let index = 0;
    while (index < classified.length) {
      const info = classified[index];
      if (["empty", "filler"].includes(info.kind) || SYSTEM_KIND.has(info.kind)) { index += 1; continue; }
      // Run of identical consecutive names.
      let run = 1;
      while (index + run < classified.length && classified[index + run].name === info.name
        && classified[index + run].rear === info.rear) run += 1;

      let size = info.size;
      if (!size) {
        // Unknown size: split the run evenly by how many the Weapons list
        // places here, otherwise treat the run as one item.
        const count = weaponCounts.get(`${location}|${equipmentKey(info.name)}`) ?? 1;
        size = Math.max(1, Math.round(run / Math.max(1, count)));
      }
      let used = 0;
      while (used < run) {
        const take = Math.min(size, run - used);
        let mount;
        if (take < size && info.size) {
          // Split across locations: join an earlier partial mount of the same item.
          mount = partial.find(p => p.name === info.name && p.slotCount + take <= p.size) ?? null;
          if (!mount) {
            mount = newMount({ ...info, size }, location);
            partial.push(mount);
          }
        } else {
          mount = newMount({ ...info, size }, location);
        }
        for (let k = 0; k < take; k += 1) slots[location][index + used + k].mount = mount.id;
        mount.slotCount += take;
        mount.locations[location] = (mount.locations[location] ?? 0) + take;
        used += take;
      }
      index += run;
    }
  }
  for (const mount of mounts) {
    // A split item belongs to the location holding most of its slots.
    mount.location = Object.entries(mount.locations).sort((a, b) => b[1] - a[1])[0][0];
    if (mount.slotCount < mount.size && mount.kind === "weapon") {
      mount.warning = `${mount.name} has ${mount.slotCount} of ${mount.size} slots.`;
    }
  }
  return { slots, mounts };
}

const SYSTEM_KIND = new Set(["engine", "gyro", "cockpit", "lifeSupport", "sensors", "shoulder",
  "upperArm", "lowerArm", "hand", "hip", "upperLeg", "lowerLeg", "foot"]);

function weaponItem(mount) {
  const w = mount.weapon;
  const ammoType = w.shotsPerTon ? `${w.tech} ${w.name}` : "";
  return {
    name: mount.rear ? `${w.name} (R)` : w.name,
    type: "weapon",
    system: {
      weaponType: w.type,
      location: mount.location,
      rearMounted: mount.rear,
      damage: w.damage,
      heat: w.heat,
      minRange: w.minRange,
      ammoType,
      ammoPerShot: w.shotsPerTon ? 1 : 0,
      range: { short: w.range[0], medium: w.range[1], long: w.range[2] },
      cluster: w.cluster ?? { size: 0, damagePerMissile: 1, groupSize: 5 },
      streak: Boolean(w.streak),
      toHitModifier: w.toHitModifier ?? 0,
      explosion: w.explosion ?? 0,
      mountId: mount.id,
      notes: [w.tech === "CL" ? "Clan" : "", w.limited ?? ""].filter(Boolean).join(". ")
    }
  };
}

/**
 * Turn MTF text into the data for a 'mech Actor and its embedded Items.
 * Returns { name, system, items, report }.
 */
export function mtfToActorData(text) {
  const unit = parseMtf(text);
  const report = { unsupported: [], unknown: [], limited: [], warnings: [...unit.warnings] };
  if (!/^biped/i.test(unit.config)) {
    throw new Error(`${unit.chassis} ${unit.model}: ${unit.config} 'Mechs are not supported yet (bipeds only).`);
  }
  if (!unit.mass) throw new Error("This does not look like a MegaMek .mtf 'Mech file (no mass).");

  const structure = internalStructure(unit.mass);
  const armor = {};
  for (const location of Object.values(MTF_LOCATIONS)) {
    const values = unit.armor[location] ?? { front: 0, rear: 0 };
    armor[location] = { front: values.front, maxFront: values.front };
    if (["leftTorso", "rightTorso", "centerTorso"].includes(location)) {
      armor[location].rear = values.rear;
      armor[location].maxRear = values.rear;
    }
  }

  const { slots, mounts } = buildMounts(unit);
  const items = [];
  for (const mount of mounts) {
    if (mount.warning) report.warnings.push(mount.warning);
    if (mount.kind === "weapon") {
      items.push(weaponItem(mount));
      if (mount.weapon.limited) report.limited.push(`${mount.weapon.name}: ${mount.weapon.limited}`);
    }
    else if (mount.kind === "ammo") {
      const w = mount.weapon;
      const shots = mount.half ? Math.floor(w.shotsPerTon / 2) : w.shotsPerTon;
      items.push({
        name: `${w.name} Ammo${mount.half ? " (Half)" : ""}`,
        type: "ammo",
        system: {
          ammoType: `${w.tech} ${w.name}`,
          location: mount.location,
          shots, maxShots: shots,
          damagePerShot: w.damagePerShot,
          mountId: mount.id,
          notes: ""
        }
      });
    } else if (mount.kind === "unknownWeapon") {
      report.unsupported.push(mount.name);
      items.push({
        name: mount.name,
        type: "weapon",
        system: {
          weaponType: "other", location: mount.location, rearMounted: mount.rear, damage: 0, heat: 0,
          minRange: 0, ammoType: "", ammoPerShot: 0, range: { short: 0, medium: 0, long: 0 },
          cluster: { size: 0, damagePerMissile: 1, groupSize: 5 }, streak: false, toHitModifier: 0,
          mountId: mount.id, notes: "Not in the weapon table yet: enter its statistics by hand."
        }
      });
    } else if (mount.kind === "equipment" || mount.kind === "case") {
      if (mount.kind === "equipment" && !/ammo/i.test(mount.name)) report.unknown.push(mount.name);
      else if (/ammo/i.test(mount.name)) report.unsupported.push(mount.name);
      items.push({
        name: mount.name,
        type: "equipment",
        system: { location: mount.location, slots: mount.slotCount, mountId: mount.id, notes: "" }
      });
    }
  }

  // Engine heat sinks are not in the slot table; those can't be hit.
  const double = unit.heatSinks.type === "Double";
  const walk = unit.walk;
  return {
    name: (unit.clanName ? `${unit.clanName} (${unit.chassis}) ${unit.model}` : `${unit.chassis} ${unit.model}`).trim(),
    system: {
      mech: {
        chassis: unit.chassis, variant: unit.model, tonnage: unit.mass, role: unit.role,
        techBase: unit.techBase, engine: unit.engine, gyro: unit.gyro, cockpit: unit.cockpit,
        structureType: unit.structureType, armorType: unit.armorType
      },
      movement: { walk, run: Math.ceil(walk * 1.5), jump: unit.jump },
      heat: { sinks: unit.heatSinks.count * (double ? 2 : 1), sinkCount: unit.heatSinks.count, doubleSinks: double },
      armor,
      structure: Object.fromEntries(Object.entries(structure).map(([k, v]) => [k, { value: v, max: v }])),
      slots
    },
    items,
    unit: { chassis: unit.chassis, clanName: unit.clanName, model: unit.model, tonnage: unit.mass },
    report: {
      ...report,
      unsupported: [...new Set(report.unsupported)],
      unknown: [...new Set(report.unknown)],
      limited: [...new Set(report.limited)]
    }
  };
}
