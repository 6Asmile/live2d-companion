# 触碰、动作惯性与衣料验收

口型、呼吸、眼睑、连续点按与局部放大另见[近景验收](detail-validation.md)。

本页适用于默认角色亚丝娜。左右按画面区分，L 为屏幕左侧，R 为右侧。先在正常播放速度下操作，再用固定路径检查细节。文中的数值是测试条件和判定标准。

## 先在页面试一遍

在项目根目录运行 `python scripts/serve_asuna.py`，Windows 也可双击 `start-viewer.cmd`。打开 [本机预览](http://127.0.0.1:8935/)，保留默认半身视角、物理和跟随开关。普通预览只需 Python 3.10+ 和支持 WebGL2 的浏览器。

| 做什么 | 看哪里 |
| --- | --- |
| 点左脸，再点右脸，各按约 80 毫秒 | 眼睛看向接触侧，同侧眼睑短暂收窄，眉毛和偏头方向随之变化 |
| 按住额头 650 毫秒，再松手 | 按下后就有反应，停留时保持关注，松手后平顺恢复。再试一秒内连点五次，检查有没有排队点头 |
| 在头顶小幅横向、纵向往返各三次 | 短程换向会引起眯眼、笑意和发丝轻压。单向大拖只控制转头 |
| 按住额头向右拖，停半秒，迅速反向松手。再试反向后停半秒才松手 | 比较目光、头、肩和腰的先后，注意发中段和末端的延迟。两次到达同一位置，急放时应该多走一小段 |
| 向外拨垂到胸前的长侧发，再触碰轮廓外侧露出的后发 | 接触处随手指偏移，发根仍跟住头部。松开后观察末端回摆，检查眼角、耳侧和肩部的遮挡 |
| 向外上方拖红金肩饰，再拉白袖。切到全身视角，拖腰带下面的衣料 | 肩饰绕连接处摆动，袖面局部折动。领口、胸甲和扣具保持形状，衣服不会脱离。原画只画到裙子上部 |
| 在「角色与动作」中播放「语音示范」，再用聊天示例复测 | 播放时点脸、点肩、点空白，检查声音和嘴型是否连续。用「停止 / 回正」结束示范，聊天时用输入框旁的「停止」结束回复 |

直接在人物上操作会保留播报。切换角色、切换语音、手动调整参数或选择表演动作仍可能中断当前回复。聊天示例使用预设文本，实际朗读取决于本机可用语音。单击空白不触发动作，拖空白移动人物，右键拖动平移镜头，滚轮调整缩放。

## 调试与定位

触点由可见图层和变形后的三角形决定。按下时锁定原图坐标及三角形权重，移动中随网格更新。查看 `avatar.contact` 的 `part`、`side`、`layerId`、`phase`、`liveU` 和 `liveV`，释放后查看 `avatar.lastContact.kind`。旧的 `avatar.pointer.hitPart` 只保留头部、后发和躯干等粗分类。

手动锁定某个轴后，只有拖动分量越过该轴的容差才会释放对应锁定。默认鼠标容差 6 CSS 像素，触摸容差 10 CSS 像素，静止约 400 毫秒进入驻留。因此 7 像素漂移会让鼠标进入拖动，触摸仍能轻点。抚摸要求短距离内至少两次有效换向。悬停时鼠标静止约 0.78 秒开始减弱跟随，约 1.46 秒恢复自主注视。

「角色与动作」里可开关「显示网格」「物理模拟」和「拖拽跟随」。「参数」里的头发物理、衣服物理和风力分别控制惯性与环境风。把物理强度调到零后，主动拨发、拉袖仍可产生位移。要隔离某条路径，可在浏览器控制台一次只改变一个选项。

```js
avatar.rigOptions.inspect = true
```

| `avatar.rigOptions` 字段 | 用途 |
| --- | --- |
| `inspect` | 默认关闭。显示部位、侧别、接触阶段、头身控制量、发束标记和衣料权重。录制和计时时关闭 |
| `touch` | 控制触碰表情及传给发束、衣料的接触信息。直接拖头仍可使用 |
| `body` | 对比头身跟随、腰部延迟和释放惯性 |
| `hair`、`cloth` | 分别隔离分段发束和衣料网格的附加变形 |
| `keys`、`parallax`、`shadows`、`gaze` | 检查脸部关键形、发层视差、局部光影和虹膜偏移 |

例如用 `avatar.rigOptions.cloth = false` 检查同一肩饰，再设回 `true`。刷新页面可恢复上述调试开关。测量前先关闭检查图层、网格，以及不相关的参数锁。

## P0　准备复测环境和对照版

以下命令在项目根目录运行。开发验证另需 Node.js、图像处理依赖和 Python Playwright。已有兼容 Chromium 时可通过环境变量 `VIEWER_CHROME` 指定可执行文件，省去浏览器下载。

```sh
python -m pip install -r requirements.txt
python -m pip install playwright
python -m playwright install chromium
node --test tests/head-pose.test.mjs tests/drag-input.test.mjs tests/director.test.mjs tests/interaction.test.mjs tests/secondary-motion.test.mjs tests/garment.test.mjs
python -B -m unittest discover -s tests -p "test_*.py"
```

保留修改前完整的 `viewer` 目录及其贴图、配置和音频。若要对照本轮起点，使用已修正下颌与颈长的版本。下文示例把对照目录放在 `work/before/viewer`，可替换为实际路径。只有当前版本时也能执行单版验收。浏览器脚本自动启停临时本机服务。不同构建使用不同输出目录，避免覆盖前一次记录。

## P1–P2　手势判别、可见时延与播报

```sh
python -B scripts/check_interactions.py --quick --out work/qa/smoke
python -B scripts/check_interactions.py --out work/qa/interactions
```

快速检查覆盖轻点、驻留、漂移、侧发边缘和聊天语音。完整检查另含横向、纵向和斜向抚摸、左右转头、连点、手动转头后再抓、微风、全身视角、语音示范、取消、时序和像素测量。可用 `--device mouse` 或 `--device touch` 选择设备，用 `--sections inputs,paths,audio,endings,attention,timing,pixels` 选择其中几项。悬停和多频率模拟仅在桌面分支执行。

- `interactions.json` 汇总失败项和页面错误。`mouse/` 和 `touch/` 分别保存桌面 1910 × 1094 与 Chromium 模拟触控 390 × 844 的输入、姿态和判定，DPR 均为 1。检查按下命中、释放类型、是否误触整套动作及同侧眼睑变化。
- `latencies.json` 汇总各区域的时间，`latency-*.json` 保留逐次采样。默认每个部位和侧别各测 10 次，轻点 80 毫秒。关闭自主眨眼、呼吸、待机、指针跟随和风力，固定自由风相位，先记录同一位置三帧无触碰噪声。确认时另看默认开关下的真实输入。
- 以胸甲为基准做平移和旋转对齐，在触点附近读取 WebGL 像素。点胸甲或腰带时读取眼部反应。仅比较两帧都可见的像素，单个 RGB 通道差至少 12 才计数。门槛为静止噪声最大值加上 5 像素或可见区的 0.3%，取后两者中的较大值。发束、肩袖还须满足触点相对刚体的位移门槛。连续两帧过线，取其中第一帧，空白组应无响应。
- `p95` 从按下事件时间戳算到该帧绘制命令提交完成，`readbackP95` 还包含同步像素读回。两者按每个区域分别判定，目标为桌面 ≤100 毫秒、模拟触控 ≤150 毫秒。10 次样本按最近秩取第 10 个值。屏幕扫描、设备触控链路等端到端延迟仍需真机测量。
- `chat-*.json` 用固定对话与项目 WAV 替代外部服务，`demo-*.json` 播放页面自带示范音频。播放到约 0.2 秒后开始触碰，检查时间递增、口型与音量包络相符、没有意外停止，随后明确停止。此项不调用外部模型或系统合成。

## P3　复核图层和连接处

```sh
python -B scripts/import_asuna.py --viewer-dir work/qa/generated --work-dir work/qa/import
```

将生成资源写到独立目录。对照 `import-report.json` 的源件及输出哈希、`neutral.png` 的正面合成和 `character.json` 的层序。默认角色将躯干、左右手臂和两侧肩饰分成五个网格，肩饰随对应手臂，手臂随躯干。白袖与手臂仍共享贴图，局部柔性由权重控制。注册与遮挡检查见 `tests/test_rig_assets.py` 和[角色制作](characters.md)。

## P4　同路径回放和快慢释放

```sh
python -B scripts/replay_motion.py --verify --out work/qa/replay
python -B scripts/replay_motion.py --before work/before/viewer --viewer viewer --verify --video --out work/qa/comparison
```

第二条命令需要对照目录和支持 `libx264` 的 FFmpeg。左右并排视频左边为对照版，右边为当前版。模拟按 60 Hz 推进，每两帧取一帧，输出 30 FPS 无声 MP4。先按原速看交接，再以 0.5 倍速看发根和接缝。输入来自 `tests/motion-paths.json`，相对投影后的脸部中心记录毫秒、事件和 CSS 像素位移。脚本固定随机种子和事件时钟，使用页面的事件处理与 WebGL 绘制，模拟指针捕获。实际浏览器输入和音频连续性由前述交互测试单独验证。

| 路径 | 看什么 |
| --- | --- |
| A | 左右脸、头顶轻点和驻留 |
| B | 横纵往返抚摸，检查 `phase` 是否进入 `stroke` |
| C、Cslow | 300 毫秒向右上拖，保持 570 毫秒，140 毫秒反向。立即释放与在相同终点停 500 毫秒后释放作对照 |
| D、Dsame | 依次操作侧发、肩饰和白袖。D 使用左侧发和右肩袖，Dsame 在同侧连续操作，两者都做镜像复测 |
| E | 按示范音频包络及固定时钟驱动口型，点头顶、肩饰、空白，最后停止 |
| F、G | 分别检查取消与左右斜上拖动 |

视频导出 A 到 E。其余路径及镜像参看 `before/`、`after/` 中的事件和逐帧 JSON。`summary.json` 的 `t50` 以 C 路径开始按压为零点，取首次到各自首段峰值一半的时间，要求视线、头、上身、腰依次达到。上身使用 `bodyX` 控制量。`releaseTravel` 记录释放后 85 毫秒内沿反向继续移动的最大横转控制量，快放与慢放之差应大于 0.2。还需检查所有回放帧无网格翻转。

## P5–P6　发束和衣料

```sh
python -B scripts/check_flex.py --verify --out work/qa/hair
python -B scripts/check_garment.py --out work/qa/cloth
```

**发束。** `check_flex.py` 在同帧保留姿态，分别关闭头发惯性及直接牵动，记录可见中段、末端与抓取点的两轴残差。`inertia` 表示惯性贡献，`total` 包含直接牵动。可单独指定 `--mode C` 或使用 `--mode mouse` 获取正常浏览器事件时间。此脚本的 A 是侧发轻点，D 只截取拨发段。

查看 `summary.json` 和两侧轨迹。发根额外漂移应 ≤1.5 CSS 像素，检查中段及末端没有被别的层遮住。零风 C 路径要求末端额外峰值 5–12 像素，落后中段 30–120 毫秒。`lastAboveHalf` 为松手后末端残差最后一次超过 0.5 像素的时刻，要求在 450–1200 毫秒之间，末帧残差 ≤0.5 像素。

**衣料。** `garment.json` 汇总两侧实拖和反向转头，`garment-frames.json` 记录每帧。`peak` 为扣除同姿态下刚体基线后的局部峰值，`direct` 为主动牵动，`physics` 为惯性贡献，`high` 为强度调到 1 时的惯性贡献。肩饰目标 2–6 CSS 像素，袖面 1–4 像素。直接拖动时选中侧应超过另一侧两倍，局部 100 × 100 区域至少有 50 个变化像素。另查全身视角下腰带以下的可见衣料。逐帧的 `localXY`、`physicsXY` 给出两轴残差，`timing` 中的回稳为从松开到局部位移保持在 0.25 CSS 像素内至少 100 毫秒的时间。

检查领口、甲片、扣具和连接点的局部偏差，以及横向标记跨度误差 `strain`，自动保护上限为 0.1 像素。`holes` 比较隐藏头发和头部后的身体轮廓，检查距离原边缘超过 8 像素的意外漏底或新增遮挡。靠近轮廓的小缝、遮挡顺序和动作是否自然仍需回看画面。

## P7　回归、性能与限制

```sh
python -B scripts/check_full.py --out work/qa/full
python -B scripts/check_neck.py --verify --out work/qa/neck
python -B scripts/check_presence.py --out work/qa/presence
python -B scripts/check_viewer.py --mode matrix --out work/qa/matrix
python -B scripts/check_viewer.py --mode face --out work/qa/face
python -B scripts/check_viewer.py --mode drag --out work/qa/drag
python -B scripts/check_viewer.py --mode check --out work/qa/check
```

复核左右横拖 ±22、抬头 18、手动横转 ±30 的侧脸和头颈连接。衣领中线露出长度应 ≤36 像素，最长列 ≤45 像素，面积不超过正脸两倍。继续检查虹膜遮罩、眨眼、口型、切换其余角色、无模板缓冲回退和对话中断。各文件含义见[转头与渲染验收](rig-validation.md)。

完整交互测试还会记录悬停和移出各 12 秒、倾听与思考、语音切段、缩放、失焦、取消、丢失捕获、切换角色和第二个触点。`simulation-L.json` 与 `simulation-R.json` 在真实按下后使用合成事件时间和模拟帧时钟，跳过 GPU 提交。以 60 Hz 为基准比较 30、120、165 Hz 和插入长帧时的头部横转、俯仰及身体横移峰值，记录恢复到各自峰值 5% 的时间，偏差目标 ≤10%。这些是数值稳定性检查。

单独运行性能采样，关闭其他 GPU 压测、录像及调试层。保留相同浏览器、窗口、DPR 和渲染后端。只有当前版时可省略第一条命令。

```sh
python -B scripts/check_viewer.py --viewer work/before/viewer --mode perf --out work/qa/perf-before
python -B scripts/check_viewer.py --mode perf --out work/qa/perf-after
```

`perf.json` 使用 1440 × 900 浏览器视口，预热 3 秒，固定正弦横拖 3 轮，每轮 30 秒。按原始动画帧时间戳统计平均 FPS、P50、P95 和超过 33.34 毫秒的间隔数。参考目标为桌面平均 ≥60 FPS，同环境三轮 P95 帧间隔中位数增幅 ≤10%。先核对 `renderer` 字段，软件渲染与桌面硬件加速分别记录。

以上检查覆盖当前分层原画、浏览器输入、固定音频和模拟时钟。真实手机的触摸与显示延迟、实际高刷新率屏幕、系统语音及外部模型需在对应设备和服务上另行验证。
