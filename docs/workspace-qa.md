# 新会话工作区验收 · 紧凑布局

2026-12-21，在 Windows x64 上使用本地源码、临时用户目录、临时项目和回环模拟模型服务。正式发布的 v2.0.1 未包含本轮修改。[离线图集](../dist/compact-qa/index.html)和详细日志仅在本机可用。

## 工作区专项

| 场景 | 核对内容 |
| --- | --- |
| [新会话](../dist/compact-qa/workspace-qa/1/dark-new.png)与[悬浮](../dist/compact-qa/workspace-qa/1/dark-hover.png) | 聊天隐藏，查阅与编程新会话显示。工作区行和输入框为同级节点。入口左边缘与输入框对齐，图标左侧偏移 12 CSS px，行与输入框间距 8 CSS px。悬浮前后箭头坐标相同。× 的热区为 24 × 24 CSS px，图标宽 14 CSS px，移过 3 CSS px 间隔仍可操作。 |
| [目录气泡](../dist/compact-qa/workspace-qa/1/light-path.png)与[窄窗](../dist/compact-qa/workspace-qa/1/dark-path-760.png) | 含空格、中文和长目录名的完整路径可选中。复制按钮通过主进程传递原始路径。Esc、外点、再次点击、退出项目、打开历史和切换模式均关闭气泡。 |
| [切换工作区](../dist/compact-qa/workspace-qa/1/dark-switch.png) | 进入项目列表后聚焦当前选项，切换到另一个已信任项目，返回时恢复原草稿。取消打开新文件夹不切换。上下键移动焦点、回车确认、Esc 归还焦点。快速关闭重开后恢复路径页，焦点移出收起气泡。 |
| [键盘操作](../dist/compact-qa/workspace-qa/1/dark-keyboard.png) | 在发送前故意构造不一致的附件记录。主进程拒绝建档，工作区行与包含首尾空格的原始草稿、附件一起恢复。Tab 到达 ×，回车切到默认目录。 |
| [未关联](../dist/compact-qa/workspace-qa/1/light-unlinked.png)与[重新选择](../dist/compact-qa/workspace-qa/1/light-choose.png) | 点击 × 前打开路径气泡。退出后项目专属工作台和引用接口均拒绝访问。原项目为只读，默认目录为逐项确认。未关联草稿独立恢复，重新选择后找回项目草稿、附件和只读设置。 |
| 实际请求与审批 | 模拟模型收到未关联提问，未收到项目路径、草稿或附件样本文字。写入工具等待审批，审批目录等于默认目录。拒绝后显示未执行。再次选择项目后，模拟模型收到原项目附件。 |
| [历史会话](../dist/compact-qa/workspace-qa/1/dark-history.png) | 故意让已建档的首轮请求返回 HTTP 400，确认原会话恢复附件且工作区入口保持隐藏。重试成功后新建会话，入口重新出现。回到历史时没有占位和残留焦点，项目文件内容未变。 |

## 紧凑布局复核

与新版四张示例图逐项对照。已关联入口的悬浮底色到箭头右边 9 CSS px 结束，× 位于底色之外。气泡第一行只放可选路径和复制图标，第二行仅保留文件夹图标和「切换工作区」。指针移开后入口背景透明。气泡左边缘与输入框对齐，底部距入口 8 CSS px。

[短路径画面](../dist/compact-qa/workspace-qa/1/dark-compact.png)采用示例文字 `C:\Users\USER\Desktop` 核对排版，未打开该目录。100% 下示例气泡为 186.31 × 78 CSS px。真实长路径为 342 × 122 CSS px。其余检查使用实际的临时项目路径。

## 回归与边界

- 最终工作区专项在 [100%](../dist/compact-qa/ws-1.log)、[125%](../dist/compact-qa/ws-1.25.log)、[150%](../dist/compact-qa/ws-1.5.log)、[200%](../dist/compact-qa/ws-2.log) 各通过 9 组。200% 启用减少动态效果。每档 14 个画面、浅深双主题，共 112 张截图。另在 150% 下复拍[浅色](../dist/compact-qa/extra/workspace-qa/1.5/light-off.png)和[深色](../dist/compact-qa/extra/workspace-qa/1.5/dark-off.png)未关联空草稿，确认鼠标移开后无悬浮底色。[补拍复测](../dist/compact-qa/off-1.5.log)不重复计入通过组数。五档窗口均复核长路径气泡及入口位置，分别为 760 × 550、960 × 640、1240 × 820、1440 × 900 和 1920 × 1080。

- [单元测试](../dist/compact-qa/unit.log) 163 项、[常规桌面回归](../dist/compact-qa/regular.log) 31 组、[深色减少动效](../dist/compact-qa/dark.log) 25 组、[交互回归](../dist/compact-qa/ux.log) 14 组通过。常规回归覆盖五档窗口。交互回归覆盖查阅转编程时取消和确认信任、跨项目异步附件、审批、撤销及草稿关闭保护。
- 复制测试在 Electron 的 `clipboard.writeText` 处截获并比较路径，未覆盖系统剪贴板。125% 首轮精确坐标比较读取 8.00003 CSS px，改用 0.001 CSS px 容差后复测通过。[初测日志](../dist/compact-qa/initial-1.25.log)保留该记录。日志内附件记录不匹配、项目接口拒绝及冲突保护等错误来自主动触发的异常用例。
- 显示缩放使用 Electron 启动参数模拟。未连接真实账户和外部模型，未在多台显示器或 ARM64 设备上复测。未打包、提交或发布。

## 专项复测

在仓库根目录使用 PowerShell 串行运行。测试入口为 [test-ux.cjs](../scripts/test-ux.cjs) 和 [ux-workspace.cjs](../scripts/ux-workspace.cjs)。本轮指定 `dist/compact-qa` 为输出根目录，旧版验收文件保留在原处。后续复拍可另选目录。

~~~powershell
$env:PI_UX_OUTPUT = Join-Path $PWD ('dist\compact-qa-' + (Get-Date -Format yyyyMMdd-HHmmss))
$exe = '.\node_modules\electron\dist\electron.exe'
$flags = @('--smoke','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling')
foreach ($scale in '1','1.25','1.5','2') {
  $extra = @()
  if ($scale -eq '2') { $extra = @('--smoke-dark','--force-prefers-reduced-motion') }
  & $exe scripts/test-ux.cjs @flags --workspace --force-device-scale-factor=$scale @extra | Out-Host
  if ($LASTEXITCODE) { throw "工作区专项未通过 $scale" }
}
~~~
