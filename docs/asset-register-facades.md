# Asset register: building-front photos

Real building fronts in the game are cut from openly licensed street photos and packed into `assets/facades/*.jpg` by `tools/facade_photos.py`.
All three photo sources below publish under **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/): credit the author, link the licence,
and share adapted images under the same licence. The packed atlases in `assets/facades/` are therefore also CC BY-SA 4.0.
No Google Street View or Google satellite imagery is used anywhere.

What was changed: each photo is cropped to one wall, straightened (perspective removed), resized, sometimes brightened, and joined with neighbouring crops.
Where a parked car or passer-by hid the foot of a wall, that part was filled from the wall above or from another photo of the same wall.
Faces and number plates are blurred by Mapillary / KartaView before publication.

The photo fronts show real signage as it appears in the photos. Story missions and criminal locations in the game are fictional and are not placed on these businesses.

## Sets in the game

| Set | Walls textured | Atlas files |
|---|---|---|
| centre-2023 | 36 | assets/facades/centre-2023_0.jpg |
| market-square | 6 | assets/facades/market-square_0.jpg |
| railway-north | 20 | assets/facades/railway-north_0.jpg |
| town-mapillary | 44 | assets/facades/town-mapillary_0.jpg |

House fronts borrowed by houses that have no photo of their own: house2: 4 fronts.

## Photos used

### KartaView (13 photos)

Fetched through the public KartaView API; licence CC BY-SA 4.0 (https://kartaview.org/terms).

| Sequence / frame | Date | Used in set | Link |
|---|---|---|---|
| 1360428 / 56 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/56 |
| 1360428 / 57 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/57 |
| 1360428 / 59 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/59 |
| 1360428 / 63 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/63 |
| 1360428 / 64 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/64 |
| 1360428 / 65 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/65 |
| 1360428 / 66 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/66 |
| 1360428 / 68 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/68 |
| 1360428 / 69 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/69 |
| 1360428 / 71 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/71 |
| 1360428 / 73 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/73 |
| 1360428 / 75 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/75 |
| 1360428 / 77 | 2019-03-30 | railway-north | https://kartaview.org/details/1360428/77 |

### Mapillary (106 photos)

Fetched through the official Mapillary API v4 (graph.mapillary.com) with the project owner's own access token; licence CC BY-SA 4.0 (https://help.mapillary.com/hc/en-us/articles/115001770409).

| Photo id | Author | Date | Used in set | Link |
|---|---|---|---|---|
| 1019390496791567 | yannakis | 2025-03-30 | town-mapillary | https://www.mapillary.com/app/?pKey=1019390496791567 |
| 1028651828108636 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1028651828108636 |
| 1030235104346295 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1030235104346295 |
| 1067425327292587 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1067425327292587 |
| 1120033315618881 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1120033315618881 |
| 115647741244375 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=115647741244375 |
| 116596704358355 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=116596704358355 |
| 117361584663270 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=117361584663270 |
| 1191071398147773 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1191071398147773 |
| 119570781106756 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=119570781106756 |
| 1220874398454869 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1220874398454869 |
| 1225305964771276 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1225305964771276 |
| 1234279220528536 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1234279220528536 |
| 1237110120505109 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1237110120505109 |
| 1246699966185550 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1246699966185550 |
| 1267136137362294 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1267136137362294 |
| 1280244022636928 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1280244022636928 |
| 1294413214481242 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1294413214481242 |
| 1294878891425574 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1294878891425574 |
| 1372169273604332 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1372169273604332 |
| 1375207689932290 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1375207689932290 |
| 1383390879094772 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1383390879094772 |
| 1389078378522711 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1389078378522711 |
| 1399248407596274 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1399248407596274 |
| 141562908719485 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=141562908719485 |
| 1418400005310274 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1418400005310274 |
| 1430305871115333 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1430305871115333 |
| 1438879540263425 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1438879540263425 |
| 1458061384728501 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1458061384728501 |
| 1624250144878170 | yannakis | 2025-03-30 | town-mapillary | https://www.mapillary.com/app/?pKey=1624250144878170 |
| 1660598204382983 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1660598204382983 |
| 167238205855591 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=167238205855591 |
| 1688094801557205 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1688094801557205 |
| 170761225502958 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=170761225502958 |
| 171653882460730 | yannakis | 2023-04-07 | town-mapillary | https://www.mapillary.com/app/?pKey=171653882460730 |
| 176543624885445 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=176543624885445 |
| 1831785307192907 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=1831785307192907 |
| 186332014227119 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=186332014227119 |
| 1923735137817016 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=1923735137817016 |
| 1950657398611739 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=1950657398611739 |
| 198510115836222 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=198510115836222 |
| 209377355143044 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=209377355143044 |
| 212724974821161 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=212724974821161 |
| 214479704611015 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=214479704611015 |
| 215092981228759 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=215092981228759 |
| 217902857592777 | yannakis | 2023-04-07 | town-mapillary | https://www.mapillary.com/app/?pKey=217902857592777 |
| 224445093505515 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=224445093505515 |
| 234860379210831 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=234860379210831 |
| 2503204693166486 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=2503204693166486 |
| 250448457496019 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=250448457496019 |
| 262133632916339 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=262133632916339 |
| 335498372038138 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=335498372038138 |
| 3443705229184452 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=3443705229184452 |
| 3506027036389220 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=3506027036389220 |
| 3535511400009967 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=3535511400009967 |
| 3827472790812913 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=3827472790812913 |
| 3921269824766152 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=3921269824766152 |
| 438943528257884 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=438943528257884 |
| 439068581307149 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=439068581307149 |
| 441971711193748 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=441971711193748 |
| 446834367370381 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=446834367370381 |
| 481751556622819 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=481751556622819 |
| 488149259806615 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=488149259806615 |
| 495348119351638 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=495348119351638 |
| 510737764427004 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=510737764427004 |
| 520315806770124 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=520315806770124 |
| 536151078716788 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=536151078716788 |
| 540137101641779 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=540137101641779 |
| 545098954212181 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=545098954212181 |
| 548636750507069 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=548636750507069 |
| 5630246497082011 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=5630246497082011 |
| 600678034775072 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=600678034775072 |
| 610427150701328 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=610427150701328 |
| 612139987175441 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=612139987175441 |
| 613548246955047 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=613548246955047 |
| 613931747447832 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=613931747447832 |
| 625737372277812 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=625737372277812 |
| 635210017787637 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=635210017787637 |
| 6545313595479349 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=6545313595479349 |
| 680700657827142 | yannakis | 2025-03-30 | town-mapillary | https://www.mapillary.com/app/?pKey=680700657827142 |
| 688010813324912 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=688010813324912 |
| 700499618742202 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=700499618742202 |
| 751072646675596 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=751072646675596 |
| 755743269098134 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=755743269098134 |
| 756647555593812 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=756647555593812 |
| 765546464684342 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=765546464684342 |
| 766298354877373 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=766298354877373 |
| 773575590827869 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=773575590827869 |
| 778230690273635 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=778230690273635 |
| 785531756247413 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=785531756247413 |
| 792328382466038 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=792328382466038 |
| 799983375033652 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=799983375033652 |
| 8780613891964228 | yannakis | 2022-08-13 | town-mapillary | https://www.mapillary.com/app/?pKey=8780613891964228 |
| 894245125004625 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=894245125004625 |
| 896668294950725 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=896668294950725 |
| 901240694496619 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=901240694496619 |
| 901663430947289 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=901663430947289 |
| 904429407450640 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=904429407450640 |
| 917250059585203 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=917250059585203 |
| 928622725029300 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=928622725029300 |
| 933664697958546 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=933664697958546 |
| 955044238972378 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=955044238972378 |
| 966117271225941 | yannakis | 2023-04-18 | centre-2023 | https://www.mapillary.com/app/?pKey=966117271225941 |
| 978050990031381 | yannakis | 2023-04-18 | town-mapillary | https://www.mapillary.com/app/?pKey=978050990031381 |
| 993405675741856 | yannakis | 2025-03-30 | town-mapillary | https://www.mapillary.com/app/?pKey=993405675741856 |
| 994989314523638 | yannakis | 2022-05-15 | town-mapillary | https://www.mapillary.com/app/?pKey=994989314523638 |

### Wikimedia Commons (4 photos)

| File | Author | Licence | Date | Used in set | Link |
|---|---|---|---|---|---|
| Bank of Ireland, Navan - 2025-12-26.jpg | 瑞丽江的河水 | CC BY-SA 4.0 | 2025-12-26 | market-square | https://commons.wikimedia.org/wiki/File:Bank_of_Ireland,_Navan_-_2025-12-26.jpg |
| The Bull of Navan - 2025-12-26 02.jpg | 瑞丽江的河水 | CC BY-SA 4.0 | 2025-12-26 | market-square | https://commons.wikimedia.org/wiki/File:The_Bull_of_Navan_-_2025-12-26_02.jpg |
| The Bull of Navan - 2025-12-26 03.jpg | 瑞丽江的河水 | CC BY-SA 4.0 | 2025-12-26 | market-square | https://commons.wikimedia.org/wiki/File:The_Bull_of_Navan_-_2025-12-26_03.jpg |
| Meath Chronicle - 2025-12-26.jpg | 瑞丽江的河水 | CC BY-SA 4.0 | 2025-12-26 | market-square | https://commons.wikimedia.org/wiki/File:Meath_Chronicle_-_2025-12-26.jpg |

## Map data

Streets, building outlines, rivers and names: (c) OpenStreetMap contributors, Open Database Licence 1.0 (https://www.openstreetmap.org/copyright). Attribution is shown in the game credits.
