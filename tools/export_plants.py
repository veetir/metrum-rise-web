# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the vegetation pack's named trees, yard plants, rocks and dead wood over. export_plants.py VEGETATION_DIR

public/low/plants.bin holds every low plant's levels one after another, for each level its corners (28 bytes: place and
picture place as floats, then normal and colour as bytes) and its triangles; plants.json says where each one starts.
"""
import json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

PACK, LOW, TREES = Path(sys.argv[1]), Path("public/low"), Path("public/trees")
for folder in (LOW, TREES):
    folder.mkdir(parents=True, exist_ok=True)

for form in ("spruce", "pine", "birch", "aspen", "alder", "rowan", "snag"):
    for k in range(3):
        for level in ("", "_lod1"):
            (TREES / f"{form}_{k}{level}.glb").write_bytes((PACK / f"trees/{form}_{k}{level}.glb").read_bytes())
    (TREES / f"{form}_bark.png").write_bytes((PACK / f"trees/{form}_bark.png").read_bytes())
    Image.open(PACK / f"trees/{form}_foliage.dds").convert("RGBA").save(TREES / f"{form}_foliage.png", optimize=True)

# The order is the game's own and that of LOW in src/world/plants.ts.
SHRUBS = ["lilac", "spirea", "rose", "cotoneaster", "mugo", "juniper"]
FLOWERS = ["peony", "lupine", "hydrangea", "rhododendron", "summer_flowers"]
LEAFY = SHRUBS + FLOWERS + ["hedge"]
info = json.load(open(PACK / "landscape/landscape.json"))
sheet = Image.new("RGBA", (2048, 1536))
for i, form in enumerate(LEAFY):
    sheet.paste(Image.open(PACK / f"landscape/{form}_foliage.dds").convert("RGBA"), (512 * (i % 4), 512 * (i // 4)))
sheet.save(LOW / "leaves.webp", quality=88, method=6, exact=True)


def parts(path, places="TEXCOORD_0"):
    """A model's parts: name, corners as (place, normal, picture place, colour) and triangles."""
    raw = path.read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]

    def read(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        kind, wide = {5126: "<f4", 5121: "u1", 5123: "<u2", 5125: "<u4"}[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        assert "byteStride" not in v
        out = np.frombuffer(body, kind, a["count"] * wide, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, wide)
        return out / {"u1": 255, "<u2": 65535}[kind] if a.get("normalized") else out

    for p in (p for m in j["meshes"] for p in m["primitives"]):
        a = p["attributes"]
        yield (j["materials"][p["material"]]["name"], np.hstack([read(a["POSITION"]), read(a["NORMAL"]), read(a[places]), read(a["COLOR_0"])[:, :3]]).astype("f8"),
               read(p["indices"]).reshape(-1, 3).astype(int))


def joined(some):
    at, corners, faces = 0, [], []
    for c, f in some:
        corners.append(c)
        faces.append(f + at)
        at += len(c)
    return np.vstack(corners), np.vstack(faces)


def leaf(c, form, gain=1.0):
    """Leaf corners with their place in the shared picture; the last number says how much is leaf."""
    i = LEAFY.index(form)
    uv = (np.clip(c[:, 6:8], 0.004, 0.996) + [i % 4, i // 4]) / [4, 3]
    return np.hstack([c[:, :6], uv, c[:, 8:11] * gain, np.ones((len(c), 1))])


def wood(c, form):
    return np.hstack([c[:, :8], c[:, 8:11] * info[form]["bark_mean"], np.zeros((len(c), 1))])


CARD = np.array([[0, 1, 2], [0, 2, 3]])


def cards(c, picked, wide):
    """Some of a model's leaf cards, each made wider about its own middle."""
    out = c.reshape(-1, 4, c.shape[1])[picked].copy()
    middle = out[:, :, :3].mean(1, keepdims=True)
    out[:, :, :3] = middle + (out[:, :, :3] - middle) * wide
    return out.reshape(-1, c.shape[1]), (CARD[None] + np.arange(len(out))[:, None, None] * 4).reshape(-1, 3)


def shrub(form):
    got = {name.rsplit("_", 1)[1]: (c, f) for name, c, f in parts(PACK / f"landscape/{form}_0.glb")}
    (bark, bark_faces), (green, _) = got["bark"], got["foliage"]
    green, count = leaf(green, form), len(green) // 4
    every = lambda n: np.arange(0, count, n)
    return [joined([(wood(bark, form), bark_faces), cards(green, every(1), 1)]), cards(green, every(3), 1.6), cards(green, every(9), 2.5)]


# One flower model is one plant; the game deals its cards out over a drift of smaller ones (flower_drift.gd).
DRIFTS = dict(lupine=dict(plants=6, radius=0.52, leaves=17, blooms=2, cards=2, narrow=0.62, size=(0.68, 1.02)),
              peony=dict(plants=2, radius=0.34, leaves=84, blooms=8, cards=1, narrow=1.0, size=(0.82, 1.02)),
              summer_flowers=dict(plants=7, radius=0.36, leaves=13, blooms=5, cards=1, narrow=0.95, size=(0.75, 1.1)))


def drift(form):
    d, rng = DRIFTS[form], np.random.default_rng(LEAFY.index(form))
    c = next(c for name, c, _ in parts(PACK / f"landscape/{form}_0.glb") if name.endswith("foliage")).reshape(-1, 4, 11)
    high = (c[:, 0, 7] + c[:, 2, 7]) / 2 < 0.5
    leaves, blooms = np.flatnonzero(~high), np.flatnonzero(high)
    levels = [[], []]
    for plant in range(d["plants"]):
        turn, out = plant * 2.39996 + rng.uniform(-0.5, 0.5), d["radius"] * math.sqrt((plant + 0.25) / d["plants"])
        size, yaw = rng.uniform(*d["size"]) * (1 - 0.22 * out / d["radius"]), rng.uniform(0, math.tau)
        turned = np.array([[math.cos(yaw), 0, -math.sin(yaw)], [0, 1, 0], [math.sin(yaw), 0, math.cos(yaw)]])

        def put(level, card, wide, gain):
            k = c[card].copy()
            # Corners 0-1 and 2-3 are the card's two ends.
            middle = (k[:, :3] + k[[1, 0, 3, 2], :3]) / 2
            k[:, :3] = (middle + (k[:, :3] - middle) * wide) @ turned * size + [math.cos(turn) * out, 0, math.sin(turn) * out]
            k[:, 3:6] = k[:, 3:6] @ turned
            levels[level].append((leaf(k, form, gain), CARD))

        for far in (0, 1):
            start, count = rng.integers(len(leaves)), min(max(d["leaves"] // 4, 6), 14) if far else d["leaves"]
            for i in range(count):
                put(far, leaves[(start + i * len(leaves) // count) % len(leaves)], 2.4 if far else 1, 1.7)
            for i in range(max(2, d["blooms"] * 2 // 3) if far else d["blooms"]):
                first = blooms[rng.integers(len(blooms) // d["cards"]) * d["cards"]]
                for card in range(first, first + (1 if far else d["cards"])):
                    put(far, card, d["narrow"] * (1.9 if far else 1), 0.85)
    return [joined(level) for level in levels]


def solid(path):
    return joined([(np.hstack([c, np.ones((len(c), 1))]), f) for _, c, f in parts(path)])


def hedge(k):
    """A hedge's leaves turn about where they are anchored, along and across the row; the dark core's marks have 4 added."""
    out = []
    for level in ("", "_lod1", "_lod2"):
        path = PACK / f"landscape/hedge_{k}{level}.glb"
        [(_, c, f)], [(_, mark, _)] = parts(path), parts(path, "TEXCOORD_1")
        mark, c = mark[:, 6:8], leaf(c, "hedge")
        core = mark[:, 0] > 2
        along = mark[:, 0] - 4 * core
        assert abs(along).max() < 1 and abs(mark[:, 1]).max() < 1
        c[:, 11] = mark[:, 1] / 2 + 0.5
        out.append((np.hstack([c, (along / 4 + 0.5 * core)[:, None]]), f))
    return out


made = [(f, "leaves", shrub(f)) for f in SHRUBS] + [(f, "leaves", drift(f) if f in DRIFTS else shrub(f)) for f in FLOWERS]
made += [(f"hedge_{k}", "hedge", hedge(k)) for k in range(3)] + [(f"rock_{k}", "stone", [solid(PACK / f"rocks/rock_{k}.glb")]) for k in range(6)]
made += [(f"{what}_{k}", "wood", [solid(PACK / f"understory/{what}_{k}.glb")]) for what in ("stump", "trunk") for k in range(3)]
blob, table = b"", []
for name, look, levels in made:
    rows = []
    for c, f in levels:
        assert len(c) < 65536 and c[:, 8:11].max() <= 2
        corner = np.zeros(len(c), [("at", "<f4", 3), ("uv", "<f4", 2), ("normal", "i1", 4), ("colour", "u1", 4)])
        corner["at"], corner["uv"] = c[:, :3], c[:, 6:8]
        corner["normal"][:, :3] = np.round(c[:, 3:6] * 127)
        if look == "hedge":
            corner["normal"][:, 3] = np.round(c[:, 12] * 127)
        # Colours go up to two.
        corner["colour"] = np.round(np.hstack([c[:, 8:11] / 2, c[:, 11:12]]) * 255)
        rows.append(dict(at=len(blob), corners=len(c), triangles=len(f)))
        blob += corner.tobytes() + f.astype("<u2").tobytes()
        blob += bytes(-len(blob) % 4)
    table.append(dict(name=name, look=look, height=round(float(levels[0][0][:, 1].max()), 3), levels=rows))
(LOW / "plants.bin").write_bytes(blob)
json.dump(table, open(LOW / "plants.json", "w"), separators=(",", ":"))
for t in table:
    print(t["name"], t["height"], [r["triangles"] for r in t["levels"]])
print(len(blob) // 1024, "kB")
