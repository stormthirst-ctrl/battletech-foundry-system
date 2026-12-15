# MegaMek unit data

`meks/` holds the BattleMech unit files (`.mtf`) from the MegaMek project's data repository,
<https://github.com/MegaMek/mm-data> (`data/mekfiles/meks`), copied on 2026-12-15.

The **BattleMechs (MegaMek)** compendium in `packs/battlemechs` is generated from these files by
`tools/build-mech-pack.mjs` (`npm run build:packs`).

## Licence

MegaMek Data © The MegaMek Team, licensed under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (full text in `LICENSE`).
The same licence covers the compendium built from it: non-commercial use only, credit MegaMek,
and share any adaptations under the same terms.

This licence applies to `data/megamek/` and `packs/battlemechs/` only, not to the system's code.

MechWarrior, BattleMech, 'Mech and AeroTech are registered trademarks of The Topps Company, Inc.
Catalyst Game Labs is a trademark of InMediaRes Productions, LLC. This is an unofficial,
non-commercial fan project and is not endorsed by either company.

## Updating

Replace the contents of `meks/` with a newer copy from mm-data, close Foundry, then run
`npm install` (once) and `npm run build:packs`. Compendium IDs come from each file's path,
so existing links keep working.
