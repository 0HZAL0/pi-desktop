# Pi Desktop · 开发与验收记录

## 2026-12-25 · 命令显示与浏览器任务复核 · 本地源码

- [实时工具栏](../desktop/tool-activity.js)默认收起命令，计时旁的箭头与已执行命令共用样式，切换命令时重新收起。授权预览和执行记录仍可核对。[工具专项](../scripts/test-tool-activity.cjs)覆盖多行命令、展开收起、授权和重开。
- [浏览器操作](../desktop/browser/actions.cjs)在点击等待成功后仍检查回执或导航，缺少证据时标为不确定。[任务调度](../desktop/browser/jobs.cjs)允许重复观察后的人工接管，取消时清理关联标签的运行和提醒状态。[浏览器专项](../scripts/test-browser-workflows.cjs)覆盖两页接管和取消。
- [阶段汇报验收](../scripts/work-progress-check.cjs)分别核对渲染文字和原始消息，本地覆盖加粗、列表、链接与行内代码。单测 467 项及桌面回归 27 组通过。DeepSeek 首轮编程模式读完五份记录却未发阶段消息，补充首次确认部分结果时汇报的提示后复测。分析、编程各输出 4 条阶段消息，简单问答无阶段消息。最终复测 13 次请求，汇报次数仍由模型决定。

## 2026-12-25 · 工具任务的阶段汇报 · 本地源码

- 目标为多步任务在工作中用一两句话交代阶段结果，随后继续调用工具。普通聊天、项目分析和编程共用[汇报规则](../desktop/work-progress.cjs)，保留助手和模式提示词。简单问答、静默和指定输出格式按提示跳过，自动任务与网页结果汇总不注入。阶段正文沿用原有流式显示、工具分组和历史折叠。
- [扩展](../desktop/provider-extension.mjs)在有工具结果且连续 60 秒无正文，或满 20 秒且累计 8 次工具调用或连续 3 次错误时，随下一次请求临时提醒一次。发出提醒后重新计数。没有额外模型请求，工具阻塞期间不会定时生成文字。模型决定阶段划分和措辞，100 字为提示目标。
- 本地 `npm run test:all` 通过 466 项单测和 27 组桌面检查。[慢速回环](../scripts/test-work-progress.cjs)用 `electron scripts/test-work-progress.cjs --smoke` 验证第 8 次读取后出现一次提醒，第 9 次读取后消失，历史仅一条用户消息，工具按正文分为两组。
- [真实联测](../scripts/test-work-progress-live.cjs)使用已配置的网关和 `deepseek-v4.1-flash`，仅暴露 read 工具。运行 `electron scripts/test-work-progress-live.cjs --smoke --scratch --live` 会产生费用。首次分析模式完成 5 次读取后回看断言失败，调整脚本显式重开对应项目并展开工作过程。完整复测 13 次请求，分析与编程分别用时 9.7 和 8.5 秒，分别出现 1 和 2 条中途汇报，均能回看并按顺序答对 5 个随机凭据。简单算术仅答 15。普通聊天未做在线验证。未打包或发布。

## 2026-12-23 · Windows 源码版任务栏图标

- [主进程](../desktop/main.cjs)为源码版单独设置应用标识、通知激活标识和任务栏重新启动名称。安装版和便携版沿用原有标识。
- [源码版快捷方式](../desktop/source-shortcut.cjs)将开始菜单入口和已有的项目启动入口指向同一份 `build/icon.ico`。冒烟测试跳过快捷方式写入。使用临时配置启动源码版，核对 Windows 快捷方式属性和窗口图标。

## 2026-12-23 · 更新检查限流与缓存 · 本地源码

- [更新器](../desktop/updater.cjs)根据 403 的剩余额度、Retry-After 或 429 判断限流。普通 403 仍按请求失败处理。保存重试时间，自动检查开启时由现有定时任务在到期后复查。
- Electron 通过 HEAD 请求读取本仓库正式发布页的首次跳转，仅接受同仓库的正式版本标签。[更新界面](../desktop/updates.js)显示重试时间，备用结果只允许前往发布页。下载和安装仍依赖 API 返回的同架构文件、大小和 SHA-256。
- 5 分钟内复用检查结果。已是最新和限流期间的发布页结果可跨启动复用，安装包信息只留在内存。[更新器测试](../desktop/updater.test.cjs)覆盖缓存失效、跨启动等待、到期复查、异常跳转和禁止使用备用结果安装。

## 2026-12-23 · 模型按需读取行内附件 · 本地源码

- [消息组装](../desktop/ux-rules.js)将文件引用按正文位置写成 `@路径`，有空白的路径加双引号。图片沿用图片块，任务目标和技能保留原有指令。无磁盘路径的摘录使用独立的 `pi-attachment:/` 路径。
- [附件记录](../desktop/attachment-record.cjs)把选定的文字保存在本地自定义条目中，用父子关系和摘要校验消息。模型通过 [read_attachment](../desktop/provider-extension.mjs) 分段读取，工具只匹配当前分支中的附件。独立请求的[工作线程](../desktop/title-worker.mjs)仅接收当次附件，标题请求不提供附件工具。
- 聊天回看、搜索和编辑使用本地内容。省略附件导出和自动标题使用未插入路径的提问。旧版内嵌全文的历史消息不改写。

## 2026-12-23 · 跟随光标插入文件引用 · 本地源码

- [引用编辑器](../desktop/reference-editor.js)在有文件时使用纯文本可编辑区，以不可编辑标签承载文件。光标由正文位置和此前的标签数量共同定位，支持连续引用、在引用两侧输入和两次按键移除。无文件时继续用原生文本框。
- [本地附件记录](../desktop/ux-rules.js)中的可选 `offset` 按 UTF-16 记录引用位置，去除首尾空白后同步校正。历史气泡按位置穿插文件名，缺少位置的旧消息回退到开头。待发和已发送图片的缩略图与输入框共用 `--radius-panel`。

## 2026-12-23 · 输入区与聊天气泡的文件引用 · 本地源码

- [待发附件](../desktop/attachments.js)分成图片栏和文件名两部分。蓝色文件名在正文前自动换行，单项最多 240 像素。保留原生文本框，按最后一项的位置设置首行缩进和顶部留白。正文起点按退格先选中，再按一次移除。
- [已发送附件](../desktop/sent-attachments.js)在气泡内显示完整文件名，点击展开原文。上方图片栏只按图片数量决定缩略图尺寸。继续沿用 Pi 的文档解析、选页、搜索、图片预览和模型请求格式。

## 2026-12-23 · 聊天附件栏与消息布局 · 本地源码

- [待发附件](../desktop/attachments.js)在输入区上方单行滚动，支持滚轮和箭头。图片使用 64 × 64 缩略图，点击打开[图片预览](../desktop/image-preview.js)，右下角「…」保留详情和文字识别。文件卡片显示类型、文件名、大小和选取范围。
- [已发送附件](../desktop/sent-attachments.js)在正文气泡上方靠右换行。单图长边最多 240 像素，极长图片取顶部或左侧做缩略图。多附件时图片缩为方块。文件卡片可展开原文，保留搜索定位、编辑与重新发送。
- [本地附件记录](../desktop/ux-rules.js)沿用 v1，新增可选的文件大小、混排顺序和默认提示标记。无顺序的旧记录按文件、图片分组展示。仅发附件时隐藏自动补入的提示，手写同样的文字仍显示。模型请求格式不变。

## 2026-12-23 · 已发送图片与工具图片共用预览 · 本地源码

- [已发送附件](../desktop/sent-attachments.js)在聊天气泡和消息编辑列表里直接显示缩略图与文件名。多图自动换行，旧记录缺少名称时按顺序编号。文字卡片保留折叠、搜索与定位。消息正文、附件存档与模型请求保持原样。
- [图片预览](../desktop/image-preview.js)由聊天与[工具活动](../desktop/tool-activity.js)共用，样式移至[附件样式表](../desktop/attachments.css)。在编辑列表中点击图片不会提交表单。待发送附件继续保留文字识别与移除操作。
- [单元测试与工具回归](../dist/context-release-52p8zE/checks.json)通过 270 项单测及 100%、150% 工具专项。[交互测试](../dist/sent-image-pAtOFF/follow-up.log)通过 14 组。覆盖图片和文字混发、重新加载、滚轮缩放、Esc 退出、搜索命中、重新发送、编辑与移除。未打包或发布。
- 无法预览的图片保留等高占位。[100% 复测](../dist/sent-image-i2J4Gg/follow-up.log)另核对窄窗换行、占位高度和缺少文件名的旧记录。见[聊天缩略图](../dist/sent-image-i2J4Gg/follow-up-qa/1/dark-structured.png)、[大图预览](../dist/sent-image-i2J4Gg/follow-up-qa/1/dark-sent-preview.png)和[窄窗多图](../dist/sent-image-i2J4Gg/follow-up-qa/1/light-sent-gallery.png)。

## 2026-12-23 · 工具图片滚轮缩放与退出 · 本地源码

- [预览](../desktop/tool-activity.js)初始尺寸限制在窗口宽度的 76%、高度的 70% 以内。滚轮围绕指针缩放，放大后可拖动，点击恢复初始尺寸。Esc 在弹窗内处理，保留生成中的任务。尺寸和关闭行为见[布局规范](motion.md)。
- [工具专项](../scripts/test-tool-activity.cjs)通过 Electron 输入事件复核实时和历史预览、指针位置、聊天滚动位置、放大拖动、复位与退出。初次模拟拖动没有持续传递左键按下状态，补齐后[100% 和 125% 复测](../dist/context-release-OYZoPg/checks.json)、[150%](../dist/context-release-3SRI3t/tool-activity-150.log)和[200%](../dist/context-release-3SRI3t/tool-activity-200.log)通过。见[初始预览](../dist/context-release-OYZoPg/tool-activity-100/history-preview.png)和[放大拖动](../dist/context-release-3SRI3t/tool-activity-150/history-zoom.png)。未打包或发布。

## 2026-12-23 · 普通文件和图片分组 · 本地源码

- [工具活动](../desktop/tool-activity.js)把返回图片的读取调用归到图片组，也通过[图片扩展名](../desktop/attachment-types.js)识别没有图片结果的读取请求。文件与图片分别统计，独立开合，沿用各自的图标。重复路径按次数计。调用各自保留发起位置，收到结果后按类型入组，跨段、逆序返回或重开历史仍按发起顺序展示。
- [工具活动专项](../scripts/test-tool-activity.cjs)核对真实读取、历史重开、独立折叠、无扩展名图片、失败计数、重复路径和并行逆序返回。[100%](../dist/context-release-PxLpgs/checks.json)及[125%、150%、200%](../dist/context-release-TdeaMl/checks.json)通过。单元测试通过 270 项，100% 对话布局回归通过。见[深色窄窗分组](../dist/context-release-TdeaMl/tool-activity-150/history-thumb.png)。未打包或发布。

## 2026-12-23 · 读取行文件名间距 · 本地源码

- [读取行](../desktop/tool-activity.js)将操作与文件名分开排版，文件名左右各留 8 CSS px。长文件名使用省略号，保留执行状态和耗时。[四档工具活动回归](../dist/context-release-faWOws/checks.json)在实时与历史视图中核对普通文件和图片、短名称与长中文名称的两侧间距。见[窄窗效果](../dist/context-release-faWOws/tool-activity-100/history-thumb.png)。未打包或发布。

## 2026-12-23 · 图片工具项与参数独立展开 · 本地源码

- [工具组](../desktop/tool-activity.js)展开时，缩略图下方复用普通文件的读取行，显示图标、操作、文件名、执行状态、可用的实际耗时与展开箭头。点击该行切换参数与输出，点击缩略图独立预览。
- 图片读取行使用图片图标，普通文件和读取组保留文件图标。[浅色 100% 与深色 150% 复测](../dist/context-release-c27PYr/checks.json)核对了实时和历史会话中的三处图标，见[同组对照](../dist/context-release-c27PYr/tool-activity-100/history-thumb.png)。
- 统一读取行后，[工具活动复测](../dist/context-release-LxafpX/checks.json)通过四档缩放。对照[历史会话中的文本与图片](../dist/context-release-LxafpX/tool-activity-100/history-thumb.png)和[展开后的参数](../dist/context-release-LxafpX/tool-activity-150/live-params.png)，展开后不重复显示状态与用时。
- [图片预览](../desktop/insights.css)使用透明弹窗，虚化下层界面，取消标题、底板与操作栏，仅在图片下方居中显示 ×。点击大图切换缩放。图片放大后在单独区域内滚动，关闭按钮保持可见。普通附件继续使用原预览。
- [单元和对话回归](../dist/context-release-7mPGsQ/checks.json)通过 270 项单测和四档工具与对话布局专项。调整初始焦点后，[工具专项复测](../dist/context-release-dCxbMn/checks.json)通过 100%、125%、150% 和 200% 四档，覆盖实时和历史会话。见[默认缩略图](../dist/context-release-dCxbMn/tool-activity-100/live-thumb.png)、[展开参数](../dist/context-release-dCxbMn/tool-activity-100/live-params.png)与[深色窄窗预览](../dist/context-release-dCxbMn/tool-activity-150/history-preview.png)。未打包或发布。

## 2026-12-23 · 工具调用图片缩略图与预览 · 本地源码

- [工具结果](../desktop/usage.cjs)从已完成调用取出 Pi 返回的 PNG、JPEG、WebP 和 GIF。实时和历史共用同一逻辑，单次调用向界面传递的图片按 Base64 合计限制为 16 MiB。未读取磁盘路径或远程地址，保留模型请求、会话存档和复制文字的原有行为。
- 初版在首次展开单项时加载缩略图，复用[附件预览](../desktop/attachments.js)的弹窗与缩放。后续改为独立展开和无底板预览。图片损坏、格式不支持或超出展示上限时提示「图片无法预览」。
- [工具活动专项](../scripts/test-tool-activity.cjs)使用临时项目与本机回环服务。真实 Pi 读取 PNG，生成中打开预览并切换缩放，删除临时图片后重开历史核对相同内容。另测多图换行和损坏图片。[100%](../dist/context-release-bBqDrj/checks.json)及[125%、150%、200%](../dist/context-release-bcrES6/checks.json)通过。见[浅色缩略图](../dist/context-release-bBqDrj/tool-activity-100/live-thumb.png)和[深色窄窗预览](../dist/context-release-bcrES6/tool-activity-150/history-preview.png)。
- [单元测试](../dist/context-release-bcrES6/unit.log)通过 270/270，[桌面回归](../dist/context-release-bcrES6/desktop.log)通过 25 组，[附件专项](../dist/context-release-bcrES6/attachments.log)通过 15 组。未打包或发布。

## 2026-12-23 · 会话缓存命中率 · 本地源码

- [上下文气泡](../desktop/insights.js)在预估费用左侧显示[缓存命中率](../desktop/totals.js)，按累计输入 Token 加权，排除输出。缺少输入或缓存计量的记录不参与计算，有可用结果时标「≈」。`/context` 同步显示。
- [单元测试](../dist/context-release-fn9Gef/unit.log)通过 269/269，[菜单专项](../dist/context-release-fn9Gef/menu-100.log)通过。[气泡测试](../scripts/test-context-tip.cjs)覆盖完整用量、部分缺项、缺价和两列对齐，正常动效与 125% 减少动态效果下的深浅主题均通过。见[深色示例](../dist/context-tip-qa/preview/dark-cache.png)和[浅色小窗](../dist/context-tip-qa/preview/light-cache.png)。未打包或发布。

## 2026-12-23 · DeepSeek 日期版本计价与缺价提示 · 本地源码

- 复核 [DeepSeek 官方价格](https://api-docs.deepseek.com/quick_start/pricing/)和[版本说明](https://api-docs.deepseek.com/zh-cn/updates/)。[价格匹配](../desktop/prices.js)识别 V4.1 Flash 的 1017、1214 等有效月日后缀，沿用已有峰谷价。其他支持的型号和币种规则见[模型库说明](model-catalog.md#flash-模型的费用估算)。
- [用量统计](../desktop/usage.cjs)只在读取旧记录时补估此前无法匹配的 DeepSeek 版本，保留已知金额和原始模型 ID。新增记录区分缺价和计价条件不足。[气泡说明](../desktop/totals.js)对同一模型全部缺价的情况显示「当前模型未配置价格」。缺汇率、混合型号、部分缺项和中止记录保留各自提示。
- [计价回归](../desktop/usage.test.cjs)覆盖有效与无效日期、精确价格优先、手动价格、峰谷时段、旧记录读取和币种换算。[气泡专项](../scripts/test-context-tip.cjs)验证 170 条同模型无报价记录仅显示一条说明，深浅主题均通过。[单元测试](../dist/context-release-JPOkLK/unit.log)通过 268/268，[完整桌面验收](../dist/context-release-JPOkLK/desktop.log)通过 25/25。未打包或发布。

## 2026-12-23 · 上下文用量缺失说明 · 本地源码

- [上下文气泡](../desktop/insights.js)将重复的缺项说明合并到费用下方。双列明细显示已知数值，会话累计与费用分别保留下限标记。[计量展示](../desktop/totals.js)按记录去重，区分中止、仅缺费用和其他缺项。回退到 SDK 的 Token 统计时，仅用本地记录判断费用缺项。保留原始计量、价格和预算逻辑。
- [回归用例](../scripts/test-context-tip.cjs)使用隔离样例验证 1,739,515 Token、四项明细单行、真实零值、单条中止提示、`/context` 说明和刷新后自动移除。正常动效与 125% 减少动态效果在两种主题下均通过。见[深色气泡](../dist/context-tip-qa/preview/dark-partial.png)与[浅色窄窗口](../dist/context-tip-qa/reduced/light-partial.png)。
- [单元测试](../dist/context-release-I6HXHB/unit.log)通过 266/266。[首次桌面验收](../dist/context-release-I6HXHB/desktop.log)和[复测](../dist/context-release-Ws39Vs/desktop.log)在模式按钮悬停时分别记录到 4 组和 5 组过渡，预期为 3 组。[验收脚本](../desktop/smoke.cjs)现在分开等待提示出现和淡入结束，避免在淡入途中重发鼠标移出和移入。保留原有过渡次数、内容与透明度检查。

- 调整测试等待逻辑后，[完整桌面验收](../dist/context-release-B0zkoD/desktop.log)通过 25/25。未打包或发布。

## 2026-12-23 · 上下文圆环展开修复 · 本地源码

- [上下文气泡](../desktop/insights.css)为滚动条预留固定空间，点击圆环时立即隐藏残留的悬停提示。[开启动画](../desktop/motion.js)从首行高度过渡到自然高度，保留方案 3 的 235 ms 时长。同步展开「调整此模型的窗口」时，外框跟随内容变化。
- [菜单回归](../scripts/test-menu-motion.cjs)检查首行高度、内容宽度与最后 1 ms 的高度变化。100% 缩放下，修复前普通展开时数值列横移 6 px，联动展开结束时外框从 365 px 跳至 471 px。修复后[实测](../dist/context-release-bgeJNp/menu-100.log)两种情况下行宽均保持 282 px，联动展开的最后两次高度测量均为 471 px。
- [四档菜单测试](../dist/context-release-CkTSeE/checks.json)及[加强断言后的复测](../dist/context-release-bgeJNp/checks.json)通过。圆环提示在[正常动效](../dist/ring-motion-99f6e3/tip-normal.log)和[减少动态效果](../dist/ring-motion-99f6e3/tip-reduced.log)下均通过深浅主题测试。[窗口交互](../dist/ring-motion-99f6e3/window.log)验证窄窗内展开时保持 8 px 间距、滚动跟随和反向操作。

- [完整桌面验收](../dist/context-release-nz55xM/desktop.log)通过 25 组。未打包或发布。

## 2026-12-23 · 气泡与菜单方案 3 · 本地源码

- 按[分段撑开动效](motion.md#气泡与菜单的分段撑开动效)替换上一版融合动效。外框立即浮入，列表就绪后用 235 ms 撑开。取消首帧跳过、加载占位行和列表单独淡入。示例中的加载延迟只用于对比，产品按真实数据到达时间展开。
- 验收覆盖短菜单、首帧及延迟返回、重复开关、关闭时布局、窄窗滚动、键盘操作和减少动态效果。
- 运行 `node scripts/test-context-release.cjs unit desktop`，[单元测试](../dist/context-release-pCTf0h/unit.log)通过 265/265，无跳过，[完整桌面交互](../dist/context-release-pCTf0h/desktop.log)通过 25 组。通过 Electron 运行 `scripts/test-attachments.cjs --smoke`，[附件专项](../dist/context-release-tXbm92/attachments.log)通过 15 组，包含窄窗下切换焦点和底部容量说明。仅验证本地源码，未打包或发布。
- [同步菜单](../desktop/motion.js)在打开后的首个绘制帧测量可用高度，右键菜单在窗口下沿向上展开。展开途中关闭会暂停尺寸变化，退场后释放旧动画。快捷滑选仅展开可见范围，保持指针坐标不变。表单选择框在退出后将选项面板复位到单行高度。
- 运行 `node scripts/test-context-release.cjs menu-ui slash-125`，[菜单专项及斜杠复测](../dist/context-release-f2Wprh/checks.json)通过 10/10。包含四档缩放、系统减少动效、确认防误触和两种主题的文件修改记录。[附件菜单测试](../dist/context-release-f2Wprh/menu-100.log)记录起始、中途及终态高度，并验证中途关闭和立即重开。[表单测试](../scripts/test-style.cjs)读取下拉框首帧和终态高度，避免仅检查样式参数。[斜杠菜单首轮](../dist/context-release-tXbm92/checks.json)中 125% 下 `/diff` 的键盘操作曾超时，原断言复测通过，其余三档首轮通过。未确认该次超时的根因。

## 2026-12-23 · 工作详情文字对比度 · 本地源码

- [工具和压缩记录](../desktop/insights.css)的标题、图标及箭头在深色主题由 `#b0b0b0` 调为 `#8c8c8c`，浅色主题由 `#726f68` 调为 `#807d76`。悬停或键盘聚焦时恢复主文字色，失败次数保留红色。正文、工具输出和 10 px 间距不变。
- 运行 `node scripts/test-context-release.cjs chat-turns-150 chat-turns-100 activity-ui`，[四档验收](../dist/context-release-IQW0Rl/checks.json)通过 8/8。[对话专项](../scripts/test-chat-turns.cjs)核对工具统计、明细和压缩标题的颜色及悬停反馈。见[深色工具活动](../dist/context-release-IQW0Rl/tool-activity-150/history.png)和[浅色压缩记录](../dist/context-release-IQW0Rl/chat-turns-100/compact-row.png)。未打包或发布。

## 2026-12-23 · 工作详情间距 · 本地源码

- [对话布局](../desktop/style.css)和[工作详情](../desktop/insights.css)共用 `--work-gap`，间距从 8 px 调整为 10 px。生成中和展开「用时」后，正文、工具组、推理摘要、压缩记录和最终回复之间保持相同间距。收起「用时」后到最终回复也留 10 px。
- [对话专项](../scripts/test-chat-turns.cjs)在[修改前](../dist/context-release-JoYDH9/chat-turns-150.log)测得连续间距为 4、12、4 px。调整为 10 px 后运行 `node scripts/test-context-release.cjs activity-ui`，[四档回归](../dist/context-release-NGoOci/checks.json)通过 8/8，检查生成中、展开明细、历史重开和五种窗口尺寸。见[深色窄窗](../dist/context-release-NGoOci/chat-turns-150/expanded-760.png)和[浅色窄窗](../dist/context-release-NGoOci/chat-turns-100/expanded-760.png)。未打包或发布。

## 2026-12-23 · 气泡与菜单融合动效 · 本地源码

- 本阶段曾使用融合动效，后续已由[方案 3](motion.md#气泡与菜单的分段撑开动效)替代。内容就绪时整块浮入，异步读取较慢时先显示可用内容，再展开列表。保留原有锚点、键盘操作、滑选坐标和危险操作确认保护。
- 回归需覆盖首帧就绪、延迟返回、加载失败、关闭后返回、快速重开、窗口边缘定位、关闭动效与系统减少动态效果。常规桌面和上下文验收使用 `npm run test:context-release`，交互回归使用隔离配置和本地模拟服务。仅验证源码，不打包或发布。
- [公共样式](../desktop/motion.css)统一管理 `[popover]`、选文引用和表单选项。[异步列表](../desktop/motion.js)通过 `motion.menuLoad()` 选择首帧直接呈现或延迟展开。文件记录先在文档片段中组装，统一插入。右键菜单退出时立即停用并释放 ID，退场完成后再移除对应节点。
- 运行 `node scripts/test-context-release.cjs menu-ui`，可单独指定 `menu-100`、`menu-125`、`menu-150`、`menu-200`、`menu-exit`、`menu-style`、`menu-reduced`、`menu-sidebar` 或 `menu-changes`。[四档专项](../scripts/test-menu-motion.cjs)仅在测试进程暂缓指定的检查点回复，覆盖过期结果和错误处理。日志中的「测试读取失败」来自用例主动注入。
- [首次专项](../dist/context-release-Ljaof6/checks.json)发现高缩放下关键帧位置使用物理像素，以及减少动效下紧凑确认的退出占位。已按设备像素比核对位移，并将确认气泡的显示规则限定在打开状态。[四档复测](../dist/context-release-Wr6epR/checks.json)全部通过。另五项覆盖退场、双主题布局、关闭动效、侧栏防误触及[文件记录与恢复](../dist/context-release-Ljaof6/1.8/1/index.json)。[附件专项](../dist/context-release-Wr6epR/attachments.log)覆盖保存范围默认项、资料检索与选定片段回填。
- 本机以隔离项目反复修改约 100 KB 的同一文件，每档两次。[点击至气泡外框动画完成](../dist/context-release-Wr6epR/timing.log)在 0、5、30、100 条记录时分别为 204–212、203–205、200–208、250–255 ms。样本用于对比本机渲染表现，耗时受磁盘、项目和系统负载影响。
- [主验收首轮](../dist/context-release-ubF0Og/checks.json)通过 18/19。原删除确认用例在入场位移尚未结束时测量最终位置。[桌面检查](../desktop/smoke.cjs)改为立即检查取消焦点，动画结束后复核焦点、窗口边界和 8 px 间距。运行 `node scripts/test-context-release.cjs unit desktop`，[单元测试](../dist/context-release-8XJSeE/unit.log)通过 265/265，无跳过，[桌面交互](../dist/context-release-8XJSeE/desktop.log)通过 25 组，合并复测结果为 19/19。[交互专项](../dist/context-release-Wr6epR/ux.log)另通过 11 组。
- 运行 `node scripts/test-context-release.cjs review-ui activity-ui`，[首轮](../dist/context-release-UZNBOl/checks.json)通过 19/20。125% 缩放下，工具详情的箭头旋转途中超出摘要右沿 2–3 px。为箭头增加 4 px 右侧留白，[窄窗用例](../scripts/test-tool-activity.cjs)在旋转第 32 ms 检查每一行的宽度，保留原有的展开终态和代码框边界检查。
- 再运行 `node scripts/test-context-release.cjs activity-ui`，[四档工具活动和对话布局](../dist/context-release-I4VdIX/checks.json)通过 8/8。与首轮四档消息操作、续接及斜杠菜单的 12 项合计通过 20/20。

## 2026-12-23 · 工具活动分组与实时进度 · 本地源码

### 界面和记录

- [工具活动](../desktop/tool-activity.js)由[流式事件](../desktop/insights.js)和[历史会话](../desktop/ui.js)共用。连续的纯工具回复属于同一段，按工具名合并，组和明细均按首次发起位置排序。正文、用户提问、切换备用模型、压缩和中断会划分新段。切回正在生成的会话时，已收到的正文也参与分段。
- 只有结束的调用才出现明细。实际执行次数包含成功与失败，未执行与已中断分别提示。反复访问同一路径按次计，避免夸大文件数。默认折叠，支持原有工具时间线和折叠偏好。打开某条明细后，同类工具返回新结果时保留该条的展开状态。完成整轮后仍可从「用时」展开过程。
- [主进程](../desktop/main.cjs)为运行快照保存本次操作的开始时间。动态行只显示已经开始的操作，优先显示待授权项，再按发起顺序展示其余运行项。耗时从首个执行事件算起，包含授权等待。完成明细优先使用 Pi 提供的实际耗时，缺少时省略。[动效规范](motion.md#聊天反馈)包含减少动效和长命令的显示规则。
- [参数和输出](../desktop/usage.cjs)仅用于界面展示。参数沿用[凭据遮蔽规则](../desktop/chat-errors.js)，支持嵌套编辑、搜索条件、读取范围及工作工具的 JSON 参数。参数和文本输出分别最多展示 6,000 个字符，过长时标记截断。复制使用展示内容。原始 Pi 记录、工具执行、审批流程和请求上下文保持原有行为。旧会话打开时直接按记录生成视图，无需迁移或重新执行。

### 回归入口

- [调用分组](../desktop/chat-turns.test.cjs)和[参数展示](../desktop/usage.test.cjs)检查同轮复用 ID、状态分类、重复路径、嵌套参数、脱敏、截断及原始参数不变。
- 运行 `node scripts/test-context-release.cjs activity-ui`。每档串行运行[工具活动](../scripts/test-tool-activity.cjs)和[对话布局](../scripts/test-chat-turns.cjs)。可用 `tool-activity-100` 或 `chat-turns-200` 等名称单独复测。浅色 100%、125%，深色减少动效 150%、200%。截图和日志保存在本次独立的 `dist/context-release-*` 目录。
- 工具活动专项使用临时项目、回环服务和真实 Pi RPC。依次执行命令、读取文件、执行有延时的命令、读取缺失文件、拒绝命令、在新正文后再次读取。分别在等待授权和收到正文后重开会话，检查计时、分段、原位计数、异常和明细。逐条比对实时、结束和重开视图，核对请求及历史均有六条结果，拒绝的命令没有写入文件。另用确定的事件顺序检查并行逆序返回、重复结束、复用 ID 和引擎中断。

### 本机验收记录

- 开发时[首次工具专项](../dist/context-release-n2GiI1/tool-activity-100.log)发现，纯工具回复结束后仍有空正文节点夹在分组和动态行之间。已移除空节点，[四档工具和布局初测](../dist/context-release-hyAszt/checks.json)通过 8/8。之后把正文分段判断移到工具声明时，并增加切回半条回复的检查。
- 运行 `npm run test:context-release`，[首轮结果](../dist/context-release-dlWPG3/checks.json)通过 18/19。[单元测试](../dist/context-release-dlWPG3/unit.log)中，回复指标用例的独立虚拟机漏载工具活动模块。给[测试环境](../desktop/reliability.test.cjs)补入与界面一致的模块后，保留原断言，运行 `node scripts/test-context-release.cjs unit`，[单元和长任务复测](../dist/context-release-goStZa/unit.log)通过 265/265，无跳过。合并复测后 19 项均通过，其中[常规桌面](../dist/context-release-dlWPG3/desktop.log)通过 25 组。
- [工具上下文](../dist/context-release-dlWPG3/tools.log)核对并行读取、原始输出、历史回读及命令未重放。[双窗口](../dist/context-release-dlWPG3/parallel.log)完成 50 轮输入、22 个检查点，无重复或串话。[历史转移](../dist/context-release-dlWPG3/transfer.log)通过导出、完整导入和排除附件导入。[六阶段回放](../dist/context-release-dlWPG3/replay.log)累计 5 个检查点，[独立复验](../dist/context-release-dlWPG3/verify.log)通过 11 个公开、41 个隐藏和 100 组追加输入。96 MiB 压力测试读完 90,000 行，两份输出均正确。

- 运行 `node scripts/test-context-release.cjs review-ui activity-ui`，[最终四档界面验收](../dist/context-release-DVFg5P/checks.json)通过 20/20。每档通过 9 组消息操作、8 组续接、14 组斜杠指令、3 组工具活动和 2 组对话布局检查。另用 Electron 运行 `scripts/test-ux.cjs --smoke`，[交互专项](../dist/context-release-DVFg5P/ux.log)通过 11 组，包括审批、拒绝、实际写入和恢复文件。
- 本机截图包括[实时执行](../dist/context-release-DVFg5P/tool-activity-100/live.png)、[历史重开](../dist/context-release-DVFg5P/tool-activity-100/history.png)、[窄窗口明细](../dist/context-release-DVFg5P/tool-activity-100/narrow.png)和[深色减少动效](../dist/context-release-DVFg5P/tool-activity-150/live.png)。测试只使用隔离资料和本机模拟服务，未调用线上模型、打包或发布。

## 2026-12-23 · 备份、续接和请求预算的五项复审修复 · 本地源码

### 备份与导入

- [排除附件](../desktop/context-recovery.cjs)时，若要去掉派生内容，用户、助手、工具和自定义消息上的显式移除记录均保留。其他替换正文可能包含附件，导出时保留为空替换，防止恢复原文。只有能用当前会话、工具调用、结果和节选正文完整核验的[桌面工具节选](../desktop/context-tools.cjs)可以撤销。压缩检查点恢复也使用同一校验。导出文件仍可包含用于历史展示的原始消息，移除上下文不等同于从存档中删除文字。
- [导入或恢复本机恢复点](../desktop/backup-chats.cjs)时，从当前叶节点沿父记录回溯，按原 Pi 记录 ID 校验[中断信息](../desktop/continuation.cjs)。保留有效的暂停标记、结束时间及诊断。跳过其他分支、无效时间、被移除的条目和已成功完成的助手回复。只有末条相关记录与暂停状态一致才恢复当前暂停。导入本身不会发送请求或执行工具。

### 工作请求和独立请求

- [新问题的预检](../desktop/context-state.cjs)按新输入即将加入分支的状态确定任务边界。上一轮已正常结束时，已折叠的附件退出工作请求，旧用量也不再作为这一轮的输入下限。附件预览、可逆工具清理和发送前压缩使用相同的待发送状态。实际仍在近期保留区里的原消息照常计入预算。
- [点击继续](../desktop/provider-extension.mjs)时按当前分支上的有效用户输入核对图片，包括已被折叠到检查点之前的图片。切换到纯文本模型会在写入续接标记、压缩或调用模型之前提示切换。被移除的图片及已完成的其他任务不参与当前任务图片检查。
- [旁问、计划和审查](../desktop/side-request.cjs)按 JSON 转义后的长度截取近期历史。[工作线程](../desktop/title-worker.mjs)在适配器生成载荷后调用与普通请求相同的预算校验，预留本次输出。仅在传输前发现输入过大时缩短最早的背景，仍超限则移除全部背景复核。当前问题、附件和系统要求保持完整，若依然超限则阻止发送。请求获准传输后不会因失败再发一次。

### 回归用例

- [备份往返](../desktop/backups.test.cjs)覆盖屏蔽助手、工具、自定义消息以及仅有提问或工具结果时的中断恢复。[工具节选](../desktop/context-tools.test.cjs)覆盖合法节选、正文改动和显式删除。[任务输入](../desktop/context-state.test.cjs)对照 4K 窗口预检与实际投影，并检查中断、图片和编辑。[独立请求](../desktop/slash.test.cjs)模拟适配器额外开销、超限和传输错误。
- [桌面预算专项](../scripts/test-context-budget-ui.cjs)通过回环 HTTP 检查图片切换、三类独立请求的实际请求体，以及 12,000 字符以上的附件压缩后再缩窗发送。开发中最初的测试 PNG 未被 SDK 保存，改用 Chromium 生成的有效 PNG 并核验落盘内容。另一次模拟工具把摘要中的历史提问识别成工具请求，已限定触发条件。

### 本机验收记录

- 运行 `npm run test:context-release`，[首轮结果](../dist/context-release-5H2Vn8/checks.json)为 18/19 项。[单元和长任务](../dist/context-release-5H2Vn8/unit.log)通过 262/262，无跳过。[预算专项](../dist/context-release-5H2Vn8/budget.log)通过 14 组。带图任务中断后切到纯文本模型，没有新增 HTTP 请求或续接标记。切回支持图片的模型后只发送一份原图。三种独立请求均保留近期 JSON 和当前问题，4K 窗口输入估算不超过 3,072 Token。另测已完成任务的附件被折叠后，新问题带新文件只发送一次，未再次附上旧文件。
- [历史转移](../dist/context-release-5H2Vn8/transfer.log)在三个隔离目录完成导出、完整导入和无附件导入。[双窗口](../dist/context-release-5H2Vn8/parallel.log)共 50 轮输入、22 个检查点，无重复和跨会话串话。[六阶段回放](../dist/context-release-5H2Vn8/replay.log)累计 5 个检查点，[独立复验](../dist/context-release-5H2Vn8/verify.log)通过 11 个公开、41 个隐藏和 100 组追加输入。96 MiB 压力测试读完 90,000 行并核对两份输出。
- 运行 `node scripts/test-context-release.cjs review-ui`，[四档界面专项](../dist/context-release-TLqDF3/checks.json)通过 12/12。浅色 100%、125% 与深色减少动效 150%、200% 各通过 9 组消息操作、8 组续接和 14 组指令交互。使用临时配置、隔离项目和本机模拟服务，未接入线上模型、打包或发布。

- [常规桌面首轮](../dist/context-release-5H2Vn8/desktop.log)在按住推理强度按钮后等待快捷菜单时超时，日志显示窗口当时没有焦点。没有改动代码或断言，界面专项结束后单独运行 `node scripts/test-context-release.cjs desktop`，[复测通过 25/25 组](../dist/context-release-VZEzYv/desktop.log)。合并复测后，19 项套件均通过。仅凭该次复测不能确定首次超时原因。

## 2026-12-22 至 23 日 · 两轮审查的八项修复 · 本地源码

### A · 隐私和会话兼容

- [错误详情](../desktop/chat-errors.js)在展示和复制前遮蔽 URL 的 `key`、签名和令牌等参数。查询参数名先解码。嵌套对象、数组和多层转义的 JSON 错误会分别检查，保留可用的 HTTP 状态、业务码和请求 ID。仅处理报错字段，原会话文件不变。排查时仍应检查供应商自定义字段中是否含敏感信息。
- [受保护的上下文](../desktop/context-state.cjs)先按当前祖先路径上每个目标的最后一次 `context_edit` 计算用户输入，再提取要求、更正、待办和附件。编辑可以在切点之后。[增量摘要](../desktop/context-compaction.mjs)使用 SDK 投影中的有效消息，早期要求核实也应用同一分支的编辑。原始展示和持久化的历史记录保留。既有摘要和助手回复可能已经转述过早期内容，上下文编辑不会追溯擦除这些文字。
- [会话校验](../desktop/context-recovery.cjs)允许 SDK 全量压缩时 `firstKeptEntryId` 等于该压缩记录自身的 ID。其他引用仍检查祖先关系。排除附件的备份需要移除派生内容时，针对用户消息的编辑保留为空替换，避免恢复已移除的原文。要保留可能含附件的完整替换内容，应选包含附件的备份。

### B · 长任务连续性

- 桌面检查点按最近一条有效用户输入定位当前任务。往前遇到已正常完成且没有工具调用的助手回复时停止。工具往返、中断、继续标记和同轮补充不会截断这段历史。只对已折叠的输入从当前分支恢复附件，保留区已有的内容不重复注入。
- 文件、技能、会话目标按校验通过的附件布局从原消息恢复，图片使用原有内容块。问题正文留在要求列表，附件作为带来源的用户内容进入工作请求，摘要输入与状态记录不另存有效附件正文。布局失效时保留完整文字，不猜测文件边界。候选切点的容量和释放量计算包括恢复内容。必要输入放不下时保留历史，提示调大窗口。
- SDK 在 `aborted`、`error` 结束时不会执行该回复中残留的调用。切点和摘要只取这类回复的可见文字。其余调用仍校验完整配对，孤立结果、重复 ID 和缺失结果仍会阻止提交。

### C · 独立请求与备用模型

- [独立请求](../desktop/side-request.cjs)从 Pi 有效会话投影取得摘要、保留区和后续消息。旁问、计划和审查仅取可见文字，按最近优先裁剪到可用预算，最多估算 32,000 Token。忽略重试占位、图片、内部推理、工具调用和工具结果，不向主会话追加消息。
- [备用预检](../desktop/provider-extension.mjs)使用目标窗口、系统提示、工具声明和请求参数。普通发送只扣除单独计入的当前提问，点击继续时按锚点核对并扣除本次自定义续接消息，保留原提问、附件、工具和可见中断正文。缺少触发记录、目标模型不支持续接所需图片或预算不足时不保存备用选择。

### D · 用量与离线复验

- [用量面板](../desktop/insights.js)按[模型请求类型](../desktop/totals.js)统计次数、结果和时长，包括普通回复、标题、旁问、计划、审查、压缩和分支摘要。未提交的摘要尝试计入请求，成功提交后按操作 ID 更新同一行。工具独立计量仍计入总 Token 和费用。这里统计账本记录，无法拆分 SDK 已经合并到一条记录内的多次请求。
- 在项目根目录运行 `npm run test:context-release` 复验原有 19 项离线套件。再运行 `node scripts/test-context-release.cjs review-ui`，串行测试消息操作、暂停续接和斜杠菜单。浅色用 100%、125%，深色减少动效用 150%、200%。可用 `node scripts/test-context-release.cjs message-actions-100 continue-150 slash-200` 等选择单项复测。每次运行输出独立的 `dist/context-release-*` 目录，内含 `checks.json` 和日志。界面测试期间请避免同时运行其他抢占焦点的程序。

### 本机验收记录

- [完整离线验收](../dist/context-release-eXm39X/checks.json)通过 19/19 项。首轮含 256 个单元与长任务用例、[25 组常规桌面检查](../dist/context-release-eXm39X/desktop.log)、[11 组预算检查](../dist/context-release-eXm39X/budget.log)和[11 组连续性检查](../dist/context-release-eXm39X/continuity.log)。四种状态下中止测试子进程后重开，均保留两条独立事件。两窗口各 25 轮输入、11 个检查点，未重复提交或串话。历史导出、导入和排除附件的转移通过。
- 回环模型收到 11 次工作请求，每次文件、目标和技能各一份，3 次摘要请求均未附带这三项正文。临时项目实际写入 9 次、运行命令 1 次。压缩后立即发起三种独立请求，均收到摘要与近期对话，主分支内容不变。4K 备用窗口容纳不下原始任务时，点击继续后保留主模型且未写重试标记。6 次未提交的摘要在面板与账本中一致。
- [六阶段回放](../dist/context-release-eXm39X/replay.log)的累计检查点为 0、0、2、3、4、5。[独立复验](../dist/context-release-eXm39X/verify.log)最终通过 11 个公开、41 个隐藏和 100 组追加输入。96 MiB 限制下处理 90,000 行并得到两份正确输出。
- [四档界面验收](../dist/context-release-I0XTcL/checks.json)通过 12/12 项，每档各含 9 组消息操作、8 组续接和 14 组指令交互。实际 HTTP 401 展开、复制、历史重开和窄窗测试使用虚构凭据，逐字核对模拟剪贴板。见[浅色窄窗](../dist/context-release-I0XTcL/message-actions-100/light/narrow-expanded.png)和[深色 200% 展开](../dist/context-release-I0XTcL/message-actions-200/dark/http-401-expanded.png)。
- 开发期间先复现各项问题。首轮桌面专项的预算脚本存在局部变量重名，另有一次回环摘要未完成，后者未确定根因。修正变量名后，旁问断言把序列化后的换行与原始多行摘要直接比较，改为读取实际消息内容并分别核对摘要与保留文字。完整验收保留上述断言，未调用线上模型、打包或发布。
- 完整套件启动后补充了排除附件的备份导入、图片能力、仅残留工具调用的中断和嵌套凭据检查。最终源码使用 `node scripts/test-context-release.cjs unit recovery budget tools continuity restore suspend` [复跑 7 项](../dist/context-release-5ltcQv/checks.json)。[257 项单元和长任务测试](../dist/context-release-5ltcQv/unit.log)全部通过，无跳过。另通过进程恢复、工具、连续性、恢复分支和自动暂停。预算专项在超长摘要步骤遇到[本机回环连接重置](../dist/context-release-5ltcQv/budget.log)，未执行到预期的窗口检查。保持代码与断言不变，运行 `node scripts/test-context-release.cjs budget` [独立复测](../dist/context-release-gbLb43/budget.log)通过全部 11 组。一次复测无法确定连接重置的原因。

## 2026-12-22 · 暂停与失败后的任务续接 · 本地源码

- 点击停止、按 Esc 或在运行中心暂停后，等 Pi 结束本次执行，空输入框显示 ▶。输入文字、添加附件或待发标签时恢复发送。自动中止与服务错误保留诊断信息，使用报错下的「继续」。生成、自动重试和提交期间禁止重复触发。历史中断确认后在原会话续接，文件不回滚。
- [消息版本](../desktop/message-versions.cjs)以会话文件中的自定义记录和父记录 ID 保存选择。重新发送和重新生成使用当前模型，编辑问题产生新问题版本，编辑回答通过 context_edit 复用原请求。每个版本恢复自己的后续对话，切换不发模型请求。仅明确创建分支时复制选中路径。完整备份保留版本，阅读导出展示选中路径。历史工具操作不会撤销，重试前提示核实。回归见[版本单测](../desktop/message-versions.test.cjs)、[双模式交互](../scripts/test-message-versions.cjs)和[中断续接](../scripts/test-continue.cjs)，Electron 专项须使用 --smoke。
- [续接逻辑](../desktop/continuation.cjs)按会话和 Pi 记录 ID 校验当前分支。SDK 1.10.0 的 agent.continue() 在末条是助手且没有排队消息时拒绝继续。桌面端通过[扩展](../desktop/provider-extension.mjs)发送不可见的自定义消息 pi-desktop.continue 来启动新请求。模型会收到核实操作结果的短指令，用户原文和附件仍由既有历史提供。仅保留中断回复中的可见正文，排除残缺的调用、签名和内部推理。沿用模型、预算、项目权限和工具审批。每次续接可能产生新的模型用量。
- [主进程](../desktop/main.cjs)在请求结束后记下中断位置和结束时间，续接标记保存开始时间。[对话分组](../desktop/chat-turns.js)扣除各段等待，保留原错误和工具记录。未被 Pi 接收的请求使用当前窗口暂存的原始发送内容再试。已接收的请求在引擎退出后按保存位置重连。旧记录缺少停止来源时不推断用户主动暂停。
- 在项目根目录用 Electron 运行 [scripts/test-continue.cjs](../scripts/test-continue.cjs) 并传入 `--smoke`。每档使用独立的 `PI_TEST_OUTPUT` 和 `--force-device-scale-factor`。深色减少动效附加 `--smoke-dark --force-prefers-reduced-motion`。脚本使用本机模拟服务和临时项目，故意拒绝一次发送并结束测试创建的 RPC 子进程，以验证重试和重连。
- 浅色 100%、125% 和深色减少动效 150%、200% 分别通过 8 组续接检查。核对请求正文、单份附件、连续暂停、切换会话、重开历史、草稿和技能、失败重试、分支确认、写入审批和临时项目实际落盘。在 760 × 550 窄窗检查继续按钮的 28 px 高度、14 px 图标和 6 px 间距。见[暂停](../dist/continue-qa/final/dark-150/paused.png)、[报错](../dist/continue-qa/final/dark-150/failed.png)、[展开原文](../dist/continue-qa/final/dark-150/expanded.png)、[续接后展开过程](../dist/continue-qa/final/light-100/process.png)和[再次审批](../dist/continue-qa/final/light-100/approval.png)。
- [单元与长任务](../dist/continue-qa/unit.log)通过 248 项，[常规桌面](../dist/continue-qa/smoke/run.log)通过 25 组，[消息操作](../dist/continue-qa/actions/run.log)通过 9 组，[对话轮次与五档窗口](../dist/continue-qa/turns/run.log)和[样式与动效](../dist/continue-qa/style/run.log)通过。未调用线上模型，未打包或发布。

## 2026-12-22 · 中文预编辑时用加减键切换指令 · 本地源码

- [隔离复现](../dist/slash-ime-qa/before/run.log)中，输入法把加号并入待选拼音，输入框显示 /s+，选择未移动。[斜杠菜单](../desktop/slash-menu.js)现在兼容 Process/229 按键和输入法直接更新预编辑文本两条路径，同次操作仅计一次。匹配列表打开时首次按加减键会结束选字并留下原始搜索拼音。可继续切换并按 Tab 填充。菜单外的符号输入不变。
- [Electron 专项](../scripts/test-slash.cjs)用 Chromium 预编辑接口和本机模拟模型服务验证 /s+、/s-、/s+-、键盘与预编辑事件同时到达、全角符号、小键盘、直接上屏、中英文混排、普通字符、继续填充和鼠标选择。浅色 100%、125% 和深色减少动效 150%、200% 各通过 14 组。实测截图包括[预编辑](../dist/slash-ime-qa/light-100/light/ime.png)和[按加号后](../dist/slash-ime-qa/dark-150/dark/ime-plus.png)。[单元与长任务检查](../dist/slash-ime-qa/unit.log)通过 244 项。未连接用户的实际输入法，未打包。

## 2026-12-22 · 斜杠菜单快捷键与连续填充 · 本地源码

- [输入菜单](../desktop/slash-menu.js)将键盘和底部键帽接入同一操作。+、=、PgUp、↑ 选择上一项，−、PgDn、↓ 选择下一项。支持主键盘与数字小键盘、首尾循环和长按。Tab 保留检索结果、光标焦点、选中行及滚动位置，再次填充只替换上一次的指令。二级菜单中 Tab 不执行选项。中文预编辑期间保留输入法的候选操作。
- [键位专项](../scripts/slash-keys.cjs)由[隔离桌面测试](../scripts/test-slash.cjs)运行，包含真实鼠标点击、Chromium 键盘与预编辑事件、普通字符、组合键、302 px 宽菜单、附件与技能保留。浅色 100%、125% 和深色减少动效 150%、200% 各通过 12 组。150% 首轮与另一测试窗口启动重叠，菜单失焦关闭，[独立复测](../dist/slash-keys-qa/dark-150-retest/run.log)通过。[单元与长任务](../dist/slash-keys-qa/unit.log)通过 244 项，[样式矩阵和动效](../dist/slash-keys-qa/style/run.log)通过。未打包。
- 本机截图包括[已填充](../dist/slash-keys-qa/dark-150-retest/dark/filled.png)、[窄窗](../dist/slash-keys-qa/light-100/light/narrow.png)和[中文预编辑](../dist/slash-keys-qa/light-100/light/ime.png)。

## 2026-12-22 · 分组斜杠指令与中文预编辑 · 本地源码

- [指令与检索](../desktop/slash-rules.js)登记 29 项，结合[真实会话能力](../desktop/slash-actions.js)筛选。[输入菜单](../desktop/slash-menu.js)保留最近三项，技能按当前助手或模式读取。拼音索引使用本地 pinyin-pro，预编辑只归一化查询词。自定义提示词和最近项保存在本机。技能以可移除标签加入草稿，发送时复核启用状态并按文本附件附上正文。会话目标随普通请求发送，可点标签移除。
- [独立请求](../desktop/side-request.cjs)用当前模型和近期对话文字，遇最近一次压缩时包含摘要，历史最多估算 32,000 Token，并按实际窗口缩减。旁问、计划草案和审查均不向主会话写入消息，不调用工具。确认计划后才通过常规发送与审批流程执行。审查读取工作台的 Git 状态、未暂存及已暂存差异，沿用脱敏与截断，未跟踪文件仅提供路径。回退复用文件检查点、范围确认、冲突检查和反向检查点，不重置仓库或删除会话。
- [隔离桌面专项](../scripts/test-slash.cjs)在浅色 100%、125% 及深色减少动效 150%、200% 各通过 10 组。Chromium Input.imeSetComposition 覆盖预编辑、上屏、取消与鼠标选择，核对 p'l、m'x、q'x、y's。使用本机模拟模型服务，临时仓库验证实际 Git 差异、回退取消和确认。未接入线上模型或物理输入法候选窗，未打包。
- [单元与长任务](../dist/slash-v2-qa/unit.log)通过 244 项，[常规桌面](../dist/slash-v2-qa/smoke/run.log)通过 25 组，[交互专项](../dist/slash-v2-qa/ux/run.log)通过 11 组，[对话操作](../dist/slash-v2-qa/chat/run.log)通过 9 组，[样式矩阵与动效](../dist/slash-v2-qa/style/run.log)通过。截图包括[深色菜单](../dist/slash-v2-qa/dark-150/dark/recent.png)、[中文预编辑](../dist/slash-v2-qa/light-100/light/ime.png)、[窄窗](../dist/slash-v2-qa/dark-150/dark/narrow.png)、[计划确认](../dist/slash-v2-qa/light-100/light/plan.png)和[文件回退](../dist/slash-v2-qa/dark-150/dark/rewind.png)。

## 2026-12-22 · 报错原文紧凑布局 · 本地源码

- 展开报错后，原文以等宽纯文本显示，复制按钮在灰底块内靠右、垂直居中。右边距从 12 px 调整为 8 px，与单行报错悬浮时的上下留白对齐。长报错只滚动文字区。收起后隐藏按钮。复制内容保留中文提示、错误码和脱敏原文。
- [操作专项](../scripts/test-message-actions.cjs)在浅色 100%、125% 和深色 150%、200% 下各通过 9 组检查，覆盖按钮位置、键盘操作、窄窗、长文本滚动、历史重开与连续中断。测试使用隔离目录和本地模拟服务，拦截剪贴板写入。[单元测试与长任务检查](../dist/error-copy-inset-qa/unit.log)通过 241 项。未打包。
- 本机截图包括[复制按钮悬浮](../dist/error-copy-inset-qa/dark-150/dark/copy-hover.png)、[深色展开](../dist/error-copy-inset-qa/dark-150/dark/tool-abort-expanded.png)和[浅色窄窗](../dist/error-copy-inset-qa/light-100/light/narrow-expanded.png)。

## 2026-12-22 · 错误详情使用正文代码块 · 本地源码

- 收起时只显示中文提示、错误码与箭头。展开后使用正文的纯文本代码块和工具栏，复制内容保留中文摘要、错误码和脱敏原文。服务返回的内容直接作为文本写入，不解析为 Markdown 或 HTML。压缩失败提示使用相同控件。
- [操作专项](../scripts/test-message-actions.cjs)核对正文与报错代码块的字体、颜色、背景、圆角、留白、折行和定位，覆盖键盘开合、复制、代码折叠、自动换行、760 × 550 窄窗与历史重开。[单元测试与长任务检查](../dist/error-codeblock-qa/unit.log)通过 241 项。使用隔离目录、本地模拟服务和拦截的剪贴板写入，未打包。
- 本机截图包括[收起](../dist/error-codeblock-qa/dark-150/dark/tool-abort.png)、[展开](../dist/error-codeblock-qa/dark-150/dark/tool-abort-expanded.png)和[窄窗](../dist/error-codeblock-qa/light-100/light/narrow-expanded.png)。


## 2026-12-22 · 错误原文折叠与复制 · 本地源码

- 对话错误、发送失败、引擎断开和压缩失败共用错误行。默认显示中文说明和错误码，展开后按纯文本显示收到的原文。各条独立开合。复制内容包含中文摘要、错误码和同一份原文。显示和复制前遮蔽可识别的凭据，聊天存档保持原样。服务未提供原文时仅展示可用的停止原因或缺失提示。
- [241 项测试](../dist/error-disclosure-qa/unit.log)通过。[操作专项](../scripts/test-message-actions.cjs)在浅色 100%、125% 和深色减少动效 150%、200% 验证展开与收起、键盘 Enter、独立复制、重开记录和压缩重试入口。使用临时会话与本机模拟服务，拦截剪贴板写入并逐字核对。首轮发现点击错误码会弹出引用，已修正并增加回归断言。键盘测试补齐 Enter 的字符事件后通过。
- 本机截图包括[默认收起](../dist/error-disclosure-qa/dark-150/dark/http-401.png)、[展开和复制反馈](../dist/error-disclosure-qa/dark-150/dark/http-401-expanded.png)及[窄窗](../dist/error-disclosure-qa/light-100/light/narrow-expanded.png)。未重新打包或发布。

## 2026-12-22 · 对话请求报错与诊断码 · 本地源码

[错误提示](../desktop/chat-errors.js)用于对话历史、发送失败、运行中的连接异常和压缩失败。历史数据保持原样。请求报错行支持选择复制。服务端 HTTP 状态与业务码可以并列显示。网络层有明确错误码时保留，例如 ECONNRESET。PI_ 前缀是客户端的诊断分类，不能据此推断服务器是否计费或工具是否已经执行。

| 诊断码 | 含义与排查方向 |
| --- | --- |
| PI_ABORTED、PI_PAUSED | 请求中断、主动暂停。先确认最后的工具记录和磁盘状态。 |
| PI_TIMEOUT、PI_NETWORK | 缺少更具体错误码的超时、连接异常。检查网络、代理和服务可用性。 |
| PI_AUTH、PI_QUOTA、PI_RATE_LIMIT | 登录或密钥、额度、请求频率。检查对应服务商的设置。 |
| PI_CONTEXT_LIMIT、PI_NO_HISTORY、PI_COMPACTION_FAILED | 上下文过长、没有足够历史可压缩、压缩失败。检查可用窗口和摘要预算。 |
| PI_ENGINE_EXIT、PI_SEND_FAILED、PI_REQUEST_FAILED | 引擎断开、发送失败、无法进一步归类的请求失败。检查本机运行状态和模型配置。 |

[240 项测试](../dist/chat-errors-qa/unit.log)通过。隔离环境验证两种取消提示、[工具后中断](../dist/chat-errors-qa/dark/dark/tool-abort.png)、[本机回环 401](../dist/chat-errors-qa/light-125/light/http-401.png)、登录设置入口和历史重开。浅色 100%、125% 及深色减少动效 150%、200% 通过。未访问在线服务或打包。


## 2026-12-22 · 中断后保留上一条完整回复的操作与详情

- 生成停止后，若本轮未获得完整回复，保留最近成功回复的快捷按钮和用量、时间详情。已输出部分文字的中断回复也不会替代它。下一轮成功后，旧回复回到悬停显示。
- [236 项测试](../dist/chat-abort-qa/unit.log)通过。[消息操作专项](../scripts/test-message-actions.cjs)验证了真实停止按钮、连续中断、历史重开以及后续成功。浅色 100%、125% 和深色减少动效 150%、200% 通过。另在 125% 与 200% 用构造记录复验[工具执行后中断](../dist/chat-abort-qa/dark-200/dark/tool-abort.png)和末尾仅有提问的情况。使用本机模拟服务，未打包。

## 2026-12-22 · 消息操作悬停 · 本地源码

- 最新一轮的最终回复常显六个快捷按钮，保留复制偏好与运行时操作限制。历史回复按钮、全部回复的底部详情及用户消息的时间和按钮随悬停或键盘聚焦显示。用户消息的时间排在四个按钮左侧。上方的过程折叠入口保持原样。
- [操作专项](../scripts/test-message-actions.cjs)在[浅色](../dist/message-hover-qa/actions/run.log)和[深色减少动效](../dist/message-hover-qa/actions-dark/run.log)下复核两轮消息相互独立、移入按钮、Tab 导航、复制偏好、历史重开和布局稳定。[桌面对话专项](../scripts/test-chat-turns.cjs)通过浅色 100%、125% 和深色减少动效 150%、200%，每档检查五种窗口尺寸。另有 [235 项测试](../dist/message-hover-qa/unit.log)通过。
- 本机截图包括[两轮默认状态](../dist/message-hover-qa/actions/light/two-turns.png)、[历史回复悬停](../dist/message-hover-qa/actions/light/history-hover.png)、[用户消息悬停](../dist/message-hover-qa/dark/user-hover.png)与[最新回复悬停](../dist/message-hover-qa/dark/answer-hover.png)。使用隔离资料和回环服务，未打包或发布。

## 2026-12-22 · 对话过程折叠与时间 · 本地源码

- [对话分组](../desktop/chat-turns.js)按用户消息划分请求，备用重试标记留在原轮。按助手消息内的调用顺序显示工具，结果按调用 ID 回填。工作时逐条显示进展和调用，完成后只在有可展开内容时显示「用时」入口。搜索和目录可以定位折叠中的正文。用户消息保留原有操作，最终回复保留操作与用量。生成速度默认显示，沿用已经保存的显式偏好。
- 发送时间来自用户消息。完成时间取最后一条回复的开始时间加实测时长，整轮用时包含工具与等待时间。SDK 缺少时长时可读取同一事件的本机计时。缺少可靠时间时不补造时刻，停止和报错不标记完成。参见[布局和动效](motion.md#聊天反馈)。
- [单元和长任务检查](../dist/chat-turns-qa/unit.log)共 235 项，[常规桌面复测](../dist/chat-turns-qa/regular-retest/run.log)25 组，[交互专项](../dist/chat-turns-qa/ux/run.log)11 组，[命令与工具专项](../dist/chat-turns-qa/slash/run.log)7 组通过。包括同毫秒事件、跨午夜、工具结果乱序、等待审批、拒绝与允许、重发、编辑及分支。
- [桌面对话专项](../scripts/test-chat-turns.cjs)使用隔离用户目录、本机模拟服务和 Pi RPC，检查并行和连续读取、运行中返回、历史重开、两级折叠、时间、搜索及各段间距。浅色常规和深色减少动效均通过四档缩放及五种窗口尺寸的布局断言。另检查了[浅色快捷操作](../dist/chat-turns-qa/buttons-light-retest/run.log)与[深色快捷操作](../dist/chat-turns-qa/buttons-dark-retest/run.log)。[本机图集](../dist/chat-turns-qa/index.html)包含 68 张截图。
- 复测可用 Electron 运行 `scripts/test-chat-turns.cjs --smoke` 或 `scripts/test-message-actions.cjs --smoke`，设置 `PI_TEST_OUTPUT` 指向独立目录，逐档传入 `--force-device-scale-factor`。深色减少动效追加 `--smoke-dark --force-prefers-reduced-motion`。各进程独立运行。附件失焦和深色 Tab 检查各遇到一次超时，补充测试窗口焦点准备后原断言通过。未调用在线模型，未重新打包或发布。

## 上下文试用与候选版

后续源码验收见 [I–L 内部试用](context-trial.md)。`node scripts/context-source.cjs status` 只读检查当前源码目录的试用标记和汇总。开发者命令 `enable`、`disable` 仅修改当前源码目录，下次启动源码版生效。运行中请用设置里的开关，避免正在运行的窗口仍沿用旧值。清空 `dist` 会移除该标记和本地试用统计。不要将它们复制到其他项目或安装包中。

2.0.3 是本地候选版。[上下文验收](context-release-h.md)记录自动续接、真实模型对照、回退方式和发布范围。离线回归运行 `npm run test:context-release`，不会调用付费网关。

## 2.0.2 已发布版本

Windows x64 与 ARM64 安装版、x64 便携版和校验清单见 [GitHub Release](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.2)。当前版本详见 [2.0.2 Windows 构建与验收](windows-2.0.2-qa.md)。此前 2.0.1 的验收记录分为 [x64 首批构建](windows-x64-2.0.1-qa.md) 和 [ARM64 补充构建](windows-arm64-2.0.1-qa.md)。旧版 [2.0.0 本地构建](windows-x64-qa.md) 仅供追溯。各节的构建状态和测试数均按当时的阶段记录。源码阶段详见[三项遗留问题复测](follow-up-qa.md)、[桌面试用问题验收](ux-qa.md)与[附件专项验收](attachments-qa.md)。此前的[项目复查与验收](audit-acceptance.md)、[复核清单](#开发预览版复核)与[验收报告](preview-validation.md)按当时构建保留。下表记录初次交付时各阶段的范围。

下文的开发预览阶段仅在本地实施，使用临时用户目录、项目副本与本机模拟服务。原始试用资料、临时配置、截图和测试日志仅供本地复核。每个版本完成后保存双主题 PNG、离线图集、检查记录并继续下一阶段。遵循 docs/motion.md。提交前以 git status 和本文件核对进度。

| 版本 | 工作项 | 状态 |
| --- | --- | --- |
| 1.7 | 上下文环、会话统计、三种压缩策略与摘要 | 四轮 Pi RPC 压缩实测，保留全部原文、压缩后空值和摘要 |
| 1.7 | 事件状态、工具时间线、公开摘要、每条回复指标 | 已实现，本地事件验证 |
| 1.7 | SQLite 用量、历史去重、价格、货币、趋势与导出 | 已实现，覆盖范围见[价格清单](model-pricing.csv) |
| 1.7 | 功能抽屉、异常与主题缩放回归、截图 | 桌面回归通过，100/125/150%，36 张图 |
| 1.8 | 工具执行前审批、项目策略、Diff 与冲突保护、修改前快照及撤销 | 临时项目实测拒绝、允许、只读、冲突及恢复，3 档缩放，26 张图 |
| 1.9 | 独立运行、并发限制、队列与追加、导航、收藏引用和版本比较 | 两会话切换与独立停止、队列及导航实测，3 档缩放，24 张图 |
| 1.10 | 联网、网页来源、MCP 和 Skills 按助手授权 | HTTPS 搜索和阅读、MCP 及本地 Markdown 引用，模拟服务，3 档缩放，12 张图 |
| 1.11 | 分层记忆、知识库与上下文管理 | 本地记忆、文档与预览引用通过三档缩放，6 张图 |
| 1.12 | 多模型对比、生成参数及故障转移 | 两路 Pi RPC 实测，参数保存与对比结果，3 档缩放，6 张图 |
| 1.13 | 文件树、预览、编辑、终端与 Git 工作台 | 临时 Git 项目与 PowerShell 实测，冲突和只读保护，3 档缩放，12 张图 |
| 2.0 | 定时任务、工作流、多智能体、记录、预算及配置同步 | 两步工作流实测，定时去重、预算和目录同步单测，3 档缩放，16 张图 |

验收范围包括 100%、125%、150% 显示缩放，短长对话、空数据、失败重试、中止重连、模式与会话切换、旧版迁移、导入导出和减少动态效果。跨架构保持相同源码和打包入口。

## 入口与执行边界

- 模型名称左边的圆环打开本会话上下文信息。设置中的使用统计读取本地 SQLite。主数据库仅记录标识、用量与时间等统计字段。导出 CSV 包含会话 ID。运行时从已有会话生成展示名称。历史导入按记录指纹去重，清空后忽略清空时间之前的记录。历史缺失的首字耗时和 Token 不能补算。DeepSeek 日期版历史缺价的处理见[模型库说明](model-catalog.md#flash-模型的费用估算)。
- [独立价格库](../desktop/official-prices.json)与模型库的 rates 字段按完整 ID 合并，手动价格优先。支持三档上下文、分时和按日期调价。原币种可为美元、人民币或印度卢比。来源、覆盖范围和缺失项见[模型库说明](model-catalog.md)。`npm run test:unit` 会遍历模型库，验证参数、单价、去重、汇总、跨币种换算和 SQLite 重启读回。
- 输入框的圆环将快捷调整写入当前会话的 `quickWindows`，并更新新会话默认值中对应的提供商和模型。会话切换只读取记录。设置页会分别列出配置偏好和当前会话实际生效的窗口。未调整的模型沿用设置页的模型、模式和全局规则。新分支继承来源会话，独立修改。可运行 `node scripts/test-session-settings.cjs` 验证双窗口和重启后的实际请求上限。
- 编程权限由会话记录和项目标识共同确定，同项目新会话继承上次手动选择。旧版会话在项目默认值改变前保留原值。本机加密恢复点会保存会话权限。还原时核对项目和便携版配置标识，记录缺失或不匹配时改为逐项确认。外部备份不传递授权，覆盖同一项目的同一会话时保留本机权限。跨项目移动和便携版迁移不携带原会话授权。允许本会话指当前 Pi 进程内同类工具，再次打开会话可能需要重新批准。只读模式不会隔离本机读取。项目外直接文件写入及不支持检查点的文件会被拦截。快照使用 Electron 本机加密。命令扫描最多 1500 项、约 12 MB，排除依赖、构建目录及环境文件等。命令并非沙盒运行，不能撤销外部副作用。多文件恢复先统一检查，逐个替换，遇到竞争写入可能部分完成。
- 右上角打开对话目录或后台任务。默认并发 3，可设 1–6。阅读位置和收藏标签保存在本地。只有文本可加入跟进队列或作为追加指令。切换不是停止，关闭所属窗口会结束窗口内的运行。
- 工作工具提供联网搜索、网页读取、MCP、技能、资料、模型、任务和同步。搜索需提供启用 JSON 的 SearXNG 接口。网页只提取静态文本。MCP 支持本地 stdio 进程和 [2025-06-18 Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)，远程可配置加密保存的 Bearer 令牌。启用模型调用需要按助手或模式授权，工具请求需单次批准。技能支持手动选择本地 Markdown 或从 GitHub 文件链接下载。资料采用关键词和本地字符向量检索，选择后插入草稿。
- 模型对比开启两个独立的聊天会话，对比和普通聊天均可配置备用模型。失败前已收到部分输出、触发工具或用户停止时不自动重试。手动参数由提供商实际支持情况决定。工作台仅在已关联的编程项目开放。预览和保存限 2 MB 以内的 UTF-8 文件，终端为一次性 PowerShell 命令，Git 支持状态、暂存与未暂存差异查看。
- 多助手流程串行执行 1–8 步，每步独立无工具聊天，接收前一步前 24000 个字符。按本机时间每天运行，默认不启用，仅客户端运行期间触发，不补跑。正数预算在步骤间检查，单次请求可能超额。同步通过两台设备共用的目录手动交换偏好，不含账户、密钥、聊天、授权、任务与资料。同步文件由用户选择的目录服务传输，本应用不提供云端账户。
- 未使用真实计费、远端 MCP 或跨设备云服务。Windows 本机 x64 验证，保留 ARM64 构建配置，未进行 ARM64 真机验证。

## 复测

复拍当前累积版前，在 PowerShell 设置 `$env:PI_REVIEW_FINAL='1'`，输出改为 `dist/preview-review`。旧版截图留在原目录。

在仓库根目录执行 `npm.cmd test`。用 `.\node_modules\electron\dist\electron.exe scripts/test-compact.cjs --smoke` 验证实际 Pi 压缩。截图脚本仅允许临时配置和本机测试服务。PowerShell 示例

```powershell
foreach ($version in '1.7','1.8','1.9','1.10','1.11','1.12','1.13','2.0') {
  $env:PI_REVIEW_VERSION = $version
  foreach ($scale in '1','1.25','1.5') {
    & .\node_modules\electron\dist\electron.exe scripts/review.cjs --smoke --force-device-scale-factor=$scale --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling | Out-Host
    if ($LASTEXITCODE) { throw "截图失败 $version / $scale" }
  }
  node scripts/gallery.cjs $version
}
Remove-Item Env:PI_REVIEW_VERSION
node scripts/gallery.cjs
```

本地截图与图集放在 `dist/review`，仅用于产品验收。文档中的版本表示实施阶段。当前工作区是累积的开发版本，未建立发布标签。

## 初次核对结果

- `node --test desktop/*.test.cjs` 共 60 项通过，含后台压缩分流、备用模型单次切换与中止保护、目录交换白名单、预算、审批和变更冲突。常规桌面回归及 `--smoke-dark --force-prefers-reduced-motion` 已通过。悬停测试在关闭弹窗后会重新将鼠标移出再移入。
- 已复测实际 Pi 压缩。4 轮输入与回答仍可查阅，原记录后追加摘要。压缩后使用率与已用数量返回空值。后台触发询问时，在重新进入会话后显示。自动化与对比任务不额外触发自定义压缩。
- 图集共 138 个主题与界面组合，三档缩放合计 414 份 PNG。使用 `.\node_modules\electron\dist\electron.exe scripts/test-gallery.cjs` 验证总图集的筛选、原图切换和放大翻页。版本目录保留各阶段拍摄的实际客户端状态，界面会随开发阶段变化。

## 开发预览版复核

此前表格仅记录各阶段已演示范围。以下清单单独核对，未经验证的能力不作为发布承诺。

- [x] 第一阶段。新增失败用例后修复会话事件重复、分组、缺失计量、队列副本与预算。见 `desktop/preview.test.cjs` 和 `scripts/review-1.9.cjs`。
- [x] 第二阶段。接入价格规则、普通聊天备用模型、单次批准外部工具、MCP、技能、记忆、文档、参数和工作流恢复。支持的协议、实现限制和缺失项见报告。
- [x] 第三阶段。当前客户端双主题、三档缩放、窄窗、显隐和切换验证。图集含 170 个界面与主题组合共 510 张 PNG。
- [x] 第四阶段。隔离升级、回归、x64 与 ARM64 构建及安装包解包核对。两架构的安装与卸载、ARM64 真机、远程认证及真实账单仍待外部验证。
- [ ] 高级 Git 写操作、多智能体并发编排、语义嵌入检索、无损冻结及续接远端流、跨设备在线自动同步暂未实现。


## 2026-12-19 消息可靠性与界面复验

本轮保持 2.0.0 开发预览版版本号。下列结果针对本地源码。此前构建的安装包没有包含本轮修复。后续构建记录见下文及[2.0.0 本地归档](windows-x64-qa.md)。

- [x] 停止与队列编辑同时发生时保存完整的预期序列，核对两类消息、多窗口、后台暂停、断线、恢复到草稿和明确清空。
- [x] 只对已结束的工作流历史执行 100 条限制，验证重启、计划触发、手动恢复和未知结果处理。
- [x] 按事件标识核对同毫秒消息各自的用量、速度、费用及交互目标，覆盖旧记录、分支、导入和跨窗口操作。
- [x] 修正快速关闭再打开提示时保存失效、手动暂停误报失败等问题。隔离拍摄 157 种状态，双主题、三档缩放共 942 张 PNG，检查图集和压缩包。

详见[专项验收报告与运行日志](reliability-qa.md)和[本轮离线图集](../dist/qa-final/Pi-Desktop-2.0-QA/index.html)。未连接真实付费服务、覆盖日常安装或发布新版本。

## 2026-12-19 发布前界面复验

- [x] 小窗多行输入框按完整行数限制高度，验证末行、文末、手动滚动、删除与缩放。
- [x] 并行模型对比接入安全 Markdown 和独立代码块，修正 Pi 重试后重复显示部分回答。复测工作流暂停、队列停止、同毫秒统计与交互修复。
- [x] 工作工具选择气泡、时钟输入、步骤分隔及多行输入统一。双主题、三档缩放共 161 种状态、966 张 PNG。
- [x] Windows x64、ARM64 本地安装包重新构建，核对版本、架构、桌面源码和 SHA-256。
- [ ] 真实安装及覆盖升级、ARM64 真机、实际外部服务以及跨设备联调待专用环境验收。

[发布前验收报告](preflight-qa.md) · [最新离线图集](../dist/preflight/Pi-Desktop-2.0-QA/index.html)

## 2026-12-19 本机离线补充验收

- [x] 核对新旧两个版本的四个 NSIS 归档、更新器、Windows 临时快捷方式与图标。
- [x] 用旧版生成会话和加密配置，由新版继续会话并重启复核。验证双资料目录同步、HTTPS 和本地 MCP，以及强制结束子进程后的恢复。
- [ ] 隔离 Windows 实际安装、覆盖升级及卸载，ARM64 真机和真实服务验收仍需外部条件。本轮未发布。

[补充验收证据与复测命令](local-release-check.md)

## 2026-12-19 界面专项复验

- [x] 统一动态弹窗退出、设置抽屉、表单选择框、并行代码工具栏和技能菜单，复核快速重开及缩放变化。
- [x] 93 项单元测试、31 组常规桌面检查、25 组深色减少动效检查通过。重新采集双主题四档缩放下的 1,344 张截图，见[本轮验收记录](style-qa.md)。
- [ ] 该阶段的安装包未包含当时的变动。后续已完成本地 x64 重建，隔离 Windows 与目标硬件验收仍待完成。

## 2026-12-19 公共控件与异步交互复验

- [x] 统一弹窗标题栏、主操作按钮和统计汇总卡，固定顶部工具尺寸并让数量角标独立过渡。
- [x] 工作工具七页按访问和请求顺序提交，动态编辑器退出时隔离旧字段，模型与回答版本共用安全 Markdown 和双栏代码交互。
- [x] 修正进度刷新后工作流暂停入口未更新、后台暂停或停止时进程提前回收。增加回执顺序回归。
- [x] 94 项单元、31 组常规桌面及 25 组独立运行的深色减少动效回归通过。175 种状态共 1,400 张新截图及复现、重跑和限制详见[本轮验收记录](polish-qa.md)。
- [ ] 该阶段只验收源码，后续已生成 [x64 安装包与便携版](windows-x64-qa.md)。隔离 Windows 安装与升级、ARM64 真机、多屏、真实服务及跨设备验收仍待具备条件。未提交、推送或发布。

## 2026-12-19 滚动布局与确认交互专项

- [x] 修正长短列表宽度差，实测四档缩放下 MCP 顶部开关右沿位移均为零。表单选项和技能气泡保留滚动及焦点行为。
- [x] 危险操作采用语义配置，MCP 与 Skills 仅在原位确认后移除。确认框快速重开保留旧框退出，审批路径可选中复制。
- [x] 连续数值显示在选中块内并避让相邻刻度，回答版本与并行模型对比共用代码层级和分隔线。
- [x] 94 项单元测试、31 组常规桌面检查、25 组深色减少动效检查通过。[本轮验收记录](detail-qa.md)列出 182 种状态与 1,456 张新截图、专项回归和验证边界。
- [ ] 尚未进行发布构建、隔离系统安装升级、ARM64 真机、真实服务及跨设备验证。本轮只在本地执行。

## 2026-12-20 滑块、对比布局与键盘提示

- [x] 修复选中块静止点击和轻微位移误改值，验证附件、音量和超过 100 行的折叠值在设置页重新打开后保持。
- [x] 对比栏稳定轨道计入两侧 12 CSS px 留白，压缩阈值行与策略控件对齐。键盘导航提示保持到鼠标移动，选择框与运行详情的箭头固定中心旋转。
- [x] [验收记录](precision-qa.md)包含 94 项单元、31 组常规桌面、25 组深色减少动效重跑、125 次新增专项检查、窗口矩阵和逐帧证据。189 种状态共 1,512 张原图，已验证离线图集和归档内容。
- [ ] 仍待独立发布构建及隔离 Windows 安装、升级、卸载和真机验收。未发布。

## 2026-12-20 原位确认、用量与主题一致性

- [x] 删除、归档和移除共用指针保护。侧栏和管理页同步显示项目影响范围，移动前重新核对会话成员和归档数。
- [x] 回复、用量统计、模型对比与工作流共用缺失计量规则。区分无请求、确认零值、未知与部分已知。更新和备份使用应用版本。
- [x] 实心文字操作与思考强度选中项统一对比度。上下文气泡沿用选择菜单的圆角、阴影、间距及开合动效。
- [x] [本轮验收](consistency-qa.md)记录 96 项单元测试、31 组常规桌面与 25 组减少动效检查，18 次专项进程全部通过。11 类 197 种状态共 1,576 张原图已完成解码与归档校验。
- [ ] 仅在独立 x64 解包目录核对版本，安装与升级、ARM64、多屏真机及真实服务等验证仍待独立环境。未发布。

## 2026-12-20 功能复查与便携候选版

- [x] 按[30 项验收清单](audit-acceptance.md)处理数据迁移、删除与恢复、工作流、设置入口、收藏与草稿、工具、工作台及便携环境。保留原发布包。
- [x] 本地通过 121 项单元测试、31 组常规检查与 25 组深色减少动效检查。新增界面复测四档缩放。[离线图集](../dist/audit-qa/index.html)共 146 张截图。
- [x] 通过旧版资料升级与两份隔离配置的五次启动检查。x64 便携 ZIP 跨盘往返验证覆盖项目记忆、Git Bash、离线 pip 和项目独立依赖目录。
- [ ] 仍待实际移动介质、不同电脑、安装升级卸载、ARM64 与外部服务验证。未签名，未发布。

## 可用上下文窗口 · 本地开发

- [x] 全局默认、模式与提供商模型分层设置，支持固定 Token 数、百分比及显式跟随模型。入口覆盖功能与偏好、模型高级参数和圆环气泡。
- [x] 发送前预检、最终请求体预算、压缩摘要预算、超限提醒、累计用量分离及配置迁移。详见[使用说明](context-window.md)与[隔离验收记录](context-window-qa.md)。
- [x] 复验上下文窗口交互。修复重复选择、单位往返精度、多窗口草稿和乱序回执，统一读数、状态色、五挡百分比及展开动效。132 项单元、31 组常规桌面和 25 组深色减少动效检查通过。[本轮图集](../dist/window-qa/interaction/index.html)含 36 种状态、288 张新截图。
- [ ] 真实供应商计量偏差、ARM64 实机及现有安装升级尚未实测。本轮不发布。

## 编程权限气泡 · 本地开发

- [x] 编程模式下，点击输入框左侧的权限按钮，在按钮上方查看工作目录并选择权限。四档权限按会话保存，选择「完全访问」仍需二次确认。
- [x] 在隔离项目中验证键盘选择、外点关闭、取消授权、审批期间禁用选项和 Esc 收起气泡。复测入口为 `scripts/review-1.8.cjs` 和 `scripts/test-exit.cjs`。[本轮图集](../dist/permission-qa/Pi-Desktop-2.0-QA/index.html)包含双主题、四档缩放下的权限、审批和文件变更截图。
## 附件重设计 · 本地开发

- [x] 加号菜单、系统多选、拖放和剪贴板共用附件校验。支持最近使用、文件夹筛选、附件管理、长文本还原及知识库转存和引用。
- [x] PDF、Office、EPUB、ZIP、网页文本、源码与图片在本机预览。支持按页或工作表选取、Windows OCR、图片能力检查和发送前预算。音视频只在本机播放，可引用视频帧或字幕。
- [x] 查阅和编程项目支持按 # 引用相对路径清单和文件行。编程可引用工作台的 Git 差异和最近终端输出。按会话恢复失败请求中的待发附件。
- [x] 151 项单元、31 组常规桌面、25 组深色减少动效回归。四档缩放每档 15 组专项检查通过，[离线图集](../dist/attachments-qa/index.html)收录 148 张 PNG。见[使用说明](attachments.md)与[验收记录](attachments-qa.md)。
- [ ] 未进行 ARM64 真机、真实提供商和安装升级验证。附件专项当时仅验收源码，后续已随 [x64 批次 231701](windows-x64-qa.md) 打包，未发布。

## 桌面试用反馈 · 11 项

- [x] 新项目草稿按模式、项目、助手及会话隔离。验证解析跨项目完成和后台请求失败。默认关闭前汇总窗口内无法恢复的草稿和附件，保留本地文字恢复偏好。
- [x] TXT 说明实际发送全文，部分选择预览显示勾选内容。已发送附件支持折叠、展开、单独替换和移除，核对分支、搜索和请求内容。内置选择器双击保留多选。
- [x] 查阅和编程发送前显示当前项目和目录入口。切换时可主动关联查阅项目。工具行、对话与运行中心同步审批状态。撤销前按操作类型列明磁盘影响。
- [x] 无模型时直接引导配置并返回原草稿，用户主动发送。两个模型入口共用分词匹配与精确 ID 优先规则。会话搜索支持首项、上下键、回车定位和组词保护。
- [x] 完整单元 157 项、常规桌面 31 组、深色减少动效 25 组、附件复测 15 组。双主题四档缩放每档通过 11 组桌面专项，覆盖五档项目窗口。[验收记录与复测命令](ux-qa.md) · [离线图集](../dist/ux-qa/index.html)

## 三项遗留问题 · 本地源码

- [x] 整轮撤销与恢复按当前检查点的新增、修改、删除推导实际操作。多种操作并存时汇总数量并分组展示对应路径。验证取消、外部冲突、实际写入和反向恢复。
- [x] 通过 Pi 的自定义条目单独持久化附件记录，不修改发送文本。按直接父条目、记录与原文摘要、长度和文件头核对。旧会话或记录不完整时保留完整文字。分支、编辑、重发、搜索和聊天备份共用同一份边界信息。
- [x] 无可用思考档位时隐藏控件，清除弹层和选择器。对可重新开启思考的模型保留「关闭」选项。复测模型、模式、助手切换和偏好恢复。
- [x] 单元 161 项、常规桌面 31 组、深色减少动效 25 组、附件专项 15 组。三个独立进程验证备份和导入。双主题四档缩放每档通过 14 组连续操作。[复测记录](follow-up-qa.md) · [280 张原图](../dist/follow-up-qa/index.html)
- [x] 本节复测时保留了原构建。后续已将三项修复纳入 [Windows x64 安装包与便携版](windows-x64-qa.md)，并核对解包后的代码和实际交互。

## 思考控件按模型能力显示

- [x] 无模型、不支持思考或只启用「关闭」时，隐藏输入框的整个思考控件，清除焦点入口、弹层和滚轮选择状态。支持开关的模型可在原处关闭并重新开启。
- [x] 强制思考或不提供关闭档的模型，输入框菜单、滚轮和助手默认档位均不提供「关闭」。助手切换模型时重新生成选项，失效的关闭偏好回到「跟随」。主进程拒绝不支持的档位。
- [x] 模型编辑器依据模型库匹配结果隐藏不可选的关闭档，保存时排除隐藏项。未识别的自定义模型仍可手工设置。覆盖切换模型、助手、模式、恢复偏好及旧配置兼容。回归入口见[规则单测](../desktop/ux-rules.test.cjs)、[提供商单测](../desktop/providers.test.cjs)和[思考专项](../scripts/test-effort.cjs)。

## 2026-12-20 Windows x64 构建与验收

- [x] 沿用 Pi Desktop 2.0.0，在独立目录构建批次 `20261220-231701`。从最终 NSIS 和便携 ZIP 解包，对照构建时源码、资源和 x64 原生模块。新旧两批产物的摘要均与各自清单相符。
- [x] 源码单元 163 项通过。从 NSIS 解出的原始程序通过 25 组常规检查。临时测试入口通过 14 组交互、3 组深色减少动效思考专项及三个进程的草稿验证。
- [x] 直接运行便携程序验证解锁、重启与近期修复。另用临时副本完成 E → C → E 跨盘回归。参见[完整验收归档与本地证据](windows-x64-qa.md)和[便携版验收](portable-qa.md)。
- [ ] 未签名、未发布。仍待隔离系统实际安装、升级、卸载，以及真实 U 盘弹出、跨电脑、ARM64 真机与真实提供商验证。

## 2026-12-20 · Pi Desktop 2.0.1 发布验收

- [x] 更新应用版本、锁文件、下载链接、附件与便携说明。首批构建 Windows x64 NSIS 和便携 ZIP，生成 SHA-256 清单。ARM64 随后在同一版本补充发布。
- [x] 163 项单元、NSIS 解包后 25 组常规、14 组交互、3 组深色减少动效思考专项、三进程草稿验证通过。便携原始程序和 E → C → E 跨盘测试通过。旧版更新器已核对 2.0.1 安装包，使用模拟安装回调。详见[2.0.1 发布验收](windows-x64-2.0.1-qa.md)。
- [ ] 两版未签名。仍待独立系统实际安装、升级和卸载，以及不同电脑、真实 U 盘弹出和真实模型服务验收。

## 2026-12-21 · Pi Desktop 2.0.1 补充 ARM64 安装版

- [x] 在同一 Release 增加 [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-arm64.exe)，[校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/SHA256SUMS.txt) 覆盖三个下载文件。保留 v2.0.1 标签及两份 x64 资产。
- [x] ARM64 暂存目录按打包清单复制资源，加入附件说明。核对 NSIS 解出的 20,340 个文件、应用版本与原生架构。163 项源码单元、x64 宿主上的 25 组共用桌面代码检查、模拟 ARM64 更新器验证通过。见 [ARM64 验收记录](windows-arm64-2.0.1-qa.md)。
- [ ] 安装包未签名。仍待 ARM64 真机启动、原生模块加载、安装、覆盖升级及卸载验证。

## 2026-12-21 · 新会话工作区 · 本地源码

- 查阅和编程的工作区行位于 `#center` 内、`#box` 前。草稿输入不改变显隐。首次提交时随 `active()` 收起，首条消息未建档就被拦截时恢复。若会话已保存，模型请求失败仍保留历史视图，附件可回到该会话重试。普通聊天和已有会话不占用工作区行的高度或键盘焦点。
- 入口和气泡左缘对齐输入框外沿，气泡与入口、入口与输入框各间隔 8 CSS px。按钮左内边距 12 px，右内边距 9 px。独立的 × 与按钮相隔 3 px，热区 24 × 24 px。悬浮、键盘聚焦时浅底只覆盖当前按钮，显示 × 时项目名和箭头保持原位。
- 使用原生 `popover="auto"` 和已有菜单动效。已关联时第一行是可选中的完整路径和复制图标，第二行是「切换工作区」。按内容定宽，最大 342 CSS px，长路径可换行。切换时在同一气泡中展示当前模式的项目，按勾选项定位。未关联时直接打开列表。用 `motion.measure()` 调整气泡尺寸，快速重开时由 `motion.cancel()` 停止上一页尺寸动画。减少动态效果时直接切换。
- × 调用 `openChat(null, chat.mode, info.root, false, false)`。重新打开默认工作目录，切换 Pi 进程、项目权限和草稿键，不覆盖上次项目偏好。未关联状态可选择当前模式已信任的项目，新目录仍须经过创建和信任流程。默认目录沿用该模式的工具规则，退出项目并不禁用全部文件访问。
- 本轮未打包或发布。详见[工作区验收记录](workspace-qa.md)和[本机图集](../dist/compact-qa/index.html)。

## 2026-12-21 · 独立会话标题模型 · 本地源码

- 「设置 → 模型服务 → 会话标题」使用当前启用的模型列表，支持名称、ID 和提供商搜索。默认关闭额外请求。选择结果写入当前配置的 `library.titleModel`，按提供商、模型 ID、协议和接口地址核对。不同模式共用设置。配置备份和偏好同步不传递开启状态。
- 新建的普通对话、查阅和编程会话在首条消息建档时保留原始名称和当时的模型选择。首轮成功后，[标题任务](../desktop/titles.cjs)在后台获取已校验的提问正文，最多 2,000 个 Unicode 码点。纯附件、自动任务和后续追问不触发。标题任务仅接收提问正文和模型配置，不读取会话记录、项目文件或助手提示词。
- [独立工作线程](../desktop/title-worker.mjs)使用 Pi 的 ModelRuntime，复用提供商协议、认证和模型请求头，单独限制输出，最多并行三个，其余排队。每个活动任务限时 30 秒，正常返回的请求按 `title` 类型计入用量。手动改名、关闭或更换标题模型、提供商配置变化、退出时取消相关任务。写入前复查原会话和原名，避免覆盖手动修改。回执到达时若侧栏正在编辑名称，延后刷新到菜单关闭。
- 测试入口为 [titles.test.cjs](../desktop/titles.test.cjs) 和 [test-titles.cjs](../scripts/test-titles.cjs)。使用临时用户目录、本地模拟服务和 Electron 的 `--smoke` 开关。未连接真实账户或外部模型。
- [169 项单元](../dist/titles-qa/unit.log)、[31 组常规桌面回归](../dist/titles-qa/regular.log)通过。补充侧栏改名保护和排队检查后，[浅色专项](../dist/titles-qa/titles.log)与[深色减少动效专项](../dist/titles-qa/titles-dark.log)均通过。核对不同模型的实际请求、使用统计、后续追问、页面重载、切换会话、正在编辑和已保存的手动名称、失败回退及关闭。示例见[选择模型](../dist/titles-qa/dark/selected.png)与[生成结果](../dist/titles-qa/dark/generated.png)。

## 2026-12-21 · 斜杠菜单与工具调用统计 · 本地源码

- [输入菜单](../desktop/studio.js)复用技能气泡、Lucide 和现有进退动效。以输入框左缘为锚点，保持 8 CSS px 间距，列表独立滚动。焦点留在输入框，列表标明当前选项。以单个 `/` 开头的短词触发筛选，正文中的斜杠、多段路径和无匹配的词保留常规输入行为。
- [资源接口](../desktop/studio.cjs)按会话核对助手或模式，只返回已启用技能的标题与正文。一次菜单交互只读取一次，收起或切换会话后忽略迟到的结果。鼠标点击或 Tab 插入技能正文或补全命令。回车插入技能或调用已选的桌面命令，保留上下文压缩确认。技能插入会同步到原有草稿，命令复用界面入口，不作为聊天请求发送。
- [工具记录](../desktop/insights.js)沿用每轮按调用 ID 合并的记录，仅对有结束结果且实际执行的工具计数。失败与成功并存时，摘要显示各自次数，失败次数使用主题危险色。等待授权、检查权限、运行中、未执行和已中断不算成功或失败。实时进度与历史重绘使用相同的统计逻辑。
- [资源单元测试](../desktop/studio.test.cjs)验证助手、模式、停用状态、数据范围和过期请求。[桌面专项](../scripts/test-slash.cjs)使用临时配置和本机模拟服务，按两批发出三个读取请求，核对真实工具执行结果、折叠、重开和下一轮独立计数。未执行、已中断和重复事件使用构造的历史记录验证。
- [170 项单元](../dist/slash-qa/unit.log)、[31 组常规桌面回归](../dist/slash-qa/regular.log)、[浅色 100%](../dist/slash-qa/slash.log)及[深色减少动效 150%](../dist/slash-qa/slash-dark.log)两轮专项各 7 组通过。覆盖 9 个命令入口、窄窗与长列表、中文输入法合成事件、关闭回车发送、生成时 Esc 收起菜单和无多余模型请求。见[本机离线图集](../dist/slash-qa/index.html)。未接入真实提供商，未打包或发布。

## 2026-12-21 · 文件修改记录气泡 · 本地源码

- 编程模式的「文件修改记录」和对话中的「最近修改」共用 `#changes-menu`。采用原生非模态气泡，在同一面板切换当前会话、项目历史搜索、行内与并排差异及文件预览。关闭时释放预览内容，切换会话后忽略过期查询。权限按钮和完全访问说明颜色规则见[动效与布局规范](motion.md)。
- 单文件和整轮撤销、恢复沿用原有确认与冲突保护。确认前暂时收起气泡，取消或发生冲突后回到原页面。未修改权限、检查点存储与磁盘操作逻辑。
- 在临时用户目录、临时项目和本机模拟服务下通过 [170 项单元测试](../dist/changes-bubble-qa/unit.log)、[14 组交互回归](../dist/changes-bubble-qa/ux.log)及[退出动效检查](../dist/changes-bubble-qa/exit.log)。[100% 常规动效](../dist/changes-bubble-qa/review.log)和[150% 减少动效](../dist/changes-bubble-qa/reduced.log)均覆盖双主题、760 × 550 窄窗、开合定位、焦点、项目检索、差异和冲突，详见 [76 张本机验收截图](../dist/changes-bubble-qa/index.html)。未重新打包或发布。

## 2026-12-21 · Pi Desktop 2.0.2 Windows 发布

- 本版包含上述本地源码阶段的工作区、标题模型、斜杠菜单、工具统计、最新消息复制按钮、编程权限警示色及文件修改记录气泡。打包资源和下载链接同步到 v2.0.2。早期记录的「未打包」描述适用于当时阶段。
- Windows x64 安装版、ARM64 安装版和 x64 便携 ZIP 均已独立构建并解包核对。详见[发布验收](windows-2.0.2-qa.md)、[本机图集与日志](../dist/windows-2.0.2-20261221-2049/验收报告.html)和 [GitHub 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/SHA256SUMS.txt)。

## 2026-12-21 · 会话准备提示 · 本地源码

- 启动和首次打开会话共用 1 秒延时，后续每次打开单独计时。快速完成时不占位，超过 1 秒在输入框下方显示「正在准备会话…」。独立状态行复用会话行的开合动效。失败时显示具体原因及「重试」，沿用原会话、模式、工作目录与草稿参数，不自动发送消息。关闭「运行状态」仍会显示失败原因。
- [会话准备专项](../scripts/test-session-status.cjs)使用临时配置与本机模拟服务。覆盖启动失败、快速打开无位移、延时提示与收起、重复点击重试、模式与附件隔离、偏好关闭、窄窗和模拟引擎异常退出后的敏感字段隐藏。日志中的模拟错误为主动注入的测试条件。
- [170 项单元](../dist/session-status-qa/unit.log)、[25 组常规桌面回归](../dist/session-status-qa/regular.log)、[浅色 100%](../dist/session-status-qa/light.log)及[深色 150% 减少动效](../dist/session-status-qa/dark.log)各 6 组专项通过。见[等待提示](../dist/session-status-qa/dark/slow.png)和[失败重试](../dist/session-status-qa/dark/error.png)。本轮未打包或发布。

## 2026-12-21 · 上下文圆环提示 · 本地源码

- 悬停或键盘聚焦时显示窗口名称、已用和剩余比例、标记用量和容量。有草稿或附件时另列本轮估算。点击圆环仍可查看精确用量和调整窗口。见[深色](../dist/context-tip-qa/preview/dark-detail.png)和[浅色](../dist/context-tip-qa/preview/light-detail.png)实测截图，示例数据为 25,000 / 375,000。
- [171 项单元](../dist/context-tip-qa/unit.log)和[圆环桌面专项](../scripts/test-context-tip.cjs)通过。浅深主题均检查了 [150% 常规动效](../dist/context-tip-qa/preview.log)和 [100% 减少动效](../dist/context-tip-qa/reduced.log)。上下文窗口快速回归首次压缩遇到本机连接重置，[复测](../dist/context-tip-qa/window-retest.log)及[原环境再测](../dist/context-tip-qa/window-confirm.log)均通过，覆盖压缩后等待更新、切换模型、重新加载和超限拦截。未重新打包或发布。

## 2026-12-21 · 上下文管理 B 批次 · 本地源码

- [改造计划](context-management-plan.md)和 [B 批次验收](context-budget-qa.md)记录了工作请求和缩窗摘要的独立预算、附件预检、按分支重算、备用切换及开发观察模式。工具清理和任务中自动续接尚未启用。
- [全量回归](../dist/context-b-all.log)通过 177 项单测、25 组桌面检查。另通过[预算专项](../dist/context-b-budget.log)、[本地 RPC](../dist/context-b-rpc.log)、[边界专项](../dist/context-b-boundary.log)、[窗口专项](../dist/context-b-window.log)和[策略专项](../dist/context-b-policy.log)。使用本机回环服务，未调用付费模型、打包或发布。

## 2026-12-21 · 上下文管理 C 批次 · 本地源码

- [C 批次验收](context-tools-qa.md)记录了工具组可逆清理、受限分页回读、界面原文恢复、摘要前证据提取和缩窗冷启动。新清理路径仅在开发版设置 `PI_CONTEXT_CLEAN=1` 后启用。默认关闭，未打包或发布。
- [全量回归](../dist/context-c-all.log)通过 185 项单测和 25 组常规桌面检查。[工具结果专项](../dist/context-c-tools.log)通过 8 组，[预算专项](../dist/context-c-budget.log)通过 9 组，[本地 RPC](../dist/context-c-rpc.log)通过 11 组，[边界专项](../dist/context-c-boundary.log)通过 2 组，[窗口快速回归](../dist/context-c-window.log)通过 6 组，[策略专项](../dist/context-c-policy.log)通过 10 组。各专项有重复覆盖，均使用隔离资料和本机回环服务。

## 2026-12-22 · 上下文管理 D–G 批次 · 本地试用

- [D 自动续接](context-continuity-qa.md)、[E 发布准备](context-release-qa.md)、[F 任务交接](context-handoff-qa.md)和 [G 优化](context-optimization-qa.md)分别保存阶段摘要。试用开关在自动压缩设置内，默认关闭。保留原有自动任务和工具权限边界。
- [最终单测](../dist/context-final-unit.log)通过 206 项。此前[全量回归](../dist/context-final-all.log)通过当时的 204 项单测和 25 组桌面检查，后补两项后台和排队回归。[策略专项](../dist/context-final-policy.log)通过 11 组，[自动续接](../dist/context-g-continuity.log)通过 10 组。曾遇到一次回环摘要请求失败，独立复测通过。修正了关闭询问后等待、预算失败提示和设置项对齐问题。
- [最终六阶段桌面回放](../dist/context-final-stages.log)自然生成 5 个检查点。[独立快照复验](../dist/context-final-verify.log)通过最终 11 个公开、41 个隐藏、100 组追加输入。压力对照读完 90,000 行，两个输出文件一致。
- [原生 Pi 对照](context-comparison.md)和[三轮汇总数据](context-comparison-data.json)记录 36 次本地运行。没有调用在线模型、打包或发布。实际供应商费用、长期并发与真实介质中断仍需独立验证。

## 2026-12-22 · 三款真实模型的压缩对照

- [实测报告](context-live-comparison.md)和[交互报告](context-live-report.html)对比原生 Pi 与桌面试用策略。六份代码各通过 152 项最终验收。闭卷交接中，原生三组均答对 19 项，新版两组答对 13 项，一组未提交有效答案。
- [逐请求数据](context-live-data.json)覆盖全部 58 笔网关扣费。两项任务合计，新版节省 66.2% Token、60.9% 重算费用和 17.1% 累计耗时。每个组合仅实测一次，建议优先修复工具节选遗漏最新验收记录的问题，再考虑扩大试用。

## 2026-12-22 · 压缩交接修复和复测

- 工具节选优先保留验收凭据、阻塞与关闭、重开记录，按原文顺序呈现。摘要和工作上下文区分日志所述进度与独立验证。回读权限、用户状态来源和默认试用开关维持原样。
- [两轮复测](context-handoff-retest.md)新增 12 笔请求，共 106,927 Token，重算 $0.161916。最终三款模型均答对全部 19 项和样例，相比首轮 Pi 原生交接节省 62.2% Token 和 56.7% 费用。通过 210 项单测、8 组工具专项及 10 组续接专项。未打包或发布。

## 2026-12-22 · Windows 桌面测试日志管道

- 在项目根目录用 `npm run test:context-ui` 顺序执行[断管回归](../scripts/test-smoke-pipes.cjs)、工具清理和自动续接专项。该入口等待每个 Electron 进程退出，保留失败退出码。直接从 PowerShell 运行图形程序时，调用方可能提前退出并关闭输出管道。
- [测试入口](../desktop/smoke.cjs)仅在 `--smoke` 模式下处理标准输出和标准错误流的 `EPIPE`。其他异常仍报错。检查点读写、RPC 管道和正常启动流程保持原样。

## 2026-12-22 · 连续 12 次压缩实测

- [结果与限制](context-long-comparison.md)、[交互图表](context-long-report.html)和[逐请求数据](context-long-data.json)覆盖三模型、两种方案、72 个检查点及 24 次闭卷交接。正式 100 笔加预跑 10 笔按 [DeepSeek 新价](context-pricing.md)重算共 $3.708654，保留原始账单。
- 新版总 Token 降低 24.3%，重算费用降低 27.1%，累计请求耗时降低 2.9%。新版 4 次需要评测脚本追加限长提示才能继续。最终交付原生 3/3、新版 2/3。此次只新增测试及报告，未将限长恢复逻辑写入产品。
