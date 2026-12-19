# 开发指南

最新模块、动作清单、资产重建和浏览器回归命令见[日常版](daily.md)。连接检查、试发与本机试听见[模型接入](models.md)。

[日常版 0.15 的语音同步](daily-015.md) 记录了流式朗读、中文口型、情绪动作、实时通话与故障复测。复用现有入口，运行 `python -B scripts/serve_asuna.py --chat`。

[日常版 0.14 的手臂与转身](daily-014.md) 记录了肘腕路线、拖动接管、侧身遮挡和图层加载检查。[0.13 的设计与复测](daily-013.md) 记录了转头、说话、拢发的共用坐标，以及逐像素对照和转头基准的复现方法。

运行预览只需要 Python 标准库。前端为原生 JavaScript 模块，角色引擎使用 WebGL2；没有前端构建步骤。

| 位置 | 职责 |
| --- | --- |
| `viewer/companion.mjs` | 聊天、语音队列、打断、设置 |
| `viewer/conversation-director.mjs` | 情绪映射、状态、动作冷却与待机恢复 |
| `viewer/engine.js` | 网格、眼部模板、图层绘制、物理与交互 |
| `viewer/daily/acting.js` | 表情细节、迎接、倾听、安慰及语音停顿时的眉眼变化 |
| `viewer/daily/performance.js` | 共享动作时钟、局部补光跟随、衣料与饰品惯性 |
| `viewer/daily/stance.js`、`profile.js` | 头部转角、侧面网格、远眼遮挡与耳后发束的绘制顺序 |
| `viewer/daily/ground.js` | 地面定位、脚跟与脚尖阴影、教室桌椅遮挡 |
| `viewer/head-rig.js` | 局部曲面、关键形、投影、反向命中、模板状态 |
| `viewer/behavior.js` | 拖拽采样、摸头判定、注视与情绪细节 |
| `scripts/check_viewer.py` | 固定姿态、真实拖拽、帧时间及浏览器回归 |
| `scripts/companion_api.py` | 模型适配、配置、回复校验、系统语音与包络 |
| `scripts/serve_asuna.py` | 本机 HTTP 服务与静态资源 |

## 触碰与动作

| 文件 | 负责的行为 |
| --- | --- |
| `viewer/interaction.js` | 原画坐标分区，按下锁点，主方向往返识别，短时眉眼、注视和姿态反应 |
| `viewer/motion.js` | 有界末速度、阻尼释放、换重心、腰部延迟和手势分段曲线 |
| `viewer/hair.js` | 依据各发束中心线和重力更新分段状态，沿弧长插值到网格 |
| `viewer/garment.js` | 肩饰、褶皱、下摆的锚点及惯性，与领口和扣具的刚体保护 |
| `viewer/rig-inspector.js` | 开发者可选的标记与权重覆盖层 |

日常版首次加载会读取原始图像。衣片、手型和鞋型首次进入绘制列表时，`layerResource` 才准备对应的纹理、网格和命中区域。过渡中的两个手型或三个鞋型须在同一帧准备好。查看器也支持在首帧之前读取某个衣片的 `mesh`。切换角色时，只释放已经分配的 WebGL 资源。

手型转场中，轮廓和点击命中共用同一个线性插值权重。颜色的混合偏向当前主图层，避免两组手指同时显影。调整轮廓时，可以用 `python -B scripts/check_daily.py --only palms` 对照实心像素、空白像素和指针命中。

指针事件只更新接触点和目标。渲染前由模拟阶段推进一次有状态求解，重绘或同帧差分不能推进物理。控制权按通道分配。用户拖动头部时接管朝向，聊天保留表情与音频，触碰叠加眉眼和嘴角。轻点不会广播手动预设事件。跨句手势按剩余时长淡出，明确停止将关闭口型。

详见[动作与交互验收](motion-validation.md)。

## 语音缓冲与打断

`companion.mjs` 在文字已校验并放入气泡时成对写入历史。播放结束只释放角色与高亮。停止后丢弃旧轮次的音频和表演，下一次请求保留界面上完整的问答。清空对话同时清除回放和[上次朗读统计](models.md#上次-gpt-朗读耗时)。

`daily/speaker.mjs` 用音频上下文的秒数安排输出。首次起播遵循用户选择，后续按上块末尾连续播放。距上块末尾不足 3 ms 时重新排程。补包中超过 60 ms 的部分可抵扣起播等待，最少预留 24 ms。恢复后连续播放不足 2 秒又遇到缺包时，快速和均衡档在上一轮恢复等待上增加 48 ms，最多加到本档起播值。平稳档直接补足本档余量，可能出现较长的单次等待。

每次最多处理 12000 个样本，按原顺序交给同一条 `SpeechTrack`。排程领先超过 200 ms 且累计处理了 48000 个样本或处理时间达到 5 ms 时，交还主线程，恢复后先核对播放序号。这样停止按钮有机会在长回放全部分析结束前终止它。时间只统计已排程样本之间的空隙，不把正在接收的有效静音当成中断。

单元测试用 `node --test tests/speech-buffer.test.mjs`。本机服务启动后运行 `python -B scripts/check_daily.py --port 8937 --only dialogue`，再分别运行 `sync`、`voice` 和 `recovery`。这四组检查使用本机模拟输入，覆盖历史、停止、重播、设置、语音同步和错误恢复。

## 回复协议

模型返回自然语言与语义标记，不直接控制网格或执行代码：

```json
{"segments":[{"text":"太好了，替你开心！","emotion":"happy","gesture":"nod","intensity":0.6}]}
```

支持 `neutral / happy / caring / sad / curious / surprised / shy`，动作允许 `none / nod / tilt` 和日常版 30 个动作标识。见 `scripts/companion_api.py` 的 `GESTURE_NAMES` 和 `viewer/daily/motion.js` 的 `catalog`。服务端校验结构、数量、长度和数值；未知动作降为 `none`。普通文本可自动分句，损坏的 JSON 会报告错误。每次最多 6 段，每段 350 字，总计 1800 字。

状态为待机、倾听、思考、说话。语音播放器读取实际 `currentTime` 的包络。本机示例中明确点名的动作可连续演示。模型建议的动作之间至少间隔 4.5 秒，连续相同动作至少间隔 8 秒。回复结束后，表情逐渐回归通常状态。

新消息、停止、手动动作或切换角色会中止页面队列。浏览器使用 AbortController 和轮次编号丢弃迟到结果；第三方服务可能仍会完成已收到的推理请求。

## 本机接口

`GET /api/config` 返回无密钥配置；`POST /api/config` 保存配置；`POST /api/chat` 接收 `text` 和 `history`；`POST /api/tts` 接收单段 `text` 并返回 WAV、50 Hz 包络与时长。配置和对话接口只接受本机同源请求。

日常语音接口统一走本机同源。`POST /api/studio/transcribe` 接受浏览器录音。`POST /api/studio/speech` 返回 24 kHz 的 PCM 流。`POST /api/studio/live` 接收音频 WebRTC 协商数据。`POST /api/studio/local-speech` 仅使用本机合成。模型目标地址保存在服务端。用户更换服务或清除关联后，日常版不再读取旧密钥。

## 检查与贡献

```bash
node --test tests/director.test.mjs tests/drag-input.test.mjs tests/head-pose.test.mjs
python3 -m unittest discover -s tests -p 'test_*.py' -v
node --check viewer/engine.js
node --check viewer/companion.mjs
```

测试覆盖动作冷却、情绪恢复、中断闭嘴、非法模型数据、上下文传递、接口错误和密钥目的地隔离。浏览器检查另验证真实音频口型、多轮语气变化、连续打断和窄屏。`work/` 用于本机录制与实验，不加入 Git。

欢迎提交专注于一个问题的修改。调整表情或动作时，请在 PR 附前后画面；修改模型或语音接口时，提供不含真实密钥的复现步骤。

## 本机兼容与回归

服务显式声明 JS 和 MJS 的 MIME，避免 Windows 注册表将 ES 模块作为纯文本返回。保存配置采用 UTF-8 和同目录临时文件替换。POSIX 保留 0600，Windows 在写入前调用系统 icacls 去掉继承权限并授予文件所有者完全控制权。权限设置失败会中止保存。不要把配置文件或密钥加入诊断包。

[绑定与验收](rig-validation.md) 列出了视觉测试、真实指针回放、手动控制、音频中断、六角色切换和性能复测的命令。[近景验收](detail-validation.md)给出了连续触碰、口型、衣领边缘与缩放的复测方法。浏览器脚本依赖仅用于开发。
