# Pi Desktop 上下文预算与发送预检 · B 批次

2026-12-21 · Windows x64 本地源码 · Pi Desktop 2.0.2（`b547ffd` 加工作区变更）· Pi SDK 1.10.0

本次覆盖[改造计划](context-management-plan.md)中 T03、T04、T07、T13 的预算和预检分支。桌面测试使用隔离的临时资料、本机模拟服务和随项目安装的 Pi CLI。测试中的 Token 数来自固定输入、模拟服务或本地估算，不能推算真实账单。

## 已接入的行为

- [预算模块](../desktop/context-budget.cjs)将请求测量、预检和最终输出限制分开。附件预览发送与主进程发送使用相同判断。新输入连同必要提示词超限时提示缩短内容，历史占用过多时提示压缩历史或调大窗口。两种情况都保留超限拦截。
- [主进程](../desktop/main.cjs)按运行传递策略、模型和当前分支位置。[扩展](../desktop/provider-extension.mjs)在用量未知、模型变化或备用切换时按有效消息重新估算。历史用量与是否已切换备用模型分别记录。备用预检先排除已入库的本次输入，再计入一次。模型请求中继续过滤本地重试标记。
- 已绑定的预检下界只适用于同一模型、同一会话中从原叶节点追加的上下文。发生压缩、历史编辑或切换分支时，最终请求按新载荷测量。SDK 尚未报告可靠用量时，界面继续显示等待更新。
- 缩窗压缩沿用 SDK 的切点。先计算系统提示、工具声明、工作参数、摘要封装与保留区的估算开销，扣除工作输出预留和估算余量。摘要总输出上限暂取剩余空间、模型最大输出、窗口四分之一和 4,096 中的最小值。SDK 同时摘要历史和轮次前缀时，两次请求各分一半，分别校验实际载荷。摘要不沿用工作请求下界、停止串或正文输出参数。合并结果后再估算一次工作上下文，装不下就取消写入。
- 完整窗口的 SDK 原生压缩路径维持原样。现有手动压缩和轮末检查仍可按用户设置执行。B 不主动生成新切点，不在执行中调用手动压缩，不新增自动重试或工具回读。

## 观察模式

开发版启动前设置 `PI_CONTEXT_OBSERVE=1`。在主进程使用 Node 的 `diagnostics_channel` 订阅 `pi.context.budget`。示例见[桌面专项](../scripts/test-context-budget-ui.cjs)。正式打包版忽略该开关。测试开关和观测结果不写入用户配置、聊天或备份。

[策略函数](../desktop/context-policy.cjs)区分可发送、固定内容超限、历史过多、用量未知。事件包含阶段、输入估算、容量、余量、触发点、动作建议和原因，不含消息、路径、模型 ID 或请求头。工具组完成后只估算下一步，排队消息仍由 SDK 消费。观察建议不会批准发送、改写历史或发起摘要。

32,768 的窗口预留 8,192 后可用于输入的上限为 24,576。按 3% 预警余量计算，80% 策略此时会在 23,839 建议介入。最终发送仍使用原来的硬上限。余量最多为 2,048，后续需用真实协议数据校准。

## 复现和断言

| 编号 | 输入及验证方式 | 核对结果 |
| --- | --- | --- |
| T03 | 32K、8K、4K 固定字节载荷，另测 3,072 的模型上限、四种协议的输出字段、图片与思考预算 | 恰好容纳时通过，多一个估算 Token 时拒绝。短会话找不到切点时不发摘要请求。 |
| T04 | 8K 积累 4,020 模拟用量后改成 4K，分别附加 80 和 8,500 字符文件，并用相同附件布局模拟编辑重发 | 小附件由历史导致超限，大附件自身超限。草稿、文件和原始记录保留。观察开关两组各发送两次正常请求，消息与输出上限一致。 |
| T07 | 主模型先成功再失败，目标模型设成 4K。另测两个模型都失败、部分输出后断流、只读工具后失败 | 修改前主模型两次请求后直接结束。修复后增加一次预期的备用请求，用户内容只有一份。两个模型都失败时不继续切换。已输出或已执行工具时不切换。断流专项关闭测试资料的 SDK 原生重试，以隔离桌面行为。 |
| T13 | 16,384 窗口、摘要输入 12,778、输出 4,096。另测候选保留区过大、过长响应和缩窗压缩 | 复现 490 的缺口，候选函数跳过两个不可用切点。桌面 4K 超限摘要零 HTTP 请求，模拟服务超长返回不落检查点。工作上限 64 与停止串不污染摘要，压缩后可继续发送。 |

原版和本地改造版在[策略专项](../scripts/test-window-policy.cjs)的同一输入下均发出 6 次请求，旧断言预期 5 次。实测第 5、6 次分别生成历史摘要和轮次前缀摘要。现分别核对两种请求的模板及唯一的压缩记录，另核对默认缩窗下一次压缩后的累计记录数。

## 本次回归

| 项目 | 结果 |
| --- | --- |
| 预算、窗口、用量、可靠性、附件单测 | 51 项通过，已包含在全量单测中 |
| `npm run test:all` | 177 项单测通过，0 失败，0 跳过。常规桌面 25 组通过 |
| B 批次 Electron 预算专项 | 9 组通过。备用窗口不足时未切换模型、未写入重试标记。开关两组均只执行一次只读工具 |
| A 批次回归 | 本地 RPC 11 组、Electron 边界 2 组通过 |
| 窗口与策略 | 窗口完整专项 16 组通过。后续调整无切点提示和摘要估算后，快速回归 6 组、策略专项 10 组通过 |

每个脚本按自身断言统计，各组有重叠。边界实验仍观察到只有 `context_edit` 时界面显示引用，以及摘要账本的模型归属为“未知”。前者在 C 处理，后者在 D 写入模型信息并由 E 核对账本。

## 本地复测

在项目根目录执行以下命令。超限、模拟失败和无切点场景会产生预期错误日志，请同时核对断言和退出码。

~~~powershell
node --test desktop/context-budget.test.cjs desktop/context-window.test.cjs desktop/usage.test.cjs desktop/reliability.test.cjs desktop/attachments.test.cjs
& .\node_modules\.bin\electron.cmd .\scripts\test-context-budget-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
node scripts/test-context-rpc.cjs
& .\node_modules\.bin\electron.cmd .\scripts\test-context-boundary-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
& .\node_modules\.bin\electron.cmd .\scripts\test-window.cjs --smoke
$env:PI_POLICY_CHECK='1'
try {
  & .\node_modules\.bin\electron.cmd .\scripts\test-window.cjs --smoke
} finally {
  Remove-Item Env:PI_POLICY_CHECK -ErrorAction SilentlyContinue
}
npm run test:all
~~~

OpenAI Chat 使用本机 HTTP 回环。Responses、Anthropic 和 Google 覆盖请求体单测。未验证真实服务分词、价格、ARM64 真机或安装包。候选选择用固定载荷回放。C、D 仍需验证可逆工具清理、自动选择完整工具组、净释放量和单任务多次自动续接。
