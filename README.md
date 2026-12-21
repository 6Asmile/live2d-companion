<h1 align="center">
  <img src="docs/assets/companion.svg" width="22" height="22" alt=""> Live2D Companion
</h1>

<p align="center"><strong>在浏览器里和亚丝娜面对面聊天</strong></p>

<p align="center">
  <a href="#-快速开始"><img src="https://img.shields.io/badge/Python-3.10%2B-3974A5" alt="Python 3.10+"></a>
  <a href="docs/development.md"><img src="https://img.shields.io/badge/WebGL-2-914B60" alt="WebGL 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-42826E" alt="代码许可 MIT"></a>
</p>

<h4 align="center">
  <a href="#-快速开始">快速开始</a> ·
  <a href="docs/daily.md">角色互动</a> ·
  <a href="docs/models.md">模型与语音</a> ·
  <a href="docs/roadmap.md">路线图</a>
</h4>

<p align="center">
  <img src="docs/assets/atelier-demo.webp" width="100%" alt="亚丝娜在画室里说话，侧过脸把长发拢到耳后，再回头看向你">
  <br>
  <sub>画室 · 月白开衫 · 动作 → 日常 → 拢发轻语</sub>
</p>

<details>
<summary><b>📕 目录</b></summary>

- 💡 [项目简介](#-项目简介)
- 🎮 [快速开始](#-快速开始)
- 🔥 [近期更新](#-近期更新)
- 🌟 [主要功能](#-主要功能)
- 🔎 [系统架构](#-系统架构)
- 🏠 [本地部署](#-本地部署)
- 📚 [技术文档](#-技术文档)
- 📜 [路线图](#-路线图)
- 🙌 [贡献指南](#-贡献指南)
- 🤝 [致谢与许可](#-致谢与许可)

</details>

## 💡 项目简介

Live2D Companion 是一个在本机运行的 **2.5D 互动角色项目**。打开浏览器，你可以牵起亚丝娜的手，拨动她的头发，或者听她说话。连接模型后，你还可以和她实时通话，用一句话改变眼前的画面。

> 「去观星台看看月亮，然后转过来，笑着跟我挥挥手。」

开启 [Pi 自动联动](docs/models.md#可选的-pi-agent) 后，角色会根据当前场景和可用动作回应。喜欢这段表演？把它收藏成[动作卡](docs/daily.md#把动作存成卡片)，下次可以直接重播，也可以换个表情或脚步。

## 🎮 快速开始

准备好 **Python 3.10+** 和支持 **WebGL 2** 的浏览器。体验内置动作、换装和示例对话只需 Python 标准库，无需 API Key。

**Windows**　[下载源码 ZIP](https://github.com/6Asmile/live2d-companion/archive/refs/heads/main.zip)，完整解压后双击 `start-chat.cmd`。macOS 和 Linux 用户可以[从源码启动](#-本地部署)。

画室打开后，试试这三个操作。

1. 点 **试听口型**，听她从道喜转到追问，留意嘴形和眉眼的变化。
2. 在聊天框输入「比个心」，或者打开 **动作 → 动作卡**，播放「月下相遇」。
3. 切到 **全身**，向一侧轻拖腰带。她会先转身、移过重心，再迈步跟上。

小屏幕上点 **角色工具** 展开侧栏。想聊自己的话题，可以直接[连接对话模型](#连接模型与语音)。

## 🔥 近期更新

- **[0.25](docs/models.md#角色通话)**　选一句话试听不同情绪，给角色单独选说话的声音。导入本机人声后，可让她跟着发音开口、换气和抬头。
- **[0.24](docs/models.md#联网查证与聊天卡片)**　挥手时可以同时微笑、轻点脚尖。聊天里能查阅来源、复制代码，通话时可收起文字看角色表演。
- **[0.23](docs/models.md#查看通话里的播放缓冲)**　长回答中的动作跟着停顿和重音变化。遇到声音延迟时，可以查看浏览器的播放缓冲。
- **[0.22](docs/daily.md#从桌上的书接着读)**　在画室翻书、开窗，或去观星台使用望远镜。
- **[0.21](docs/daily.md#把动作存成卡片)**　收藏和分享动作卡。按住说话支持[本机转写](docs/models.md#本机转写)。

[查看全部更新](https://github.com/6Asmile/live2d-companion/commits/main/)

## 🌟 主要功能

### 💬 边说边听，看得见回应

- **按住说话** 支持先检查转写再发送。回复朗读和实时通话可以各选一种音色。
- **实时通话** 支持中途插话。习惯边想边说时，把接话时机设成「多等一会」。
- **简洁通话** 把画面留给角色。展开对话就能回看字幕，向上翻阅时新消息会在下方等你。

### 🎐 从眼神到脚步

![白银骑士的全身侧姿、月白开衫的半身动作，以及转头时的编发与耳坠特写](docs/assets/asuna-turn.jpg)

- 拖动脸颊让她转头，看远侧的眼睛逐渐隐到鼻梁后面。拨开鬓边的发束，发梢会慢半拍落下。
- 牵起手腕时，肩膀、手肘和袖口一起动。你也可以在动作卡里给手势搭配表情和脚步。
- 在 **衣橱** 选择一整套穿搭，或单独更换衣袖、下装和鞋袜。下载 [PNG 衣片模板](viewer/assets/asuna/daily/patterns.zip) 就能开始制作自己的服装。

### 🌙 在同一个场景里互动

- 打开 **光影 → 随景调光**，从晨光教室走进雨夜书房，观察发丝和衣料上的光。
- 点击桌上的书、窗外的月亮或望远镜，让角色把目光转向你指的地方。
- 准备好[示例音轨](docs/local-voices.md#填词试唱)后，打开 **演唱与音乐** 选《晚风敲窗》听中文清唱。装好本机演唱环境，还能改词、换曲谱，保存干声和口型时间轴。
- 展开 **演唱与音乐 → 无声试演**，预览八秒动作。Windows 上可跟随播放器进度按设定节奏摆动。播放由你在 QQ 音乐里控制，对口型需要[导入时间标记](docs/models.md#qq-音乐无声跟随)。

### 🧩 让 Pi 理解你的意图

- **安排动作**　Pi 从当前衣橱、场景和动作中选择工具。灯光和镜头可以一起调整，换景后再操作新场景里的物件。表演途中可以手动接管。
- **联网查证**　需要公开资料时，Pi 可以调用 OpenAI 搜索。点查证卡片中的引用编号或下方的来源即可查看原文。
- **保留可读内容**　长步骤和代码可以单独放在卡片里。复制时保留换行，页面不会执行代码。

## 🔎 系统架构

浏览器负责绘制角色、处理触摸和播放语音。Python 服务读取本机配置并连接模型。启用 Pi 后，模型决定何时调用工具，页面检查动作是否可用并回传执行结果。

```mermaid
flowchart TB
    U["文字与听写"] --> S["本机 Python 服务"]
    V["实时通话"] <-->|WebRTC| L["OpenAI Live"]
    V -.->|通话转写| S
    S <-->|直接对话| M["对话模型"]
    S <-->|可选联动| P["Pi Agent"]
    P <-->|查证公开资料| W["OpenAI Web Search"]
    S -->|回复、卡片和动作| B["浏览器 · WebGL 2 舞台"]
    B -->|执行回执| S
    V -->|声音与字幕| B
    D["鼠标与触摸"] --> B
```

角色使用项目自带的渲染器和分层绑定。仓库提供 [PSD 源文件](source/asuna_daily/Daily-Layers.psd) 和[绑定说明](docs/daily.md#图层与绑定)，不包含 Cubism 的 `.moc3` 模型。

## 🏠 本地部署

### 从源码启动

```bash
git clone https://github.com/6Asmile/live2d-companion.git
cd live2d-companion
python -B scripts/serve_asuna.py --chat
```

macOS 和 Linux 可将 `python` 换成 `python3`。浏览器会自动打开[本机画室](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&focus=0&panel=closed)。使用时保留终端窗口，按 `Ctrl+C` 退出。

### 连接模型与语音

在 **模型与语音 → 模型连接** 中选择 OpenAI 兼容接口、Google Gemini API 或本机 Ollama，填写连接信息并保存。可用 **试发一句话** 检查连接。

<details>
<summary><b>配置听写、GPT 自然配音和实时通话</b></summary>

- 在 **朗读与听写** 里设置转写语言、朗读音色和语速。也可以选择[本机转写](docs/models.md#本机转写)。
- 使用 GPT 自然配音时，在运行服务的 Python 环境安装语音依赖，重启后进入 **朗读与听写 → 回复朗读** 选择音色。
- 在 **通话** 里选择 Live 模型、音色、说话风格和接话时机。保存后在下一次通话生效。

```bash
python -m pip install -r requirements-voice.txt
```

[查看语音配置指南](docs/models.md#调整转写和配音)

</details>

<details>
<summary><b>启用 Pi 自动联动与联网查证</b></summary>

准备好 Node.js 22.19 或更高版本，在项目根目录安装 Pi 依赖。

```bash
npm ci --prefix scripts/daily-pi --ignore-scripts
```

重启服务，配置 OpenAI 官方接口和 Pi 支持的文字模型。在 **模型与语音 → 通话 → 动作与场景** 中选择 **Pi 自动联动** 并保存。聊天顶部的 **联网查证** 默认随 Pi 开启，可单独关闭。

[查看工具与来源卡片](docs/models.md#联网查证与聊天卡片)

</details>

> [!NOTE]
> 云端功能会把文字或音频发送到所选服务。开启 Pi 后，通话转写还会交给文字模型处理。模型调用和联网搜索可能分别计费。请妥善保管本机的 `.local/config.json`。

## 📚 技术文档

| 主题 | 指南 |
| --- | --- |
| 角色互动 | [动作与衣橱](docs/daily.md) · [场景与光影](docs/lighting.md) |
| 语音对话 | [模型设置](docs/models.md) · [口型与表情](docs/daily-015.md) |
| 角色制作 | [自制衣片](docs/daily.md#制作自己的衣片) · [手臂与转身](docs/daily-014.md) |
| 参与开发 | [开发指南](docs/development.md) · [素材说明](ASSETS.md) |

## 📜 路线图

从侧脸转身到连续交谈，查看[接下来的计划](docs/roadmap.md)。欢迎在 [Issues](https://github.com/6Asmile/live2d-companion/issues) 分享你希望角色学会的互动。

## 🙌 贡献指南

如果某个动作看起来不自然，[提交问题](https://github.com/6Asmile/live2d-companion/issues/new) 时请附上当时的视角、穿搭和操作步骤。提交代码前，可以按[开发指南](docs/development.md)在本机复现和测试。

## 🤝 致谢与许可

感谢 [live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit) 和 [nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 提供渲染与拆层工作流。月白系列服装、饰品和五处场景来自 Peng Xiao 的 [Live2D Forge](https://github.com/pengx17/live2d-forge)，晨光教室来自 [Summer Engine](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。

代码采用 [MIT 许可](LICENSE)。亚丝娜是《刀剑神域》中的角色，相关权利归原权利人。角色、美术和合成语音的来源与使用范围见[素材说明](ASSETS.md)。
