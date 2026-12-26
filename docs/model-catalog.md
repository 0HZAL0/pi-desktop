# Pi Desktop 模型参数库

[模型参数清单](model-catalog.csv) · [逐型号价格、适用条件与来源](model-pricing.csv) · [本次 19 个参数和 35 个价格条目的复核记录](model-review-20261220.md) · [独立数据分支](https://github.com/0HZAL0/pi-desktop/tree/codex/model-catalog)

当前快照最近更新于 2026 年 12 月 25 日，覆盖 32 家厂商的 261 个模型 ID。计数包含版本快照、兼容别名、预览和部分需要单独授权的型号。模型库负责匹配参数，账号能否调用仍取决于厂商、地区和使用权限。这里没有收录只能用于嵌入、重排、图像生成、视频生成、语音或实时流的 API。

## 如何阅读清单

- 98 条以原厂资料为主，163 条从 [models.dev](https://models.dev/) 原厂目录补充。按字段来源归类，有 93 条使用厂商资料，79 条混合使用厂商资料和 models.dev，89 条使用 models.dev。补充数据遵循 [MIT 许可](../desktop/models.dev.LICENSE.txt)。
- 本次复核的 19 个 ID 已填写参数并记录来源。两款 ERNIE 按[百度国际站型号表](https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en)和[千帆 API](https://cloud.baidu.com/doc/qianfan-api/s/wmwbl48n4)配置，1M 统一记为 1,000,000。默认输出和最大输出不同，实际还受输入占用及具体端点限制。
- 只有开关的模型使用 None 和 High 表示关和开。固定推理模型只提供启用状态。Kimi K2.7 Code 系列不能关闭思考，Nova 2 Pro 仅确认支持推理，未列可调强度。这些模型在自动配置的通用 Chat Completions 接口下不传强度参数。具体映射和证据见清单的思考设置补充来源及档位说明。
- 「继承」沿用提供商的接口选择。图片支持指图片输入。档位中的 None 表示关闭思考。上下文与最大输出均以 token 计。
- 参数库不会自动改写已保存的模型。旧配置明确标为默认规则且保存了手动字段清单时，编辑器会预览新匹配结果，保存模型和提供商后生效。需要刷新时在模型编辑页展开「高级参数」，查看「当前规则」并点击「重新自动匹配」。手动修改的字段保留。

## 如何阅读价格清单

截至 2026 年 12 月 25 日，261 个 ID 中有 237 个付费参考价，11 个按厂商公布的免费条件估算，12 个未核实按量单价，另有 [Fugu](https://console.sakana.ai/pricing) 从 2027 年 1 月 5 日 01:00 UTC 起才启用固定定价。价格库还保留了旧 ID `gpt-5-mini` 的费用规则，未计入清单。

优先使用厂商公开定价。缺少报价时参考 [models.dev 固定版本](https://github.com/anomalyco/models.dev/tree/77a04af251306262e8d534afbd0d2287eea04bee) 的对应服务商条目或 [OpenRouter 的端点报价](https://openrouter.ai/docs/api/api-reference/models/get-models)。第三方价格按核查日记录，模型编辑器和清单都标注来源。别名可能更换目标，历史报价可能已失效，例如 Ling 3.0 Tiny 的 OpenRouter 端点已停止服务。试用、订阅及未报价的零值不自动计为免费。

- 全部按每百万文本 Token 计。第二档、第三档、高峰价和调价后四列均按普通输入、输出、缓存读取、缓存写入的顺序排列。档位按普通输入加缓存读取和写入的总量判断，达到上限仍使用当前档，超过上限才切换。高档标为未知时不沿用低档价格。
- [Amazon Nova Micro、Lite 和 Pro 的缓存计费](https://aws.amazon.com/blogs/aws/reduce-costs-and-latency-with-amazon-bedrock-intelligent-prompt-routing-and-prompt-caching-preview/)按普通输入的 10% 计算读取，写入按普通输入计。阿里云区分[隐式和显式缓存](https://www.alibabacloud.com/help/en/model-studio/context-cache)，无法从用量区分时按清单备注估算。上下文和输出上限也可能因部署区域而异。
- 厂商公开的各区域、套餐、别名和指定托管端点可能有不同的计费条件，详见「适用范围或未核实原因」。没有依据的单价留空，涉及该项用量时费用显示未知。免费端点、活动折扣、图片、工具调用和网关加价请以实际账单为准。
- 手动单价优先，其次按完整 ID 忽略大小写匹配价格。仅允许已知厂商与自家型号对应的单层前缀，如 openai/、anthropic/、google/、models/ 和 z-ai/。只有下文列出的 DeepSeek 系列支持日期版本回退。本地别名和需手动确认的相似名称不参与计价。调价按消息时间生效，只有日期的规则按 UTC 零点切换。已入账的记录保留原币金额。
- 统计可以使用美元或人民币显示。跨币种时请填写每美元折合的人民币或印度卢比数，缺少所需汇率时非零费用显示未知。汇率变更会重新换算历史金额。汇总有缺项时仅显示已知费用下限和缺失条数。

## 2026 年 12 月 25 日增量核查

- [Gemini Helium](https://ai.google.dev/gemini-api/docs/models/gemini-helium) 的官方 ID 是 `gemini-helium`。网关写法 `gemini-4-helium` 在 Pi 中按该型号估算，保留原请求 ID。[标准付费单价](https://ai.google.dev/gemini-api/docs/pricing#gemini-helium)每百万 Token 输入 1.50 美元、输出 7.50 美元、缓存读取 0.075 美元。共享窗口为 1,048,576，默认每次输出预算 65,536。Pi 现有档位使用 Low、Medium、High、XHigh。
- [DeepSeek R1 模型卡](https://huggingface.co/deepseek-ai/DeepSeek-R1)标注 128K 上下文。输出预算和思考设置保留待核对标记。`deepseek-ai/DeepSeek-R1` 及 `deepseek-r1` 采用[发布时历史价](https://api-docs.deepseek.com/news/news250120)作参考，不推断当前托管渠道价格，也不映射到后续版本的 deepseek-reasoner。
- DeepSeek V4.1 Flash 的短 ID 和有效日期版本使用同一套参数与峰谷计价规则。`-fast`、`-free` 仅复用参数，不从名称推断费用。已有单独报价或手动价优先。

## Flash 模型的费用估算

下表为每百万 Token 的美元单价。GLM 核对于 2026 年 12 月 20 日，DeepSeek 复核于 2026 年 12 月 23 日。

| 模型 ID | 时段 | 普通输入 | 缓存读取 | 输出 |
| --- | --- | ---: | ---: | ---: |
| [glm-5.3-flash](https://docs.z.ai/guides/overview/pricing) | 全天 | 0.15 | 0.03 | 0.50 |
| [deepseek-flash / DeepSeek V4.1 Flash](https://api-docs.deepseek.com/quick_start/pricing/) | 空闲 | 0.15 | 0.003 | 0.60 |
| 同上 | 高峰 | 0.30 | 0.006 | 1.20 |

[官方更新日志](https://api-docs.deepseek.com/zh-cn/updates/)确认 V4.1 Flash 从 1017 升级至 1214 时维持原价。`deepseek-v4.1-flash` 和该系列的 `-MMDD` 版本共用 `deepseek-flash` 价格。`deepseek-ai/DeepSeek-V4.1-Flash`、`deepseek-flash`、`deepseek-v4-flash` 和 `deepseek-v4-pro` 的日期版本各自沿用对应基础 ID 的价格。月日须有效，同系列新日期沿用该系列价格估算，单独发布的完整 ID 价格优先。保留发送、存档和统计分组的原始模型名。

历史记录里原先未识别的上述型号，若费用为空且计量齐全，读取时按原请求时间估算，保留数据库原值。已记录的金额（含 0）保持不变。当前手动价优先。使用不支持的服务档位或手动价格不全的新记录会保留缺价原因，避免再次读取时套用标准价。

[人民币官方报价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)中，Flash 空闲时段普通输入、缓存读取和输出每百万 Token 分别为 1、0.02、4 元，高峰分别为 2、0.04、8 元。客户端自动计价使用上表美元价，人民币显示沿用设置中的换算汇率。如需直接按人民币合同价估算，可在模型编辑页填写人民币手动单价。

DeepSeek 按消息时间估算。北京时间周一至周五 09:00–12:00、14:00–18:00 为高峰，周末和中国节假日全天按空闲价。内置[2026 年](https://www.beijing.gov.cn/cs/gncs/zcwj/202603/t20260327_4568275.html)和[2027 年](https://chinajob.mohrss.gov.cn/h5/c/2026-11-09/635850.shtml)放假安排，其他年份只按星期和时段判断。

未核实的缓存写入单价留空。网关加价、折扣和图片等特殊计费请以服务商账单为准。如需改用渠道价格，在模型编辑页打开「高级参数 → 模型价格」填写单价。切换人民币显示时需填写换算汇率。

## 型号生命周期

[OpenAI 停用公告](https://developers.openai.com/api/docs/deprecations) 中已关闭的 GPT-5、GPT-5 mini、GPT-5 nano、GPT-5 Pro、o3 和 o3-pro 不再从 Pi 内置库自动填入。仍处于停用过渡期的型号可以保留。[Anthropic 型号状态](https://platform.claude.com/docs/en/about-claude/model-deprecations) 与 [模型参数表](https://platform.claude.com/docs/en/about-claude/models/overview) 分别用于核对状态和参数。

[Google 的迁移表](https://ai.google.dev/gemini-api/docs/deprecations) 和 [DeepSeek 的模型说明](https://api-docs.deepseek.com/quick_start/pricing) 中仍可请求的旧 ID 保留原始拼写，参数按实际接收请求的型号填写。[Kimi K2 系列](https://platform.kimi.ai/docs/pricing/chat) 只对符合条件的存量用户开放。

## 更新流程

1. 核对厂商模型页、思考设置和下线公告。在 desktop/catalog.json 的 models 区维护原厂记录，缺少明确依据的字段列入 defaults。新增官方来源时在 desktop/catalog.cjs 登记 ID 规则和官方域名。
2. 使用 [models.dev JSON](https://models.dev/api.json) 的本地快照运行 `node scripts/import-models.cjs 快照路径 YYYYMMDDNN`。版本号使用日期和两位递增序号。脚本只读取指定厂商和型号规则，更新 supplements 区。每次复核脚本中 override 的资料和日期。模型条目按大小写不敏感的完整 ID 去重。
3. 按核查来源更新 `desktop/official-prices.json` 和 `desktop/price-gaps.json`。运行 `node scripts/export-models.cjs`，检查两份清单变化、厂商归并和所有待核对字段，再运行 `npm run test:all`。
4. 独立数据分支仅发布静态数据、清单和许可证。客户端仅下载 catalog.json。在新增识别规则的客户端发布前，旧版可能因无法识别新来源而拒绝更新，继续使用本地快照。
