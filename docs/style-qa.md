# Pi Desktop 2.0.0 开发预览版界面复验

2026-12-19 · Windows x64 · 本地 Electron 客户端。已保留[上轮构建记录](preflight-qa.md)和[上轮补充验收](local-release-check.md)。本轮变更只在源码中，之前的两份安装包均未包含此次界面调整。未执行安装、提交、推送或发布。

## 交付物

[离线图集](../dist/style-qa/Pi-Desktop-2.0-QA/index.html) · [完整 ZIP](../dist/style-qa/Pi-Desktop-2.0-QA.zip) · [截图明细](../dist/style-qa/inventory.json)

所有图片由隔离客户端采集。用户、工作目录、会话、服务、工具结果、价格、错误和等待状态均使用测试资料。目录中的版本标识用于区分功能来源。解压后打开 index.html，可按主题、功能、关键词、设备缩放筛选。点图放大，再点图看原始大小，方向键翻页，Esc 返回。

## 整改与证据

| 对象 | 验证结果 |
| --- | --- |
| 动态弹窗 | [原始复现](../dist/style-red.log)中关闭事件到达时节点已经脱离页面，密码框仍有值。关闭阶段现立即设为 inert 并清空密码框，布局属性移出 open 选择器，清理等待主体与遮罩过渡。[11 个实际入口](../dist/style-exit.log)均测得退出时高度不变，主体与遮罩透明度过渡分别为 110 和 125 ms。工作工具额外测了关闭键、Esc、外部点击和焦点恢复。工作台保留原有未保存保护。快速重开消息队列和后台任务后发送模拟状态事件，确认新视图仍更新。 |
| 展开行与开关 | MCP 本地服务、模型高级选项、模型价格、工作流记录共用可键盘展开的控件。核对 15 px 箭头、205 ms 旋转、上下 12 px 留白、开关右沿、范围标签和快速反向切换。MCP 行移入服务卡片后重新确认悬停背景不再贴边裁切。 |
| 表单选择 | 使用统计的分组、筛选、回答版本和工作工具共用顶层选择框。检查 8 px 外框、6 px 高亮、键盘选取、Esc 取消、长选项和空列表。保留输入区模型和思考强度的快捷手势。 |
| 并行对比和技能 | [小窗对比回归](../dist/style-compare.log)覆盖代码语言左留 16 px、按钮上下右各 8 px、复制不带行号、折叠和换行独立、宽表及长代码各自横滚、异常重试保留部分回复。Skills 菜单跟随输入框定位，检查长名称、圆角、留白与过渡。 |
| 缩放 | 同一逻辑窗口模拟切换设备像素比并重新悬停。最初复现[菜单留白沿用上档](../dist/style-trial3.log)和[像素比浮点误差](../dist/style-matrix-1.5.log)。现同步复核滚动条与菜单留白，125% 下 6 px 取整为 8 个物理像素，200% 下取整为 12 个。 |

## 验收范围

- [100%](../dist/style-final-1.log)、[125%](../dist/style-final-1.25.log)、[150%](../dist/style-final-1.5.log)、[200%](../dist/style-final-2.log) 共 40 组双主题窗口检查。覆盖 760×550、960×640、1240×820、1440×900、1920×1080。按系统实际返回的逻辑尺寸验收，允许 Windows 边框及缩放取整带来不足 4 CSS px 的尺寸差。矩阵重点覆盖工作工具高级参数、标题栏、输入区和内容边界。
- [减少动效](../dist/style-final-reduced.log)使用 Chromium 参数模拟。应用内另行关闭界面动效，检查动态节点即时释放。运行断言检查浏览器创建的过渡属性与时长，未测显卡帧率。
- 样例操作覆盖跨窗口队列与中断、工作流暂停和恢复、同毫秒用量及分支。在隔离样例上触发的冲突、无效输入、跨窗口拒绝和队列中止会在日志中留下预期错误。截图初次并行采集时，[125% 的右键菜单](../dist/style-menu-focus.log)在检查前已关闭。该菜单失焦即关闭，已将此组改为单窗口串行采集。

- [单独复测](../dist/style-retry.log)通过。原图审核覆盖 100% 缩放全部 336 个条目的缩略图，以及统计筛选、答案版本、MCP 悬停、技能菜单、生成参数、价格、工作流记录和双栏代码等重点原图。其余缩放依靠边界检查和文件校验，未逐像素人工审核每一张。

## 图集核对

共 11 组功能、168 种状态、浅深两种主题、四档缩放，合计 1,344 张。对比上一版清单，原 966 个状态、主题、缩放组合无缺失。新增统计分组与筛选气泡、回答版本选择气泡、本地服务展开行悬停、参数抽屉收起、小窗并行对比代码和运行记录收起。

- [来源与尺寸校验](../dist/style-audit.log)检查采集时间晚于客户端源码、主题及缩放配对、图片尺寸、重复项目和复制一致性。
- [离线图集回归](../dist/style-gallery.log)逐张解码 PNG 并验证筛选、搜索、放大和翻页。
- [压缩包核对](../dist/style-archive.log)逐项比较 ZIP 解压内容与 PNG、HTML 的 SHA-256。ZIP 大小 136,028,875 字节，SHA-256 为 `64b81cd7af7b76073691e0eaad2eaaec6fe339d761c99d396509da4f94c69c44`。
- [浅色工作工具](../dist/style-qa/工作工具-浅色.png)与[深色工作工具](../dist/style-qa/工作工具-深色.png)是客户端截图的局部总览。完整窗口见图集。

## 桌面回归

[完整 npm test](../dist/style-full.log) 通过 93 项单元测试与 31 组桌面检查。五种窗口的最大对齐偏差依次为 0.323、0.177、0.010、0.010、0.010 CSS px。[深色与减少动效回归](../dist/style-reduced.log)通过 25 组桌面检查。首次捕获的浅色启动底色为 #faf9f5，深色为 #191919。验收时使用独立临时数据，未覆盖日常应用或配置。

[队列与后台任务](../dist/style-qa-1.9-1.log)、[同毫秒用量与分支](../dist/style-qa-1.5-1.log)、[工作流暂停与历史上限](../dist/style-qa-2.0-1.log)继续使用主进程、隔离数据和本地模拟服务执行。

## 边界与未测项

- 本轮目标是本地界面和交互。缩放使用 Electron 设备缩放参数，跨屏切换使用 Chromium 的设备指标模拟。未在不同物理显示器间拖动窗口，也未在真实多屏、ARM64 主机上验证。
- 未执行 Windows 安装、覆盖升级与卸载。未调用真实外部服务，实际付费、真实跨设备同步和断电恢复均未验证。此前包的核验结果仅适用于当时源码。当前应继续保留为本地开发预览版。
- 重点复核页面在四档缩放下的边界。每档缩放的全部页面没有在五种窗口中逐一重复每个交互。回答版本页依然以原文展示两版回复。本轮只统一该页的版本选择控件。

## 本地复现

在独立 PowerShell 7 进程中运行。各界面用例使用 `--smoke` 和本机模拟服务。窗口焦点会影响测试，避免同时运行两轮桌面回归。

```powershell
$electron = '.\node_modules\electron\dist\electron.exe'
$flags = @('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
$env:PI_QA = '1'
$env:PI_QA_DIR = 'style-repeat'
$env:PI_EXIT_CHECK = '1'
& $electron scripts/review.cjs @flags
Remove-Item Env:PI_EXIT_CHECK
$env:PI_STYLE_CHECK = '1'
foreach ($scale in '1','1.25','1.5','2') {
  & $electron scripts/review.cjs @flags "--force-device-scale-factor=$scale"
}
& $electron scripts/review.cjs @flags --force-prefers-reduced-motion
Remove-Item Env:PI_STYLE_CHECK
$env:PI_UI_CHECK = '1'
& $electron scripts/review.cjs @flags --review=1.12 --force-device-scale-factor=2
Remove-Item Env:PI_UI_CHECK
.\scripts\capture-style.ps1 -out $env:PI_QA_DIR
node scripts/gallery.cjs
node scripts/audit-gallery.cjs
& $electron scripts/test-gallery.cjs
Remove-Item Env:PI_QA,Env:PI_QA_DIR
$env:PI_LAYOUT_DIR = 'dist/style-repeat-layout'
npm.cmd test
Remove-Item Env:PI_LAYOUT_DIR
& $electron . @flags --smoke-dark --force-prefers-reduced-motion
```

