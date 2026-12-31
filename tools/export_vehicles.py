# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's traffic vehicles over: all shapes in one file, three pictures for each model, and one catalogue.

export_vehicles.py GAME_FOLDER    (run from the root of this project)
A corner is 24 bytes: place (3 floats), normal and surface (4 signed bytes), place in the pictures (2 shorts), part, paint.
"""
import json, struct, sys, tomllib
from pathlib import Path
import numpy as np
from PIL import Image

PACKS = Path(sys.argv[1]) / "godot/bootstrap/mods"
NAMES = ["civil.hatchback_small", "civil.hatchback_compact", "civil.sedan_compact", "civil.estate_compact", "civil.suv_compact", "civil.suv_mid",
    "civil.van_small_glazed", "utility.panel_van_large", "utility.rigid_box_18t"]
# Only the simulation sends these out.
MORE = ["utility.hearse", "ambulance.ambulanssi_ela", "utility.garbage_truck_18t", "utility.katuharja", "utility.timber_truck", "utility.peat_truck", "utility.forwarder", "utility.harvester"]
# Drawn behind a lorry, never sent out alone.
TOWED = ["utility.timber_dolly", "utility.timber_trailer", "utility.peat_trailer"]
LORRIES = ["rigid_box_18t", "garbage_truck_18t", "timber_truck", "peat_truck", "forwarder", "harvester", "timber_dolly", "timber_trailer", "peat_trailer"]
OUT = Path("public/cars")
OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.iterdir():
    if old.is_file():
        old.unlink()
CORNER = np.dtype([("place", "<f4", 3), ("normal", "i1", 3), ("surface", "u1"), ("uv", "<u2", 2), ("part", "u1"), ("paint", "u1"), ("none", "<u2")])
# Where a towed one has no lamp: under the ground.
UNLIT = [0, -20, 0]
corners, faces, models = [], [], []


def shape(path):
    raw = path.read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]

    def read(i):
        a = j["accessors"][i]
        v, kind, wide = j["bufferViews"][a["bufferView"]], {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        start, one = v.get("byteOffset", 0) + a.get("byteOffset", 0), np.dtype(kind).itemsize * wide
        rows = np.ndarray((a["count"], wide), kind, body, start, (v.get("byteStride", one), np.dtype(kind).itemsize))
        return rows.copy()

    (piece,) = j["meshes"][0]["primitives"]
    at, ids = piece["attributes"], read(piece["attributes"]["COLOR_0"])
    v = np.zeros(len(ids), CORNER)
    uv = read(at["TEXCOORD_0"])
    assert uv.min() >= -0.001 and uv.max() <= 1.001, path
    v["place"], v["normal"], v["uv"] = read(at["POSITION"]), np.round(read(at["NORMAL"]) * 127), np.round(np.clip(uv, 0, 1) * 65535)
    v["part"], v["surface"], v["paint"] = ids[:, 0], ids[:, 1], ids[:, 2]
    index = read(piece["indices"]).astype("<u2").ravel()
    made = [sum(map(len, corners)), len(v), sum(map(len, faces)), len(index)]
    corners.append(v)
    faces.append(index)
    return made


for name in NAMES + MORE + TOWED:
    folder = next(PACKS.glob(f"*/assets/vehicle.{name}"))
    about = tomllib.loads((folder / "asset.toml").read_text())
    car, own = about["vehicle"], name.split(".")[1]
    for what, picture, size in (("albedo", car["variants"][0]["albedo"], 1024), ("orm", car["orm"], 512), ("lamps", car["emission"], 512)):
        Image.open(folder / picture).convert("RGB").resize((size, size), Image.LANCZOS).save(OUT / f"{own}_{what}.webp", quality=88, method=6)
    axles = [w["centre"][2] for w in car["wheels"]]
    lamp = lambda *groups: next(l["centre"] for g in groups for l in car["lamps"] if l["group"] == g and l["side"] == "right" and l["position"] in ("front", "rear")) if name not in TOWED or any(l["group"] in groups for l in car["lamps"]) else UNLIT
    assert [w["part"] for w in car["wheels"]] == list(range(1, len(axles) + 1))
    lods = [shape(folder / l["file"]) for l in about["lods"]]
    ends = corners[-len(lods)]["place"][:, 2]
    models.append({"name": own, "long": car["length_m"], "wide": car["width_m"], "high": car["height_m"], "front": max(axles), "rear": min(axles),
        # A lorry is a rarer sight than a car.
        "share": car.get("spawn_weight", 1) * (0.35 if name.startswith("utility") else 1) if name in NAMES else 0,
        "lorry": own in LORRIES,
        **({"paints": [p["colour"] for p in car["paints"]]} if "paints" in car else {}),
        "wheels": [[*w["centre"], int(w["steer"])] for w in car["wheels"]], "head": lamp("low_beam"), "tail": lamp("tail_brake"),
        **({k: car[k] for k in ("tow", "eye") if k in car}),
        # The middle of its length, which is far ahead of its axle.
        **({"mid": round(float(ends.min() + ends.max()) / 2, 2)} if name in TOWED else {}), **({"towed": [t.split(".")[-1] for t in car["towed"]]} if "towed" in car else {}),
        "lods": lods})
(OUT / "cars.bin").write_bytes(np.concatenate(corners).tobytes() + np.concatenate(faces).tobytes())
Path("made").mkdir(exist_ok=True)
Path("made/makes.json").write_text(json.dumps({"corners": sum(map(len, corners)), "makes": models}, separators=(",", ":")) + "\n")
print(len(models), "models,", sum(p.stat().st_size for p in OUT.iterdir()) // 1024, "KB")
