# 角色说话和演唱

在日常页打开 **模型与语音 → 朗读与听写**。选「本地角色音色」，选择一个声音，输入台词后试试「含蓄」和「鲜明」。想在通话中沿用这个声音，选「角色通话」再保存。GPT Live 继续使用自己的音色。

## 声音目录

把模型和依赖放在项目外。Windows 默认读取 E:/Live2D-Models，其他平台使用 ~/.local/share/daily-voices，也可以在启动服务前设置 DAILY_VOICE_HOME。语音默认走 CPU。在已验证可用的 CUDA 机器上，可以在模型目录的 device.txt 中写入 cuda。清唱渲染单独使用 --device 选择设备。每个语音引擎使用自己的 Python 环境，HTTP 请求只能选择已注册的音色。切换引擎、打断正在生成的台词或空闲两分钟会回收工作进程。IndexTTS2 占用较多内存，空闲 15 秒后回收。

| 本地组件 | Python 环境目录 | 资源目录 | 声线与表达 |
| --- | --- | --- | --- |
| [Qwen3-TTS CustomVoice 1.7B](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice) | qwen | weights/qwen，含 speech_tokenizer | 内置音色，使用情绪、强度和语速提示，按台词段落出声 |
| [Fun-CosyVoice3](https://github.com/FunAudioLLM/CosyVoice) | cosy | CosyVoice（含 Matcha-TTS 子模块）和 weights/cosy | 参考音和指令。GPU 分块输出，CPU 按整段播放 |
| [IndexTTS2](https://github.com/index-tts/index-tts) | indexenv | Index 和 weights/index（含 hf_cache） | 使用参考音和情绪向量。没有等价的语速指令 |

在对应环境里安装上游推理依赖，先将模型权重及所需的辅助文件放在本机。建立 tmp 子目录供临时文件使用。角色服务启动时不下载模型。声线、转写和对话分别配置，保留原有聊天接口即可切换本地配音。

## 本机试音

在项目根目录运行下面的命令。每条命令都会在新的进程里加载一个模型，输出测试录音、耗时和诊断日志。测试通过后重新打开设置即可看到新音色。录音长度和信号电平检查只能确认有声音，仍需试听发音、自然度和语气是否合适。

~~~powershell
$env:DAILY_VOICE_HOME = 'E:\Live2D-Models'
$out = Join-Path $env:DAILY_VOICE_HOME 'audition'
python -B scripts/verify_role.py qwen --out $out --make-reference
python -B scripts/verify_role.py cosy --out $out
python -B scripts/verify_role.py index --out $out
~~~

试听后，前两种声线的同句录音会保存为本机示例，重新打开「朗读与听写」选择角色音色即可播放，不需要重新推理。自定义台词和正式对话只在当轮合成。CPU 合成新台词可能耗时数分钟，建议保留 GPT Live 用于即时对话。

支持 CUDA 的机器可在 qwen 环境安装 [faster-qwen3-tts 0.3.2](https://pypi.org/project/faster-qwen3-tts/0.3.2/)，在试音命令末尾添加 --accelerate 验证同一模型的分块输出。通过后生成 streaming.json。设备切回 CPU 后不会调用 CUDA Graph。

第一条命令会用 Serena 合成固定的短句供后续测试，已有 reference.wav 时不会覆盖。后两种引擎读取模型根目录下的 reference.wav。换用其他声线时只使用获准用于此目的的录音，替换后重新试音。试听文件、模型文件、参考录音均留在项目外，使用及发布时需核对各模型和声音的许可。

## 制作本机清唱示例

[SoulX-Singer](https://github.com/Soul-AILab/SoulX-Singer) 按谱离线合成，[SOFA](https://github.com/qiuqiao/SOFA) 对齐参考录音和清唱。示例采用 [Weckerlin 1870 年版《Frère Jacques》第 85 页](https://fr.wikisource.org/wiki/Fr%C3%A8re_Jacques_(Weckerlin_1870)) 第一声部前 16 小节。F 大调、2/4 拍、每分钟 100 拍，用「啦」代替歌词，保留两处休止。

把 SoulX-Singer 源码放在 SoulX、模型放在 weights/soul/model.pt，推理环境放在 soul。把 SOFA 源码放在 SOFA、普通话模型的 ckpt 放在 SOFA/chinese、对齐环境放在 align。使用上一步生成的固定参考句，不要替换成不同台词。

~~~powershell
$root = $env:DAILY_VOICE_HOME
& "$root\align\Scripts\python.exe" -B scripts/render_round.py --root $root --out "$root\round" --reference "$out\qwen\reference.wav"
~~~

合成结果在 round/round.wav，口型在 round/round.json。打开 **演唱与音乐 → 载入清唱**，点播放即可。也可以直接导入自己有权播放和同步的干声。播放位置控制口型，音量和音高驱动姿势。暂停、跳转、开始通话或切到其他标签页都会更新播放状态。
