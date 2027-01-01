# Pi Desktop 更新日志

## [v2.3.1](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.3.1) · 2027-01-01

[Windows x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.1/Pi-Desktop-Setup-x64.exe) · [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.1/Pi-Desktop-Setup-arm64.exe) · [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.1/Pi-Desktop-Portable-x64.zip) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.1/SHA256SUMS.txt)

- 长会话优先显示阅读位置附近的消息。切换分屏、调整窗口宽度或更改阅读间距时，保留阅读位置，原本在底部的会话继续跟随底部。
- 减少回答结束、滚动和刷新侧栏时的重复布局。长代码在后台分段高亮，改善流式输出期间的响应。
- 同一项目下符合条件的普通聊天可复用空闲进程。安装版会回收空闲的模型进程，恢复后直接发送已有草稿可能多等片刻。
- 项目检查点改为后台扫描，减少主窗口停顿。保存知识库时复用未变更文档的编码结果，缩短大库的保存时间。
- 优化设置和会话摘要的打开速度。Windows x64 用户级安装新增从官方 v2.3.0 升级时的中断恢复支持。

## [v2.3.0](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.3.0) · 2026-12-31

[Windows x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.0/Pi-Desktop-Setup-x64.exe) · [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.0/Pi-Desktop-Setup-arm64.exe) · [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.0/Pi-Desktop-Portable-x64.zip) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.3.0/SHA256SUMS.txt)

- 工作面板的标签栏移到窗口标题栏下方。悬停全屏按钮或聚焦后按 ↓，可将面板移到左、右、上、下，填满工作区或与聊天区均分空间。拖动分割线调整宽度或高度，双击恢复默认。
- 左右或上下交换时，两块区域平滑换位。从横向分屏切换到纵向分屏时淡入淡出。关闭界面动效后直接切换。
- 可将工作面板连同打开的标签移到独立窗口。关闭独立窗口后，面板回到主窗口，保留网页状态和编辑草稿。
- 编程项目的新标签页可直接打开「项目文件」「终端」和「Git」，移除原来的「项目工作台」弹窗。已自定义快捷入口的用户可在「…」中添加这些工具。文件预览的标签显示文件名，文本和 Markdown 长段落随面板宽度换行。
- 使用自动布局时，缩窄窗口会先收起工作面板，再收起导航栏。拉宽窗口后按相反顺序恢复，保留手动收起的状态。
- 统一标题栏、侧栏和输入区的对齐。输入区的文字与工具按钮对齐加号，发送按钮保留原位。过长的会话名在末尾渐隐，消息滚到标题栏下方时逐渐淡出。
- Windows x64 用户级安装新增从正式版 2.2.2 升级时的中断恢复，继续支持 2.1.0、2.2.0 和 2.2.1。旧安装器缓存缺失或校验失败时，升级会在卸载前停止。

## [v2.2.2](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.2.2) · 2026-12-30

[Windows x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.2/Pi-Desktop-Setup-x64.exe) · [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.2/Pi-Desktop-Setup-arm64.exe) · [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.2/Pi-Desktop-Portable-x64.zip) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.2/SHA256SUMS.txt)

- 分屏或拖动窗口边缘时，输入框会随宽度变化及时收起工具，给模型、发送和停止按钮留出空间。收起的工具可从「更多输入工具」使用，空间恢复后自动归位。
- 统一主窗口标题栏、输入工具和两侧发送按钮的对齐。权限菜单避开 Windows 窗口按钮，设置列表改善了高缩放下的首尾裁切，展开选项后会滚动到可操作的位置。
- 侧边聊天沿用当前模式的发送键，支持独立查找，阻止发送空白消息。主会话完成首轮、侧边收到回复后可在两边空闲时转为分支。
- 工作面板会复用空白标签并定位已打开的工具。新标签页按可用宽度排列入口，连续修改快捷入口时保留最后的选择。
- 从会话摘要和设置进入运行中心时，筛选和续接操作保持一致。按 Esc 优先关闭最上层菜单，避免误关会话摘要或待发队列。
- 调整联网设置时只更新所选模式。跨模式复制会筛选适用的选项，恢复默认时可逐项选择。修改快捷键保留搜索和焦点，从二级页面返回时恢复原分类和滚动位置。
- 修复了工具授权卡片先于命令详情出现时，状态行可能缺少命令、停在等待授权或重复计数的问题。重新打开运行中的会话时，工具状态与授权请求保持一致。
- Windows x64 用户级安装新增从正式版 2.2.1 升级时的中断恢复，继续支持 2.1.0 和 2.2.0。旧安装器缓存缺失或校验失败时，升级会在卸载前停止。

## [v2.2.1](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.2.1) · 2026-12-29

[Windows x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.1/Pi-Desktop-Setup-x64.exe) · [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.1/Pi-Desktop-Setup-arm64.exe) · [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.1/Pi-Desktop-Portable-x64.zip) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.1/SHA256SUMS.txt)

- 打开文件、选择项目目录和另存为统一使用 Windows 系统窗口。导出时可以修改文件名，取消或发现目标文件已变化时保留原文件。
- 多个窗口同时导出到同一文件时，只保留先保存的一份。用 Windows 短文件名覆盖时保留原长文件名。若保存目录被替换或目录链接改指，Pi 会停止写入并提示重新选择。
- 在输入框用 `@` 查找最近附件。历史附件支持多选加入草稿、隐藏和恢复。退出前会提醒未保存的内容。
- 离开临时会话时回收标签页，放弃侧边聊天草稿和未保存的文件修改前请求确认。
- 修复引用工具条关闭时突然缩小的问题。对齐会话摘要和浏览器按钮，恢复工作台图钉与关闭按钮的间距。
- 撤销完全访问权限、替换项目目录或更改目录链接后，正在运行的工作流会在下次工具调用前停止。旧版暂停任务可在核对模型连接后继续剩余步骤。
- 一键迁移时将历史会话和上下文窗口设置映射到目标设备的模型服务。超出上下文限制后重新打开会话仍显示超限原因。
- Windows x64 用户级安装的升级中断恢复支持正式版 2.1.0 和 2.2.0，恢复前验证对应的旧版安装器。

## [v2.2.0](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.2.0) · 2026-12-28

[Windows x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.0/Pi-Desktop-Setup-x64.exe) · [Windows ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.0/Pi-Desktop-Setup-arm64.exe) · [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.0/Pi-Desktop-Portable-x64.zip) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.2.0/SHA256SUMS.txt)

### 设置、模型与对话

- 设置分为「通用」「聊天」「查阅」「编程」。模式偏好独立保存，可预览差异并从其他模式复制所选设置。复制后分别修改，互不联动。
- 已有会话保留各自的模型。切换前检查附件、待续接任务和上下文容量。目标模型不支持工具时，可取消切换或选择仅讨论。仅讨论期间不会自动切到有工具权限的备用模型。
- 生成期间默认按 `Enter` 排队、`Ctrl + Enter` 追加指令。可按模式互换默认行为，编辑、删除或调整待发消息的顺序。
- 各模式可单独设置压缩模型、压缩策略和中断后的续接方式。改进长对话中附件、工具记录和未完成任务的保留。

### 工作面板与资料

- 右侧工作面板整合浏览器、文件预览和侧边聊天。「会话摘要」集中展示运行中心、文件差异、来源和上下文，支持固定和调宽。
- 阅读密度、内容宽度、代码样式和回答统计可按模式设置。改进表格导出、附件预览和批量下载。
- 新增记忆可在消息下方核对和撤销。知识库支持内容去重、版本保留、迁移和清理。外置知识库离线时保护原索引，仍可聊天和保存普通设置。
- 改进浏览器标签页授权和管理员窗口授权。管理员窗口辅助程序仅适用于 Windows x64。

### 升级注意事项

- 三个包均未签名。升级前请备份配置、聊天记录和项目文件，并核对下载文件的 SHA-256。
- 官方 2.1.0 x64 当前用户原目录升级时，安装器会先校验旧版缓存。缓存缺失或损坏时停止升级。若安装进程在移除旧版或复制新版文件时中断，请等待自动恢复完成后再重试。断电、系统重启或恢复进程同时退出不在保障范围内。
- ARM64 版已检查归档和关键模块架构，尚未在 Windows on Arm 设备上实测。便携版更新前请退出并备份整个目录，只替换 `App`，保留 `Data` 和 `Workspace`。

## [v2.1.0](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.1.0) · Windows x64 与 ARM64

- Windows x64 可从插件市场安装 Computer Use。点击输入框的电脑图标切换当前会话，右键打开设置。普通聊天和编程模式分别记忆授权，支持按应用限制访问。
- 可查找并启动软件、还原窗口、读取控件和截图、使用快捷键、拖放文件及跨软件复制粘贴。后台优先使用控件，前台输入可能使用真实键鼠。管理员窗口需单独授权。
- 长任务根据操作进展检测循环，结果不明的写入需复核。顶部提示条显示运行状态，支持暂停、交还和双击 Esc 停止。
- 新增内置浏览器、分屏、独立任务和「询问 Pi」网页标注。网站权限单独管理，登录等敏感步骤可由用户接管。
- 提供 x64 和 ARM64 安装版、x64 便携版及 SHA256SUMS.txt。安装包未签名，升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

## [v2.0.6](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.6) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.6/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.6/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.6/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.6/SHA256SUMS.txt)。三份文件均未签名。升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

- 新增插件市场。前往「设置 → 会话与工具 → 插件市场」按需安装、启用、更新、回退或卸载插件。安装前核对权限，下载后校验签名和文件摘要。
- Windows x64 可选装 Computer Use 0.1.4，在授权网页和独立测试窗口中读取资料、填写表单、绘图或整理到 Excel。可选仅观察、逐步确认或单次任务授权。需要已配置的 OpenAI 兼容 Chat Completions 模型，模型服务可能计费。
- 操控期间显示蓝色渐变边框、模型名和操作指针。连按两次 Esc 可停止。跨窗口锁定会话权限，写入前核对网页来源，撤销绘图后旧结果失效。

## [v2.0.5](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.5) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.5/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.5/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.5/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.5/SHA256SUMS.txt)。三份文件均未签名。升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

- GitHub API 限流时，更新设置会显示本地重试时间，并通过 GitHub 正式发布页核对版本。备用检查只提示版本和下载入口，自动安装仍需通过安装包校验。
- 5 分钟内重复检查会复用已有结果。限流期间暂停自动请求，重启后仍记住等待时间。开启自动检查时，到期后会再次请求 API。
- 修复 Windows 源码版任务栏显示旧图标的问题。源码版使用独立的应用标识，首次启动后可从开始菜单固定「Pi Desktop 源码版」。

## [v2.0.4](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.4) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.4/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.4/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.4/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.4/SHA256SUMS.txt)。三份文件均未签名。升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

- 输入框圆环按会话、提供商和模型记住上下文窗口。新会话沿用最近一次手动调整的值，切回旧会话不会改变新会话的默认值。配置备份、恢复和共享目录同步也会保留这些默认值。
- 编程权限按会话保存。同一项目的新会话沿用最近选择的权限，已有会话保留自己的设置。新项目默认逐项确认。
- 自动重试时实时显示等待倒计时。连续失败的详情默认收起，可逐条展开，重试结束时保留手动展开的内容。
- 优化流式输出时的界面响应和内存占用。文字分批淡入，代码在本条回复结束时高亮。切回生成中的会话时，已有文字直接显示。

## [v2.0.3](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.3) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.3/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.3/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.3/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.3/SHA256SUMS.txt)。三份文件均未签名。升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

- 文件引用跟随输入光标。发送时在正文对应位置插入路径，模型可按需读取已选内容。无法解析的本地文件只发送路径。完整路径可能包含用户名和目录名，发送前请核对。
- 修复大图与文档混发时附件不可读、导出聊天丢失附件正文、恢复后会话目标丢失、取消旁问漏记用量的问题。

- 已发送的聊天图片显示为缩略图，悬停可查看文件名。点击缩略图即可预览，滚轮缩放，放大后拖动查看，按 Esc 退出。历史会话和消息编辑共用相同的预览方式。

- 普通文件和图片分组统计，可以独立展开或收起。图片缩略图下方显示读取操作、文件名、状态和用时。点击这一行可展开或收起参数与输出。点击缩略图可查看大图，用滚轮缩放，放大后可拖动图片，按 Esc 或点击 × 关闭。历史会话保留工具当时返回的图片，原文件移动或修改后仍可查看。

- 点击停止或按 Esc 暂停后，空输入框右下角会显示 ▶。请求失败时，报错下方可直接点「继续」。续接沿用原任务，不增加用户消息气泡，保留草稿、附件和技能标签。完成后合并工作过程，用时扣除暂停等待。从历史报错继续会先确认创建分支，工作区文件保持现状。

- 输入框中键入 `/` 可按分组或最近使用查找 29 个内置指令、当前已启用的技能和本机自定义提示词。支持中英文、全拼、首字母和模糊检索。拼音选字期间实时筛选，选字按键留给输入法，也可直接点菜单。
- 斜杠菜单支持用 +、PgUp 或 ↑ 选上一项，用 −、PgDn 或 ↓ 选下一项。Tab 只填充高亮指令，保留原列表，可继续切换并反复填充。底部键位提示可直接点击。修复中文输入法把加减键追加到拼音后导致菜单消失的问题。
- `/btw` 可沿用近期对话单独提问。`/plan` 先给出方案，经确认后才在主会话执行。`/goal` 设置本会话目标。编程项目中可查看 Git 差异、审查改动、生成开发说明，并在核对文件范围后撤销指定检查点的修改。

- 对话请求报错默认显示中文提示和错误码。点击提示展开紧凑的原文块，右侧按钮可复制中文提示、错误码和脱敏原文。保留可用的 HTTP 状态码、服务商错误码和网络错误码。无服务端状态的中断显示「请求已中断 · PI_ABORTED」，暂停单独标记。历史会话重开后也会显示中文提示。

- 对话按提问整理。工作时依次显示进展和对应的工具调用，完成后点击最终回答上方的「用时」即可展开或收起过程。工具组可以分别查看。
- 最新一轮的最终回复常显快捷按钮。如果本轮中断，最近一条完整回复的按钮和详情一起常显。悬停或键盘聚焦时显示该条回复的速度、用时及完成时间，历史回复的按钮同时显示。提问下方的发送时间和操作按钮一起显隐，时间在左，按钮在右。

- 支持为单个源码目录启用任务中自动续接。可在自动压缩设置里关闭，安装版和便携版不读取源码试用标记。
- 长任务按来源保留用户更正和工具报告，窗口足够时保留刚读到的小文件。可从桌面摘要恢复到新分支，原会话和磁盘文件保持不变。
- 新增本机压缩统计，检查点未确认或连续失败时自动暂停，核对后可解除暂停。详见[试用验收](docs/context-trial.md)。

- 修复首次解锁或磁盘响应较慢时，快捷命令菜单尚未加载就打开会话，导致界面停在“正在准备会话”的问题。

- 在自动压缩设置里开启“任务中自动续接（试用）”后，长任务可以缩短可回读的历史工具结果，必要时整理早期历史并继续。该选项默认关闭，下一次发送时生效。
- 续接保留用户原文和后续更正，区分工具记录中的进度与独立验收。新摘要会合并重复日志并按剩余空间控制长度。若返回的摘要过长，只有在可回读节选已经足够腾出空间时才沿用节选继续。不会重放工具或重复提交当前消息。
- 增加输出预留及可用输入量显示，压缩前检查实际请求预算。切换模型、拒绝压缩或中止任务时，保留原始记录和未发送的内容。

## [v2.0.2](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.2) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/SHA256SUMS.txt)。三份文件均未签名。升级前请备份。便携版请保留 Data 和 Workspace，只替换 App 目录。

- 编程模式下，「文件修改记录」改为输入框上方的气泡，支持查看差异和搜索项目历史。开启「完全访问」后，输入框用警示色标识当前权限，权限气泡中的风险说明也使用同色。
- 输入 `/` 可搜索当前启用的技能和桌面命令。支持方向键选择、Tab 或点击填充，选中命令后按回车才执行。
- 同一轮工具调用有成功也有失败时，在工具记录标题显示失败与成功次数。折叠和重新打开会话后仍可查看。
- 新增「设置 → 模型服务 → 会话标题」。可为新会话单独选择标题模型，首轮成功后后台生成标题。默认使用首条消息，手动改名优先。
- 消息下方默认只显示最新一条的复制按钮。鼠标悬停或键盘聚焦时显示对应消息的完整操作，连续多条回复也按条显示。
- 查阅和编程仅在新会话的输入框上方显示工作区。点击项目名可在两行气泡中复制路径或切换工作区。悬浮或键盘聚焦后可用 × 切到未关联状态。原项目的权限、历史、草稿和附件独立保留。

## [v2.0.1](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.1) · Windows x64 与 ARM64

提供 [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-x64.exe)、[ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-arm64.exe)、[x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Portable-x64.zip) 和 [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/SHA256SUMS.txt)。ARM64 安装版为同版本补充发布，未在 ARM64 真机运行。三份文件均未签名。升级前请备份，便携版仅替换 App 目录，保留 Data 和 Workspace。

- **模型与思考**　不支持思考或仅启用关闭档时隐藏输入框控件。强制思考模型在输入框、助手和模型编辑器中隐藏关闭档，可选思考模型仍能关闭和重新开启。统一模型搜索，缺少可用模型时引导配置并保留草稿。
- **附件与上下文**　支持系统多选、拖放、粘贴、文件夹筛选、项目引用和按页或工作表选择。显示提取结果与发送预算。已发送附件默认折叠，可单独编辑或移除。结构化记录避免误折叠普通正文，缺少可靠记录的旧消息保留原文。
- **项目与会话**　隔离新项目草稿和附件，关闭窗口前提示无法恢复的内容。查阅与编程展示当前项目，支持主动关联。内置文件选择器双击保留多选，会话搜索支持方向键、回车定位及输入法组词保护。
- **授权与恢复**　审批期间统一显示等待授权。整轮撤销和反向恢复按实际操作列出删除、还原、重建的文件，并保留冲突检查。
- **便携使用**　内置 Git Bash、Python 和 pip，支持项目独立依赖。已在同机两个盘符之间验证资料往返、离线安装和依赖复用。

## [v2.0.0](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.0)

相对 v1.6.0，本次把长对话、项目操作和后台任务整合到同一个桌面客户端。

### 对话与用量

- 点击输入框中的圆环查看当前上下文占用，手动压缩时可以指定需要保留的内容。回复原文仍留在历史记录中。
- 查看工具调用、重试和生成状态。使用统计可按时间和对象筛选并导出，部分缺失时显示已知小计及缺失条数。
- 后台生成支持排队、追加指令和停止后核对待发消息。新增目录、引用、收藏和回答版本对比。

### 编程与工作工具

- 编程权限按项目保存，新增审批、文件差异与检查点恢复。终端命令可能影响项目之外的文件，恢复检查点无法撤销所有外部操作。
- 工作台提供文件浏览、编辑、终端和 Git 操作。工作工具提供联网、MCP、Skills、记忆、本地知识库、多模型并行对比与备用模型配置。
- 支持配置任务步骤、定时执行、暂停与恢复。应用关闭期间不补跑。每步开始前检查预算，单次模型调用仍可能超支。
- 支持使用共享目录手动交换部分偏好。账号、会话和提供商凭据不通过此功能同步。并发修改不会自动合并。

### 可靠性与交互

- 修复停止生成与队列编辑并发时的消息遗漏，保留需要核对的发送状态。暂停工作流独立于已结束的日志上限。
- 区分同毫秒的不同回复，修复用量、定位及操作目标混用。统一双栏代码操作、主题对比度、小窗输入和气泡动效。
- 归档和删除增加连点保护。移除项目时明确列出当前模式内包含归档的会话数量，保留磁盘文件。

### 升级注意事项

安装包沿用此前的应用标识，安装时可能覆盖已有版本。升级前请分别备份配置和聊天记录。两个安装包均未签名，Windows 可能显示未知发布者。已验证 x64 解包后的程序启动和核心交互，ARM64 版已核验架构及包内文件。尚未实测 ARM64 真机运行及两种架构的安装、覆盖升级和卸载。
