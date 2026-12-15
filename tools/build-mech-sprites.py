#!/usr/bin/env python3
"""Copy MegaMek's 'Mech sprites into assets/mechs/ and write the name index.

Usage: python3 tools/build-mech-sprites.py PATH_TO_MM_DATA/data/images/units
Needs Pillow. Sprites are doubled with nearest-neighbour scaling (crisp pixel art) and saved as
lossless WebP: upright in assets/mechs/ for portraits, and turned to face down (as
Foundry expects of token art) in assets/mechs/tokens/. The index (assets/mechs/mekset.json) mirrors MegaMek's
mekset.txt: "exact" maps "Chassis Model" and "chassis" maps "Chassis" to a file.
"""
import json, os, re, sys
from PIL import Image

src = sys.argv[1]
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = os.path.join(root, "assets", "mechs")
os.makedirs(os.path.join(out, "tokens"), exist_ok=True)

def target_name(relative):
    folder, name = relative.split("/", 1)
    base = os.path.splitext(name.replace("/", "_"))[0]
    return f"{base}.webp"

index = {"exact": {}, "chassis": {}}
for line in open(os.path.join(src, "mekset.txt"), encoding="utf-8"):
    match = re.match(r'^(exact|chassis)\s+"([^"]+)"\s+"([^"]+)"', line)
    if not match or not re.match(r"^(meks|defaults)/", match.group(3)):
        continue
    kind, key, relative = match.groups()
    if not os.path.exists(os.path.join(src, relative)):
        continue
    index[kind].setdefault(key.lower(), target_name(relative))

converted = 0
for folder in ("meks", "defaults"):
    for dirpath, _, files in os.walk(os.path.join(src, folder)):
        for file in files:
            if not file.lower().endswith(".png"):
                continue
            relative = os.path.relpath(os.path.join(dirpath, file), src).replace(os.sep, "/")
            if folder == "defaults" and not re.search(r"default_(ultra_light|light|medium|heavy|assault|super_heavy)\.png$", file):
                continue
            image = Image.open(os.path.join(src, relative)).convert("RGBA")
            image = image.resize((image.width * 2, image.height * 2), Image.NEAREST)
            # Portraits stay upright. Foundry token art faces down (south) at
            # rotation 0, and core auto-rotation turns that side toward the
            # movement, so token copies are turned round.
            image.save(os.path.join(out, target_name(relative)), "WEBP", lossless=True, method=6)
            image.rotate(180).save(os.path.join(out, "tokens", target_name(relative)), "WEBP", lossless=True, method=6)
            converted += 1

with open(os.path.join(out, "mekset.json"), "w", encoding="utf-8") as handle:
    json.dump(index, handle, separators=(",", ":"), sort_keys=True)
print(f"{converted} sprites, {len(index['exact'])} exact and {len(index['chassis'])} chassis entries")
