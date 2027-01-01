# SPDX-License-Identifier: GPL-3.0-or-later
"""Brings the game's own sounds over as Opus, one file a variant, with how each event plays. export_sounds.py GAME_DIR OUT_DIR"""
import json, re, subprocess, sys
from pathlib import Path
source, out = Path(sys.argv[1]) / "godot/assets/sounds", Path(sys.argv[2])
EVENTS = ["ui.click", "ui.error", "ui.tool_select", "ui.undo", "ui.redo", "ui.phone",
          "world.road_place", "world.building_place", "world.building_complete", "world.bulldoze", "world.tree_plant", "world.zone_paint",
          "ambience.forest.birds", "ambience.trees.near", "ambience.open.near", "ambience.water.near", "ambience.shore.near", "ambience.homes.near",
          "world.drive.jet_engine", "world.drive.jet_water", "world.drive.scooter_wind", "world.drive.hull_slap"]
# What the driven car is heard doing.
EVENTS += [f"world.drive.{kind}_{load}.{rpm}" for kind, revs in (("car", (950, 2000, 3300, 4900, 6800)), ("truck", (600, 1050, 1600, 2300))) for load in ("on", "off") for rpm in revs]
EVENTS += ["world.drive." + name for name in """screech brake_skid scrub dirt grass forest rock sand mire gravel_roll gravel_slide soft_slide sand_slide water_drive tyres_slow tyres_mid tyres_fast
           wind scrape wind_rush trees_pass body_rattle body_scrape_soft body_scrape_hard body_bottom_out body_creak body_rebound body_spring_firm body_spring_soft body_stones shift crash crash_heavy knock bump
           kerb_soft kerb_firm wall_1 wall_2 wall_3 rock_1 rock_2 rock_3 wood_1 wood_2 wood_3 pole_1 pole_2 pole_3 sign_1 sign_2 fence_1 fence_2 hedge ditch water_in car_horn truck_horn""".split()]
EVENTS += ["world.drive." + name for name in "heli_rotor heli_low heli_rush heli_cruise heli_grass heli_water heli_ground heli_trees cut_0 cut_1 cut_2 cut_3".split()]
# Vehicles that work, and the e-scooter.
EVENTS += ["world.drive." + name for name in "siren siren_fast air_horn sweeper_brush sweeper_fan hub regen small_roll small_scrub small_kerb bell".split()]
# On foot, and the doors.
EVENTS += [f"world.footstep{ground}" for ground in ("", "_water", "_gravel", "_forest", "_grass")] + [f"world.drive.door_{kind}_{way}" for kind in ("car", "truck", "van", "sweeper", "heli", "rear") for way in ("open", "close")]
# The city: engines that pass, shops, industry and the far town, and what people do at home.
EVENTS += ["world.car", "world.truck", "ambience.shops.near", "ambience.industry.near", "ambience.city.near"] + ["world.home." + what for what in "dog door chores mower yard magpie".split()]
# Rain, and a wheel through a puddle.
EVENTS += ["weather.rain." + name for name in "far ground ground_drop leaves leaves_drop roof roof_drop".split()] + ["world.drive.puddle_car", "world.drive.puddle_scooter"]
# What a job tells.
EVENTS += ["world.taxi.paid", "world.taxi.pickup"]
EVENTS += ["world.startled_man", "world.startled_woman"]
credited = set((source / "credits.txt").read_text().split())
out.mkdir(parents=True, exist_ok=True)
table = {}
for event in EVENTS:
    folder = source / event.replace(".", "/")
    if event not in credited or (folder / "source.txt").exists():
        sys.exit(f"{event} is not ours to ship")
    told = dict(re.findall(r"^(\w+)=([^;\s]+)", (folder / "event.cfg").read_text(), re.M))
    files = sorted(f for f in folder.iterdir() if f.suffix in (".wav", ".ogg"))
    if not files:
        sys.exit(f"{event} has no sound")
    # One that is here already stays as it is.
    for i, f in enumerate(files):
        (out / f"{event}.{i}.ogg").exists() or subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f, "-map_metadata", "-1", "-c:a", "libopus", "-b:a", "96k", out / f"{event}.{i}.ogg"], check=True)
    table[event] = dict(count=len(files), db=float(told.get("volume_db", 0)), detune=float(told.get("pitch_semitones", 0)),
                        loop=told.get("loop") == "true", rest=float(told.get("cooldown_ms", 0)) / 1000)
(out / "sounds.json").write_text(json.dumps(table, indent=1) + "\n")
