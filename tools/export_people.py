# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's crowd over: figures, baked poses, bicycles and scooters.

export_people.py GAME_FOLDER    (run from the root of this project)
A corner is 20 bytes: place standing (3 floats), normal and palette slot (4 signed bytes), column of the walk and painted shade (2 shorts).
The walk is one picture of half floats, for each figure 30 rows of a step and then heavy, old and muscular: metres added to each place.
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

CROWD = Path(sys.argv[1]) / "godot/assets/models/people/crowd"
NAMES = ["man_jacket", "man_hoodie", "woman_coat", "woman_skirt"]
# Corners this near each other all through a step are one, metres, from the nearest shape to the farthest.
NEAR = [0, 0.05, 0.13]
OUT = Path("public/people")
OUT.mkdir(parents=True, exist_ok=True)
CORNER = np.dtype([("place", "<f4", 3), ("normal", "i1", 3), ("slot", "i1"), ("column", "<u2"), ("shade", "<u2")])


def offsets(path):
    """The picture of an uncompressed file of 32-bit floats, as red, green, blue."""
    raw = path.read_bytes()
    assert raw[:4] == b"\x76\x2f\x31\x01", path
    at, about = 8, {}
    while raw[at]:
        name, kind = (part.decode() for part in raw[at:].split(b"\0", 2)[:2])
        at += len(name) + len(kind) + 2
        size = struct.unpack("<I", raw[at : at + 4])[0]
        about[name] = raw[at + 4 : at + 4 + size]
        at += 4 + size
    x0, y0, x1, y1 = struct.unpack("<4i", about["dataWindow"])
    wide, high = x1 - x0 + 1, y1 - y0 + 1
    names, rest = [], about["channels"]
    while rest[0]:
        name, _, rest = rest.partition(b"\0")
        assert struct.unpack("<I", rest[:4])[0] == 2, path
        names.append(name.decode())
        rest = rest[16:]
    assert about["compression"] == b"\0", path
    picture = np.zeros((high, wide, len(names)), "f4")
    for start in struct.unpack(f"<{high}Q", raw[at + 1 : at + 1 + 8 * high]):
        y, size = struct.unpack("<2i", raw[start : start + 8])
        picture[y - y0] = np.frombuffer(raw, "<f4", wide * len(names), start + 8).reshape(len(names), wide).T
    return picture[:, :, [names.index(c) for c in "RGB"]]


def model(folder, name):
    j, body = json.loads((folder / f"{name}.gltf").read_text()), (folder / f"{name}.bin").read_bytes()

    def read(i):
        a = j["accessors"][i]
        v, kind, wide = j["bufferViews"][a["bufferView"]], {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        start, one = v.get("byteOffset", 0) + a.get("byteOffset", 0), np.dtype(kind).itemsize * wide
        return np.ndarray((a["count"], wide), kind, body, start, (v.get("byteStride", one), np.dtype(kind).itemsize)).copy()

    (piece,) = j["meshes"][0]["primitives"]
    at = piece["attributes"]
    return [read(at[k]) for k in ("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0")] + [read(piece["indices"]).ravel().astype(int)]


corners, faces, figures, clips, reactions = [], [], [], [], []
for name in NAMES:
    place, normal, uv, column, shade, index = model(CROWD, name + "_walk_rest")
    walk, shapes = offsets(CROWD / f"{name}_vat_walk.exr"), offsets(CROWD / f"{name}_shapes.exr")
    assert walk.shape[0] == 30 and shapes.shape[0] == 3 and walk.shape[1] == shapes.shape[1]
    react = offsets(CROWD / f"{name}_vat_react.exr")
    assert react.shape == (180, walk.shape[1], 3)
    reactions.append(react)
    clips.append(np.concatenate([walk, shapes]))
    column = np.floor(column[:, 0] * walk.shape[1]).astype(int)
    slot, shade = np.floor(uv[:, 0] * 16).astype(int), shade[:, :3].mean(1) / 65535
    path = np.concatenate([place, *(place + walk[r][column] for r in range(0, 29, 4))], 1).reshape(len(place), -1, 3)
    lods = []
    for near in NEAR:
        if near:
            # Each corner goes to the first middle that stays by it all through the step.
            to, middles = np.zeros(len(place), int), []
            for i in np.argsort(-place[:, 1], kind="stable"):
                d = [np.linalg.norm(path[i] - path[m], axis=1).max() for m in middles]
                if d and min(d) < near:
                    to[i] = middles[int(np.argmin(d))]
                else:
                    to[i] = i
                    middles.append(i)
        else:
            to = np.arange(len(place))
        keys, own = {}, np.zeros(len(place), int)
        for i in range(len(place)):
            # Colours stay apart, and so do the two sides of a cloth when near.
            own[i] = keys.setdefault((to[i], slot[i]) if near else i, len(keys))
        v = np.zeros(len(keys), CORNER)
        n, dark, many = np.zeros((len(keys), 3)), np.zeros(len(keys)), np.zeros(len(keys))
        np.add.at(n, own, normal), np.add.at(dark, own, shade), np.add.at(many, own, 1)
        v["place"][own], v["column"][own], v["slot"][own] = place[to], column[to], slot
        v["normal"], v["shade"] = np.round(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6) * 127), np.round(dark / many * 65535)
        t, seen, kept = own[index].reshape(-1, 3), set(), []
        for a, b, c in t:
            p = {tuple(v["place"][k]) for k in (a, b, c)}
            if len(p) == 3 and (not near or frozenset(p) not in seen):
                seen.add(frozenset(p))
                kept.append((a, b, c))
        kept = np.array(kept, "<u2").ravel()
        lods.append([sum(map(len, corners)), len(v), sum(map(len, faces)), len(kept)])
        corners.append(v)
        faces.append(kept)
    palette = (np.asarray(Image.open(CROWD / f"{name}_palette.png").convert("RGB"))[0] / 255).round(4).tolist()
    figures.append(dict(name=name, high=round(float(place[:, 1].max()), 3), lods=lods, palette=palette))
wide = max(c.shape[1] for c in clips)
for ride in ("ride", "scooter"):
    for name in NAMES:
        clips.append(np.concatenate([offsets(CROWD / f"{name}_vat_{ride}.exr"), offsets(CROWD / f"{name}_{ride}_shapes.exr")]))

for name in NAMES:
    clips.append(np.concatenate([offsets(CROWD / f"{name}_vat_umbrella.exr"), offsets(CROWD / f"{name}_shapes.exr")]))

bikes = []
with (OUT / "bikes.bin").open("wb") as file:
    for kind in ("city", "small", "scooter"):
        for detail in ("far", "near"):
            position, normal, uv, pivot, colour, index = model(CROWD.parent.parent / "bicycles", f"{kind}_{detail}")
            bikes.append([file.tell(), len(position), len(index)])
            for part in (position, normal, colour, uv[:, :1], pivot):
                file.write(part.astype("<f4").tobytes())
            file.write(index.astype("<u2").tobytes())
            file.write(bytes(-file.tell() % 4))


def write_clips(file, clips):
    rows = len(clips[0])
    picture = np.zeros((rows * len(clips), wide, 4), "<f2")
    for k, c in enumerate(clips):
        picture[k * rows : (k + 1) * rows, : c.shape[1], :3] = c
    (OUT / file).write_bytes(picture.tobytes())


body = np.concatenate(corners).tobytes()
(OUT / "people.bin").write_bytes(body + np.concatenate(faces).tobytes())
write_clips("walk.bin", clips)
write_clips("react.bin", reactions)
text = json.dumps(dict(corners=sum(map(len, corners)), wide=wide, figures=figures, bikes=bikes))
Path("made").mkdir(exist_ok=True)
Path("made/figures.json").write_text(text + "\n")
print([[l[1::2] for l in f["lods"]] for f in figures], wide, [f["high"] for f in figures], (OUT / "people.bin").stat().st_size, (OUT / "walk.bin").stat().st_size)
print(figures[0]["palette"][:8], [np.unique(c["slot"]) for c in corners[::3]], corners[0]["place"].min(0), corners[0]["place"].max(0))
