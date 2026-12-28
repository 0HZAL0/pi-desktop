# RC6 逐组验收索引

对照[原始验收清单](settings-acceptance-matrix.md)的 141 个编号。RC6 栏明确区分本轮新增复验与[既有证据](settings-rc5-evidence.md)。每组按实际断言记录，不能推定其余操作路径都已验证。发布环境见[验收报告](settings-release-review.md)。

| 编号 | 项目 | 证据来源 | 核验范围和边界 |
| --- | --- | --- | --- |
| 01 | 通用设置与跨模式复制 | 沿用 RC5 | mode-settings · 跨模式复制预览、模板隔离和自动保存 |
| 02 | 设置窗口导航 | RC6 复验 | settings-layout、settings-caption · 再次验证通用与三模式共 37 页，三种窗口、两种主题。双屏 150% 和 175% 下检查系统按钮图标、背景和弹窗避让 |
| 03.1 | 共享服务与模式模型列表 | RC6 复验 | preference-effects · 聊天、查阅、编程各自派发拖放事件，验证首尾互换与还原、持久顺序、其他模式不变和拖放目标接受事件。未使用物理鼠标 |
| 03.2 | 服务预设与自定义连接 | 沿用 RC5 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 03.3 | 模型能力匹配与覆盖 | 沿用 RC5 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 03.4 | 共享计费规则 | 沿用 RC5 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 04.1 | 新会话模型与旧会话保留 | 沿用 RC5 | session-settings · 会话覆盖、重启隔离与模型输出上限 |
| 04.2 | 模式默认思考强度 | 沿用 RC5 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 04.3 | 高级生成参数 | 沿用 RC5 | session-settings · 会话覆盖、重启隔离与模型输出上限 |
| 04.4 | 多备用模型与故障切换 | 沿用 RC5 | mode-settings · 备用顺序、原模型恢复、逐次允许或拒绝 |
| 05.1 | 发送快捷键 | 沿用 RC5 | mode-settings、mode-settings.test · 主输入框默认排队，Ctrl+Enter 反转，忙时改用追加指令的配置按模式保存。旁问另见 workspace-start |
| 05.2 | 模式独立输入预测 | 沿用 RC5 | predictions · 三模式、停用、取消和受限输入 |
| 05.3 | 独立草稿与附件恢复 | 沿用 RC5 | draft-restart、mode-settings · 三次进程启动和过期附件保护 |
| 05.4 | 输入伸缩与大编辑器 | 沿用 RC5 | composer-resize · 换行、选区、阅读位置与跟随 |
| 05.5 | 输入栏工具固定与排序 | 沿用 RC5 | tool-pins · 输入栏、代码栏固定与模式隔离 |
| 05.6 | 单击长按及滚轮切换 | 沿用 RC5 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 05.7.1 | 忙时排队和临时反转 | 沿用 RC5 | mode-settings、task-queue · 快捷键反转、追加、排队、取消和释放槽位 |
| 05.7.2 | 内嵌队列与暂停排队 | 沿用 RC5 | mode-settings、task-queue · 快捷键反转、追加、排队、取消和释放槽位 |
| 05.7.3 | 任务暂停与中断继续 | 沿用 RC5 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 06.1 | 三种模式工作记录 | 沿用 RC5 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.2 | 公开推理摘要四种显示 | 沿用 RC5 | preference-effects · 注入公开摘要片段和完成事件，验证四种策略下实际展开、折叠和隐藏。真实提供商输出仍需单独确认 |
| 06.3.1 | 工作记录详细度与折叠 | 沿用 RC5 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.3.2 | 工作阶段合并与净差异 | 沿用 RC5 | changes.test、tool-activity、chat-turns · 连续步骤分组、乱序、重复事件。三次修改只保留初始到最终的增删行，排除已恢复文件和临时文件 |
| 06.3.3 | 短结果展开与长记录查看 | 沿用 RC5 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.3.4.1 | 内嵌授权及高风险确认 | 沿用 RC5 | cu-ui、review-grants · 逐次授权、拒绝与降级。电脑工具使用模拟目标 |
| 06.3.4.2 | 授权范围及拒绝补充 | 沿用 RC5 | cu-ui、review-grants · 逐次授权、拒绝与降级。电脑工具使用模拟目标 |
| 06.3.4.3 | 过程错误与恢复提示 | 沿用 RC5 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.4 | 回答统计预设及自定义 | 沿用 RC5 | response-stats · 用量与统计显示 |
| 06.5.1 | 代码主题与即时预览 | 沿用 RC5 | answer-media、preference-effects · 两种界面主题与三种代码主题组合，检查关键字、字符串、注释及差异增删行的计算颜色 |
| 06.5.2 | 代码工具栏操作与排序 | 沿用 RC5 | tool-pins · 输入栏、代码栏固定与模式隔离 |
| 06.5.3.1 | 行号与视觉换行 | 沿用 RC5 | 整应用冒烟 · 流式收尾、视觉换行、行号、独立代码块 |
| 06.5.3.2 | 长代码智能折叠 | 沿用 RC5 | answer-outline · 嵌套折叠、目录跳转和代码换行保持 |
| 06.5.4 | 代码复制、ZIP 与保存项目 | 沿用 RC5 | code-zip、single-file、changes.test · 从界面选择代码到 ZIP 解压核对内容、顺序和语言。保存路径由测试替身提供 |
| 06.5.5.1 | 右侧单文件编辑 | 沿用 RC5 | single-file · 创建、外部编辑冲突与覆盖确认 |
| 06.5.5.2 | 交互作品与版本 | 沿用 RC5 | answer-media · 作品隔离、公式与 Mermaid 渲染 |
| 06.5.5.3.1 | 分模式代码执行 | 沿用 RC5 | code-runner、project-links · 执行、只读限制、输入输出和结果预览 |
| 06.5.5.3.2 | 代码输出与右侧控制台 | 沿用 RC5 | code-runner、project-links · 执行、只读限制、输入输出和结果预览 |
| 06.5.5.3.3 | 执行环境检测和安装 | 沿用 RC5 | code-runner.test · 优先发现便携解释器和项目环境。未在用户电脑安装依赖 |
| 06.5.6.1 | 摘要入口与新标签页 | 沿用 RC5 | mode-settings、workspace-start、overview-sizing · 会话摘要、面板入口、新标签页和文件检索 |
| 06.5.6.2 | 功能独立宽度与复位 | 沿用 RC5 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.3 | 会话独立工作区与图钉 | 沿用 RC5 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.4 | 收起、关闭与未保存状态 | 沿用 RC5 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.5 | 自动布局与窄屏覆盖 | 沿用 RC5 | quote-history、pinned-workspace、overview-sizing · 760 像素窄窗重启保留 900 像素宽度偏好，布局按窗口限宽 |
| 06.6.1 | 阅读密度与预览 | 沿用 RC5 | preference-effects、chat-turns · 三档密度切换和五种窗口下的逐行间距 |
| 06.6.2 | 表格副本与导出 | 沿用 RC5 | sheet、table-export.test · 编辑副本、原件隔离和表格导出 |
| 06.6.3 | 本地数学公式 | RC6 复验 | answer-media · 公式编辑器导出 LaTeX 源码、SVG 和 PNG，回读源码与原始文本一致，浏览器解码 SVG，原生解码 PNG 并检查有效像素。保存对话框用临时路径替代 |
| 06.6.4.1 | 图片智能排版 | 沿用 RC5 | tool-activity · 多图换行、历史预览、缩放及复位 |
| 06.6.4.2 | 图片悬浮、右侧及全屏 | 沿用 RC5 | tool-activity · 多图换行、历史预览、缩放及复位 |
| 06.6.4.3 | 图片批量下载及格式转换 | RC6 复验 | image-batch · 从图片预览选择批量与转换，排除未勾选项，验证同名避让、PNG/JPEG/WebP 等比尺寸、原图字节和禁用质量框。未覆盖操作系统拖出 |
| 06.6.4.4 | 图片裁剪与标注 | 沿用 RC5 | attachment-crop、cu-vision.test · 选区、扁平化遮挡与视觉策略。模拟图 |
| 06.6.5 | Mermaid 图表 | RC6 复验 | answer-media · 时序图、类图、饼图、流程图和主题切换。通过时序图编辑器导出 MMD、SVG、PNG 并解码，外部第三方编辑器兼容性未测 |
| 06.6.6.1 | 网页打开方式 | 沿用 RC5 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.2 | 网页来源汇总及双向定位 | 沿用 RC5 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.3 | 本地文件链接与编辑器 | 沿用 RC5 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.4 | 消息引用及上下文回跳 | 沿用 RC5 | quote-history、audit · 独立进程发送、重启、预览、版本和跳回来源。模拟服务请求不含本地定位信息 |
| 06.6.7 | 增量渲染 | 沿用 RC5 | 整应用冒烟 · 流式收尾、视觉换行、行号、独立代码块 |
| 06.6.8 | 回答目录与多级折叠 | 沿用 RC5 | answer-outline · 嵌套折叠、目录跳转和代码换行保持 |
| 06.7.1 | 消息操作栏显隐 | 沿用 RC5 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.7.2 | 按模式定制消息按钮 | 沿用 RC5 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.8.1 | 编辑消息保留版本 | 沿用 RC5 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.8.2 | 临时指定重生成模型 | 沿用 RC5 | temporary-model · 单次再生成后恢复主模型 |
| 06.8.3 | 重生成与新会话分支 | 沿用 RC5 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.9.1 | 多消息与跨会话引用 | 沿用 RC5 | chat-finder、reference-picker、quote-history · 跨会话引用、片段、上移下移、预估用量、清空和重启恢复 |
| 06.9.2 | 跨会话收藏 | 沿用 RC5 | audit · 收藏、标签、备注和跨模式定位 |
| 06.9.3 | 多级分支树 | 沿用 RC5 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.9.4 | 独立侧边聊天 | 沿用 RC5 | side-history、workspace-start · 隔离、转分支、快捷键和关闭提示 |
| 06.10.1 | 分模式阅读跟随 | 沿用 RC5 | composer-resize · 换行、选区、阅读位置与跟随 |
| 06.10.2 | 回到会话默认显示最新 | 沿用 RC5 | quote-history、audit · 长会话滚至顶部后退出，重启打开会话定位最新消息，主动引用跳转仍指向原文 |
| 06.11.1 | 正文和代码字体 | 沿用 RC5 | preference-effects · 设置字体、代码字体、清空后回退 |
| 06.11.2 | 全局字号与阅读密度 | 沿用 RC5 | preference-effects · 分别检查正文和代码字号、阅读密度 |
| 06.11.3 | 按模式设内容宽度 | 沿用 RC5 | preference-effects · 三档宽度对应的实际 CSS 变量 |
| 07.1 | 上下文圆环和占用明细 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.2 | 三种压缩策略 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.3 | 手动压缩和单次重点 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.4 | 结构化摘要和原文保护 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.5 | 独立压缩模型 | 沿用 RC5 | summary-route · 压缩使用独立模型，主模型和草稿不变 |
| 07.6 | 摘要管理和纠正 | 沿用 RC5 | summary-route · 摘要纠正、保留原文和下轮读取 |
| 07.7.1 | 压缩故障安全重试 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.7.2 | 压缩后仍超限处理 | 沿用 RC5 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.7.3 | 中断续接策略 | 沿用 RC5 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 07.8.1 | 模型切换容量预检 | 沿用 RC5 | summary-route · 容量预检保留草稿，不触发付费调用 |
| 07.8.2 | 模型切换能力预检 | RC6 复验 | model-history、attachments、context-boundary-ui、temporary-model · 历史图片不阻止纯文字模型，发出请求无图片，切回视觉模型保留原图。切换期间增添附件、修改正文及滚轮切换遇到解析中附件均阻断。待续任务缺少工具能力时的仅讨论交互仍待验证 |
| 08.1 | 助手仅限聊天模式 | 沿用 RC5 | 整应用冒烟、preference-effects · 模式隔离及查阅隐藏助手历史控件 |
| 08.2 | 助手继承聊天提示词 | 沿用 RC5 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.3 | 按模式追加系统提示 | 沿用 RC5 | 整应用冒烟 · 三模式提示词、工具、草稿和模式重置 |
| 08.4 | 集中助手管理 | 沿用 RC5 | mode-settings、effort · 助手管理页、默认模型及思考强度 |
| 08.5.1 | 助手模型三种规则 | 沿用 RC5 | mode-settings、effort · 助手管理页、默认模型及思考强度 |
| 08.5.2 | 分层思考强度 | 沿用 RC5 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 08.5.3 | 逐项生成参数覆盖 | 沿用 RC5 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.6.1 | 切换助手新建会话 | 沿用 RC5 | 整应用冒烟 · 助手选择、长按、滚轮、草稿与历史隔离 |
| 08.6.2 | 助手历史三种视图 | 沿用 RC5 | preference-effects · 三种历史视图逐一切换和读取持久化值 |
| 08.7.1 | 助手打包分享和迁移 | 沿用 RC5 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.7.2 | 助手独立副本 | 沿用 RC5 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.7.3 | 助手回收站及关联处理 | 沿用 RC5 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.8.1 | 模板和斜杠指令统一管理 | 沿用 RC5 | mode-settings、key-bindings · 模板调用、变量复用和改键冲突 |
| 08.8.2 | 模板变量和快捷调用 | 沿用 RC5 | mode-settings、key-bindings · 模板调用、变量复用和改键冲突 |
| 09.1 | 长期记忆作用域 | 沿用 RC5 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.2 | 四种记忆写入方式 | 沿用 RC5 | memory-suggestions.test、preference-effects、mode-settings · 自动、询问、手动和显式四种写入策略，临时要求、拒绝保存、凭据排除及排队多条消息 |
| 09.3 | 按需调用长期记忆 | 沿用 RC5 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.4 | 去重、冲突和写入回执 | 沿用 RC5 | memory-suggestions.test、memory-admin、mode-settings · 避免重复扫描和历史重放，保存回执和撤销。规则匹配无法覆盖所有自然语言 |
| 09.5 | 独立记忆管理 | 沿用 RC5 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.6 | 记忆回收和会话联动 | 沿用 RC5 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.7 | 回收站分层保留期 | 沿用 RC5 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.8 | 多知识库关联和会话例外 | 沿用 RC5 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.9 | 按需检索与限制来源 | 沿用 RC5 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.10 | 文档导入及来源更新 | 沿用 RC5 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.11 | 文档历史版本与恢复 | 沿用 RC5 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.12 | 知识库存储与清理 | 沿用 RC5 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.13 | 跨模式会话搜索 | 沿用 RC5 | chat-finder、chat-organizer · 跨模式定位、筛选、多选和批量恢复 |
| 09.14 | 会话多选与分组整理 | 沿用 RC5 | chat-finder、chat-organizer · 跨模式定位、筛选、多选和批量恢复 |
| 09.15 | 阅读导出与可导入备份 | 沿用 RC5 | history-transfer、reading-export.test · 独立进程导出导入、脱敏、编辑和附件排除 |
| 10.1–10.2 | 附件入口、统一引用与截图 | 沿用 RC5 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.3 | 附件选区与批量发送 | 沿用 RC5 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.4 | 历史附件复用 | 沿用 RC5 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.5 | 项目跨模式可见性 | 沿用 RC5 | project-visibility、project-retention · 跨模式项目与历史保留 |
| 10.6 | 移除项目与历史保留 | 沿用 RC5 | project-visibility、project-retention · 跨模式项目与历史保留 |
| 11.1 | 分模式联网策略 | 沿用 RC5 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.2 | 主备搜索与多源核对 | 沿用 RC5 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.3 | 会话浏览空间与身份 | 沿用 RC5 | browser-spaces · 身份、Cookie 隔离、重启及临时空间排除 |
| 11.4 | 网页引用与分级授权 | 沿用 RC5 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.5 | 后台批量下载 | 沿用 RC5 | download-batches · 两个已授权本地下载和加入草稿 |
| 11.6 | 外部浏览器扩展 | RC6 复验 | edge-companion · 正式 Chrome 159.0.8154.113 与 RC6 扩展 1.2.0 已通过。localhost 页面两次工具栏授权、只读限制、撤销、刷新失效及断开后拒绝读取与链接引用。Chrome for Testing 149 和 Edge 159 回环联测通过 |
| 12.1 | 电脑操作授权 | 沿用 RC5 | cu-ui、review-grants · 逐次授权、拒绝与降级。电脑工具使用模拟目标 |
| 12.2 | 电脑视觉及隐私 | 沿用 RC5 | attachment-crop、cu-vision.test · 选区、扁平化遮挡与视觉策略。模拟图 |
| 12.3–12.4 | 编程权限与完全访问 | 沿用 RC5 | cu-ui、review-grants · 逐次授权、拒绝与降级。电脑工具使用模拟目标 |
| 12.5 | 编程权限继承 | 沿用 RC5 | changes.test · 同项目继承、旧会话不变、自定义规则失效回退 |
| 13.1 | 统一扩展管理与作用域 | 沿用 RC5 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 13.2 | 扩展安装、依赖与回退 | 沿用 RC5 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 13.3 | 扩展调用与细粒度授权 | 沿用 RC5 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 14.1 | 工作流编辑与触发 | 沿用 RC5 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.2 | 混合模式工作流授权 | 沿用 RC5 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.3 | 并发调度和运行中心 | 沿用 RC5 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.4 | 安全重试、恢复与预算 | 沿用 RC5 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 15.1 | 主题、字体和三档密度 | 沿用 RC5 | settings-layout、settings-caption · 两种主题、窄窗分类及双屏缩放 |
| 15.2 | 全局提醒与游戏模式 | 沿用 RC5 | cu-ui、整应用冒烟 · 提醒、声音、通知音量 |
| 15.3 | 统一快捷键设置 | 沿用 RC5 | key-bindings · 冲突、模板与工作面板快捷键 |
| 16.1 | 模式复制、重置与撤销 | 沿用 RC5 | mode-settings · 跨模式复制预览、模板隔离和自动保存 |
| 16.2 | 加密迁移与换机 | RC6 复验 | gate-profiles · 正式 2.1.0 与 2.2.0 打包应用模块在五个独立进程中运行，隔离资料验证升级、回读、损坏文件拒绝和两配置隔离。另在 Windows 沙盒实装并验证正常升级、中断后手动恢复、再次更新和卸载保留档案标记。会话迁移由隔离资料测试覆盖 |
| 16.3 | 偏好双向同步与加密资料 | 沿用 RC5 | gate-profiles、work-sync · 双资料迁移、损坏文件拒绝、加密同步 |
| 17.1 | 重复设置合并与保留项 | RC6 复验 | settings-layout · 222 个页面状态检查顶层标题重复。运行中心跳转后焦点位于唯一并发控件，附件总量滑块和选择器数量控件均存在。未穷尽嵌套对话框的语义重复 |
| 17.2 | 跨提供商备用模型逐次确认 | 沿用 RC5 | mode-settings · 备用顺序、原模型恢复、逐次允许或拒绝 |
