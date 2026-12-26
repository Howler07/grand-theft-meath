# Asset register: people and character animation

No account was needed for any of these. Licences were checked at the source on 25 December 2026.

## 1. Microsoft Rocketbox Avatar Library (people and everyday motion capture)

- Author: Microsoft (originally Rocketbox Studios GmbH)
- Source: https://github.com/microsoft/Microsoft-Rocketbox
- Licence: MIT, https://opensource.org/license/mit. Evidence: the repository's licence metadata says MIT, and its README says "The library of avatars is now released under MIT License". There is no LICENSE file at the root of the repository, so the copyright line below is taken from the owner's name.
- Notice to keep with the game: "Microsoft Rocketbox Avatar Library, Copyright (c) Microsoft Corporation, MIT License".
- The avatars are generic library characters. They are not presented by the source as real, named people.

Changes to every avatar: converted from FBX to GLB; face bones merged into the head; skeleton cut to 52 bones with a common rest pose; textures packed into one atlas and compressed to WebP (body 1024 px for the crowd, 2048 px for the two player leads); hair colour spread under its transparent edges; a lighter second level of detail made.

| Avatar | Source | File | Used for | Triangles near / far, other changes |
|---|---|---|---|---|
| Business_Female_02 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Business_Female_02) | `assets/models/people/business_female_02.glb` | Pedestrians, story characters | 8420 / 2293. |
| Business_Male_03 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Business_Male_03) | `assets/models/people/business_male_03.glb` | Pedestrians, story characters | 7810 / 2107. |
| Construction_Male_08 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Construction_Male_08) | `assets/models/people/construction_male_08.glb` | Pedestrians, story characters | 8474 / 2287. |
| Female_Adult_01 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_01) | `assets/models/people/female_adult_01.glb` | Pedestrians, story characters | 8732 / 2356. |
| Female_Adult_02 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_02) | `assets/models/people/female_adult_02.glb` | Pedestrians, story characters | 8940 / 2412. |
| Female_Adult_05 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_05) | `assets/models/people/female_adult_05.glb` | Pedestrians, story characters | 8288 / 2236. |
| Female_Adult_07 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_07) | `assets/models/people/female_adult_07.glb` | Player lead | 8308 / 2242. |
| Female_Adult_08 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_08) | `assets/models/people/female_adult_08.glb` | Pedestrians, story characters | 8276 / 2233. Shirt emblem painted out. |
| Female_Adult_09 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_09) | `assets/models/people/female_adult_09.glb` | Pedestrians, story characters | 9032 / 2437. |
| Female_Adult_13 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_13) | `assets/models/people/female_adult_13.glb` | Pedestrians, story characters | 8708 / 2350. |
| Female_Adult_14 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_14) | `assets/models/people/female_adult_14.glb` | Pedestrians, story characters | 8724 / 2355. |
| Female_Adult_15 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_15) | `assets/models/people/female_adult_15.glb` | Pedestrians, story characters | 9832 / 2654. |
| Female_Adult_17 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Female_Adult_17) | `assets/models/people/female_adult_17.glb` | Pedestrians, story characters | 8516 / 2298. |
| Male_Adult_02 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_02) | `assets/models/people/male_adult_02.glb` | Pedestrians, story characters | 7312 / 1974. |
| Male_Adult_03 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_03) | `assets/models/people/male_adult_03.glb` | Pedestrians, story characters | 7200 / 1943. |
| Male_Adult_05 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_05) | `assets/models/people/male_adult_05.glb` | Pedestrians, story characters | 7836 / 2114. |
| Male_Adult_06 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_06) | `assets/models/people/male_adult_06.glb` | Pedestrians, story characters | 7456 / 2013. Shirt tag painted out. |
| Male_Adult_07 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_07) | `assets/models/people/male_adult_07.glb` | Player lead | 7588 / 2047. |
| Male_Adult_08 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_08) | `assets/models/people/male_adult_08.glb` | Pedestrians, story characters | 7364 / 1987. |
| Male_Adult_10 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_10) | `assets/models/people/male_adult_10.glb` | Pedestrians, story characters | 6732 / 1816. |
| Male_Adult_12 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_12) | `assets/models/people/male_adult_12.glb` | Pedestrians, story characters | 6722 / 1814. |
| Male_Adult_13 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_13) | `assets/models/people/male_adult_13.glb` | Pedestrians, story characters | 6710 / 1811. |
| Male_Adult_14 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_14) | `assets/models/people/male_adult_14.glb` | Pedestrians, story characters | 6842 / 1846. |
| Male_Adult_17 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_17) | `assets/models/people/male_adult_17.glb` | Pedestrians, story characters | 7084 / 1912. Chest graphic painted out. |
| Male_Adult_20 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Male_Adult_20) | `assets/models/people/male_adult_20.glb` | Pedestrians, story characters | 7120 / 1922. |
| Police_Male_07 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Police_Male_07) | `assets/models/people/police_male_07.glb` | Pedestrians, story characters | 7597 / 2051. "POLICE" lettering changed to "GARDA", plain lettering with no crest. |
| Sports_Female_02 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Sports_Female_02) | `assets/models/people/sports_female_02.glb` | Pedestrians, story characters | 8580 / 2316. |
| Sports_Male_04 | https://github.com/microsoft/Microsoft-Rocketbox (Assets/Avatars, Sports_Male_04) | `assets/models/people/sports_male_04.glb` | Pedestrians, story characters | 7520 / 2030. |

Motion clips used (Assets/Animations, `m_` for men and `f_` for women), all in `assets/models/people/clips.glb`:

| In game | Rocketbox clip |
|---|---|
| walk, stroll, jog, run, sprint | walk_neutral, walk_slow_01, run_slow_01, run_neutral, run_fast_01 |
| idle, idle2, look | idle_neutral_01, idle_neutral_02, idle_look_around_03 |
| cower, sit (passenger) | crouch_idle, sit_chair_breathe_01 |
| talk, talk2 | gestic_talk_neutral_01, m_gestic_talk_relaxed_02 / f_gestic_talk_relaxed_01 |
| listen | m_gestic_listen_neutral_02 / f_gestic_listen_neutral_01 |
| phone, wave | m_cell_phone_listen_01 / f_cell_phone_talk_02, wave_01 |
