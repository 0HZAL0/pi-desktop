# Pi Desktop 2.0.0 本地发布前验收

2026-12-19 · Windows x64。保留 [上轮验收](reliability-qa.md)及其图集。以下截图来自本轮最终源码的 Electron 客户端。账号、对话、用量、外部服务响应和失败场景均为隔离样例。功能目录中的编号用来分类，全部属于相同的 2.0.0 开发预览版。

[打开图集](../dist/preflight/Pi-Desktop-2.0-QA/index.html) · [下载 ZIP](../dist/preflight/Pi-Desktop-2.0-QA.zip) · [逐图目录](../dist/preflight/inventory.json) · [打包核对日志](../dist/pre-gallery.log)

## 本轮修复

| 问题 | 实现及验证 |
| --- | --- |
| 小窗末行裁切 | [原测试](../dist/pre-red.log) 在 125% 下测得输入框高 110 px，行高 24 px，上下内边距共 8 px，插入后尚有 6 px 未滚到底。按实际行高向下取整，改为 104 px 容纳 4 行。输入到文末、换行、缩放或按 Ctrl+End 后末行完整。用户滚回文首后静置不跳回。删除后恢复 32 px 单行。保留原外宽、底部定位和外层高度过渡。 |
| 并行对比显示原文 | 复用对话的 Markdown、DOMPurify 和代码工具栏。对比文本中的原始 HTML 以文本显示。验证加粗、标题、列表、表格、语法高亮、复制原文、独立折叠和换行、长行内部滚动、超长文本和无普通会话操作。测试复制时拦截写入，避免改变实际剪贴板。 |
| 工作工具风格不一 | 在七个标签页复用工作工具样式。选择控件保留 select 的键盘语义，用 Chromium 可定制的顶层选择框配合应用的色彩、圆角、滚动条和过渡。长名称可选，空列表禁用。工作流用时钟图标、24 小时输入和上下键调整，支持清空、简写 930 和错误校验。移除步骤内层边框、系统缩放手柄和数值框微调箭头。 |
| 断线重试把半截回答拼在一起 | [首次复现](../dist/pre-extra4.log) 和 [单测失败](../dist/pre-retry-red.log)。Pi 内部重试后，收到新文本才替换旧片段。对比结果显示重试次数，保留各次请求的计量。若没有替代文本，已有内容仍可见。此修改不关闭 Pi 自身的连接重试。普通故障转移仍受已有输出和取消条件限制。 |

## 验收证据

- [100% 关闭界面动效](../dist/pre-extra-off.log)、[125% 正常动效](../dist/pre-extra-final.log)、[150% 深色及系统减少动效](../dist/pre-extra-dark.log)。在真实 Electron 窗口测试文本插入、Shift+Enter、删除、手动滚动、三档窗宽、时间键盘操作、选择气泡键盘及焦点、双栏代码和危险标签。一个本地 SSE 连接发送部分内容后被主动断开，另一个完成。验证前者经历 3 次内部重试后只显示一次片段及错误，后者正常显示。示例费用为测试注入值。
- [本地协议测试](../dist/pre-loopback.log) 使用四个回环 SSE 路由。以临时提供商存储构建运行配置，使用测试模式许可的 fixture 提供商注册各模型。通过界面逻辑选择模型，经 Pi RPC、对应 SDK 请求至本机，再回到聊天正文。覆盖 Chat Completions、Responses、Claude Messages、Gemini 流式生成。没有使用真实密钥，不等同于真实服务商认证和计费测试。
- [隔离升级](../dist/pre-upgrade.log) 用 v1.6 的写入代码准备临时资料，核对三种提供商、300 条消息、150 条独立用量以及小窗双主题。另测[上下文压缩](../dist/pre-compact.log)。同步测试用两个临时配置对象和同一目录，模拟保存失败、损坏文件、回滚和重新导入。文件修改冲突保护、单文件与整轮恢复由工作台及检查点用例覆盖。同步目录采用显式读写，并不自动合并两台设备的同时编辑。
- 回归上轮[队列与后台](../dist/preflight-1.9-1.log)、[工作流保留及恢复](../dist/preflight-2.0-1.log)、[同毫秒用量及消息目标](../dist/preflight-1.5-1.log)、[归档管理与恢复](../dist/preflight-1.4-1.log)。同步检查管理页焦点、主动暂停无失败状态、暂停工作流不可移除和[快速返回重开后仅保存一次](../dist/pre-rapid-dialog.log)。并行运行时原测试固定等待 90 ms 过早读取结果，改为监听真实 close 事件，保留立即重开的次序。
- 界面按 11 组功能、2 种主题、100% / 125% / 150% 设备缩放采集。161 种状态，322 个图集条目，966 张原图。所有 33 批都通过边界检测。核对每个文件的新鲜度、主题配对、尺寸、复制一致性、图片解码及离线交互。解压校验 966 张 PNG 和 HTML 的 SHA-256，ZIP 共 78,833,766 字节。目视检查重点原图和分组缩略图，未逐像素人工审核全部图片。

## 窗口与交互复验

- [完整 npm test](../dist/pre-desktop.log) 通过 93 项单元测试和 31 组桌面检查，包含 19 项上一轮可靠性测试。760 × 550、960 × 640、1240 × 820、1440 × 900、1920 × 1080 五档窗口的最大对齐偏差分别是 0.323、0.177、0.010、0.010、0.010 CSS px。并行采集期间曾出现[窗口失焦导致滚轮悬停测试失败](../dist/pre-focus-interrupted.log)。单独执行后通过。桌面测试按原有行为刷新了 Git 忽略的 preview.png。
- 另做了双主题交互断言。[管理列表重绘后保留焦点](../dist/pre-check-1.4-1.log)及[工作流暂停时禁用移除](../dist/pre-check-2.0-1.log)均通过。
- [浅色工作工具总览](../dist/preflight/工作工具-浅色.png) · [深色工作工具总览](../dist/preflight/工作工具-深色.png)。总览按中央弹窗裁切，原始整窗截图见图集。所有缩放使用 Electron 设备缩放参数，并非三台物理显示器。切换窗口大小和缩放为代表用例，未穷举每个页面在每个窗口尺寸上的所有操作。

## 复测入口

使用 PowerShell，在项目根目录操作。以下测试要求独立的本机临时资料和可用的前台窗口。各组依次运行，避免占用同一焦点。

```powershell
npm.cmd test
$electron = '.\node_modules\electron\dist\electron.exe'
& $electron scripts/test-loopback.cjs --smoke
& $electron scripts/test-upgrade.cjs --smoke
& $electron scripts/test-rapid-dialog.cjs --smoke
$env:PI_REVIEW_VERSION='1.12'
$env:PI_QA='1'
$env:PI_QA_DIR='preflight-probe'
$env:PI_UI_CHECK='1'
& $electron scripts/review.cjs --smoke --force-device-scale-factor=1.25
& $electron scripts/review.cjs --smoke --force-device-scale-factor=1 --check-no-motion
& $electron scripts/review.cjs --smoke --force-device-scale-factor=1.5 --smoke-dark --force-prefers-reduced-motion
Remove-Item Env:PI_UI_CHECK
Remove-Item Env:PI_REVIEW_VERSION
```

按上一轮报告的截图步骤重新采集时，使用新的 PI_QA_DIR 目录名。本轮使用 preflight。运行 scripts/gallery.cjs、scripts/audit-gallery.cjs 和 scripts/test-gallery.cjs 时保持 PI_QA 和 PI_QA_DIR 不变。

## Windows 构建和发布判断

**建议只用于隔离测试，待完成安装、升级和目标硬件验收后再公开发布。** 版本号仍为 2.0.0。两种安装包沿用原应用标识且未签名，直接运行安装程序可能更新现有安装。

| 安装包 | 字节数 | SHA-256 |
| --- | ---: | --- |
| [x64](../dist/preflight-build/x64/Pi-Desktop-Setup-x64.exe) | 198156832 | `9ee0e6a5e8f5276fd0fed9c5043373867ad1a3eb3e15a4ca31f5c0f336575edd` |
| [ARM64](../dist/preflight-build/arm64/Pi-Desktop-Setup-arm64.exe) | 184618249 | `072fd5e7d748669a1bc01d798153f4530e0c744a522a549f9188b3837a0457b2` |

- 本地离线构建 [x64](../dist/pre-build-x64.log) 和 [ARM64](../dist/pre-build-arm64.log)。[安装器审计](../dist/pre-audit.log)直接读取 NSIS 内部归档。检查每个包的 76 个桌面文件与源码哈希、版本、主要依赖、主程序及 Node、Koffi 和 Pi 的原生组件架构。未打入测试源文件或用户配置数据库。[SHA-256 清单](../dist/preflight-build/SHA256SUMS.txt)已独立复算。构建主机 Node 22.17.0 在 ARM64 依赖准备期间收到引擎版本提示。包内使用 Node 24.24.0。未使用 ASAR，保留现有运行布局。
- [深色模式与系统减少动效](../dist/pre-reduced.log)源码回归通过 25 组。启动窗口底色和第一帧都是 #191919。

- [x64 安装包解出程序](../dist/pre-payload.log)在本机 Windows x64 运行，使用临时配置、深色和系统减少动效，25 组全部通过。首次从提取目录根启动时，测试脚本依赖的相对路径 desktop/ui.js 不存在，[拖入测试超时](../dist/pre-payload-cwd.log)。切换工作目录到解包后的 resources/app 再跑，通过拖入、会话、项目、设置、RPC 和中止等用例。程序文件和安装包未修改。

### 待验证项

1. 本机没有可用的 Windows Sandbox、独立虚拟机或获授权的测试机。未运行安装器，也未验证安装器覆盖升级、系统注册、快捷方式、卸载和真实升级后的数据保留。临时数据升级与安装器解包运行分别检验数据读取和程序本身。
2. 未在 ARM64 硬件启动或运行交互。架构和字节一致性检查无法验证设备兼容性。
3. 未连接真实付费账户、外部搜索、远程 MCP、在线同步软件或实际第二台设备。服务商计费、真实认证、跨设备并发冲突和断电恢复仍需专门环境。测试中的模型网络中断由本机服务主动断开连接。
4. 本轮只做本地修改、测试和构建，未安装覆盖、提交、推送或发布。

## 后续本机复验

[本机补充验收报告](local-release-check.md)记录双架构归档、更新器、Windows 临时快捷方式、旧版续聊与重启、两份资料同步、HTTPS 和 stdio、意外退出恢复的验证结果。仍保留上面的真实安装、ARM64 真机及外部服务限制。
