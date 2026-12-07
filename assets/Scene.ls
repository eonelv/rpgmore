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
            },
            {
              "_$id": "3b9d4623e6",
              "_$type": "Sprite3D",
              "name": "town_yuge",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1464,
                  "y": 0,
                  "z": -431
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "yuge",
                  "radius": 30,
                  "paved": false
                }
              ]
            },
            {
              "_$id": "5c20776f3d",
              "_$type": "Sprite3D",
              "name": "town_shoulin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 922,
                  "y": 0,
                  "z": -1994
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "shoulin",
                  "radius": 30,
                  "paved": false
                }
              ]
            },
            {
              "_$id": "fdfadd3b52",
              "_$type": "Sprite3D",
              "name": "town_xiayin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -924,
                  "y": 0,
                  "z": -1836
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "xiayin",
                  "radius": 30,
                  "paved": false
                }
              ]
            },
            {
              "_$id": "1b100c468c",
              "_$type": "Sprite3D",
              "name": "town_longji",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -628,
                  "y": 0,
                  "z": -1444
                }
              },
              "_$comp": [
                {
                  "_$type": "e0d55a5c-97a8-44de-b8bb-11afc530d3ff",
                  "scriptPath": "../src/editor/TownArea.ts",
                  "townId": "longji",
                  "radius": 30,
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
            },
            {
              "_$id": "802f6dd7c5",
              "_$type": "Sprite3D",
              "name": "npc_fisherman",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1474,
                  "y": 0,
                  "z": -431
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "fisherman"
                }
              ]
            },
            {
              "_$id": "cc92966e03",
              "_$type": "Sprite3D",
              "name": "npc_boatman",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1464,
                  "y": 0,
                  "z": -421
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "boatman"
                }
              ]
            },
            {
              "_$id": "4d656874d7",
              "_$type": "Sprite3D",
              "name": "npc_grocerYuge",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1454,
                  "y": 0,
                  "z": -431
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "grocerYuge"
                }
              ]
            },
            {
              "_$id": "a078f108db",
              "_$type": "Sprite3D",
              "name": "npc_netmender",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1464,
                  "y": 0,
                  "z": -441
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "netmender"
                }
              ]
            },
            {
              "_$id": "c0a6159f55",
              "_$type": "Sprite3D",
              "name": "npc_warden",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 922,
                  "y": 0,
                  "z": -2004
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "warden"
                }
              ]
            },
            {
              "_$id": "d7af210f1d",
              "_$type": "Sprite3D",
              "name": "npc_herbalistMist",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 932,
                  "y": 0,
                  "z": -1994
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "herbalistMist"
                }
              ]
            },
            {
              "_$id": "92041b78ce",
              "_$type": "Sprite3D",
              "name": "npc_tracker",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 922,
                  "y": 0,
                  "z": -1984
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "tracker"
                }
              ]
            },
            {
              "_$id": "7697d9e8ee",
              "_$type": "Sprite3D",
              "name": "npc_woodcutter",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 912,
                  "y": 0,
                  "z": -1994
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "woodcutter"
                }
              ]
            },
            {
              "_$id": "ab5d5e22a4",
              "_$type": "Sprite3D",
              "name": "npc_taoist",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -924,
                  "y": 0,
                  "z": -1846
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "taoist"
                }
              ]
            },
            {
              "_$id": "4a4e339283",
              "_$type": "Sprite3D",
              "name": "npc_postmasterDaughter",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -914,
                  "y": 0,
                  "z": -1836
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "postmasterDaughter"
                }
              ]
            },
            {
              "_$id": "659de1d8e2",
              "_$type": "Sprite3D",
              "name": "npc_grocerXiayin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -924,
                  "y": 0,
                  "z": -1826
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "grocerXiayin"
                }
              ]
            },
            {
              "_$id": "316c86e0b7",
              "_$type": "Sprite3D",
              "name": "npc_gardener",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -934,
                  "y": 0,
                  "z": -1836
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "gardener"
                }
              ]
            },
            {
              "_$id": "2a32eff50b",
              "_$type": "Sprite3D",
              "name": "npc_peakElder",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -628,
                  "y": 0,
                  "z": -1454
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "peakElder"
                }
              ]
            },
            {
              "_$id": "8d04632924",
              "_$type": "Sprite3D",
              "name": "npc_tailor",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -618,
                  "y": 0,
                  "z": -1444
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "tailor"
                }
              ]
            },
            {
              "_$id": "e506069915",
              "_$type": "Sprite3D",
              "name": "npc_cookLongji",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -628,
                  "y": 0,
                  "z": -1434
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "cookLongji"
                }
              ]
            },
            {
              "_$id": "486b0b840e",
              "_$type": "Sprite3D",
              "name": "npc_smithLongji",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -638,
                  "y": 0,
                  "z": -1444
                }
              },
              "_$comp": [
                {
                  "_$type": "cbc66b89-1859-496f-84b3-5226fc24c4a6",
                  "scriptPath": "../src/editor/NpcPoint.ts",
                  "npcId": "smithLongji"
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
            },
            {
              "_$id": "927ae9a2de",
              "_$type": "Sprite3D",
              "name": "lair_coldPoolDragon",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 972,
                  "y": 0,
                  "z": -164
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "coldPoolDragon",
                  "radius": 35
                }
              ]
            },
            {
              "_$id": "8ce90e82a9",
              "_$type": "Sprite3D",
              "name": "lair_vineMother",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 2069,
                  "y": 0,
                  "z": -1312
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "vineMother",
                  "radius": 30
                }
              ]
            },
            {
              "_$id": "d847444c15",
              "_$type": "Sprite3D",
              "name": "lair_mirrorGuest",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1265,
                  "y": 0,
                  "z": -1484
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "mirrorGuest",
                  "radius": 30
                }
              ]
            },
            {
              "_$id": "9b484d17ab",
              "_$type": "Sprite3D",
              "name": "lair_thunderRoc",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 249,
                  "y": 0,
                  "z": -1904
                }
              },
              "_$comp": [
                {
                  "_$type": "f4341128-b242-4204-b129-8a617e076481",
                  "scriptPath": "../src/editor/BossLair.ts",
                  "bossId": "thunderRoc",
                  "radius": 35,
                  "stoneAngle": 200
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
                  "stamp": "spiritGate",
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
                  "x": 236,
                  "y": 0,
                  "z": 846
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
                  "stamp": "chasm",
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
                  "stamp": "vineGate",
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
                  "x": 119,
                  "y": 0,
                  "z": 1674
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
                  "stamp": "spiritGate",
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
                  "stamp": "chasm",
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
            },
            {
              "_$id": "d3653fe2f9",
              "_$type": "Sprite3D",
              "name": "mingyue_reedIsle",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1055,
                  "y": 0,
                  "z": 547
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_reedIsle",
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
              "_$id": "c28cb11b99",
              "_$type": "Sprite3D",
              "name": "mingyue_iceCave",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1066,
                  "y": 0,
                  "z": -366
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_iceCave",
                  "needs": [
                    "ice"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "rapidsGate",
                  "inner": 4,
                  "gateAngle": 90
                }
              ]
            },
            {
              "_$id": "def22e7f9a",
              "_$type": "Sprite3D",
              "name": "mingyue_waterfall",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1457,
                  "y": 0,
                  "z": 230
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_waterfall",
                  "needs": [
                    "climb"
                  ],
                  "kind": "chest",
                  "reward": "skillRune_lake",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "5132da3229",
              "_$type": "Sprite3D",
              "name": "mingyue_lakeWreck",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1081,
                  "y": 0,
                  "z": -305
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_lakeWreck",
                  "needs": [
                    "spiritSight",
                    "swim"
                  ],
                  "kind": "lore",
                  "reward": "lore_shipOwner",
                  "stamp": "moatGate",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "ec6c1b3cff",
              "_$type": "Sprite3D",
              "name": "mingyue_glideToIsland",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1433,
                  "y": 0,
                  "z": 238
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_glideToIsland",
                  "needs": [
                    "glide"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "chasm",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "29ec341776",
              "_$type": "Sprite3D",
              "name": "mingyue_crackedCave",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1552,
                  "y": 0,
                  "z": -407
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_crackedCave",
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
              "_$id": "dcd5c602bf",
              "_$type": "Sprite3D",
              "name": "mingyue_lightningRod",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1066,
                  "y": 0,
                  "z": -286
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "mingyue_lightningRod",
                  "needs": [
                    "thunder"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "thunderGate",
                  "inner": 3,
                  "gateAngle": 0
                }
              ]
            },
            {
              "_$id": "e3d42045f1",
              "_$type": "Sprite3D",
              "name": "miwu_fireflyGate",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1875,
                  "y": 0,
                  "z": -1844
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_fireflyGate",
                  "needs": [
                    "spiritSight"
                  ],
                  "kind": "lore",
                  "reward": "lore_wardenOath",
                  "stamp": "spiritGate",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "4b43d553c5",
              "_$type": "Sprite3D",
              "name": "miwu_fogAltar",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1829,
                  "y": 0,
                  "z": -1072
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_fogAltar",
                  "needs": [
                    "wind"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "none",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "2ce8e0f568",
              "_$type": "Sprite3D",
              "name": "miwu_vineTomb",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 730,
                  "y": 0,
                  "z": -1578
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_vineTomb",
                  "needs": [
                    "fire"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "vineWall",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "fb8ca91c7e",
              "_$type": "Sprite3D",
              "name": "miwu_treeCrown",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1629,
                  "y": 0,
                  "z": -752
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_treeCrown",
                  "needs": [
                    "climb"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "26592f84ae",
              "_$type": "Sprite3D",
              "name": "miwu_cliffFar",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 729,
                  "y": 0,
                  "z": -960
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_cliffFar",
                  "needs": [
                    "glide"
                  ],
                  "kind": "chest",
                  "reward": "skillRune_fog",
                  "stamp": "chasm",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "99ab51d20f",
              "_$type": "Sprite3D",
              "name": "miwu_undergroundRiver",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1122,
                  "y": 0,
                  "z": -1826
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "miwu_undergroundRiver",
                  "needs": [
                    "swim",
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
              "_$id": "1013c84337",
              "_$type": "Sprite3D",
              "name": "qixia_scriptureRoom",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1112,
                  "y": 0,
                  "z": -1963
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_scriptureRoom",
                  "needs": [
                    "spiritSight",
                    "fire"
                  ],
                  "kind": "lore",
                  "reward": "lore_xiayinMaster",
                  "stamp": "vineGate",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "7d28f7e082",
              "_$type": "Sprite3D",
              "name": "qixia_grotto",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1161,
                  "y": 0,
                  "z": -1188
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_grotto",
                  "needs": [
                    "swim",
                    "climb"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "moat",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "dde7935296",
              "_$type": "Sprite3D",
              "name": "qixia_bridgeCliff",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1886,
                  "y": 0,
                  "z": -2007
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_bridgeCliff",
                  "needs": [
                    "spiritSight"
                  ],
                  "kind": "chest",
                  "reward": "lockChest",
                  "stamp": "gorge",
                  "inner": 3,
                  "thickness": 10
                }
              ]
            },
            {
              "_$id": "3c77523235",
              "_$type": "Sprite3D",
              "name": "qixia_windTop",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -2002,
                  "y": 0,
                  "z": -1707
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_windTop",
                  "needs": [
                    "glide"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "chasm",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "6aa992309a",
              "_$type": "Sprite3D",
              "name": "qixia_oldRoad",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1620,
                  "y": 0,
                  "z": -1460
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_oldRoad",
                  "needs": [
                    "breakRock"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "crackedRock",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "e832f81937",
              "_$type": "Sprite3D",
              "name": "qixia_bronzeCauldron",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1092,
                  "y": 0,
                  "z": -1988
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "qixia_bronzeCauldron",
                  "needs": [
                    "thunder"
                  ],
                  "kind": "chest",
                  "reward": "legendaryAffixRecipe",
                  "stamp": "thunderGate",
                  "inner": 3,
                  "gateAngle": 90
                }
              ]
            },
            {
              "_$id": "d24342a560",
              "_$type": "Sprite3D",
              "name": "canglong_cloudLadder",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -193,
                  "y": 0,
                  "z": -1049
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_cloudLadder",
                  "needs": [
                    "spiritSight"
                  ],
                  "kind": "lore",
                  "reward": "lore_rocGuardian",
                  "stamp": "none",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "4ab615e6c3",
              "_$type": "Sprite3D",
              "name": "canglong_peakTop",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -175,
                  "y": 0,
                  "z": -2131
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_peakTop",
                  "needs": [],
                  "kind": "chest",
                  "reward": "ability_glide",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "442f7c0689",
              "_$type": "Sprite3D",
              "name": "canglong_eagleNest",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 353,
                  "y": 0,
                  "z": -2008
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_eagleNest",
                  "needs": [
                    "climb"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "none",
                  "inner": 3
                }
              ]
            },
            {
              "_$id": "97fd07beb7",
              "_$type": "Sprite3D",
              "name": "canglong_farIsle",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 409,
                  "y": 0,
                  "z": -1400
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_farIsle",
                  "needs": [
                    "glide",
                    "swim"
                  ],
                  "kind": "shrine",
                  "reward": "shrine",
                  "stamp": "chasmMoat",
                  "inner": 4,
                  "thickness": 40
                }
              ]
            },
            {
              "_$id": "b68401ceca",
              "_$type": "Sprite3D",
              "name": "canglong_iceCave",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 121,
                  "y": 0,
                  "z": -1336
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_iceCave",
                  "needs": [
                    "coldResist",
                    "fire"
                  ],
                  "kind": "chest",
                  "reward": "lockChest",
                  "stamp": "vineWall",
                  "inner": 4
                }
              ]
            },
            {
              "_$id": "18f75db57f",
              "_$type": "Sprite3D",
              "name": "canglong_thunderGate",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -454,
                  "y": 0,
                  "z": -1924
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_thunderGate",
                  "needs": [
                    "thunder"
                  ],
                  "kind": "chest",
                  "reward": "purpleGear",
                  "stamp": "thunderGate",
                  "inner": 3,
                  "gateAngle": 180
                }
              ]
            },
            {
              "_$id": "d4affea912",
              "_$type": "Sprite3D",
              "name": "canglong_crackedTunnel",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -244,
                  "y": 0,
                  "z": -852
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_crackedTunnel",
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
              "_$id": "ed405a89eb",
              "_$type": "Sprite3D",
              "name": "canglong_poisonMine",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 353,
                  "y": 0,
                  "z": -1896
                }
              },
              "_$comp": [
                {
                  "_$type": "23820524-e152-4fe7-bbf5-eda18eecd4b6",
                  "scriptPath": "../src/editor/LockSpotPoint.ts",
                  "spotId": "canglong_poisonMine",
                  "needs": [
                    "poisonResist"
                  ],
                  "kind": "chest",
                  "reward": "lockChest",
                  "stamp": "none",
                  "inner": 3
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
            },
            {
              "_$id": "4dea62d757",
              "_$type": "Sprite3D",
              "name": "waystone_yuge",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1450,
                  "y": 0,
                  "z": -445
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "mingyue_yuge",
                  "waystoneName": "渔歌渡"
                }
              ]
            },
            {
              "_$id": "9ea6bf4346",
              "_$type": "Sprite3D",
              "name": "waystone_shoulin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 908,
                  "y": 0,
                  "z": -2008
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "miwu_shoulin",
                  "waystoneName": "守林人小屋"
                }
              ]
            },
            {
              "_$id": "04281dbf3c",
              "_$type": "Sprite3D",
              "name": "waystone_xiayin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -938,
                  "y": 0,
                  "z": -1850
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "qixia_xiayin",
                  "waystoneName": "霞隐观"
                }
              ]
            },
            {
              "_$id": "746f9d924b",
              "_$type": "Sprite3D",
              "name": "waystone_longji",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -642,
                  "y": 0,
                  "z": -1458
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "canglong_longji",
                  "waystoneName": "龙脊驿"
                }
              ]
            },
            {
              "_$id": "ae0e0ea66e",
              "_$type": "Sprite3D",
              "name": "waystone_luhua",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 763,
                  "y": 0,
                  "z": 347
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "mingyue_luhua",
                  "waystoneName": "芦花滩"
                }
              ]
            },
            {
              "_$id": "1041a64559",
              "_$type": "Sprite3D",
              "name": "waystone_wangyue",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1873,
                  "y": 0,
                  "z": 494
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "mingyue_wangyue",
                  "waystoneName": "望月台"
                }
              ]
            },
            {
              "_$id": "6333555e38",
              "_$type": "Sprite3D",
              "name": "waystone_yinghuo",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1872,
                  "y": 0,
                  "z": -1814
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "miwu_yinghuo",
                  "waystoneName": "萤火洞"
                }
              ]
            },
            {
              "_$id": "ebac85992e",
              "_$type": "Sprite3D",
              "name": "waystone_canglu",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1057,
                  "y": 0,
                  "z": -1024
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "miwu_canglu",
                  "waystoneName": "藏鹿径"
                }
              ]
            },
            {
              "_$id": "304500f719",
              "_$type": "Sprite3D",
              "name": "waystone_xiaguang",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1852,
                  "y": 0,
                  "z": -1044
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "qixia_xiaguang",
                  "waystoneName": "霞光坡"
                }
              ]
            },
            {
              "_$id": "e9677e2c43",
              "_$type": "Sprite3D",
              "name": "waystone_tingquan",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1109,
                  "y": 0,
                  "z": -1180
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "qixia_tingquan",
                  "waystoneName": "听泉潭"
                }
              ]
            },
            {
              "_$id": "5cd64eb6fb",
              "_$type": "Sprite3D",
              "name": "waystone_xuesong",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 285,
                  "y": 0,
                  "z": -1044
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "canglong_xuesong",
                  "waystoneName": "雪松坳"
                }
              ]
            },
            {
              "_$id": "0dc57b897a",
              "_$type": "Sprite3D",
              "name": "waystone_duanyun",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 369,
                  "y": 0,
                  "z": -1896
                }
              },
              "_$comp": [
                {
                  "_$type": "298eb98f-65cd-42bb-8afe-3ae2670ad657",
                  "scriptPath": "../src/editor/WaystonePoint.ts",
                  "waystoneId": "canglong_duanyun",
                  "waystoneName": "断云崖"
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
            },
            {
              "_$id": "73ff39b862",
              "_$type": "Sprite3D",
              "name": "weatherstone_yuge",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1474,
                  "y": 0,
                  "z": -441
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "mingyue_yuge_stone",
                  "stoneName": "渔歌渡观天石"
                }
              ]
            },
            {
              "_$id": "c7365cced6",
              "_$type": "Sprite3D",
              "name": "weatherstone_shoulin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 932,
                  "y": 0,
                  "z": -2004
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "miwu_shoulin_stone",
                  "stoneName": "守林人小屋观天石"
                }
              ]
            },
            {
              "_$id": "3b39b13cd3",
              "_$type": "Sprite3D",
              "name": "weatherstone_xiayin",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -914,
                  "y": 0,
                  "z": -1846
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "qixia_xiayin_stone",
                  "stoneName": "霞隐观观天石"
                }
              ]
            },
            {
              "_$id": "0ceaf21d96",
              "_$type": "Sprite3D",
              "name": "weatherstone_longji",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -618,
                  "y": 0,
                  "z": -1454
                }
              },
              "_$comp": [
                {
                  "_$type": "4b750227-d324-407d-943f-b868c7926eb2",
                  "scriptPath": "../src/editor/WeatherStonePoint.ts",
                  "stoneId": "canglong_longji_stone",
                  "stoneName": "龙脊驿观天石"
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
            },
            {
              "_$id": "027722da0b",
              "_$type": "Sprite3D",
              "name": "rare_glowcap",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1860,
                  "y": 0,
                  "z": -1830
                }
              },
              "_$comp": [
                {
                  "_$type": "1633ebf8-023c-444f-b8e3-8f9b2f899b5b",
                  "scriptPath": "../src/editor/ResourcePoint.ts",
                  "pointId": "miwu_glowcap",
                  "materialId": "glowcap",
                  "period": "night",
                  "radius": 3
                }
              ]
            },
            {
              "_$id": "e642b766d7",
              "_$type": "Sprite3D",
              "name": "rare_glowDew",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1824,
                  "y": 0,
                  "z": -1096
                }
              },
              "_$comp": [
                {
                  "_$type": "1633ebf8-023c-444f-b8e3-8f9b2f899b5b",
                  "scriptPath": "../src/editor/ResourcePoint.ts",
                  "pointId": "qixia_glowDew",
                  "materialId": "glowDew",
                  "weather": "clear",
                  "period": "dawn",
                  "radius": 3
                }
              ]
            },
            {
              "_$id": "b2158dd5cf",
              "_$type": "Sprite3D",
              "name": "rare_thunderCrystal",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 341,
                  "y": 0,
                  "z": -1896
                }
              },
              "_$comp": [
                {
                  "_$type": "1633ebf8-023c-444f-b8e3-8f9b2f899b5b",
                  "scriptPath": "../src/editor/ResourcePoint.ts",
                  "pointId": "canglong_thunderCrystal",
                  "materialId": "thunderCrystal",
                  "weather": "storm",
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
            },
            {
              "_$id": "381d7f0f08",
              "_$type": "Sprite3D",
              "name": "luhua_frogs",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 747,
                  "y": 0,
                  "z": 495
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "frog",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "ae91fdb58f",
              "_$type": "Sprite3D",
              "name": "luhua_reeds",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 735,
                  "y": 0,
                  "z": 375
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "reedWraith",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "73bc903a7d",
              "_$type": "Sprite3D",
              "name": "luhua_frogs_b",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 735,
                  "y": 0,
                  "z": 555
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "frog",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "9cbb92386a",
              "_$type": "Sprite3D",
              "name": "yuge_frogs",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1616,
                  "y": 0,
                  "z": -303
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "frog",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "ea0767a4ca",
              "_$type": "Sprite3D",
              "name": "wangyue_drowned",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1845,
                  "y": 0,
                  "z": 518
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "drowned",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "8b22f3ae09",
              "_$type": "Sprite3D",
              "name": "wangyue_reeds",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1909,
                  "y": 0,
                  "z": 506
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "reedWraith",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "17cb3c1ecd",
              "_$type": "Sprite3D",
              "name": "huxin_drowned",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1078,
                  "y": 0,
                  "z": -270
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "drowned",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "a0c30b26d6",
              "_$type": "Sprite3D",
              "name": "yuge_reeds",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 2032,
                  "y": 0,
                  "z": -355
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "reedWraith",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "2317096335",
              "_$type": "Sprite3D",
              "name": "luhua_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 743,
                  "y": 0,
                  "z": 611
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "reedWraith",
                  "count": 1,
                  "radius": 6,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "090741b2cc",
              "_$type": "Sprite3D",
              "name": "wangyue_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1761,
                  "y": 0,
                  "z": 506
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "frog",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "f279bc8ba3",
              "_$type": "Sprite3D",
              "name": "gumu_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1090,
                  "y": 0,
                  "z": -1858
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mistWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "2c107adcf2",
              "_$type": "Sprite3D",
              "name": "gumu_mushrooms",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1126,
                  "y": 0,
                  "z": -1906
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mushroom",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "05c319db66",
              "_$type": "Sprite3D",
              "name": "yinghuo_mushrooms",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1908,
                  "y": 0,
                  "z": -1814
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mushroom",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "a23329ad70",
              "_$type": "Sprite3D",
              "name": "yinghuo_vines",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1836,
                  "y": 0,
                  "z": -1810
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "vine",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "25f89acdcf",
              "_$type": "Sprite3D",
              "name": "canglu_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1077,
                  "y": 0,
                  "z": -992
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mistWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "e7147958d8",
              "_$type": "Sprite3D",
              "name": "canglu_wolves_b",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1029,
                  "y": 0,
                  "z": -1060
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mistWolf",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "d295011314",
              "_$type": "Sprite3D",
              "name": "qiannian_vines",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1849,
                  "y": 0,
                  "z": -1072
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "vine",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "b0e467a8be",
              "_$type": "Sprite3D",
              "name": "qiannian_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1793,
                  "y": 0,
                  "z": -1052
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mistWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "6ae2c3ffe2",
              "_$type": "Sprite3D",
              "name": "yinghuo_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1880,
                  "y": 0,
                  "z": -1866
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mushroom",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "239887edc1",
              "_$type": "Sprite3D",
              "name": "qiannian_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 1817,
                  "y": 0,
                  "z": -1116
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "vine",
                  "count": 1,
                  "radius": 6,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "887fb3e367",
              "_$type": "Sprite3D",
              "name": "xiaguang_flowers",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1944,
                  "y": 0,
                  "z": -1120
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "flowerSprite",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "16a04ce6f7",
              "_$type": "Sprite3D",
              "name": "xiaguang_flowers_b",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1888,
                  "y": 0,
                  "z": -1044
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "flowerSprite",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "6d5454bdd4",
              "_$type": "Sprite3D",
              "name": "xiaguang_mandrills",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1816,
                  "y": 0,
                  "z": -1044
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mandrill",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "3a58f55519",
              "_$type": "Sprite3D",
              "name": "fenglindu_ghosts",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1096,
                  "y": 0,
                  "z": -2104
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "ghost",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "d5144dbd23",
              "_$type": "Sprite3D",
              "name": "huifeng_mandrills",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1750,
                  "y": 0,
                  "z": -1963
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mandrill",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "2f46c4e336",
              "_$type": "Sprite3D",
              "name": "huifeng_flowers",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1878,
                  "y": 0,
                  "z": -1963
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "flowerSprite",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "a280be2268",
              "_$type": "Sprite3D",
              "name": "tingquan_ghosts",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1101,
                  "y": 0,
                  "z": -1132
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "ghost",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "4e1a9244b8",
              "_$type": "Sprite3D",
              "name": "tingquan_flowers",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1065,
                  "y": 0,
                  "z": -1180
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "flowerSprite",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "4f3648cafe",
              "_$type": "Sprite3D",
              "name": "huifeng_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1782,
                  "y": 0,
                  "z": -2011
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "mandrill",
                  "count": 1,
                  "radius": 6,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "07a2d8738e",
              "_$type": "Sprite3D",
              "name": "tingquan_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -1137,
                  "y": 0,
                  "z": -1224
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "ghost",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "ca4d2d38a8",
              "_$type": "Sprite3D",
              "name": "longji_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -460,
                  "y": 0,
                  "z": -1064
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "snowWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "35a5bf31cb",
              "_$type": "Sprite3D",
              "name": "longji_eagles",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -400,
                  "y": 0,
                  "z": -1044
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "eagle",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "fa1cf26e8e",
              "_$type": "Sprite3D",
              "name": "xuesong_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 321,
                  "y": 0,
                  "z": -1032
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "snowWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "643116cf4b",
              "_$type": "Sprite3D",
              "name": "xuesong_wolves_b",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 249,
                  "y": 0,
                  "z": -1052
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "snowWolf",
                  "count": 3,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "95beabee50",
              "_$type": "Sprite3D",
              "name": "duanyun_eagles",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 361,
                  "y": 0,
                  "z": -1860
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "eagle",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "28d865915d",
              "_$type": "Sprite3D",
              "name": "duanyun_thunderbirds",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 353,
                  "y": 0,
                  "z": -1932
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "thunderBird",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "2d9e6c287f",
              "_$type": "Sprite3D",
              "name": "zhaixing_eagles",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -470,
                  "y": 0,
                  "z": -1940
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "eagle",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "60d85621a9",
              "_$type": "Sprite3D",
              "name": "zhaixing_wolves",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": -378,
                  "y": 0,
                  "z": -1944
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "snowWolf",
                  "count": 2,
                  "radius": 10,
                  "clearRandom": true
                }
              ]
            },
            {
              "_$id": "075ccc3663",
              "_$type": "Sprite3D",
              "name": "duanyun_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 309,
                  "y": 0,
                  "z": -1896
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "eagle",
                  "count": 1,
                  "radius": 6,
                  "clearRandom": true,
                  "elite": true
                }
              ]
            },
            {
              "_$id": "7dd7853b65",
              "_$type": "Sprite3D",
              "name": "xuesong_camp_elite",
              "transform": {
                "localPosition": {
                  "_$type": "Vector3",
                  "x": 377,
                  "y": 0,
                  "z": -1012
                }
              },
              "_$comp": [
                {
                  "_$type": "cbe41eb3-2e76-4b98-9959-1944b4f401a4",
                  "scriptPath": "../src/editor/SpawnPoint.ts",
                  "kind": "snowWolf",
                  "count": 2,
                  "radius": 8,
                  "clearRandom": true,
                  "elite": true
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