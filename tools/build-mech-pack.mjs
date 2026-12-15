#!/usr/bin/env node
// Build the "BattleMechs (MegaMek)" compendium from the .mtf files in
// data/megamek/meks, using the same importer as the in-game Import button.
//
//   npm install            (once, for @foundryvtt/foundryvtt-cli)
//   npm run build:packs
//
// IDs are derived from each file's path, so rebuilding keeps them stable and
// links to compendium entries keep working. Close Foundry before rebuilding.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { mtfToActorData } from "../module/mtf.js";
import { spritePath, tokenSpritePath } from "../module/sprites.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "data", "megamek", "meks");
const PACK = path.join(ROOT, "packs", "battlemechs");
const SYSTEM = JSON.parse(fs.readFileSync(path.join(ROOT, "system.json"), "utf8"));
const SPRITES = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "mechs", "mekset.json"), "utf8"));
const STAMP = Date.UTC(2026, 11, 15);
const STATS = {
  coreVersion: SYSTEM.compatibility.verified,
  systemId: SYSTEM.id,
  systemVersion: SYSTEM.version,
  createdTime: STAMP,
  modifiedTime: STAMP,
  lastModifiedBy: null
};

const FOLDER_NAMES = {
  "3025": "TRO 3025 (Revised)", "3039u": "TRO 3039", "3050U": "TRO 3050 Upgrade", "3055U": "TRO 3055 Upgrade",
  "3058Uu": "TRO 3058 Upgrade", "3060u": "TRO 3060", "3067": "TRO 3067", "3075": "TRO 3075", "3085u": "TRO 3085",
  "3145": "TRO 3145", "3150": "TRO 3150", "ilClan": "TRO ilClan"
};

function id(seed) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.createHash("sha256").update(seed).digest();
  return Array.from(bytes.subarray(0, 16), b => alphabet[b % alphabet.length]).join("");
}

function systemData(data) {
  return {
    ...data.system,
    pilot: { name: "", gunnery: 4, piloting: 5, hits: 0, conscious: true },
    heat: { current: 0, weapons: 0, other: 0, overflow: 0, shutdown: false, ...data.system.heat },
    status: { prone: false, destroyed: false },
    crits: { head: 0, centerTorso: 0, leftTorso: 0, rightTorso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 }
  };
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(entry => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.toLowerCase().endsWith(".mtf") ? [full] : [];
    });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bmfs-pack-"));
const folders = new Map();
const write = doc => fs.writeFileSync(path.join(tmp, `${doc._key.replace(/[!.]/g, "_")}.json`), JSON.stringify(doc));

function folderFor(relativeDir) {
  if (!relativeDir || relativeDir === ".") return null;
  if (folders.has(relativeDir)) return folders.get(relativeDir);
  const parent = folderFor(path.dirname(relativeDir));
  const base = path.basename(relativeDir);
  const folderId = id(`folder:${relativeDir}`);
  folders.set(relativeDir, folderId);
  write({
    _id: folderId,
    _key: `!folders!${folderId}`,
    name: FOLDER_NAMES[base] ?? base,
    type: "Actor",
    folder: parent,
    description: "",
    sorting: "a",
    sort: 0,
    color: null,
    flags: {},
    _stats: STATS
  });
  return folderId;
}

let built = 0;
const skipped = [];
for (const file of walk(SOURCE)) {
  const relative = path.relative(SOURCE, file);
  let data;
  try {
    data = mtfToActorData(fs.readFileSync(file, "utf8"));
  } catch (error) {
    skipped.push(`${relative}: ${error.message}`);
    continue;
  }
  const actorId = id(`actor:${relative}`);
  const img = spritePath(SPRITES, data.unit);
  const tokenImg = tokenSpritePath(SPRITES, data.unit);
  const items = data.items.map((item, index) => {
    const itemId = id(`item:${relative}:${index}`);
    return {
      _id: itemId,
      _key: `!actors.items!${actorId}.${itemId}`,
      name: item.name,
      type: item.type,
      img: "icons/svg/item-bag.svg",
      system: item.system,
      effects: [],
      folder: null,
      sort: index * 100,
      ownership: { default: 0 },
      flags: {},
      _stats: STATS
    };
  });
  write({
    _id: actorId,
    _key: `!actors!${actorId}`,
    name: data.name,
    type: "mech",
    img,
    system: systemData(data),
    items,
    effects: [],
    folder: folderFor(path.dirname(relative)),
    sort: 0,
    ownership: { default: 0 },
    prototypeToken: {
      name: data.name,
      actorLink: false,
      disposition: 0,
      width: 1,
      height: 1,
      texture: { src: tokenImg, fit: "contain", scaleX: 1, scaleY: 1 }
    },
    flags: { [SYSTEM.id]: { source: `MegaMek mm-data: ${relative}` } },
    _stats: STATS
  });
  built += 1;
}

fs.rmSync(PACK, { recursive: true, force: true });
await compilePack(tmp, PACK);
fs.rmSync(tmp, { recursive: true, force: true });
for (const extra of ["LOCK", "LOG", "LOG.old"]) fs.rmSync(path.join(PACK, extra), { force: true });

console.log(`Packed ${built} BattleMechs in ${folders.size} folders into ${path.relative(ROOT, PACK)}.`);
if (skipped.length) console.log(`Skipped ${skipped.length}:\n  ${skipped.join("\n  ")}`);
