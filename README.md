<h1 align="center">
  <img src="docs/assets/companion.svg" width="36" height="36" alt=""> Live2D Companion
</h1>

<p align="center"><b>在浏览器里和亚丝娜聊天、换装、互动。</b></p>

<p align="center">
  <a href="#-快速开始"><img alt="Python 3.10+" src="https://img.shields.io/badge/Python-3.10%2B-3974A5?logo=python&amp;logoColor=white"></a>
  <a href="docs/development.md"><img alt="WebGL 2" src="https://img.shields.io/badge/WebGL-2-914B60"></a>
  <a href="LICENSE"><img alt="代码许可 MIT" src="https://img.shields.io/badge/License-MIT-42826E"></a>
</p>

<h4 align="center">
  <a href="#-快速开始">快速开始</a> ·
  <a href="docs/models.md">模型与语音</a> ·
  <a href="docs/development.md">开发指南</a> ·
  <a href="docs/roadmap.md">路线图</a>
</h4>

<p align="center">
  <img src="docs/assets/atelier-demo.webp" width="100%" alt="画室里的亚丝娜边说话边转向侧面，抬手将一缕头发拢到耳后，再回过头来">
  <br>
  <sub>画室 · 月白开衫 · <a href="#-快速开始">拢发轻语</a>（本机播放有声）</sub>
</p>

## 💡 项目简介

Live2D Companion 是一个在本机运行的 2.5D 互动角色项目。你可以和亚丝娜聊聊今天的事，也可以收起对话框，给她换上月白开衫，去观星台看夜景。

试着在她挥手时牵住她的手。她会顺着你的手势放下手臂，继续把话说完。

## 🚀 快速开始

准备好 **Python 3.10 或更高版本**和支持 **WebGL 2** 的浏览器。体验内置对话、动作和换装无需 API Key。

**Windows** 用户可以[下载源码 ZIP](https://github.com/6Asmile/live2d-companion/archive/refs/heads/main.zip)，完整解压后双击 `start-chat.cmd`。

**命令行启动**

```bash
git clone https://github.com/6Asmile/live2d-companion.git
cd live2d-companion
python -B scripts/serve_asuna.py --chat
```

macOS 和 Linux 可将 `python` 换成 `python3`。服务启动后，浏览器会自动打开[本机画室](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&focus=0)。使用时保留终端窗口，按 `Ctrl+C` 退出。

| 想先试试 | 在画室里这样做 |
| --- | --- |
| 听她打个招呼 | 点聊天栏下方的 **试听口型**，听她先道喜，再好奇地追问。 |
| 播放首页动图里的动作 | 打开 **动作 → 日常 → 拢发轻语**。在手机上先点 **角色工具**。 |
| 让她回应你 | 在示例模式输入「比个心」或「整理袖口」。想自由聊天时，点 **模型与语音**。 |

## 🔥 近期更新

- **0.20**　试着说「把镜头拉远，挥一下左手」或「笑一笑，保持三秒」。[通话联动](docs/models.md#实时通话与场景)可以组合动作、取景和表情。想随时接手，直接点侧栏就好。
- **0.19**　通话时可以停下来想一想。选择「多等一会」，换气后接着聊。开启 [Pi 自动联动](docs/models.md#可选的-pi-agent) 后，可以用自己的话请她演示动作、换个地方或调整灯光。
- **0.18**　[实时通话](docs/models.md#实时通话与场景)可以选 GPT-Live 1.2 或 1.1，单独调整音色、接话时机和语气。试试「带我去观星台」，也可以直接点一下望远镜。
- **0.17**　听到一半点停止，下一句还能接着聊。声音断续时，点聊天栏下方的朗读状态，查看[上次 GPT 朗读耗时](docs/models.md#上次-gpt-朗读耗时)。
- **0.16**　可以用同一句话试听 Coral 和 Shimmer，单独选择转写语言、朗读音色、语速和播放缓冲。
- **0.15**　说到哪一句，就亮起哪一句。表情和手势跟着声音切换，短回复还能重播。
- **0.14**　拢发和敬礼时，手从身前抬起。转到侧面，前臂和袖口会一起改变朝向。

[查看更新记录](https://github.com/6Asmile/live2d-companion/commits/main/) · [接下来的计划](docs/roadmap.md)

## 🌟 主要功能

### 💬 从文字聊到语音

接入 OpenAI 兼容接口、Gemini 或本机 Ollama。你可以先打字，也可以按住说话，等录音转成文字，改好再发送。想直接开口交流时，选择 **实时通话**。

角色会在倾听时看向你，说话时随重音轻轻点头，停顿时合上嘴。聊天栏底部可以调声音，也可以关掉朗读，只看表情和动作。

### 🎐 伸手就能互动

轻触脸颊，拨动侧发，或者拖住手腕改变姿势。切到全身镜头，横向拉动腰带，她会先侧身、转移重心，再迈步跟上。拖动空白处可以移动画面，滚轮可以拉近镜头。

### 👗 搭配衣服，也能自己画

从整套穿搭开始，单独换掉上衣、衣袖、裙子或鞋袜。想做自己的款式，可以下载 [PNG 衣片模板](viewer/assets/asuna/daily/patterns.zip)，画好后在 **衣橱 → 衣片与文件** 中导入。

### 🌤️ 让光线跟着场景变化

在六处场景之间切换。打开 **随景调光**，从晨光教室走进花房，发丝、眼睛和衣料上的反光也会跟着变化。

| [晨光教室 · 月白开衫](http://127.0.0.1:8937/?scene=classroom&look=celeste&view=bust&panel=faces&focus=1&gesture=welcome) | [花房 · 白银骑士](http://127.0.0.1:8937/?scene=conservatory&look=knight&view=portrait&panel=lighting&focus=1) |
| :---: | :---: |
| ![晨光教室里，亚丝娜抬手问好](docs/assets/asuna-classroom.jpg) | ![花房里的白银骑士特写](docs/assets/asuna-portrait.jpg) |

## 🔌 模型与语音与语音

点 **模型与语音**，选择对话来源，填写服务地址、模型名称和所需的密钥。想在本机运行语言模型，可选择 **本机 Ollama**，填写已安装的模型名。

本机朗读使用系统或浏览器的音色。想用 GPT 自然配音，请在启动项目的 Python 环境中安装语音依赖。

```bash
python -m pip install -r requirements-voice.txt
```

按住说话、GPT 自然配音和实时通话使用 OpenAI 官方接口。内置试听在本机播放，在线功能会向相应服务发送文字或音频，并可能产生费用。密钥保存在本机的 `.local/config.json`，请勿分享该文件。

[对话服务配置](docs/models.md) · [调整转写和配音](docs/models.md#调整转写和配音)

## 🧩 角色是怎样动起来的？

亚丝娜的全身模型采用 Live2D 风格的 **2.5D 分层绑定**。浏览器用 WebGL 2 绘制原画图层和可变形网格。转头时，远侧的眼睛逐渐藏到鼻梁后面，侧发从脸颊前掠过。抬手时，肩、肘、腕共同决定手掌的位置，衣袖沿着手臂弯曲。

项目使用自有的浏览器渲染器。仓库提供[分层 PSD](source/asuna_daily/Daily-Layers.psd) 和绑定工具，不包含 Cubism 的 `.moc3` 模型。

## 📚 文档

| 想了解的内容 | 入口 |
| --- | --- |
| 操作角色、搭配服装 | [动作与衣橱](docs/daily.md) · [场景与光影](docs/lighting.md) |
| 修改关节、表情与口型 | [手臂与转身](docs/daily-014.md) · [语音同步](docs/daily-015.md) |
| 参与开发 | [开发指南](docs/development.md) · [路线图](docs/roadmap.md) · [提交问题](https://github.com/6Asmile/live2d-companion/issues) |

## 🤝 致谢与许可

感谢 [live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit) 和 [nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 提供的渲染与拆层工作流。月白系列服装、饰品和五处场景来自 Peng Xiao 的 [Live2D Forge](https://github.com/pengx17/live2d-forge)，晨光教室来自 [Summer Engine](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。

代码采用 [MIT 许可](LICENSE)。亚丝娜是《刀剑神域》中的角色，相关权利归原权利人。角色、美术与 AI 合成语音的来源和使用范围见[素材说明](ASSETS.md)。
