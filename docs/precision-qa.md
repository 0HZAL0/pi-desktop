# Pi Desktop 2.0.0 开发预览版 · 滑块、对齐和键盘交互验收

2026-12-20，在 Windows x64 上运行工作区 Electron 客户端。[界面规范](motion.md) · [上轮基线](detail-qa.md)

## 复现与修改

[修复前的客户端测量](../dist/precision-baseline.log)用同一套样例记录鼠标事件、焦点、布局及展开帧。下表的数值保持测试在每次按下选中块中央和偏离中心约三成宽度的位置分别操作一次，第二次水平移动 3 CSS px。输入次数与保存次数通过组件回调计数。

| 项目 | 修复前点击 | 修复后点击 | 设置页关闭再打开 |
| --- | --- | --- | --- |
| 提示音 60% | 50% | 60% | 60% |
| 附件上限 63 MB | 75 MB | 63 MB | 63 MB |
| 附件上限 37 MB | 25 MB | 37 MB | 37 MB |
| 代码折叠 150 行 | 100 行 | 150 行 | 150 行 |

1. [滑块交互](../desktop/slider.js)原先只为拖动记录偏移，松手后的点击仍按位置选择最近刻度。现按下时记录是否命中选中块，包括偏移为零的正中央。命中选中块优先于它下面的刻度，移动不足 4 CSS px 时既不输入也不保存。选中块外可点其他刻度。实际测试还包括首尾 1 和 100、恰好 4 px 拖动、取消后回到 150 行、音量降至 0 及回升时开关同步。重新打开指关闭设置页再进入同一项。
2. [对比布局](../desktop/insights.css)把稳定滚动条占用的宽度计入两侧留白。左栏短文变长、右栏再变长、左栏滚动且轨道显现时，测量两侧实际段落与分隔线的距离，均为 12 CSS px。左栏向下滚动 80 px 时右栏保持 0。截图时另测真实代码块边缘。
3. 自动压缩阈值行仅在抽屉内去掉额外左右内边距。通过 Range 测量标签文字左沿，使用输入框右沿比对策略滑块，两端从各内缩 6 px 变为 0。上下文气泡、用量卡片和文件变更列表的读数仍用原有留白。
4. [悬停提示](../desktop/tooltip.js)识别 Home、End，并防止页面重绘时静止指针下的移入移出事件取消键盘提示。实测 Tab 到工作工具，End 到编程，Home 回聊天，方向键到查阅再回聊天。焦点、提示与活动模式一致。鼠标移动后继续使用原来的 250 ms 延迟。
5. 旧选择框箭头的上边距从 −3 px 跳到 3 px，运行详情的上下边距在 0/4 与 4/0 px 间切换。现共用 15 px 居中箭头。实测中途反转、关闭应用动效以及模拟系统减少动效。旋转中心保持在 (7.5, 7.5) px，上下边距均为 0，开启时过渡 205 ms，关闭时 0 ms。

## 专项回归

[测试脚本](../scripts/test-precision.cjs)通过 Electron 注入按键和鼠标事件，运行详情采用与客户端相同的 details 结构，选择框使用工作工具模型页的实际控件。选项展开约 80 ms 后按 Esc，再等旋转回到 0°。下面的帧数为单个箭头在首轮展开、反转及收起期间的 requestAnimationFrame 采样数，含静止帧。

| 运行条件 | 检查通过 | 选择框 / 运行详情采样帧 | 旋转时间 |
| --- | ---: | ---: | --- |
| [100%](../dist/precision-specific-1.log) | 25 | 69 / 69 | 205 ms |
| [125%](../dist/precision-specific-1.25.log) | 25 | 68 / 68 | 205 ms |
| [150%](../dist/precision-specific-1.5.log) | 25 | 68 / 68 | 205 ms |
| [200%](../dist/precision-specific-2.log) | 25 | 68 / 68 | 205 ms |
| [系统减少动效](../dist/precision-specific-reduced.log) | 25 | 86 / 86 | 0 ms |

每个缩放用例还单独关闭应用动效，确认箭头只出现 0° 和 180° 两种状态。早期的[采样尝试](../dist/precision-first.log)在打开后立即按 Esc，未捕捉到中间帧。另一次[字段输入](../dist/precision-reopen.log)在切模式后失去焦点，输入值未提交。专项及键盘截图使用 Chromium 的 Emulation.setFocusEmulationEnabled 保持隔离窗口焦点，断言实际焦点元素和持久化结果。

## 原图像素核验

[原图测量脚本](../scripts/check-comparison.ps1)对回答版本与并行模型各取“左栏换行、右栏折叠”的实际画面，逐行扫描中线附近的代码背景、面板背景与分隔线。排除圆角和文字干扰，取有效行中最常见的左右留白。125% 缩放时边界可能落在半像素，按背景色中点归类，分隔线的抗锯齿边缘也可能占用两个像素。样本在每张图取 36–70 行。

| 缩放 | [上轮原图](../dist/precision-pixels-before.log)左 / 右 | [本轮原图](../dist/precision-pixels.log)左 / 右 |
| --- | --- | --- |
| 100% | 18 / 12 px | 12 / 12 px |
| 125% | 23 / 15 px | 15 / 15 px |
| 150% | 27 / 18 px | 18 / 18 px |
| 200% | 36 / 24 px | 24 / 24 px |

两组界面和两种主题在各档缩放下均得到表中结果。读数单位是截图物理像素。客户端仍使用 1 CSS px 的边框。两张独立滚动样例在已有比较页面内注入长 Markdown 示例，左栏滚动 128 CSS px，右栏保持顶部，不产生真实模型请求。

## 回归范围

- [全量单元与常规桌面](../dist/precision-full.log)通过 94 项单元测试和 31 组桌面检查，单元测试无跳过、取消或失败。无效提供商地址、跨模式读取和已删除会话等负向用例会记录预期拒绝。
- [组件检查](../dist/precision-component-1.25.log)验证工作工具乱序、切页、关闭和重开、回答比较及分支选择。[滚动与确认回归](../dist/precision-detail-1.log)复验拖动与取消、键盘选项、滚动条、审批选择、移除和危险操作。[200% 下的对比及输入专项](../dist/precision-ui-2.log)通过 23 项，含双栏独立换行与折叠、长行、表格横滚、复制、行号、单侧断线与安全渲染。[专项退出码](../dist/precision-results.txt)
- 窗口矩阵覆盖 760×550、960×640、1240×820、1440×900、1920×1080。浅深色下分别执行 [100%](../dist/precision-style-1.log)、[125%](../dist/precision-style-1.25.log)、[150%](../dist/precision-style-1.5.log)、[200%](../dist/precision-style-2.log) 共 40 组，另有 [10 组系统减少动效](../dist/precision-style-reduced.log)。矩阵重点测量工作工具控件和主窗口边界，图集按标准窗口及专门小窗场景拍摄。
- [深色减少动效初次运行](../dist/precision-reduced.log)在等待附件输入框失焦提交时超时，日志中窗口焦点为 false。其他桌面采集结束后用相同参数[单独重跑](../dist/precision-dark-final.log)，25 组通过。这次完整重跑未启用焦点模拟。

## 截图与复验

[离线图集](../dist/precision-qa/Pi-Desktop-2.0-QA/index.html) · [PNG 原图及图集 ZIP](../dist/precision-qa/Pi-Desktop-2.0-QA.zip) · [原图清单](../dist/precision-qa/inventory.json) · [双主题细节对照](../dist/precision-qa/本轮界面细节.png)

在[本轮采集](../dist/precision-batches.log)中保留上一轮 182 种界面状态，新增附件和折叠行数的键盘焦点、Home 和 End 两个模式提示、自动压缩阈值输入、两种双栏独立滚动，共 189 种。浅深两套主题分别覆盖 100%、125%、150%、200%，共 1,512 张原图。初次拍摄时部分程序化聚焦没有呈现键盘轮廓，已用 Shift+Tab 从相邻输入框进入滑块，在截图前后验证 `:focus-visible` 和实线轮廓，选用[复拍的 16 张焦点画面](../dist/precision-retake.log)。[100%](../dist/precision-keyboard-1.6-1.log)、[125%](../dist/precision-keyboard-1.6-1.25.log)、[150%](../dist/precision-keyboard-1.6-1.5.log)、[200%](../dist/precision-keyboard-1.6-2.log)

- [覆盖核查](../dist/precision-audit.log)按功能、场景、主题和比例与上轮 1,456 张逐项比对。检查文件时间晚于最终客户端代码并比较原图和打包副本。
- [离线浏览](../dist/precision-gallery.log)验证解码、搜索、筛选、放大和翻页。解压后打开 index.html。点击缩略图查看大图，再点切换原始大小，左右方向键翻页，Esc 返回。
- [ZIP 校验](../dist/precision-archive.log)逐项读取归档内文件并比对 SHA-256。归档大小 155,738,930 字节，SHA-256 为 `1E5A65C6EE92870553C0F6945522ADC16DAEF9E7E535EEEB894F6B28A8ECD71D`。预览拼图只用于查看局部，不计入原图数。

复验时使用 PowerShell 7，并在新目录运行以保留既有证据。运行 `npm.cmd test` 前备份工作区的 preview.png 和 features-preview.png，结束后还原这两个文件。完整桌面流程、独立窗口专项和截图任务分开执行。下面的命令复现新增专项。截图按[采集步骤](polish-qa.md)运行，基准设置为 `dist/detail-qa/inventory.json`，另执行 `.\scripts\check-comparison.ps1 -Root "dist/$env:PI_QA_DIR"`。

```powershell
$env:PI_QA='1'
$env:PI_QA_DIR='precision-repeat-' + (Get-Date -Format yyyyMMdd-HHmmss)
$env:PI_PRECISION_CHECK='1'
$flags=@('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
try {
  foreach ($option in '--force-device-scale-factor=1','--force-device-scale-factor=1.25','--force-device-scale-factor=1.5','--force-device-scale-factor=2','--force-prefers-reduced-motion') {
    & .\node_modules\electron\dist\electron.exe scripts/review.cjs @flags $option 2>&1 | Out-Host
    if ($LASTEXITCODE) { throw "专项检查失败 $option" }
  }
} finally {
  Remove-Item Env:PI_PRECISION_CHECK
}
```

## 验证边界

本机实测客户端布局、主题、交互、配置和本地 RPC。目视抽查附件、代码行数、音量、阈值、键盘提示、统计筛选、工具详情、版本和模型对比的重点原图，其余组合通过程序校验。使用隔离账户、项目、服务和费用样例。跨屏以设备像素比变化模拟，系统减少动效由 Chromium 参数模拟。未测真实多屏、Windows ARM64 硬件、外部服务、实际跨设备同步、安装、覆盖升级和卸载。仅对本地源码开发版验收，未更新旧安装包，未提交、推送或发布。

