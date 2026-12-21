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

合成结果在 round/round.wav，口型在 round/round.json。打开 **演唱与音乐 → Frère Jacques**，点播放即可。也可以直接导入自己有权播放和同步的干声。播放位置控制口型，音量和音高驱动姿势。暂停、跳转、开始通话或切到其他标签页都会更新播放状态。

## 填词试唱

在日常页的 **演唱与音乐** 里选《晚风敲窗》，点 **播放** 听四句中文清唱。随时可以拖动进度或关闭歌词。浅金色标出正在唱的字，粉色是已经唱过的部分。展开 **填词试唱**，按每行字数替换歌词，调整速度，再点 **生成清唱**。标点和空格不占音符。只有生成成功后才会替换已载入的音轨，合成过程中可以取消。

**保存干声** 下载 WAV，**保存时间轴** 下载 JSON。要重听时先导入人声，再在 **口型校准** 里选择同一段录音的时间轴。播放已有文件不需要模型。没有保存的试唱结果会随标签页关闭而丢失。

### 在另一台电脑启用

先完成上面的公版清唱配置，保留 round/prompt/reference.wav 和 round/prompt.json。中文歌曲沿用这段合成测试声线，朗读音色不会改变歌声。请在 align 环境安装 pypinyin，用于给改动过的歌词标注读音。soul 环境须支持 PyTorch 的文件映射加载，并装有 accelerate。

~~~powershell
$env:DAILY_VOICE_HOME = 'E:\Live2D-Models'
uv pip install --python "$env:DAILY_VOICE_HOME\align\Scripts\python.exe" pypinyin==0.55.0
python -B scripts/render_song.py
~~~

首次运行会在模型目录下创建 songs/window/song.wav 和 song.json。再次运行请用 --out 指定新的输出目录。没有安装本地模型时，可以将已有的两份成品按上面的名称放入 songs/window，在日常页直接选曲。源码包不含权重和生成录音。

新歌词只会送到本机的日常版服务。试唱使用 CPU，先由 SoulX-Singer 按谱合成，再由 SOFA 标记每个字和音素。生成需要一些时间，这期间本地朗读会等待模型释放或提示繁忙。Pi 可以控制已载入音轨的播放、暂停和停止。勾选 **未载入歌曲时允许 Pi 点唱示例** 后，清空播放器，在文字聊天里说「给我唱首歌」或「请唱《晚风敲窗》」。Pi 只能从本机已就绪的示例中选择，不能读取私人录音、试唱歌词或触发新合成。刷新页面会关闭授权。

### 换一段旋律

下载[示例曲谱](scores/window.json)，或在填词面板点 **导出曲谱**。编辑后用 **导入曲谱** 打开。曲谱为单声部，每个汉字对应一个音符，支持 1 至 16 行，每行 1 至 14 字，总长 1 至 28 秒。

| 字段 | 怎么写 |
| --- | --- |
| title、bpm | 曲名与每分钟的四分音符数，速度为 50 到 160 的整数 |
| lines[].text | 一行汉字，曲谱文件中省略标点 |
| lines[].pinyin | 可选。多音字用带声调数字的拼音手动校正，轻声写 5，如 hang2。编辑一行歌词会重新推断该行读音 |
| lines[].midi | 每个字的 MIDI 音高，范围 45 到 84，中央 C 为 60 |
| lines[].eighths | 每个字持续几个八分音符，范围 1 到 12 |
| lines[].rest | 句末留白，范围 0 到 8 个八分音符 |

也可以执行 `python -B scripts/render_song.py --score my-score.json --out my-take`，将新曲保存在指定的空路径。自动读音和对齐仍可能有偏差，尤其是多音字和连读。导出曲谱修正拼音后再生成即可。
