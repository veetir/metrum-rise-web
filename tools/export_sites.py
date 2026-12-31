# SPDX-License-Identifier: GPL-3.0-or-later
"""python tools/export_sites.py GAME. The models of the building sites, in the order of src/play/sites.ts.

What stands where on each kind of building's site comes from the simulation's own planner:
metrum-web sites public/sites PACK... (rust/web/tool of the game).
"""
import json, struct, sys
from pathlib import Path
import numpy as np

MODELS = Path(sys.argv[1]) / 'godot/assets/models/construction'
OUT = Path('public/sites')
OUT.mkdir(parents=True, exist_ok=True)
DIGGER = ['digger', 'house', 'boom', 'stick', 'bucket', 'boom_ram_l_barrel', 'boom_ram_l_rod', 'boom_ram_r_barrel',
          'boom_ram_r_rod', 'stick_ram_barrel', 'stick_ram_rod', 'bucket_ram_barrel', 'bucket_ram_rod']
PARTS = [f'digger/{part}' for part in DIGGER] + [f'digger_low/{part}' for part in DIGGER[:5]]
PARTS += ['crane_base', 'crane_section', *(f'crane_top/crane_{part}' for part in ('top', 'trolley', 'rope', 'hook')), 'site_load']
for name in ('hut', 'toilet', 'skip', 'bricks', 'blocks', 'timber', 'fence'):
    PARTS += [f'site_{name}', f'site_{name}_low']
PARTS += ['site_stair', 'site_mixer', 'site_rebar', 'site_lamp', 'site_barrow', 'hard_hat']
# The jib is longer than the 32 m that a corner can be off, so this one is kept at half its size.
HALF = 'crane_top/crane_top'
files = {}


def read(name):
    if name not in files:
        raw = (MODELS / f'{name}.glb').read_bytes()
        size = struct.unpack_from('<I', raw, 12)[0]
        files[name] = json.loads(raw[20:20+size]), raw[28+size:]
    return files[name]


def part(path):
    file, _, node = path.partition('/')
    doc, body = read(file)
    mesh = next(n['mesh'] for n in doc['nodes'] if n['name'] == node) if node else doc['nodes'][0]['mesh']
    [shape] = doc['meshes'][mesh]['primitives']

    def data(i):
        a = doc['accessors'][i]
        view = doc['bufferViews'][a['bufferView']]
        wide, kind = dict(SCALAR=1, VEC3=3, VEC4=4)[a['type']], {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(body, kind, wide*a['count'], view.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, wide)

    at = shape['attributes']
    return data(at['POSITION']), data(at['NORMAL']), data(at['COLOR_0'])[:, :3] / 65535, data(shape['indices'])[:, 0]


def heap(side=16):
    """A heap one metre in radius, uneven round its foot (buildings.gd)."""
    def corner(x, z):
        px, pz = 2*x/side - 1, 2*z/side - 1
        foot = 1 + .12*np.sin(np.arctan2(pz, px)*3)
        rough = .022*(np.sin(x*12.99 + z*78.23)*43758.5 % 1) - .013
        return px, max(0, (1 - np.hypot(px, pz)*foot)*.62) + rough, pz
    pos = np.array([corner(x, z) for z in range(side+1) for x in range(side+1)])
    index = np.array([[i, i+side+1, i+1, i+1, i+side+1, i+side+2] for z in range(side) for x in range(side) for i in [z*(side+1)+x]]).reshape(-1, 3)
    norm = np.zeros_like(pos)
    a, b, c = pos[index].transpose(1, 0, 2)
    for k in range(3):
        np.add.at(norm, index[:, k], np.cross(b-a, c-a))
    return pos, norm/np.linalg.norm(norm, axis=1, keepdims=True), np.ones_like(pos), index.ravel()


def box():
    pos, norm, index = [], [], []
    for axis in range(3):
        for side in (-1, 1):
            n = np.roll([side, 0, 0], axis)
            u, v = np.roll(n*side, 1), np.roll(n*side, 2)
            i = len(pos)
            pos += [(n + a*u + b*v)/2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            norm += [n]*4
            index += [i, i+1, i+2, i, i+2, i+3] if side > 0 else [i, i+2, i+1, i, i+3, i+2]
    return np.array(pos), np.array(norm), np.ones((24, 3)), np.array(index)


with (OUT/'models.bin').open('wb') as out:
    for path in ['box', 'heap', *PARTS]:
        pos, norm, colour, index = box() if path == 'box' else heap() if path == 'heap' else part(path)
        if path == HALF:
            pos = pos/2
        # The layout of tools/export_street.py: millimetres, normal, linear colour. Whitest of the lamp is its glass.
        assert np.abs(pos).max() < 32.7 and len(pos) < 65536, path
        lit = (colour.min(1) > .6) if path == 'site_lamp' else np.zeros(len(pos))
        v = np.zeros((len(pos), 16), 'u1')
        v[:, :6] = np.rint(pos*1000).astype('<i2').view('u1').reshape(-1, 6)
        v[:, 8:11] = np.rint(norm*127).astype('i1').view('u1').reshape(-1, 3)
        v[:, 12:15] = np.rint(np.clip(colour, 0, 1)*255)
        v[:, 15] = lit*255
        out.write(struct.pack('<II', len(pos), len(index)) + v.tobytes() + index.astype('<u2').tobytes() + bytes(len(index) % 2 * 2))
print(', '.join(f"'{p.split('/')[-1]}{'_low' if p.startswith('digger_low') else ''}'" for p in ['box', 'heap', *PARTS]))
