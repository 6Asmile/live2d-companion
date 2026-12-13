# 0.3.0 全身互动与排练

> 这是 0.3.0 的历史记录。当前日常版已暂停舞蹈，启动和交互见[日常版指南](daily.md)。

Windows 解压后双击项目根目录的 `start-viewer.cmd`。也可以在项目目录运行 `python scripts/serve_asuna.py --port 8935`。看到角色后可直接试，手势和两套舞都不需要模型密钥。

| 体验入口 | 建议操作 |
| --- | --- |
| [全身](http://127.0.0.1:8935/?view=full) | 点左手或右手，观察同侧回应。按住手掌再斜拖，超过可达范围后，腕部会停在臂长允许的位置。松开时手臂回落。 |
| [半身](http://127.0.0.1:8935/?view=bust) | 依次点挥手、摊掌、抚心和张开双臂。拖头顶突然反向，观察肩前两束头发，再单独拨一侧。静置时垂下的手会在半身镜头外，抓手建议切回全身。 |
| [舞台](http://127.0.0.1:8935/?view=stage&focus=1) | 直接进入收起对话的视角。点“显示对话”或按 Esc 返回。窄窗先点“手势与舞蹈”。 |
| [历史上身](http://127.0.0.1:8935/?classic=1) | 加载旧的上身分层。单独对比发丝请用[全身绑定的原发丝档](http://127.0.0.1:8935/?view=bust&hair=classic)。 |
| [模型与声音](models.md) | 系统合成可单独试听。核对官方模型名只查元数据。试发消息、正式聊天和在线朗读会按服务配置使用额度。 |

## 排练

**星夜爵士** 取材于《爱乐之城》的爵士舞氛围，练习速度 116 BPM。右脚探出，肩、肘和双手依次打开。第 25–32 拍是高低斜线，第 41–48 拍是两侧短踢，末段收步鞠躬。原速含人声约 41.08 秒，半速约 74.19 秒。

**花扇步** 取材于《极乐净土》的舞蹈风格，练习速度 132 BPM。手掌在胸前合拢，腕和指尖错开，再向两侧开扇。第 41–48 拍是四次交叉点地和回收。原速含人声约 35.88 秒，半速约 64.97 秒。

这两段是新编的 64 拍单人练习，采用本项目合成的节奏伴奏与中文合成开场、收尾。没有附原曲、原唱、电影场景或逐帧复刻的原舞。花扇步中的“扇”由手掌展开表现。

- 点舞名开始。底部可暂停、继续、拖动进度、跳到八拍边界或切换半速。**单段** 会播放选中的一个八拍，然后暂停在该段起点，点继续可再练一遍。半速只改变舞步和练习伴奏的速度。
- 拖动舞者手腕会暂停排练，松开后点继续。切出页面会暂停，回来后可继续。聊天回复可先显示文字，朗读默认等排练结束。“立即朗读”会先暂停舞蹈。
- **音乐与配音** 提供伴奏、人声、节拍声三个音量。聊天里的“声音”单独控制回复朗读。点击“收手”结束普通手势。舞蹈用底部“停止”结束，视角回到开演前。
- **发丝** 默认柔软。想加大发尾的迟滞，可在“参数”里把跟随速度从 1.00 调到 0.85，再把回弹调到 1.08。想减少摆动可提高跟随速度、降低回弹。调节值为当前页面的预览设置。

## 使用自己的音乐与录音

1. 点击“音乐与配音”，选择对应曲目，再选择自己可使用的本地伴奏。设置首拍位置和 BPM。若音乐从 0.6 秒处开舞，首拍位置填 0.6。输入负数时开头相应留白。
2. 非恒定速度可展开设置，按每行“拍位 秒数”填写递增映射，首行从 0 拍开始，最后一行结束在 64 拍。配置后会以映射覆盖匀速节奏。首行时间与首拍位置相加，建议只在一处设置偏移。

   `0 0.60`  
   `32 17.17`  
   `64 33.90`

3. 开场和收尾各可选择最长 60 秒的音频，在旁边填上对应字幕。请尽量提供单独人声，混入音乐的文件会让能量口型受到伴奏干扰。内置独立伴奏不驱动嘴型。
4. 点“完成”，重新点舞名生效。文件停留在浏览器本页，刷新或恢复内置后清除。外部音频解码和变速效果取决于浏览器。素材不足 64 拍的尾段可以继续静音练习。

## 开发者文件

| 文件 | 用途 |
| --- | --- |
| `source/asuna_refined/`、`viewer/asuna.js` | 旧版上身母图、分层、眉眼和口型。保留 1024 × 1536 标定和 `rigVersion: 2`。 |
| `source/asuna_stage/hands.png`、`outfit.png` | 两张透明补绘图集。由 `scripts/pack_stage.cjs` 记录裁切、遮罩和注册点。 |
| `source/asuna_stage/stage-layers.psd` | 2130 × 3000、52 个独立图层。隐藏层含备用手型、闭眼和口型。中立姿态沿用骨架注册点，适合检查对齐和继续修画。 |
| `source/asuna_stage/rig.json` | 24 个纹理区域和哈希、骨段、坐标、装配顺序、PSD 偏移。X 向右、Y 向下、Z 朝观察者，左右以画面为准。 |
| `viewer/arm-rig.js`、`leg-rig.js`、`stage-rig.js` | 手势与三维双段逆运动学、着力点锁定、脚部深度顺序、材质网格和相机适配。 |
| `viewer/hair.js`、`garment.js` | 发束导向、手臂邻近响应、衣料局部拉动、袖褶跟随。裙褶和外摆另在舞台网格上计算。 |
| `viewer/assets/asuna/stage/score.json` | 2 × 8 组动作，每组 8 拍。`step` 给出侧别、目标 X、深度和抬升厘米。`arms` 引用双臂姿势，`dip` 为下沉厘米，`yaw` 为朝向角度。 |
| `viewer/stage-motion.js`、`motion-player.js` | 按浮点拍位解算，Web Audio 提供播放时钟。跳转清理旧音源和弹性状态。每段人声按播放进度采样 50 Hz 音量包络和音节提示。 |
| `viewer/assets/asuna/stage/audio/` | 两首练习曲的原速和半速 WAV、四段人声及口型数据。`scripts/prepare_voice.py` 可导出替换包。 |

运行时直接读取纹理、参数和动作数据，未加载预览视频。当前为 WebGL2 正面 2.5D 角色，有关节深度和遮挡，不能自由转到背面。手指通过掌形切换和局部网格弯曲表现，未逐根做完整独立的三维关节。大幅反折或极端近景仍可能看到袖口和肘部的分层边缘。其余五个示例角色沿用各自的原有绑定。

## 重新生成

常规运行不需要下列构建工具。PSD 是可编辑的装配参考，导出器读取两张 PNG 图集及原上身部件。修改 PSD 后需要把对应绘图同步回图集或修改裁切脚本才能重建网页纹理。

```powershell
npm.cmd ci --prefix scripts/art-tools --ignore-scripts
node scripts/pack_stage.cjs
node scripts/render-practice.cjs
```

只改动作数据可运行 `node scripts/render-practice.cjs --score-only`。修改 BPM 时需重新合成原速和半速伴奏，口型与人声保持原速。

导出替换配音时，Windows 可运行 `python -B scripts/prepare_voice.py --out work/my-voice`。若使用现成录音，增加 `--recordings 配音目录`。目录应含 `jazz-in.wav`、`jazz-out.wav`、`fan-in.wav`、`fan-out.wav`，采用单声道 16 位 PCM。`--lines lines.json` 用文件名映射实际台词，例如 `{"jazz-in.wav":"我们开始吧。"}`。试听后将输出中的四个 WAV、四份包络和清单一起放入音频目录，保留内置伴奏。


## 在本机复核

需 Node.js 和 Python Playwright。先安装 `python -m pip install playwright` 和 `python -m playwright install chromium`。可用 `VIEWER_CHROME` 指向已有 Chromium。原画对齐测试还需 Pillow、NumPy。视频导出使用系统 FFmpeg。所有模型集成测试使用独立配置和模拟上游。

```powershell
node --test (Get-ChildItem tests -File -Filter *.test.mjs | ForEach-Object { $_.FullName })
python -B -m unittest discover -s tests -p "test_*.py"
python -B scripts/check_connection.py --out work/qa/connection
python -B scripts/check_stage.py --out work/qa/stage
python -B scripts/check_framing.py --out work/qa/layout
python -B scripts/check_startup.py --out work/qa/startup
python -B scripts/check_flex.py --profile classic --verify --out work/qa/classic
python -B scripts/check_flex.py --profile soft --verify --out work/qa/soft
python -B scripts/check_flex.py --profile soft --mode C --hz 30 --verify --out work/qa/soft30
python -B scripts/check_flex.py --profile soft --mode C --hz 120 --verify --out work/qa/soft120
python -B scripts/check_garment.py --out work/qa/garment
python -B scripts/check_interactions.py --device both --trials 5 --out work/qa/input
python -B scripts/check_neck.py --verify --out work/qa/neck
python -B scripts/check_full.py --out work/qa/head
python -B scripts/check_presence.py --out work/qa/presence
python -B scripts/check_detail.py --verify --out work/qa/detail
python -B scripts/replay_motion.py --verify --out work/qa/replay
python -B scripts/record_stage.py --out work/qa/movies
```

有本机中文音色时给 `check_connection.py` 加上 `--system-voice`，检查离线试听、实际播报和中途停止。`check_stage.py` 支持 `--only scan`、`hands`、`concert`、`transport` 或 `speech` 单独运行。自动测量使用浏览器时钟和画面，不能替代听音色及真机触控测试。

若已有本次修改前的项目快照，用下列命令比较。路径指向包含旧版 `index.html` 的目录，替换示例中的 `work/previous/viewer`。快照与新版均应来自同一份头部修正版。

```powershell
python -B scripts/check_framing.py --before work/previous/viewer --out work/qa/layout
python -B scripts/benchmark_stage.py --before work/previous/viewer --out work/qa/perf
python -B scripts/record_comparison.py --before work/previous/viewer --out work/qa/movies
```

基准测试在 1910 × 1094、DPR 1 的半身视角下交替测量两版。每次预热 2.5 秒后记录 30 秒。纹理字节按 RGBA8 和 mip 链估算，不能用作进程或整卡显存用量。角色的透明轮廓来自预乘透明度贴图。查看三角网格边缘时，可加 `?msaa=1` 重新开启多重采样。

