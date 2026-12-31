# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings over what grows and lies near the camera, the grass picture, and the small models. export_floor.py GAME VEGETATION_DIR"""
import sys
from pathlib import Path
from PIL import Image

GAME, PACK = Path(sys.argv[1]) / "godot/assets", Path(sys.argv[2])
FLOOR, GROUND, MODELS = Path("public/floor"), Path("public/ground"), Path("public/models")
for folder in (FLOOR, GROUND, MODELS / "bins"):
    folder.mkdir(parents=True, exist_ok=True)

FILES = {
    "understory": ["bilberry_0", "fern_0", "moss_0", "lichen_0", "shore_sedge_0", "shore_reed_0", "shore_meadowsweet_0_lod1", "willow_0", "rock_moss_2",
                   "fensedge_0_lod1", "reed_0_lod1", "reed_1_lod1", "lily_0_lod1", "lily_1_lod1", "lily_2_lod1"],
    "rocks": ["rock_2", "rock_5"],
    "landscape": ["juniper_0"],
}
for folder, names in FILES.items():
    for name in names:
        (FLOOR / f"{name}.glb").write_bytes((PACK / folder / f"{name}.glb").read_bytes())
for file, own in {"water_scooter/viri": "viri", "scooter/skuut": "skuut", "stretcher/stretcher": "stretcher", "coffin/coffin": "coffin"}.items():
    (MODELS / f"{own}.glb").write_bytes((GAME / f"models/{file}.glb").read_bytes())
for file in (GAME / "models/garbage").glob("*.glb"):
    (MODELS / "bins" / file.name).write_bytes(file.read_bytes())


def picture(source, out, side, quality=82, mode="RGB"):
    im = Image.open(source).convert(mode)
    (im if im.width == side else im.resize((side, side), Image.LANCZOS)).save(out, quality=quality)


for name, folder in {"bilberry": "understory", "fern": "understory", "willow": "understory", "juniper": "landscape"}.items():
    picture(PACK / folder / f"{name}_foliage.dds", FLOOR / f"{name}.webp", 512, mode="RGBA")
picture(PACK / "understory/understory_albedo.png", FLOOR / "ground.webp", 1024)
picture(PACK / "rocks/rock_albedo.png", FLOOR / "granite.webp", 768)
picture(GAME / "textures/general/grass/Grass01_2K_BaseColor.png", GROUND / "grass.webp", 1024, 88)
