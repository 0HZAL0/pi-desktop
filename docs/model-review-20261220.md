# 2026 年 12 月 20 日模型复核记录

模型库版本 2026122003。19 个参数条目与 35 个价格条目涉及 47 个不同的模型 ID。完整清单见[模型参数](model-catalog.csv)和[模型价格](model-pricing.csv)。

## 参数复核

5 个型号采用厂商说明，14 个采用 models.dev 对应提供商的固定版本。档位按 Pi 客户端的表示方式列出。High 在仅支持开关的模型上表示开启，固定推理模型不额外发送强度值。

| 模型 ID | 上下文 | 最大输出 | 档位 | 核查资料 | 说明 |
| --- | ---: | ---: | --- | --- | --- |
| chat-latest | 400,000 | 128,000 | medium | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/openai/models/chat-latest.toml) | Responses 接口仅接受 Medium |
| gpt-5.6-cyber | 400,000 | 128,000 | None / low / medium / high / xhigh / max | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/openai/models/gpt-5.6-cyber.toml) | 按对应型号的推理强度列表 |
| gpt-6-cyber | 1,050,000 | 128,000 | low / medium / high / xhigh / max | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/openai/models/gpt-6-cyber.toml) | 按对应型号的推理强度列表 |
| gpt-daybreak-blue-latest | 1,050,000 | 128,000 | None / low / medium / high / xhigh / max | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/openai/models/gpt-daybreak-blue-latest.toml) | 已弃用别名，按最后对应型号的档位 |
| gpt-daybreak-red-latest | 400,000 | 128,000 | None / low / medium / high / xhigh / max | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/openai/models/gpt-daybreak-red-latest.toml) | 已弃用别名，按最后对应型号的档位 |
| ernie-5.5-flash-preview | 1,000,000 | 1,000,000 | None / low / medium / high | [百度模型表](https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en)、[接口说明](https://cloud.baidu.com/doc/qianfan-api/s/wmwbl48n4) | 1M 是最大值，默认 64K |
| ernie-light-dt-1.0 | 1,000,000 | 128,000 | None / low / high / max | [百度模型表](https://intl.cloud.baidu.com/en/doc/qianfan/s/7m95lyy43-intl-en)、[接口说明](https://cloud.baidu.com/doc/qianfan-api/s/wmwbl48n4) | 国际站公布 1M 上下文，保留 128K 输出上限 |
| agnes-2.5-flash | 512,000 | 65,536 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/agnes/models/agnes-2.5-flash.toml) | 仅开关，None 关闭，High 开启 |
| agnes-2.5-pro-alpha | 1,000,000 | 65,536 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/agnes/models/agnes-2.5-pro-alpha.toml) | 仅开关，None 关闭，High 开启 |
| agnes-3.0-flash | 512,000 | 65,536 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/agnes/models/agnes-3.0-flash.toml) | 仅开关，None 关闭，High 开启 |
| glm-4.6v | 131,072 | 32,768 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-4.6v.toml) | 仅开关，None 关闭，High 开启 |
| glm-4.6v-flash | 131,072 | 32,768 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-4.6v-flash.toml) | 仅开关，None 关闭，High 开启 |
| glm-5-turbo | 202,752 | 131,072 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-5-turbo.toml) | 仅开关，None 关闭，High 开启 |
| glm-5v-turbo | 202,752 | 131,072 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-5v-turbo.toml) | 仅开关，None 关闭，High 开启 |
| humain-m3-research-preview | 1,048,576 | 16,384 | None / high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/humain/models/humain-m3-research-preview.toml) | 仅开关，None 关闭，High 开启 |
| kimi-for-coding-highspeed | 262,144 | 32,768 | high | [厂商资料](https://www.kimi.com/code/docs/en/kimi-code/models.html) | 固定开启，High 表示启用，不传强度 |
| kimi-k2.7-code | 262,144 | 262,144 | high | [厂商资料](https://platform.kimi.com/docs/api/chat) | 固定开启，High 表示启用，不传强度 |
| kimi-k2.7-code-highspeed | 262,144 | 262,144 | high | [厂商资料](https://platform.kimi.com/docs/api/chat) | 固定开启，High 表示启用，不传强度 |
| nova-2-pro-v1 | 1,000,000 | 64,000 | high | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/nova/models/nova-2-pro-v1.toml) | 支持推理，未列可调档位，沿用服务端默认值 |

## 价格复核

本轮新增 22 项当前可用估价，6 项来自厂商资料，11 项来自 models.dev，5 项参考 OpenRouter。下表单价为美元每百万文本 Token，分档价格展示第一档。空白表示该项没有可靠单价。价格与参数分别核查，第三方报价不代表网关最终扣款。

| 模型 ID | 输入 | 输出 | 读缓存 | 写缓存 | 来源 | 条件 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Beam-1.0-501B-A23B | 0.125 | 0.4 | 0.015 |  | [OpenRouter](https://openrouter.ai/reflection/beam-1.0-501b-a23b) | 付费托管端点，厂商试用额度另计 |
| Ling-3.0-tiny | 0.021 | 0.063 |  |  | [OpenRouter](https://openrouter.ai/inclusionai/ling-3.0-tiny) | 历史挂牌价，2026-11-30 后该端点无服务，仅作估算 |
| LongCat-2.5 | 0.3 | 1.2 | 0.006 |  | [厂商资料](https://longcat.chat/platform/docs/pricing/longcat-2.5) | 按量计费限时优惠 |
| MiniMax-M3 | 0.3 | 1.2 | 0.06 |  | [厂商资料](https://platform.minimax.io/docs/pricing/overview.md) | 标准服务，按 512K 分档。超过 512,000 输入 Token 切换档位 |
| agnes-2.5-pro-alpha | 0.45 | 0.9 | 0.0038 |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/agnes/models/agnes-2.5-pro-alpha.toml) | 历史 Alpha 报价，当前官网未单列 |
| command-r7b-arabic-02-2025 | 0.0375 | 0.15 |  |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/command-r7b-arabic-02-2025.toml) | Arabic 版本，缓存价格未知 |
| north-mini-code-1-0 | 0 | 0 | 0 | 0 | [厂商资料](https://docs.cohere.com/docs/north-mini-code-1.0) | 试用与生产密钥在限额内免费，专属部署除外 |
| north-mini-code-1.0 | 0 | 0 | 0 | 0 | [厂商资料](https://docs.cohere.com/docs/north-mini-code-1.0) | 试用与生产密钥在限额内免费，专属部署除外 |
| fugu-ultra-20260615 | 5 | 30 | 0.5 |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/sakana/models/fugu-ultra-20260615.toml) | 按 2026-06-15 快照分档，不含编排和工具费用。超过 272,000 输入 Token 切换档位 |
| gemini-flash-latest | 0.75 | 3.75 | 0.075 |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/google/models/gemini-flash-latest.toml) | Google 动态别名，按 gemini-3.8-flash 的快照价格，路由可能改变。调价日 2027-01-01 |
| gemini-flash-lite-latest | 0.3 | 2.5 | 0.03 |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/google/models/gemini-flash-lite-latest.toml) | Google 动态别名，按 gemini-3.5-flash-lite 的快照价格，路由可能改变 |
| gemini-pro-latest | 2 | 12 | 0.2 |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/google/models/gemini-pro-latest.toml) | Google 动态别名，按 gemini-3.1-pro-preview 的快照价格，路由可能改变。超过 200,000 输入 Token 切换档位 |
| glm-5-turbo | 1.2 | 4 | 0.24 | 0 | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-5-turbo.toml) | Z.AI 历史目录价，当前官网未单列 |
| glm-5v-turbo | 1.2 | 4 | 0.24 | 0 | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/zai/models/glm-5v-turbo.toml) | Z.AI 历史目录价，当前官网未单列 |
| gpt-6-luna-healthcare | 0.1 | 0.5 | 0.01 | 0.125 | [厂商资料](https://developers.openai.com/api/docs/pricing.md) | Healthcare 标准档，缓存写入按 30 分钟。超过 272,000 输入 Token 切换档位 |
| gpt-6.1-terra-healthcare | 1 | 5 | 0.05 | 1.25 | [厂商资料](https://developers.openai.com/api/docs/pricing.md) | Healthcare 标准档，缓存写入按 30 分钟。超过 272,000 输入 Token 切换档位 |
| humain-m3-preview | 0.3 | 1.2 |  |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/humain/models/humain-m3-preview.toml) | 按 HUMAIN Node 预览模型目录快照估算 |
| humain-m3-research-preview | 0.3 | 1.2 |  |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/humain/models/humain-m3-research-preview.toml) | 按 HUMAIN Node 预览模型目录快照估算 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 0.1 | 0.25 |  |  | [models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/vultr/models/nemotron-3-nano-omni-30b-a3b-reasoning.toml) | Vultr 付费托管价，不适用于免费试用 |
| nvidia/nemotron-3-ultra-550b-a55b | 0.3 | 1.2 | 0.06 |  | [OpenRouter](https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b) | 付费端点，不含 :free |
| nvidia/nemotron-3.5-lightning-30b-a3b | 0.02 | 0.096 | 0.01 |  | [OpenRouter](https://openrouter.ai/nvidia/nemotron-3.5-lightning) | 30B A3B 对应付费端点，非免费版 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 0.15 | 0.47 | 0.02 |  | [OpenRouter](https://openrouter.ai/nvidia/nemotron-3.5-super-vl) | 120B A12B 对应付费端点，非免费版 |

## 当前不自动估价的 13 项

[Sakana Fugu](https://console.sakana.ai/pricing) 现按实际路由计费。2027 年 1 月 5 日 01:00 UTC 起，输入不足 272,000 时普通输入、输出、缓存读取分别为 5、25、0.25 美元，达到 272,000 时分别为 7、35、0.35 美元。系统已设置生效时间。

其余 12 个型号逐一对照厂商、models.dev 和 [OpenRouter 目录](https://openrouter.ai/api/v1/models)，未找到适用于该 ID 的可靠按量单价。目录中的零值仅供核查。

| 模型 ID | models.dev 记录 | 核查资料 | 保留未知的原因 |
| --- | --- | --- | --- |
| agnes-2.5-flash | 输入、输出均为 0 | [厂商](https://agnes-ai.com/en/docs/pricing)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/agnes/models/agnes-2.5-flash.toml) | 目录记录为零，未确认旧版 Flash 的长期免费条件 |
| c4ai-aya-vision-32b | 无价格字段 | [厂商](https://docs.cohere.com/docs/models)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/c4ai-aya-vision-32b.toml) | 未公布生产单价，不套用 Aya Expanse 的价格 |
| tiny-aya-earth | 无价格字段 | [厂商](https://docs.cohere.com/docs/tiny-aya)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/tiny-aya-earth.toml) | 无公开生产价，试用免费不作按量单价 |
| tiny-aya-fire | 无价格字段 | [厂商](https://docs.cohere.com/docs/tiny-aya)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/tiny-aya-fire.toml) | 无公开生产价，试用免费不作按量单价 |
| tiny-aya-global | 无价格字段 | [厂商](https://docs.cohere.com/docs/tiny-aya)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/tiny-aya-global.toml) | 无公开生产价，试用免费不作按量单价 |
| tiny-aya-water | 无价格字段 | [厂商](https://docs.cohere.com/docs/tiny-aya)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/cohere/models/tiny-aya-water.toml) | 无公开生产价，试用免费不作按量单价 |
| kimi-for-coding | 输入、输出均为 0 | [厂商](https://www.kimi.com/code/)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/kimi-code-plan-global/models/kimi-for-coding.toml) | 订阅额度，目录以零占位，未提供按量价 |
| kimi-for-coding-highspeed | 输入、输出均为 0 | [厂商](https://www.kimi.com/code/)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/kimi-code-plan-global/models/kimi-for-coding-highspeed.toml) | 订阅额度，目录以零占位，未提供按量价 |
| nova-2-pro-v1 | 输入、输出均为 0 | [厂商](https://aws.amazon.com/bedrock/pricing/)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/nova/models/nova-2-pro-v1.toml) | 预览型号，目录记录为零，未核实生产价格 |
| nvidia/nemotron-3.5-bolt-e4b | 输入、输出均为 0 | [厂商](https://build.nvidia.com/nvidia/nemotron-3.5-bolt-e4b)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/nvidia/models/nvidia/nemotron-3.5-bolt-e4b.toml) | 试用端点免费，未公布按量生产价格 |
| poolside/laguna-m.1 | 输入、输出均为 0 | [厂商](https://poolside.ai/blog/introducing-laguna-xs2-m1)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/poolside/models/poolside/laguna-m.1.toml) | 发布时限免，目录零值为占位，当前未确认按量价 |
| sensenova-6.8-flash-lite | 输入、输出均为 0 | [厂商](https://token.sensetime.com/docs/guides/account/model-list)、[models.dev](https://github.com/anomalyco/models.dev/blob/77a04af251306262e8d534afbd0d2287eea04bee/providers/sensenova/models/sensenova-6.8-flash-lite.toml) | 公测期间的零值不代表当前定价，需以 TokenPlan 工作台为准 |
