# BattleMech Foundry System (fork) — Classic BattleTech for Foundry VTT 14

A fork of [Indocus-420/battlemechbots](https://github.com/Indocus-420/battlemechbots) 0.3.3-alpha.0 that adds
the Classic BattleTech combat sequence on top of its movement and terrain work.

> **Licence:** the upstream repository has no licence file, so its code is "all rights reserved" by default.
> This fork is for personal use until the original author grants a licence. The MegaMek unit data and the
> compendium built from it are CC BY-NC-SA 4.0 (see `data/megamek/README.md`).

## Install

Copy the `battletech-foundry-system` folder to `Data/systems/battletech-foundry-system/` (so that
`system.json` is directly inside it), restart Foundry, and create a world with **BattleMech Foundry System**.
New scenes default to a hex-column grid, like BattleTech map sheets.

## Getting 'Mechs in

The system ships a **BattleMechs (MegaMek)** compendium (in the *BattleTech* compendium folder) with 4,104
ready-made biped 'Mechs, sorted into folders by source book (TRO 3039, TRO 3050 Upgrade, and so on). Players can
browse it and drag 'Mechs onto the canvas or into the Actors sidebar if their role may create actors. It is built
from MegaMek's unit files; see `data/megamek/README.md` for the licence (CC BY-NC-SA 4.0) and how to rebuild it.
Quads, tripods, LAMs, QuadVees and super-heavy 'Mechs are not included yet. Each 'Mech uses MegaMek's top-down
sprite as its token (see `assets/mechs/README.md`); tint tokens to show which side they are on.

### Importing your own files


Press **Import 'Mech (.mtf)** at the top of the Actors sidebar and choose one or more MegaMek `.mtf` files (they
ship with MegaMek in `data/mekfiles/meks/`), or paste one file's text. Each becomes a BattleMech with its armour,
internal structure, movement, heat sinks, weapons, ammunition, equipment and full critical slot table. A 'Mech
sheet's **Import .mtf** button rebuilds that 'Mech from a file, keeping its pilot. A whispered chat card lists
anything that imported with simplified rules or no automatic effect.

The system bundles weapon statistics only (generated from MegaMek's weapon definitions by
`tools/generate-weapon-data.py`). It does not bundle any unit files.

## Playing a turn

1. **Movement:** choose Walking, Running or Jumping on the 'Mech sheet, then drag the token. Terrain Regions,
   MP, movement modifiers and movement heat are recorded automatically. Rotate the token to set its facing
   (the nearest 60°).
2. **Weapon attacks:** target one enemy token (T), then press the crosshairs on a weapon. The dialog works out
   range, minimum range, attack direction from the target's facing, attacker and target movement, heat, prone
   and immobile targets, and woods in the target hex and along the line (from terrain Regions). You can change
   any of these and add partial cover, secondary target or other modifiers. Heat and ammunition are spent,
   then the chat card shows the attack roll, cluster roll and hit locations.
3. **Damage:** the GM or the target's owner presses **Apply damage** on the card, or turn on **Apply weapon damage
   automatically** in the system settings. Armour (front or rear), internal
   structure, transfer inward, destroyed locations (a side torso takes its arm), Through-Armour Criticals,
   critical determination rolls, blown-off limbs, head hits, pilot consciousness rolls and 'Mech destruction
   are all handled.
4. **End Phase:** when the GM advances the combat round (or someone presses **End Phase** on a sheet), each 'Mech
   adds its movement, weapon and other heat, dissipates with its heat sinks, and rolls for shutdown or restart,
   ammunition explosions (the bin doing most damage) and pilot recovery. Movement and fired weapons are then
   cleared. Heat effects on movement and to-hit apply automatically next turn. You can turn off the automatic
   End Phase in the system settings.

## 0.10.1-alpha.0 — Turn order for weapon fire

- New game setting **Only fire on the 'Mech's turn** (off by default). While a combat is running, a 'Mech's
  weapons only fire on its turn in the combat tracker; on other turns they're greyed out on the sheet and HUD.
- Players are stopped with a message. The GM is asked "Fire anyway?" instead, for fixing mistakes or house rules.
- A 'Mech that isn't in the combat can't fire while it runs. Outside combat (or before it starts) weapons fire as normal.

## 0.10.0-alpha.0 — Weapon sounds

- Every attack plays its weapon's sound for all players: lasers (small, medium, large and pulse), PPC,
  light and heavy autocannons (Ultra fires twice, Rotary six times), Gauss, SRM and LRM salvos,
  machine guns and flamers. TAG, Narc, Arrow IV and AMS borrow the nearest sound.
- Each hit lands with an impact explosion, smaller than a destroyed 'Mech and sized by the damage
  (under 5, 5 to 9, 10 and up). Cluster hits land one after another; misses make no impact.
- With Dice So Nice, the impacts wait until the dice land, so they don't give the result away.
- New per-player setting **Weapon sound volume** (0 turns them off).
- Sounds are original and generated by `tools/build-sounds.py`.

## 0.9.2-alpha.0

- Fixed "Damage could not be applied automatically: This Roll contains terms that cannot be synchronously
  evaluated". Critical slot dice are now rolled like every other roll, so they work with manual or physical
  dice entry and dice modules.

## 0.9.1-alpha.0 — Screen shake and earthquakes

- A destroyed 'Mech now shakes everyone's view as it explodes; heavier 'Mechs shake harder.
- **Earthquakes** (GM): shake every player on the current scene, with a rumbling sound.
  Make a script macro with either of these:
  - `game.bmfs.earthquakeDialog()` asks for Tremor / Earthquake / Cataclysm, the length and whether to play the rumble.
  - `game.bmfs.earthquake({ duration: 6000, strength: 25, sound: true })` shakes straight away (all options are optional;
    strength is in pixels, 1 to 60; `frequency`, `fadeInDuration`, `fadeOutDuration` and `rotation` work as in Sequencer).
- Uses Sequencer's canvas shake when Sequencer is active, and a built-in shake when it isn't.
- New per-player setting **Screen shake**, for anyone who finds it uncomfortable. The rumble uses the **Explosion volume** setting.

## 0.9.0-alpha.0 — Destruction effects

- When a 'Mech is destroyed, every connected player sees an explosion over its token
  (flash, shockwave, fireballs, sparks, debris, then drifting smoke) and hears an explosion.
- The token is then marked defeated (Foundry's dead overlay), so the wreck stays obvious.
- Settings: **'Mech destruction effects** (world, on by default) and **Explosion volume** (per player; 0 mutes it).
- Replay it on the selected tokens from the console or a macro: `game.bmfs.explode()`.
- The art and sound are original and generated by `tools/build-fx.py`.

## 0.8.2-alpha.0

- Combat HUD polish: icons sit inside their buttons, the portrait's Armor / IS / Hits figures no longer wrap, and the
  browser console logs "BMFS | Registering the BattleTech Argon Combat HUD" when the HUD loads.
- Checked against Argon CORE 6.0.8's own component classes and templates.

## 0.8.1-alpha.0

- Argon CORE no longer shows "System specific module not installed or not active": the BattleTech HUD is built
  into the system, so its check for a separate `enhancedcombathud-battletech-foundry-system` module is skipped.

## 0.8.0-alpha.0 — Argon Combat HUD

Install and enable **Argon - Combat HUD (CORE)** (`enhancedcombathud`) and the system adds a BattleTech HUD to it;
no separate adaptation module is needed. Toggle it with the crossed swords in the Token Controls or Shift + A.

- **Portrait:** 'Mech sprite, tonnage, Gunnery/Piloting, heat (coloured by danger), total armour and internal
  structure, pilot hits, and shut-down/prone/unconscious status.
- **Movement:** Stand Still / Walk / Run / Jump buttons with current MP after heat and leg damage, the to-hit and
  heat cost in their tooltips, and Argon's MP bar for the chosen mode.
- **Weapons:** one button per weapon, in record-sheet order, with shots left from its ammunition bins. Target a
  token (or use Argon's target picker) and click to fire; right-click opens the weapon. Fired weapons change
  colour, and weapons that can't fire are greyed out with the reason in their tooltip.
- **Heat:** an End Phase button whose tooltip forecasts the heat level and its to-hit and MP effects.
- **Pass Turn** from Argon, and a **Damage** drawer listing armour and structure by location and critical damage.

## 0.7.2-alpha.0 — Automatic damage option

- New world setting **Apply weapon damage automatically** (Game Settings → Configure Settings → System Settings).
  When on, hits go onto the target as soon as the attack card is posted. The active GM's client applies them, so
  players can damage 'Mechs they don't own; with no GM connected, the attacker's client applies damage only to
  'Mechs it owns and otherwise leaves the **Apply damage** button. Each card is applied once.

## 0.7.1-alpha.0 — Token facing fix

- 'Mech token art now faces down, the way Foundry expects token art to face, so Foundry's automatic token
  rotation turns 'Mechs to face the way they move instead of walking backwards. Portraits stay upright.
- Facing for attack direction follows the same convention (rotation 0 = facing south).
- On first load, the GM's client updates existing 'Mechs and placed tokens to the new art and turns placed tokens
  round so they keep their facing.

## 0.7.0-alpha.0 — Record-sheet layout

- The 'Mech sheet is laid out like a Classic BattleTech record sheet (an original design, not the printed art):
  'Mech data and weapons inventory with Fire buttons, an armour diagram and rear-torso panel with one circle per
  point, an internal structure diagram, the critical hit table in record-sheet order (1-3 / 4-6 halves, multi-slot
  items bracketed), MechWarrior hit boxes with consciousness numbers, and a 0-30 heat scale with its effects.
- Click a circle to mark damage (or a marked one to repair), a heat row to set the heat level, a hit box to set
  pilot hits, and a critical slot to mark it destroyed.
- Movement and turn controls moved to a **Turn** tab; numeric editing, maximum armour and item management to
  **Configure**.

## 0.6.1-alpha.0 — 'Mech art

- Every 'Mech gets MegaMek's top-down sprite as its portrait and token, matched the way MegaMek does it (exact
  variant, then chassis, then a weight-class default). 4,075 of the 4,104 compendium 'Mechs have their own art.
- Imported `.mtf` files get sprites too; re-importing keeps any art you chose yourself.
- Sprites are greyscale: set a token's **Tint Color** to colour each side.
- `tools/build-mech-sprites.py` regenerates `assets/mechs/` from MegaMek's images.

## 0.6.0-alpha.0 — BattleMechs compendium

- New **BattleMechs (MegaMek)** compendium: 4,104 biped 'Mechs from MegaMek's data, in 213 source-book folders,
  visible to players.
- MegaMek's unit files are included under `data/megamek/` with their CC BY-NC-SA 4.0 licence.
- `npm run build:packs` (`tools/build-mech-pack.mjs`) regenerates the compendium with stable IDs.

## 0.5.0-alpha.0 — Phase 4: MTF import and critical slots

- MegaMek `.mtf` import for biped 'Mechs (Inner Sphere, Clan, OmniMechs), from the Actors sidebar or a 'Mech sheet.
  Checked against 748 of MegaMek's 3039 and 3050 units.
- 114 weapons with statistics taken from MegaMek, including pulse laser −2, Streak and heavy laser modifiers,
  ammunition per ton, and Gauss explosions. Rocket launchers, ATMs, MMLs, HAGs, plasma weapons, AMS, Narc, TAG and
  Arrow IV import with simplified rules and a note saying what to do by hand.
- Critical hits now roll the slot (upper/lower half, re-rolling empty, armour, structure and destroyed slots) and
  apply the result:
  - Weapons and equipment are destroyed. Ammunition explodes for its remaining shots. Gauss rifles explode.
  - CASE keeps an explosion in its location. Every explosion gives the MechWarrior 2 hits.
  - Engine: +5 heat per hit; 3 hits destroy the 'Mech. Losing an XL engine's side torso counts too.
  - Gyro hits; a destroyed gyro makes the 'Mech fall. Sensors: +2 to-hit, and no attacks after 2 hits.
  - Cockpit kills the MechWarrior. Life support: pilot damage at heat 15+.
  - Arm actuators add to-hit for that arm's weapons. Hips and leg actuators cost MP; a destroyed leg leaves 1 MP.
  - Heat sinks lose dissipation; jump jets lose Jumping MP.
- The 'Mech sheet shows the slot table (click a slot to mark it destroyed or repaired) and a summary of critical
  damage. Destroyed weapons cannot fire.
- Streak launchers hit with every missile, or don't fire at all (no heat or ammo) when they miss.
- Clan names are used for Clan 'Mechs, e.g. "Timber Wolf (Mad Cat) Prime".

## 0.4.0-alpha.0 — Phase 3: combat

- New pure rules module `module/combat.js`, unit-tested and checked against MegaMek: hit location table (front,
  left, right, rear), attack direction arcs, range brackets, minimum range, to-hit modifiers, Cluster Hits Table,
  damage transfer, critical determination, consciousness table and the heat scale.
- `module/foundry-combat.js`: attack dialog, chat cards with **Apply damage**, End Phase.
- Weapons gain location (select), rear-mounted, minimum range, ammo type, cluster settings and a fired-this-turn
  flag. Ammo bins gain damage per shot for explosions. 'Mechs gain pilot consciousness, weapon and other heat for
  the turn, and per-location critical counts.
- **Change in how heat works:** heat generated during a turn is now held separately and added in the End Phase,
  so the heat level used for to-hit and movement is the one from the previous End Phase. Migration (schema 4)
  takes pending movement heat back out of existing 'Mechs' heat level.
- Heat now reduces Walking MP (Running recalculated) when you move.
- New scenes default to a hex-column grid (`grid.type` 4); 0.3.x defaulted to square.
- `game.bmfs.endTurnAll()` runs the End Phase for every 'Mech on the scene.

### Not yet implemented

- Quads, tripods and LAMs (import refuses them for now).
- Physical attacks, Piloting Skill Rolls and falling, firing arcs and torso twist, line of sight by elevation,
  Ultra/rotary autocannon rate of fire, LB-X cluster ammunition, Artemis, targeting computers, MASC and TSM.

---

## Upstream history

Target: Foundry Virtual Tabletop 14.364.

This build uses:

- `documentTypes` in `system.json`
- `foundry.abstract.TypeDataModel`
- `CONFIG.Actor.dataModels` and `CONFIG.Item.dataModels`
- `ActorSheetV2` and `ItemSheetV2`
- `HandlebarsApplicationMixin`
- V14 sheet registration through Foundry document collections

There is no `template.json`.

## Install

Extract the `battletech-foundry-system` folder into your Foundry user-data `Data/systems` directory. The final path must be:

`Data/systems/battletech-foundry-system/system.json`

Restart Foundry completely, create a new world, and select **BattleMech Foundry System**.

## Phase 0 test

1. Create a `mech` Actor.
2. Open its sheet.
3. Change chassis, pilot, movement, heat, armor, and structure values.
4. Close and reopen the sheet to verify persistence.
5. Create a `weapon` Item.
6. Drag it onto the mech.
7. Click **Test 2D6 Roll**.
8. Run `game.bmfs.runDiagnostics()` in the F12 console.


## 0.1.5 persistence fix

- The ApplicationV2 sheet itself is now the top-level `form`.
- Removed nested `<form>` elements from Handlebars templates.
- Added explicit V14 form submission handlers for Actor and Item sheets.
- Added a visible **Save Changes** button while retaining submit-on-change behavior.


## 0.1.6-alpha.0
- Fixed Foundry V14 ApplicationV2 template-part rendering by ensuring each sheet template renders exactly one root HTML element.

## Alpha 0.1.7 embedded-item fix

- Displays embedded weapons, equipment, and ammunition in separate sheet sections.
- Adds Edit and Remove controls for every embedded Item.
- Multiple copies of the same weapon are allowed intentionally because each represents a separately installed weapon.

## 0.1.10-alpha.0

Fixed embedded Item Edit and Remove controls by binding V14 DOM listeners after each sheet render. Removal now asks for confirmation.


## 0.1.10-alpha.0
Fixed embedded Item Edit and Remove actions by resolving `data-item-id` directly inside each Foundry V14 action handler.

## 0.1.11-alpha.0

- Restored Foundry V14's native `submitOnChange` form lifecycle.
- Removed custom autosave listeners that duplicated the framework lifecycle.
- Added one-time schema migration and joint validation for armor and structure.
- Added joint validation for ammunition capacity and ordered weapon ranges.
- Updated sheet registration to `DocumentSheetConfig.registerSheet`.
- Corrected UTF-8 display characters and the root sheet-form CSS selector.

## Phase 1 - 0.2.0-alpha.0

- Implements Standing Still, Walking, Running, and Jumping movement modes from the A Game of Armored Combat rulebook.
- Tracks hexes moved separately from MP spent so facing and terrain costs can be added cleanly.
- Validates movement against the selected mode's available MP.
- Derives attacker movement modifiers: 0 / +1 / +2 / +3.
- Derives target movement modifiers from hexes travelled, including the additional +1 for jumping.
- Applies movement heat: 0 standing, 1 walking, 2 running, and at least 3 when jumping.
- Makes movement heat application idempotent when a movement plan is corrected and reapplied.
- Adds prone, shut-down, and destroyed state controls and blocks illegal normal movement.
- Posts a movement summary to chat for testing and turn bookkeeping.
- Terrain costs, standing attempts, and direct token-path enforcement are intentionally reserved for the next movement builds.

### 0.2.1-alpha.0 correction

- Applies movement from the live sheet fields in one atomic update, preventing MP Spent from being overwritten by a second form submission.

### 0.2.2-alpha.0 correction

- Preserves applied movement modifiers and movement heat during Foundry's submit-on-change saves, so switching movement modes correctly replaces the previous movement heat instead of leaving orphaned heat behind.

## Phase 2 - 0.3.0-alpha.0

- Adds a terrain-path summary to the BattleMech sheet for rough, woods, rubble, water depth, level changes, and facing changes.
- Applies the A Game of Armored Combat Movement Costs Table: every entered hex costs 1 MP, with terrain, level, and facing costs added for walking and running.
- Ignores terrain, level, and facing costs while jumping, as required by the jumping rules.
- Prevents running into Depth 1 or deeper water.
- Flags each rubble or water entry that requires a Piloting Skill Roll and reports its rulebook modifier in chat.
- Migrates existing actors to schema version 3 without changing their current movement or heat values.
- This first Phase 2 increment uses an explicit path summary because painted scene backgrounds do not contain machine-readable terrain. Foundry Region integration and direct token-path enforcement remain later Phase 2 work.

### 0.3.1-alpha.0 Region and token-path automation

- Adds GM-only Region toolbar presets for rough, light woods, heavy woods, rubble, and water depths 1, 2, and 3+.
- Stores the selected terrain type on the Region and gives it a matching overlay color.
- Reads every entered token hex against tagged Regions and automatically accumulates terrain and elevation costs.
- Uses the most costly applicable terrain when Regions overlap, with a deterministic priority for equal costs.
- Adds Walking, Running, and Jumping token movement actions and prevents changing mode after movement starts.
- Rejects movement beyond the BattleMech's MP allowance, running through water, ground elevation changes over two levels per hex, and movement by prone, shut-down, or destroyed BattleMechs.
- Updates movement totals, modifiers, heat, and Piloting Skill Roll reminders after each accepted token move.
- Clearing movement from the sheet also clears the active token's Foundry movement history.
- Facing changes remain a manual path entry in this increment; native ruler cost previews and automatic facing calculation are later Phase 2 work.

### 0.3.2-alpha.0 startup correction

- Preserves Foundry V14's built-in movement-action descriptors instead of replacing the complete registry.
- Keeps Walking as the base configurable Region movement action and derives Running from it while Jumping ignores Region cost.
- Prevents the `ModifyMovementCostRegionBehaviorType.defineSchema` localization failure that stopped 0.3.1 during game initialization.

### 0.3.3-alpha.0 measured token-path correction

- Combines Foundry's completed (`passed`) and remaining (`pending`) movement sections instead of reading only the remaining section after a drag completes.
- Prevents zero-space token adjustments from generating movement heat or chat records.
- Uses the Walking, Running, or Jumping mode selected on the BattleMech sheet for direct token movement.
- Leaves Foundry's native token movement-action registry completely unchanged.
