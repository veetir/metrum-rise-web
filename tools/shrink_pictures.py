# SPDX-License-Identifier: GPL-3.0-or-later
"""Smaller copies of the few pictures that `phone_pictures.py` leaves alone, for phones: `src/render/pictures.ts` reads them from public/phone. Run it after an export."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

ROOT, OUT = Path(__file__).resolve().parent.parent / "public", Path("public/phone")
# Folder, and the longest side its pictures may have.
SIZES = {"cars/close": 512, "low": 1024}


def shrink(job: tuple[Path, int]) -> int:
    source, longest = job
    target = OUT / source.relative_to(ROOT)
    target.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(source) as picture:
        share = min(1, longest / max(picture.size))
        size = tuple(max(1, round(side * share)) for side in picture.size)
        # The parts are shrunk one by one: what is clear still has a colour, and it must not turn black.
        parts = [part.resize(size, Image.LANCZOS) for part in picture.split()]
        Image.merge(picture.mode, parts).save(target, "WEBP", quality=88, method=4, exact=True)
    return target.stat().st_size


jobs = [(p, longest) for folder, longest in SIZES.items() for p in sorted((ROOT / folder).glob("*.webp"))]
with ThreadPoolExecutor(4) as pool:
    print(f"{len(jobs)} pictures, {sum(pool.map(shrink, jobs)) / 1e6:.1f} MB")
