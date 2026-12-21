<h1 align="center">
  <img src="docs/assets/companion.svg" width="24" height="24" alt=""> Live2D Companion
</h1>

<p align="center"><strong>和亚丝娜聊聊天，听她唱你写的歌。</strong></p>

<p align="center">
  <a href="#-快速开始"><img src="https://img.shields.io/badge/Python-3.10%2B-3974A5" alt="Python 3.10+"></a>
  <a href="#-系统架构"><img src="https://img.shields.io/badge/WebGL-2-914B60" alt="WebGL 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-42826E" alt="代码许可 MIT"></a>
</p>

<h4 align="center">
  <a href="#-快速开始">快速开始</a> ·
  <a href="docs/daily.md">角色互动</a> ·
  <a href="docs/models.md">模型与语音</a> ·
  <a href="docs/local-voices.md#填词试唱">填词试唱</a>
</h4>

<p align="center">
  <img src="docs/assets/atelier-demo.webp" width="100%" alt="亚丝娜在画室里侧过脸，把长发拢到耳后，再转过头来和你说话">
  <br>
  <sub>画室 · 动作 → 日常 → 拢发轻语（本机播放有声）</sub>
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

**Live2D Companion** 是一个在浏览器里运行的开源 2.5D 互动角色项目。你可以在画室里和亚丝娜一起翻书，打开窗户看风吹动她的头发，或带她去观星台，听她唱一段自己填词的旋律。

接入对话模型后，可以打字、按住说话，或直接通话。开启 [Pi 自动联动](docs/models.md#可选的-pi-agent)，还可以用一句话安排场景、表情和动作。

> 去一个能看见月亮的地方。看一眼窗外，再转过来，笑着跟我挥挥手。

## 🎮 快速开始

准备好 **Python 3.10+** 和支持 **WebGL 2** 的浏览器。内置动作、换装、示例对话和口型试听都可以离线体验，无需 API Key。

### Windows

[下载源码](https://github.com/6Asmile/live2d-companion/archive/refs/heads/main.zip)，解压后双击 `start-chat.cmd`。

### 从终端启动

已有源码时，在项目根目录执行最后一行即可。macOS 和 Linux 可用 `python3` 代替 `python`。

```bash
git clone https://github.com/6Asmile/live2d-companion.git
cd live2d-companion
python -B scripts/serve_asuna.py --chat
```

浏览器会自动打开[本机画室](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&focus=0&panel=closed)。保留终端窗口，使用结束后按 `Ctrl+C` 退出。

### 在画室里试一试

1. **试听口型**　听一听她从道喜转到追问时，语气、眉眼和嘴形如何变化。
2. **动作 → 动作卡**　播放「月下相遇」，把最后一步改成挥手，再选一个喜欢的表情。
3. **演唱与音乐 → 无声试演**　看一段八秒的演唱动作。点 **导入人声** 选一段清唱录音，看她跟着歌声开口。

小屏幕上点 **角色工具** 展开侧栏。想聊自己的话题，可以接着[配置模型和声音](#-本地部署)。

## 🔥 近期更新

- **[0.25.1](docs/local-voices.md#填词试唱)**　为《晚风敲窗》填词，导入自己的曲谱，让歌词随歌声逐字亮起。
- **[0.25](docs/models.md#角色通话)**　用同一句话比较不同语气，把选好的朗读音色带进通话。
- **[0.24](docs/models.md#联网查证与聊天卡片)**　让手势、表情和脚步一起演出，在聊天卡片里查看搜索来源和代码。
- **[0.22](docs/daily.md#从桌上的书接着读)**　在画室翻书、开窗，或去观星台使用望远镜。

[查看完整更新记录](https://github.com/6Asmile/live2d-companion/commits/main/)

## 🌟 主要功能

### 💬 选一种声音，按自己的节奏聊天

- **按住说话**　松开后先看转写结果，可以改好再发。支持[本机转写](docs/models.md#本机转写)和云端听写。
- **GPT Live**　直接和语音模型通话，随时插话。习惯在句子中间停一停，可以把 **接话时机** 调到「多等一会」。
- **角色通话**　沿用聊天模型和你选的朗读音色。给同一句台词分别选「含蓄」和「鲜明」，听听哪种表达更合适。停顿多久才接话，由 **换气留白** 控制。

### 🎵 从一段人声到一首歌

![亚丝娜在观星台演唱《晚风敲窗》，歌词“一颗星落在书上”随歌声逐字亮起](docs/assets/observatory-song.jpg)

**已有录音**　导入自己有权使用的干声，角色会跟随音量、音高和发音变化。还可以导入[口型时间轴](docs/models.md#跟着人声演唱)，让停顿和延音落在指定位置。暂停、拖动进度后，动作和歌词都跟着播放位置走。

**想自己填词**　打开[《晚风敲窗》的曲谱](docs/scores/window.json)，把「晚风轻轻敲纱窗」换成「月光悄悄落肩上」，就能沿用原来的七个音符。想换旋律，也可以为每个字指定音高和时值。安装[本机演唱环境](docs/local-voices.md#填词试唱)后，SoulX-Singer 负责清唱，SOFA 对齐歌词和口型。生成后可以分别保存 WAV 干声和 JSON 时间轴。

**想点一首歌**　准备好示例音轨，开启 Pi，并在 **演唱与音乐** 勾选「未载入歌曲时允许 Pi 点唱示例」。播放器空着时，在聊天框输入「给我唱首歌吧」。Pi 只能选择本机已就绪的示例，不能读取私人录音或填词内容。

### 🎐 从侧脸到脚步

![白银骑士的全身侧姿、月白开衫的半身动作，以及转头时的编发与耳坠特写](docs/assets/asuna-turn.jpg)

- 拖动脸颊，看远侧的眼睛逐渐隐到鼻梁后面。拨开鬓边的发束，发梢会慢半拍落下。
- 牵起手腕时，肩膀、手肘和袖口一起动。切到 **全身**，把腰带向一侧拖远一些，她会先侧身、移过重心，再迈步跟上。
- 在 **衣橱** 换一整套穿搭，或单独替换衣袖、下装和鞋袜。也可以下载 [PNG 衣片模板](viewer/assets/asuna/daily/patterns.zip)，[制作自己的衣服](docs/daily.md#制作自己的衣片)。

### 🌙 和角色一起逛房间

- 打开 **光影 → 随景调光**，从晨光教室走进雨夜书房。窗边的暖光和书桌上的烛光会映在发丝和衣料上。
- 点桌上的书，选 **一起翻阅**。画室和书房各自记住上次读到的页数。到了观星台，还可以用望远镜看远处的细节。
- 开启 Pi 后，模型根据当前房间和可用物件选择操作。喜欢刚刚那段表演？在 **动作 → 动作卡** 里选「上次对话中的组合」，改好后收藏或分享。

### 🧩 聊天时查资料、留笔记

Pi 可以按需[联网查证](docs/models.md#联网查证与聊天卡片)，把出处放在回答旁边。长步骤和代码可以单独放进卡片，复制时保留换行。通话时打开 **简洁通话** 看角色，想回看字幕或来源时再展开对话。

## 🔎 系统架构

角色由分层原画、网格和关节驱动。浏览器负责 WebGL 2 渲染和音频播放，Python 服务管理本机配置与模型连接。启用 Pi 时，模型选择工具，页面检查当前状态并把执行结果传回去。

```mermaid
flowchart TB
    U["文字 · 听写 · 角色通话"] --> S["本机 Python 服务"]
    S <-->|直接对话| M["对话模型"]
    S <-->|工具与回执| P["Pi Agent"]
    P --> W["联网查证"]
    S <-->|朗读与清唱| A["本地语音模型"]
    S <-->|回复 · 动作 · 音轨| B["浏览器 · WebGL 2 舞台"]
    L["GPT Live"] <-->|WebRTC| B
    D["拖拽 · 动作卡 · 本机录音"] --> B
```

想了解角色怎样转头或抬手，可以对照 [PSD 源文件](source/asuna_daily/Daily-Layers.psd) 阅读[图层与绑定](docs/daily.md#图层与绑定)。项目使用自带的渲染器，仓库不含 Cubism 的 `.moc3` 模型。

## 🏠 本地部署

按[快速开始](#-快速开始)运行即可使用基础功能。前端无需构建，下面的组件按需安装。

### 连接对话模型

在 **模型与语音 → 模型连接** 中选择 OpenAI 兼容接口、Google Gemini API 或本机 Ollama。按所选服务填写地址、模型名称和密钥，点 **保存设置**。可以用 **试发一句话** 检查连接。[各服务的填写示例](docs/models.md)

<details>
<summary><b>使用在线配音和实时通话</b></summary>

使用 OpenAI 官方接口并配置有相应权限的密钥。需要 GPT 自然配音时，在启动服务的 Python 环境安装依赖，再重启服务。

```bash
python -m pip install -r requirements-voice.txt
```

在 **模型与语音 → 朗读与听写** 选择听写方式、回复音色和通话方式。在 **通话** 里设置 GPT Live 模型、通话音色和接话时机。[语音配置指南](docs/models.md#调整转写和配音)

</details>

<details>
<summary><b>在本机配置角色音色和歌声</b></summary>

- **说话**　可接入 Qwen3-TTS、CosyVoice 3 或 IndexTTS2。按[本机试音指南](docs/local-voices.md#本机试音)准备模型后，选择「本地角色音色」。
- **唱歌**　仓库提供曲谱，模型权重和合成录音需另备。按[清唱制作指南](docs/local-voices.md#制作本机清唱示例)准备参考音，再[生成中文示例](docs/local-voices.md#在另一台电脑启用)。当前歌声使用独立参考音，修改朗读音色不会改变歌声。CPU 生成可能需要几分钟。
- **跟随播放器**　Windows 上可以让角色[跟随 QQ 音乐](docs/models.md#qq-音乐无声跟随)的播放进度做无声表演。歌曲仍由播放器播放。

</details>

<details>
<summary><b>启用 Pi 自动联动与联网查证</b></summary>

准备 Node.js 22.19 或更高版本，在项目根目录安装 Pi 依赖。

```bash
npm ci --prefix scripts/daily-pi --ignore-scripts
```

重启服务，选择 OpenAI 官方接口和 Pi 支持的文字模型。打开 **模型与语音 → 通话 → 动作与场景**，选择 **Pi 自动联动** 并保存。可在聊天顶部单独关闭 **联网查证**。[Pi 配置与示例](docs/models.md#可选的-pi-agent)

</details>

> [!NOTE]
> 聊天、转写和朗读可以分别选择服务。使用云端功能时，相应的文字或音频会发送给所选服务。开启 Pi 联动后，通话转写也会交给文字模型处理。模型和搜索可能分别计费。请勿分享包含密钥的 `.local/config.json`。

## 📚 技术文档

| 想了解什么 | 从这里开始 |
| --- | --- |
| 互动与场景 | [动作与衣橱](docs/daily.md) · [场景与光影](docs/lighting.md) · [窗户和望远镜](docs/daily.md#打开窗户和望远镜) |
| 说话与演唱 | [模型配置](docs/models.md) · [角色通话](docs/models.md#角色通话) · [本地音色与演唱](docs/local-voices.md) |
| 角色制作 | [自制衣片](docs/daily.md#制作自己的衣片) · [手臂与转身](docs/daily-014.md) · [口型与表情](docs/daily-015.md) |
| 参与开发 | [开发指南](docs/development.md) · [素材说明](ASSETS.md) |

## 📜 路线图

下一步想让角色在迈步时自然地回头，或在有人说话时从书页上抬起目光。[查看路线图](docs/roadmap.md)

## 🙌 贡献指南

欢迎在 [Issues](https://github.com/6Asmile/live2d-companion/issues) 分享互动点子。反馈动作问题时，请附上视角、穿搭和操作步骤。准备提交代码时，可以先读[开发指南](docs/development.md)。

## 🤝 致谢与许可

感谢 [live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit) 和 [nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 提供渲染与拆层工作流。月白系列服装、饰品和五处场景来自 Peng Xiao 的 [Live2D Forge](https://github.com/pengx17/live2d-forge)，晨光教室来自 [Summer Engine](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。

代码采用 [MIT 许可](LICENSE)。亚丝娜是《刀剑神域》中的角色，相关权利归原权利人。角色、美术与合成语音的来源及使用范围见[素材说明](ASSETS.md)。
