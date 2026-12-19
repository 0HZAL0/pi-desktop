# Pi Desktop 2.0.0 · 原位确认、用量与主题一致性验收

2026-12-20 · Windows x64 · Electron 45.7.0 · 本地开发预览版

[离线图集](../dist/consistency-qa/Pi-Desktop-2.0-QA/index.html) · [PNG 与图集 ZIP](../dist/consistency-qa/Pi-Desktop-2.0-QA.zip) · [界面规范](motion.md) · [上轮验收](precision-qa.md)

## 本轮修复

| 范围 | 观察和结论 |
| --- | --- |
| 原位确认 | [修复前](../dist/consistency-red.log)在同一坐标间隔 140 ms 点击，删除和归档的第二次点击计数为 1、2 时均执行了回调。现共用 250 ms 保护，检查按下与点击时间，连续触发会延长保护。默认聚焦取消，主动键盘确认和正常鼠标确认各执行一次。外点、滚动、取消和触发节点失效不执行。已测试[侧栏、右键入口](../dist/consistency-entries.log)、[助手](../dist/consistency-consistency-1.log)、[MCP 与 Skills](../dist/consistency-detail-1.log)。 |
| 移除项目 | [右键](../dist/consistency-qa/Pi-Desktop-2.0-QA/v1.4/41-深色-移除项目与归档范围.png)和[项目管理](../dist/consistency-qa/Pi-Desktop-2.0-QA/v1.4/20-浅色-项目管理移除范围.png)都显示 2 条会话、含 1 条已归档。同目录另一模式的会话不计入，磁盘文件保留。空项目显示 0。提交前重新核对会话集合、模式及归档数量。[回收站测试](../desktop/trash.test.cjs)覆盖过期范围、跨模式及还原。 |
| 用量 | 已确认的零值、全未知、部分缺失分别显示 0、未知和已知下限。输入 30、输出 12、两项缓存未知时显示 ≥ 42，缺 1 条。Pi 初始化零计数按未知处理。[模型对比](../dist/consistency-compare.log)通过回环服务和模拟用量表测出 0 与 ≥ 42 两列，生成速度为 0 和 6，费用为 0 和未知。汇总缺失不改变预算阻断。趋势图用 –、0、?、斜纹、实心柱区分 5 种情况。[同毫秒样例](../dist/consistency-qa-1.5-1.log)两条回复各为 30 / 100 Token、5 / 8 Token/s、0.25 / 0.90 美元，多窗口复核一致。 |
| 版本 | 从应用 package.json 读取更新版本、对比基准和备份版本。原图误用了运行时 45.7.0。[开发入口](../dist/consistency-dev.log)及[独立 x64 解包目录](../dist/consistency-packaged.log)实测应用界面均显示 v2.0.0。配置与聊天备份预览也按同一版本断言。解包目录仅用于验证版本，跳过资源编辑和签名，不用于分发。 |
| 实心文字按钮 | [原图 24 点取色](../dist/consistency-action-pixels.log)覆盖两个思考强度选中项和更新按钮。亮色底 #B65030 配白字，暗色底 #DE805E 配 #303030。计算样式测得默认、悬停、按下对比度分别为 5.02 / 5.82 / 6.80 和 4.62 / 5.10 / 5.66。键盘焦点内描边，禁用态透明度 50%。危险确认保留危险色。 |
| 上下文气泡 | 外框 8 CSS px 圆角，距圆环上方 8 CSS px，阴影和开合曲线复用选择气泡。760 × 550 下实测长内容可滚动，Tab 进入、刷新后保留焦点、Esc 返回圆环。每次打开和关闭各采样 17 帧，检查快速反转、禁用动效以及模拟系统减少动效。 |

## 验收证据

- [常规测试](../dist/consistency-full.log)含 96 项 Node 单元测试和 31 组 Electron 桌面检查，[深色启动及系统减少动效](../dist/consistency-reduced.log)通过 25 组。日志含无效地址和跨模式拒绝等预期错误。
- [新增专项](../scripts/test-consistency.cjs)每次 21 项，共 105 项。检查记录含鼠标回调次数、颜色、对比度、实际取色、焦点和透明度序列。另有 3 个侧栏实际入口和一次并行计量专项。
- 上轮滑块保持数值、双栏留白、压缩阈值、键盘提示和箭头旋转每次 25 项，共 125 项。[双栏像素](../dist/consistency-pixels.log)独立核对双主题四档缩放。布局回归在 760×550、960×640、1240×820、1440×900、1920×1080 各测双主题，共 50 个组合。

| 测试设置 | 本轮专项 | 上轮专项 | 窗口与动效 |
| --- | --- | --- | --- |
| 100% | [21 项](../dist/consistency-consistency-1.log) | [25 项](../dist/consistency-precision-1.log) | [10 组](../dist/consistency-style-1.log) |
| 125% | [21 项](../dist/consistency-consistency-1.25.log) | [25 项](../dist/consistency-precision-1.25.log) | [10 组](../dist/consistency-style-1.25.log) |
| 150% | [21 项](../dist/consistency-consistency-1.5.log) | [25 项](../dist/consistency-precision-1.5.log) | [10 组](../dist/consistency-style-1.5.log) |
| 200% | [21 项](../dist/consistency-consistency-2.log) | [25 项](../dist/consistency-precision-2.log) | [10 组](../dist/consistency-style-2.log) |
| 模拟系统减少动效 | [21 项](../dist/consistency-consistency-reduced.log) | [25 项](../dist/consistency-precision-reduced.log) | [10 组](../dist/consistency-style-reduced.log) |

[18 次专项进程结果](../dist/consistency-results.txt)均为 0。另含 [23 项输入、表格、代码和断线检查](../dist/consistency-ui-2.log)、[滚动与危险操作](../dist/consistency-detail-1.log)及[异步切换和组件回归](../dist/consistency-component-1.25.log)。本轮针对产品行为的修改均在常规及减少动效回归前完成。

## 图集与复测

使用相互独立的临时用户目录，通过 Electron 的 capturePage 采集界面。覆盖 11 类、197 种状态、浅深两套主题及 100%、125%、150%、200% 四档，共 1,576 张原图。每项状态均采集两套主题和四档缩放，五档窗口属于单独的交互回归。保留上轮全部 189 种状态组合，新增以下 8 种。

- 助手删除确认、含归档会话的项目移除、项目管理移除范围、空项目移除、侧栏原位归档。
- 趋势图缺失标记、同毫秒回复的不同用量状态、小窗上下文气泡。

[图集核对](../dist/consistency-audit.log)检查每个标签、文件时间、原图尺寸和副本字节。[离线交互](../dist/consistency-gallery.log)检查筛选、放大、翻页及所有原图解码。[压缩校验](../dist/consistency-archive.log)逐项对比 SHA-256，包含 index.html 及全部 PNG。图集目录中的 v1.x 为功能分类，全部使用 2.0.0 开发版。目视抽查项目确认的两个入口、归档、检查更新、模型多选、用量趋势、回复明细和小窗上下文等代表性原图。其余组合通过程序检查。

### 测试过程中的失败

- 首次[工作流截图](../dist/consistency-unpriced-1.log)在恢复后等待完成超时。样例模型没有单价，预算保护阻止继续。为工作流样例按模拟用量套用本地价格表，超预算样例的步骤费用和合计保持一致。产品预算逻辑保留，[四个批次重拍](../dist/consistency-workflows.log)均已完成。
- [侧栏截图](../dist/consistency-transition.log)受切换后刷新和并行窗口焦点影响，气泡在采集时关闭过早。等待切换稳定并对测试窗口启用 Chromium 焦点模拟，重新采集失败批次。[100%](../dist/consistency-sidebar-capture.log)、[150%](../dist/consistency-recapture-150.log)、[200%](../dist/consistency-last-capture.log)均重新通过。图集首次生成早于 150% 补拍完成，等待所有批次写完后重新生成。额外验证同坐标第二击前焦点在取消、第二击后气泡仍打开，未修改真实用户焦点设置。
- 早期指针测试在弹窗外释放鼠标后检查焦点，结果不稳定。改为在同一面板内移出按钮再释放，使用 Tab 往返验证焦点。键盘确认测试补齐 Electron 的 char 事件。

## 适用范围

本机实测 Windows x64 客户端、真实控件及本地 RPC。隔离模拟了模型回复、费用、更新源、网络异常、会话和工作流。跨显示器为 Chromium 设备参数切换，系统减少动效为启动参数模拟。未验证真实多屏切换、Windows ARM64 硬件、外部服务及跨设备同步，也未执行安装、覆盖升级或卸载。没有使用日常账号、实际付费服务或日常配置。未生成新安装包，未提交、推送或发布。本轮结论仅适用于本地界面与交互验收。

