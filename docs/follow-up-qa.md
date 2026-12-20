# Pi Desktop 2.0.0 · 三项遗留问题复测

> 本文记录源码阶段。后续补充了强制思考模型的关闭档适配，并完成 [Windows x64 安装包和便携版验收](windows-x64-qa.md)。下文的组数和图集保留原复测口径。

沿用现有工作区和版本号。本轮只修改源码与本地验收资料，已生成的安装包、便携包及上一轮图集不变。使用 Windows x64、Electron 45.7.0、Node.js 24.24.0，所有交互使用临时用户目录、临时项目和本机回环模拟模型服务。

[本轮图集](../dist/follow-up-qa/index.html) · [图集 ZIP](../dist/follow-up-qa/Pi-Desktop-Follow-Up.zip) · [原图清单](../dist/follow-up-qa/inventory.json) · [原 11 项记录](ux-qa.md)

## 1. 混合整轮撤销和恢复

在临时编程项目中，用工作台命令创建 add.txt、修改 edit.txt、删除 remove.txt。核对整轮确认标题、按钮、三个操作计数、每个文件归属和取消按钮的默认焦点。确认框在包含删除时使用危险样式。第一次取消后磁盘保持现状。第二次在弹窗打开时从外部改写 edit.txt，确认后收到冲突提示，另外两个文件保持原样。

去掉人为冲突后再撤销并恢复，按文件实际内容核对了两个方向。恢复后单独还原 edit.txt，确认没有影响其他文件。原专项还实际删除并重建了 summary.txt。最初窄窗的第三组落在滚动区域下方，调整为操作与首个文件名同行，增加了三项同时可见的断言。

| 临时文件 | 变更前 | 整轮变更后 | 撤销后 | 反向恢复后 |
| --- | --- | --- | --- | --- |
| add.txt | 不存在 | created | 不存在 | created |
| edit.txt | old | changed | old | changed |
| remove.txt | back | 不存在 | back | 不存在 |

[混合撤销](../dist/follow-up-qa/1/light-mixed.png) · [冲突保护](../dist/follow-up-qa/1/dark-conflict.png) · [反向恢复](../dist/follow-up-qa/1/dark-inverse.png) · [单独还原](../dist/follow-up-qa/1/light-content-only.png)

## 2. 正文与附件的边界

新用户消息在 Pi 会话中有单独的本地自定义条目，记录版本、提问长度、文字附件名与长度、图片名称。无附件时两份清单都为空。按直接父条目、消息文字和记录的摘要、文件头与长度、图片数量核对。记录缺失或不一致时完整显示原文。搜索、编辑、分支和备份读取同一份记录。发送给模型的文字仍保留原有的文字附件文件名与内容。

- 在普通正文和代码块中插入空行及「附件 文件名」独立行，核对界面没有出现附件卡片，模拟服务收到的文字逐字相同。
- 一条提问携带两个文字文件和一张图片。提问和附件内部都含相同标记。重载并打开原会话后核对卡片数量、图片名称、原文和末尾换行。搜索命中附件内部的标记之后仍能展开定位。
- 重新发送后核对只有一份文字和一张图片。编辑分支时移除一个文件和图片，保留第二个文件和完整问题。返回原会话仍有三个附件。旧专项另外复测替换 CSV，再移除后检查请求没有旧内容。
- 使用三个独立 Electron 进程。第一进程导出两份真实 .pichat 文件，第二、第三进程使用新配置分别导入完整和去附件备份，打开消息并重发。两次都保留正文中的相同标记，只有完整备份恢复真实附件。模拟服务请求中没有本地记录标识、布局字段或本地图片名称。
- 对缺少可靠记录的旧消息不按关键词删除文字。取消包含附件时，这些文字仍可能留在备份正文里。备份页和使用说明已提示这一限制。图片仍按图片块处理。旧版会话不作批量改写。

[普通正文和代码](../dist/follow-up-qa/1/light-literal.png) · [结构化附件](../dist/follow-up-qa/1/light-structured.png) · [搜索定位](../dist/follow-up-qa/1.25/dark-embedded.png) · [分支编辑](../dist/follow-up-qa/1/dark-structured-edit.png)

## 3. 未启用思考的模型

输入框根据当前模型声明、提供商设置和 Pi 返回的可用档位显示思考控件。无模型、模型不支持思考或仅有关闭档时，控件隐藏并禁用，移除文字、提示和档位选项。确认控件没有布局宽度，不能获得焦点，模拟点击和滚轮不会打开气泡。仍提供思考档位的模型可选择「关闭」，并从同一位置重新开启。

测试自定义提供商仅配置关闭档、没有推理能力的模拟模型和支持多档的模拟模型。先打开档位菜单再切换模型，验证退出与重新选择。按模式及助手切换、重载页面后检查显隐和记忆值，再在滚轮选择器打开时切换模型，确认没有残留选择器。初次编写测试时，脚本保存助手后未刷新当前窗口的助手列表，已调用原界面的列表刷新逻辑并重新跑完四档。

[窄窗隐藏](../dist/follow-up-qa/1/light-hidden-760.png) · [关闭后重新开启](../dist/follow-up-qa/1/dark-levels.png)

## 回归结果

| 范围 | 结果 |
| --- | --- |
| [完整单元](../dist/follow-up-qa/unit.log) | 161 项通过，0 失败、0 跳过 |
| [常规桌面](../dist/follow-up-qa/regular-final.log) | 31 组通过，含布局检查 |
| [深色减少动效](../dist/follow-up-qa/dark-final.log) | 25 组通过 |
| [附件专项](../dist/follow-up-qa/attachments.log) | 100% 下 15 组通过，包含实际请求、OCR、选页、选表、预算和失败恢复 |
| [跨进程备份](../dist/follow-up-qa/history.log) | 3 个独立进程通过 |
| [100%](../dist/follow-up-qa/ux-1.log) · [125%](../dist/follow-up-qa/ux-1.25.log) · [150%](../dist/follow-up-qa/ux-1.5.log) · [200%](../dist/follow-up-qa/ux-2.log) | 每档通过原 11 组和新增 3 组，共 56 组 |
| [图集校验](../dist/follow-up-qa/gallery.log) | 280 张 PNG 解码成功，校验筛选、原图链接及 ZIP 内 282 个文件 |

每档缩放各保留 35 张浅色和 35 张深色原图。隐藏思考控件和显示项目行两种状态都覆盖 760×550、960×640、1240×820、1440×900 和 1920×1080 五种窗口，其余界面以 760 或 960 宽度为主。窗口像素可能因缩放取整略有差异。截图包含模拟数据和本机临时路径，仅供本地复核。

## 在仓库根目录复测

使用已安装依赖的 Windows x64 环境和 Node.js 24。以下 PowerShell 命令按顺序运行，避免多个桌面窗口争用焦点。

~~~powershell
$dir = Join-Path $PWD 'dist\follow-up-qa'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$exe = '.\node_modules\electron\dist\electron.exe'
$flags = @('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
$oldOutput = $env:PI_TEST_OUTPUT
$oldLayout = $env:PI_LAYOUT_DIR
try {
  $env:PI_TEST_OUTPUT = $dir
  npm.cmd run test:unit 2>&1 | Out-File "$dir\unit.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '单元失败' }
  $env:PI_LAYOUT_DIR = Join-Path $dir 'layout'
  & $exe . @flags 2>&1 | Out-File "$dir\regular-final.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '常规回归失败' }
  $env:PI_LAYOUT_DIR = $null
  & $exe . @flags --smoke-dark --force-prefers-reduced-motion 2>&1 | Out-File "$dir\dark-final.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '减少动效回归失败' }
  & $exe scripts/test-attachments.cjs --follow-up @flags --force-device-scale-factor=1 2>&1 | Out-File "$dir\attachments.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '附件回归失败' }
  node scripts/test-history-transfer.cjs 2>&1 | Out-File "$dir\history.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '备份复测失败' }
  foreach ($scale in '1','1.25','1.5','2') {
    & $exe scripts/test-ux.cjs --follow-up @flags --force-device-scale-factor=$scale 2>&1 | Out-File "$dir\ux-$scale.log" -Encoding utf8
    if ($LASTEXITCODE) { throw "专项失败 $scale" }
  }
  & $exe scripts/gallery-ux.cjs --follow-up 2>&1 | Out-File "$dir\gallery.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '图集校验失败' }
} finally {
  $env:PI_TEST_OUTPUT = $oldOutput
  $env:PI_LAYOUT_DIR = $oldLayout
}
~~~

日志中的文件冲突、无效提供商、二进制文本和项目越界由拒绝样例触发。现有 Electron 加密接口和 PDF.js 的环境提示仍会出现。缩放通过 Electron 模拟，未在多台真实显示器或 ARM64 设备验证。中文组词、剪贴板和文件替换使用模拟事件或 Chromium 文件选择协议。模型能力和发送内容由本机模拟服务验证，未连接真实账户，未打包、升级或发布。
