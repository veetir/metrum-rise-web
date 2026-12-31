# SPDX-License-Identifier: GPL-3.0-or-later
"""Map grids and 32 m plant squares, as read by World.load."""
import gzip
import numpy as np


def write(out, name, data):
    (out / (name + ".bin")).write_bytes(gzip.compress(data, compresslevel=6, mtime=0))


def pack(out, height, water, biome, trees, size):
    # Neighbouring heights are close. Group the high bytes of the differences.
    delta = np.diff(height.ravel(), prepend=np.uint16(0))
    write(out, "ground", delta.view("u1").reshape(-1, 2).T.tobytes() + water.tobytes() + biome.tobytes())
    side = int(size / 32)
    x, z, yaw, width, tall, model, tint = trees.T
    i, j = np.floor(x / 32), np.floor(z / 32)
    key = ((j + side / 2) * side + i + side / 2).astype(int)
    counts = np.bincount(key, minlength=side * side)
    assert len(counts) == side * side and counts.max() <= 65535
    order = np.argsort(key, kind="stable")
    # Keep each byte column together. Equal widths, common models and empty squares compress well.
    def rounded(a):
        return np.floor(a.astype("f8") + 0.5).astype("<u2")
    fields = [rounded(np.minimum((v - tile * 32) * 2048, 65535)) for v, tile in [(x, i), (z, j)]]
    fields.extend([rounded(yaw.astype("f8") * (65536 / (2 * np.pi))), rounded(width * 8192), rounded(tall * 8192),
                   rounded(model) + (rounded((tint.astype("f8") - 0.8) * 160) << 6)])
    columns = b"".join(v[order].view("u1").reshape(-1, 2).T.tobytes() for v in fields)
    write(out, "plants", counts.astype("<u2").tobytes() + columns)
