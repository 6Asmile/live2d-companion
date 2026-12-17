# 素材来源

## 0.16.0 试听

`viewer/assets/asuna/daily/speech/coral.pcm` 和 `shimmer.pcm` 是测试用 OpenAI AI 合成语音。用 `gpt-realtime-2.1-mini` 朗读「嗨，你回来啦。今天过得怎么样？」。单声道 24 kHz、16 位小端 PCM，分别长 3.45 秒和 3.75 秒。没有使用麦克风录音。

## 0.15.0 日常语音

`viewer/assets/asuna/daily/speech/` 包含两段为本项目合成的普通话试音。使用 OpenAI 的 `gpt-realtime-2.1-mini` 和 `marin` 音色，单声道 24 kHz、16 位小端 PCM。文字、情绪与动作见 `viewer/daily/replay.mjs`。两段均为 AI 合成的说话声，不含用户录音或配乐。按钮仅从本机读取。

| 文件 | 时长 | SHA-256 |
| --- | --- | --- |
| greeting.pcm | 1.65 秒 | `3457968ee9e9505658b5caf245728a76225e59dd286094b98d73bf038562a700` |
| question.pcm | 1.70 秒 | `4e171ff3df93a07a34781c71cb8cca458b01c58a93fc69ba97a7296c1964b102` |

`viewer/daily/mandarin.mjs` 中的粗粒度口型表由 `scripts/build_articulation.py` 通过 [pypinyin 0.55.0](https://pypi.org/project/pypinyin/0.55.0/) 的声母、韵母分类生成，保留[原许可](docs/licenses/pypinyin.txt)。运行时直接加载本地表。

## 原有角色

`viewer/assets/` 原有五个角色来自 dongpen-max/live2d-agent-kit，基准版本 `d83ffbba403a8c57bb6df3fe5fbfcc7d366b1149`。上游代码许可与署名保留于 LICENSE。

亚丝娜示例以用户提供的参考图为基础，使用 Google Flow 制作母图与拆分素材，再经过本地对齐、透明化与绑定。原始参考、母图、PSD 与部件保存在 `source/asuna_refined/`；历史说明记录当时的制作版本。

亚丝娜（Asuna / 结城明日奈）为《刀剑神域》中的角色，角色设计及相关视觉权利归原权利人。代码的 MIT 许可不改变角色素材的权利归属。

`docs/assets/` 展示本项目实际运行画面，动图为内置示例对话。本仓库未包含此前下载的 Cubism SDK、Core、Java 工具链或官方示例模型。

## 全身排练版

- `source/asuna_stage/` 的两张透明图集基于已有角色资料和用户提供的参考，用图像生成工具补绘。双手手势由六组图形分左右注册。下装素材包括裙褶、长摆、腿和靴子。原始上身继续来自 `source/asuna_refined/`。生成的 PSD 供对齐和修图使用。
- `viewer/assets/asuna/stage/score.json` 是两套新编单人练习数据，动作解算见 `viewer/stage-motion.js`。`scripts/rhythm.js` 生成两种速度的练习伴奏。预设名称标示风格来源，未附电影片段、原曲、原唱或他人的舞蹈录屏。
- `viewer/assets/asuna/stage/audio/` 中的中文开场和收尾采用 Windows Microsoft Yaoyao 本机合成。语音来源及文本见 `playlist.json`。本地选择的伴奏和个人录音只在浏览器页面内使用。

## 月白开衫的针织侧片

左右袖窿下方增加了两块独立布片。参考图是已登记的 [Forge 针织上袖](viewer/assets/asuna/daily/celeste_upperL.png)，原图和署名见下文的月白系列。[Google Flow 原图](source/asuna_daily/flow/cardigan.jpg) 为 1752 × 2336 像素的双片绿幕图。[生成记录](source/asuna_daily/flow/cardigan.json) 保存提示词、设置与两张图的 SHA-256。

[登记脚本](scripts/register_cardigan.cjs) 校验原图，去掉绿幕，按袖窿、腰线和下摆对齐针织纹理。运行 `node scripts/daily-art.cjs` 会写入 [透明版型](viewer/assets/asuna/daily/celeste_panels.png) 和 [定位表](source/asuna_daily/bindings.json)。网页与模板共用这张图，PSD 的「16 月白开衫」组保留两片各自的图层。

## 双向侧脸

[四张原图](source/asuna_refined/profiles/) 在同一个 Google Flow 项目里分别从 [P00_master.jpg](source/asuna_refined/source/P00_master.jpg) 编辑。每张为 1752 × 2336 像素，保留下载时的 JPEG 文件。[生成记录](source/asuna_refined/profiles/prompts.json) 保存所用的 Nano Banana 3 设置、四条提示词和文件校验值。L、R 指画面左、右，55° 和 90° 指绑定的目标角度。

[轮廓和定位点](scripts/art-tools/profile/keys.cjs) 分别标出每张原画的发际线、编发、耳朵、发结和鬓发。[侧脸登记脚本](scripts/register_profile_views.cjs) 读取四张原图、已有的净脸和三视图登记表，按鼻尖、唇线和下巴校准轮廓。右侧素材在登记时统一坐标方向，在渲染时恢复原朝向。

[运行时图集](viewer/assets/asuna/daily/profile/) 按头发与耳廓、发尾、鬓发、脸颊分成四张透明 PNG。每张图集上排为 55°，下排为 90°，两列分别取自左、右原画。[views.js](viewer/assets/asuna/daily/profile/views.js) 记录排列顺序、轮廓和校验值。眉眼和嘴型沿用可活动的正面分件。重建时先运行原三视图的登记脚本，再[重建四角度图集](docs/daily.md#重建与复测)。

左右 55° 原画中，鼻尖与远侧发丝的线条相接。脸颊图集沿用净脸的轮廓，只向内取原画的肤色。鼻梁的形状由登记表里的轮廓线控制，避免把头发的墨线重复带到脸上。

[pick.png](viewer/assets/asuna/daily/profile/pick.png) 只保存四张图集缩小后的透明度。程序按登记表的行号读取点击区域，前后两层头发复用同一份数据。它和四张图集由同一个脚本输出，换原画时请一起更新。

## 0.9.0 日常版

[侧脸](viewer/assets/asuna/daily/profile/) 取自用户提供的[角色三视图](source/asuna_refined/source/reference.png)中朝画面左边的侧视图。用已有的 [Flow 净脸](source/asuna_refined/parts/face.png) 覆盖固定五官，保留原侧脸轮廓的墨色。右侧脸复用反向纹理坐标。眉眼、口型、发饰和耳坠各自绑定。未使用新的生成图。

[登记脚本](scripts/register_profile.cjs) 按三倍采样坐标提取脸、编发和耳朵、发尾、鬓发四张透明 PNG。放大采样方便对齐原有网格，原始侧脸细节仍受三视图分辨率限制。[登记表](viewer/assets/asuna/daily/profile/registration.js) 保存裁切原点、范围以及输入和输出的 SHA-256。后颈与头顶共用一张图，按耳下位置分两次绘制。

登记表中的 `ProfileArt.bridge` 从额头到下巴每隔两个画布单位记录一组正侧脸轮廓。转头时，两套脸部网格以同一颈部位置对齐。侧面鼻尖和唇线的距离数据保存在[材质图集](viewer/assets/asuna/daily/relief.png)中。更换原设定图或净脸后，需要重新登记轮廓并[重建材质](docs/daily.md#重建与复测)。

六张背景继续使用下列库里的文件。教室前排桌椅的遮挡轮廓和各房间的地面位置由 [ground.js](viewer/daily/ground.js) 按背景坐标登记。文档中的新配图取自本机日常页。

## 0.8.0 日常版

晨光教室使用 Summer Engine 素材库中 toa lalalalalalal 发布的 [VN Background · Classroom Morning](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。页面标注为 Free，并注明原作者使用 Grok Imagine 制作。项目直接使用库中既有的 1280 × 720 PNG，预览按钮与场景共用原文件。文件为 [bg_classroom.png](viewer/assets/asuna/daily/scenes/bg_classroom.png)，SHA-256 为 `445b4f524cce6bd7ad17c33e5cffe940a34deafdae252868ed6dde7997ae80cb`。素材沿用来源页条件，不纳入代码的 MIT 许可。

人物继续使用下文登记的 Flow 图层和衣装素材。下颌轮廓、表情、衣袖与随动光源由查看器计算，未另行生成角色或替换源画。

## 0.7.0 日常版

画室、雨夜书房、观星台、花房和露台取自 Peng Xiao 的 [Live2D Forge 场景库](https://github.com/pengx17/live2d-forge/tree/8fd18e6f23bdf958601f1f5d784545f619697630/stage/relight_maps)。[场景清单](source/asuna_daily/forge/scenes.json) 记录上游版本及十个 Git blob 的 SHA-1。五张原图和对应的五张缩略图原样放在 `viewer/assets/asuna/daily/scenes/`，沿用[上游 MIT 许可](source/asuna_daily/forge/LICENSE)。

特写用的脸、眉、眼、嘴和前发取自本项目既有的 [Google Flow 分层](source/asuna_refined/parts/rig_manifest.json)。[登记脚本](scripts/register_portrait.mjs) 将其中 18 张透明 PNG 原样复制到 `viewer/assets/asuna/daily/portrait/`，并记录它们在 1752 × 2336 母图上的范围。光影、肩颈衔接和转身由浏览器实时计算。文档中的场景图为本项目界面截图。

月白服装、饰物和参考实现来自 [Live2D Forge](https://github.com/pengx17/live2d-forge/tree/67091bb85f9906e5092a591d4e84464489303b4c)。作者 Peng Xiao，项目采用 [MIT 许可](source/asuna_daily/forge/LICENSE)。[原始层清单](source/asuna_daily/forge/layers.json) 记录原始包与每层的校验值。只复用原创演示角色 Celeste 的衣料、缎带及首饰图层。离线提取命令为 `node scripts/import_forge.cjs 本地模型包路径`。不需要外部角色、配音或联网运行时。

[EvoLink 示例库](https://github.com/EvoLinkAI/Awesome-Nano-Banana-3-usecases-library) 与[分层和光照示例](https://evolink.ai/nano-banana-3-prompts) 用于了解设计方法。本地绘制与材质估计见[日常光影](docs/lighting.md)。

## 0.6.0 日常版

新图板位于 [source/asuna_daily/atelier](source/asuna_daily/atelier/)。本轮使用 ImageGen 按现有角色的画风与用户提供的穿搭参考生成分离素材，每张 PNG 对应一个同名 TXT，记录制作提示词。

| 图板 | 用途 |
| --- | --- |
| Hands、Gestures | 侧垂、手背、掌心、掩笑、拢头发与加油时的拳面 |
| Amber、Iris | 琥珀花庭、月下鸢尾的上衣、上下袖和裙片 |
| Daywear | 杏仁奶霜、丁香微星的内搭上下装 |
| Lace、Shoes | 三种蕾丝边袜子和三种鞋的多角度图 |
| Satine、Porcelain | 珍珠蔷薇和青瓷玉兰的领片、腰褶、提花和裙摆 |

图集登记见 `scripts/atelier.cjs`，与 `scripts/daily-art.cjs` 一起重建部件。前一版素材保留在原目录，0.6 的 `docs/assets/daily-preview.png` 展示六套新增造型。0.6 日常版压缩包剔除了旧排练的音轨与伴奏脚本。

## 0.5.0 日常版

源图来自本项目原有角色图集和用户给出的参考。`source/asuna_daily/` 的 `hands.jpg`、`signs.jpg`、`sailor.jpg`、`sport.jpg`、`boots.jpg` 是在用户已登录的 Google Flow 工作区用 Nano Banana 3 制作的五张 2496 × 1664 图板。`prompts.json` 记录生成说明与校验信息。`bindings.json` 描述取材、缩放、镜像和关节锚点。程序运行只读取本地素材。

`scripts/daily-art.cjs` 负责图板抠取、装配、带运动打底的身体网格贴图、袜子和内衬。`scripts/sample-outfit.cjs` 在学院模板上制作格纹、嵌花与金色装饰。`Daily-Layers.psd` 是日常版 WebGL2 逐层渲染的像素层文件，`docs/assets/daily-preview.png` 是同一角色六种状态的实际渲染。`scripts/training-art.cjs` 绘制训练背心、短裤、校准服和内衬。0.5 沿用已有五张图板，以本地分层、绑定和程序绘制补全版型。上游软件署名和示例角色的权利归属保持不变。分享或公开使用角色素材前请核对相应授权。
