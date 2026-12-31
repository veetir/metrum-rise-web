# SPDX-License-Identifier: GPL-3.0-or-later
"""Packs the vegetation pack's baked tree views into one image per map. export_impostors.py VEGETATION_DIR OUT_DIR"""
import json, sys
from pathlib import Path
from PIL import Image
pack, out = Path(sys.argv[1]) / "impostors", Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
# In the order of export_world.py's MODELS.
FORMS = ["conifer_00", "conifer_01", "conifer_03", "conifer_02", "conifer_05", "conifer_08",
         "broadleaf_00", "broadleaf_01", "broadleaf_03", "broadleaf_02", "broadleaf_05", "broadleaf_08",
         *(f"broadleaf_{i}" for i in range(12, 21))]
# Pictures side by side: one column of all would be taller than a graphics card must take.
ACROSS = 4
table = json.load(open(pack / "tree_impostors.json"))["forms"]
for name in ("albedo", "normal"):
    sheet = Image.new("RGBA", (512 * ACROSS, 512 * -(-len(FORMS) // ACROSS)))
    for i, form in enumerate(FORMS):
        sheet.paste(Image.open(pack / f"tree_impostor_{form}_{name}.dds").convert("RGBA").resize((512, 512), Image.BOX), (512 * (i % ACROSS), 512 * (i // ACROSS)))
    sheet.save(out / f"trees_{name}.webp", lossless=name == "albedo", quality=92, exact=True)
json.dump([dict(centre=table[f]["centre"], size=table[f]["size"]) for f in FORMS], open(out / "trees.json", "w"))
