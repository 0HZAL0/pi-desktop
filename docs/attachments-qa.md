# 附件改版验收记录

本地 Pi Desktop 2.0.0 源码，Windows x64，Electron 45.7.0。测试使用临时用户目录、临时项目、合成文件及仅监听 127.0.0.1 的模拟模型服务。没有使用真实账户、改动日常安装或发布安装包。

[使用说明](attachments.md) · [离线图集](../dist/attachments-qa/index.html) · [原图清单](../dist/attachments-qa/inventory.json) · [图集校验](../dist/attachments-qa/gallery.log)

## 结果

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| [完整单元](../dist/attachments-qa/unit.log) | 151 项通过 | 新增 11 项，覆盖扩展名、字节解码、受限解析、文档、压缩包、项目路径与知识库 |
| [常规桌面](../dist/attachments-qa/regular-final.log) | 31 组通过 | 五档布局、原有会话、助手、原生 Pi RPC、大小设置及内置选择器 |
| [深色减少动效](../dist/attachments-qa/dark.log) | 25 组通过 | 深色启动、系统减少动态效果、消息与会话回归 |
| [媒体及减少动效专项](../dist/attachments-qa/media.log) | 4 组通过 | Esc、无动画菜单、BMP 转 PNG、ZIP 勾选、HTML 正文、静音 WAV、WebM 解码及提取当前帧，未发起模型请求 |
| [100%](../dist/attachments-qa/matrix-1.log) · [125%](../dist/attachments-qa/matrix-1.25.log) · [150%](../dist/attachments-qa/matrix-1.5.log) · [200%](../dist/attachments-qa/matrix-2.log) | 各 15 组通过 | 每档验收浅色、深色，检查输入框五种尺寸和窄窗弹窗，各留 37 张原图 |
| 离线图集 | 148 张通过解码及链接核对 | 另实测主题和缩放筛选。人工抽查了菜单、卡片、圆环、PDF 原页、工作表、代码、管理与项目引用 |

输入框目标窗口为 760×550、960×640、1240×820、1440×900 和 1920×1080。Windows 在分数缩放和窗口边框上存在取整差异。图集标明实际截图像素。文件夹、预览、项目引用等状态以窄窗为主。每档浅色多一张纯扫描件。四档由 Electron 强制缩放模拟，未跨实体显示器。

## 关键检查

- 用 Chromium 拖放协议添加五个临时文件，检查拖入提示和逐项解析。混合无效文件、正常文本和重复文本，验证单个错误、重试、去重和后续文件处理。内置选择器回归验证 1 MB、2 MB 及原有草稿超限。
- 原生入口拦截系统多选请求，核对多选模式，按浏览器文件输入协议填入两个临时文件。剪贴板事件用 DataTransfer 模拟截图和两个普通文件，没有覆盖系统剪贴板。资源管理器实际 Ctrl + V、Windows 原生对话框的人工交互和网络共享未实测。
- 对比切换前后的文字及六个附件，验证未关联项目不能读取文件。切换到文字模型后，含图请求被阻止。本地模拟服务在显式提交前没有收到对话请求。
- 检查服务收到的最后一条用户消息，确认只含所选 PDF 页、所选表、Word 正文、幻灯片、源码及 PNG。取消勾选的内容和文件夹里的隐藏样例均未进入请求。35 万字符粘贴被收为附件，超出窗口时保留草稿，可改短后还原。模拟 HTTP 400 后找回原文与附件，再转入知识库并选择片段。
- 临时项目经原选择器信任确认后，拒绝越界路径和通过引用接口执行命令。按 # 只选第 2 行，检查前后行均未引用。以临时 Git 仓库核对已暂存和未暂存差异，工作台执行一次确认过的输出命令，再选择该结果。
- Windows OCR 从测试 PNG 和无文字层 PDF 识别出 2026。视频使用本机生成的无声 WebM 测试片段。验证音视频原件不能直接发送，提取帧后生成独立 PNG。

## 排查与复跑

首次集成时修正了附件对象与上下文圆环初始化顺序，并同步更新旧布局样例、提示文案断言及内置选择器入口。单元回归发现统计测试依赖导出字段顺序，保留既有入口后完整重跑通过。

首轮四档并行时，150% 进程在产生结果前退出。Windows 事件记录显示发生异常的模块为已卸载的 skia.win32-x64-msvc.node。PDF.js 的 legacy 构建在后台线程会预先加载该原生模块。改为仅在 Chromium 中渲染，后台文字解析使用无需加载原生画布的标准构建。日志会出现 PDF.js 对 Node 环境的 legacy 建议。独立 150% 和四档并行均已复跑，每档另用三个并发线程重复解析九份 PDF，未再出现该异常。

原页抽查发现部分字体会导致白页。修正字体加载并使用包内字体及字符映射表，加入原页画布非空像素断言。日志中的无效提供商、二进制文件、项目越界和禁止操作异常来自主动拒绝样例。既有工作台加密接口产生 Electron 弃用提示。

## 复测

在已安装依赖的仓库根目录，使用 Node.js 24 和 PowerShell。建议常规和深色回归分开执行，避免悬停测试争用焦点。

~~~powershell
$dir = Join-Path $PWD 'dist\attachments-qa'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$exe = '.\node_modules\electron\dist\electron.exe'
$flags = @('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
npm.cmd run test:unit 2>&1 | Out-File "$dir\unit.log" -Encoding utf8
if ($LASTEXITCODE) { throw '单元测试失败' }
$oldLayout = $env:PI_LAYOUT_DIR
$oldOutput = $env:PI_TEST_OUTPUT
try {
  $env:PI_TEST_OUTPUT = $dir
  $env:PI_LAYOUT_DIR = Join-Path $dir 'layout'
  & $exe . @flags 2>&1 | Out-File "$dir\regular-final.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '常规回归失败' }
  $env:PI_LAYOUT_DIR = $null
  & $exe . @flags --smoke-dark --force-prefers-reduced-motion 2>&1 | Out-File "$dir\dark.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '深色回归失败' }
  & $exe scripts/test-attachment-media.cjs @flags --smoke-dark --force-prefers-reduced-motion 2>&1 | Out-File "$dir\media.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '媒体回归失败' }
  foreach ($scale in '1','1.25','1.5','2') {
    & $exe scripts/test-attachments.cjs @flags --force-device-scale-factor=$scale 2>&1 | Out-File "$dir\matrix-$scale.log" -Encoding utf8
    if ($LASTEXITCODE) { throw "附件回归失败 $scale" }
  }
  & $exe scripts/gallery-attachments.cjs 2>&1 | Out-File "$dir\gallery.log" -Encoding utf8
  if ($LASTEXITCODE) { throw '图集检查失败' }
} finally {
  $env:PI_LAYOUT_DIR = $oldLayout
  $env:PI_TEST_OUTPUT = $oldOutput
}
~~~

## 验证边界

所选文字、图片、估算值和发送内容在本地模拟接口核验。真实模型计费、复杂扫描件准确率、付费或受保护文档、全部媒体编码、ARM64 及打包后安装升级仍待独立环境验证。本轮未新增联网抓取、语音转写或音视频模型传输。
