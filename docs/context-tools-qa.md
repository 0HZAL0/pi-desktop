# Pi Desktop 工具结果可逆清理与回读 · C 批次

2026-12-21 · Windows x64 本地源码 · Pi Desktop 2.0.2 加工作区变更 · Pi SDK 1.10.0

本次覆盖[改造计划](context-management-plan.md)中的 T01 和 T14。桌面专项使用随项目安装的 CLI、真实桌面扩展、隔离会话、本机回环服务和合成文件。模型响应由本机脚本提供，未调用在线模型。

## 启用范围

开发版启动前设置 `PI_CONTEXT_CLEAN=1` 启用清理。默认关闭，打包版忽略该环境变量。可另设 `PI_CONTEXT_OBSERVE=1` 查看预算事件，开关不写入用户设置。观察本身不修改历史。

| 场景 | 当前行为 |
| --- | --- |
| 查阅、编程使用缩小窗口的默认策略，或选择达到阈值时压缩 | 开关开启后，工具组完成时可清理，旧历史导致发送前超限时可尝试临时缩短结果 |
| 用户关闭自动压缩、选择达到时询问、使用完整窗口的默认策略 | 不自动写入清理记录。询问与用户同意后的统一流程留给 D |
| 普通聊天、工作流、并行对比 | 不开启回读工具，不写清理记录 |
| 关闭开发开关后重新打开已清理的项目会话 | 保留原始历史展示和同会话回读能力。已有编辑仍然生效 |

## 工作过程

1. [主进程](../desktop/main.cjs)限定工具注册范围。扩展按当前模式、策略和工具集决定是否激活 `desktop_context_read`，把工具定义计入输入预算。
2. [运行时](../desktop/context-runtime.mjs)在 `turn_end` 核对当前会话、模型、取消信号、叶节点及工具调用和结果条目。存在缺失或重复配对时放弃本次编辑。只估算排队消息，由 SDK 按原有顺序消费。
3. [工具结果处理](../desktop/context-tools.cjs)筛选已完成的 `read`、`grep`、`find`、`ls` 和 `bash` 文本。失败、图片、未知结构、写入、已编辑的结果不重复处理。优先处理大结果，也检查多个结果合计占用。路径、范围、命令退出状态、首尾片段及匹配到的凭据和错误保留在 2,000 字符内。每份历史结果单独引用。
4. 预计输入达到输入容量的 70% 或更早触及策略干预点时，重新估算替换后的上下文。仅当实际估算缩小且可以容纳时返回 SDK 的 `context_edit` 草稿，保留调用 ID 和结果次序。SDK 沿原调用链继续，传输前仍校验最终请求体。
5. 小窗口重开时，如果发送前只有历史过多，可先按当前分支生成临时替换。附加文件预览不激活替换。实际发送前校验运行 ID 和原叶节点，成功完成模型步骤后才提交编辑。失败或中止不写入临时编辑。无法释放足够空间时沿用原有拦截。
6. 对已主动发起的桌面压缩，未清理的长结果也在摘要序列化之前提取证据。节选只影响摘要输入，原始消息不改动。工具文本始终作为数据，不代表授权或正式验收。

## 回读和显示

回读仅接受 `ref`、`offset` 和 `limit`。偏移从 0 开始，以 UTF-16 代码单元计算。默认请求 1,200，最大 4,096。每页还受剩余空间和输入容量 10% 的限制，返回下一偏移量。同一轮不会反复展开同一引用的相同起点。

引用绑定会话、原始条目、调用 ID、工具、参数和内容版本。每次回读都从当前分支查找对应的完整工具组和有效编辑，再核对当前模式与工具权限。历史命令输出还要求编程模式允许命令。回读不访问任意路径、不读取其他进程、不重跑命令。只保证能恢复 Pi 实际收到的文本，SDK 在更早阶段省略的内容无法从记录中补回。当前文件可能已有变化。

[界面历史](../desktop/usage.cjs)按调用 ID、工具名和时间匹配原始工具结果，未落盘的消息保留实时内容。展示仍经过脱敏和 6,000 字符限制。复制分支或导入后如果会话标识改变，旧引用不能跨会话使用。后续在 E 验证备份和恢复兼容性。

## 验收证据

| 场景 | 实际检查 |
| --- | --- |
| T01 · 32K，输出预留 8,192 | 同一轮发出两次大文件读取和一次失败读取。关闭清理时，下一次请求在 HTTP 前被拦截。开启后成功完成，只发送工作请求和续接请求各一次，零摘要。三条工具结果均与原调用配对，失败信息保留 |
| T14 · 界面和重启 | 旧版仅有编辑时显示短引用，修复后能看到原始记录。重启 CLI 后修改源文件，关闭新增清理，仍能按旧引用读到历史片段 |
| T14 · 摘要序列化 | 同时检查已编辑和未编辑的两份工具结果。后者原先丢失了 2,000 字符以后的凭据。修复后真实摘要请求包含开头信息、两份后段凭据和末尾错误 |
| 冷启动 | 32K 窗口积累历史后使用 8K 重开。先模拟 HTTP 400，未提交编辑。再发送成功，临时结果只写入一次，原始长文本仍在 |
| 会话与权限 | 新会话拒绝旧引用。隔离的编程项目只执行一次 `cat task.log`，修改文件后仍回读到原始输出。切换只读权限后，同一命令结果回读被拒绝 |

本次 32K 回放在工具结束边界估算输入为 29,950 Token。清理后同口径为 16,252，减少 13,698。最终序列化请求估算为 16,369，低于 24,576 的输入硬上限。数字包含回读工具声明，来自本机固定样例，不能推算其他任务的节省比例和账单。手动摘要和主动回读都在 T01 完成后另行测试。

证据提取依赖关键字和首尾位置，不能保证识别任意业务凭据。模型需要完整原文时应按引用回读。当前没有开启任务中自动生成历史摘要。自动切点、用户要求保护、任务状态、连续多次压缩和计费归属仍按 D、E 计划执行。

测试入口包括[工具结果单测](../desktop/context-tools.test.cjs)、[桌面工具结果专项](../scripts/test-context-tools-ui.cjs)及[原有边界回归](../scripts/test-context-boundary-ui.cjs)。实际桌面工具覆盖查阅模式的 `read` 与编程模式的 `bash`，`grep`、`find`、`ls` 的清理通过合成消息验证。未接入真实供应商或测试 ARM64 真机。

## 本地复测

在仓库根目录运行。专项脚本自己控制测试开关，回归时无需修改用户偏好。

~~~powershell
node --test desktop/context-tools.test.cjs desktop/context-budget.test.cjs desktop/context-window.test.cjs desktop/usage.test.cjs desktop/reliability.test.cjs desktop/attachments.test.cjs
& .\node_modules\.bin\electron.cmd .\scripts\test-context-tools-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
& .\node_modules\.bin\electron.cmd .\scripts\test-context-boundary-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
& .\node_modules\.bin\electron.cmd .\scripts\test-context-budget-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
node scripts/test-context-rpc.cjs
npm run test:all
~~~
