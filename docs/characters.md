# 角色制作

亚丝娜沿用 `rigVersion: 2` 头部坐标，另挂 `bodyRig.version: 1`。全身分层源文件、导入工具和手脚锚点见[全身排练](stage.md)。其余角色使用各自原有的配置。

角色配置位于 `viewer/characters.js` 和 `viewer/asuna.js`，定义贴图、网格密度、关键点、镜头和物理默认值。

亚丝娜使用已经对齐的 Flow 图层。`source/asuna_refined/parts/rig_manifest.json` 记录原画布与部件边界。所有部件统一从 1752×2336 缩放到 1024×1365，再放入 1024×1536 画布，顶部补 85 像素。原始 PSD、母图、参考、语音与 27 个部件均保存在 `source/asuna_refined/`。

重建运行素材需要 Pillow 和 NumPy。下方为 Bash 命令。Windows 上可用 `python -m venv .venv` 创建环境，执行 `.\.venv\Scripts\Activate.ps1` 后从安装依赖开始。

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python scripts/import_asuna.py
python scripts/inspect_alignment.py --raw-dir work/asuna/raw --layers-dir viewer/assets/asuna/layers --out-dir work/asuna/qc --face-box 340,180,685,695 --clothed-base
```

检查 `work/asuna/qc/vs_source.png`：母图、通常表情、保留服装的闭眼张嘴状态。随后在浏览器检查转头、颈部与领口、发根、闭眼与开口。

新角色可以使用 `scripts/auto_rig.py` 和 [拆层工作流](../.agents/skills/live2d-auto-rig/SKILL.md)。按角色服装选择身体与物理处理，关键点需要重新测量。

对话表情映射在 `viewer/conversation-director.mjs` 的 `poseFor` 中。眼、眉、红晕和头部姿态分别控制，口型由语音播放器单独驱动。替换角色后可以先调低情绪强度，逐步检查各个表情与动作。默认角色的嘴形坐标、下巴幅度、时序标注和录音替换流程见[口型、连续触碰与近景验收](detail-validation.md)。

## 第二版绑定

- 修改 `scripts/import_asuna.py` 中的 `landmarks()` 和 `headRig`，再运行导入脚本。脚本生成 `viewer/asuna.js`、`assets/asuna/layers/v2` 下的裁切贴图与布局、`work/asuna` 下的静态质检图与散列。避免手改生成文件。原 PSD、母图与源部件保持不变。
- 27 个源部件分别生成 27 张 PNG，加程序化红晕共 28 层。躯干、左右手臂、左右红金肩饰为五个独立网格。绘制时用原画布上的 bbox 建网格，在片元着色器将采样位置换算为纹理局部 UV。所有边界包含透明余量。可传 `--viewer-dir work/full --work-dir work/full-qc --full-canvas` 生成未裁切版对比。
- 眼角、鼻尖、嘴角和颈口坐标按 1752 × 2336 源图填写。独立标定 `headRig.left` 和 `right` 中的 cheek、chin、eye，分别微调脸颊轮廓、下巴和眼角的透视。先校正正面，再看横转 ±22，最后用 ±30 和俯仰组合检查。保留原画左右差异。
- 颈部原件上端只覆盖正面下巴下方。导入时延展原图内部的连续色带形成隐藏区域。颈部上端取头部投影的一部分，沿颈长逐渐过渡到刚性衣领。后发分为左中右，刘海与两侧发束在接缝处共享曲面，发梢才有明显的独立弹簧位移。
- 眼白同时规定虹膜活动边界。模板位不足时读取原先保留的 05、06 两张整眼贴图。闭眼线和开眼图层各自有可见区间。缺少独立上眼皮皮肤时，用眼白开口和睫毛的运动模拟遮盖。鼻部仍画在脸底上，由局部深度控制。
- 新角色可继续使用原配置。高级绑定依赖完整的关键点、图层顺序、`rigVersion: 2` 及 `headRig`。没有这些数据的角色继续使用原有曲面。需要恢复原始示例时，可从基线版本取回旧 `viewer/asuna.js` 配置，与保留的原始全画布贴图配套。

具体角度范围、质量标准和调试入口见 [绑定与验收](rig-validation.md)。
