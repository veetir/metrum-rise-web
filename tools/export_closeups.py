# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings over the models that the player's own vehicles have for near: one file of shape each, and three small pictures.
The special ones, which no traffic brings along, come with their plain shape, its pictures and their measures too.

export_closeups.py GAME_FOLDER    (run from the root of this project)
A corner is that of export_vehicles.py, with what a face is made of after the paint. The glass comes last in the index.
"""
import json, struct, sys, tomllib
from pathlib import Path
import numpy as np
from PIL import Image

PACKS, OUT, PLAIN = Path(sys.argv[1]) / "godot/bootstrap/mods", Path("public/cars/close"), Path("public/cars/special")
OUT.mkdir(parents=True, exist_ok=True)
PLAIN.mkdir(parents=True, exist_ok=True)
CORNER = np.dtype([("place", "<f4", 3), ("normal", "i1", 3), ("surface", "u1"), ("uv", "<u2", 2), ("part", "u1"), ("paint", "u1"), ("stuff", "u1"), ("none", "u1")])
KNOWN, SPECIAL = ("vehicles/vehicle.civil.estate_compact", "vehicles/vehicle.utility.rigid_box_18t"), ("healthcare/vehicle.ambulance.ambulanssi_ela", "upkeep/vehicle.utility.katuharja", "upkeep/vehicle.utility.garbage_truck_18t", "vehicles/vehicle.utility.hearse")
BRUSH, HOSE, BRISTLE = 12, 17, 11


def shape(path, close):
    """All corners, all faces, and how many of these each piece has."""
    raw = path.read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]

    def read(i):
        a = j["accessors"][i]
        v, kind, wide = j["bufferViews"][a["bufferView"]], {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        one = np.dtype(kind).itemsize
        return np.ndarray((a["count"], wide), kind, body, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", one * wide), one)).copy()

    corners, faces, counts, before = [], [], [], 0
    for piece in j["meshes"][0]["primitives"]:
        at, ids = piece["attributes"], read(piece["attributes"]["COLOR_0"])
        v, uv = np.zeros(len(ids), CORNER), read(at["TEXCOORD_0"])
        assert uv.min() >= -0.001 and uv.max() <= 1.001, path
        v["place"], v["normal"], v["uv"] = read(at["POSITION"]), np.round(read(at["NORMAL"]) * 127), np.round(np.clip(uv, 0, 1) * 65535)
        v["part"], v["surface"], v["paint"], v["stuff"] = ids[:, 0], ids[:, 1], (ids[:, 2] >= 128) * 255 if close else ids[:, 2], ids[:, 2] & 127 if close else 0
        index = read(piece["indices"]).astype("<u4").ravel() + before
        corners.append(v)
        faces.append(index)
        counts.append(len(index))
        before += len(v)
    return np.concatenate(corners), np.concatenate(faces), counts


def brushes(v):
    """Each disc's middle and axis, the left one first, and where along the car the arms and the hoses begin. A disc is even all round, so its points' mean lies on its axis."""
    middles, axes = [], []
    for part in (BRUSH, BRUSH + 1):
        disc = v[(v["part"] == part) & (v["stuff"] != BRISTLE)]
        up = disc["normal"][disc["normal"][:, 1] > 63].astype(float).sum(0)
        middles.append(disc["place"].astype(float).mean(0).round(4).tolist())
        axes.append((up / np.linalg.norm(up)).round(4).tolist())
    roots = [round(float(v["place"][(v["part"] == a) | (v["part"] == a + 1)][:, 2].min()), 4) for a in (BRUSH + 2, BRUSH + 4)]
    return {"middles": middles, "axes": axes, "roots": roots}


made, plain, shapes = {}, [], []
for name in KNOWN + SPECIAL:
    pack, asset = name.split("/")
    folder, own = PACKS / pack / "assets" / asset, asset.split(".")[-1]
    about = tomllib.loads((folder / "asset.toml").read_text())
    car = about["vehicle"]
    close = car["closeup"]
    corners, faces, counts = shape(folder / close["file"], True)
    (OUT / f"{own}.bin").write_bytes(corners.tobytes() + faces.tobytes())
    for what, key in (("albedo", "albedo"), ("orm", "orm"), ("lamps", "emission")):
        Image.open(folder / close[key]).save(OUT / f"{own}_{what}.webp", lossless=True, exact=True)
    made[own] = {"corners": len(corners), "body": counts[0], "glass": counts[1]}
    if (corners["part"] == BRUSH).any():
        made[own]["brushes"] = brushes(corners)
        assert HOSE in corners["part"]
    if name not in SPECIAL:
        continue
    corners, faces, _ = shape(folder / about["lods"][0]["file"], False)
    (PLAIN / f"{own}.bin").write_bytes(corners.tobytes() + faces.tobytes())
    for what, picture, size in (("albedo", car["variants"][0]["albedo"], 1024), ("orm", car["orm"], 512), ("lamps", car["emission"], 512)):
        Image.open(folder / picture).convert("RGB").resize((size, size), Image.LANCZOS).save(PLAIN / f"{own}_{what}.webp", quality=88, method=6)
    axles = [w["centre"][2] for w in car["wheels"]]
    lamps = lambda *groups: [l["centre"] for g in groups for l in car["lamps"] if l["group"] == g]
    right = lambda *groups: next(l["centre"] for g in groups for l in car["lamps"] if l["group"] == g and l["side"] == "right" and l["position"] in ("front", "rear"))
    plain.append({"name": own, "long": car["length_m"], "wide": car["width_m"], "high": car["height_m"], "front": max(axles), "rear": min(axles), "share": 0, "lorry": car["height_m"] > 3,
        "wheels": [[*w["centre"], int(w["steer"])] for w in car["wheels"]], "head": right("low_beam"), "tail": right("tail_brake"), "beacons": lamps("beacon"),
        # Without colours of its own a painted one has those of its size.
        "paints": [p["colour"] for p in car.get("paints", [])], "painted": car["variants"][0]["paint"], "corners": len(corners), "index": len(faces)})
Path("made").mkdir(exist_ok=True)
Path("made/closeups.json").write_text(json.dumps(made, separators=(",", ":")) + "\n")
Path("made/specials.json").write_text(json.dumps(plain, separators=(",", ":")) + "\n")
print(made, [sum(p.stat().st_size for p in o.iterdir()) // 1024 for o in (OUT, PLAIN)], "KB")
