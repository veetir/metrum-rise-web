# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's helicopter over as one file of shape: its near level only, which the player's own always shows.

export_helicopter.py GAME_FOLDER    (run from the root of this project)
A corner is 24 bytes: place, normal, its colour as a screen shows it with its roughness, then which part it moves with and which paint it takes.
"""
import json, struct, sys
from pathlib import Path
import numpy as np

OUT = Path("public/aircraft/helicopter.bin")
CORNER = np.dtype([("place", "<f4", 3), ("normal", "i1", 4), ("tone", "u1", 4), ("part", "u1"), ("paint", "u1"), ("none", "u1", 2)])
PARTS = {"crew_door": 1, "rotor_0": 2, "tail_0": 3, "pilot": 4, "lettering": 5, "letters_left": 5, "letters_right": 5, "letters_crew": 6}
PAINTS = {"paint": 1, "paint_low": 2, "paint_line": 3, "lettering": 4, "lamp_white": 5, "lamp_red": 5, "lamp_green": 5}
DISCS = ((2, 5.2, 1), (3, 0.92, 0))  # part, radius and axis
raw = (Path(sys.argv[1]) / "godot/assets/models/helicopter/helicopter.glb").read_bytes()
size = struct.unpack("<I", raw[12:16])[0]
j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]


def read(i):
    a = j["accessors"][i]
    v, kind, wide = j["bufferViews"][a["bufferView"]], {5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]], {"SCALAR": 1, "VEC3": 3}[a["type"]]
    one = np.dtype(kind).itemsize
    return np.ndarray((a["count"], wide), kind, body, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", one * wide), one)).copy()


# The glass and what fades as it turns are drawn apart from the rest.
corners, faces, before, middles = [], {"solid": [], "glass": [], "blades": []}, 0, {}
for node in j["nodes"]:
    if "mesh" not in node or node["name"].endswith(("_1", "_2")):
        continue
    name, at = node["name"], node.get("translation", [0, 0, 0])
    middles[name] = at
    for piece in j["meshes"][node["mesh"]]["primitives"]:
        made = j["materials"][piece["material"]]
        kind, look = made["name"], made["pbrMetallicRoughness"]
        v = np.zeros(j["accessors"][piece["attributes"]["POSITION"]]["count"], CORNER)
        v["place"], v["normal"][:, :3] = read(piece["attributes"]["POSITION"]) + np.float32(at), np.round(read(piece["attributes"]["NORMAL"]) * 127)
        shown = [c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055 for c in look["baseColorFactor"][:3]]
        v["tone"], v["part"], v["paint"] = np.round(np.array(shown + [look["roughnessFactor"]]) * 255), PARTS.get(name, 0), PAINTS.get(kind, 0)
        faces["glass" if kind == "glass" else "blades" if kind.startswith("blade") else "solid"].append(read(piece["indices"]).ravel().astype("<u4") + before)
        corners.append(v)
        before += len(v)
for part, radius, axis in DISCS:
    v, turn = np.zeros(65, CORNER), np.arange(64) * np.pi / 32
    flat = [k for k in range(3) if k != axis]
    v["place"][1:, flat[0]], v["place"][1:, flat[1]] = np.cos(turn) * radius, np.sin(turn) * radius
    v["place"] += np.float32(middles["rotor_0" if part == 2 else "tail_0"])
    v["normal"][:, axis], v["tone"], v["part"], v["paint"] = 127, (70, 70, 72, 153), part, 6
    faces["blades"].append(np.array([[0, 1 + k, 1 + (k + 1) % 64] for k in range(64)], "<u4").ravel() + before)
    corners.append(v)
    before += 65
assert before < 65536
parts = {k: np.concatenate(v).astype("<u2") for k, v in faces.items()}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_bytes(np.concatenate(corners).tobytes() + b"".join(p.tobytes() for p in parts.values()))
Path("made").mkdir(exist_ok=True)
Path("made/helicopter.json").write_text(json.dumps({"corners": before, **{k: len(p) for k, p in parts.items()}}) + "\n")
print(before, {k: len(p) // 3 for k, p in parts.items()}, OUT.stat().st_size // 1024, "KB")
