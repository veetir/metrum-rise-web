# Credits

Metrum Rise in the browser is a port of Metrum Rise, copyright © 2026 the Metrum Rise authors
(Juha Kekalainen, Veeti Reis), and is free software under the GNU General Public License,
version 3 or later (`LICENSE.md`).

- Trees and their far pictures (`public/trees`, `public/impostors`): the Metrum Rise vegetation
  pack, original work, CC BY 4.0.
- Shrubs, garden flowers, hedges, rocks, stumps and fallen trunks (`public/low`): the same pack, original work,
  CC BY 4.0. Pictures joined and converted to WebP, some models thinned for the distance.
- Bilberry, fern, moss, lichen, juniper, shore sedge, reed, meadowsweet and willow
  (`public/floor`) from Metrum Rise, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Granite rocks 2 and 5 and mossy rock 2 in the same folder are from the same pack and licence.
  Foliage, forest floor and granite textures converted to WebP, the latter two reduced in size.
- Jet ski (`public/models/viri.glb`): Metrum Rise, original work, CC BY 4.0.
- SL-RES-STEEL, SL-RES-WOOD, SL-MAIN, SL-MEDIAN and SL-PATH from Metrum Rise
  (`public/street/poles.bin`), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Surfaces merged and colours and coordinates packed by `tools/export_street.py`.
- E1-1, E1-2, C32 (20–80, 100, 120), A1.1, A1.2, A2.1, A2.2, A3.1 and A3.2 (8–18%), A9 and B5
  models from Metrum Rise, geometry and metal swatch [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The Republic of Finland's printed faces are public domain (PD-FinlandGov). Packed into
  `public/street/signs.bin` and `signs.webp` with the game's D2 disc, marker posts and culverts
  from `road_signs.gd` (GPL-3.0-or-later).
- Buildings (`public/buildings`): Metrum Rise and its Kuopio, Kioski, Maatila, Neukku, Neulamäki, Nilsiä and Voimalaitos
  packs, original work, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The Kuopio and Kioski packs are by
  [Metrum Models](https://github.com/jmkekala/metrum_models). The parking lots and the helipad are GPL-3.0-or-later as
  the game. Pictures converted to WebP.
- Pictures for phones (`public/phone`): the same pictures as above, smaller and compressed, under the same licences.
- Cars (`public/cars`): the Metrum Rise vehicle pack, original work,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Shapes joined into one file, pictures converted to WebP, some reduced in size.
- The models of the player's own cars from near (`public/cars/close`): the same pack, by `tools/export_closeups.py`; the man and woman
  the player walks as (`public/people/*.glb`): the figures of Metrum Rise with their bones and clips, by `tools/export_figures.py`.
- Ambulance, street sweeper, garbage truck and hearse (`public/cars/special`, `public/cars/close`): the bundled `healthcare`, `upkeep` and
  `vehicles` packs of Metrum Rise, original work, CC BY 4.0, by `tools/export_closeups.py`.
- E-scooter (`public/models/skuut.glb`): Metrum Rise, built from nothing by its `tools/scooter_model.py`, GPL-3.0-or-later as the game.
- Helicopter (`public/aircraft`): Metrum Rise, built from nothing by its `tools/helicopter_model.py`, GPL-3.0-or-later as the game. Its near shape, by `tools/export_helicopter.py`.
- Building sites (`public/sites`): the machines, huts and fences of Metrum Rise, original work, CC BY 4.0, by `tools/export_sites.py`;
  the plans by `metrum-web sites`.
- People (`public/people`): the figures, movements, bicycles and scooters of Metrum Rise, built by
  `tools/people/`, `tools/bicycles.py` and `tools/scooter_model.py`, GPL-3.0-or-later as the game.
  Packed by `tools/export_people.py` with plainer shapes added for far away.
- The Lakeside and Ridge maps in `public/world` were made in Metrum Rise.
- Kuopio map: contains data from the National Land Survey of Finland, Kuopio height model and
  Topographic Database, retrieved 2026-04-19. Licence: CC BY 4.0.
- Kuopio map, 18,432 m import (`tools/import_dem_world_definition.py`): contains data from the
  National Land Survey of Finland Elevation model 2 m (`Korkeusmalli 2 m`, 25 sheets around
  Kuopio, retrieved 2026-04-19) and Topographic Database hydrography (lakes, river areas and
  shoals from the open topographic data service, retrieved 2026-04-17). Licence: CC BY 4.0, the
  National Land Survey's open data licence; the downloaded files carry no licence text, so this
  was not confirmed from the files themselves. Its peat ground: Topographic Database swamps and
  paludified ground (`suo`, `soistuma`), 11/2026, and `maps/raw/Kuopio/peat_joined.geojson`, areas
  derived from them that join neighbouring swamps. Licence: CC BY 4.0.
- Grass picture (`public/ground/grass.webp`): Grass 01 by [CGBookcase](https://www.cgbookcase.com/textures/grass-01), CC0 1.0.
- Menu icons and pictures (`public/ui`, but for the fonts): taken from Metrum Rise, under its licence, GPL 3.0 or later.
- Open Sans (`public/ui/fonts`): the Open Sans Project Authors, SIL Open Font License 1.1 (`public/ui/fonts/OFL.txt`).
- [three.js](https://threejs.org): MIT.
- Clouds (`public/sky/clouds.bin`): baked by `tools/bake_sky.ts`, original work.
- Sounds (`public/sounds`): made for Metrum Rise, CC BY 4.0; the surroundings, the jet ski's engine and water and its
  hull, the helicopter's wind and fast flight, the branches it cuts, parts of the engines and some of the knocks were generated with OpenAI's Sound model from written descriptions, the rest
  synthesized by the game's own scripts. Converted to Opus.

## Atmosphere

`tools/bake_sky.ts`, which makes `public/sky/air.*`, adapts the [SkyAtmosphere reference](https://github.com/sebh/UnrealEngineSkyAtmosphere)
for “A Scalable and Production Ready Sky and Atmosphere Rendering Technique”.

MIT License

Copyright (c) 2020 Epic Games, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Jet ski spray

The foam picture, the sheet of spray and the look of its drops are adapted from [three-freshwater](https://github.com/sandypockets/three-freshwater).

```
MIT License

Copyright (c) 2026 sandypockets

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
