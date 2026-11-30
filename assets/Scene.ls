{
  "_$ver": 1,
  "_$id": "er2lfkwr",
  "_$type": "Scene",
  "name": "Scene2D",
  "left": 0,
  "right": 0,
  "top": 0,
  "bottom": 0,
  "_$child": [
    {
      "_$id": "n9gjxcltvl",
      "_$type": "Scene3D",
      "name": "Scene3D",
      "ambientMode": 0,
      "ambientColor": {
        "_$type": "Color",
        "r": 0.424308,
        "g": 0.4578516,
        "b": 0.5294118
      },
      "skyRenderer": {
        "meshType": "dome",
        "material": {
          "_$uuid": "793cffc6-730a-4756-a658-efe98c230292",
          "_$type": "Material"
        }
      },
      "fogStart": 0,
      "fogRange": 300,
      "fogColor": {
        "_$type": "Color",
        "r": 0.5,
        "g": 0.5,
        "b": 0.5
      },
      "lightmaps": [],
      "_$child": [
        {
          "_$id": "6jx8h8bvc6",
          "_$type": "Camera",
          "name": "Main Camera",
          "transform": {
            "localPosition": {
              "_$type": "Vector3",
              "y": 1,
              "z": 5
            }
          },
          "clearFlag": 1,
          "clearColor": {
            "_$type": "Color",
            "r": 0.3921,
            "g": 0.5843,
            "b": 0.9294
          },
          "orthographicVerticalSize": 10,
          "fieldOfView": 60,
          "nearPlane": 0.3,
          "farPlane": 1000,
          "normalizedViewport": {
            "_$type": "Viewport",
            "width": 1,
            "height": 1
          }
        },
        {
          "_$id": "6ni3p096l5",
          "_$type": "Sprite3D",
          "name": "Direction Light",
          "transform": {
            "localPosition": {
              "_$type": "Vector3",
              "x": 5,
              "y": 5,
              "z": 5
            },
            "localRotationEuler": {
              "_$type": "Vector3",
              "x": -50,
              "y": 30
            }
          },
          "_$comp": [
            {
              "_$type": "DirectionLightCom",
              "color": {
                "_$type": "Color",
                "r": 0.6,
                "g": 0.6,
                "b": 0.6
              },
              "lightmapBakedType": 1,
              "shadowMode": 0,
              "shadowStrength": 1,
              "shadowDistance": 50,
              "shadowDepthBias": 1,
              "shadowNormalBias": 1,
              "shadowNearPlane": 0.1,
              "shadowCascadesMode": 0
            }
          ]
        },
        {
          "_$id": "223a9bdb6e",
          "_$type": "Sprite3D",
          "name": "WorldPreview",
          "_$comp": [
            {
              "_$type": "701bacfd-99ac-4a70-a0a0-9fc8ebde2054",
              "scriptPath": "../src/editor/WorldPreview.ts",
              "centerChunkX": 0,
              "centerChunkZ": 0,
              "radius": 3
            }
          ]
        },
        {
          "_$id": "efa1033b6f",
          "_$type": "Sprite3D",
          "name": "Towns",
          "_$child": [
            {
              "_$id": "856d08e672",
              "_$type": "Sprite3D",
              "name": "town_shili",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 180,
                  "y": 0,
                  "z": -430
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "shili",
                  "radius": 30,
                  "paved": false
                }
              ]
            },
            {
              "_$id": "9e1b61d6aa",
              "_$type": "Sprite3D",
              "name": "town_fenglin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -437,
                  "y": 0,
                  "z": 1052
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "fenglin",
                  "radius": 30,
                  "paved": false
                }
              ]
            },
            {
              "_$id": "01b495d4d3",
              "_$type": "Sprite3D",
              "name": "town_home",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -150,
                  "y": 0,
                  "z": -140
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "home",
                  "radius": 60,
                  "paved": false
                }
              ]
            }
          ]
        },
        {
          "_$id": "4711ede437",
          "_$type": "Sprite3D",
          "name": "Npcs",
          "_$child": [
            {
              "_$id": "df2b998cfb",
              "_$type": "Sprite3D",
              "name": "npc_postmaster",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 180,
                  "y": 0,
                  "z": -440
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "postmaster"
                }
              ]
            },
            {
              "_$id": "77cd22f1b8",
              "_$type": "Sprite3D",
              "name": "npc_smith",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 190,
                  "y": 0,
                  "z": -433
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "smith"
                }
              ]
            },
            {
              "_$id": "6c5b2a4fc1",
              "_$type": "Sprite3D",
              "name": "npc_rancher",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 180,
                  "y": 0,
                  "z": -420
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "rancher"
                }
              ]
            },
            {
              "_$id": "1a9022dc7b",
              "_$type": "Sprite3D",
              "name": "npc_herbalist",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 170,
                  "y": 0,
                  "z": -427
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "herbalist"
                }
              ]
            },
            {
              "_$id": "a287f1fb59",
              "_$type": "Sprite3D",
              "name": "npc_grocerShili",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 170,
                  "y": 0,
                  "z": -433
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "grocerShili"
                }
              ]
            },
            {
              "_$id": "c4a6360ebc",
              "_$type": "Sprite3D",
              "name": "npc_hunter",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -437,
                  "y": 0,
                  "z": 1042
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "hunter"
                }
              ]
            },
            {
              "_$id": "e99b8da818",
              "_$type": "Sprite3D",
              "name": "npc_bowyer",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -427,
                  "y": 0,
                  "z": 1049
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "bowyer"
                }
              ]
            },
            {
              "_$id": "bb30ea4925",
              "_$type": "Sprite3D",
              "name": "npc_ranger",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -437,
                  "y": 0,
                  "z": 1062
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "ranger"
                }
              ]
            },
            {
              "_$id": "d05e0d3389",
              "_$type": "Sprite3D",
              "name": "npc_mapleElder",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -447,
                  "y": 0,
                  "z": 1055
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "mapleElder"
                }
              ]
            },
            {
              "_$id": "c2c6fa0f6a",
              "_$type": "Sprite3D",
              "name": "npc_grocerFenglin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -447,
                  "y": 0,
                  "z": 1049
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "grocerFenglin"
                }
              ]
            }
          ]
        },
        {
          "_$id": "a36fb35d4a",
          "_$type": "Sprite3D",
          "name": "Bosses",
          "_$child": [
            {
              "_$id": "ae0f1807c0",
              "_$type": "Sprite3D",
              "name": "lair_galeWolfKing",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 390,
                  "y": 0,
                  "z": 455
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "galeWolfKing",
                  "radius": 30
                }
              ]
            },
            {
              "_$id": "378ebea01b",
              "_$type": "Sprite3D",
              "name": "lair_mapleBurner",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 264,
                  "y": 0,
                  "z": 1742
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "mapleBurner",
                  "radius": 30
                }
              ]
            }
          ]
        },
        {
          "_$id": "63c4fcd2ce",
          "_$type": "Sprite3D",
          "name": "LockSpots",
          "_$child": [
            {
              "_$id": "71d7d89d6a",
              "_$type": "Sprite3D",
              "name": "changfeng_windmillTop",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 445,
                  "y": 0,
                  "z": 415
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_windmillTop",
                  "needs": [
                    "wind"
                  ],
                  "kind": "chest",
                  "reward": "tutorialBlueTrinket",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "e36563d5ec",
              "_$type": "Sprite3D",
              "name": "changfeng_bushHollow",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -154,
                  "y": 0,
                  "z": -274
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_bushHollow",
                  "needs": [
                    "fire"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "bush",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "ad14c8bf2f",
              "_$type": "Sprite3D",
              "name": "changfeng_riverIsle",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 171,
                  "y": 0,
                  "z": -144
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_riverIsle",
                  "needs": [
                    "swim"
                  ],
                  "kind": "chest",
                  "reward": "lockChest",
                  "stamp": "moat",
                  "inner": 5
                }
              ]
            },
            {
              "_$id": "724e4fcae5",
              "_$type": "Sprite3D",
              "name": "changfeng_mugeWell",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -250,
                  "y": 0,
                  "z": 380
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_mugeWell",
                  "needs": [
                    "spiritSight"
                  ],
                  "kind": "lore",
                  "reward": "lore_stationTale1",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "101f754b7f",
              "_$type": "Sprite3D",
              "name": "changfeng_floatStone",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 470,
                  "y": 0,
                  "z": 480
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_floatStone",
                  "needs": [
                    "glide"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "6d8ac4646f",
              "_$type": "Sprite3D",
              "name": "changfeng_crackedRock",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -304,
                  "y": 0,
                  "z": -604
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_crackedRock",
                  "needs": [
                    "breakRock"
                  ],
                  "kind": "chest",
                  "reward": "legendaryAffixRecipe",
                  "stamp": "crackedRock",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "f92db21f64",
              "_$type": "Sprite3D",
              "name": "changfeng_cellar",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 234,
                  "y": 0,
                  "z": -434
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "changfeng_cellar",
                  "needs": [
                    "fire",
                    "spiritSight"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "vineWall",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "1d139b4424",
              "_$type": "Sprite3D",
              "name": "chifeng_bushMaze",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 416,
                  "y": 0,
                  "z": 1380
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_bushMaze",
                  "needs": [
                    "fire"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "bush",
                  "inner": 5,
                  "thickness": 5
                }
              ]
            },
            {
              "_$id": "76fa73b76c",
              "_$type": "Sprite3D",
              "name": "chifeng_waterCave",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -488,
                  "y": 0,
                  "z": 1176
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_waterCave",
                  "needs": [
                    "swim"
                  ],
                  "kind": "chest",
                  "reward": "lockChest",
                  "stamp": "moat",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "343c6e3a19",
              "_$type": "Sprite3D",
              "name": "chifeng_cliffCave",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -654,
                  "y": 0,
                  "z": 1756
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_cliffCave",
                  "needs": [
                    "climb"
                  ],
                  "kind": "chest",
                  "reward": "skillRune",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "88f4cd303b",
              "_$type": "Sprite3D",
              "name": "chifeng_wanfengScroll",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 300,
                  "y": 0,
                  "z": 1700
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_wanfengScroll",
                  "needs": [
                    "spiritSight"
                  ],
                  "kind": "lore",
                  "reward": "lore_mapleBurnerOrigin",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "8896ca3d6c",
              "_$type": "Sprite3D",
              "name": "chifeng_glideLanding",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 100,
                  "y": 0,
                  "z": 1500
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_glideLanding",
                  "needs": [
                    "glide"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "01922fa09e",
              "_$type": "Sprite3D",
              "name": "chifeng_rootRock",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 556,
                  "y": 0,
                  "z": 1240
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "chifeng_rootRock",
                  "needs": [
                    "breakRock"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "crackedRock",
                  "inner": 4
                }
              ]
            }
          ]
        },
        {
          "_$id": "00af6243fe",
          "_$type": "Sprite3D",
          "name": "Waystones",
          "_$child": [
            {
              "_$id": "1c89df7632",
              "_$type": "Sprite3D",
              "name": "waystone_shili",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 186,
                  "y": 0,
                  "z": -416
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "changfeng_shili",
                  "waystoneName": "十里亭驿"
                }
              ]
            },
            {
              "_$id": "4c2eb1537a",
              "_$type": "Sprite3D",
              "name": "waystone_windmill",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 396,
                  "y": 0,
                  "z": 509
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "changfeng_windmill",
                  "waystoneName": "风车岗"
                }
              ]
            },
            {
              "_$id": "fa4599f373",
              "_$type": "Sprite3D",
              "name": "waystone_wangxiang",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -376,
                  "y": 0,
                  "z": -518
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "changfeng_wangxiang",
                  "waystoneName": "望乡坡"
                }
              ]
            },
            {
              "_$id": "960df20651",
              "_$type": "Sprite3D",
              "name": "waystone_fenglin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -428,
                  "y": 0,
                  "z": 1064
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "chifeng_fenglin",
                  "waystoneName": "枫林村"
                }
              ]
            },
            {
              "_$id": "39cdadf7e8",
              "_$type": "Sprite3D",
              "name": "waystone_wanfeng",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 302,
                  "y": 0,
                  "z": 1700
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "chifeng_wanfeng",
                  "waystoneName": "晚枫亭"
                }
              ]
            },
            {
              "_$id": "528f9154b7",
              "_$type": "Sprite3D",
              "name": "waystone_jinye",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 496,
                  "y": 0,
                  "z": 1156
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "chifeng_jinye",
                  "waystoneName": "金叶岗"
                }
              ]
            }
          ]
        },
        {
          "_$id": "80f3107c43",
          "_$type": "Sprite3D",
          "name": "WeatherStones",
          "_$child": [
            {
              "_$id": "2c224d03e1",
              "_$type": "Sprite3D",
              "name": "weatherstone_shili",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 165,
                  "y": 0,
                  "z": -410
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "changfeng_shili_stone",
                  "stoneName": "十里亭驿观天石"
                }
              ]
            },
            {
              "_$id": "cdde1557e8",
              "_$type": "Sprite3D",
              "name": "weatherstone_fenglin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -455,
                  "y": 0,
                  "z": 1040
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "chifeng_fenglin_stone",
                  "stoneName": "枫林村观天石"
                }
              ]
            }
          ]
        },
        {
          "_$id": "41636c0353",
          "_$type": "Sprite3D",
          "name": "ResourcePoints",
          "_$child": [
            {
              "_$id": "817f5dfcf3",
              "_$type": "Sprite3D",
              "name": "rare_windbell",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 500,
                  "y": 0,
                  "z": 420
                }
              },
              "_$comp": [
                {
                  "_$type": "1633ebf8-023c-444f-b8e3-8f9b2f899b5b",
                  "scriptPath": "../src/editor/ResourcePoint.ts",
                  "pointId": "changfeng_windbell",
                  "materialId": "windbell",
                  "weather": "wind",
                  "radius": 3
                }
              ]
            },
            {
              "_$id": "2124d1b8cb",
              "_$type": "Sprite3D",
              "name": "rare_mapleHeart",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -500,
                  "y": 0,
                  "z": 2000
                }
              },
              "_$comp": [
                {
                  "_$type": "1633ebf8-023c-444f-b8e3-8f9b2f899b5b",
                  "scriptPath": "../src/editor/ResourcePoint.ts",
                  "pointId": "chifeng_mapleHeart",
                  "materialId": "mapleHeart",
                  "period": "dusk",
                  "radius": 3
                }
              ]
            }
          ]
        },
        {
          "_$id": "623abd5a66",
          "_$type": "Sprite3D",
          "name": "Spawns",
          "_$child": [
            {
              "_$id": "239d0d735f",
              "_$type": "Sprite3D",
              "name": "wolf_den",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 90,
                  "y": 0,
                  "z": 40
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "3167b0409e",
              "_$type": "Sprite3D",
              "name": "imp_trail",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 30,
                  "y": 0,
                  "z": -120
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "imp",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "528d717dea",
              "_$type": "Sprite3D",
              "name": "muge_wolves_a",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -170,
                  "y": 0,
                  "z": 270
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 4,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "585404887a",
              "_$type": "Sprite3D",
              "name": "muge_wolves_b",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -230,
                  "y": 0,
                  "z": 330
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "f46a7b7303",
              "_$type": "Sprite3D",
              "name": "windmill_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 300,
                  "y": 0,
                  "z": 520
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 4,
                  "radius": 12,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "5ef7fee15a",
              "_$type": "Sprite3D",
              "name": "shili_imps",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 300,
                  "y": 0,
                  "z": -250
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "imp",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "c19b2e7ee0",
              "_$type": "Sprite3D",
              "name": "wangxiang_imps",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -300,
                  "y": 0,
                  "z": -400
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "imp",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "ec173f1945",
              "_$type": "Sprite3D",
              "name": "muge_boar",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -104,
                  "y": 0,
                  "z": 300
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "boar",
                  "count": 1,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "6d62ba9db3",
              "_$type": "Sprite3D",
              "name": "shili_boars",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 504,
                  "y": 0,
                  "z": -292
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "boar",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "7cda78aabd",
              "_$type": "Sprite3D",
              "name": "windmill_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 392,
                  "y": 0,
                  "z": 172
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 1,
                  "radius": 6,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "e9d4464d59",
              "_$type": "Sprite3D",
              "name": "windmill_camp_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 408,
                  "y": 0,
                  "z": 172
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "wolf",
                  "count": 3,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "e030da06f6",
              "_$type": "Sprite3D",
              "name": "hongye_boars",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -632,
                  "y": 0,
                  "z": 1260
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "boar",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "5b6a307d8f",
              "_$type": "Sprite3D",
              "name": "hongye_monkeys",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -168,
                  "y": 0,
                  "z": 1020
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "monkey",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "957346dcc0",
              "_$type": "Sprite3D",
              "name": "jinye_monkeys",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 424,
                  "y": 0,
                  "z": 956
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "monkey",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "e3ac4f3c2c",
              "_$type": "Sprite3D",
              "name": "jinye_sprites",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 72,
                  "y": 0,
                  "z": 1260
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mapleSprite",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "3fda9d03ad",
              "_$type": "Sprite3D",
              "name": "jinye_boars",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 712,
                  "y": 0,
                  "z": 1020
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "boar",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "233cbc5595",
              "_$type": "Sprite3D",
              "name": "xieyang_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -472,
                  "y": 0,
                  "z": 1932
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "boar",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "8662d59075",
              "_$type": "Sprite3D",
              "name": "xieyang_monkeys",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -568,
                  "y": 0,
                  "z": 2028
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "monkey",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "bd060b9fd5",
              "_$type": "Sprite3D",
              "name": "wanfeng_sprites",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 408,
                  "y": 0,
                  "z": 1820
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mapleSprite",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "66734d1317",
              "_$type": "Sprite3D",
              "name": "wanfeng_monkeys",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 152,
                  "y": 0,
                  "z": 1852
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "monkey",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "_$comp": [
    {
      "_$type": "7bad1742-6eed-4d8d-81c0-501dc5bf03d6",
      "scriptPath": "../src/Main.ts"
    }
  ]
}