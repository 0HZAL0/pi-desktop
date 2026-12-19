# Pi Desktop 2.0.0 开发预览版 · 界面整改复验

2026-12-19，Windows x64 本地 Electron。保留[上一轮图集和记录](style-qa.md)。本轮只在工作区修改源码、运行隔离测试并采集界面，未安装、推送或发布。原有安装包早于此次修复。

[离线图集](../dist/ui-verified/Pi-Desktop-2.0-QA/index.html) · [PNG 与浏览页 ZIP](../dist/ui-verified/Pi-Desktop-2.0-QA.zip) · [原图索引](../dist/ui-verified/inventory.json) · [界面规范](motion.md)

图集使用模拟用户、会话、模型、任务、费用和联网结果。截图来自实际客户端，网络错误、服务延迟和用量缺失使用可重复的本地样例。列表按功能归类，目录版本号用于标识功能来源。解压后打开 index.html，支持筛选、搜索、点击放大、再点查看原始大小、方向键翻页和 Esc 返回。

手动目视抽检包括小窗输入框、缺失用量卡片、审批、工作流、暂停恢复、双栏代码、原文与任务角标。其余页面使用图集预览和运行时测量。并未逐张人工放大所有缩放版本。

## 图集核对

- [44 批采集](../dist/ui-batches.log)全部成功。按功能、状态名、主题和缩放核对[上轮 1,344 个组合](../dist/polish-audit.log)，无遗漏。新增小窗部分缺失、用量为零、用量全部缺失、回答版本原文、左右独立代码操作、渲染与原文并排、后台任务角标七种状态。
- 11 组功能共 175 种状态，双主题各 175 种。100%、125%、150%、200% 每档 350 张，共 1,400 张 PNG。所有原图的采集时间晚于最终客户端源码，完成 PNG 格式、尺寸、主题配对和逐文件字节核对。分组概览见[浅色工作工具](../dist/ui-verified/工作工具-浅色.png)和[深色工作工具](../dist/ui-verified/工作工具-深色.png)。
- [离线浏览验收](../dist/polish-gallery.log)逐张解码，检查筛选、搜索、缩放和键盘翻页。[压缩包核验](../dist/polish-archive.log)逐项读取，1,400 张图片及 index.html 的 SHA-256 均与图集目录一致。ZIP 共 142,131,614 字节，SHA-256 为 `105AF85CCD2E906A30DF5E5E11896C15DBF52C9762A916939F3835D489D4B48B`。

## 逐项验收

| 项目 | 验证方法与证据 |
| --- | --- |
| 标题栏 | [修改前](../dist/component-before.log)工作工具的按钮宽 31 px、图标 15 px。现从每次截图所在窗口读取可见标题栏按钮的实际矩形，校验 34×34 CSS px、图标宽 18 px、上边和外侧留白 16 px、标题与按钮中线偏差不超过 0.6 px。文件选择器从其自身窗口读取。正文图标保留各自尺寸。 |
| 主操作 | [实测](../dist/checked-components-1.25.log)审批与工作工具前景、背景一致。普通、指针悬停、按下三种状态下，浅色文字对比度依次为 5.02、5.82、6.80，深色为 4.62、5.10、5.66。另测 Tab 返回后的焦点轮廓和禁用透明度 50%。首次多窗口并行测试中焦点被其他窗口取走，现先确认目标窗口获得焦点，再送入按键。 |
| 使用统计 | 三张卡片分别比较标题和主值的顶部坐标，偏差不超过 0.5 px。主值 18 px，说明 12 px。覆盖完整、部分缺失、全部缺失、真零、长数字、美元、人民币和 760×550 小窗。已知小计和缺失条数分行，聚合口径未变。 |
| 工作工具 | 延迟读取联网页再切同步页，旧实现等待时从 740 px 降到 292 px，正文字符数变成 0。现在数据到达前原内容保留，锁定旧操作。[逐帧记录](../dist/checked-components-1.25.log)中每帧依次为时间、弹窗高度、正文字符数、标题和轨道位置。断言等待期间高度不变、切换中正文非空、标题轨道不动且有过渡帧。另测七页连续切换、落后响应、模拟失败重试、关闭后重开及禁用动效。 |
| 快速重开 | 旧实现重开模型时立即删除退出节点。现关闭即停用、清空密码并释放编辑器字段 ID，淡出结束再回收。覆盖获取模型、添加和编辑模型、创建和编辑助手、未保存更改返回。[动态弹窗](../dist/checked-exit.log)另验退出尺寸、遮罩和队列、后台任务重开后的事件接收。[普通模式](../dist/checked-rapid-normal.log)和[减少动态效果](../dist/checked-rapid-reduced.log)下，未保存确认快速返回并重开后只保存一次。 |
| 顶部按钮 | 模拟 0、1、12、105、0 个任务。整改前宽度在 28–51 px 间变化。现在宽高固定 28 px，相邻按钮和标题坐标保持稳定。105 个任务显示 99+，可访问名称含 105。角标显示和隐藏为 140 和 105 ms，[减少动态效果](../dist/checked-components-reduced.log)下两者均为 0。 |
| 对比 | [并行模型](../dist/checked-compare.log)检查宽表、长代码独立滚动、行号、复制、工具栏、单列中断和部分回复。回答版本检查左右分别折叠、换行、切换原文、切换选择后恢复状态和真实分支跳转。共同渲染入口验证正文 15 px、标题从 22 到 15 px，测试 HTML 输入控件和脚本链接不生成可操作元素。 |

### 标签切换实测

以下数据按每次 requestAnimationFrame 读取正文长度和外框高度。空内容指该采样点正文长度为零。帧数随机器负载变化，验收关心是否出现空帧、固定元素是否移动，以及减弱动效时是否直接切换。

| 运行条件 | 采样次数 | 正文为空 | 取整后的不同高度数 | 标题 / 滑块顶部 |
| --- | ---: | ---: | ---: | --- |
| 修复前 | 100 | 29 | 3 | 16 / 62 px |
| 修复后，125% | 107 | 0 | 33 | 16 / 62 px |
| 修复后，系统减少动态效果 | 104 | 0 | 2 | 16 / 62 px |

## 回归中发现并修正的问题

1. [四档缩放下首次工作流回归](../dist/polish-qa-2.0-1.log)均停在等待“恢复”。运行中进度刷新导致最终回调被误判为过期。现分别跟踪用户切换标签与页内刷新，允许同次访问内更新，旧页面的回调不能替换新页面。验证首步暂停、插入 101 次其他运行、禁止移除、恢复第二步及预算提示。
2. [125%](../dist/polish-final-1.9-1.25.log) 和 [200% 多窗口后台暂停](../dist/polish-final-1.9-2.log)曾在停止确认前回收 Pi，出现“Pi 已断开”。[定序回归](../dist/final-pause-red.log)固定让结束事件先于回执到达，旧实现提前释放一次。现在等待队列恢复记录处理完回执后再回收，暂停和停止均检查回执前释放零次、完成后释放一次。[专项测试](../dist/final-pause.log)和[同档复测](../dist/ui-verified-1.9-2.log)覆盖两类队列、跨窗口拒绝、草稿恢复与暂停状态。日志中预期的跨窗口拒绝、编辑中止及故障注入会输出错误，由后续状态断言判定结果。

## 运行记录

- [全量测试](../dist/verified-full.log)包含 94 项单元测试，无失败、取消或跳过，随后通过常规 Electron 回归 31 组。模型对比、输入框和工具控件的[专项日志](../dist/checked-compare.log)另有 23 条通过断言。
- 深色减少动效回归与截图并行运行时，[首轮日志](../dist/verified-reduced.log)记录助手长按选择等待超时和窗口失焦。结束采集、保留相同测试条件单独执行 `electron . --smoke --smoke-dark --force-prefers-reduced-motion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling`，[完整重跑](../dist/isolated-reduced.log) 25 组通过，包括助手长按、滚轮及历史隔离。失焦时的并行自动化仍可能不稳定。全量桌面和图集采集应分开运行。
- 标题栏、开关、下拉列表和代码工具栏按截图实测。窗口矩阵有 [100%](../dist/checked-matrix-1.log)、[125%](../dist/checked-matrix-1.25.log)、[150%](../dist/checked-matrix-1.5.log)、[200%](../dist/checked-matrix-2.log) 四档，双主题共 40 组，另跑[减少动态效果](../dist/checked-matrix-reduced.log) 10 组。模拟屏幕变化后检查菜单贴边和留白取整。
- 组件复验使用 `PI_COMPONENT_CHECK=1`，动态弹窗使用 `PI_EXIT_CHECK=1`，矩阵使用 `PI_STYLE_CHECK=1`，并行对比使用 `PI_UI_CHECK=1` 加 `--review=1.12`。这些环境变量每次只启用一个，均使用 `electron scripts/review.cjs --smoke` 和独立的 `PI_QA_DIR`。快速确认另用 `electron scripts/test-rapid-dialog.cjs --smoke`。
- 重新生成时指定全新的输出目录，避免覆盖已验收的原图。采集、索引、核对与压缩可在 PowerShell 7 下执行以下命令。

```powershell
$env:PI_QA = '1'
$env:PI_QA_DIR = 'repeat-' + (Get-Date -Format yyyyMMdd-HHmmss)
$env:PI_QA_SCALES = '4'
$env:PI_QA_BASELINE = 'dist/style-qa/inventory.json'
.\scripts\capture-style.ps1 -out $env:PI_QA_DIR
node scripts/gallery.cjs
if ($LASTEXITCODE) { throw '图集生成失败' }
node scripts/audit-gallery.cjs
if ($LASTEXITCODE) { throw '原图核对失败' }
& .\node_modules\electron\dist\electron.exe scripts/test-gallery.cjs 2>&1 | Out-Host
if ($LASTEXITCODE) { throw '浏览器验收失败' }
.\scripts\archive-style.ps1 -out $env:PI_QA_DIR
```

## 验收边界

- 实测本机 Electron 窗口、鼠标和按键事件、渲染树、截图与本地 Pi RPC。五档目标窗口为 760×550、960×640、1240×820、1440×900、1920×1080，允许系统窗口取整产生小于 4 CSS px 的差异。窗口矩阵重点检查标题、顶部按钮、工作工具模型参数、输入区与可见边界。各功能截图使用标准窗口或专门的小窗用例。
- 缩放由 Electron 启动参数控制，跨屏通过设备像素比切换模拟，系统减少动态效果通过 Chromium 参数模拟。真实多屏、Windows ARM64、干净安装、覆盖升级、卸载、真实外部服务与实际跨设备同步未测。未使用日常账户、真实资料或付费接口。
- 本轮是开发版界面验收。正式发布前仍需重新构建并在隔离 Windows 环境和对应硬件上验证。
