# Live2D Companion · 日常版

**在浏览器里，和亚丝娜一起度过一段日常。**

[快速开始](#快速开始) · [场景与光影](docs/lighting.md) · [穿搭与动作](docs/daily.md) · [模型与语音](docs/models.md) · [后续设计](docs/roadmap.md) · [开发说明](docs/development.md)

清晨的教室里，阳光从右边的窗户照进来。点「迎接」，亚丝娜先朝你看过来，再抬手挥一挥。想安静待一会儿，切到雨夜书房，试试「倾听」。聊天、换装和调整镜头都在同一个画面里完成。

![晨光教室里，亚丝娜穿月白开衫挥手，左侧可切换无声互动和固定表情](docs/assets/asuna-classroom.jpg)

Live2D Companion 使用本地 WebGL2 渲染。开箱即可试用内置对话和动作，也可以连接 OpenAI 兼容服务，使用自己的模型与声音。

## 快速开始

需要 Python 3.10 或更新版本，以及支持 WebGL2 的浏览器。解压整个项目，Windows 双击 `start-viewer.cmd`，也可以在项目目录运行

```bash
python -B scripts/serve_asuna.py
```

浏览器会打开 [本机日常版](http://127.0.0.1:8937/)。使用时保留服务窗口，结束时按 Ctrl+C。在 macOS 上可使用 `python3` 或 `启动亚丝娜.command`。只看角色、试动作、换装和使用本机示例都不需要模型、Flow 或 Node.js。GPT 在线朗读有一项[可选依赖](docs/models.md#选择声音)。

## 听她回答

0.16 在对话栏左下角的朗读状态增加了入口。点它可修改转写模型、语言、配音模型和音色。选择 GPT 自然配音后，可在本机反复比较 Coral 和 Shimmer 的轻柔试音。声音断续时先试平稳缓冲，画面卡顿时试流畅优先。详见[语音调节](docs/models.md#调整转写和配音)。

Windows 双击 `start-chat.cmd`，或运行 `python -B scripts/serve_asuna.py --chat`，即可打开[日常画室的对话栏](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&focus=0)。点聊天栏底部的 **试听口型**。第一句「嗨，恭喜你呀！」配合挥手，第二句「是什么好消息呀？」换成好奇的表情。这里播放两段随包附带的 AI 合成语音，不会调用模型或打开麦克风。

试着输入「我有个好消息」，看看高亮文字、眉眼、嘴型和手势在什么时刻切换。使用 GPT 配音或本机音频朗读后，点 **重播回复** 可以再听最近一次完整的短回复。需要连麦时看[模型与语音](docs/models.md)。动作同步原理、调试方式和限制见 [0.15 的语音同步](docs/daily-015.md)。

## 试试侧脸和手势

想直接进入截图里的画室，可双击 Windows 的 `start-atelier.cmd`，或运行 `python -B scripts/serve_asuna.py --atelier`。它会打开日常页的月白开衫、半身镜头和动作抽屉。服务已启动时会复用同一端口。

可以直接看[正面左手拢发](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&gesture=braid&hand=left)、[正面右手拢发](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&gesture=braid&hand=right)和[朝右侧望时收手](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&facing=profile-right&gesture=braid&hand=right)。左右以角色本人为准。试着在抬手途中抓住手掌，小幅拖动再松开，或者在身前来回横拖。详细步骤和测试见[手臂与转身](docs/daily-014.md)。

进入[日常画室](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1)，点 **拢发轻语**。她会在说话的停顿间转过头，抬手把侧发拢到耳后，再回望。换一下「角色侧别」可以看另一只手。配音在本机播放，点角色或再次点按钮即可停止。

打开[画室里的右侧脸](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&facing=profile-right)。在「动作 → 日常」里选角色右侧，勾选「保持姿势」，点「拢头发」。依次点「右 55°」「正面」「左侧脸」，观察指尖怎么从耳边转到刘海后。关掉保持姿势，试试「手势 → 敬礼」。在脸颊上按住慢慢横拖，可以自己控制转头速度。

再切到[观星台特写](http://127.0.0.1:8937/?scene=observatory&look=celeste&view=portrait&panel=lighting&focus=1&facing=oblique-left)，看月光在发丝和眼睛上的反射。想了解手势、口型和光照如何协同，可以看 [0.13 设计与复测](docs/daily-013.md)。

## 选一处场景

启动服务后，可以先去[晨光教室](http://127.0.0.1:8937/?look=celeste&scene=classroom&view=bust&panel=faces&focus=1&gesture=welcome)。桌面端点击右上角的场景名即可换景，手机上点 **角色工具 → 光影**。

| [花房里的白银骑士](http://127.0.0.1:8937/?look=knight&scene=conservatory&view=portrait&facing=profile-left&panel=lighting&focus=1) | [画室里的月白开衫](http://127.0.0.1:8937/?look=celeste&scene=atelier&view=bust&panel=lighting&focus=1) | [雨夜书房](http://127.0.0.1:8937/?look=silk&scene=rain_study&view=bust&panel=body&focus=1) |
| --- | --- | --- |
| 从「左侧脸」切到「左 55°」，看远处那只眼睛怎样从鼻梁后露出来。 | 播放[转头颌线](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=portrait&panel=body&focus=1&gesture=turn)，再切到半身，轻触脸颊看她掩笑。 | 点「伸懒腰」或「展开双臂」，观察锁骨、肩带和手臂怎样一起抬起。 |

勾选 **随景调光**，人物会随环境改变受光。想保留喜欢的灯光，直接选一盏灯再换背景。切到 **特写**，可以看清眼睑投下的阴影、随视线移动的眼中高光和转头时的下颌线。

试试让她在[画室里转身侧望](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=full&panel=body&focus=1&gesture=pivot)。她先转动视线，重心移到一侧，另一只脚顺势迈出半步。想换个方向，在 **动作 → 日常** 里切换「角色侧别」再播放。转到一半也可以拖住脸颊，松手后她会接着看过去。

[向左侧望，展开双臂](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&facing=profile-left&gesture=open_arms)。袖窿下方露出一段麻花针织。点一下「正面」，看编发绕过耳侧，衣襟跟着肩膀转回来。

回到[教室的过道](http://127.0.0.1:8937/?scene=classroom&look=celeste&view=full&panel=lighting&focus=1)，在空白处横向拖动，让她经过前排课桌。点 **脚步** 可以单独看脚跟离地和落下时的变化。

## 穿搭和互动

![同一套关节下的琥珀花庭、月下鸢尾、杏仁奶霜、丁香微星、珍珠蔷薇、青瓷玉兰](docs/assets/daily-preview.png)

服务启动后可打开 [晴空运动 · 全身](http://127.0.0.1:8937/?look=sport&view=full)、[珍珠蔷薇 · 衣装](http://127.0.0.1:8937/?look=satin&view=fabric) 或 [青瓷玉兰 · 衣装](http://127.0.0.1:8937/?look=jade&view=fabric)。这些链接只临时试穿一次，刷新恢复先前的搭配。在衣橱手动选择预设或分件才会保存新搭配。

| 位置 | 操作与观察 |
| --- | --- |
| 表情 | 「迎接」「倾听」「安慰」各演一次。选「好奇」或「关切」能保留神态，再选「通常」恢复。无声互动可以随时停下。 |
| 手掌与肩肘 | 在动作里选角色右侧，切换到手部镜头，点加油，再到日常里点拢头发。角色右手在画面左侧。回到全身后拖手腕绕过头顶，肩关节会在活动边界停住。 |
| 膝盖与脚踝 | 点脚步，按 1.45 倍速试换重心、向前迈步、后撤一步。按住鞋子向上拖，再看另一侧的支撑脚。 |
| 衣橱 | 依次选晴空运动、训练服和校准服，打开关节引导。拖动运动短裤一侧的裤脚，观察外层与内衬。点分件搭配，单独选上衣、衣袖、下装、大腿、膝部、小腿和鞋子。 |
| 手感 | 试试自然侧垂、手背向前和掌心向前。轻按脸颊或前臂，调整按压回弹。空白处拖动平移，滚轮缩放，底部回转箭头恢复全身站姿。 |
| 对话 | 在本机示例里输入“整理袖口”“比个心”或“转转脚踝”。使用个人模型时，发送聊天或启用云语音会调用相应的服务。 |

左侧有动作、衣橱、表情、手感、光影和参数。点二级卡片打开详情，用返回或 Esc 逐层退出。手机上先点 **角色工具**。想看更大的画面可以点 **收起对话**。可以直接打开 [沉浸视图](http://127.0.0.1:8937/?focus=1)。

## 分层方式

亚丝娜采用 Live2D 风格的 **2.5D** 绑定。WebGL2 绘制透明图层和可变形网格。脸和发束有局部深度，手脚以三维关节点求解，再按投影缩短和遮挡顺序绘制。正面与侧脸共用可活动的眉眼和口型。浅侧望时双脚留在原地，持续转向一侧时肩、腰和脚步依次跟上。此版本不提供背面漫游或 Cubism 的 `.moc3` 文件。

[分层 PSD](source/asuna_daily/Daily-Layers.psd) 供看层和对位。[透明衣片模板](viewer/assets/asuna/daily/patterns.zip) 供实际导入。日常版默认角色使用全身绑定，其余五个上游示例角色保留原绑定。本版关闭舞蹈入口，排练动作数据和文档仅供旧版对照。日常版压缩包未附舞蹈音轨。3D 样机单独保存。

## 致谢与许可

项目沿用 [6Asmile/live2d-companion](https://github.com/6Asmile/live2d-companion) 的对话和角色工程。角色渲染与拆层工作流基于 [dongpen-max/live2d-agent-kit](https://github.com/dongpen-max/live2d-agent-kit)，部分素材处理沿用 [fanhhh1103/nano-banana-3-live2d-rig](https://github.com/fanhhh1103/nano-banana-3-live2d-rig) 的流程。

月白系列的服装、饰品和五处场景取自 Peng Xiao 的 [Live2D Forge](https://github.com/pengx17/live2d-forge)。清晨教室来自 [Summer Engine 素材库](https://www.summerengine.com/asset-store/vn-background-classroom-morning-51fe8de0)。代码采用 [MIT License](LICENSE)，保留上游署名。角色和美术资源的来源与使用范围见 [素材说明](ASSETS.md)。
