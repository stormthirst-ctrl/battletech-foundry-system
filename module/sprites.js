// Pick a MegaMek sprite for a 'Mech, the way MegaMek's mekset lookup does:
// exact "Chassis Model" first, then the chassis, then a default by weight class.
// Clan 'Mechs are listed as "Chassis (Clan name)" in MegaMek's index.

export const SPRITE_PATH = "systems/battletech-foundry-system/assets/mechs";

export function defaultSprite(tonnage = 50) {
  const tons = Number(tonnage) || 50;
  if (tons > 100) return "default_super_heavy.webp";
  if (tons >= 80) return "default_assault.webp";
  if (tons >= 60) return "default_heavy.webp";
  if (tons >= 40) return "default_medium.webp";
  if (tons >= 20) return "default_light.webp";
  return "default_ultra_light.webp";
}

export function spriteFile(index, { chassis = "", clanName = "", model = "", tonnage = 50 } = {}) {
  const names = [
    clanName && `${chassis} (${clanName})`,
    clanName && `${clanName} (${chassis})`,
    chassis,
    clanName
  ].filter(Boolean);
  for (const name of names) {
    const file = index?.exact?.[`${name} ${model}`.trim().toLowerCase()];
    if (file) return file;
  }
  for (const name of names) {
    const file = index?.chassis?.[name.toLowerCase()];
    if (file) return file;
  }
  return defaultSprite(tonnage);
}

// Upright sprite for portraits.
export function spritePath(index, unit) {
  return `${SPRITE_PATH}/${spriteFile(index, unit)}`;
}

// Token sprite, facing down as Foundry token art does at rotation 0.
export function tokenSpritePath(index, unit) {
  return `${SPRITE_PATH}/tokens/${spriteFile(index, unit)}`;
}
