# Pi Desktop 模型参数库

[查看模型参数清单](model-catalog.csv) · [查看独立数据分支](https://github.com/0HZAL0/pi-desktop/tree/codex/model-catalog)

当前快照按 2026 年 12 月 16 日的公开资料整理，覆盖 32 家厂商的 258 个模型 ID。计数包含版本快照、兼容别名、预览和部分需要单独授权的型号。模型库负责匹配参数，账号能否调用仍取决于厂商、地区和使用权限。这里没有收录只能用于嵌入、重排、图像生成、视频生成、语音或实时流的 API。

## 如何阅读清单

- 95 条以原厂资料为主，含 7 条有默认字段的记录。官方链接和核对日期随记录保存。
- 163 条采用 [models.dev](https://models.dev/) 中的原厂目录作为补充，其中 19 条使用官方资料覆盖了部分字段。原厂与补充库同 ID 时优先原厂，不使用第三方网关返回的上下文或输出上限。补充数据遵循 [MIT 许可](../desktop/models.dev.LICENSE.txt)。
- 「待核对字段」标记缺少明确数值或无法直接映射为 Pi 档位的项目。共 63 条。只有开关的模型可能使用 None 和 High 表示关闭和开启。请在使用前按具体接口确认。数值为同步对话使用的配置值。部分模型开启思考、关闭思考或启用异步长输出时，上限会变化。
- 「继承」沿用提供商的接口选择。图片支持指图片输入。档位中的 None 表示关闭思考。上下文与最大输出均以 token 计。
- 参数库不会自动改写已保存的模型。需要刷新时在模型编辑页展开「高级参数」，查看「当前规则」并点击「重新自动匹配」。手动修改的字段保留。

## 型号生命周期

[OpenAI 停用公告](https://developers.openai.com/api/docs/deprecations) 中已关闭的 GPT-5、GPT-5 mini、GPT-5 nano、GPT-5 Pro、o3 和 o3-pro 不再从 Pi 内置库自动填入。仍处于停用过渡期的型号可以保留。[Anthropic 型号状态](https://platform.claude.com/docs/en/about-claude/model-deprecations) 与 [模型参数表](https://platform.claude.com/docs/en/about-claude/models/overview) 分别用于核对状态和参数。

[Google 的迁移表](https://ai.google.dev/gemini-api/docs/deprecations) 和 [DeepSeek 的模型说明](https://api-docs.deepseek.com/quick_start/pricing) 中仍可请求的旧 ID 保留原始拼写，参数按实际接收请求的型号填写。[Kimi K2 系列](https://platform.kimi.ai/docs/pricing/chat) 只对符合条件的存量用户开放。

## 更新流程

1. 核对厂商模型页、思考设置和下线公告。在 desktop/catalog.json 的 models 区维护原厂记录，缺少明确依据的字段列入 defaults。新增官方来源时在 desktop/catalog.cjs 登记 ID 规则和官方域名。
2. 使用 [models.dev JSON](https://models.dev/api.json) 的本地快照运行 `node scripts/import-models.cjs 快照路径 YYYYMMDDNN`。版本号使用日期和两位递增序号。脚本只读取指定厂商和型号规则，更新 supplements 区。每次复核脚本中 override 的资料和日期。模型条目按大小写不敏感的完整 ID 去重。
3. 运行 `node scripts/export-models.cjs`，检查清单变化、厂商归并和所有待核对字段，再运行 `npm test`。
4. 独立数据分支仅发布静态数据、清单和许可证。客户端仅下载 catalog.json。在新增识别规则的客户端发布前，旧版可能因无法识别新来源而拒绝更新，继续使用本地快照。
