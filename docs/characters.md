# 角色制作

角色配置位于 `viewer/characters.js` 和 `viewer/asuna.js`，定义贴图、网格密度、关键点、镜头和物理默认值。

亚丝娜使用已经对齐的 Flow 图层。`source/asuna_refined/parts/rig_manifest.json` 记录原画布与部件边界。所有部件统一从 1752×2336 缩放到 1024×1365，再放入 1024×1536 画布，顶部补 85 像素。原始 PSD、母图、参考、语音与 27 个部件均保存在 `source/asuna_refined/`。

重建运行素材需要 Pillow 和 NumPy：

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python scripts/import_asuna.py
python scripts/inspect_alignment.py --raw-dir work/asuna/raw --layers-dir viewer/assets/asuna/layers --out-dir work/asuna/qc --face-box 340,180,685,695 --clothed-base
```

检查 `work/asuna/qc/vs_source.png`：母图、通常表情、保留服装的闭眼张嘴状态。随后在浏览器检查转头、颈部与领口、发根、闭眼与开口。

新角色可以使用 `scripts/auto_rig.py` 和 [拆层工作流](../.agents/skills/live2d-auto-rig/SKILL.md)。按角色服装选择身体与物理处理，关键点需要重新测量。

对话表情映射在 `viewer/conversation-director.mjs` 的 `poseFor` 中。眼、眉、红晕和头部姿态分别控制，口型由语音播放器单独驱动。替换角色后可以先调低情绪强度，逐步检查各个表情与动作。
