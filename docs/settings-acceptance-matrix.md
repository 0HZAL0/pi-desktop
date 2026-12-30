# 设置和工作面板验收清单

本轮增量结果见[RC6 环境复验与复审](settings-release-review.md)和[141 组逐项证据索引](settings-rc6-evidence.md)。

以[需求确认记录](settings-redesign-progress.md)的编号和顺序为准。下表保留三份独立审核的初评，最后两列记录截至 44f8d09 的修复和剩余验收事项。单项测试成功不自动提升整组状态。

| 初评 | 组数 | 判定依据 |
| --- | ---: | --- |
| 已验收 | 9 | 已有覆盖该组的验收记录 |
| 待验收 | 39 | 已找到实现，仍需核对体验或边界条件 |
| 部分完成 | 87 | 仅覆盖部分要求，或已修复但尚未完成整组复验 |
| 未实现 | 5 | 未找到相应实现 |
| 外部待验 | 1 | 本地模拟已过，仍需真实服务验证 |

## 本地集成复验

386735a..f9cc078 在独立分支补充 06.5.5.3.2、06.6.6.3、09.3、09.5 至 09.7、09.10、09.15、11.1。桌面测试 750 项、电脑操作插件测试 45 项、f9cc078 整应用冒烟 27 项均通过。Electron 覆盖网页保存和自动授权、文件重新定位、项目标准输入和结束输入、排队搜索、会话记忆面板、删除与恢复、分层保留期限。网页抓取用模拟响应验证，外部服务和设备仍需单独验收。

44f8d09 补充 07.7.2、09.12 与 09.15。754 项桌面测试与 45 项电脑操作插件测试通过。源码与 Windows x64 打包版各通过 27 项整应用冒烟检查。Electron 覆盖知识库迁移和恢复、版本保护、摘要路由、导出导入及脱敏。详见[候选包记录](settings-release-review.md)。

efbbf47..a559d72 已在独立分支完成三批源码变更。桌面单测 739 项、电脑操作插件单测 45 项通过。1162422 和 a559d72 各通过整应用冒烟 27 项，150% 缩放下验证设置和历史比较。另用隔离进程分别验证队列、暂停、准备、派发后终止与恢复，四种状态都保留两个不同事件，无重复。a559d72 追加浏览器正文读取、标签变化拒绝和资料导入测试。解包目录抽取的模块通过隔离执行、恢复、回环检索和 MCP 检查，见[候选包记录](settings-release-review.md)。

测试使用隔离数据和本地服务，未连接真实计费服务、安装系统依赖或运行安装器。复核时请同时查看表末列及[进度文档](settings-redesign-progress.md)。

初评未实现的 5 组现均有代码和部分测试。初评计数仅用于与原审核对照，右侧两列提供当前进度。未完成整组复验的条目不计入已验收。

前次优先检查授权、限定资料和并发目录锁，再检查交互作品、本地公式、图片导出、图表和长回答目录。另有 10.3 的真实提供商验证尚未进行。

前次应用代码 73e9873 已通过 682 项桌面单测、45 项电脑操作插件测试、Windows x64 未签名目录构建的 27 项冒烟检查，以及本地 HTTPS、MCP 和进程恢复测试。该结果不覆盖所有界面及外部服务。

1764058 新增或补强 03.2、03.3、03.4、11.5、15.3。Windows x64 目录包通过 27 项冒烟检查，268 个应用和渲染文件逐字节一致。桌面单测 699 项、电脑操作插件 45 项、进程中断恢复 4 条路径均通过。另测本地 HTTPS、MCP、浏览器同站限制与任务、附件选区及批次，五次独立启动检查 1.6.0 至 2.1.0 双配置迁移。未连接真实计费服务，未安装或发布。

前轮新增 14 组实施与复验记录。相关编号为 05.5、06.4、06.5.2、06.5.4、06.5.5.1、06.6.1、06.6.2、06.7.1、06.7.2、06.8.1、06.8.2、06.8.3、08.7.2 和 08.7.3。测试环境使用独立配置及本地模型回环。桌面单测 692 项，电脑操作插件测试 45 项。Windows x64 未签名目录包通过 27 项冒烟检查及 4 项进程中断恢复测试。267 个应用与渲染文件同集成工作树逐字节一致。工作面板和设置的集成流程、四组标题栏尺寸、跨进程设置保存恢复、面板固定与草稿隔离已通过。

[旧候选包记录](settings-release-review.md)和表内旧日志仅代表当时的构建。本轮在独立集成分支进行，未向远程仓库推送。

2.1.0 本地未签名安装包已解包核对 26,858 个文件，模拟更新 1.6.0 → 2.1.0、2.1.0 → 2.1.1 通过。上下文连续性、恢复、工具摘要、窗口策略已分项通过，工具摘要出现过一次连接重置。详见[候选包记录](settings-redesign-progress.md#210-本地候选包)。

## 逐组核对

| 编号 | 需求 | 初评 | 代码或证据 | 修复与待验事项 |
| --- | --- | --- | --- | --- |
| 01 | 通用设置与跨模式复制 | 已验收 | desktop/mode-settings.js compatible、desktop/settings.js transfer，output/implementation/mode-settings-workspace-rc.log、output/implementation/release-c8395a2f/unit.log 442–445 | 保留多窗口并发保存回归 |
| 02 | 设置窗口导航 | 已验收 | desktop/settings.js open、draw，scripts/test-mode-settings.cjs 逐个打开四个范围的所有分类，output/implementation/mode-settings-workspace-rc.log 通过 | 窄屏布局另见 06.5.6.5 |
| 03.1 | 共享服务与模式模型列表 | 待验收 | desktop/settings.js modelPage 按提供商批量显隐，desktop/mode-settings.js visible 排序，desktop/providers.cjs 共享连接 | 核对批量隐藏、全隐藏、拖动后重启与模式隔离 |
| 03.2 | 服务预设与自定义连接 | 部分完成 | desktop/providers.js、scripts/test-provider-billing.cjs | 实测 OpenAI、Anthropic、Gemini 预设及自定义切换。更换地址、协议或切换服务会清除本次输入的密钥。获取模型与手动添加保留。未向真实服务发送密钥。 |
| 03.3 | 模型能力匹配与覆盖 | 部分完成 | desktop/providers.cjs、desktop/providers.js、desktop/providers.test.cjs | 提供商可覆盖上下文、输出、图片和思考档。模型手动值优先，单项可恢复。已测分层、混合上限、旧配置保护和撤除覆盖，仍需实机核对目录更新时多窗口同时修改。 |
| 03.4 | 共享计费规则 | 部分完成 | desktop/prices.js、desktop/usage.cjs、desktop/totals.js、scripts/test-provider-billing.cjs | 六种规则、单模型优先、历史未知保护及 CSV 明细已覆盖。月费独立展示，不按请求分摊。真实账单核对待验。 |
| 04.1 | 新会话模型与旧会话保留 | 已验收 | desktop/mode-settings.js select、desktop/main.cjs lastModelByMode，output/implementation/release-c8395a2f/unit.log 444、output/implementation/release-c8395a2f/packaged-app-test.log 模型记忆与备用恢复通过 | 继续保留模型停用时的重新选择用例 |
| 04.2 | 模式默认思考强度 | 待验收 | desktop/settings.js modelPage、desktop/main.cjs sessionEffort 和 activateModel | 验证不同模型可用强度、既有会话独立恢复及助手优先级 |
| 04.3 | 高级生成参数 | 部分完成 | desktop/settings.js modelPage、desktop/main.cjs generationFor、desktop/assistants.cjs generation | 温度、topP、回复上限已按模式提供，核查自定义请求头和特殊参数是否均归入服务高级设置 |
| 04.4 | 多备用模型与故障切换 | 待验收 | desktop/settings.js sortable、desktop/main.cjs completeTurn，output/implementation/mode-settings-workspace-rc.log 通过备用顺序和主模型恢复 | 3421c59 移除聊天旧单选入口。旧候选去重后保持关闭。已验证主模型恢复、跨提供商逐次授权、工具执行后不重放和超限拒绝，待真实服务验证。 |
| 05.1 | 发送快捷键 | 待验收 | desktop/mode-settings.js sendKey、desktop/ui.js 输入键盘事件，output/implementation/release-c8395a2f/unit.log 442 默认及反转通过 | 补测输入法选词、指令、引用选择、Shift 换行及三模式切换 |
| 05.2 | 模式独立输入预测 | 待验收 | desktop/settings.js send 分类、desktop/main.cjs predictionFor、desktop/ui.js composerPrediction.key | 3421c59 统一到模式的输入与发送。实测三模式独立启停、隐藏和恢复选择器、隐藏模型后按指定目标发送、Tab 和 Esc。提供商地址变化暂停预测，需主动确认。 |
| 05.3 | 独立草稿与附件恢复 | 部分完成 | desktop/personal.js、scripts/test-recovery-privacy.cjs | 已测关闭当前模式后的旧副本清理、延迟写入及内存保留。仍需双窗口与真实重启复核。 |
| 05.4 | 输入伸缩与大编辑器 | 待验收 | desktop/ui.js watchComposerSize、desktop/settings.js editor 原节点迁移，output/implementation/release-c8395a2f/packaged-app-test.log 与 output/implementation/mode-settings-workspace-rc.log | scripts/test-mode-settings.cjs 已测大编辑器切换和返回草稿，仍需核对超长输入及不同缩放。 |
| 05.5 | 输入栏工具固定与排序 | 部分完成 | desktop/tool-pins.js、scripts/test-tool-pins.cjs | 已测输入栏工具固定、模式隔离与恢复。仍需手动验收触屏拖动和极窄窗口停止按钮。 |
| 05.6 | 单击长按及滚轮切换 | 待验收 | desktop/ui.js trigger.onwheel、desktop/settings.js wheel，output/implementation/release-c8395a2f/packaged-app-test.log 助手长按和滚轮通过 | 三种滚轮档分别覆盖模型、思考强度与助手 |
| 05.7.1 | 忙时排队和临时反转 | 已验收 | desktop/mode-settings.js sendKey、desktop/ui.js dispatchDraft，output/implementation/release-c8395a2f/unit.log 442 和 output/implementation/mode-settings-workspace-rc.log 忙时反转通过 | 维持 Ctrl+Enter 只反转本次发送 |
| 05.7.2 | 内嵌队列与暂停排队 | 待验收 | desktop/inline-queue.js render、resume，scripts/test-mode-settings.cjs 已验关闭、恢复、引导和删除 | 补测拖动、移动、侧边打开、跨窗口同时编辑及中途崩溃 |
| 05.7.3 | 任务暂停与中断继续 | 部分完成 | desktop/ui.js 停止与 continueButton、desktop/navigation.js 任务列表、desktop/inline-queue.js 队列暂停 | 常规主任务状态栏暂停及继续未统一，需区分关闭排队与中断恢复 |
| 06.1 | 三种模式工作记录 | 部分完成 | desktop/ui.js render、desktop/tool-activity.js create、desktop/workspace.js summaryRows | 查阅来源和编程验证未形成完整差异化记录，需逐模式对照审核稿 |
| 06.2 | 公开推理摘要四种显示 | 待验收 | desktop/settings.js reasoning、desktop/insights.js detail 与 summary-end | 补测多段摘要、无摘要不占位、重试及重载后的展开状态 |
| 06.3.1 | 工作记录详细度与折叠 | 部分完成 | desktop/settings.js log、desktop/ui.js turn-process、desktop/insights.css hide-tool-log | 精简和完整主要区分展开状态，仅状态样式隐藏工具日志，失败与授权保留需专项验证 |
| 06.3.2 | 工作阶段合并与净差异 | 部分完成 | desktop/tool-activity.js boundary、heading、place 分组计数，desktop/changes.cjs 检查点 | 核对跨操作阶段合并、同文件多次修改后显示最终净差异 |
| 06.3.3 | 短结果展开与长记录查看 | 部分完成 | desktop/tool-activity.js settle 结果就地显示、desktop/workspace.js 控制台和差异页 | 1162422 长工具日志进入右侧标签，支持查看当前项目文件及历史差异，待大日志滚动复验。 |
| 06.3.4.1 | 内嵌授权及高风险确认 | 部分完成 | desktop/changes.js approval、desktop/workspace.js 运行中心、desktop/browser/center.js | 普通授权仍可能插在状态或消息区，高风险单独确认与后台焦点需统一 |
| 06.3.4.2 | 授权范围及拒绝补充 | 部分完成 | desktop/changes.js、desktop/changes.cjs、scripts/test-mixed-workflow.cjs | 支持直接拒绝及附带补充要求，命令会话授权限定到同项目和相同参数。已验证工作流无长期授权入口，仍需复核不同外部工具的反馈展示。 |
| 06.3.4.3 | 过程错误与恢复提示 | 部分完成 | desktop/chat-errors.js 中文诊断、desktop/ui.js errorDisclosure 与 retryDetails | 需统一工作记录内已恢复弱化、针对原因的操作和脱敏细节验收 |
| 06.4 | 回答统计预设及自定义 | 部分完成 | desktop/insights.js、scripts/test-response-stats.cjs | 已测极简、详细、自定义字段及详情。补充更多菜单入口，排队新问题重置重试计数。需用真实服务核对费用与缓存。 |
| 06.5.1 | 代码主题与即时预览 | 部分完成 | desktop/settings.js codeTheme、preview，desktop/settings.css data-code-theme | 仅自动和明暗两套样式，终端、差异和语法配色未统一 |
| 06.5.2 | 代码工具栏操作与排序 | 部分完成 | desktop/content-tools.js、desktop/tool-pins.js、scripts/test-tool-pins.cjs | 代码固定与模式隔离通过，复制始终保留。待复核长代码滚动时拖动及收纳。 |
| 06.5.3.1 | 行号与视觉换行 | 部分完成 | desktop/ui.js markLineStarts、setCodeWrap 及 desktop/content-tools.js 行号开关 | 已按阅读栏实际宽度决定自动换行，自动行号兼顾短片段及极窄栏，单块手动选择优先。需核对多模式切换及不同字体。 |
| 06.5.3.2 | 长代码智能折叠 | 部分完成 | desktop/ui.js syncCodeFold 依据视口高度折叠，代码操作保留原文 | 长代码块提供前三行预览及底部收起入口。scripts/test-answer-outline.cjs 已测展开、收起、完整源码保留。 |
| 06.5.4 | 代码复制、ZIP 与保存项目 | 部分完成 | desktop/single-file.js、desktop/workbench.cjs、desktop/changes.test.cjs | 已测新建、差异确认、外部冲突、落盘失败及检查点恢复。需补不同文件系统兼容验收。 |
| 06.5.5.1 | 右侧单文件编辑 | 部分完成 | desktop/single-file.js、scripts/test-single-file.cjs | 右侧单编辑器支持查找替换、撤销重做和 JSON 格式化。已测保留长整数与重名键，其他语言尚无格式化器。 |
| 06.5.5.2 | 交互作品与版本 | 未实现 | desktop/answer-media.js、desktop/media-versions.cjs、desktop/artifact-frame.html | 已接入 HTML 作品、分屏、实时编辑、保存版本、查看比较、恢复、独立副本和源码下载。仍需验证复杂交互、长时间运行隔离及异常退出恢复。 |
| 06.5.5.3.1 | 分模式代码执行 | 部分完成 | desktop/workbench.js shell 执行及查阅项目只读限制 | 2242860 聊天支持隔离 JavaScript，编程可选隔离或本机，查阅禁止执行。隔离失败不转本机。已测 code-runner。 |
| 06.5.5.3.2 | 代码输出与右侧控制台 | 部分完成 | desktop/workspace.js launch 的 log 页面及 desktop/workbench.js 一次性 PowerShell | 98dea0f 本机执行可单独开启运行时标准输入，逐行发送或结束输入，实时展示输出。已测真实 Node 交互、取消以及模拟主进程退出后的管道释放。隔离 JS 仍使用预填输入，标准输入不支持交互终端专用操作。脱离进程树的程序无法保证终止。 |
| 06.5.5.3.3 | 执行环境检测和安装 | 部分完成 | desktop/main.cjs portable.pythonError 与 hasBash、desktop/portable 便携运行支持 | 识别便携环境、项目虚拟环境与系统 Python。Windows 可确认后调用 winget，真实安装、通用依赖管理和缓存仍待验。 |
| 06.5.6.1 | 摘要入口与新标签页 | 待验收 | desktop/workspace.js summaryRows、start、quickTools，output/implementation/mode-settings-workspace-rc.log 摘要与工作面板通过 | 按最新版工作面板审核稿复测各模式固定排序、角标、搜索和标签状态 |
| 06.5.6.2 | 功能独立宽度与复位 | 待验收 | desktop/workspace.js、desktop/browser/panel.js、scripts/test-overview-sizing.cjs | 已拆分各详情和作品类型的宽度，实测固定摘要和上下文宽度独立、键盘调整及双击复位。需补所有标签重启复验。 |
| 06.5.6.3 | 会话独立工作区与图钉 | 部分完成 | desktop/workspace.js enter、desktop/browser/spaces.cjs，output/implementation/release-c8395a2f/pinned-workspace-allow.log 已验切换和解锁 | scripts/test-pinned-workspace.cjs 已验证跨会话固定、取消固定、两份草稿隔离。重启恢复和跨窗口固定仍需补验。 |
| 06.5.6.4 | 收起、关闭与未保存状态 | 部分完成 | desktop/workspace.js、desktop/personal.js、scripts/test-attachment-panel.cjs | 附件关闭保护通过。作品编辑有未保存标记及关闭提示。真实项目文件编辑和授权状态标记仍需核对。 |
| 06.5.6.5 | 自动布局与窄屏覆盖 | 待验收 | desktop/settings.js layout、desktop/workspace.css data-layout 与 desktop/settings.css 响应规则 | scripts/test-settings-caption.cjs 已验 760–1240 宽度的布局与原生标题栏间距。仍需核对切换布局策略时保留手动宽度。 |
| 06.6.1 | 阅读密度与预览 | 部分完成 | desktop/settings.css、scripts/test-chat-turns.cjs | 补齐标题和列表密度规则。五档窗口间距通过，仍需逐档比对设置预览与长文。 |
| 06.6.2 | 表格副本与导出 | 部分完成 | desktop/table-viewer.js、desktop/table-export.cjs、scripts/test-sheet.cjs | 已测排序、筛选、粘贴、统计、撤销、原文隔离、输入法及未失焦保护。另用 openpyxl 读取打包程序模块输出，中文、前导零、数字和公式文本正确。仍需用 Excel 客户端核对。 |
| 06.6.3 | 本地数学公式 | 未实现 | desktop/answer-media.js、desktop/render-frame.js、scripts/test-answer-media.cjs | 已接入本地 MathJax、行内和独立公式、复制和导出、独立副本。已测货币、转义与 Markdown 混排，待核对复杂公式和导出文件。 |
| 06.6.4.1 | 图片智能排版 | 部分完成 | desktop/sent-attachments.js card 长宽比处理、desktop/tool-activity.js thumbnails | 单图和工具图已有布局，缺多图比例与可用空间组合验收 |
| 06.6.4.2 | 图片悬浮、右侧及全屏 | 部分完成 | desktop/image-preview.js、desktop/sent-attachments.js、scripts/test-tool-activity.cjs | 已改为默认悬浮预览，加入旋转、适宽、同组切换、信息、全窗口及转入右侧。已验证滚轮中心、拖动、还原和关闭，待复核长截图和双击。 |
| 06.6.4.3 | 图片批量下载及格式转换 | 未实现 | desktop/image-export.cjs、desktop/image-preview.js、desktop/image-export.test.cjs | 已接入原图、复制、拖出、批量保存和 ZIP、转换尺寸及质量。已测原始字节、路径清理和重名避让，系统拖出和原生对话框仍需验收。 |
| 06.6.4.4 | 图片裁剪与标注 | 部分完成 | desktop/attachment-crop.js、desktop/attachments.js 裁剪，output/implementation/release-c8395a2f/attachment-crop-allow.log 合成截图通过 | 2242860 统一裁剪、画笔、矩形、文字、箭头、编号、像素及遮挡，attachment-crop 验证导出像素。多图独立编辑待复验。 |
| 06.6.5 | Mermaid 图表 | 未实现 | desktop/answer-media.js、desktop/render-frame.js、scripts/test-answer-media.cjs | 已接入 Mermaid 本地渲染、缩放、源码和图片导出及版本编辑，待复核各类图表、主题切换及导出还原。 |
| 06.6.6.1 | 网页打开方式 | 部分完成 | desktop/settings.js link、desktop/ui.js 链接点击和 desktop/workspace.js auxclick | 1162422 接入右键选择打开方式与悬停提示，仍待核对后台打开和每次询问。 |
| 06.6.6.2 | 网页来源汇总及双向定位 | 部分完成 | desktop/workspace.js sources、renderDetail 已有去重、检索、复制和反向滚动 | 按回答去重来源、按站点过滤、定位高亮、复制与多选追问。摘录来自回答上下文，网页原文定位待补。 |
| 06.6.6.3 | 本地文件链接与编辑器 | 部分完成 | desktop/workspace.js filePage 可预览项目文件，desktop/workbench.js 可浏览项目目录 | 98dea0f 已验证项目边界、行范围、文件缺失时手选同名候选并保留行号。仅本次打开生效，仍需验证真实编辑器启动及外部定位。 |
| 06.6.6.4 | 消息引用及上下文回跳 | 部分完成 | desktop/attachments.js references、desktop/workspace.js favorites 和 desktop/document-links.cjs | 1162422 跨会话收藏预览相邻消息，按版本跳转并逐级返回，保留草稿。已通过 audit。 |
| 06.6.7 | 增量渲染 | 部分完成 | desktop/ui.js 流式正文和代码高亮，output/implementation/release-c8395a2f/packaged-app-test.log 流式刷新及收尾通过 | 逐行显示代码，完整公式和闭合 Mermaid 提前渲染，保留未变表格行。待超长回答性能复验。 |
| 06.6.8 | 回答目录与多级折叠 | 未实现 | desktop/answer-outline.js、scripts/test-answer-outline.cjs | 已测短回答隐藏、动态章节、父级展开和代码换行状态保留。待验表格折叠、长目录滚动和键盘交互。 |
| 06.7.1 | 消息操作栏显隐 | 部分完成 | desktop/action-layout.js、scripts/test-message-actions.cjs | 已测最新与历史消息、悬停和焦点切换。需复验触屏。 |
| 06.7.2 | 按模式定制消息按钮 | 部分完成 | desktop/action-layout.js、scripts/test-message-actions.cjs | 已测默认四按钮、固定与恢复默认。需跨模式、双窗口复核排序。 |
| 06.8.1 | 编辑消息保留版本 | 部分完成 | desktop/ui.js、desktop/sent-attachments.js、scripts/test-message-fork.cjs | 编辑默认在原会话保存并发送，另可选在新会话发送。已测上下文截断和源会话保留，限定来源问题的跨会话重发已验证会被拒绝。仍需验证替换附件后取消排队的恢复。 |
| 06.8.2 | 临时指定重生成模型 | 部分完成 | desktop/main.cjs、desktop/ui.js、scripts/test-temporary-model.cjs | 回环已测临时重生成、下一轮及重开会话恢复原模型。扩展直接处理请求时增加恢复分支，仍需真实扩展验收。 |
| 06.8.3 | 重生成与新会话分支 | 部分完成 | desktop/main.cjs、desktop/message-versions.cjs、scripts/test-message-fork.cjs | 已测从首个回答在新会话重生成且原会话后续不变。跨窗口、涉及实际外部操作时仍需复核。 |
| 06.9.1 | 多消息与跨会话引用 | 部分完成 | desktop/ui.js 将选区或全文作为引文插入，desktop/attachments.js 的 references 可查当前会话。 | 需补跨会话搜索、按版本定位、引用卡片排序与占用提示，避免子串误去重。 |
| 06.9.2 | 跨会话收藏 | 部分完成 | desktop/navigation.js 管理消息书签，desktop/workspace.js 的 favorites 搜索并跳转。 | 6bd0992 保存消息与选段对应版本的文字快照，支持多标签、私人备注、三种筛选、多选引用和原文定位。浅色及深色测试验证多选不覆盖草稿、不携带备注。关闭附件导出时不导出富收藏。旧书签仅保留原标签。 |
| 06.9.3 | 多级分支树 | 部分完成 | desktop/assistants.js 的 tree 支持分支计数和折叠，desktop/ui.js 按 parentEntry 定位父子消息。 | 查阅和编程仍直接渲染 sessionRow，需补项目下的多级树。 |
| 06.9.4 | 独立侧边聊天 | 部分完成 | desktop/workspace.js 的 sidePage 按会话保存草稿和历史，调用独立 sideRequest 并可引用回复。 | ab526bb 旁问按来源版本隔离，可选带入截至该消息的文字，支持回复选段回引、独立问答与转分支，回归覆盖切换、关联、未发送和后续消息排除。转分支保存旁问问答，不重复计量。窗口最多保留 256 个回合凭据。 |
| 06.10.1 | 分模式阅读跟随 | 待验收 | desktop/ui.js 的 following、jumpLatest 和 desktop/workspace.js 的 track 独立处理跟随与选区保护。 | 验证三模式在工具流、生成结束、手动滚底、选择文本时均按规则跟随。 |
| 06.10.2 | 回到会话默认显示最新 | 待验收 | desktop/navigation.js 默认调用 bottom，desktop/ui.js 和 desktop/chat-finder.js 保留定向跳转。 | 验证冷启动、重开历史、引用返回和指定消息定位优先级。 |
| 06.11.1 | 正文和代码字体 | 待验收 | desktop/settings.js 使用 queryLocalFonts、字体输入及 preview，空值回退系统字体。 | 检查系统字体权限拒绝、中文英文混排预览和三模式同步。 |
| 06.11.2 | 全局字号与阅读密度 | 待验收 | desktop/settings.js 分别写入 --message-font-size、--code-size 和模式阅读密度。 | 验证调节时预览和已打开消息、代码块的即时更新。 |
| 06.11.3 | 按模式设内容宽度 | 待验收 | desktop/settings.js 将三档宽度映射到 --column，scripts/test-mode-settings.cjs 包含宽版切换。 | 验收侧栏展开收起、窗口缩放和输入框对齐。 |
| 07.1 | 上下文圆环和占用明细 | 部分完成 | desktop/insights.js 使用 contextUsage 计算比例，desktop/attachments.js 的 meter 补充草稿和附件估计。 | 圆环仍按历史用量绘制，需按预计输入合计更新比例，拆分系统、技能及工具结果占用。 |
| 07.2 | 三种压缩策略 | 待验收 | desktop/main.cjs 的 generationFor、preflight 读取各模式策略，desktop/context-runtime.mjs 根据 nextToolTokens 预估。 | 验收仅提醒的硬限制、按需压缩和智能提前压缩在真实多步工具任务中的差异。 |
| 07.3 | 手动压缩和单次重点 | 部分完成 | desktop/insights.js 的 runCompact、confirmCompact 与 desktop/ui.js 的 /compact 支持单次重点。 | 核对容量不足提示的独立压缩入口及命令失败后草稿保护。 |
| 07.4 | 结构化摘要和原文保护 | 部分完成 | desktop/context-compaction.mjs 实现 retention、priorRequests，desktop/context-notes.cjs 支持保留片段并限定分支。 | 仍需按题号和修订关系核对结构化决策，并验收多次压缩时的三模式重点和约束保真。 |
| 07.5 | 独立压缩模型 | 待验收 | desktop/settings.js 设置 summaryModel，desktop/main.cjs 和 desktop/summary-route.cjs 核对模型、地址与容量。 | scripts/test-summary-route.cjs 覆盖手动压缩，还需同一候选包三模式自动和手动路由全覆盖。 |
| 07.6 | 摘要管理和纠正 | 部分完成 | desktop/insights.js 有压缩记录和恢复分支，desktop/workspace.js、desktop/context-notes.cjs 支持追加和撤销纠正。 | 支持用户显式决策、待办、阻塞及撤销、完成、解决、重开，排除附件并按分支跳转来源。待复杂分支复验。 |
| 07.7.1 | 压缩故障安全重试 | 待验收 | desktop/summary-route.cjs 的 attempt 限制重试，unit.log 记录明确拒绝及连接未建立的重试用例通过。 | 核对真实中断时各类队列、工具及草稿保留，验证多段部分完成后不重复发送。 |
| 07.7.2 | 压缩后仍超限处理 | 部分完成 | desktop/main.cjs 的 preflight 复算 fit 并调用 requireFit，desktop/context-policy.cjs 区分必要内容与历史超限。 | 44f8d09 增强路径在提交前评估更晚安全切点，符合条件才额外请求一次。已测提醒、过期、追加成功和追加仍失败。原生 SDK 路径不额外调用，真实模型费用与异常中断仍待核验。 |
| 07.7.3 | 中断续接策略 | 部分完成 | desktop/continuation.cjs 记录中断锚点，desktop/ui.js 通过 continue 操作手动续接。 | 三模式分别设置续接策略。仅明确临时失败且模型、授权、会话及分支未变时可自动续接一次。队列、崩溃和写入结果不明仍需手动处理。 |
| 07.8.1 | 模型切换容量预检 | 待验收 | desktop/main.cjs 的 previewModel 和 desktop/ui.js 的 explainModelFit 提示缺口并在压缩后复查。 | 验证预览不收费、压缩失败不切换、草稿附件和队列保持不变。 |
| 07.8.2 | 模型切换能力预检 | 部分完成 | desktop/ui.js 的 chooseModel 检查图片和 PDF 原件授权，desktop/main.cjs 校验目标模型窗口及历史图片。 | 仍需识别待续任务工具要求、确认改用 OCR 或仅讨论，并区分历史图片与当前必要图片。 |
| 08.1 | 助手仅限聊天模式 | 已验收 | desktop/assistants.cjs 的 profile 和 desktop/settings.js 的 scope 限定聊天模式，packaged-app-test.log 记录助手隔离与三模式提示词检查通过。 | 已覆盖本地三模式切换，后续改动需保持项目工具隔离。 |
| 08.2 | 助手继承聊天提示词 | 已验收 | desktop/assistants.cjs 的 prompt 按 includeChat 拼接聊天要求与角色，unit.log 记录继承、各自关闭及旧配置兼容通过。 | 继续保留旧助手的默认行为。 |
| 08.3 | 按模式追加系统提示 | 部分完成 | desktop/system-prompts.cjs 的 resolve 保留查阅提示和动态原生提示，desktop/system-prompts.js 包含独立编辑与重置。 | 完全自定义与关闭仍需按设计折入高级选项，展示收起后的当前生效方式。 |
| 08.4 | 集中助手管理 | 待验收 | desktop/settings.js 的助手管理入口、desktop/assistants.js 选择器与 desktop/assistants.cjs 的 organizeAssistants 共享分组置顶。 | 核对跨组拖动、快速编辑返回原位置及默认助手跳转提示词页。 |
| 08.5.1 | 助手模型三种规则 | 待验收 | desktop/main.cjs 的 assistantDefaults、rememberAssistant 和 desktop/mode-settings.js 的 select 优先读取历史模型。 | 验收临时与自动切换不改写助手偏好，检查无上次记录时的回退。 |
| 08.5.2 | 分层思考强度 | 待验收 | desktop/main.cjs 读取 sessionEffort、助手偏好和模式偏好，rememberAssistant 记录手动选择。 | 核对首次选用不兼容模型后切回、压缩或故障转移时原始强度仍保留。 |
| 08.5.3 | 逐项生成参数覆盖 | 待验收 | desktop/assistants.cjs 的 generation 合并温度、Top P 和输出上限，unit.log 记录参数优先级与能力过滤通过。 | 需对实际提供商请求核对逐项清空继承、模型默认值和请求头隔离。 |
| 08.6.1 | 切换助手新建会话 | 待验收 | desktop/assistants.js 的选择器与 desktop/ui.js 的 openChat 处理切换，packaged-app-test.log 有助手和草稿隔离记录。 | 核对未首次发送时不新增历史，尤其是新建、切回助手和重启。 |
| 08.6.2 | 助手历史三种视图 | 待验收 | desktop/assistants.js 的 render 和 tree 使用 assistant-history-view 与 assistant-history-fold 保存视图和展开状态。 | 需覆盖三种视图下分支树、历史定位和重启后的助手归属。 |
| 08.7.1 | 助手打包分享和迁移 | 待验收 | desktop/assistants.js 的 assistantTransfer 提供预览与按组选择，desktop/assistants.cjs 的 packageRows 筛选字段。 | 复核批量排序、重名和缺失模型提示，检查分享包无敏感字段。 |
| 08.7.2 | 助手独立副本 | 部分完成 | desktop/assistants.cjs、desktop/assistant-management.test.cjs、scripts/test-mode-settings.cjs | 已测默认不关联、共享、独立复制、旧版本拒绝、写入失败回滚。独立副本不复制自动更新源。 |
| 08.7.3 | 助手回收站及关联处理 | 部分完成 | desktop/assistants.cjs、desktop/assistant-management.test.cjs、scripts/test-assistant-recycle.cjs | 桌面已测保留归属默认值、联动回收二次确认、恢复、转交及新旧回答归属。单测已测清除电脑授权、恢复数量冲突与事务回滚。待核对跨设备导入后的分支。 |
| 08.8.1 | 模板和斜杠指令统一管理 | 待验收 | desktop/slash-menu.js 的 templates 和 template-library 管理模式、分类、搜索、置顶及排序。 | 验证通用模板修改同步、按模式另存和跨模式复制，确认插入不自动发送。 |
| 08.8.2 | 模板变量和快捷调用 | 待验收 | desktop/slash-menu.js 支持命名变量、默认值和候选项，desktop/navigation.js 有选区模板入口。 | 验收同名变量去重、代码选区填入、应用内快捷键冲突和模式固定入口。 |
| 09.1 | 长期记忆作用域 | 已验收 | desktop/memory.cjs 的 scopes 将模式编码到项目键，unit.log 中模式隔离、助手优先和共享知识库不泄露记忆测试通过。 | 继续回归同一目录切换查阅及编程的隔离。 |
| 09.2 | 四种记忆写入方式 | 待验收 | desktop/settings.js 按模式设置 memoryWrite，desktop/memory.js 的 scan 和 refresh 识别偏好、展示消息回执并支持撤销。 | 自动提取仅覆盖有限句式，需验证敏感内容、否定句和跨模式范围。 |
| 09.3 | 按需调用长期记忆 | 部分完成 | desktop/memory.cjs 的 recall 过滤作用域、启用状态及调用方式，按当前问题排序。 | 短追问可使用当前分支最近的用户问题辅助匹配，排除附件、工具结果和助手回复。已测智能调用与手动引用，语义相关性仍需更多样本。 |
| 09.4 | 去重、冲突和写入回执 | 部分完成 | desktop/memory-match.cjs 识别常见主题，desktop/memory.js 在消息下展示回执并支持撤销，unit.log 有合并、替换和范围优先回归。 | 冲突识别限少量主题，明确要求替换仍经提示，需核对同义、互补和版本恢复。 |
| 09.5 | 独立记忆管理 | 部分完成 | desktop/memory-manager.js 和 desktop/memory-admin.cjs 提供全局管理、标签筛选和批量操作，memory-admin-allow.log 记录搜索与批量调用验证。 | 会话摘要和消息回执可进入右侧会话记忆面板，显示启用的适用范围、搜索及手动引用，保留全部记忆管理和知识库入口。已测引用到草稿、消息撤销及面板刷新。 |
| 09.6 | 记忆回收和会话联动 | 部分完成 | desktop/memory-admin.cjs 的 batch 支持移入回收站、恢复、彻底删除，desktop/memory.cjs 的 recall 排除已删除项。 | 单会话删除和恢复可逐条选择关联记忆。仅单一可信来源、所有版本均属于该会话时列出，默认不选。冲突项保留在回收站，变更后需重新确认。批量操作、项目删除不联动。 |
| 09.7 | 回收站分层保留期 | 部分完成 | desktop/trash.cjs 的 period 读取模式值和通用值，retention 按模式保存。 | 通用默认 → 模式 → 内容类型。可关闭或选择 1、7、30 天。按类型预览到期数量并验证确认时的状态。旧版助手与长期记忆默认关闭自动清理，分层规则保存在本机，异机恢复仍需核对。 |
| 09.8 | 多知识库关联和会话例外 | 待验收 | desktop/knowledge-bases.cjs 的 list、manage 支持多对象关联、独立复制和会话覆盖，unit.log 有共享和隔离用例。 | 已测资料关联、会话例外、恢复默认及指定文档筛选。仍需核对重启和失效库提示。 |
| 09.9 | 按需检索与限制来源 | 部分完成 | desktop/knowledge-bases.cjs、desktop/provider-extension.mjs、scripts/test-scoped-answer.cjs | 回环请求已测指定文档、排除无关历史、关闭工具和下一轮恢复。不含附件的备份保留限制。限定轮不支持排队追加，仍需复核 @ 引用及定位。 |
| 09.10 | 文档导入及来源更新 | 部分完成 | desktop/memory.js 支持预览和同名处理，desktop/document-sources.cjs 管理本地更新，document-sources-allow.log 验证选择更新与解除关联。 | 98dea0f 内置浏览器正文和选区可保存，公开 HTTPS 直达地址默认保存副本，经明确关联可手动检查，单独授权后每 15 分钟自动检查。已测模拟响应、拒绝内网和重定向、失败保留、停用及关联同一副本。仅支持公开 IPv4、无查询参数的静态 HTML 和文本，真实网络待验。 |
| 09.11 | 文档历史版本与恢复 | 已验收 | desktop/document-links.cjs 与 desktop/memory-manager.js 提供旧版定位、任意版本对比及恢复，unit.log 和 document-links-allow.log 验证中间版本、两次替换、引用高亮与非破坏恢复。 | 本地文档回归已覆盖，网页来源能力另见 09.10。 |
| 09.12 | 知识库存储与清理 | 部分完成 | desktop/document-retention.cjs 和 desktop/memory-manager.js 有限额和保留策略，document-retention-allow.log 验证引用保护与选定清理。 | 44f8d09 支持选择去重、内外目录迁移、内容校验、跨进程恢复、旧格式还原和共享用量复算。按文件字节显示，保留的旧目录不计入额度。断电、外置盘断连及异常遗留文件清理仍待验证。 |
| 09.13 | 跨模式会话搜索 | 待验收 | desktop/chat-finder.js 和 desktop/search.cjs 支持聚合、过滤、预览及定位，chat-finder-allow.log 有跨模式、草稿和返回测试。 | 补验归档、日期边界、多级分支、项目路径和后台生成中的搜索返回。 |
| 09.14 | 会话多选与分组整理 | 待验收 | desktop/chat-organizer.js 和 desktop/chat-organizer.cjs 提供筛选、多选、分组拖动与批量操作，chat-organizer-allow.log 覆盖归档、恢复和导出选择。 | 验收不同项目或助手间移动时模型、记忆、知识库和分支归属保持不变。 |
| 09.15 | 阅读导出与可导入备份 | 部分完成 | desktop/backups.js 区分 pichat、Markdown、HTML、JSON、TXT，可选择会话、附件和归档范围。 | f9cc078 可在阅读导出预览中勾选消息、显示时间、模型、资料引用、工具记录和图片。已测 PDF 中文提取、ZIP 分支索引、敏感提示、过期拒绝及跨进程备份导入。44f8d09 的 ZIP 增加关联消息的图片和文本快照。每条预览前 500 字，仅导出已有快照，无法恢复缺失的原始二进制附件。仍需大文档、复杂分支和多格式实机复核。 |
| 10.1–10.2 | 附件入口、统一引用与截图 | 部分完成 | desktop/attachments.js 的 references、native 和截图菜单，desktop/attachment-crop.js。reference-picker、attachment-crop 专项通过。 | 已按后续要求改为系统文件选择器，附件管理位于草稿区。分模式固定排序和实机多屏截图待核对。 |
| 10.3 | 附件选区与批量发送 | 外部待验 | desktop/attachments.js、desktop/attachment-range.js、desktop/pdf-delivery.cjs。release-c8395a2f 下 attachment-full、attachment-panel、attachment-batch 和 attachment-range 日志均通过。 | 1764058 再测 PDF 原始字节、混合选区、排队、重发及已发送快照。真实提供商接收、费用和兼容性仍待验证。 |
| 10.4 | 历史附件复用 | 部分完成 | desktop/attachments.js 的 recent、scope、reuse 仅在当前窗口按助手和项目保存最近添加的文件。desktop/sent-attachments.js 可预览已发送副本。 | 81aec05 已接入已发送的文本选区和图片快照、跨范围查找、仅本会话、原件加密另存与单独清理。重启双进程测试通过。旧记录无复用授权不显示，已归档会话、仅路径或 PDF 原件不直接复用。另存上限 10 MB。 |
| 10.5 | 项目跨模式可见性 | 部分完成 | desktop/main.cjs 的 projects、replaceGroup 使用 projectsByMode，desktop/library.js 以路径取得项目标题。 | 2d58eb6 项目菜单支持双向打开、三档可见性与名称同步。通过信任取消、重启回退、查阅草稿和编程授权隔离测试。沿用各模式的目录成员记录，历史别名在明确共享或改名后统一。 |
| 10.6 | 移除项目与历史保留 | 部分完成 | desktop/library.js、desktop/main.cjs、desktop/backup-chats.cjs、项目保留回归 | 已验证默认保留历史、离线分组、原目录重新关联和恢复点还原，另有整组回收入口。需核对搜索、导出与工作流引用。 |
| 11.1 | 分模式联网策略 | 部分完成 | desktop/settings.js 的 web 页面跳转 desktop/studio.js，后者有 SearXNG 地址、正文读取和工作工具自动申请开关。 | 98dea0f 队列以可见的消息首行保留本次搜索、本次不搜索或多源核对。已通过 Electron 与回环模型验证逐条切换，搜索来源仍逐次确认。限定资料、自动化、临时模型等原有限制保留。 |
| 11.2 | 主备搜索与多源核对 | 部分完成 | desktop/studio.js 配置单一 SearXNG 接口，desktop/workflow-resources.cjs 的 options 可列出搜索和网页正文读取。 | b2cee76 通过 Bing RSS、SearXNG 模拟结果、逐来源批准、备用回退、去重及保留不同摘要测试。多源核对仍依赖模型读取和比较原文，真实可用性及独立分歧展示未验收。 |
| 11.3 | 会话浏览空间与身份 | 部分完成 | desktop/browser/host.cjs、desktop/browser/preferences.js、desktop/browser/spaces.cjs | 已按设置目标模式保存身份，隔离当前会话覆盖。还需验收按身份清理。 |
| 11.4 | 网页引用与分级授权 | 部分完成 | desktop/browser/ask.js 支持区域标注截图，desktop/browser/preferences.js 有站点和身份规则，desktop/browser/host.cjs 控制交还及持久身份授权。 | 2242860 已接入手动标签本次只读观察，browser-spaces 验证跨标签拒绝、撤销和任务结束。 |
| 11.5 | 后台批量下载 | 部分完成 | desktop/browser/download-batches.cjs、desktop/download-batches.test.cjs、scripts/test-download-batches.cjs | 已测核对清单、后台下载、文本预览、仅通知隔离、加入草稿、禁用工具和备用模型、失败重试、ZIP 及文件变化。当前仅支持同站直链、固定下载目录。查阅模式隐藏批量下载。任务列表在本窗口内保留。 |
| 11.6 | 外部浏览器扩展 | 部分完成 | desktop/browser/center.js 与 desktop/browser/external.cjs 提供配对、逐标签授权和撤销、读取及逐次确认操作。 | 1162422 扩展支持一次性选区、正文和链接引用，重新核对归属、地址与授权。协议已测，待真实 Chrome 和 Edge 验证。 |
| 12.1 | 电脑操作授权 | 部分完成 | desktop/main.cjs 的 prefsKey、enabled、computerLevel 和 desktop/computer-use.js 提供聊天与编程默认值、会话开关、观察、询问和完全访问。 | 查阅模式允许单次窗口观察，截图进入私有草稿，不授予键鼠权限。仍需真实窗口与权限切换验证。 |
| 12.2 | 电脑视觉及隐私 | 部分完成 | desktop/computer-use.js 的视觉模式、辅助模型和 desktop/main.cjs 的 visionSetting、visionModels 支持控件、OCR 和自动选择。 | 裁剪与遮挡复用图片标注，已测导出结果。真实多显示器、缩放和敏感画面待验。 |
| 12.3–12.4 | 编程权限与完全访问 | 部分完成 | desktop/changes.js、desktop/changes.cjs 的 setPolicy、crossDirectory。mixed-workflow-full.log 证实授权后修改项目无需二次审批。 | 小范围普通文档修改可自动审核，自定义文件规则和命令审批已接入，保留完全访问。目录规则只约束文件工具，已批准命令沿用系统权限。 |
| 12.5 | 编程权限继承 | 待验收 | desktop/changes.cjs 的 inheritPolicy 与 setPolicy 分离会话权限和项目默认值。unit.log 第 166、171 行覆盖旧会话、回收站、跨项目及完全访问继承。 | 需联测新会话继承后临时站点、窗口和应用授权均不延续。 |
| 13.1 | 统一扩展管理与作用域 | 部分完成 | desktop/settings.js 的扩展中心跳转插件市场、MCP 和 Skills，desktop/studio.js 按助手或模式启用工具，desktop/slash-menu.js 保留快捷入口。 | 共享扩展目录，支持全局停用及模式、项目或助手、会话覆盖。工作流复用目录，规则变化后拒绝过期授权。 |
| 13.2 | 扩展安装、依赖与回退 | 部分完成 | desktop/plugin-market.cjs 支持安装、更新、回滚和卸载，desktop/studio.js 支持本地或 GitHub 技能和 MCP 地址、JSON 导入。 | Windows 固定依赖提供确认后安装入口，真实安装、升级失败和回退尚待验证。 |
| 13.3 | 扩展调用与细粒度授权 | 部分完成 | desktop/studio.js 有自动申请开关及 MCP 工具选择，desktop/workflow-resources.cjs 的 options、verify 限制已启用工具和操作签名。 | 自动授权限可信纯技能与明确确认的本地无参数 MCP 操作，远程调用仍询问。已测审批、撤销与工作流隔离。 |
| 14.1 | 工作流编辑与触发 | 部分完成 | desktop/workflows.js 支持分步编辑、拖动排序、单步测试，desktop/workflow-schedule.cjs 有手动、一次、每日、工作日、每周、间隔与完成后联动。 | 支持自然语言拆分草稿、预览、试运行、条件、单次目录及下载触发。目录仅轮询顶层，最多 4096 项，待大目录和重启复验。 |
| 14.2 | 混合模式工作流授权 | 部分完成 | desktop/workflow-project.cjs、desktop/workflow-resources.cjs 和 desktop/runs.cjs 的 startSingle 限定各步项目、模型、资源与工具。mixed-workflow 和 workflow-tools 专项通过。 | 工作流按步启用浏览器和电脑操作，逐次审批。已测浏览器允许与拒绝。电脑操作需要前台确认，真实设备未验。 |
| 14.3 | 并发调度和运行中心 | 部分完成 | desktop/task-scheduler.cjs、desktop/runs.cjs、desktop/main.cjs、scripts/test-task-queue.cjs | 启动前重查目录锁。已测取消等待、并发空位与只读放行。电脑操作、MCP、FreeFall 仍需跨窗口组合实测。 |
| 14.4 | 安全重试、恢复与预算 | 待验收 | desktop/workflows.cjs 的 execute 限定派发前 EAGAIN、EBUSY 重试，按步骤计费，核对历史输出、预算、汇率和恢复状态。unit.log 有重启、预算和暂停测试。 | 补齐进程中断、工具已派发且结果不明、实际服务计费边界的一体化验证。 |
| 15.1 | 主题、字体和三档密度 | 待验收 | desktop/settings.js 的 appearance、preview 和 desktop/settings.css 的 data-spacing、data-reading、data-code-theme 分离全局外观与模式阅读配置。 | 实测主题跟随系统、浅深分别切换、字体预览和恢复后的一致性，并核对不同密度下各工具栏和菜单。 |
| 15.2 | 全局提醒与游戏模式 | 待验收 | desktop/reminders.js、desktop/reminders.cjs、desktop/navigation.js 和 desktop/workspace.js 提供游戏策略、声音、隐私和待授权标识。unit.log 有静音和退出汇总测试。 | 需验证真实全屏游戏与系统通知不抢焦点、不同模式和多窗口待授权提示。 |
| 15.3 | 统一快捷键设置 | 部分完成 | desktop/settings.js、desktop/slash-menu.js、scripts/test-key-bindings.cjs、scripts/test-single-file.cjs | 覆盖 19 项命令、各模式模板、冲突提示、编辑器查找及右侧面板。应用键位重置与模板分别管理。需继续验收非标准键盘及系统级快捷键占用。 |
| 16.1 | 模式复制、重置与撤销 | 待验收 | desktop/settings.js 的 transfer、save 和 desktop/mode-settings.js 的 compatible 支持差异选择、跳过和撤销。mode-settings-review.log 有复制预览，unit.log 有兼容性验证。 | 需联测全选、分类、逐项与重置撤销的组合，核对多个窗口下已有会话模型、授权和源模式保持原样。 |
| 16.2 | 加密迁移与换机 | 部分完成 | desktop/backups.js、desktop/backups.cjs 支持配置与聊天包、加密合并迁移、覆盖恢复点及重复会话处理。profiles.log 验证双配置迁移。 | 1162422 按项目和类别筛选、冲突逐项处理、换机检查与显式模型替换。已测跨进程导入导出、脱敏，待真实换机。 |
| 16.3 | 偏好双向同步与加密资料 | 部分完成 | desktop/profile-sync.cjs、desktop/work-sync.cjs 和 desktop/workflows.js 支持偏好自动同步、冲突选择及加密资料手动同步。work-sync-allow.log 验证模板恢复。 | 会话内可选择空闲时自动加密同步，密钥不落盘，冲突或目标异常暂停。已测本地推拉及停止，待双机冲突和真实云服务验证。 |
| 17.1 | 重复设置合并与保留项 | 部分完成 | desktop/settings.js | 并发上限已统一到「交互与限制」，其他入口跳转定位。继续核对其他重复项与明确保留的手动选项。 |
| 17.2 | 跨提供商备用模型逐次确认 | 已验收 | desktop/main.cjs 的备用模型循环在跨提供商前核对一次性授权，默认及关闭均拒绝。scripts/test-mode-settings.cjs 和 output/implementation/mode-settings-review.log 覆盖拒绝、允许一次、再次拒绝及主模型还原。 | 现有授权测试使用本机模拟服务。若提供商路由或重试机制变更，复测拒绝后不外发和多候选顺序。 |
