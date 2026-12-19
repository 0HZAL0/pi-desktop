# Pi Desktop 2.0.0 开发预览版 · 滚动布局与确认交互验收

2026-12-19，Windows x64，工作区源码运行的 Electron 客户端。[界面规范](motion.md) · [上轮验收与基线](polish-qa.md)

[离线图集](../dist/detail-qa/Pi-Desktop-2.0-QA/index.html) · [完整 PNG 与浏览器 ZIP](../dist/detail-qa/Pi-Desktop-2.0-QA.zip) · [原图清单](../dist/detail-qa/inventory.json)

[长短列表与滑块对照](../dist/detail-qa/实测细节.png) · [工作工具浅色总览](../dist/detail-qa/工作工具-浅色.png) · [工作工具深色总览](../dist/detail-qa/工作工具-深色.png)

## 截图清点

[44 批隔离客户端采集](../dist/detail-batches.log)覆盖 11 组功能，代码折叠手填和重置后的[设置复拍](../dist/detail-committed.log)已合入。最终为 182 个界面状态，浅色与深色各一套，四档缩放共 1,456 张。新增附件上限连续值、代码折叠连续值和超过百行、模型筛选长列表、选中审批目标路径、MCP 和 Skills 移除确认，共 7 种状态。

- [覆盖核对](../dist/detail-audit.log)按功能组、状态名、主题、缩放核对上一轮 1,400 个组合。全数保留，所有图片均在最终客户端代码更新后重新采集。
- [离线浏览测试](../dist/detail-gallery.log)验证所有原图解码、筛选、搜索、放大和键盘翻页。解压后打开 index.html，顶部可切换缩放比例。点图查看大图，再点查看原始像素，按左右方向键翻页，Esc 返回。
- [ZIP 核验](../dist/detail-archive.log)逐项解压并比对 SHA-256，包含 1,456 张原图与 index.html。压缩包大小 148,674,685 字节，SHA-256 为 `87FE1BDBFF286A57AC87FD5180973A186EEE97B577731182B40D1D74D2E1AA90`。

## 1. 长短列表、轨道与选择气泡

在同一窗口向同一 MCP 列表添加和移除足够长的内容，测量顶部分段控件、卡片、开关与输入框的右边界。再用真实交互展开服务详情及工具日志，双主题复测。表中位移按物理像素表示，坐标为窗口内 CSS px，取两位小数。

| 缩放 | 修复前左移 | 修复后位移 | 开关右沿，短 / 长 | 顶部轨道和卡片共同右沿 |
| --- | ---: | ---: | --- | ---: |
| [100% 复现](../dist/detail-before-1.log) | 6 | 0 | [904 / 904](../dist/detail-retake-1.log) | 921 |
| [125% 复现](../dist/detail-before-1.25.log) | 8 | 0 | [905 / 905](../dist/detail-check-1.25.log) | 922 |
| [150% 复现](../dist/detail-before-1.5.log) | 9 | 0 | [904.33 / 904.33](../dist/detail-retake-1.5.log) | 921.33 |
| [200% 复现](../dist/detail-before-2.log) | 12 | 0 | [903.5 / 903.5](../dist/detail-check-2.log) | 920.5 |

- 使用统计与工作工具共用面板留白内的稳定轨道，报告内容右边与筛选区对齐。嵌套的明细、文件、版本和对比列表保持自己的滚动范围。
- 选择框用原生选项和独立可测的选项滚动区。100% 下 3 项、55 项行宽均为 102 px。技能气泡增加 60 项前后为 78 px。模拟鼠标从热区拖出并保持 760 ms，滑块仍然显示，释放后 820 ms 已隐藏。开启时宽度和透明度过渡分别为 205、140 ms，菜单保留自身过渡。[减少动效](../dist/detail-check-reduced.log)下关闭插值。
- [最初的键盘回归](../dist/probe-c-1.log)发现拖动选择框滚动条后，焦点回到 select，End、Enter 未选中最后一项。现恢复菜单中的选项焦点且不改变滚动位置，Enter 后回到触发框。Esc 取消和长短列表另在矩阵中复验。

## 2. 危险操作

- 清空用量、清空待发消息、删除资料、永久删除、移除项目或工作流、清理到期记录和放弃文件修改在确认配置中显式指定危险语义。外链等普通确认保持原色。提供商保留二次确认，助手、回收站保留原有确认流程。未给草稿内移除附件、暂时移除上下文引用等操作增设确认。
- 实测清空统计按钮正常、悬停、按下的文字对比度约为浅色 5.43 / 6.26 / 7.29，深色 6.26 / 6.68 / 7.17。用鼠标事件、Tab 焦点轮廓和禁用透明度断言复核。
- MCP 与 Skills 的移除复用紧凑气泡。测试分别经过快速双击、取消、Esc、外点、切标签和最后明确确认，确认前配置条数保持为 1，确认后变成 0，工作工具仍打开。沿用当前授权范围的配置更新，不执行源文件删除或卸载服务程序。

## 3. 连续数值滑块

选中块显示整数，近邻刻度按滑块位置避让并恢复。覆盖最小值 0 和 1、标准刻度、刻度前后、中间值和 150。60% 时显示 60，背景只保留 0、25、100。实测方向键、Home、End、Page Up、Page Down、拖动即时跟随和中途取消。首批画面采到了未提交的折叠行数预览，已将采集改为输入并提交，再拍 67 和 150 行状态，并验证恢复默认值。

## 4. 双栏对比

两种对比共用代码与工具栏配色。截图时读取渲染样式，深色弹窗 #242424，代码块和工具栏 #1F1F1F，浅色代码区 #F0EFEA。回答版本取消额外卡片背景，使用同款中线和留白。回归覆盖原文开关、左右独立折叠及换行、切回版本后的状态、代码与宽表独立横滚和复制去行号。[并行对比、输入与表单专项](../dist/detail-compare.log)

## 5. 审批和连续确认

- 原审批目录和路径的 user-select 均为 none，现目录、路径、命令预览可选，按钮和提示保持不可选。实际拖选样例路径，拦截复制事件核对选中文字，未写入日常剪贴板。验证按钮仍可操作且未批准，写入审批拒绝后样例文件保持原样。
- 快速重开时旧确认框立即 inert 并释放 ID。验证仅有一个当前确认按钮，新框默认聚焦取消，旧框的主体和遮罩仍有 110 / 125 ms 退出过渡，退出后清理。含 Esc、外点、取消以及关闭动效后第一次同意、第二次取消的返回值隔离。[动态弹窗专项](../dist/detail-exit.log)
- 并行验收时曾出现[复制事件未捕获](../dist/detail-check-1.log)和[按下态尚未生效](../dist/detail-check-1.5.log)。测试已先等待目标窗口获得焦点和按钮进入按下态，再读取结果。100% 和 150% 的完整重跑记录见第一节。

## 6. 运行范围与限制

- [全量单元与常规桌面](../dist/detail-full.log)通过 94 项单元测试和 31 组 Electron 检查，单元测试无失败、跳过或取消。[深色减少动效桌面](../dist/detail-reduced.log)另通过 25 组。测试日志包含故意输入无效提供商、跨模式访问和已删除对象等场景产生的预期拒绝，均以最终断言和进程退出状态为准。
- [11 个动态弹窗](../dist/detail-exit.log)退出检查通过。[23 项表单与对比检查](../dist/detail-compare.log)包括 200% 下的选择框焦点、粘性代码工具栏、行号偏好、长行滚动、断线和部分输出。
- 矩阵覆盖 [100%](../dist/detail-matrix-1.log)、[125%](../dist/detail-matrix-1.25.log)、[150%](../dist/detail-matrix-1.5.log)、[200%](../dist/detail-matrix-2.log)，双主题下分别运行 760×550、960×640、1240×820、1440×900、1920×1080，另有[系统减少动效模拟](../dist/detail-matrix-reduced.log)。矩阵针对主要窗口与工作工具控件，截图使用标准窗口和专门的小窗场景。
- 账户、项目、模型、工具、账单和异常均为隔离样例。真实客户端处理页面布局、键盘与鼠标事件、本地存储和测试 RPC。物理跨屏移动通过切换设备像素比模拟。目视抽查重点原图，其余组合通过自动边界、颜色、尺寸、内容和文件校验。
- 未测 Windows ARM64 真机、真实多屏、真实服务、跨设备同步、安装、覆盖升级和卸载。本轮只验收本地开发版，未重新构建安装包、覆盖日常版本、提交、推送或发布。

### 复验入口

在 PowerShell 7 进入仓库，沿用 [上一轮的本地采集步骤](polish-qa.md)，使用新目录，将 PI_QA_BASELINE 指向 dist/ui-verified/inventory.json。专项复测通过下面的命令逐个启动。鼠标和键盘测试单独运行，避免同一桌面上的其他窗口切走焦点。

```powershell
$env:PI_QA='1'
$env:PI_QA_DIR='detail-check'
$env:PI_DETAIL_CHECK='1'
$electron='.\node_modules\electron\dist\electron.exe'
$flags=@('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
foreach ($scale in '1','1.25','1.5','2') {
  & $electron scripts/review.cjs @flags "--force-device-scale-factor=$scale" 2>&1 | Out-Host
  if ($LASTEXITCODE) { throw "专项检查失败 $scale" }
}
& $electron scripts/review.cjs @flags --force-prefers-reduced-motion 2>&1 | Out-Host
if ($LASTEXITCODE) { throw '减少动态效果专项检查失败' }
Remove-Item Env:PI_DETAIL_CHECK,Env:PI_QA,Env:PI_QA_DIR
```
