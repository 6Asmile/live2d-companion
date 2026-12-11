window.CHARACTERS.unshift({
  "id": "asuna",
  "name": "亚丝娜",
  "aspect": 0.6666666666666666,
  "rigidArmor": true,
  "chestOnClothes": false,
  "detachableClothes": false,
  "idleMotionScale": 0.25,
  "headYawGain": 0.6,
  "headPitchGain": 0.55,
  "defaults": {
    "physChest": 0,
    "physCloth": 0.25,
    "physHair": 0.55,
    "wind": 0.08
  },
  "camera": {
    "bust": {
      "x": 0,
      "y": -0.11,
      "zoom": 1.18
    },
    "full": {
      "x": 0,
      "y": 0,
      "zoom": 0.9
    }
  },
  "interactionHint": "拖动头部：视线与转头<br />拖动身体：姿态联动<br />轻点头发：点头回应<br />右键平移 · 滚轮缩放",
  "landmarks": {
    "headPivot": {
      "x": 0.502283105022831,
      "y": 0.3958185622681221
    },
    "faceCenter": {
      "x": 0.502283105022831,
      "y": 0.2873975501212899
    },
    "faceRx": 0.14554794520547945,
    "faceRy": 0.11412738120719178,
    "bodyPivot": {
      "x": 0.5,
      "y": 0.7705367972317352
    },
    "eyeL": {
      "x": 0.4406392694063927,
      "y": 0.2904409469534817,
      "rx": 0.0410958904109589,
      "ry": 0.02016250401327055
    },
    "eyeR": {
      "x": 0.5610730593607306,
      "y": 0.29006052234945773,
      "rx": 0.0410958904109589,
      "ry": 0.02016250401327055
    },
    "browL": {
      "x": 0.4349315068493151,
      "y": 0.2550614587792523
    },
    "browR": {
      "x": 0.569634703196347,
      "y": 0.2550614587792523
    },
    "mouth": {
      "x": 0.5045662100456622,
      "y": 0.3520697328053653
    },
    "chinTip": {
      "x": 0.502283105022831,
      "y": 0.3817428519192352
    },
    "neckCenterX": 0.502283105022831,
    "neckHalfW": 0.03424657534246575,
    "collarRimY": 0.4110355464290811,
    "hairRootY": 0.1314234624714612,
    "bangsRootY": 0.1314234624714612,
    "ahogeMinY": 0.11240223227026254,
    "ahogeMaxY": 0.16946592287385842,
    "chestCenter": {
      "x": 0.5,
      "y": 0.5118480664954338
    },
    "chestL": {
      "x": 0.4509132420091324,
      "y": 0.5118480664954338,
      "rx": 0.07,
      "ry": 0.04
    },
    "chestR": {
      "x": 0.5507990867579908,
      "y": 0.5118480664954338,
      "rx": 0.07,
      "ry": 0.04
    },
    "cheekL": {
      "x": 0.4269406392694064,
      "y": 0.3170706692351598,
      "rx": 0.035,
      "ry": 0.015
    },
    "cheekR": {
      "x": 0.5810502283105022,
      "y": 0.3170706692351598,
      "rx": 0.035,
      "ry": 0.015
    },
    "sleeveL": {
      "x0": 0.17123287671232876,
      "x1": 0.3767123287671233,
      "y0": 0.5118480664954338,
      "y1": 0.911293900720605
    },
    "sleeveR": {
      "x0": 0.6221461187214612,
      "x1": 0.8276255707762558,
      "y0": 0.5118480664954338,
      "y1": 0.911293900720605
    },
    "skirt": {
      "waistY": 0.7401028289098174,
      "hemY": 0.95,
      "legX": 0.5
    }
  },
  "layers": [
    {
      "id": "back_hair",
      "name": "后发",
      "src": "assets/asuna/layers/02_back_hair.png",
      "deformType": "back_hair",
      "cols": 30,
      "rows": 36,
      "bbox": [
        0.1455078125,
        0.12890625,
        0.861328125,
        0.8522135416666666
      ]
    },
    {
      "id": "body_base",
      "name": "红白制服、胸甲与手臂",
      "src": "assets/asuna/layers/03b_body_base.png",
      "deformType": "body_base",
      "cols": 54,
      "rows": 76,
      "bbox": [
        0.1064453125,
        0.3658854166666667,
        0.8955078125,
        0.9466145833333334
      ]
    },
    {
      "id": "head_base",
      "name": "脸部皮肤与耳朵",
      "src": "assets/asuna/layers/04_head_base.png",
      "deformType": "head_base",
      "cols": 38,
      "rows": 42,
      "bbox": [
        0.361328125,
        0.15625,
        0.6416015625,
        0.3893229166666667
      ]
    },
    {
      "id": "blush",
      "name": "脸红",
      "procedural": "blush",
      "deformType": "blush",
      "surfaceZ": 0,
      "cols": 18,
      "rows": 12,
      "bbox": [
        0.36,
        0.29,
        0.65,
        0.36
      ]
    },
    {
      "id": "eye_open_L",
      "name": "睁眼 L",
      "src": "assets/asuna/layers/05_eye_open_L.png",
      "deformType": "eye_open_L",
      "cols": 22,
      "rows": 18,
      "bbox": [
        0.39453125,
        0.2688802083333333,
        0.47265625,
        0.3098958333333333
      ]
    },
    {
      "id": "eye_open_R",
      "name": "睁眼 R",
      "src": "assets/asuna/layers/06_eye_open_R.png",
      "deformType": "eye_open_R",
      "cols": 22,
      "rows": 18,
      "bbox": [
        0.5283203125,
        0.2682291666666667,
        0.607421875,
        0.3092447916666667
      ]
    },
    {
      "id": "eye_closed_L",
      "name": "闭眼 L",
      "src": "assets/asuna/layers/07_eye_closed_L.png",
      "deformType": "eye_closed_L",
      "cols": 18,
      "rows": 12,
      "bbox": [
        0.3955078125,
        0.2877604166666667,
        0.47265625,
        0.3079427083333333
      ],
      "hiddenInUI": true
    },
    {
      "id": "eye_closed_R",
      "name": "闭眼 R",
      "src": "assets/asuna/layers/08_eye_closed_R.png",
      "deformType": "eye_closed_R",
      "cols": 18,
      "rows": 12,
      "bbox": [
        0.5283203125,
        0.2877604166666667,
        0.6064453125,
        0.3072916666666667
      ],
      "hiddenInUI": true
    },
    {
      "id": "eyebrows",
      "name": "眉毛",
      "src": "assets/asuna/layers/09_eyebrows.png",
      "deformType": "eyebrows",
      "cols": 32,
      "rows": 12,
      "bbox": [
        0.3916015625,
        0.24869791666666666,
        0.6083984375,
        0.2649739583333333
      ]
    },
    {
      "id": "mouth_closed",
      "name": "闭嘴",
      "src": "assets/asuna/layers/10_mouth_closed.png",
      "deformType": "mouth_closed",
      "cols": 14,
      "rows": 10,
      "bbox": [
        0.4736328125,
        0.3444010416666667,
        0.533203125,
        0.35546875
      ]
    },
    {
      "id": "mouth_open",
      "name": "张嘴",
      "src": "assets/asuna/layers/11_mouth_open.png",
      "deformType": "mouth_open",
      "cols": 16,
      "rows": 14,
      "bbox": [
        0.4716796875,
        0.33984375,
        0.533203125,
        0.373046875
      ],
      "hiddenInUI": true
    },
    {
      "id": "front_side_L",
      "name": "左侧发束",
      "src": "assets/asuna/layers/12a_side_left.png",
      "deformType": "front_hair",
      "cols": 22,
      "rows": 40,
      "bbox": [
        0.3017578125,
        0.2578125,
        0.423828125,
        0.6516927083333334
      ],
      "rootY": 0.2607678278396119,
      "noAhoge": true
    },
    {
      "id": "front_side_R",
      "name": "右侧发束",
      "src": "assets/asuna/layers/12b_side_right.png",
      "deformType": "front_hair",
      "cols": 22,
      "rows": 40,
      "bbox": [
        0.56640625,
        0.2578125,
        0.6689453125,
        0.65234375
      ],
      "rootY": 0.2607678278396119,
      "noAhoge": true
    },
    {
      "id": "front_hair",
      "name": "头顶与刘海",
      "src": "assets/asuna/layers/12_front_hair.png",
      "deformType": "front_hair",
      "cols": 36,
      "rows": 34,
      "bbox": [
        0.302734375,
        0.12890625,
        0.67578125,
        0.3352864583333333
      ],
      "rootY": 0.1314234624714612
    }
  ],
  "singleNod": true,
  "motionDurations": {
    "nod": 1.9,
    "tilt": 2.6
  },
  "voice": {
    "src": "assets/asuna/demo.wav",
    "envelope": "assets/asuna/demo-envelope.json"
  }
});
