# SPDX-License-Identifier: GPL-3.0-or-later
"""Writes a Metrum Rise save as the browser version's world files.

export_world.py SAVE.sqlite PLANTS.f32 OUT_DIR X Z HEADING [PIVOT_X Y Z YAW PITCH RANGE]
PLANTS.f32 is the game's own get_decorative_tree_patch over the whole map, six floats a plant.
"""
import json, sqlite3, sys
from pathlib import Path
import numpy as np
from pack_world import pack

save, plants, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
db = sqlite3.connect(f"file:{save}?mode=ro", uri=True)
width_m, cell, chunk_m = db.execute("select width_m, terrain_cell_m, terrain_chunk_m from world_config").fetchone()
n, _, blob = db.execute("select * from terrain_state").fetchone()
height = np.frombuffer(blob, "<f4").reshape(n, n).copy()
depth = np.frombuffer(db.execute("select baseline_depth_blob_f32_le from water_state").fetchone()[0], "<f4").reshape(n, n)
half = width_m / 2
chunk = int(chunk_m / cell)

# Roads: centre lines only. The browser version lays them and shapes the ground itself.
roads = []
for e in db.execute("select edge_id, start_node, end_node, sidewalks, gravel from network_edges"):
    pts = np.array(db.execute("select x, z from network_edge_geometry where edge_id=? and physical=0 order by point_index", (e[0],)).fetchall(), "f4")
    if len(pts) < 2:
        continue
    roads.append(dict(a=e[1], b=e[2], kind="gravel" if e[4] else "street" if e[3] else "country",
                      points=[round(float(v), 3) for v in pts.reshape(-1)]))

# The water's surface, run on under the shore so that the ground cuts it.
surface = np.where(depth > 0, height + depth, 0)
known = depth > 0
for _ in range(3):
    total, count = np.zeros((n, n)), np.zeros((n, n))
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            k = np.roll(known, (dz, dx), (0, 1))
            if dz:
                k[0 if dz == 1 else -1, :] = False
            if dx:
                k[:, 0 if dx == 1 else -1] = False
            total += np.where(k, np.roll(surface, (dz, dx), (0, 1)), 0)
            count += k
    grow = ~known & (count > 0)
    surface[grow] = (total / np.maximum(count, 1))[grow]
    known |= grow

low, high = float(height.min()) - 1, float(height.max()) + 1
quantize = lambda a: np.clip((a - low) / (high - low) * 65535, 0, 65535).round().astype("<u2")
wet = quantize(np.where(known, surface, low))
wet[~known] = 0


biome = np.zeros((n, n), "u1")
for cx, cz, w, h, b in db.execute("select * from biome_chunks"):
    a = np.frombuffer(b, "u1").reshape(h, w)[: n - cz * chunk, : n - cx * chunk]
    biome[cz * chunk : cz * chunk + a.shape[0], cx * chunk : cx * chunk + a.shape[1]] = a


# Trees: the game's variants on their models (tree_species.gd canopy_model).
# The models are numbered as in src/world/plants.ts.
LOW_FIRST = 21
# Garden plants by the game's variant; hedges stay behind with the houses they belong to.
YARD = {**{6 + i: i for i in range(6)}, 15: 6, 16: 7, 18: 8, 19: 9, 20: 10}
p = np.fromfile(plants, "<f4").reshape(-1, 6)
packed = p[:, 5].astype(int)
rng = np.random.default_rng(7)
kind, pin = packed & 3, ((packed >> 2) & 127) - 1
canopy = kind < 2
pin[canopy & (pin < 0)] = rng.integers(12, size=np.sum(canopy & (pin < 0)))
minor = pin % 3 == 2
index = np.where(minor, pin // 3, pin // 3 * 2 + pin % 3)
model = np.where(pin >= 12, pin, kind * 6 + minor * 3 + index % 3)
for variant, item in YARD.items():
    model[(kind == 2) & (pin == variant)] = LOW_FIRST + item
rock = kind == 3
model[rock] = LOW_FIRST + 14 + np.where(pin[rock] < 0, rng.integers(6, size=rock.sum()), pin[rock])
p[rock & (pin >= 9), 4] = 1  # Fallen trunks use this field for slope.
keep = (canopy | rock | np.isin(pin, list(YARD))) & (p[:, 4] > 0)
x, _, z, yaw, width, _ = p[keep].T
# Centimetres on the ground, one turn in 256, one part in 128 of a tree's height.
tall = width * np.where(canopy[keep], 0.82 + rng.random(len(x)) * 0.42, 1)
tint = 1 + np.where(canopy[keep], 0.36, 0.24) * (rng.random(len(x)) - 0.5)
trees = np.stack([np.floor(x * 32) / 32, np.floor(z * 32) / 32, np.round(yaw * 128 / np.pi) * np.pi / 128,
                  np.round(width * 128) / 128, np.round(tall * 128) / 128, model[keep], tint], axis=1)
pack(out, quantize(height), wet, biome, trees, width_m)

x, z, heading, *home = map(float, sys.argv[4:])
view = home or db.execute("select pivot_x, pivot_y, pivot_z, yaw, pitch, distance from camera_state").fetchone()
lakes = surface[depth > 0.5]
json.dump(dict(size=width_m, cell=cell, samples=n, low=low, high=high, lake=float(np.median(lakes)),
               trees=len(trees), roads=roads, start=dict(x=x, z=z, heading=heading), home=[round(v, 4) for v in view]), open(out / "world.json", "w"))
print(f"{n}x{n} ground {low:.1f}..{high:.1f} m, lake {np.median(lakes):.2f}, {len(trees)} trees, {len(roads)} roads")
print("water levels", np.percentile(lakes, [0, 10, 50, 90, 100]).round(2), "biomes", dict(zip(*[a.tolist() for a in np.unique(biome, return_counts=True)])))
j, i = np.unravel_index(np.argmax(depth), depth.shape)
print("deepest", i * cell - half, j * cell - half, depth.max())
