<h1 align="center">
  <img src="docs/assets/companion.svg" width="32" height="32" alt=""> Live2D Companion
</h1>

<p align="center"><strong>在浏览器里和亚丝娜面对面聊天</strong></p>

<p align="center">
  <a href="#-快速开始"><img src="https://img.shields.io/badge/Python-3.10%2B-3974A5" alt="Python 3.10+"></a>
  <a href="docs/development.md"><img src="https://img.shields.io/badge/WebGL-2-914B60" alt="WebGL 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-42826E" alt="代码许可 MIT"></a>
</p>

<h4 align="center">
  <a href="#-快速开始">快速开始</a> ·
  <a href="docs/models.md">语音</a> ·
  <a href="#-技术文档">文档</a> ·
  <a href="docs/roadmap.md">路线图</a>
</h4>

<p align="center">
  <img src="docs/assets/atelier-demo.webp" width="100%" alt="亚丝娜在画室里说话，侧过脸把长发拢到耳后，再回头看向你">
  <br>
  <sub>画室 · 月白开衫 · <a href="#-快速开始">拢发轻语</a></sub>
</p>

<details>
<summary><b>📕 目录</b></summary>

- [💡 项目简介](#-项目简介)
- [🎮 快速开始](#-快速开始)
- [🔥 近期更新](#-近期更新)
- [🌟 主要功能](#-主要功能)
- [🔎 系统架构](#-系统架构)
- [🏠 本地部署](#-本地部署)
- [📚 技术文档](#-技术文档)
- [🙌 参与贡献](#-参与贡献)
- [🤝 致谢与许可](#-致谢与许可)

</details>

## 💡 项目简介

Live2D Companion 是一个在浏览器里运行的 **2.5D 互动角色项目**。你可以打字、按住说话，或和亚丝娜实时通话。说到开心的事，她会笑着点头。想慢慢说时，可以把接话时机设成「多等一会」。

对话和动作共用同一个画面。试着在她挥手时牵住手腕，或者在她说话时换个表情。你可以随时接手，通话会继续。

## 🎮 快速开始

准备好 **Python 3.10+** 和支持 **WebGL 2** 的浏览器。初次体验只用 Python 标准库，无需 API Key。

**Windows**　[下载源码 ZIP](https://github.com/6Asmile/live2d-companion/archive/refs/heads/main.zip)，完整解压后双击 `start-chat.cmd`。其他平台可[从源码启动](#-本地部署)。

画室打开后，试试这三件事。

1. 点 **试听口型**，听她先道喜，再好奇地追问。
2. 在聊天框发一句「比个心」，看看她怎样回应。想听首页动图里的台词，打开 **动作 → 日常 → 拢发轻语**。
3. 切到 **全身**，轻轻向一侧拖动腰带。她会先侧身，移过重心，再迈步跟上。

小屏幕上先点 **角色工具** 展开侧栏。想聊自己的话题，可以[连接对话模型](docs/models.md)。

## 🔥 近期更新

- **[0.24](docs/models.md#联网查证与聊天卡片)**　请她一边挥手一边轻点脚尖，或在聊天里查资料、打开出处。也可以从 [QQ 音乐](docs/models.md#qq-音乐无声跟随) 菜单试演一段无声动作。

- **[0.23](docs/models.md#查看通话里的播放缓冲)**　长回答里，角色会跟随说话的停顿和重音换动作。遇到句间停发语音包造成的播放延迟，支持的浏览器会自动尝试恢复。
- **[0.22](docs/daily.md#从桌上的书接着读)**　在画室翻一页书，看指尖带着纸页掠过书脊。去观星台，把望远镜对准月亮。通话时可以[查看播放缓冲](docs/models.md#查看通话里的播放缓冲)。
- **[0.21](docs/daily.md#把动作存成卡片)**　把「去观星台，看看月亮，再挥挥手」存成动作卡。下次点一下就能重演。画室和雨夜书房的书也可以翻开了。
- **[0.20](https://github.com/6Asmile/live2d-companion/pull/9)**　「把镜头拉远，再用左手打个招呼。」开启 Pi 联动后，一句话就能安排一串动作。
- **0.19**　通话中可以留出换气的时间。点一下窗户或望远镜，她会朝那边看过去。
- **0.18**　通话和朗读可以各选一种声音，实时通话支持在 Live 1.1 和 1.2 之间切换。

[全部更新](https://github.com/6Asmile/live2d-companion/commits/main/) · [接下来的计划](docs/roadmap.md)

## 🌟 主要功能

### 💬 从一句话到一个动作

**按住说话**，松手后可以修改转写再发送。**实时通话** 时可以直接插话。说话的轻重、停顿和语气变化会带动口型、眉眼与肩颈。

开启 [Pi 自动联动](docs/models.md#可选的-pi-agent) 后，可以请她转向一侧、换一套衣服，或把几个动作连起来。想自己构图时，在 **动作** 面板勾选 **锁定取景**。

### 🎐 从正面到侧脸

![白银骑士的全身侧姿、月白开衫的半身动作，以及转头时的编发与耳坠特写](docs/assets/asuna-turn.jpg)

拖动脸颊让她转头，看远侧的眼睛逐渐隐到鼻梁后面。拨开鬓边的发束，松手后发梢会慢半拍落下。牵起手腕时，肩膀、手肘和袖口会一起动。

### 🌙 从画室到观星台

在 **光影** 里打开 **随景调光**，从晨光教室切到雨夜书房，留意发丝和衣料上的光。到了观星台，点一下月亮或望远镜，她会顺着你的指引看过去。

### 👗 从整套穿搭到一片衣袖

在 **衣橱** 里挑一套搭配，也可以分别换上衣、衣袖、下装和鞋袜。想自己画衣服？下载 [PNG 衣片模板](viewer/assets/asuna/daily/patterns.zip)，画好后从 **衣橱 → 衣片与文件** 导入。

## 🔎 系统架构

浏览器用 WebGL 2 绘制分层原画与可变形网格。Python 在本机提供页面和模型接口。开启 Pi 后，角色会根据当前场景、衣橱和可用动作理解你的请求。

```mermaid
flowchart TB
    T["文字与听写"] --> S["Python 服务"]
    S <--> M["对话模型"]
    V["实时通话"] <-->|WebRTC| L["OpenAI Live"]
    S -->|回复与朗读| B["角色 · WebGL 2"]
    V -->|声音与字幕| B
    V -.->|转写| P["Pi Agent · 可选"]
    S -.-> P
    P -->|动作与场景| B
    B -->|执行结果| P
    D["鼠标与触摸"] --> B
```

角色使用项目自带的渲染器和分层绑定。仓库提供 [PSD 源文件](source/asuna_daily/Daily-Layers.psd) 与[绑定工具](docs/daily.md)，不包含 Cubism 的 `.moc3` 模型。

## 🏠 本地部署

### 从源码启动

```bash
git clone https://github.com/6Asmile/live2d-companion.git
cd live2d-companion
python -B scripts/serve_asuna.py --chat
```

macOS 和 Linux 可将 `python` 换成 `python3`。浏览器会自动打开[本机画室](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&focus=0&panel=closed)。使用时保留终端窗口，按 `Ctrl+C` 退出。

### 连接模型与语音

在 **模型与语音 → 模型连接** 中选择 OpenAI 兼容接口、Google Gemini API 或本机 Ollama，填写模型名及所需的连接信息，保存后就能开始聊天。

- **实时通话**　在 **通话** 中选择音色、说话风格与接话时机。
- **听写与配音**　在 **朗读与听写** 中单独选择转写语言、朗读音色和语速。

<details>
<summary><b>启用 GPT 自然配音</b></summary>

在运行项目的 Python 环境中安装语音依赖。

```bash
python -m pip install -r requirements-voice.txt
```

重新启动后，在 **朗读与听写 → 回复朗读** 选择 **GPT 自然配音**。[查看试听和缓冲设置](docs/models.md#调整转写和配音)

</details>

<details>
<summary><b>启用 Pi 自动联动</b></summary>

准备好 Node.js 22.19 或更高版本，在项目根目录安装 Pi 依赖。

```bash
npm ci --prefix scripts/daily-pi --ignore-scripts
```

重启服务，配置 OpenAI 官方接口和 Pi 支持的文字模型。在 **模型与语音 → 通话 → 动作与场景** 中选择 **Pi 自动联动**，保存后再开始通话。[查看联动示例](docs/models.md#可选的-pi-agent)

</details>

按住说话可选[本机转写](docs/models.md#本机转写)。云端转写、GPT 自然配音和实时通话使用 OpenAI 官方接口。在线功能会向所选服务发送文字或音频并可能产生费用。开启 Pi 联动后，通话转写还会交给文字模型处理，单独计费。请勿分享保存密钥的 `.local/config.json`。

## 📚 技术文档

| 你想做什么 | 从这里开始 |
| --- | --- |
| 给角色换装、编排动作 | [动作与衣橱](docs/daily.md) · [场景与光影](docs/lighting.md) |
| 调整说话方式 | [模型与语音](docs/models.md) · [口型与表情](docs/daily-015.md) |
| 修改角色绑定 | [手臂与转身](docs/daily-014.md) · [开发指南](docs/development.md) |

## 🙌 参与贡献

欢迎从[路线图](docs/roadmap.md)挑一个感兴趣的方向，或[提交问题](https://github.com/6Asmile/live2d-companion/issues/new)。如果某个动作看起来不自然，附上当时的视角、穿搭和操作步骤，会更容易复现。

## 🤝 致谢与许可

感谢 [live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit) 和 [nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 提供渲染与拆层工作流。月白系列服装、饰品和五处场景来自 Peng Xiao 的 [Live2D Forge](https://github.com/pengx17/live2d-forge)，晨光教室来自 [Summer Engine](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。

代码采用 [MIT 许可](LICENSE)。亚丝娜是《刀剑神域》中的角色，相关权利归原权利人。角色、美术和合成语音的来源与使用范围见[素材说明](ASSETS.md)。
