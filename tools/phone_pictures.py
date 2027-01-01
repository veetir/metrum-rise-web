# SPDX-License-Identifier: GPL-3.0-or-later
"""Pictures for phones, in the form their graphics cards read (ASTC): `src/render/pictures.ts` takes them from public/phone. Run it after an export.

usage: phone_pictures.py ASTCENC   (https://github.com/ARM-software/astc-encoder)
A file is width, height and the side of a block, each 16 bits, and the blocks of every size of the picture, the largest first."""
import json
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT, OUT = Path(__file__).resolve().parent.parent / "public", Path("public/phone")
ENCODER = sys.argv[1]
# Folder, the longest side its pictures may have and the side of a block. The largest size has to be whole blocks.
SIZES = {"buildings": (240, 6), "cars": (240, 6), "cars/special": (480, 6), "trees": (510, 6), "floor": (510, 6), "ground": (1020, 6)}
# The longest side of leaves and signs, whose edges would go in larger blocks.
FINE = {"trees": 512, "floor": 512, "low": 1024, "street": 1024}
# How a house shines and where it is rough shows less than its colours.
FAINT, LOOKS = 120, json.loads((ROOT.parent / "made/catalogue.json").read_text())["materials"]
faint = {ROOT / "buildings" / look[k] for look in LOOKS for k in ("orm", "normal") if look.get(k)} - {ROOT / "buildings" / look[k] for look in LOOKS for k in ("albedo", "windows") if look.get(k)}


def linear(a: np.ndarray) -> np.ndarray:
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def shown(a: np.ndarray) -> np.ndarray:
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 0) ** (1 / 2.4) - 0.055)


def filled(colours: np.ndarray, clear: np.ndarray) -> np.ndarray:
    """The colours, with those of the nearest leaves where the picture is clear."""
    levels = [np.dstack([colours * clear[..., None], clear])]
    while levels[-1].shape[0] > levels[0].shape[0] // 64:
        a = levels[-1]
        levels.append((a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4)
    under = levels[-1]
    for level in reversed(levels[:-1]):
        under = under.repeat(2, 0).repeat(2, 1)
        under = level + under * (1 - np.minimum(level[..., 3:], 1))
    return under[..., :3] / np.maximum(under[..., 3:], 1e-6)


def halved(a: np.ndarray) -> np.ndarray:
    for axis in (0, 1):
        n = a.shape[axis]
        if n > 1:
            half = np.take(a, range(0, n // 2 * 2), axis)
            a = (np.take(half, range(0, n // 2 * 2, 2), axis) + np.take(half, range(1, n // 2 * 2, 2), axis)) / 2
    return a


def write(target: Path, picture: np.ndarray, block: int, colour: bool) -> int:
    """`picture`: red, green, blue and clearness, 0 to 1."""
    high, wide = picture.shape[:2]
    assert wide % block == 0 and high % block == 0, target
    level = np.dstack([linear(picture[..., :3]) if colour else picture[..., :3], picture[..., 3]])
    out = [struct.pack("<3H", wide, high, block)]
    with tempfile.TemporaryDirectory() as folder:
        while True:
            seen = np.dstack([shown(level[..., :3]) if colour else level[..., :3], level[..., 3]])
            Image.fromarray((seen * 255 + 0.5).clip(0, 255).astype(np.uint8), "RGBA").save(f"{folder}/a.png")
            subprocess.run([ENCODER, "-cs" if colour else "-cl", f"{folder}/a.png", f"{folder}/a.astc", f"{block}x{block}", "-medium", "-silent", "-j", "1"], check=True)
            out.append(Path(f"{folder}/a.astc").read_bytes()[16:])
            if max(level.shape[:2]) == 1:
                break
            level = halved(level)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(b"".join(out))
    return target.stat().st_size


def shrink(job: tuple[Path, int, int, bool]) -> int:
    source, longest, block, colour = job
    with Image.open(source) as picture:
        share = min(1, longest / max(picture.size))
        size = tuple(max(1, round(side * share / block)) * block for side in picture.size)
        # The parts are shrunk one by one: what is clear still has a colour, and it must not turn black.
        parts = [np.asarray(part.resize(size, Image.LANCZOS)) for part in picture.convert("RGBA").split()]
    return write((OUT / source.relative_to(ROOT)).with_suffix(".astc"), np.dstack(parts).astype(np.float64) / 255, block, colour)


def trees() -> int:
    """The trees stay whole, or thin tops go missing."""
    seen, facing = (np.asarray(Image.open(ROOT / f"impostors/trees_{name}.webp").convert("RGBA")).astype(np.float64) / 255 for name in ("albedo", "normal"))
    clear = seen[..., 3]
    whole = write(OUT / "impostors/trees_albedo.astc", np.dstack([filled(seen[..., :3], clear), clear]), 4, True)
    return whole + write(OUT / "impostors/trees_normal.astc", np.dstack([halved(filled(facing[..., :3], clear)), halved(np.ones_like(clear))]), 4, False)


def fine(job: tuple[Path, int]) -> int:
    source, longest = job
    with Image.open(source) as picture:
        share = min(1, longest / max(picture.size))
        size = tuple(max(1, round(side * share / 4)) * 4 for side in picture.size)
        parts = [np.asarray(part.resize(size, Image.LANCZOS)) for part in picture.convert("RGBA").split()]
    return write((OUT / source.relative_to(ROOT)).with_suffix(".astc"), np.dstack(parts).astype(np.float64) / 255, 4, True)


def clear(path: Path) -> bool:
    with Image.open(path) as picture:
        return "A" in picture.getbands()


def main() -> None:
    leaves = [(p, longest) for folder, longest in FINE.items() for p in sorted((ROOT / folder).glob("*.[wp][en][bg]*")) if folder in ("low", "street") or clear(p)]
    colours = {ROOT / "buildings" / look[k] for look in LOOKS for k in ("albedo", "windows") if look.get(k)}
    jobs = [(p, FAINT if p in faint else longest, block, p in colours if folder == "buildings" else not p.stem.endswith("_orm")) for folder, (longest, block) in SIZES.items() for p in sorted((ROOT / folder).glob("*.[wp][en][bg]*")) if (p, FINE.get(folder)) not in leaves]
    with ThreadPoolExecutor(6) as pool:
        print(f"{len(jobs) + len(leaves) + 2} pictures, {(trees() + sum(pool.map(fine, leaves)) + sum(pool.map(shrink, jobs))) / 1e6:.1f} MB")


main()
