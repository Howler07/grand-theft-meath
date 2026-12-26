# Asset register: vehicles

All third-party models below were published on Sketchfab under **CC Attribution 4.0** (http://creativecommons.org/licenses/by/4.0/). The licence of each was read from the live Sketchfab record of that model; the files were fetched from the public Objaverse mirror of those models. **CC BY requires crediting the authors in the game's credits.** Originals are kept unchanged in `data/raw/models/veh_<id>/`; the converted files are in `assets/models/vehicles/`.

| Game vehicle | File | Source model | Author | Source URL |
|---|---|---|---|---|
| shared paint texture | hatch_paint.png | Yukon Compact T2 | oakar258 | https://sketchfab.com/3d-models/yukon-compact-t2-13cc3ffc69964894a2bc94154aed687f |
| saloon, Slaney Avenir (and taxi) | saloon.glb | Suzuki Esteem 1998 | temp0.crazy | https://sketchfab.com/3d-models/suzuki-esteem-1998-d0ef65285179484191b75602d67804a1 |
| van, Brosna Carrier | van.glb | 2014 Fiat Ducato | razor24 | https://sketchfab.com/3d-models/2014-fiat-ducato-8a651ad182414bb0a8b6c6d8d5bd7c01 |
| suv, Corrib Terrain | suv.glb | 2015 Hyundai Tucson | razor24 | https://sketchfab.com/3d-models/2015-hyundai-tucson-7674a3bd168a451daf73fc0a33d39589 |
| fourx4, Moy Ranger 4x4 | fourx4.glb | 2011 Dacia (Renault) Duster | razor24 | https://sketchfab.com/3d-models/2011-dacia-renault-duster-30bc2e09de66426bb67be72c95fa2476 |
| police, Slaney Interceptor | police.glb | 2015 Audi Q7 | razor24 | https://sketchfab.com/3d-models/2015-audi-q7-65917c52e0b24f1289126128600ed7aa |
| luxury, Liffey Regent | luxury.glb | Gourami - Luxury Saloon (author's own design) | Fishboe / ministephen | https://sketchfab.com/3d-models/gourami-luxury-saloon-bf29aca039c447ab913608e3f6818875 |
| sports, Shannon GT-S | sports.glb | Fictional supercar - V12 Goblin | ollitei | https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786 |

## Changes made to every model
Rescaled; badges, maker lettering and number plates removed; regrouped into paint, trim, glass, lamp and wheel parts with new shared materials; ambient occlusion baked into vertex colours; simplified distance version generated. All left-hand-drive cars were mirrored to right-hand drive. Script: `tools/blender/build_vehicles.py`.

## Parts shared between models
- luxury: complete cabin from the saloon source (temp0.crazy).
- fourx4: centre of the grille rebuilt after the badge was removed (original, made for this project).

## Note on real-world shapes
Badges and names are gone, but the saloon, van, suv, fourx4 and police bodies were modelled on real cars and their outlines can still be recognised. CC BY covers the authors' models, not any manufacturer's design or trade mark rights. The luxury and sports cars are the authors' own designs.

## Original, made for this project
Six complete vehicles modelled from scratch by script, with no source model and no third-party parts. They follow no particular make and carry no names or badges. Script: `tools/blender/build_original.py` (run through `tools/blender/build_original.sh tractor,bus,eqb,hatch,estate,citycar`; the last three are in `tools/blender/build_compacts.py`).

| Game vehicle | File | Source | Licence |
|---|---|---|---|
| tractor, Boyne Drover | tractor.glb | Original work for this project | Project's own |
| bus, Blackwater Midi | bus.glb | Original work for this project | Project's own |
| citycar, Nore Pico | citycar.glb | Original work for this project | Project's own |
| hatch, Tolka Spark | hatch.glb | Original work for this project | Project's own |
| estate, Erne Tourer | estate.glb | Original work for this project | Project's own |
| eqb, Tara Volta | eqb.glb | Original work for this project: a compact electric SUV modelled by script to the proportions of a current family electric crossover, with no maker's name, badge or grille emblem | Project's own |

The hatchback and estate built from "Yukon Compact T2" (oakar258) and "Generic USA/EU Station wagon" (anserkon), both CC BY 4.0, were replaced on 26 December. Only the paint texture made from the first is still used.

Looked at and not used: "City Compact '95" (`veh_122a22d2`). Its record says CC BY, but some of its material names look like they came from other games' files, so where the parts came from is in doubt.

Also original: Registration plates, "GARDA" livery in plain lettering with no crest, light bar, taxi sign, and the procedural fallback bodies in `src/entities/vehiclemodels.js`.
