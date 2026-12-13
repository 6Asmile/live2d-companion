# 转头、交互与渲染验收

新加入的分区触碰、动作惯性、分段发束及材质验证见[动作验收](motion-validation.md)。

## 如何复测

普通运行使用 Python 3.10+ 和 WebGL2 浏览器。开发验证另需 Node.js、Pillow、NumPy、Python Playwright 与 Chromium。脚本默认从项目根目录运行。若已有兼容的 Chromium，可将环境变量 `VIEWER_CHROME` 指向其可执行文件。

```sh
python -m pip install -r requirements.txt
python -m pip install playwright
python -m playwright install chromium
node --check viewer/engine.js
node --check viewer/companion.mjs
node --test tests/head-pose.test.mjs tests/drag-input.test.mjs tests/director.test.mjs
python -m unittest discover -s tests -p "test_*.py" -v
python scripts/check_viewer.py --mode matrix --out work/qa/pose
python scripts/check_viewer.py --mode drag --out work/qa/drag
python scripts/check_viewer.py --mode face --out work/qa/face
python scripts/check_neck.py --out work/qa/neck --verify
python scripts/check_presence.py --out work/qa/presence
python scripts/check_viewer.py --mode check --out work/qa/check
python scripts/check_viewer.py --mode perf --out work/qa/perf
```

每个浏览器脚本会启用一个临时本机服务，结束后关闭。常规测试视口为 1440 × 900、DPR 1，窄屏用 Chromium 触摸模拟 390 × 844。聊天用临时配置和本地示例。聊天音频中断测试使用本地 WAV 响应替身，语音示范单独检查实际播放时间和包络。外部模型服务、真实手机和 macOS 系统合成需在相应环境单独验证。

对照旧版时，从有提交历史的仓库另行解出旧 viewer。使用相同的测试脚本和服务，避免 Windows 的 MJS 类型映射影响结果。

```sh
git archive --format=zip --output=work/base.zip 83f99cb viewer
python -m zipfile -e work/base.zip work/base
python scripts/check_viewer.py --viewer work/base/viewer --mode all --out work/qa/base
python scripts/check_viewer.py --mode all --out work/qa/current
python scripts/compare_poses.py work/qa/base work/qa/current
```

`all` 包括 matrix、drag 和 perf。旧版缺少新绑定，不运行专用 face 和 presence 断言。独立发布包没有 Git 历史，可将 `--viewer` 指向已有的旧版 viewer 文件夹。

## 看哪些数据

| 产物 | 如何判断 |
| --- | --- |
| `poses.json` 和 21 张 PNG | 关闭歪头、物理、呼吸、眨眼、红晕和待机。faceX 取 −30、−22、−12、0、12、22、30，faceY 取 −12、0、12。正面关键点误差应小于 2 个画布像素。左右对称地改变朝向，同时保留原画的不对称。 |
| `marks.png` | 绿色点标记发根、眼角、鼻尖、嘴角、下巴和领口。点来自变形三角形插值，单位换算到 1024 × 1536 画布。 |
| `drag.json` | 真实浏览器指针路径与每帧状态。横拖、按住两秒、急速反向、斜上、斜下、释放。不同设备的鼠标派发时序会略有差异。 |
| `sample-rate.json` | 以 120 Hz 固定步长重放同一条 1 秒轨迹，分别发送 30、60、120 Hz 事件。稳态开度和红晕差 ≤ 0.03，横转差 ≤ 0.5，附加歪头 ≤ 3°，关闭悬停后松手 0.6 秒横转残差 ≤ 1。 |
| `face.json` | 五条连续扫角轨迹、颈部中心线覆盖和可见部位命中。将眼白单独画入缓冲区，然后再加虹膜，逐像素检查原先全透明的区域有没有变为可见。检查时不绘制其他遮挡物。 |
| `presence.json` | 记录状态、眼神、眉毛和嘴角控制量。可对比思考与重新注视、七类情绪、开度 0.68 和打断后一帧。 |
| `checks.json` | 真实鼠标、触摸取消、参数、对话、音频、回退、角色轮换和并发加载。对比纹理、VAO 和缓冲区数量。基础贴图字节数不含 mipmap、帧缓冲和驱动开销。 |
| `perf.json` | 固定正弦横拖，预热 3 秒，3 轮各 30 秒。按 requestAnimationFrame 的真实时间戳算帧间隔与 FPS。目标为参考桌面机平均不低于 60 FPS，同环境三轮 P95 的中位数增幅不超过 10%。勿与其他 GPU 压测同时运行。 |

## 斜上拖动和侧脸

在 1910 × 1094 的窗口内按住额头，先水平拖动，再分别拖向左右上方。近侧鬓发应逐渐露出耳朵，鼻尖、嘴和下巴的横向移动量依次减小。抬头时视线向上，下巴仍靠近衣领。留意脸颊与下颌之间的弧度、颈部投影，以及松手回正时有没有跳变。

`check_neck.py` 在 DPR 1 固定左右转头 ±22、抬头 18 和正面等六组参数。测试保留皮肤、前发、衣领遮挡，隐藏后发和投影，比较同一帧绘制和隐藏脖子时的 WebGL 透明度。差值达到 128 的像素计入面积。`center` 为衣领中线上可见颈部像素数，`max` 为最长一列的像素数。两者都按屏幕竖直方向统计。

本次固定姿势记录中，正脸中线为 14 像素，左上和右上均从 64 降到 32 像素。左上颈部面积从 4116 降到 1897 平方像素，右上从 3994 降到 1839 平方像素。`--verify` 以此版留出少量差异，检查正脸中线在 10 到 18 像素之间，各姿势中线不超过 36 像素、最长列不超过 45 像素、面积不超过正脸两倍。对早期版本测量时可省略此选项。

## 调试与回退

运行 `python scripts/serve_asuna.py` 后打开开发者控制台。用 `avatar.rigOptions.keys = false` 可隔离眼角与轮廓的关键形修正，`parallax` 控制发层视差，`shadows` 控制下巴和刘海的局部投影，`hair` 控制发梢物理，`gaze` 控制虹膜偏移。将相应开关恢复为 true 或刷新页面。界面中的「网格」可检查局部顶点密度。

默认角色的横拖范围为 ±22，纵向 ±18，手动横转范围为 ±30。这些都是控制参数。以横转 22 为例，内部 yaw 为 0.44 弧度，视觉转角还取决于图层曲率与关键形。验证范围内的目标是中小幅的左右转头。正面来源无法提供被遮挡的完整耳后、鼻翼侧缘、远侧发束内面和更大角度的下颌线。要扩展到接近正侧面，需要左右四分之三视图、侧面鼻唇轮廓、耳后与颈侧补片，再重新标定眼角、鼻尖和发际。
