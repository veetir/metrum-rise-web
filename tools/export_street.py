# SPDX-License-Identifier: GPL-3.0-or-later
"""python tools/export_street.py GAME. Merge the surfaces of each street model and level."""
import io, json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

MODELS = Path(sys.argv[1]) / 'godot/assets/models'
OUT = Path('public/street')
OUT.mkdir(parents=True, exist_ok=True)
POLES = ['SL-RES-STEEL', 'SL-RES-WOOD', 'SL-MAIN', 'SL-MEDIAN', 'SL-PATH']


def read(file):
    raw = file.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20+size])
    def data(i):
        a = doc['accessors'][i]
        view = doc['bufferViews'][a['bufferView']]
        n = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)[a['type']]
        t = {5121:'u1', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[a['componentType']]
        at = 28 + size + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(raw, t, n*a['count'], at).reshape(-1, n)
    def image():
        view = doc['bufferViews'][doc['images'][0]['bufferView']]
        start = 28 + size + view.get('byteOffset', 0)
        return Image.open(io.BytesIO(raw[start:start+view['byteLength']])).convert('RGB')
    return doc, data, image


def write(out, parts):
    # Millimetres, normal, linear colour and lens mask. One index list per model.
    vertices, indices = bytearray(), bytearray()
    for pos, norm, colour, index in parts:
        assert np.max(np.abs(pos)) < 32 and len(vertices)//16 + len(pos) < 65536
        indices.extend((index + len(vertices)//16).astype('<u2').tobytes())
        v = np.zeros((len(pos), 16), 'u1')
        v[:, :6] = np.rint(pos*1000).astype('<i2').view('u1')
        v[:, 8:11] = np.rint(norm*127).astype('i1').view('u1')
        v[:, 12:] = np.rint(np.clip(colour, 0, 1)*255)
        vertices.extend(v.tobytes())
    out.write(struct.pack('<II', len(vertices)//16, len(indices)//2))
    out.write(vertices + indices + bytes(-len(indices) % 4))


def pole(doc, data, node):
    assert set(node) == {'mesh', 'name'}
    for part in doc['meshes'][node['mesh']]['primitives']:
        attrs = part['attributes']
        material = doc['materials'][part['material']]
        pbr = material['pbrMetallicRoughness']
        c = np.array(pbr['baseColorFactor'][:3])
        grey = c @ [.2126, .7152, .0722]
        zinc = min(1, pbr['metallicFactor'] * 1.4)
        c = c*(1-zinc) + grey*zinc
        if material['name'] == 'pole' and zinc == 0:
            c = grey*np.array([1.75, 1.55, 1.35])
        yield data(attrs['POSITION']), data(attrs['NORMAL']), [*c, material['name']=='lamp'], data(part['indices'])


with (OUT/'poles.bin').open('wb') as out:
    for name in POLES:
        doc, data, _ = read(MODELS/'street_lights'/f'{name}.glb')
        for lod in range(3):
            node = next(n for n in doc['nodes'] if n['name']==f'{name}_LOD{lod}')
            write(out, pole(doc, data, node))

# road_signs.gd, in RoadSignKind order. Equal shapes share a batch and change only their print.
SIGNS = ['E1-1', 'E1-2', 'C32-30', 'C32-40', 'C32-50', 'C32-60', 'C32-80',
         'A1.1', 'A1.2', 'A2.1', 'A2.2',
         *(f'A3.{way}-{grade}' for way in (2, 1) for grade in range(8, 19, 2)),
         'A9', 'B5-D2', 'E1-B5-D2', 'C32-20', 'C32-70', 'C32-100', 'C32-120']
TILE = 256
atlas = Image.new('RGB', (6*TILE, 5*TILE))
front = np.array([0., 0., 1.])


def linear(rgb):
    c = np.array(rgb)
    return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)


def plate(name, slot, lift=False):
    doc, data, image = read(MODELS/'road_signs'/f'{name}.glb')
    assert doc['nodes'] == [dict(mesh=0, name=name)]
    part, im = doc['meshes'][0]['primitives'][0], image()
    pos, norm, uv = [data(part['attributes'][k]).copy() for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
    if lift:
        pos[:, 1] = np.where(pos[:, 1] < .001, 2.671, pos[:, 1]+.85)
    # The 2048 atlases hold 512 px tiles. A warning sign has a whole 512 px picture.
    face = (pos[:, 2] > .002) & (norm[:, 2] > .999)
    pixels = uv*im.width
    x, y = np.floor(pixels[face].mean(0)/512).astype(int)*512
    tile = im.crop((x, y, x+512, y+512)).resize((TILE, TILE), Image.Resampling.LANCZOS)
    atlas.paste(tile, (slot%6*TILE, slot//6*TILE))
    # Sample the metal swatch once. On printed faces RG is UV, B selects E1 on the shared pole.
    colour = np.zeros((len(pos), 4))
    colour[:, :3] = linear(np.asarray(im)[tuple(pixels.astype(int).T[::-1])]/255)
    colour[face, :2] = (pixels[face] - [x, y])/512
    colour[face, 2:] = [int(lift), 1]
    return pos, norm, colour, data(part['indices'])


def radial(angle):
    return np.array([math.cos(angle), math.sin(angle), 0.])


def polygon(normal, colour, *points):
    normal = normal/np.linalg.norm(normal)
    points = np.array(points)
    indices = []
    for i in range(1, len(points)-1):
        a, b = points[i:i+2]-points[0]
        indices.extend([0, i, i+1] if np.cross(a, b)@normal > 0 else [0, i+1, i])
    return points, np.tile(normal, (len(points), 1)), colour, np.array(indices)


def disc():
    origin = np.array([0, 1.65, .012])
    blue, grey, white = [*linear([0, 94/255, 184/255]), .5], [*linear([154/255, 159/255, 160/255]), 0], [1, 1, 1, .5]
    back = origin - front*.004
    for i in range(48):
        a, b = [radial(math.tau*j/48)*.3 for j in (i, i+1)]
        yield polygon(front, blue, origin, origin+a*.95, origin+b*.95)
        yield polygon(front, white, origin+a*.95, origin+a, origin+b, origin+b*.95)
        yield polygon(-front, grey, back, back+a, back+b)
    p = origin + front*.004
    for arrow in range(3):
        start = math.tau*arrow/3
        for i in range(12):
            a, b = [radial(start+j*1.35/12) for j in (i, i+1)]
            yield polygon(front, white, p+a*.19, p+b*.19, p+b*.14, p+a*.14)
        tip, t = p+b*.165, np.cross(front, b)
        yield polygon(front, white, tip+t*.09, tip-b*.075-t*.025, tip+b*.075-t*.025)


def marker():
    grey = [*linear([.86, .86, .84]), 0]
    black = [*linear([.05, .05, .055]), 0]
    reflector = [*linear([.93, .94, .95]), .5]
    outline = [(.036,.025), (.06,0), (.036,-.025), (-.036,-.025), (-.06,0), (-.036,.025)]
    rings = [[(x, y + (.35*x if y > 0 else 0), z) for x,z in outline] for y in (-.15, .67, .93, 1.05)]
    for low, high, paint in zip(rings, rings[1:], [grey, black, grey]):
        for i, (x,z) in enumerate(outline):
            a,b = outline[i-1]
            yield polygon([b-z, 0, x-a], paint, low[i-1], low[i], high[i], high[i-1])
    yield polygon([-.35, 1, 0], grey, *rings[-1])
    yield polygon(front, reflector, (-.025,.715,.028), (.025,.715,.028), (.025,.885,.028), (-.025,.885,.028))
    for h in (.745,.855):
        yield polygon(-front, reflector, *([0,h,-.028]+radial(i*math.tau/8)*.03 for i in range(8)))


def culvert():
    centre = np.array([0,.09,0])
    back, recess = -front*2.4, -front*.23
    for i in range(16):
        a, b = [radial(math.tau*j/16) for j in (i,i+1)]
        p,q,u,v = [centre+x*r for r in (.23,.18) for x in (a,b)]
        yield polygon(a+b, [.3,.3,.27,0], p,q,q+back,p+back)
        yield polygon(front, [.4,.39,.35,0], p,q,v,u)
        yield polygon(-a-b, [.19,.18,.16,0], u,v,v+recess,u+recess)
        yield polygon(front, [.035,.036,.032,0], centre+recess,u+recess,v+recess)


models, signs = {}, []
with (OUT/'signs.bin').open('wb') as out:
    for slot, name in enumerate(SIGNS + ['marker', 'culvert']):
        if name == 'marker':
            parts = marker()
        elif name == 'culvert':
            parts = culvert()
        elif name.endswith('B5-D2'):
            parts = [plate('B5', slot), *disc()]
            if name.startswith('E1'):
                parts.append(plate('E1-1', 0, True))
        else:
            parts = [plate(name, slot)]
        binary = io.BytesIO()
        write(binary, parts)
        shape = binary.getvalue()
        if shape not in models:
            models[shape] = len(models)
            out.write(shape)
        signs.append(models[shape])
atlas.save(OUT/'signs.webp', lossless=True, method=6)
Path('made').mkdir(exist_ok=True)
Path('made/signs.json').write_text(json.dumps(signs)+'\n')
