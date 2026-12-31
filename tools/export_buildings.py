# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's own buildings over: models without pictures, pictures once each, and one catalogue.

export_buildings.py GAME_FOLDER PACK...    The last pack wins; a building that is in none is left out.
"""
import hashlib, io, json, math, struct, sys, tomllib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

ROOTS = [*sorted((Path(sys.argv[1]) / "godot/bootstrap/mods").iterdir()), *map(Path, reversed(sys.argv[2:]))]
IDS = ["sairaala_ela", "autopesu", "katuvarikko", "jateasema", "leposyke", "medium_lot", "small_lot", "helipad"]
# What grows on zoned land.
GROWS = ["house_1", "house_2", "house_3", "house_4", "house_1_left", "house_1_right", "house_3_left", "house_3_right", "house_4_left", "house_4_right",
    "rowhouse_1", "rowhouse_2", "apartment_1", "apartment_2", "apartment_3", "apartment_4", "lamelli_8", "pistetalo_12",
    "kiosk_1", "barber_1", "hair_salon_1", "pharmacy_1", "grocery_store_1", "home_goods_store_1", "fuel_station_small_1", "service_station_1",
    "clinic_1", "office_1", "restaurant_1",
    "bakery_1", "joinery_1", "machine_shop_1",
    "food_processing_factory_1", "food_processing_factory_2", "machinery_factory_1", "machinery_factory_2", "components_factory_1", "electronics_plant_1",
    "furniture_factory_1", "paper_mill_1", "steel_mill_1", "neulamaki_halli", "neulamaki_pienhalli", "neulamaki_siipihalli", "neulamaki_yrityshalli", "teollisuushalli"]
# Only the simulation puts these up.
MORE = [f"{home}_level_{level}" for home in ["house_1", "house_1_left", "house_1_right", "house_2", "house_3", "house_3_left", "house_3_right", "house_4", "house_4_left", "house_4_right",
    "rowhouse_1", "rowhouse_2", "apartment_1", "apartment_2", "apartment_3", "apartment_4"] for level in (2, 3)] + [
    "apartment_5", "apartment_6", "grain_farm_1", "grain_farm_2", "coal_mine_1", "log_landing_1", "peat_works_1", "pulp_mill_1", "sawmill_1",
    "workshop_hall_1", "workshop_hall_2", "workshop_hall_3", "workshop_hall_4", "workshop_hall_5", "peat_power_plant_1", "power_plant_1", "power_plant_2",
    "cemetery_large_1", "church_1", "kivikirkko", "school_town_1", "university_1", "wastewater_plant_1", "water_plant_1"]
# Fences, garden props, graves, stacks of logs and the sign of a forest at work, by the folder's name; each of its colours is a look.
THINGS = ["boundary.*", "yard.*", "cemetery.*", "forestry.*"]
# A thing covers a pixel a metre at so many metres, and is drawn no farther than where it covers two, or a fence than 500 m.
PIXEL_M, FENCE_M = 935.3, 500
# People come out at the foot of a house's steps, this far from its door; from there the way to the front of the lot is free.
STEPS_M = 3.4
# The door of this one looks into the house.
SHUT = "house_4_left"
OUT = Path("public/buildings")
OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.iterdir():
    old.unlink()
pictures, materials, models = {}, [], {}
pool, saves = ThreadPoolExecutor(), []


def picture(raw, what, cut=False):
    """The picture's file name; the same picture is written once. Flat one-colour ones are left out. `cut` keeps where it is open."""
    im = Image.open(io.BytesIO(raw)).convert("RGBA" if cut else "RGB")
    if max(im.size) <= 8:
        return None
    key = hashlib.sha256(im.tobytes()).hexdigest()[:10]
    if key not in pictures:
        pictures[key] = f"{key}.webp"
        saves.append(pool.submit(im.save, OUT / pictures[key], quality=92 if what == "normal" else 86, method=6, exact=cut))
    return pictures[key]


def number(made):
    made = {k: v for k, v in made.items() if v}
    if made not in materials:
        materials.append(made)
    return materials.index(made)


def model(path, garden=None):
    """Writes a model with its materials numbered as in the catalogue; returns its file name, its height and the numbers by name. A garden plant's pictures lie beside it under the name of its kind."""
    raw = path.read_bytes()
    key = hashlib.sha256(raw).hexdigest()
    if key in models:
        return models[key]
    size = struct.unpack("<I", raw[12:16])[0]
    j, body = json.loads(raw[20 : 20 + size]), raw[28 + size :]
    view = lambda i: body[(v := j["bufferViews"][i]).get("byteOffset", 0) : v.get("byteOffset", 0) + v["byteLength"]]

    def image(ref, what, cut=False):
        if not ref:
            return None
        i = j["images"][j["textures"][ref["index"]]["source"]]
        return picture(view(i["bufferView"]) if "bufferView" in i else (path.parent / i["uri"]).read_bytes(), what, cut)

    names, called = [], {}
    for m in j["materials"]:
        p = m.get("pbrMetallicRoughness", {})
        colour = p.get("baseColorFactor", [1, 1, 1, 1])
        glow, cut = m.get("emissiveFactor", [0, 0, 0]), m.get("alphaCutoff", 0.5) if m.get("alphaMode") == "MASK" else 0
        windows = image(m.get("emissiveTexture"), "windows")
        made = dict(colour=[round(c, 4) for c in colour[:3]], rough=round(p.get("roughnessFactor", 1), 3), metal=round(p.get("metallicFactor", 1), 3),
                    albedo=image(p.get("baseColorTexture"), "albedo", bool(cut)), cut=round(cut, 3), orm=image(p.get("metallicRoughnessTexture"), "orm"),
                    normal=image(m.get("normalTexture"), "normal"), windows=windows,
                    lamp=any(glow) and not windows, clear=round(1 - colour[3], 3) if m.get("alphaMode") == "BLEND" else 0, thin=bool(m.get("doubleSided")))
        if garden:
            made.update(rough=1, metal=0, thin=bool(cut), leaf=bool(cut), **{k: picture((path.parent / f"{garden}{'_cutout' * bool(cut)}_{k}.{'dds' if cut and k == 'albedo' else 'png'}").read_bytes(), k, bool(cut) and k == "albedo") for k in ("albedo", "orm", "normal")})
        names.append(dict(name=str(number(made))))
        called[m.get("name")] = int(names[-1]["name"])
    views, blob = [], b""
    for a in j["accessors"]:
        part = view(a["bufferView"])
        old = j["bufferViews"][a["bufferView"]]
        views.append({**{k: v for k, v in old.items() if k in ("target", "byteStride")}, "buffer": 0, "byteOffset": len(blob), "byteLength": len(part)})
        a["bufferView"] = len(views) - 1
        blob += part + bytes(-len(part) % 4)
    for k in ("images", "textures", "samplers", "extensionsUsed", "extensionsRequired"):
        j.pop(k, None)
    j.update(materials=names, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    head = json.dumps(j, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    name = path.name if not (OUT / path.name).exists() else f"{key[:6]}_{path.name}"
    (OUT / name).write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(head) + len(blob), len(head), b"JSON") + head + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    top = max(j["accessors"][p["attributes"]["POSITION"]]["max"][1] for m in j["meshes"] for p in m["primitives"])
    models[key] = name, top, called
    return models[key]


buildings = {}
for id in IDS + GROWS + MORE:
    folder = next((f for root in ROOTS for f in root.glob(f"assets/building.*.{id}")), None)
    if not folder:
        continue
    d = tomllib.loads((folder / "asset.toml").read_text())
    b, parts, top = d["building"], [], 0
    schemes = b.get("appearance", {}).get("schemes", []) if id not in IDS else []
    looks = [{} for _ in schemes]
    for p in d["mesh_parts"]:
        turn = p.get("rotation_degrees", [0, 0, 0])
        assert not turn[0] and not turn[2] and p.get("scale", 1) == 1 and not any(p.get("pivot_offset", [])), p["name"]
        lods = []
        for i, l in enumerate(p["lods"]):
            file, high, called = model(folder / l["file"])
            for scheme, look in zip(schemes, looks):
                for o in scheme["overrides"]:
                    if o["part"] != p["name"]:
                        continue
                    old = called[o["materials"][i]]
                    new = {**materials[old], **{k: picture((folder / o[k]).read_bytes(), k) for k in ("albedo", "orm", "normal") if k in o}}
                    assert look.get(str(old), number(new)) == number(new), (id, o["part"])
                    look[str(old)] = number(new)
            top = max(top, high + p["position"][1])
            lods.append(dict(file=file, to=l.get("distance_max_m", 0)))
        parts.append(dict(at=p["position"], turn=round(math.radians(turn[1]), 4), lods=lods))
    anchors = d.get("anchors", [])
    buildings[id] = dict(
        name=d["display_name"], wide=b["lot_width_cells"] * 10, deep=b["lot_depth_cells"] * 10, top=round(top, 2), parts=parts,
        paved=[dict(of=s["material"], ring=s["vertices"]) for s in d.get("site_surfaces", [])],
        bays=[dict(at=[a["position"][0], a["position"][2]], forward=[a["forward"][0], a["forward"][2]], wide=a["width_m"], long=a["length_m"]) for a in anchors if a["type"] == "parking"],
        doors=[[round(a["position"][i] + a["forward"][i] * (STEPS_M if b.get("zone_type") == "residential" and b["density"] == "low" else 0.6), 2) for i in (0, 2)] for a in anchors if a["type"] == "entrance" and id != SHUT],
        gates=[dict(x=a["position"][0], wide=a["width_m"]) for a in anchors if a["type"] == "driveway"],
        **({"use": dict(residential="home", commercial="shop", industrial="industrial")[b["zone_type"]] + ("" if b["zone_type"] == "industrial" else "_" + b["density"])} if id in GROWS else {}),
        **({"looks": [{k: v for k, v in l.items() if int(k) != v} for l in looks]} if looks else {}))

things, lenses = {}, set()
for folder in sorted({f.name: f for root in reversed(ROOTS) for kind in THINGS for f in root.glob(f"assets/prop.{kind}")}.values()):
    d, id = tomllib.loads((folder / "asset.toml").read_text()), folder.name.split(".")[-1]
    prop, lods, looks = d["prop"], [], []
    line, own = prop.get("line"), next((prop[k] for k in ("line", "yard", "grave_row", "pile") if k in prop), {})
    end = min(FENCE_M if line else 2 * PIXEL_M, max(prop["bounding_size_m"]) * PIXEL_M / 2)
    names = own.get("variants", [])
    for l in d["lods"]:
        file, top, called = model(folder / l["file"])
        if own.get("lamp"):
            lenses.update(materials[i]["windows"] for i in called.values() if "windows" in materials[i])
        lods.append(dict(file=file, to=round(min(l.get("distance_max_m", end), end), 1)))
        for i, variant in enumerate(names):
            looks += [{}] * (i + 1 - len(looks))
            for name, old in called.items():
                new = dict(materials[old], albedo=picture((folder / f"{name}_albedo_{variant}.png").read_bytes(), "albedo", "cut" in materials[old]))
                looks[i] = {**looks[i], str(old): number(new)}
    lods = [l for i, l in enumerate(lods) if not i or lods[i - 1]["to"] < l["to"]]
    things[id] = dict(name=d["display_name"], wide=0, deep=0, top=prop["bounding_size_m"][1], parts=[dict(at=[0, 0, 0], turn=0, lods=lods)], paved=[], bays=[], doors=[], gates=[],
        **({"looks": [{k: v for k, v in l.items() if int(k) != v} for l in looks]} if looks else {}))
# Garden trees and bushes: each next model from where the plant is so many pixels high.
garden = Path(sys.argv[1]) / "godot/assets/models/vegetation/garden"
for m in json.loads((garden / "garden.json").read_text())["members"]:
    if not m.get("reserved"):
        ends = [t["switch_px"] for t in m["tiers"][1:]] + [4]
        lods = [dict(file=model(garden / t["file"], m["family"])[0], to=round(m["height_m"] * PIXEL_M / px, 1)) for t, px in zip(m["tiers"], ends)]
        things[m["name"]] = dict(name=m["name"], wide=0, deep=0, top=m["height_m"], parts=[dict(at=[0, 0, 0], turn=0, lods=lods)], paved=[], bays=[], doors=[], gates=[])
for save in saves:
    save.result()
Path("made").mkdir(exist_ok=True)
# The same lens can be a part of a building or a prop of its yard, in several colours.
for material in materials:
    if material.get("windows") in lenses:
        material["lens"] = True
text = json.dumps(dict(materials=materials, buildings=buildings, things=things), indent=1, ensure_ascii=False)
Path("made/catalogue.json").write_text(text + "\n")
left = [id for id in IDS + GROWS + MORE if id not in buildings]
if left:
    print("in none of the packs:", *left)
print(len(materials), "materials", len(pictures), "pictures", len(models), "models", round(sum(f.stat().st_size for f in OUT.iterdir()) / 1e6, 1), "MB")
