# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's near people over: their shape, bones and the clips that the player and the crews use.

export_figures.py GAME_FOLDER    (run from the root of this project)
"""
import json, struct, sys
from pathlib import Path

SOURCE, OUT = Path(sys.argv[1]) / "godot/assets/models/people", Path("public/people")
OUT.mkdir(parents=True, exist_ok=True)
PLAYER, CREW = {"stand", "walk", "run", "board_left", "climb_left", "van_left", "sweeper_left", "helicopter", "lie", "lie_left", "ache"}, {"stand", "walk", "run", "pull"}
WHO = {"man": PLAYER | {"climb", "push", "pull"}, "woman": PLAYER, "bearer": CREW | {"carry", "board", "board_left"}, "medic_man": CREW | {"push"}, "medic_woman": CREW | {"push"}, "rider": {"stand"}}
for name, clips in WHO.items():
    raw = (SOURCE / f"{name}.glb").read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]
    j["animations"] = [a for a in j["animations"] if a["name"] in clips]
    assert len(j["animations"]) == len(clips), name
    # Only what is still named goes along.
    used = lambda: [p for m in j["meshes"] for p in (m["primitives"])]
    marks = [(p["attributes"], k) for p in used() for k in p["attributes"]] + [(p, "indices") for p in used()] + [(s, "inverseBindMatrices") for s in j["skins"]] + [(s, k) for a in j["animations"] for s in a["samplers"] for k in ("input", "output")]
    keep, out, views, accessors = {}, bytearray(), [], []
    for holder, key in marks:
        i = holder[key]
        if i not in keep:
            a = dict(j["accessors"][i])
            view = dict(j["bufferViews"][a["bufferView"]])
            assert "byteStride" not in view and not a.get("byteOffset"), name
            start = view.get("byteOffset", 0)
            view["byteOffset"], view["buffer"] = len(out), 0
            out += body[start : start + view["byteLength"]] + bytes(-view["byteLength"] % 4)
            a["bufferView"] = len(views)
            views.append(view)
            keep[i] = len(accessors)
            accessors.append(a)
        holder[key] = keep[i]
    j["accessors"], j["bufferViews"], j["buffers"] = accessors, views, [{"byteLength": len(out)}]
    text = json.dumps(j, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    made = struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(out)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(out), 0x004E4942) + out
    (OUT / f"{name}.glb").write_bytes(made)
    print(name, len(made) // 1024, "KB")
