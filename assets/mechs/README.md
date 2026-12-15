# 'Mech sprites

Top-down unit sprites from the MegaMek project's data repository
(<https://github.com/MegaMek/mm-data>, `data/images/units/meks` and `defaults`), doubled in size with
nearest-neighbour scaling and converted to lossless WebP by `tools/build-mech-sprites.py`.
`mekset.json` is a copy of MegaMek's `mekset.txt` name index, used to pick each 'Mech's sprite.

MegaMek Data © The MegaMek Team, licensed under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (see `data/megamek/LICENSE`):
non-commercial use only, credit MegaMek, share adaptations under the same terms.
BattleMech and 'Mech are registered trademarks of The Topps Company, Inc.

`assets/mechs/` holds upright sprites for portraits; `assets/mechs/tokens/` holds the same sprites turned to face
down, which is how Foundry expects token art to face at rotation 0 (core auto-rotation turns that side toward
the direction of movement).

The sprites are greyscale so they can be coloured: set a token's **Tint Color** to give each side its own colours.
