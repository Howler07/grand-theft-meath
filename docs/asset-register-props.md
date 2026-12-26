# Asset register: street furniture and trees

Third-party files are all CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), verified on
https://docs.ambientcg.com/license/ and https://polyhaven.com/license. No attribution is required; it is recorded for
traceability. No accounts were used. Raw downloads are under `data/raw/models/{ambientcg,polyhaven}/`.

## Third-party textures

| Asset | Source URL | Author / site | What changed | Used in |
|---|---|---|---|---|
| Wood049 (colour, normal) | https://ambientcg.com/a/Wood049 | ambientCG | resized to 512 px: `assets/textures/props/wood_*.jpg` | bench slats, planter, bus shelter seat |
| Granite002A (colour, normal) | https://ambientcg.com/a/Granite002A | ambientCG | resized to 512 px: `assets/textures/props/granite_*.jpg` | Market Square bull plinth and stonework props |
| LeafSet023 | https://ambientcg.com/a/LeafSet023 | ambientCG | cut out, recoloured, composed into twigs: `assets/textures/foliage/trees.png` | lime |
| LeafSet010 | https://ambientcg.com/a/LeafSet010 | ambientCG | same | sycamore |
| LeafSet022 | https://ambientcg.com/a/LeafSet022 | ambientCG | same, assembled into compound leaves | ash |
| LeafSet001 | https://ambientcg.com/a/LeafSet001 | ambientCG | same | birch, hawthorn |
| LeafSet016 | https://ambientcg.com/a/LeafSet016 | ambientCG | same | oak |
| LeafSet019 | https://ambientcg.com/a/LeafSet019 | ambientCG | same | cypress |
| fir_tree_01 twig textures only | https://polyhaven.com/a/fir_tree_01 | Poly Haven: Rob Tuytel (photography), Rico Cilliers (modelling) | twigs cut out, recoloured, composed: `trees.png` | spruce |
| Already in the project | see `docs/ASSET_REGISTER.md` (bark `tree_bark_03`, concrete `concrete_floor_worn_001`) | | reused | trunks, concrete parts |

`Granite005A`, `Bark006` were downloaded for comparison and are not shipped.

## Original models, made for this project

All geometry is written in code (no third-party meshes). `src/world/props.js`: heritage swan-neck lamp post with
baskets, LED street columns (8 m and 5.4 m), traffic light, bollard, bench, litter bin, dual litter/recycling unit,
wheelie bin, pillar box, bus stop, bus shelter, bike stands, planter, finger post, information board, road-sign
plates and posts, and the earlier cone, barrier, gate, goals, telegraph pole, tank, pickups, statue and bull (now using the
new surfaces). `src/world/treegen.js`: trunks, limbs and crowns for lime, sycamore, ash, oak, spruce, cypress, birch and
hawthorn, with their far versions. Surface patterns for paint, galvanised and brushed steel, birch bark and all
lettering (`src/world/propassets.js`, `src/world/treegen.js`) are generated at run time. No brand logos.

Rebuild the leaf atlas: `python -P tools/make_leaf_atlas.py` (needs Pillow, numpy, scipy).
