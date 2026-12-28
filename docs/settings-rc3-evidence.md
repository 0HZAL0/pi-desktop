# RC3 逐项证据索引

[RC4 增量复验](settings-release-review.md)补充了 06.5.4 代码 ZIP、06.9.1 跨会话引用、06.6.6.4 引用版本恢复、11.6 浏览器扩展的证据。下表保留 RC3 时点的结论。

[原始验收清单](settings-acceptance-matrix.md)的 141 个编号均在下表中。记录 RC2 和本次增量回归的覆盖范围与缺口。列出的脚本只证明其断言覆盖的行为，不能据此认定整组或所有视觉细节已完成。未列专项的编号仍沿用原验收清单中的状态。

脚本简名对应 scripts/test-名称.cjs、scripts/gate-名称.cjs 或 desktop/名称.test.cjs。测试范围和真实环境限制见[候选包报告](settings-release-review.md)。

| 编号 | 需求 | 已有复验依据或缺口 |
| --- | --- | --- |
| 01 | 通用设置与跨模式复制 | mode-settings · 跨模式复制预览、模板隔离和自动保存 |
| 02 | 设置窗口导航 | settings-layout、settings-caption · 两种主题、窄窗分类及双屏缩放 |
| 03.1 | 共享服务与模式模型列表 | preference-effects · 模型顺序与隐藏按模式隔离，未穷尽所有拖动组合 |
| 03.2 | 服务预设与自定义连接 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 03.3 | 模型能力匹配与覆盖 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 03.4 | 共享计费规则 | provider-billing、providers.test · 地址和密钥联动、能力重置、计费覆盖、连接测试 |
| 04.1 | 新会话模型与旧会话保留 | session-settings · 会话覆盖、重启隔离与模型输出上限 |
| 04.2 | 模式默认思考强度 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 04.3 | 高级生成参数 | session-settings · 会话覆盖、重启隔离与模型输出上限 |
| 04.4 | 多备用模型与故障切换 | mode-settings · 备用顺序、原模型恢复、逐次允许或拒绝 |
| 05.1 | 发送快捷键 | workspace-start · 旁问快捷键、文件命中、未命中不外发及移到首位 |
| 05.2 | 模式独立输入预测 | predictions · 三模式、停用、取消和受限输入 |
| 05.3 | 独立草稿与附件恢复 | draft-restart、mode-settings · 三次进程启动和过期附件保护 |
| 05.4 | 输入伸缩与大编辑器 | composer-resize · 换行、选区、阅读位置与跟随 |
| 05.5 | 输入栏工具固定与排序 | tool-pins · 输入栏、代码栏固定与模式隔离 |
| 05.6 | 单击长按及滚轮切换 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 05.7.1 | 忙时排队和临时反转 | mode-settings、task-queue · 快捷键反转、追加、排队、取消和释放槽位 |
| 05.7.2 | 内嵌队列与暂停排队 | mode-settings、task-queue · 快捷键反转、追加、排队、取消和释放槽位 |
| 05.7.3 | 任务暂停与中断继续 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 06.1 | 三种模式工作记录 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.2 | 公开推理摘要四种显示 | preference-effects · 四个显示选项逐一写入回读，真实推理流的视觉表现待验 |
| 06.3.1 | 工作记录详细度与折叠 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.3.2 | 工作阶段合并与净差异 | tool-activity、chat-turns · 连续步骤分组、乱序和重复事件；复杂净差异待验 |
| 06.3.3 | 短结果展开与长记录查看 | work-progress、tool-activity · 实时过程、重开、同类分组与预览 |
| 06.3.4.1 | 内嵌授权及高风险确认 | cu-ui、review-grants · 逐次授权、拒绝与降级；电脑工具使用模拟目标 |
| 06.3.4.2 | 授权范围及拒绝补充 | cu-ui、review-grants · 逐次授权、拒绝与降级；电脑工具使用模拟目标 |
| 06.3.4.3 | 过程错误与恢复提示 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.4 | 回答统计预设及自定义 | response-stats · 用量与统计显示 |
| 06.5.1 | 代码主题与即时预览 | preference-effects · 三档代码主题应用与切换；复杂语法配色待验 |
| 06.5.2 | 代码工具栏操作与排序 | tool-pins · 输入栏、代码栏固定与模式隔离 |
| 06.5.3.1 | 行号与视觉换行 | 整应用冒烟 · 流式收尾、视觉换行、行号、独立代码块 |
| 06.5.3.2 | 长代码智能折叠 | answer-outline · 嵌套折叠、目录跳转和代码换行保持 |
| 06.5.4 | 代码复制、ZIP 与保存项目 | single-file、changes.test · 独占新建、冲突和检查点撤销；代码 ZIP 仍需端到端验收 |
| 06.5.5.1 | 右侧单文件编辑 | single-file · 创建、外部编辑冲突与覆盖确认 |
| 06.5.5.2 | 交互作品与版本 | answer-media · 作品隔离、公式与 Mermaid 渲染 |
| 06.5.5.3.1 | 分模式代码执行 | code-runner、project-links · 执行、只读限制、输入输出和结果预览 |
| 06.5.5.3.2 | 代码输出与右侧控制台 | code-runner、project-links · 执行、只读限制、输入输出和结果预览 |
| 06.5.5.3.3 | 执行环境检测和安装 | code-runner.test · 优先发现便携解释器和项目环境；未在用户电脑安装依赖 |
| 06.5.6.1 | 摘要入口与新标签页 | workspace-start · 旁问快捷键、文件命中、未命中不外发及移到首位 |
| 06.5.6.2 | 功能独立宽度与复位 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.3 | 会话独立工作区与图钉 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.4 | 收起、关闭与未保存状态 | overview-sizing、pinned-workspace、attachment-panel · 浮层固定、复位和未保存操作 |
| 06.5.6.5 | 自动布局与窄屏覆盖 | settings-layout、settings-caption · 两种主题、窄窗分类及双屏缩放 |
| 06.6.1 | 阅读密度与预览 | preference-effects、chat-turns · 三档密度切换和五种窗口下的逐行间距 |
| 06.6.2 | 表格副本与导出 | sheet、table-export.test · 编辑副本、原件隔离和表格导出 |
| 06.6.3 | 本地数学公式 | answer-media · 作品隔离、公式与 Mermaid 渲染 |
| 06.6.4.1 | 图片智能排版 | tool-activity · 多图换行、历史预览、缩放及复位 |
| 06.6.4.2 | 图片悬浮、右侧及全屏 | tool-activity · 多图换行、历史预览、缩放及复位 |
| 06.6.4.3 | 图片批量下载及格式转换 | image-export.test · 批量原图、路径清理与重名避让 |
| 06.6.4.4 | 图片裁剪与标注 | attachment-crop、cu-vision.test · 选区、扁平化遮挡与视觉策略；模拟图 |
| 06.6.5 | Mermaid 图表 | answer-media · 作品隔离、公式与 Mermaid 渲染 |
| 06.6.6.1 | 网页打开方式 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.2 | 网页来源汇总及双向定位 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.3 | 本地文件链接与编辑器 | project-links、document-links · 菜单、来源去重、定位及历史版本 |
| 06.6.6.4 | 消息引用及上下文回跳 | audit · 版本定位、引用回跳、保留原稿 |
| 06.6.7 | 增量渲染 | 整应用冒烟 · 流式收尾、视觉换行、行号、独立代码块 |
| 06.6.8 | 回答目录与多级折叠 | answer-outline · 嵌套折叠、目录跳转和代码换行保持 |
| 06.7.1 | 消息操作栏显隐 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.7.2 | 按模式定制消息按钮 | message-actions · 错误复制、快捷操作、固定和焦点 |
| 06.8.1 | 编辑消息保留版本 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.8.2 | 临时指定重生成模型 | temporary-model · 单次再生成后恢复主模型 |
| 06.8.3 | 重生成与新会话分支 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.9.1 | 多消息与跨会话引用 | audit、reference-picker · 多选插入、当前会话及跨会话收藏；未验证任意消息跨会话排序和用量 |
| 06.9.2 | 跨会话收藏 | audit · 收藏、标签、备注和跨模式定位 |
| 06.9.3 | 多级分支树 | message-versions、message-fork · 版本、分支、拒绝恢复及原文不变 |
| 06.9.4 | 独立侧边聊天 | side-history、workspace-start · 隔离、转分支、快捷键和关闭提示 |
| 06.10.1 | 分模式阅读跟随 | composer-resize · 换行、选区、阅读位置与跟随 |
| 06.10.2 | 回到会话默认显示最新 | chat-turns、audit · 重开历史和显式定位；冷启动长会话底部位置待验 |
| 06.11.1 | 正文和代码字体 | preference-effects · 设置字体、代码字体、清空后回退 |
| 06.11.2 | 全局字号与阅读密度 | preference-effects · 分别检查正文和代码字号、阅读密度 |
| 06.11.3 | 按模式设内容宽度 | preference-effects · 三档宽度对应的实际 CSS 变量 |
| 07.1 | 上下文圆环和占用明细 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.2 | 三种压缩策略 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.3 | 手动压缩和单次重点 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.4 | 结构化摘要和原文保护 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.5 | 独立压缩模型 | summary-route · 压缩使用独立模型，主模型和草稿不变 |
| 07.6 | 摘要管理和纠正 | summary-route · 摘要纠正、保留原文和下轮读取 |
| 07.7.1 | 压缩故障安全重试 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.7.2 | 压缩后仍超限处理 | context-budget-ui、context-boundary-ui、context-continuity-ui · 预算、手动重点、异常压缩和超限 |
| 07.7.3 | 中断续接策略 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 07.8.1 | 模型切换容量预检 | summary-route · 容量预检保留草稿，不触发付费调用 |
| 07.8.2 | 模型切换能力预检 | attachments · 图像能力预检和 Windows OCR；未穷尽历史附件组合 |
| 08.1 | 助手仅限聊天模式 | 整应用冒烟、preference-effects · 模式隔离及查阅隐藏助手历史控件 |
| 08.2 | 助手继承聊天提示词 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.3 | 按模式追加系统提示 | 整应用冒烟 · 三模式提示词、工具、草稿和模式重置 |
| 08.4 | 集中助手管理 | mode-settings、effort · 助手管理页、默认模型及思考强度 |
| 08.5.1 | 助手模型三种规则 | mode-settings、effort · 助手管理页、默认模型及思考强度 |
| 08.5.2 | 分层思考强度 | effort · 可用挡位、滚轮、切换模型和助手默认值 |
| 08.5.3 | 逐项生成参数覆盖 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.6.1 | 切换助手新建会话 | 整应用冒烟 · 助手选择、长按、滚轮、草稿与历史隔离 |
| 08.6.2 | 助手历史三种视图 | preference-effects · 三种历史视图逐一切换和读取持久化值 |
| 08.7.1 | 助手打包分享和迁移 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.7.2 | 助手独立副本 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.7.3 | 助手回收站及关联处理 | assistant-management.test、assistant-recycle · 继承、分层设置、分享、副本和回收 |
| 08.8.1 | 模板和斜杠指令统一管理 | mode-settings、key-bindings · 模板调用、变量复用和改键冲突 |
| 08.8.2 | 模板变量和快捷调用 | mode-settings、key-bindings · 模板调用、变量复用和改键冲突 |
| 09.1 | 长期记忆作用域 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.2 | 四种记忆写入方式 | preference-effects、mode-settings · 四种写入策略回读，记忆回执撤销；未穷尽自动写入条件 |
| 09.3 | 按需调用长期记忆 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.4 | 去重、冲突和写入回执 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.5 | 独立记忆管理 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.6 | 记忆回收和会话联动 | memory-admin、memory-admin.test、mode-settings · 范围、检索、回执撤销和联动回收 |
| 09.7 | 回收站分层保留期 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.8 | 多知识库关联和会话例外 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.9 | 按需检索与限制来源 | trash.test、knowledge-bases.test · 分层回收、会话例外、检索隔离 |
| 09.10 | 文档导入及来源更新 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.11 | 文档历史版本与恢复 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.12 | 知识库存储与清理 | document-sources、document-retention · 关联更新、版本保护和内外目录迁移 |
| 09.13 | 跨模式会话搜索 | chat-finder、chat-organizer · 跨模式定位、筛选、多选和批量恢复 |
| 09.14 | 会话多选与分组整理 | chat-finder、chat-organizer · 跨模式定位、筛选、多选和批量恢复 |
| 09.15 | 阅读导出与可导入备份 | history-transfer、reading-export.test · 独立进程导出导入、脱敏、编辑和附件排除 |
| 10.1–10.2 | 附件入口、统一引用与截图 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.3 | 附件选区与批量发送 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.4 | 历史附件复用 | reference-picker、attachment-batch、attachment-history · 统一引用、批量选区和加密副本 |
| 10.5 | 项目跨模式可见性 | project-visibility、project-retention · 跨模式项目与历史保留 |
| 10.6 | 移除项目与历史保留 | project-visibility、project-retention · 跨模式项目与历史保留 |
| 11.1 | 分模式联网策略 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.2 | 主备搜索与多源核对 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.3 | 会话浏览空间与身份 | browser-spaces · 身份、Cookie 隔离、重启及临时空间排除 |
| 11.4 | 网页引用与分级授权 | web-policy、gate-services、browser-site-origin · 策略、回环搜索及跨站拒绝 |
| 11.5 | 后台批量下载 | download-batches · 两个已授权本地下载和加入草稿 |
| 11.6 | 外部浏览器扩展 | edge-companion · Edge 配对、读取、只读与撤销；Chrome 未通过加载验证 |
| 12.1 | 电脑操作授权 | cu-ui、review-grants · 逐次授权、拒绝与降级；电脑工具使用模拟目标 |
| 12.2 | 电脑视觉及隐私 | attachment-crop、cu-vision.test · 选区、扁平化遮挡与视觉策略；模拟图 |
| 12.3–12.4 | 编程权限与完全访问 | cu-ui、review-grants · 逐次授权、拒绝与降级；电脑工具使用模拟目标 |
| 12.5 | 编程权限继承 | changes.test · 同项目继承、旧会话不变、自定义规则失效回退 |
| 13.1 | 统一扩展管理与作用域 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 13.2 | 扩展安装、依赖与回退 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 13.3 | 扩展调用与细粒度授权 | cu-ui、extension-scopes.test、gate-windows · 本地签名源安装升级回退、作用域和 MCP 授权 |
| 14.1 | 工作流编辑与触发 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.2 | 混合模式工作流授权 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.3 | 并发调度和运行中心 | workflow-draft、mixed-workflow、workflow-tools、task-queue · 草稿、跨模式与并发 |
| 14.4 | 安全重试、恢复与预算 | gate-recovery、context-continuity-ui · 恢复检查点、不重复派发 |
| 15.1 | 主题、字体和三档密度 | settings-layout、settings-caption · 两种主题、窄窗分类及双屏缩放 |
| 15.2 | 全局提醒与游戏模式 | cu-ui、整应用冒烟 · 提醒、声音、通知音量 |
| 15.3 | 统一快捷键设置 | key-bindings · 冲突、模板与工作面板快捷键 |
| 16.1 | 模式复制、重置与撤销 | mode-settings · 跨模式复制预览、模板隔离和自动保存 |
| 16.2 | 加密迁移与换机 | gate-profiles、work-sync · 双资料迁移、损坏文件拒绝、加密同步 |
| 16.3 | 偏好双向同步与加密资料 | gate-profiles、work-sync · 双资料迁移、损坏文件拒绝、加密同步 |
| 17.1 | 重复设置合并与保留项 | settings.js 静态复核 · 工作流入口跳转唯一并发控件，其他重复项仍待人工检查 |
| 17.2 | 跨提供商备用模型逐次确认 | mode-settings · 备用顺序、原模型恢复、逐次允许或拒绝 |
