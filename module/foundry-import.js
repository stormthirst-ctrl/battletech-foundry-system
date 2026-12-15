// Foundry side of MegaMek .mtf import: dialog, Actor creation and re-import.
import { mtfToActorData } from "./mtf.js";
import { SPRITE_PATH, spritePath, tokenSpritePath } from "./sprites.js";

let spriteIndex = null;
async function sprites() {
  if (spriteIndex) return spriteIndex;
  try {
    const response = await fetch(`${SPRITE_PATH}/mekset.json`);
    spriteIndex = response.ok ? await response.json() : {};
  } catch (error) {
    console.warn("BMFS | Could not load the 'Mech sprite index", error);
    spriteIndex = {};
  }
  return spriteIndex;
}

function tokenData(name, img) {
  return { name, width: 1, height: 1, texture: { src: img, fit: "contain" } };
}

const escape = value => foundry.utils.escapeHTML(String(value ?? ""));

function freshTurnState() {
  return {
    heat: { current: 0, weapons: 0, other: 0, overflow: 0, shutdown: false },
    status: { prone: false, destroyed: false },
    crits: { head: 0, centerTorso: 0, leftTorso: 0, rightTorso: 0, leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 }
  };
}

function systemFromImport(data) {
  return foundry.utils.mergeObject(freshTurnState(), data.system, { inplace: false });
}

function reportLines(name, report) {
  const lines = [];
  if (report.unsupported.length) {
    lines.push(`<li>Weapons without statistics yet (enter by hand): ${report.unsupported.map(escape).join(", ")}</li>`);
  }
  for (const note of report.limited ?? []) lines.push(`<li>Simplified: ${escape(note)}</li>`);
  if (report.unknown.length) {
    lines.push(`<li>Equipment with no automatic effect: ${report.unknown.map(escape).join(", ")}</li>`);
  }
  for (const warning of report.warnings) lines.push(`<li>${escape(warning)}</li>`);
  return lines.length ? `<p><strong>${escape(name)}</strong></p><ul>${lines.join("")}</ul>` : "";
}

/** Create a new 'Mech Actor from .mtf text. */
export async function createMechFromMtf(text, { folder = null } = {}) {
  const data = mtfToActorData(text);
  const index = await sprites();
  const img = spritePath(index, data.unit);
  const actor = await Actor.create({
    name: data.name,
    type: "mech",
    img,
    prototypeToken: tokenData(data.name, tokenSpritePath(index, data.unit)),
    folder,
    system: systemFromImport(data),
    items: data.items
  });
  return { actor, data };
}

/** Replace an existing 'Mech's construction and equipment, keeping its pilot. */
export async function reimportMech(actor, text) {
  const data = mtfToActorData(text);
  const equipment = actor.items.filter(item => ["weapon", "ammo", "equipment"].includes(item.type)).map(item => item.id);
  if (equipment.length) await actor.deleteEmbeddedDocuments("Item", equipment);
  const system = systemFromImport(data);
  // Give the 'Mech its sprite unless someone has chosen their own art.
  const defaultArt = !actor.img || actor.img === CONST.DEFAULT_TOKEN || actor.img.startsWith(SPRITE_PATH);
  if (defaultArt) {
    const index = await sprites();
    const img = spritePath(index, data.unit);
    await actor.update({ img, prototypeToken: tokenData(actor.prototypeToken?.name ?? actor.name, tokenSpritePath(index, data.unit)) });
  }
  system.movement = { ...system.movement, mode: "stand", hexesMoved: 0, mpSpent: 0, attackerModifier: 0, targetModifier: 0, heatGenerated: 0 };
  await actor.update({ system });
  await actor.createEmbeddedDocuments("Item", data.items);
  return { actor, data };
}

function dialogContent(actor) {
  return `<div class="bmfs-import-dialog">
    <p>${actor
      ? `Replace <strong>${escape(actor.name)}</strong>'s construction, armour, weapons and equipment from a MegaMek <code>.mtf</code> file. The pilot is kept; damage and heat are reset.`
      : "Create BattleMechs from MegaMek <code>.mtf</code> files. Choose one or more files, or paste the text of one."}</p>
    <label>Files <input type="file" name="files" accept=".mtf,text/plain" ${actor ? "" : "multiple"}></label>
    <label>Or paste .mtf text <textarea name="text" rows="8" placeholder="chassis:...&#10;model:..."></textarea></label>
    <p class="hint">Unit files ship with MegaMek (data/mekfiles). Bipeds are supported; quads, tripods and LAMs are not yet.</p>
  </div>`;
}

async function readTexts(form) {
  const texts = [];
  for (const file of form.querySelector('input[name="files"]')?.files ?? []) {
    texts.push({ name: file.name, text: await file.text() });
  }
  const pasted = form.querySelector('textarea[name="text"]')?.value?.trim();
  if (pasted) texts.push({ name: "pasted text", text: pasted });
  return texts;
}

/** Show the import dialog. With an actor, re-imports that actor. */
export async function showImportDialog(actor = null) {
  const texts = await foundry.applications.api.DialogV2.wait({
    window: { title: actor ? `Import .mtf into ${actor.name}` : "Import BattleMechs from MegaMek .mtf" },
    position: { width: 520 },
    content: dialogContent(actor),
    buttons: [
      {
        action: "import",
        label: "Import",
        icon: "fa-solid fa-file-import",
        default: true,
        callback: (event, button) => readTexts(button.form)
      },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }
    ],
    rejectClose: false
  });
  if (!Array.isArray(texts) || !texts.length) return;

  const created = [];
  const reports = [];
  const failures = [];
  for (const { name, text } of texts) {
    try {
      const result = actor ? await reimportMech(actor, text) : await createMechFromMtf(text);
      created.push(result.actor);
      const report = reportLines(result.data.name, result.data.report);
      if (report) reports.push(report);
    } catch (error) {
      console.error(`BMFS | Import of ${name} failed`, error);
      failures.push(`<li>${escape(name)}: ${escape(error.message)}</li>`);
    }
  }

  ui.notifications.info(`Imported ${created.length} BattleMech${created.length === 1 ? "" : "s"}.`);
  if (reports.length || failures.length) {
    await ChatMessage.create({
      whisper: [game.user.id],
      content: `<section class="bmfs-chat-card"><h3>MTF import</h3>${reports.join("")}
        ${failures.length ? `<p><strong>Not imported</strong></p><ul>${failures.join("")}</ul>` : ""}</section>`
    });
  }
  if (created.length === 1 && !actor) created[0].sheet.render({ force: true });
}

export function registerImportHooks() {
  Hooks.on("renderActorDirectory", (app, html) => {
    if (!game.user.can("ACTOR_CREATE")) return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const header = root?.querySelector(".directory-header .header-actions") ?? root?.querySelector(".directory-header");
    if (!header || header.querySelector(".bmfs-import-mtf")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bmfs-import-mtf";
    button.innerHTML = `<i class="fa-solid fa-file-import"></i> Import 'Mech (.mtf)`;
    button.addEventListener("click", event => {
      event.preventDefault();
      void showImportDialog().catch(error => ui.notifications.error(`Import failed: ${error.message}`));
    });
    header.append(button);
  });
}
