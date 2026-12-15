#!/usr/bin/env python3
"""Generate module/weapon-data.js from MegaMek weapon class files.

Usage: python3 tools/generate-weapon-data.py WEAPON_DIR [EXTRA_DIR]
WEAPON_DIR holds the standard weapon classes, EXTRA_DIR the classes listed in EXTRA.
Fetch the files from https://github.com/MegaMek/megamek (megamek/src/megamek/common/weapons/).
"""
import glob, json, os, re, sys

RANGES = {"LRMWeapon": (7, 14, 21), "SRMWeapon": (3, 6, 9)}
SHOTS_PER_TON = {"AC2": 45, "AC5": 20, "AC10": 10, "AC20": 5, "LAC2": 45, "LAC5": 20,
    "LB2XAC": 45, "LB5XAC": 20, "LB10XAC": 10, "LB20XAC": 5, "UAC2": 45, "UAC5": 20, "UAC10": 10,
    "UAC20": 5, "RAC2": 45, "RAC5": 20, "GaussRifle": 8, "LGaussRifle": 16, "HGaussRifle": 4,
    "LRM5": 24, "LRM10": 12, "LRM15": 8, "LRM20": 6, "SRM2": 50, "SRM4": 25, "SRM6": 15,
    "StreakSRM2": 50, "StreakSRM4": 25, "StreakSRM6": 15, "MRM10": 24, "MRM20": 12, "MRM30": 8,
    "MRM40": 6, "MG": 200, "LightMG": 200, "HeavyMG": 100}
EXPLOSION = {"GaussRifle": 20, "LGaussRifle": 16, "HGaussRifle": 25}
MISSILE = {"LRMWeapon", "SRMWeapon", "StreakSRMWeapon", "MRMWeapon"}
TYPES = {"LaserWeapon": "laser", "PulseLaserWeapon": "laser", "PPCWeapon": "ppc", "GaussWeapon": "gauss",
    "MGWeapon": "machinegun", "FlamerWeapon": "flamer"}

# Weapons whose special rules are not automated yet. Stats here simplify them so
# they import with the right slots and can still be fired; `limited` is shown
# on the weapon so players know what to adjudicate by hand.
EXTRA = {
    "RocketLauncher10": dict(type="missile", damage=1, cluster=(10, 1, 5), limited="One-shot: fires once per game; untick 'fired' only if reloaded."),
    "RocketLauncher15": dict(type="missile", damage=1, cluster=(15, 1, 5), limited="One-shot: fires once per game; untick 'fired' only if reloaded."),
    "RocketLauncher20": dict(type="missile", damage=1, cluster=(20, 1, 5), limited="One-shot: fires once per game; untick 'fired' only if reloaded."),
    "CLAPGaussRifle": dict(type="gauss", damage=3, shotsPerTon=40, explosion=3),
    "CLERLaserMicro": dict(type="laser", damage=2),
    "CLPulseLaserMicro": dict(type="laser", damage=3, toHitModifier=-2),
    "ISSnubNosePPC": dict(type="ppc", damage=10, limited="Damage falls with range: 10 short, 8 medium, 5 long. Adjust by hand."),
    "ISPlasmaRifle": dict(type="ppc", damage=10, shotsPerTon=10, damagePerShot=0, limited="Also adds 1d6 heat to a 'Mech target; apply by hand."),
    "CLPlasmaCannon": dict(type="ppc", damage=0, shotsPerTon=10, damagePerShot=0, limited="Against 'Mechs it adds 2d6 heat instead of damage; apply by hand."),
    "CLATM3": dict(type="missile", damage=2, cluster=(3, 2, 5), shotsPerTon=20, limited="Standard ammo only; ER/HE ammo and the ATM cluster bonus are by hand."),
    "CLATM6": dict(type="missile", damage=2, cluster=(6, 2, 5), shotsPerTon=10, limited="Standard ammo only; ER/HE ammo and the ATM cluster bonus are by hand."),
    "CLATM9": dict(type="missile", damage=2, cluster=(9, 2, 5), shotsPerTon=7, limited="Standard ammo only; ER/HE ammo and the ATM cluster bonus are by hand."),
    "CLATM12": dict(type="missile", damage=2, cluster=(12, 2, 5), shotsPerTon=5, limited="Standard ammo only; ER/HE ammo and the ATM cluster bonus are by hand."),
    "ISMML3": dict(type="missile", damage=1, cluster=(3, 1, 5), minRange=6, range=(7, 14, 21), shotsPerTon=40, limited="LRM mode; for SRM mode use 2 damage per missile, 3/6/9 range."),
    "ISMML5": dict(type="missile", damage=1, cluster=(5, 1, 5), minRange=6, range=(7, 14, 21), shotsPerTon=24, limited="LRM mode; for SRM mode use 2 damage per missile, 3/6/9 range."),
    "ISMML7": dict(type="missile", damage=1, cluster=(7, 1, 5), minRange=6, range=(7, 14, 21), shotsPerTon=17, limited="LRM mode; for SRM mode use 2 damage per missile, 3/6/9 range."),
    "ISMML9": dict(type="missile", damage=1, cluster=(9, 1, 5), minRange=6, range=(7, 14, 21), shotsPerTon=13, limited="LRM mode; for SRM mode use 2 damage per missile, 3/6/9 range."),
    "CLHAG20": dict(type="gauss", damage=1, cluster=(20, 1, 5), shotsPerTon=6, limited="Cluster modifiers by range (+2 short, -2 long) are by hand."),
    "CLHAG30": dict(type="gauss", damage=1, cluster=(30, 1, 5), shotsPerTon=4, limited="Cluster modifiers by range (+2 short, -2 long) are by hand."),
    "CLHAG40": dict(type="gauss", damage=1, cluster=(40, 1, 5), shotsPerTon=3, limited="Cluster modifiers by range (+2 short, -2 long) are by hand."),
    "ISAMS": dict(type="other", damage=0, shotsPerTon=12, damagePerShot=2, limited="Defensive: reduces incoming missile hits; not fired as an attack."),
    "CLAMS": dict(type="other", damage=0, shotsPerTon=24, damagePerShot=2, limited="Defensive: reduces incoming missile hits; not fired as an attack."),
    "ISTAG": dict(type="other", damage=0, limited="Designates targets for homing artillery; no damage."),
    "CLTAG": dict(type="other", damage=0, limited="Designates targets for homing artillery; no damage."),
    "ISNarc": dict(type="other", damage=0, shotsPerTon=6, damagePerShot=0, limited="Attaches a homing beacon on a hit; no damage."),
    "CLNarc": dict(type="other", damage=0, shotsPerTon=6, damagePerShot=0, limited="Attaches a homing beacon on a hit; no damage."),
    "ISImprovedNarc": dict(type="other", damage=0, shotsPerTon=4, damagePerShot=0, limited="Attaches a homing beacon on a hit; no damage."),
    "ISArrowIV": dict(type="other", name="Arrow IV", damage=20, shotsPerTon=5, damagePerShot=20, limited="Artillery: resolve indirect and area fire by hand."),
    "CLArrowIV": dict(type="other", name="Arrow IV", damage=20, shotsPerTon=5, damagePerShot=20, limited="Artillery: resolve indirect and area fire by hand."),
}

def extra_entries(source):
    entries = []
    for cls, spec in EXTRA.items():
        path = os.path.join(source, f"{cls}.java")
        if not os.path.exists(path):
            print(f"missing {path}")
            continue
        text = open(path).read()
        ctor = text[text.find(f"public {cls}()"):]
        get = lambda k: (m.group(1).strip() if (m := re.search(rf"\b{k}\s*=\s*([^;]+);", ctor)) else None)
        tech = "CL" if cls.startswith("CL") else "IS"
        name = spec.get("name") or (get("name") or cls).strip('"')
        internal = re.findall(r'setInternalName\("([^"]+)"\)', ctor)
        aliases = sorted(set([name] + internal + re.findall(r'addLookupName\("([^"]+)"\)', ctor)))
        ranges = spec.get("range") or tuple(int(get(k) or 0) for k in ("shortRange", "mediumRange", "longRange"))
        minimum = spec.get("minRange", None)
        if minimum is None:
            raw = get("minimumRange")
            minimum = int(raw) if raw and raw.lstrip("-").isdigit() else 0
        entry = dict(id=f"{tech}:{cls[2:] if cls[:2] in ('IS', 'CL') else cls}", tech=tech, name=name,
                     heat=int(get("heat") or 0), minRange=max(0, minimum), range=list(ranges),
                     slots=int(get("criticalSlots")), aliases=aliases, type=spec["type"], damage=spec["damage"])
        if "cluster" in spec:
            size, per, group = spec["cluster"]
            entry["cluster"] = dict(size=size, damagePerMissile=per, groupSize=group)
        modifier = spec.get("toHitModifier")
        if modifier is None and "RLWeapon" in text:
            modifier = 1
        if modifier:
            entry["toHitModifier"] = modifier
        if "shotsPerTon" in spec:
            entry["shotsPerTon"] = spec["shotsPerTon"]
            entry["damagePerShot"] = spec.get("damagePerShot",
                entry["cluster"]["size"] * entry["cluster"]["damagePerMissile"] if "cluster" in entry else entry["damage"])
        if "explosion" in spec:
            entry["explosion"] = spec["explosion"]
        if "limited" in spec:
            entry["limited"] = spec["limited"]
        entries.append(entry)
    return entries

def main(source, extra=None):
    entries = []
    for path in sorted(glob.glob(os.path.join(source, "*.java"))):
        cls = os.path.basename(path)[:-5]
        if cls.endswith("Weapon"):
            continue
        text = open(path).read()
        ctor = text[text.find(f"public {cls}()"):]
        get = lambda k: (m.group(1).strip() if (m := re.search(rf"\b{k}\s*=\s*([^;]+);", ctor)) else None)
        tech = "CL" if cls.startswith("CL") else "IS"
        base = cls[2:]
        parent = re.search(r"extends (\w+)", text).group(1)
        name = get("name").strip('"')
        internal = re.findall(r'setInternalName\("([^"]+)"\)', ctor)
        aliases = sorted(set([name] + internal + re.findall(r'addLookupName\("([^"]+)"\)', ctor)))
        rack = get("rackSize"); rack = int(rack) if rack and rack.isdigit() else 0
        minimum = get("minimumRange"); minimum = int(minimum) if minimum and minimum.lstrip("-").isdigit() else 0
        ranges = [get("shortRange"), get("mediumRange"), get("longRange")]
        ranges = [int(x) for x in (RANGES[parent] if ranges[0] is None else ranges)]
        entry = dict(id=f"{tech}:{base}", tech=tech, name=name, heat=int(get("heat")), minRange=max(0, minimum),
                     range=ranges, slots=int(get("criticalSlots")), aliases=aliases)
        if parent in MISSILE:
            per = 1 if parent in ("LRMWeapon", "MRMWeapon") else 2
            entry.update(type="missile", damage=per,
                         cluster=dict(size=rack, damagePerMissile=per, groupSize=5 if per == 1 else 1))
            if parent == "StreakSRMWeapon":
                entry["streak"] = True
        else:
            damage = get("damage")
            entry.update(type=TYPES.get(parent, "autocannon"), damage=25 if damage == "DAMAGE_VARIABLE" else int(damage))
        modifier = get("toHitModifier")
        if parent == "PulseLaserWeapon":
            entry["toHitModifier"] = -2
        elif modifier and modifier.lstrip("-").isdigit() and int(modifier):
            entry["toHitModifier"] = int(modifier)
        if base in SHOTS_PER_TON:
            entry["shotsPerTon"] = SHOTS_PER_TON[base]
            entry["damagePerShot"] = entry["cluster"]["size"] * entry["cluster"]["damagePerMissile"] if "cluster" in entry else entry["damage"]
        if base in EXPLOSION:
            entry["explosion"] = EXPLOSION[base]
        entries.append(entry)
    if extra:
        entries.extend(extra_entries(extra))
    out = os.path.join(os.path.dirname(__file__), "..", "module", "weapon-data.js")
    with open(out, "w") as handle:
        handle.write("// Weapon statistics generated from MegaMek's weapon definitions (TW values).\n"
                     "// Regenerate with tools/generate-weapon-data.py rather than hand-editing.\n"
                     f"export const WEAPON_DATA = Object.freeze({json.dumps(entries, indent=1)});\n")
    print(f"{len(entries)} weapons written to {os.path.normpath(out)}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
