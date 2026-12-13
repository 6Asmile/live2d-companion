# 口型、连续触碰与近景验收

默认角色使用现有分层立绘与 WebGL2。先用正常速度操作，确认动作幅度、停顿和表情符合预期。再用同一版本的近景回放检查短暂的跳变。沿用[动作验收](motion-validation.md)的屏幕左右约定。

## 手动体验

在 Windows 双击 `start-viewer.cmd`，或在项目根目录运行 `python scripts/serve_asuna.py`。打开[本机预览](http://127.0.0.1:8935/)。无需配置模型即可体验下列动作。

| 操作 | 观察重点 |
| --- | --- |
| 在“角色与动作”里点“语音示范” | 听“我”和“是”的交替。圆唇和横向展开的嘴形应能区分。看下巴如何在开口后跟随，在句子间收回。 |
| 说话时连续轻点两边脸颊，接着按脸转头 | 先按的一侧逐渐松开，后一侧继续响应。下巴依旧跟着录音，眼睑和嘴角平滑过渡。 |
| 在额前小幅来回摸三次，然后从左到右慢慢移动 | 近侧发束有轻压和分开，触点另一侧保持较小的变化。大幅拖远会切换到转头。 |
| 按住白袖中段，上拉再下拉 | 褶皱按拉动方向变化，肩饰仍有自己的连接点。松开后两者逐渐停稳。 |
| 快速向右上拖动，停一会儿再换向，松手后鼠标停在原地 | 眼睛、头部、上身、腰部先后响应，回正时不会继续追向旧位置。再主动移一下鼠标，视线会重新跟随。 |
| 把角色移到一侧，右键平移后连续滚动滚轮 | 光标下的局部保持在原处。先看眼睛，再往下看，眼睑会略降。点“重置视角”回到初始位置。 |
| 放大看下巴和衣领，等待一次呼吸 | 下巴投影跟着脸走，衣领边缘保持连续。领口和胸甲一起起伏，腰带在单纯呼吸时稳定。人物转身和整身移动时腰带仍跟随重心。 |

## 分别控制开口和嘴形

- `viewer/speech.js` 用音量控制开口。圆唇 O、张口 A 和展唇 E 分别位于嘴形轴的 −1、0 和 +1。三个原始口型各有中心、半宽、半高和嘴角高度，先对齐再变形。每次只绘制一套张口轮廓。
- `scripts/import_asuna.py` 的 `speech_rig` 只给匹配 SHA-256 的自带录音添加人工标注的元音时间。替换录音后需要按新音频重标，未匹配时保留开合和下巴跟随。录音的嘴巴开度由播放器时间和每秒 50 次采样的包络决定。
- `viewer/motion.js` 读取录音的发声区段。短促的辅音留在同一段，较长停顿分开。自带音频的六个短句分别驱动轻微点头、歪头、视线和上身跟随。聊天仍由对话导演控制动作。
- 播报其他文字时，有本地音频就按播放时间取开口幅度，嘴形按文本估计。浏览器合成时使用开始、暂停、恢复和结束事件推进，分词事件用于校正时间。浏览器没有回传分词时，两项都按音节估计。这套逻辑没有对任意语音做音素识别。
- 手动 A、O、E 预览仍由参数面板控制。停播、取消或加载别的角色时清空发音状态。上一轮播放的延迟错误不会清除之后的新动作。

## 从指针到画面

`viewer/interaction.js` 按当前命中点分别保留两侧脸颊的受压状态，眼睑、眉、嘴角和红晕各自衰减。`viewer/engine.js` 把形变量限制在脸颊，保留鼻梁和唇中。`viewer/head-rig.js` 在俯仰时用当前眼睑开度做投影，避免闭眼末段反转。不同嘴形共享嘴部抬头支点，张口时只有下颌区域额外移动。

`viewer/hair.js` 让刘海的局部受力点在短距离轻抚时滑动。侧转幅度较大时，远侧发束的可用宽度变小，受压幅度也随之减小。`viewer/garment.js` 分开处理袖褶的上下拉动和横移。胸甲下缘至腰带之间逐步抵消呼吸升降，前臂跟随幅度比肩膀小。

贴图上传、缩小采样和画布合成都使用预乘透明度。发束和肩饰的接触阴影只吸收已有颜色，保留接收面的透明度。先画颈部和下巴投影，再合成衣领，避免半透明边缘漏光。没有模板缓冲时沿用合成眼和无动态投影的降级路径。

在浏览器开发者工具中，可分别设置 `avatar.rigOptions.contactShadows = false`、`avatar.rigOptions.speech = false` 和 `avatar.rigOptions.body = false` 做局部对照。刷新页面即可恢复。

## 复测命令

以下工具只用于开发。用 Python 环境安装项目依赖和 Playwright，运行 `python -m playwright install chromium` 安装测试浏览器，也可将 `VIEWER_CHROME` 指向已安装的 Chromium。单元测试使用 Node.js 20 或更新版本。视频导出另需包含 H.264 编码的 FFmpeg 和 ffprobe。

```powershell
node --test (Get-ChildItem tests -Filter '*.test.mjs' | ForEach-Object { $_.FullName })
python -B -m unittest discover -s tests -p "test_*.py"
python -B scripts/check_detail.py --verify --out work/detail/check
python -B scripts/check_interactions.py --out work/detail/input
python -B scripts/check_neck.py --verify --out work/detail/neck
python -B scripts/check_full.py --out work/detail/full
python -B scripts/check_viewer.py --mode check --out work/detail/browser
```

只排查某一项时，可在 `check_detail.py` 后添加 `--scenes` 和下表中的一个或多个名称，每组使用单独的输出目录。

| 场景 | 如何判断 |
| --- | --- |
| `demo`、`voice` | 8.1 秒示范的五个停顿取样均需闭口。另锁定头肩，检查 A、E、O 都出现，下巴峰值在 1.5 至 5 像素之间，鼻尖漂移小于 0.1 像素。 |
| `skin`、`contact`、`stroke` | 换边时脸颊每帧移动小于 1.45 像素，眼睑最大单帧变化小于开度范围的 23%。刘海按左右触点换向，检查两侧局部形变差的符号。 |
| `fabric`、`breath` | 袖口测量点上拉与下拉的局部位移分别小于 −1.5 和大于 1.5 像素。锁定头肩的呼吸过程中，腰带位移小于 0.1 像素。 |
| `look`、`return`、`zoom` | 左右移位后检验注视方向。松手 600 毫秒后横转控制值的绝对值小于 1。滚轮连续七次放大与缩小时，光标处投影坐标漂移小于 0.15 像素。 |
| `blink`、`apertures` | 五种横转、五种俯仰和 24 档眼睑开度，共 600 个组合。检查所有绘制网格的三角形方向，包含快速抬头眨眼的临界开度。 |
| `surface`、`collar` | 对照接触阴影开关，检查透明度不变。取领口的半透明像素，核对最终颜色与带阴影颈部、单独衣领按透明度合成的结果。 |
| `speech`、`playback` | 模拟没有分词回调的浏览器语音，验证暂停、恢复、主动停止、迟到回调，以及旧播放失败和新播放失败的处理。 |

### 生成左右同步视频

把上一版解压到 `work/baseline/live2d-companion`。对照基线需要包含已分层的衣服、头发和交互模块。两次使用同一测试脚本、素材和录音，在同一设备运行。

```powershell
python -B scripts/check_detail.py --viewer work/baseline/live2d-companion/viewer --out work/detail/previous --frames
python -B scripts/check_detail.py --out work/detail/final --frames --verify
python -B scripts/compare_details.py --before work/detail/previous --after work/detail/final --out work/detail/clips
```

逐帧回放固定在 1910 × 1094 视口，动作按 60 Hz 推进，DPR 2 近景按每秒 30 帧保存。左右使用相同输入、裁切和时间表。前两段视频复用原始 WAV。录制过程控制媒体时钟和指针捕获，实际浏览器的事件、播放和取消由 `check_interactions.py` 另测。聊天测试使用本机固定回复和 WAV，触摸由 Chromium 模拟。系统合成、本地配置的在线模型和实体手机需要分别在相应环境体验。
