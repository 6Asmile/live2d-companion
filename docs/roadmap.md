# 亚丝娜的下一步

在同一个画室里，先看[特写里的连续转头](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=portrait&panel=body&focus=1&gesture=turn)，再看[半身展开双臂](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=bust&panel=body&focus=1&facing=profile-left&gesture=open_arms)和[全身转身侧望](http://127.0.0.1:8937/?scene=atelier&look=celeste&view=full&panel=body&focus=1&gesture=pivot)。留意她朝窗边看去时，视线、肩膀和脚步是怎样接上来的。

## 从侧望到转身

![画室中，白银骑士向右转身、月白开衫向左展开双臂、编发与花簪随侧脸转动](assets/asuna-turn.jpg)

**特写** 发顶和鬓角分别对齐到四张[双向侧脸原画](../source/asuna_refined/profiles/)。[0.14](daily-014.md) 调整了 45° 至 52° 之间的发缝位置、发尖高度和反光交接。特别慢地拖动时，两张原画的分束形状仍有差别。下一步可从[同一张母图](../source/asuna_refined/source/P00_master.jpg)补一张过渡刘海，保留独立的眼睑和口型。

**半身** 月白开衫沿用[左右针织侧片](../source/asuna_daily/flow/cardigan.jpg)。现在胸廓最多跟到约 52°，近侧肩胛带动衣片和后发，远侧手指能被刘海遮住。若要继续增加角度，还需要带有后领、衣背和肩后褶皱的新视图，并给远臂补充背向手型。

**全身** 转身前先换重心，落地后肩膀放松，空闲侧的膝盖微屈。下一步让她在刚迈步时听见另一边的声音，先看过去，等摆动脚着地再决定下一步往哪走。支撑脚要留在原处。

## 三个可以直接在现有场景里做的动作

### 晨光教室 · 回头打招呼

从过道迈半步，先停脚，再朝声源转头。手举到肩侧时笑一下，放手以后视线短暂停留。已有的迈步、转向和挥手可以接成一段，第一轮不需要新衣片。角色走到课桌旁时沿用桌沿遮挡。

### 雨夜书房 · 桌边阅读

先做站姿低头看书、抬眼倾听、翻一页后继续阅读。书与手指需要前后两层，书页的转动围绕书脊。坐姿要另备骨盆、裙摆、屈膝和椅面接触图层。若只缩短站姿的腿，腰带和裙褶会一起变形。

### 观星台 · 望向窗外

眼睛先找到窗外的亮点，头部稍晚抬起，肩膀最后放松。窗边的冷光落到发梢，耳坠慢半拍停下。可给灯具独立开关，人物高光和地面阴影跟着灯的位置变化。交互照明和前后景的设计参考 [EvoLink 案例库](https://github.com/EvoLinkAI/Awesome-Nano-Banana-3-usecases-library)。

## 最后接入实时输入

先用已有的「迎接」「倾听」「安慰」验证中途打断。鼠标或手指接管时只让出正在操纵的关节，松开后平滑恢复。若需要真人驱动，参考 [Live2D Forge](https://github.com/pengx17/live2d-forge) 的可选摄像头追踪，先映射视线、眨眼、头部俯仰与转向。摄像头默认关闭。

日常版已接入可选的 Pi Agent。文字与确认后的转写共用最近六轮上下文，实时通话可委托场景操作。文本、情绪和动作意图交给现有 [ConversationDirector](../viewer/conversation-director.mjs)。眨眼、停顿、嘴型、关节限度和中断继续由本地舞台处理。
