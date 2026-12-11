<div align="center">

# Live2D Companion

**让角色跟着对话一起回应。**

从一句文字开始，让表情、声音和动作成为同一次回应。

![Python](https://img.shields.io/badge/Python-3.10%2B-8aafc7?style=flat-square)
![WebGL2](https://img.shields.io/badge/Renderer-WebGL2-ce8cac?style=flat-square)
[![License](https://img.shields.io/badge/Code-MIT-cac0db?style=flat-square)](LICENSE)

[快速开始](#快速开始) · [模型接入](docs/models.md) · [角色制作](docs/characters.md) · [参与开发](docs/development.md)

<img src="docs/assets/conversation-preview.jpg" width="1000" alt="Live2D Companion：角色与对话界面" />

</div>

<details open>
<summary><b>目录</b></summary>

- [Live2D Companion 是什么？](#live2d-companion-是什么)
- [快速开始](#快速开始)
- [让回应更自然](#让回应更自然)
- [工作方式](#工作方式)
- [换一个角色](#换一个角色)
- [下一步](#下一步)
- [致谢与许可](#致谢与许可)

</details>

## Live2D Companion 是什么？

Live2D Companion 是一个可以连接大语言模型的二维角色对话项目。角色会在你输入时倾听，在等待回复时思考，随每句话的语气调整表情，并在说话时配合口型和轻微动作。

你可以接入 DeepSeek、OpenAI 或其他兼容 Chat Completions 的服务，也可以使用本机 Ollama。没有密钥时，内置互动示例可以先体验声音、表情和动作之间的配合。

项目采用 WebGL2 网格变形，提供从分层立绘到网页角色的制作入口。当前渲染格式为 Live2D 风格绑定，不包含 Cubism 模型导出或 VTube Studio 适配。

## 快速开始

准备 Python 3.10+ 和支持 WebGL2 的浏览器，然后运行：

```bash
git clone https://github.com/6Asmile/live2d-companion.git
cd live2d-companion
python3 scripts/serve_asuna.py
```

浏览器会打开 **http://127.0.0.1:8935/**。在 macOS 上，也可以直接双击 `启动亚丝娜.command`。预览与对话服务只使用 Python 标准库，无需先安装 Node.js 或图像处理依赖。

先试试“分享一件开心的事”“今天有点累”或“夸夸你”。示例模式使用预设回复，并在界面持续标明。要开始真实对话，点击 **连接模型**，填写接口地址、模型名称和 API Key。

模型设置保存在本机的 `.local/config.json`，不会写入浏览器存储或进入 Git。具体配置见 [模型接入](docs/models.md)。

## 让回应更自然

### 表情跟着语意走

一段回答可以从开心转为好奇，也可以始终保持关切。模型为每句话给出情绪与强度，对话导演将它们转换为眼睛、眉毛、红晕和头部姿态的目标值，再平滑地过渡到画面中。

### 动作留有停顿

点头与歪头用于强调语气，动作之间保留冷却时间。角色不会每说一句话就重复摇头，回复结束后也会逐渐回到自然待机。手动表情、动作和参数控制仍可从 **角色与动作**、**参数** 面板打开。

### 声音与口型同一节拍

macOS 下使用系统语音生成音频，口型按实际播放进度读取音量包络。其他环境可回退到浏览器语音，并使用音节边界估算口型。关闭声音后仍保留表情与动作。

### 随时打断，接着聊

点击停止，或直接发送下一条消息，当前语音与动作队列会一起结束。对话保留当前会话的短期上下文，清空后即可重新开始。

<div align="center">
  <img src="docs/assets/conversation-demo.gif" width="880" alt="内置示例对话：开心、好奇与关切的连续变化" />
</div>

## 工作方式

```mermaid
flowchart LR
    U[你的消息] --> C[本机对话服务]
    C <--> M[你配置的语言模型]
    M --> R[分句回复与情绪]
    R --> D[对话导演]
    R --> T[语音生成]
    T --> A[音频播放与口型]
    D --> V[WebGL2 角色]
    A --> V
    S[停止或新消息] --> D
    S --> A
```

对话导演负责行为节奏，渲染器负责平滑变形与头发物理，语音播放器负责播放时间与口型。三者通过小范围接口协作，可以分别替换模型服务、音色或角色，而无需重写整套交互。实现与接口说明见 [开发指南](docs/development.md)。

## 换一个角色

项目自带亚丝娜分层示例，以及上游套件的五个演示角色。亚丝娜的母图、27 个部件与分层 PSD 保存在 `source/asuna_refined/`；运行时使用统一画布上的 13 张透明素材和程序化红晕。

你可以调整角色的五官坐标、发根、物理强度和镜头，也可以使用原有拆层工具制作新角色。亚丝娜示例保留制服与胸甲，并采用刚性服装处理。素材结构与制作步骤见 [角色制作](docs/characters.md)。

## 下一步

我们希望继续缩短“听到一句话”和“看到回应”之间的距离：支持流式回复与分句语音、可替换的 TTS 音色，以及语音输入。Cubism 模型适配作为独立渲染后端推进。

欢迎通过 Issue 讨论角色表现，或提交模型、语音与角色适配。参与方式见 [开发指南](docs/development.md)。

## 致谢与许可

角色渲染与拆层工作流基于 [dongpen-max/live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit)，部分亚丝娜素材处理沿用 [fanhhh1103/nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 的制作流程。

代码采用 [MIT License](LICENSE)，保留上游署名。示例角色素材的来源与说明见 [ASSETS.md](ASSETS.md)。
