# 连接模型

启动服务后，在网页点击 **连接模型**。填写并保存设置，再发送一条消息即可。接口返回错误时会直接显示错误，不会用预设回复冒充模型回答。

| 服务 | 对话来源 | 接口地址 | 模型名称 |
| --- | --- | --- | --- |
| OpenAI | OpenAI 兼容接口 | `https://api.openai.com/v1` | 账号可使用的模型 |
| DeepSeek | OpenAI 兼容接口 | `https://api.deepseek.com` | 服务当前提供的模型 |
| 其他兼容服务 | OpenAI 兼容接口 | 服务提供的 Base URL，通常以 `/v1` 结尾 | 服务提供的模型标识 |
| Ollama | 本机 Ollama | `http://127.0.0.1:11434/v1` | 已安装的模型标识 |
| Gemini API | Google Gemini API | 自动使用官方地址 | API 实际提供的模型标识 |

地址填写到 API 根路径，不要再追加 `/chat/completions`。DeepSeek 地址参考 [首次调用说明](https://api-docs.deepseek.com/)，OpenAI 参数参考 [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)。模型名称和使用额度以提供商账号为准。

配置保存于 `.local/config.json`，文件权限设为仅当前用户读写。网页只能读取是否已保存密钥，无法读取密钥正文。留空可保留同一接口的已有密钥；更换提供商或地址时，不会将原密钥沿用到新地址。勾选删除可清除已保存密钥。

当前会话最多发送最近 12 条消息作为上下文。聊天记录留在页面内存，刷新或清空后不再保留。模型调用会向所选服务发送用户消息、这些上下文和角色系统提示词。

没有设置模型时使用示例模式，界面会标明“非 AI 回复”。模型请求失败会显示错误，可以修改设置后重试。

系统语音在 macOS 使用 Tingting / Samantha，按中英文自动选择。无法调用系统语音时回退到浏览器语音；浏览器模式的口型是音节估算，精度取决于浏览器语音事件。关闭声音可仅保留文字与角色反应。
