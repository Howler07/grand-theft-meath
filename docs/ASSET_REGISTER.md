# Asset register

Every third-party asset in the game, with its source, licence and attribution. The register is split by topic:

| Topic | File | Licences |
|---|---|---|
| Map data | this file, below | OpenStreetMap, Open Database Licence 1.0. Credit: © OpenStreetMap contributors |
| Ground, wall and foliage textures | this file, below | CC0 1.0 |
| Building-front photographs | [asset-register-facades.md](asset-register-facades.md), per-photo credits in `data/facades.json` | CC BY-SA 4.0 (Mapillary, KartaView, Wikimedia Commons, Geograph) |
| Vehicle models | [asset-register-vehicles.md](asset-register-vehicles.md) | CC BY 4.0 |
| People and animation | [asset-register-people.md](asset-register-people.md) | see file |
| Street furniture and trees | [asset-register-props.md](asset-register-props.md) | CC0 1.0 |
| Fonts | `assets/fonts/LICENSES.md` | SIL Open Font Licence 1.1 (Barlow) |
| Code libraries | `vendor/` | Three.js (MIT), Rapier (Apache 2.0) |
| Sound and music | none | Generated in the browser by `src/audio/audio.js`. No audio files are shipped |

Not used anywhere: Google Street View, Google satellite imagery, or assets from commercial games.
National Inventory of Architectural Heritage records were read for facts only (dates, storeys, materials); none of its images or text are in the game.

## Textures

Third-party files under `assets/textures/`. All sources are CC0 1.0 (public domain dedication): no attribution is required, it is recorded here for traceability. All files were resized and re-encoded from the 1K downloads. They load on the medium, high and ultra presets; the low preset uses the procedural textures.


| File (under `assets/textures/`) | Source URL | Author / site | Licence | How used |
|---|---|---|---|---|
| `asphalt/{color,normal,roughness}.jpg` | https://ambientcg.com/a/Asphalt025C | ambientCG (ambientcg.com) | CC0 1.0 | Roads and car parks (`asphalt`, `asphaltOld`). Desaturated, brightened, large blotches flattened. |
| `footpath/{color,normal,roughness}.jpg` | https://polyhaven.com/a/concrete_pavement | Poly Haven: Charlotte Baglioni | CC0 1.0 | Concrete footpaths (`pavement`). Desaturated, contrast raised. |
| `paving/{color,normal,roughness}.jpg` | https://ambientcg.com/a/PavingStones128 | ambientCG (ambientcg.com) | CC0 1.0 | Paved areas (`paving`). Slightly desaturated and darkened. |
| `kerb/{color,normal,roughness}.jpg` | https://ambientcg.com/a/Concrete034 | ambientCG (ambientcg.com) | CC0 1.0 | Kerbstones. Greyscale colour; 2:1 tile stacked twice to make a square. |
| `grass/{color,normal,roughness}.jpg` | https://ambientcg.com/a/Grass004 | ambientCG (ambientcg.com) | CC0 1.0 | Lawns and meadow (`grass`, `meadow`). |
| `concrete/{color,normal,roughness}.jpg` | https://polyhaven.com/a/concrete_floor_worn_001 | Poly Haven: Dimitrios Savva (photography), Rico Cilliers (processing) | CC0 1.0 | Concrete surfaces. Brightened. |
| `soil/{color,normal,roughness}.jpg` | https://polyhaven.com/a/brown_mud_02 | Poly Haven: Rob Tuytel | CC0 1.0 | Bare soil / fields (`field`). |
| `woodland/{color,normal,roughness}.jpg` | https://polyhaven.com/a/forrest_ground_01 | Poly Haven: Rob Tuytel | CC0 1.0 | Woodland floor and river banks (`forestFloor`, `bank`). Darkened. |
| `gravel/{color,normal,roughness}.jpg` | https://polyhaven.com/a/gravel_floor_02 | Poly Haven: Dimitrios Savva (photography), Jenelle van Heerden (processing) | CC0 1.0 | Gravel. Darkened. |
| `slate/{color,normal,roughness}.jpg` | https://polyhaven.com/a/roof_slates_03 | Poly Haven: Rob Tuytel | CC0 1.0 | Slate roofs. Ridge row cropped off. |
| `brick/{color,normal,roughness}.jpg` | https://polyhaven.com/a/red_bricks_04 | Poly Haven: Rob Tuytel | CC0 1.0 | Brick walls (`brickWall`). Brightened and shifted towards red. |
| `render/{color,normal,roughness}.jpg` | https://polyhaven.com/a/painted_plaster_wall | Poly Haven: Amal Kumar | CC0 1.0 | Painted render walls (`renderWall`). Made near-neutral and bright so each wall's paint colour tints it. |
| `stonewall/{color,normal,roughness}.jpg` | https://polyhaven.com/a/castle_wall_slates | Poly Haven: Rob Tuytel | CC0 1.0 | Limestone rubble walls (`stone`). Desaturated and brightened. |
| `bark/{color,normal,roughness}.jpg` | https://polyhaven.com/a/tree_bark_03 | Poly Haven: Rob Tuytel | CC0 1.0 | Tree trunks and branches. Desaturated, darkened, mirrored to tile. |
| `foliage/leafcard.png` | https://ambientcg.com/a/LeafSet024 (leaves), https://polyhaven.com/a/tree_bark_03 (bark strip) | ambientCG (ambientcg.com); Poly Haven: Rob Tuytel | CC0 1.0 | Broadleaf crown and hedge-top cards, composited from individual leaf cut-outs. |
| `foliage/hedge.jpg` | https://ambientcg.com/a/LeafSet024 | ambientCG (ambientcg.com) | CC0 1.0 | Hedge faces, composited from the same leaves. |
| `foliage/conifer.png` | https://ambientcg.com/a/LeafSet019 (sprays), https://polyhaven.com/a/tree_bark_03 (bark strip) | ambientCG (ambientcg.com); Poly Haven: Rob Tuytel | CC0 1.0 | Conifer branch cards, composited. |
| `foliage/tuft.png` | https://ambientcg.com/a/Foliage001 | ambientCG (ambientcg.com) | CC0 1.0 | Grass tufts near the camera, composited from blades. |

## Added 26 December 2026

| Asset | Source | Author | Licence | Use | Changes |
|---|---|---|---|---|---|
| `assets/textures/dash/` (pebble-dash wall) | https://polyhaven.com/a/pebble_cemented_floor | Dario Barresi, Dimitrios Savva | CC0 | Pebble-dash and roughcast walls | Desaturated by half and brightened |
| `assets/textures/rooftile/` (concrete roof tiles) | https://polyhaven.com/a/grey_roof_tiles | Rob Tuytel | CC0 | Tiled house roofs | Roughness map raised to stop glare |
| `reference/Abbey Road/open/commons_122815989.jpg` (reference photo, not shipped as a texture) | https://commons.wikimedia.org/wiki/File:Navan_Garda_Station_in_Abbey_Road_-_geograph.org.uk_-_3778333.jpg | Eric Jones | CC BY-SA 2.0 | Shape and proportions of the Garda station front; shown beside the game view in `docs/showcase/garda-station.jpg` with credit | Cropped in the comparison picture |
| `reference/<street>/open/*.jpg` (89 reference photos) | Wikimedia Commons, Geograph, Flickr via Openverse; each folder's `SOURCES.json` lists page, author and licence | Various | CC BY-SA 2.0, CC BY-SA 4.0, public domain, no known restrictions | Reference for modelling only; attribution is required wherever one is shown or used as a texture | None |
| `assets/models/vehicles/tractor.glb`, `bus.glb`, `citycar.glb` | Original, modelled for this project by `tools/blender/build_original.py` | This project | Own work, no attribution needed | Farm tractor, midi bus and small city car | Nothing third-party in them; see `docs/asset-register-vehicles.md` |
| `reference/Aerial/open/commons_*.jpg` (8 drone photos of Navan, reference only, not shipped) | Wikimedia Commons; page address of each in `reference/Aerial/open/SOURCES.json` | 瑞丽江的河水 | CC BY-SA 4.0 | Checking roof shapes, flat roofs and yard layouts in the town centre from above; attribution and share-alike apply if one is ever shown or used as a texture | None |
| Cattle, shop interiors and window displays, garden shrubs, site hoarding, road ironwork and repairs, light glows, field gates, pole lines (overnight, 26 December) | Original: built in code (`src/world/props.js`, `src/world/facade3d.js`, `src/world/roaddetail.js`, `src/fx/lightglow.js`) | This project | Own work, no attribution needed | Town and countryside dressing | Nothing third-party in them |

No Street View or satellite imagery from Google was captured or saved at any point. NIAH survey pages were read for facts only; none of their pictures were kept.

### Weapons (26 December 2026)

All six weapon models, their textures and their wheel pictures are original work for this project, built by script in Blender with nothing downloaded. They copy no real make, carry no markings, and their names in the game are invented.

| Item | Files | Source | Licence |
|---|---|---|---|
| Pistol "Corrib 9", submachine gun "Lagan K7", pump shotgun "Slaney Twelve", hurley, sliotar, spud gun | `assets/models/weapons/*.glb`, `assets/models/weapons/weapons.json` | `tools/blender/build_weapons.py` (geometry and textures generated in the script) | Project's own |
| Weapon wheel and HUD pictures | `assets/ui/weapons/*.png` | Rendered from the models above by the same script | Project's own |


### Engine recordings (26 December 2026)

Recordings of real cars from freesound.org. Each file was made from the public high-quality preview MP3 (the originals need an account). The licence was read on each item page before download. Originals as fetched are in `data/raw/audio/`; rebuild with `tools/audio/fetch_engine_sources.py` then `tools/audio/build_engines.py`. **The two CC BY items need their attribution text shown in the game credits.** The files are mono, at the source sample rate.

| File in the game | Original file name | Source page | Author | Licence | Attribution text | Changes |
|---|---|---|---|---|---|---|
| `assets/audio/engines/petrol4_idle.wav` | `21_500_D6.wav` | https://freesound.org/people/Chippy569/sounds/162515/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/petrol4_2500_off.wav` | `21_2500_D6.wav` | https://freesound.org/people/Chippy569/sounds/162518/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/petrol4_2500_on.wav` | `19_2500_D6.wav` | https://freesound.org/people/Chippy569/sounds/162509/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/petrol4_4500_off.wav` | `17_MedSweep_D6.wav` | https://freesound.org/people/Chippy569/sounds/162504/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV; cut from a rev sweep |
| `assets/audio/engines/petrol4_6300_off.wav` | `21_6500_D6.wav` | https://freesound.org/people/Chippy569/sounds/162521/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/petrol4_6200_on.wav` | `20_6500_D6.wav` | https://freesound.org/people/Chippy569/sounds/162512/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/diesel_idle.wav`, `assets/audio/engines/diesel_mid.wav` | `3008gtrevving.wav` | https://freesound.org/people/Mihacappy/sounds/865222/ | Mihacappy | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV; mid cut from a rev |
| `assets/audio/engines/sport_idle.wav` | `Sports Car Idling - Exhaust` | https://freesound.org/people/EvanBoyerman/sounds/754777/ | EvanBoyerman | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | "Sports Car Idling - Exhaust" by EvanBoyerman (freesound.org), CC BY 4.0, modified | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/sport_2000.wav`, `assets/audio/engines/sport_2700.wav`, `assets/audio/engines/sport_4000.wav` | `Sports Car Accelerating/Speeding Up Fast - Exhaust` | https://freesound.org/people/EvanBoyerman/sounds/754775/ | EvanBoyerman | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | "Sports Car Accelerating/Speeding Up Fast - Exhaust" by EvanBoyerman (freesound.org), CC BY 4.0, modified | Trimmed, mono, pitch held constant by resampling, levelled, seam crossfaded, 16-bit WAV |
| `assets/audio/engines/start_petrol.wav` | `car start idle front 09.flac` | https://freesound.org/people/TRP/sounds/575266/ | TRP | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Trimmed, mono, faded, levelled, 16-bit WAV |
| `assets/audio/engines/horn.wav` | `63HornNTG2.wav` | https://freesound.org/people/Chippy569/sounds/162540/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | One blast trimmed, faded, levelled, 16-bit WAV |
| `assets/audio/engines/door_close.wav` | `58FrontDoorNT1a.wav` | https://freesound.org/people/Chippy569/sounds/162532/ | Chippy569 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | One door sound trimmed, faded, levelled, 16-bit WAV |
| `assets/audio/engines/tyre_skid_loop.wav` | `Chrysler LHS tire squeal 04 (04-25-2009).wav` | https://freesound.org/people/audible-edge/sounds/71739/ | audible-edge | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required | Section trimmed, levelled, loop crossfade, 16-bit WAV |
