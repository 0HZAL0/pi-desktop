# Pi Desktop 2.0.0 桌面试用问题验收

这份记录对应 11 项修复完成时的源码。后续的混合撤销、附件记录和思考控件已另行修复，现行行为见[三项遗留问题复测](follow-up-qa.md)。

两份试用记录共 13 条。首次接入模型与模型搜索各重复一次，合并后逐项跟踪 11 个问题。测试使用 Windows x64、Electron 45.7.0、Node.js 24 和本地源码。原始问题报告和 17 张参考截图仅在本机查看。

[本轮离线图集](../dist/ux-qa/index.html) · [图集压缩包](../dist/ux-qa/Pi-Desktop-UX.zip) · [图片清单](../dist/ux-qa/inventory.json) · [附件使用说明](attachments.md) · [此前附件专项验收](attachments-qa.md)

## 逐项结果

| 编号 | 修复和复测 | 结果 |
| --- | --- | --- |
| 01 | A 有已保存会话和文字，刻意暂停清单 CSV 读取。新建并信任 B，先检查草稿空白，再让 A 的解析完成并重新检查。两边独立修改和切换，B 不含 A 的内容。模拟 A 的请求延迟返回 HTTP 400，切换到 B 后等待失败，再回 A 核对文字和附件。 | [通过](../dist/ux-qa/1/light-project-b.png) |
| 02 | 在三行 TXT 中选中第二行，预览标明发送全文和鼠标选中仅用于复制。回环服务最后一条用户消息含全部三行。另核对 PDF 和工作表的勾选、取消与请求内容。 | [通过](../dist/ux-qa/1/light-full-text.png) |
| 03 | 撤销新增的 summary.txt 显示即将删除的文件名、危险样式和「确认删除」。实际检查删除后文件不存在，再按反向检查点重建并核对内容。单测覆盖混合整轮的删除、还原、重建文案，外部修改冲突时整轮不写入。 | [删除](../dist/ux-qa/1/dark-delete.png)和[重建](../dist/ux-qa/1/light-recreate.png)通过 |
| 04 | 查阅和编程显示项目或「未关联项目」，核对完整目录与空列表的「打开文件夹」。切换到编程后主动打开查阅项目，先取消再信任，验证工作目录和空草稿。 | [通过](../dist/ux-qa/1/light-handoff.png) |
| 05 | 76 行 CSV 默认折叠。编辑框先聚焦问题。修改问题后检查模型只收到一份 CSV，替换后只收到新内容，移除后两份内容都没有。图片分支、原消息和重试另有单元与常规桌面回归。 | [折叠](../dist/ux-qa/1/light-sent.png)和[编辑](../dist/ux-qa/1/dark-edit.png)通过 |
| 06 | 无可用模型时隐藏思考选择，模型菜单可添加提供商。首次发送直达模型服务，提示尚未发送。通过本地配置接口保存模拟提供商，检查弹窗关闭、输入框重新聚焦、文字仍在。停用唯一提供商后复测，未触发自动发送。 | [菜单](../dist/ux-qa/1/light-empty-model.png)和[引导](../dist/ux-qa/1/light-connect.png)通过 |
| 07 | 由 Electron 请求关闭窗口，提示跨模式未存草稿并可返回编辑。开启恢复后附件仍提示，重载渲染页可找回已保存文字。关闭恢复偏好后再次关闭，确认放弃并等待窗口实际关闭。 | [通过](../dist/ux-qa/1.25/dark-close.png) |
| 08 | 模拟工具写入，工具行、对话和运行中心显示等待授权。切出再返回仍等待。批准前和拒绝后均核对文件不存在，拒绝显示未执行。第二轮批准后文件内容为「合计129」。 | [对话](../dist/ux-qa/1.5/light-approval.png)和[运行中心](../dist/ux-qa/1/dark-task.png)通过 |
| 09 | 在内置选择器选中第一份 CSV，向第二份发送双击的两次点击事件，再提交，检查两个文件均保留并解析成功。 | 通过 |
| 10 | 两处模型列表用同一规则匹配 deepseek flash、DeepSeek V4.1 Flash、deepseek-ai/DeepSeek-V4.1-Flash 和提供商名配合混合大小写关键词。同前缀后备 ID 排在精确 ID 后。 | [通过](../dist/ux-qa/1/light-models.png) |
| 11 | Ctrl + K 打开搜索，默认首项，组词期间回车保留弹窗，普通回车打开并展开附件。核对高亮行在滚动区域内，多结果上下切换后再回车打开。 | [搜索](../dist/ux-qa/1/light-search.png)和[定位](../dist/ux-qa/1/dark-located.png)通过 |

## 回归和截图

| 入口 | 实测结果 |
| --- | --- |
| [完整单元](../dist/ux-qa/unit.log) | 157 项通过，含本轮新增 6 项。无跳过、取消或失败。 |
| [常规桌面](../dist/ux-qa/regular-final.log) | 31 组通过，含五档窗口、设置、会话、项目、附件上限、编辑和分支。 |
| [深色减少动效](../dist/ux-qa/dark-final.log) | 25 组通过，核对深色首帧和减少动态效果。 |
| [正常关闭和跨进程重启](../dist/ux-qa/restart.log) | 3 个独立 Electron 进程依次通过。默认放弃后重启为空白，开启文字恢复后只警告待发附件。再次重启仅恢复文字，关闭无额外提示。 |
| [附件专项复测](../dist/ux-qa/attachments.log) | 100% 缩放下 15 组通过，涉及请求内容、图片能力、OCR、文件夹、知识库、权限、预算和失败恢复。 |
| [100%](../dist/ux-qa/ux-1.log) · [125%](../dist/ux-qa/ux-1.25.log) · [150%](../dist/ux-qa/ux-1.5.log) · [200%](../dist/ux-qa/ux-2.log) | 每档 11 组连续操作通过。每档各留 20 张浅色、20 张深色原图。 |
| [图集校验](../dist/ux-qa/gallery.log) | 160 张 PNG 均可解码。离线页面检查原图链接、主题和缩放筛选。压缩包共 162 个文件，解压后逐项比对字节。 |

项目行按 760×550、960×640、1240×820、1440×900 和 1920×1080 五档窗口截取双主题图片。其余 15 个界面状态按场景在 760 或 960 宽窗口截取。自动检查输入区、已打开弹窗、编辑框等区域的横向溢出，抽查窄窗、审批、关闭确认、附件原文与定位。Windows 对分数缩放会取整，图集中标注截图实际像素。

## 验证边界与排查

- 使用临时用户目录、临时项目和本机回环服务。未连接真实账户、发布、安装升级或覆盖日常配置。离线图片可能包含本机临时目录路径和 Windows 用户目录名，请仅作本地复核。
- 通过 Electron 强制设备缩放，未在多台实体显示器、ARM64 或安装版上复测。输入法使用组词事件模拟，文件替换通过 Chromium 文件选择协议注入临时文件。恢复测试覆盖渲染页重载和跨进程重启。三个进程只共用临时 Chromium 会话存储，各自使用独立的模拟项目与模型配置。未测试强制终止或系统断电。
- 编辑和重发复用 Pi 文本协议。正文中恰好出现空行加「附件 文件名」独立行时可能被识别成附件。单测检查拆分再组装保留原文。替换复杂文件前应核对提取内容。文字恢复为本机明文，待发附件仅留在窗口内。
- 常规回归修正了两处沿用旧草稿的测试前提。内置选择器现在使用独立草稿。额外延迟解析测试初次运行时，脚本误等待尚未释放的读取任务，已改成切换到 B 后主动释放，再完整复跑四档。日志中的无效提供商、无效文件和越权访问堆栈来自拒绝用例。PDF.js 的构建建议及 Electron 加密接口弃用提示仍存在。

## 本地复测

在仓库根目录使用 PowerShell 和 Node.js 24。建议桌面测试依次运行，避免悬停和窗口焦点互相影响。图集脚本读入四份日志并检查 01 至 11 每项恰好通过一次。测试结果位于本机 dist 目录，原始报告不会进入图集。

~~~powershell
$dir = Join-Path $PWD 'dist\ux-qa'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$exe = '.\node_modules\electron\dist\electron.exe'
$flags = @('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
$oldOutput = $env:PI_TEST_OUTPUT
$oldLayout = $env:PI_LAYOUT_DIR
$oldQa = $env:PI_UX_QA
try {
  $env:PI_TEST_OUTPUT = $dir
  $env:PI_UX_QA = $null
  npm.cmd run test:unit 2>&1 | Out-File "$dir\unit.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '单元测试失败' }
  $env:PI_LAYOUT_DIR = Join-Path $dir 'layout'
  & $exe . @flags 2>&1 | Out-File "$dir\regular-final.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '常规回归失败' }
  $env:PI_LAYOUT_DIR = $null
  & $exe . @flags --smoke-dark --force-prefers-reduced-motion 2>&1 | Out-File "$dir\dark-final.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '深色回归失败' }
  node scripts/test-draft-restart.cjs 2>&1 | Out-File "$dir\restart.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '草稿重启回归失败' }
  $env:PI_UX_QA = '1'
  & $exe scripts/test-attachments.cjs @flags --force-device-scale-factor=1 2>&1 | Out-File "$dir\attachments.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '附件专项失败' }
  foreach ($scale in '1','1.25','1.5','2') {
    & $exe scripts/test-ux.cjs @flags --force-device-scale-factor=$scale 2>&1 | Out-File "$dir\ux-$scale.log" -Encoding utf8
    if ($LASTEXITCODE) { throw "专项失败 $scale" }
  }
  & $exe scripts/gallery-ux.cjs 2>&1 | Out-File "$dir\gallery.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '图集校验失败' }
} finally {
  $env:PI_TEST_OUTPUT = $oldOutput
  $env:PI_LAYOUT_DIR = $oldLayout
  $env:PI_UX_QA = $oldQa
}
~~~
