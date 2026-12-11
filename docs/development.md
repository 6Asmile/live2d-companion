# 开发指南

运行预览只需要 Python 标准库。前端为原生 JavaScript 模块，角色引擎使用 WebGL2；没有前端构建步骤。

| 位置 | 职责 |
| --- | --- |
| `viewer/companion.mjs` | 聊天、语音队列、打断、设置 |
| `viewer/conversation-director.mjs` | 情绪映射、状态、动作冷却与待机恢复 |
| `viewer/engine.js` | 网格、表情插值、物理与交互 |
| `scripts/companion_api.py` | 模型适配、配置、回复校验、系统语音与包络 |
| `scripts/serve_asuna.py` | 本机 HTTP 服务与静态资源 |

## 回复协议

模型返回自然语言与语义标记，不直接控制网格或执行代码：

```json
{"segments":[{"text":"太好了，替你开心！","emotion":"happy","gesture":"nod","intensity":0.6}]}
```

支持 `neutral / happy / caring / sad / curious / surprised / shy`，动作限于 `none / nod / tilt`。服务端校验结构、数量、长度和数值；未知动作降为 `none`。普通文本可自动分句，损坏的 JSON 会报告错误。每次最多 6 段，每段 350 字，总计 1800 字。

状态为待机、倾听、思考、说话。语音播放器读取实际 `currentTime` 的包络。动作之间至少间隔 4.5 秒，连续相同动作至少间隔 8 秒。回复结束后，表情逐渐回归通常状态。

新消息、停止、手动动作或切换角色会中止页面队列。浏览器使用 AbortController 和轮次编号丢弃迟到结果；第三方服务可能仍会完成已收到的推理请求。

## 本机接口

`GET /api/config` 返回无密钥配置；`POST /api/config` 保存配置；`POST /api/chat` 接收 `text` 和 `history`；`POST /api/tts` 接收单段 `text` 并返回 WAV、50 Hz 包络与时长。配置和对话接口只接受本机同源请求。

## 检查与贡献

```bash
node --test tests/director.test.mjs
python3 -m unittest discover -s tests -p 'test_*.py' -v
node --check viewer/engine.js
node --check viewer/companion.mjs
```

测试覆盖动作冷却、情绪恢复、中断闭嘴、非法模型数据、上下文传递、接口错误和密钥目的地隔离。浏览器检查另验证真实音频口型、多轮语气变化、连续打断和窄屏。`work/` 用于本机录制与实验，不加入 Git。

欢迎提交专注于一个问题的修改。调整表情或动作时，请在 PR 附前后画面；修改模型或语音接口时，提供不含真实密钥的复现步骤。
