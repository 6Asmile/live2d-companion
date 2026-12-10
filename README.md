# Live2D-Style AI Auto-Rigging & WebGL2 Viewer (Agent Kit)

[中文说明](#中文说明) | [English](#english)

---

## 中文说明

一套面向 **AI Agent（Antigravity / Claude Code / Cursor / Codex）** 打造的开源 **单图自动拆层绑定 + WebGL2 Live2D 风格实时互动预览器** 工作流套件。

输入任意一张二次元角色立绘，AI Agent 即可自动完成：**2:3 纯黑画布标准化 -> 6~7 张部件底图拆分 -> 梯度互相关 0 像素漂移对齐 -> 13~14 层透明网格自动抠图 -> 实时物理互动预览**。

### 内置 5 位完整演示角色
打开 `viewer/` 即可直接体验以下 5 位已精修绑定的内置角色：
- **GPT小姐**（白龙娘：龙翼、龙尾、长白发、飘逸长裙）
- **大肥鱼**（蓝鲸女仆：鲸耳鳍、鲸尾、女仆围裙）
- **gemini小姐**（星空猫娘：异色瞳、露腰星空装、猫尾、漂浮双星）
- **千问小姐**（蓝发国风：贝雷帽、中式立领礼服、折扇、绣包）
- **claude大小姐**（橘发少女：雏菊发饰、复古高领荷叶长裙、捧书动作）

### 核心特性
- **WebGL2 实时网格变形与二阶弹簧物理**：头发（前发/后发）、衣服（双袖/裙摆/披帛）、胸口独立弹性物理与风力模拟。
- **衣身分离与可脱卸恢复交互**：轻拉衣服仅衣物弹性跟随（身体纹丝不动）；拉出阈值后外衣可脱离身体自由停放，拖回身体附近自动磁吸恢复穿戴。
- **3D 球面锁脸投影 & 颈部枢轴焊接**：大幅转头（`±30°`）五官与前发刘海绝不飞出脸廓，拖拽躯干时头部与脖颈绝不断裂。
- **Agent 原生 Skill + 0 漂移自动配准 CLI**：内置 `.agents/skills/live2d-auto-rig/SKILL.md` 与 `scripts/auto_rig.py`，自动消除 AI 出图自带的水平/垂直漂移、保护原图锐利下颌线稿，并附带 `scripts/inspect_alignment.py` 视觉质检工具。

### 快速预览内置 5 角色（零依赖）

```bash
cd viewer
python -m http.server 8765
# 浏览器打开 http://127.0.0.1:8765
```

### 让你的 AI Agent 自动绑定新角色

1. 安装 Python 图像处理依赖：
```bash
pip install -r requirements.txt
```
2. （可选）如果 Agent 需要调用外部生图 API，参考 `.env.example` 配置环境变量 `IMAGE_API_BASE_URL`、`IMAGE_API_KEY`、`IMAGE_API_MODEL`（或直接使用 Agent 自带的生图工具）。
3. 把你的角色立绘放到项目目录，然后直接对 Agent 说：
> 「请按 `.agents/skills/live2d-auto-rig/SKILL.md` 的流程，把 `my_char.png` 做成可交互角色加入 `viewer/`，做完跑视觉对齐检查并在浏览器打开预览。」

### 目录结构

```text
live2d-agent-kit/
├── .agents/skills/live2d-auto-rig/SKILL.md   # Agent 自动发现的标准技能指南
├── SKILL.md                                  # 根目录 Agent 快速入口
├── scripts/
│   ├── auto_rig.py                           # prep / generate / build 三段式 CLI 引擎
│   └── inspect_alignment.py                  # 原图 vs 成图 vs 眨眼脱衣三联质检图生成器
├── viewer/                                   # 零构建纯前端 WebGL2 互动预览器
│   ├── index.html
│   ├── style.css
│   ├── engine.js
│   ├── characters.js                         # 角色注册表（内置 5 角色）
│   └── assets/<char_id>/layers/*.png         # 最终分层透明贴图
├── requirements.txt
├── .env.example
└── LICENSE (MIT)
```

---

## English

An **Agent-Ready open-source workflow & WebGL2 Live2D-style interactive mesh rig viewer** designed for AI coding agents (Antigravity, Claude Code, Cursor, Codex).

Drop any single anime character illustration into the repo and let your AI Agent automatically handle 2:3 normalization, 6–7 part-plate editing, 0-pixel-drift gradient-correlation alignment, 13–14 RGBA layer extraction, visual QC, and live WebGL2 preview with hair/clothes/chest physics and detachable outer outfits.

### Quick Start
```bash
# 1. Preview the 5 built-in demo characters immediately
cd viewer && python -m http.server 8765

# 2. Install CLI dependencies for rigging new characters
pip install -r requirements.txt
```

See [`.agents/skills/live2d-auto-rig/SKILL.md`](./.agents/skills/live2d-auto-rig/SKILL.md) for the full automated Agent SOP and CLI commands.

## License
MIT License — free for personal and commercial use.
