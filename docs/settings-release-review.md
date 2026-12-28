# Pi Desktop 2.2.0 设置改造候选包验收

当前 Windows x64 候选包使用源码 `3eb8556`（RC6），仅供内测，未签名、未发布。以下旧版本检查保留作历史记录。[验收清单](settings-acceptance-matrix.md)仍保留此前逐组评估。

## 3eb8556 RC6 环境复验与复审

远端已存在正式标签 v2.1.0，候选版本升至 2.2.0，以便旧版更新器识别。没有覆盖任何旧标签、主分支、现有安装或日常浏览器配置。[141 组逐项索引](settings-rc6-evidence.md)标出本轮重点复验的 9 组和沿用 RC5 证据的 132 组。以下路径相对集成工作树，dist 中的输出不进入 Git。

### 本地候选产物

- 使用 `dist/rc6-verified/x64/Pi-Desktop-Setup-x64.exe`，234,095,501 字节，SHA-256 为 `fbe2fc358973a825b5a6ee5b9dae3bb78901c89ec871737170d58fa6af8f9a12`。未签名。较早的 rc6-windows 不含后续修复，不作发布依据。
- 桌面单测 776 项、电脑操作插件测试 45 项通过，安装器归档核对 285 个桌面文件和 13 项资源。打包目录应用以隔离资料启动，通过 27 项冒烟，退出码 0。打包版临时快捷方式、MCP 进程、TLS 回环及服务撤权通过。双屏原生按钮、设置导航及控件跳转通过。截图页 `dist/rc6-verified/验收截图.html` 中注明 RC6 与既有截图的区别。
- 三个子代理只读复审。修复附件解析时滚轮切换留下错误高亮、附件内容变化沿用过期预检、质量框禁用后仍阻止 PNG 下载。补测拖放目标、其他模式顺序不变、无效质量、导出写完后的重新解码，补强 Windows 恢复测试。

### Windows 真实包与模拟安装边界

- 从保留的已发布 2.1.0 x64 安装器核对发布清单，SHA-256 为 `8d4e888511d1352fe1f7e475ae93dceec2332a69a4dc6830e9b5d9c9ec89dc24`。归档提取旧版应用，复核版本、入口和更新器摘要。1.6.0、2.1.0 更新器对 2.2.0 候选包的真实字节通过完整性和异常拒绝验证。安装回调用替身接收。下一补丁版本仅用于模拟，未创建相应正式版本。
- 设置 `PI_GATE_RELEASE_ROOT` 为 `dist/rc6-verified` 的绝对路径，运行 `node scripts/gate-profiles.cjs`。旧版目录为 v210/resources/app，当前版为 x64/win-unpacked/resources/app。使用本地 Electron 加载两版应用模块，五次启动通过旧会话续聊、偏好迁移、重启、凭据复用和两个测试资料隔离。损坏 JSON 的拒绝错误是特意触发的负向用例。没有访问用户真实账户或迁移用户现有档案。
### Windows 沙盒实装与恢复复验通过

2026-12-28 在 Windows 11 专业版的全新 Windows Sandbox 中运行正式发布的 x64 2.1.0 和未签名的 2.2.0 RC6。两个安装器的哈希见上文，未改动程序包。每次启动新沙盒，禁用网络与剪贴板。安装器和验收脚本目录只读，另映射独立空目录收集日志。未覆盖宿主安装。

| 场景 | 本机日志目录（dist/rc6-verified 下） | 结果 |
| --- | --- | --- |
| 正常安装与更新 | guest-normal-f57a27/output | 21:13:09 完成 2.1.0 安装，21:15:23 更新至 2.2.0，21:17:11 通过 27 项冒烟，21:17:26 卸载并验证档案标记保留 |
| 旧版冒烟诊断 | guest-interrupt-4e0625/output 和 guest-interrupt-febee7/output | 两次恢复均通过旧版文件与注册校验，随后运行至第 10 项后退出。新增标准错误日志后定位到旧版文件选择器拖放路径 |
| 中断、旧版重装与再次更新 | guest-interrupt-41eeb1/output | 21:29:51 中断升级，21:32:52 旧版恢复及 27 项冒烟通过，21:35:11 重试升级成功，21:36:58 新版 27 项冒烟通过，21:37:14 卸载与档案保留通过 |

- 两条成功路径均核对了自选安装目录、注册版本、卸载项和安装文件，旧版清单 206 项，新版 287 项。使用正式更新参数 `/S --updated`。卸载后主程序和卸载注册项消失，用户档案中的测试标记仍在。应用冒烟使用隔离数据，实际会话迁移证据见上文。
- 中断发生在旧主程序移除之后。终止本次升级进程，等待旧卸载子进程和旧注册项清除，验证档案标记，再用原版安装器重装到原路径。验证的是手动重装恢复，不代表自动回滚或任意断电时刻都能恢复。
- 旧版 2.1.0 冒烟用 `path.resolve('desktop','ui.js')` 构造拖放文件。沙盒启动目录未包含该路径。脚本现从安装后的 `resources/app` 启动，预检文件存在并保留标准错误、退出码和实际通过数。未跳过断言。2.2.0 本身使用基于脚本目录的路径。
- 最后一轮验收脚本的最终 PASS 与两个完整的 27 项日志均已核对。外层临时收集器未写出额外结束标记，关闭了该轮专用沙盒客户端并确认已退出。原始记录及各次脚本见 `dist/rc6-verified/Windows-RC6-evidence.zip`。
- 复验使用 `dist/sandbox-check-Vfkg5J/Pi-Install.wsb` 和 `Pi-Interrupt.wsb`。异机使用 `dist/rc6-verified/Pi-Sandbox-RC6-x64-tested.zip`，SHA-256 为 `ea7632e7fae4fc5532658afc803ad3338d639af12671c87148f40216618c7c7f`。解压后使用 Windows PowerShell 运行 Prepare.ps1，分别在干净沙盒启动两个配置。旧验证 ZIP 没有修正工作目录，已由此版本替代。

### 正式 Chrome 复验通过

2026-12-28 21:03:55，正式版 Chrome 159.0.8154.113 在独立临时配置中加载 RC6 x64 打包目录的 Pi 标签授权助手 1.2.0。执行 `node scripts/test-edge-companion.cjs --scratch --chrome-stable`，退出码 0。本机日志见 `dist/rc6-verified/chrome-stable.log`。本次结果取代此前等待加载超时的记录。

- 本机测试页使用 localhost，扩展清单的常驻主机权限只覆盖 127.0.0.1。用户从工具栏两次授权，分别发生在刷新前、刷新后。未授权标签未出现在 Pi 列表中。
- 配对后，Pi 确认前读取被拒。只读确认后可以读取测试正文，操作请求被拒。撤销、重新授权和刷新均不会继承原有的 Pi 读取许可。
- 第二次手动授权后重新确认，主动断开后列表清空、读取及链接引用被拒。测试未访问日常浏览器资料或真实业务网站。Chrome for Testing 149 和 Edge 159 的回环测试也已通过。

### 发布前置条件

签名证书及签名成品复验、真实提权与外置盘、待续任务工具能力不足时的仅讨论路径仍需确认。当前未向远程推送或发布。

## dbd867c RC5 环境复验与复审

[141 组逐项索引](settings-rc5-evidence.md)和原清单的编号已逐一核对。测试分批执行，不能用编号覆盖率替代整组验收。三个子代理并行审核后，分别复核了界面、安装与浏览器、记忆与工作区。

### 候选包和证据

- 仅使用 `dist/rc5-verified/x64/Pi-Desktop-Setup-x64.exe`。Windows x64，2.1.0，234,095,464 字节，SHA-256 为 `741ee487c2427a8542cfe618caf5fd9be3bf5ef537b322f3b57619704c5fc2eb`。285 个桌面文件和 13 项资源核对通过。此前 `dist/rc5-final` 中间包的 PiWindow.exe 与重新构建后的文件哈希不同，归档审计失败，禁止用于分发。
- 最终单测 776 项全部通过，打包目录应用在独立配置中通过 27 项冒烟，退出码 0。新增同一轮内多次改写、恢复原文件及创建再删除临时文件的净差异断言。
- 59 个专项初跑中 3 个多进程测试误用 Electron 直接启动，1 个截图脚本缺少输出路径。改用 Node 父进程和独立截图目录复跑成功。补测三次启动的草稿、两个浏览器隔离场景、跨进程引用、资源管理器临时快捷方式和服务权限。日志位于本机 dist 下的 rc5-run0 至 rc5-run2、rc5-ui、rc5-qa、rc5-modes 和 rc5-verified。
- `dist/rc5-verified/验收截图.html` 收录 27 张图片，依赖同工作树的截图目录。150% 和 175% 两屏深浅主题均通过原生标题栏背景、三个系统图标和弹窗位置检查。测试显式恢复原来隐藏的窗口。设置窗口按主题、窗口尺寸和作用域遍历 222 个页面状态，检查布局、顶层标题重复与并发控件唯一性。

### 本轮修复

- 扩展 1.2.0 去除 tabs 权限，仅同步用户主动分享的标签。断开时发送带配对凭据的撤权请求，清除标签、读取及链接引用权限。旧扩展需重新导出并加载。打包版在 Chrome for Testing 149 与 Edge 159 上通过回环站点联测。该站点在清单授权范围内，普通站点工具栏授权仍需正式版手动实测。
- 自动记忆过滤拒绝写入、仅本轮生效和敏感标识，补测 API_KEY、API-Key、private.key。成功结束时顺序检查本轮新增问题，跳过已见历史，失败或中断不触发自动保存。规则过滤仍存在自然语言识别边界。
- 恢复窄窗口时不再覆盖宽屏偏好。长会话重启定位到末尾，显式点击引用仍定位来源。验证推理摘要的四种显示策略，代码主题、差异增删行和自定义字体预览。修复时序图测量失败，切换主题时刷新现有公式及图表，保留 HTML 运行状态和编辑器比较视图。
- 在独立临时数据中通过旧资料到 2.1.0 的迁移、重启和双配置隔离，验证进程中断后 SQLite 事件不重复。两代升级器检查真实安装器字节，拒绝缺失架构、预发布、截断和篡改，最终安装调用由替身接收。

### 尚未满足的发布条件

1. 当前安装器未签名。本机缺少代码签名证书和可用的干净 Windows 沙盒或虚拟机。没有覆盖现有安装或修改系统策略。
2. `dist/sandbox-check-ILkHtY/Pi-Install.wsb` 已通过 XML、PowerShell 语法、只读映射及禁网检查。脚本在全新沙盒先装 RC4，再以正式更新参数 `/S --updated` 覆盖 RC5，检查 287 个文件、原路径、注册信息、数据标记及卸载。两包均为 2.1.0，脚本未在沙盒运行。还需签名包跨版本升级、强制中断与回滚复验。换机需要重新生成本机绝对映射路径。
3. 正式 Chrome 159 的隔离配置已启动，等待手动加载扩展 15 分钟超时，临时窗口已关闭。使用 `node scripts/test-edge-companion.cjs --scratch --chrome-stable` 可重新启动临时浏览器。按输出加载当前扩展，在 localhost 页面从工具栏主动授权，刷新后再次授权，核验 activeTab 范围。不要使用日常配置。
4. 真实提权、系统级输入、物理外置盘断连、部分原生导出与真实模型服务仍有缺口。未签发正式版本，未推送远程或合并主分支。

## 5a908b3 RC4 环境复验与复审

本地 Windows x64 安装包 `dist/rc4-final/x64/Pi-Desktop-Setup-x64.exe` 共 234,093,598 字节。SHA-256 为 `f96a26a715b06e72f2d5a5a28173d87a55a0ecb54cef51b6fef1020d38fc988c`。安装器归档核对通过，覆盖 285 个桌面文件和 13 项附加资源。单元测试 772 项全部通过。打包目录程序使用隔离配置通过 27 项冒烟测试，退出码为 0。

### 三个子代理审查后修复并复核

- 11.6 浏览器扩展。每次授权都生成独立标识，刷新同一网址并迅速重新授权也会使旧请求失效。撤销、过期和断连时清理权限，迟到的操作结果无法恢复旧状态。旧扩展缺少标识，需要从 Pi 重新导出并加载 1.1.0。使用打包目录的扩展、临时配置和本地页面，在 Chrome for Testing 149 和 Edge 159 实测配对、只读授权、拒绝操作、撤销、重新导航及断连。正式 Chrome 159 的手动加载流程待验证，参见 [Chromium 启动参数变更](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY/m/my-groups)。
- 06.9.1 和 06.6.6.4 引用。允许从其他会话选取原文或片段，超过 32,000 字符需选段。修复按回车误切会话、发送等待时引用可变及历史引用不能跳转的问题。独立进程通过模拟服务发送后重启，验证原文快照、版本和来源跳转。模型收到所选正文，来源定位信息仅保存在本地。
- 安装环境。校验沙盒输入与审计摘要，验证只读映射、禁网、禁剪贴板以及 PowerShell 语法。已生成本机专用的 `dist/sandbox-check-CxW77t/Pi-Install.wsb`。换机后在目标工作树用 `node scripts/prepare-install-sandbox.cjs dist/rc3-final/x64 dist/rc4-final/x64` 重新生成绝对路径。

### 其他验收证据

- 06.5.4 代码 ZIP 经界面点击、IPC 写入及实际解压检查顺序、语言选择和内容。保存对话框由测试替身提供临时路径。附件面板、消息版本、查找、审计及消息操作专项通过。
- 通用和三种模式设置、工作面板、多尺寸及明暗主题回归通过。150% 和 175% 双屏内容区避让通过。20 张截图见 `dist/rc4-final/验收截图.html`，依赖同一工作树下的测试输出。原生窗口抓取返回空图，无法核验系统标题栏按钮的背景及遮挡效果。
- 打包程序的临时快捷方式、标准输入输出 MCP 进程、TLS 回环搜索、MCP 会话及撤销测试通过。两代升级器用实际安装包字节检验完整性和异常拒绝，版本信息由测试构造，安装调用使用替身。

### 发布前仍需完成

本机没有可用的 Windows 沙盒、独立虚拟机和签名证书。未操作宿主已有安装、浏览器资料或系统策略。沙盒脚本尚未实际运行，计划验证 RC3 全新安装、RC4 同版本覆盖（均为 2.1.0）、冒烟、卸载与用户数据保留。还需另行验证签名包跨版本升级、安装中断与回滚。正式 Chrome、原生窗口、物理外置盘断连、真实提权和系统级输入等缺口仍保留。[141 组证据索引](settings-rc3-evidence.md)中未复验的部分继续沿用原记录。

## dbdbfc8 RC3 真实环境与复审

[141 组逐项证据索引](settings-rc3-evidence.md)按编号区分测试直接覆盖的行为、静态核对和待验证项。以下旧记录保留，RC3 的具体边界以本节为准。

### 本地产物

`dist/rc3-final/x64/Pi-Desktop-Setup-x64.exe`，版本 2.1.0，234,091,499 字节，未签名。SHA-256 为 `bb5e35beb18b81ee681fa9129a2bf7130bac5177a4209169f52ceb0d88dfafe7`。本地截图索引 `dist/rc3-final/验收截图.html` 包含 15 张界面截图及 4 张双屏内容区截图，依赖同一工作树下的测试输出。未发布、未安装正式应用。

### 联测与修复

- 通过已配置的 HTTPS 服务执行了最小连接测试。配置中的 gemini-3.8-flash-c 未列入服务返回的模型目录，在两种接口下均返回 404。改用该服务列出的 deepseek-v4.1-flash 临时测试，仅发送 Reply OK，未更改用户保存的模型。发现指定服务缺少会话标识时返回 400，且上限 16 时出现无正文的 200 响应。复用现有服务限定的请求头逻辑，探测输出上限改为 128，收到正文及正常结束标记。真实调用可能计费。四种接口的空响应、仅推理、明确错误或阻断使用模拟数据回归。
- 三个子代理并行审查并复核。解决延迟保存及导入计划可能恢复旧密钥的问题。编辑器携带不透明版本，拒绝覆盖停用后的新状态。附件核对记录按窗口已知版本写入，旧窗发送不清除新附件或同正文新稿。重新启用恢复时补存该模式的本地附件核对信息。仅附件发送后按空正文正常清理。
- 项目文件查询按 Enter 等待本地命中，未命中保留显式网页按钮。检查输入法、取消、向下选择及无外发。快捷入口增加拖排、首位、移除和复位。旁问采用模式发送键，非空草稿或进行中请求进入关闭提醒。
- 双屏实测在 175% 和 150% 缩放间移动同一窗口，校验显示器标识、实际像素比、弹窗顶部和底部间距。另在 175% 验证浅深主题、历史比较、收藏、标签、批量引用和返回路径。原生窗口截图仍无法取得有效画面，未将黑图计为通过。
- 临时 Edge 配置载入打包版扩展，验证本地配对、未授权拒绝、允许只读、拒绝写入及撤销。独立 Edge 会话通过表单填写、选择、点击、失效引用、标签切换及截图。内置浏览器 20 次故障恢复提交无重复，5 个并发标签下 20 次输入验证无错误。Chrome 在临时配置中未观察到扩展后台启动。
- 本地测试签名源验证插件安装、启停、更新、回退及卸载，电脑操作使用临时模拟目标。Windows 真实快捷方式读回目标、图标、应用标识和中文路径，包内 Node 启动本地 MCP，授权、撤销及 TLS 回环测试通过。
- 五次独立进程测试 v1.6 到 2.1.0 双资料迁移、拒绝残缺文件、重启和账户隔离。升级器分别模拟 1.6.0 到 2.1.0、2.1.0 到假定下一版本，使用本次安装器字节，拒绝缺失架构、预发布、截断和篡改，最终安装回调由测试替身接收。没有执行正式升级或更改用户配置。

### 最终回归与发布结论

桌面单测 771/771、电脑操作 45/45、打包目录冒烟 27/27。安装器内 285 个桌面文件及 13 个附加资源校验一致。另通过窗口和服务配置、三次重启草稿、模板、历史及排队、独立摘要模型、Windows OCR、附件解析和工作区检索专项。部分历史脚本需按新控件层级和实际启动参数更新，已复跑。日志仍有 Electron safeStorage 弃用提示和 PDF 运行库兼容性提示。

仍限内测。当前用户和本机证书存储无代码签名证书。正式签名后仍需在干净 Windows 机器验收正式身份安装、升级、安装中断和卸载。Chrome 扩展、原生窗口按钮、物理外置盘断连、真实提权和系统级输入、配置模型可用性与真实账单仍有缺口。未使用用户真实资料或操作现有安装。其余未覆盖场景按逐项索引跟踪。

## e3e71da 安装、迁移与界面复验

### 构建与隔离

- 本地安装器 `dist/qa-rc2/x64/Pi-Desktop-Setup-x64.exe`，版本 2.1.0，234,089,872 字节。SHA-256 为 `7c8806cc7badca392fd06c8c02a60031bdb0fda9168d52ed92605a1c303ca65e`。扩大归档审计范围，递归核对 285 个桌面文件和 13 个附加资源，检查版本、入口和原生模块架构。打包目录程序使用临时配置通过 27 项冒烟，退出码 0。
- 无虚拟机或 Windows 沙盒，使用独立应用标识、独立可执行文件名及安装目录，禁建快捷方式。测试基线采用 `review-1e775eb` 打包目录，NSIS 标记为 2.0.99 以区分版本。此标记仅用于测试。没有运行正式身份的安装器或使用用户资料。
- 真实运行隔离 NSIS 的静默全新安装、升级到首版 2.1.0、降级覆盖回 2.0.99。核对卸载注册信息、程序目录和关键文件散列。升级后安装目录内程序使用临时配置通过 27 项冒烟。降级覆盖无法证明安装途中断电后会自动回滚。
- 使用包含草稿修复的程序再次从基线升级至 2.1.0，安装目录 285 个桌面文件逐一匹配。随后卸载隔离实例，退出码 0，确认安装目录及对应卸载注册项消失。
- 桌面单测通过 767/767。上下文离线专项 recovery、startup、budget、boundary、tools、continuity、restore、transfer 全部通过。各组测试使用临时配置和模拟服务，安装流程与资料迁移分开验证。

### 逐组复验记录

按需求编号归并同一脚本实际检查的行为。下表只记录本轮直接验证的部分，其他细项沿用[原逐项记录](settings-acceptance-matrix.md)，未推定整组完成。

| 编号 | 实际检查与结果 |
| --- | --- |
| 01、02、15.1 | 通用 10 页、聊天、查阅、编程各 9 页。760×550、900×700、1172×818，浅色与深色，共 222 次检查通过。窄窗通过分类下拉框切换，宽窗通过导航按钮切换。检查选中页、非空内容、横向溢出和弹窗边界。 |
| 03.2–03.4、04.1–04.4、17.2 | 三类服务预设、切换地址清空密钥、独立能力重置、计费、历史模型、会话覆盖、备用顺序和恢复通过。跨提供商依次拒绝、允许一次、再拒绝，三次分别询问。 |
| 05.1、05.3–05.5、05.7 | 输入框伸缩、编辑器、固定工具、排队反转、引导与取消通过。修复重新启用草稿恢复时遗漏后台会话文字的问题，仅补存该模式待保存文字，保留其他窗口新版本。三次进程启动及多窗口、存储配额失败、关闭恢复后的隐私检查通过。 |
| 06.1、06.3、06.5.2、06.5.3、06.5.5.2 | 任务过程重开、原文一致、工具分组、代码换行与行号、工具固定、独立作品预览通过。对比实时和历史进度时排除完成后出现的来源控件，另核对历史原文。 |
| 06.5.6.1–06.5.6.5 | 浮层摘要、图钉、分隔线、摘要与详情宽度复位、新标签、旁问草稿、附件只读预览通过。设置弹窗在 100%、125%、150%、175%、200% 强制缩放下与标题栏保持间距。 |
| 06.6.3、06.6.5、06.6.7、06.6.8、06.8.1、06.8.3、06.9.4、06.10 | 数学公式、图表、增量输出、目录折叠、编辑失败恢复、分支不改原文、侧边聊天隔离与滚动跟随通过。 |
| 07、08 | 上下文预算与工具估算、压缩异常、检查点恢复不重放、助手回收与恢复、模板变量复用和模式隔离通过。 |
| 09.1、09.4–09.6、09.10–09.15 | 记忆回执撤销、全文筛选和回收联动、文件夹及网页更新、历史引用保护、外置与内置知识库迁移、跨模式检索、分组归档、聊天导出与脱敏导入通过。 |
| 10 | 统一引用、选区、PDF 批量、历史快照、另存原件、项目可见性和移除保留历史通过。更新旧断言，验证已发送文件可查询、未发文件不进入附件历史。 |
| 11、12、14 | 一次性授权、不相关读取拒绝、本地批量下载、任务排队、混合工作流隔离通过。工作流检索核对当前模拟来源的链接和正文，搜索与浏览器分别验证允许和拒绝。 |
| 15.2、15.3、16 | 通知开关、自定义声音、快捷键冲突、复制预览和同步选择通过。旧版测试使用 v1.6 写入器生成 3 类服务、300 条消息、150 条统计，重读无重复。加密同步推送、拉取、停止与恢复模板通过。 |

本地截图索引位于 `dist/qa-rc2/验收截图.html`，含 15 张实际界面和 10 张不同缩放下的内容区截图，使用模拟数据。截图依赖同一 dist 下的测试输出目录。

### 尚未通过的发布条件

- Windows 原生 PrintWindow 返回全黑画面。新增空图检测，防止黑图通过深色断言。内容区几何检查已通过，仍需交互桌面验证系统按钮背景、真实跨屏 DPI 切换和截图。
- 需要签名后在干净 Windows 环境以正式应用标识复验快捷方式、安装升级、保留用户资料、安装中断恢复和卸载。构建保留项目原有的未封装资源配置，需在发布环境复核安装目录权限。
- 真实在线模型和计费、外部浏览器扩展、系统级权限、物理外置盘断连以及未覆盖的逐项交互仍需验收。尚未对全部 141 组逐一完成最终视觉与功能确认。

## 81c9fe4 本地候选包复验

Windows x64 安装器位于集成工作树的 `dist/integration-rc-x64/Pi-Desktop-Setup-x64.exe`。SHA-256 为 `6909E7DAF236A4A61A8207A4DD29C433E7EB1D5C2B67E14592EA0F44A18AB852`。同次构建的 win-unpacked 目录内 284 个应分发的桌面源码文件逐字节一致。7za 检查内嵌归档退出码为 0，提示归档末尾还有数据。此项只验证内嵌归档，未运行 NSIS 安装器。

### 整改与复审

- 备份与恢复按模式和导入范围筛选，重新映射来源和回收记录。导入的回收内容默认暂停自动清理，可预览并手动解除。复审后补齐未导入设置时全局回收记忆的保护。
- 外置知识库离线时隔离相关读写，恢复目录后需重启。索引失败清理新增副本。暂停队列持久化交接，确认失败保留副本，避免自动重发。复审后增加跨窗口旧值校验，阻止过期编辑覆盖。
- 复核跨服务商、旁问、助手转交、浏览器后台操作和截图授权。补齐截图发送前遮挡、撤回及取消。调整 Python 项目环境和依赖安装确认，限制并过滤终端输出。
- 上下文压缩处理显式编号更正、记忆回读、草稿及合并用量。修正冷启动工具估算。模型切换支持取消、转换和恢复原图。阅读导出提供预览和 ZIP 补充原件，来源区分搜索片段与回答摘录。

### 验证结果

| 范围 | 结果 |
| --- | --- |
| 桌面单测，3 路并发 | 767/767 |
| 电脑操作插件单测，串行 | 45/45 |
| Windows 打包目录程序，隔离配置 | 27 项冒烟通过，退出码 0 |
| Electron 专项 | 界面 12、附件 17、截图授权 3、临时模型 1、摘要与队列 8 项通过 |
| 上下文专项 | recovery、budget、boundary、continuity、transfer 通过，tools 初次失败，修正后单独复跑通过 |

高并发下预测 worker 和专用浏览器配置测试曾失败，降低并发后两套测试通过，未放宽超时。专项使用隔离环境、回环服务或模拟数据。界面覆盖浅深主题和五种窗口尺寸。截图遮挡核对了实际像素。暂停队列覆盖恢复和防重复交接。

### 发布前仍需验证

- Windows Authenticode 为 NotSigned。需完成签名、干净安装、旧版本升级及回滚验证，并复验签名后的产物。
- 仍需在多屏及不同 DPI 下核对标题栏与弹窗，使用授权测试账户验证在线模型、真实桌面权限和外置盘故障恢复。未逐组复验全部需求。
- 导出前需人工检查普通正文与工具输出中的敏感信息。历史 PDF 若未保存原件，手动补入的同名文件无法与历史内容校验。编号更正依赖可识别的上下文，单字母回复无法保证还原完整选项。

## 44f8d09 本地目录检查

Windows x64 未签名测试目录 44f8d09-win64/win-unpacked。280 个应分发的桌面源码文件逐字节一致。源码和打包版 Pi Desktop.exe 使用独立临时配置各通过 27 项整应用冒烟检查，退出码均为 0。Windows 签名检查为 NotSigned。包内模块验证回环检索、MCP 撤销与四种中断恢复。另用含三份相同正文的测试数据，通过包内模块迁移后由新进程读取核对，索引加正文从 1,080,230 字节降至 361,063 字节。仅代表该样本。未使用真实账户，未执行安装器。

## f9cc078 本地目录检查

独立分支生成 Windows x64 测试目录 f9cc078-win64/win-unpacked。279 个应随包分发的桌面跟踪文件与源码一致。打包后直接加载包内模块，验证四种中断恢复、回环 TLS 检索、MCP 认证、分片传输、撤销与模式隔离。另验证包内 ZIP 生成和程序标准输入。Windows 签名检查返回 NotSigned，未执行安装器。旧目录仅用于回溯。

该旧包发布前仍需处理 07.7.2 的进一步压缩、09.12 的知识库存储、其余未验收交互，完成手动代码审核和真实环境验证。当前目录仅供内部测试。

## a559d72 本地目录检查

独立集成分支生成未签名 Windows x64 解包目录 a559d72-win64/win-unpacked。276 个应随包分发的 desktop 跟踪文件与源码逐字节相同。使用包内模块验证了 QuickJS 计算与宿主接口隔离、四种中断恢复、回环 TLS 检索和 MCP 授权撤销。未运行安装器，未验证真实系统安装和用户升级。构建延续现有未启用 ASAR 的配置。

## 历史候选包

本次在 Windows x64 上从工作区构建未签名的内部测试包。本轮以 d482030 和工作区已有修改为基线。已按文件核对并保留并行开发的改动。未执行安装器，未覆盖本机日常配置，未上传或发布。

**发布判断为暂缓公开上线。** 下表反映已接入功能的本机验证结果。未交付范围仍按[需求与分组进度](settings-redesign-progress.md)追踪，未计为完成。

## 当前候选包 release-c8395a2f

[Windows x64 内测安装包](../output/implementation/release-c8395a2f/dist/Pi-Desktop-Setup-x64.exe) 共 199,205,910 字节，未签名。沿用当前应用标识，安装可能覆盖已有版本。SHA-256 为 `B9326630A95109EBC7A53E1064300C2114235AC50957F82E361E4882130DC7F1`。

- 桌面目录和独立构建快照只在构建生成的 cu/bin/PiWindow.exe 上有差异。原工作区二进制、其他未提交修改和暂存区均保留。请使用本次快照复查，单靠提交号不能还原候选包。
- [快照单测](../output/implementation/release-c8395a2f/unit.log) 671 项通过，[打包版冒烟](../output/implementation/release-c8395a2f/packaged-app-test.log) 27 项通过。[安装器内容](../output/implementation/release-c8395a2f/payloads.json)核对 20,539 个文件，未发现多余项。已核对[更新包及失败回退条件](../output/implementation/release-c8395a2f/updates.log)、[双配置迁移](../output/implementation/release-c8395a2f/profiles.log)、[进程恢复](../output/implementation/release-c8395a2f/recovery.log)和[本地搜索及 MCP 服务](../output/implementation/release-c8395a2f/services.log)。测试未启动安装器。
- [批量处理与原件直传](../output/implementation/release-c8395a2f/attachment-batch-allow.log)使用本机回环 Responses 服务。核对合并转换、跳过不兼容附件、取消确认、原件字节、排队消息、重复提交、历史记录与路径授权。[管理附件截图](../output/implementation/release-c8395a2f/batch.png)。未验证真实付费模型接收、服务端保留规则或计费结果。
- 附件全流程分别用[源码](../output/implementation/attachments-batch.log)和[解包资源](../output/implementation/release-c8395a2f/attachment-full.log)跑通 17 项检查，包含深浅色和五种窗口尺寸、图片及扫描 PDF 识别、选区、知识库引用、拖放选择器、失败恢复、仅路径授权、Git 差异和终端输出。另有 21 个解包资源专项场景通过，覆盖附件面板、资料管理、会话管理、记忆、固定面板、混合工作流、浏览器空间、同步与[原生窗口按钮区](../output/implementation/release-c8395a2f/settings-caption-allow.log)。这些检查存在覆盖重叠，不相加作为需求完成数。
- 子智能体审查后修复局部选区丢失、引用来源丢失、重试时未携带原件、排队消息重复携带原件、历史重放提前切分支及仅路径附件注册给浏览器等问题。最终复核未发现新的阻塞缺陷。旧附件脚本曾误按旧模式切换逻辑继续提交，并点到知识库筛选控件。已按当前交互修正，保留原有功能检查。

## 历史候选包 release-f32c9f78

[Windows x64 内测安装包](../output/implementation/release-f32c9f78/dist/Pi-Desktop-Setup-x64.exe) 共 199,201,715 字节，未签名。应用标识与正式安装版相同，运行安装器可能更新已有版本。SHA-256 为 `7172A55D63A5E2C10664F10E57F9BF3E7D9A525477FAB62122FEBD7DCAF03C25`。

- 构建目录和桌面工作区比对只有编译生成的 cu/bin/PiWindow.exe 存在差异，工作区原二进制未被覆盖。并行提交 340adec 的 11 个文件均与构建快照相同。仓库其余未提交修改也可能随包进入，不能用提交号单独重建此包。
- [快照单测](../output/implementation/release-f32c9f78/unit-final.log) 668 项全部通过。第一次全量回归发现多术语预测把 GPU2 与 GPU 混同，已修正。独立目录第一次单测缺少 scripts 中的部分测试依赖，补齐后重新执行全部测试。验证使用临时用户数据。
- [解包版整机冒烟测试](../output/implementation/release-f32c9f78/packaged-app-test.log) 27 项通过，涵盖设置、模型、附件、会话、消息分支与恢复。测试后工作区出现另行暂存的浏览器、FreeFall 等修改，未调整暂存区。再次比较 desktop 目录仍仅有生成的 PiWindow.exe 不同。
- [附件面板专项](../output/implementation/release-f32c9f78/attachment-panel-final-allow.log) 覆盖多标签、隐藏面板发消息、取消和确认放弃修改、固定后跨会话隔离、只读副本、全选剪切、重复内容和原位替换。另测了[选区及混合 PDF](../output/implementation/release-f32c9f78/attachment-range-allow.log)、[裁剪](../output/implementation/release-f32c9f78/attachment-crop-allow.log)和[固定面板](../output/implementation/release-f32c9f78/pinned-workspace-allow.log)。
- 共 20 个解包资源专项场景通过，包含上述附件、资料管理、会话管理、记忆、工作流、浏览器空间、同步及设置标题栏。重复运行的增强用例不重复计数。[原生标题栏检查](../output/implementation/release-f32c9f78/caption-native.log) 通过，[深色](../output/implementation/release-f32c9f78/caption-dark-native.png)和[浅色](../output/implementation/release-f32c9f78/caption-light-native.png)均有系统按钮截图。
- [首次打包](../output/implementation/release-f32c9f78/build.log)时 NSIS 无法打开输出文件，保留失败存根，在原解包目录[重试成功](../output/implementation/release-f32c9f78/retry.log)。[清单核对](../output/implementation/release-f32c9f78/payloads.json)通过，共 20,538 个文件。另有 [更新校验](../output/implementation/release-f32c9f78/updates.log)、[双配置迁移](../output/implementation/release-f32c9f78/profiles.log)、[进程恢复](../output/implementation/release-f32c9f78/recovery.log)、[回环搜索和 MCP 服务](../output/implementation/release-f32c9f78/services.log)通过。更新验证使用替身接收安装请求。

## 历史记录 · release-d2018c3d 及更早版本

### 工作区与构建快照

候选包对应 release-d2018c3d 目录中的桌面源码。安装包核对通过后，工作区的 prediction-prompt.cjs、predictions.cjs 和 prediction-next.test.cjs 又发生了修改。这三份新修改均已保留，未包含在此安装包。当前工作区另跑 [661 项单测](../output/implementation/unit-range-worktree.log) 全部通过，打包版回归仅对构建快照有效。

## 附件范围与知识库版本

- [表格选区](../output/implementation/release-d2018c3d/grid-range.png) 和 [PDF 逐页设置](../output/implementation/release-d2018c3d/pdf-pages.png) 在本机模拟模型中验证。测试选取 CSV 的 B2:C3、代码第二行及两页不同形式的 PDF，检查草稿与已发送历史不包含未选测试标记。批量应用时第三页保持未选。[专项日志](../output/implementation/release-d2018c3d/attachment-range-allow.log)
- [版本清理预览](../output/implementation/release-d2018c3d/retention.png) 在临时资料库生成三版文档，最早版本受原消息引用保护。保留、取消保留及清理中间版本后，剩余版本编号为 3 和 1。[专项日志](../output/implementation/release-d2018c3d/document-retention-allow.log)
- [版本策略测试](../desktop/document-retention.test.cjs) 使用临时会话文件验证自动规则、损坏记录、重复 ID、独立副本、配额预检和事务保护。自动规则通过直接调用处理函数测试，未连续驻留一小时。容量按索引内文档记录的序列化大小统计，未覆盖文件系统分配单元、外部备份或独立目录迁移。

## 本地资料和附件专项

- [关联本地来源](../output/implementation/release-d2018c3d/source-update.png) 使用临时目录验证更新、纳入新增文件、保留旧版本和解除关联。[来源专项日志](../output/implementation/release-d2018c3d/document-sources-allow.log) 记录手动检查。自动更新通过直接调用定时任务处理函数验证，未做长时间驻留测试。
- [历史引用](../output/implementation/release-d2018c3d/document-citation.png) 自动检索后替换两次文件，重开会话仍能定位第一版并切换至第三版。[引用专项日志](../output/implementation/release-d2018c3d/document-links-allow.log)
- [统一引用](../output/implementation/release-d2018c3d/reference-picker.png) 覆盖最近文件、消息、知识库摘录、取消后输入以及邮箱场景。在查阅模式通过 @ 与 # 分别选取第二行，检查草稿不含相邻行。[引用选择测试](../output/implementation/release-d2018c3d/reference-picker-allow.log)
- [截图预览与裁剪](../output/implementation/release-d2018c3d/crop.png) 使用合成图模拟窗口来源，实际拖选区域后检查尺寸、加入草稿、取消再次编辑。[裁剪专项日志](../output/implementation/release-d2018c3d/attachment-crop-allow.log) 和[授权测试](../desktop/attachment-capture.test.cjs) 均未访问真实桌面。真实 Windows 多显示器、缩放、窗口最小化和受保护画面需要单独验收。

## 会话与资料管理回归

- [分栏搜索](../output/implementation/release-d2018c3d/finder.png) 在查阅模式保留草稿，切换到全部模式预览多条命中并定位原消息。返回搜索后保留筛选。仅标题命中时清除旧高亮。[测试日志](../output/implementation/release-d2018c3d/chat-finder-allow.log)
- [会话管理](../output/implementation/release-d2018c3d/organizer.png) 验证标签草稿、多选分组、归档和取消归档、导出范围。单元测试另覆盖旧索引、备份同名映射、重复标识、拒绝跨模式覆盖及写入失败回滚。[测试日志](../output/implementation/release-d2018c3d/chat-organizer-allow.log)
- [记忆管理](../output/implementation/release-d2018c3d/memory-admin.png) 验证全文搜索、标签筛选和批量修改召回方式。[文档预览](../output/implementation/release-d2018c3d/document-preview.png) 与[版本差异](../output/implementation/release-d2018c3d/document-history.png) 验证导入和恢复为新版本。[测试日志](../output/implementation/release-d2018c3d/memory-admin-allow.log)

## 本轮界面与专项

- [浏览器身份](../output/implementation/release-d2018c3d/identity.png) · [混合工作流](../output/implementation/release-d2018c3d/mixed.png) · [加密同步](../output/implementation/release-d2018c3d/secure-sync.png)。使用临时数据，均为解包版模块实际渲染截图。
- [跨会话固定面板](../output/implementation/release-d2018c3d/pinned-workspace-allow.log) 验证聊天和查阅切换时保留固定内容，禁止编辑另一个会话的侧聊草稿。取消固定后分别恢复，两份草稿内容保持独立。
- 使用仓库内 Electron 加载候选包的桌面模块，分别验证[单步审批](../output/implementation/release-d2018c3d/mixed-workflow-inline.log)、[完全访问](../output/implementation/release-d2018c3d/mixed-workflow-full.log)、[浏览器空间](../output/implementation/release-d2018c3d/browser-spaces-scratch.log)和[模板回读](../output/implementation/release-d2018c3d/work-sync-allow.log)。另用解包版可执行程序完成下表桌面回归。

## 已验证的内容

| 检查 | 结果 | 证据 |
|---|---|---|
| 桌面模块单元测试 | 660 项通过，包括取消对比、旧窗口修改、预算变化、切换失败、合并删除和备份回滚 | [单测日志](../output/implementation/unit-range.log) |
| 源码与打包版桌面回归 | 各通过 27 组，使用独立临时用户目录 | [源码](../output/implementation/range-source.log) · [打包版](../output/implementation/release-d2018c3d/packaged-app-test.log) |
| 混合工作流 | 聊天不向模型提供本地项目工具，查阅仅提供只读工具，编程按已确认范围执行。编辑器内可处理单步审批，拒绝后没有写入 | [批准](../output/implementation/mixed-workflow-smoke-rc.log) · [拒绝](../output/implementation/mixed-workflow-deny-rc.log) · [单步](../output/implementation/mixed-workflow-inline-rc.log) · [完全访问](../output/implementation/mixed-workflow-full-rc.log) |
| 外部工具 | 按步骤启用并核对权限。模拟搜索获准后返回结果，拒绝后不返回。并发 MCP 日志不会作废无关授权 | [允许](../output/implementation/workflow-tools-smoke-rc.log) · [拒绝](../output/implementation/workflow-tools-deny-rc.log) · [单测](../desktop/workflow-resources.test.cjs) |
| 浏览器 | 回环服务验证 Cookie 隔离、模式默认值、单会话覆盖、普通标签恢复、慢加载页面、当前页及临时标签排除。重建窗口和浏览器宿主，未重启操作系统 | [专项日志](../output/implementation/browser-spaces-scratch-rc.log) · [浏览器任务](../output/implementation/browser-workflows-review.log) |
| 加密双向同步 | 模板界面写入和读取通过。两套临时数据验证同名助手、保留副本、失效预览、强制拉取失败和保存失败回滚 | [界面测试](../output/implementation/work-sync-smoke-rc.log) · [合并测试](../desktop/work-sync.test.cjs) |
| 工作资料 | 模板进入加密备份和恢复点。部分模式导入保护本地快捷键和固定项。模板、书签、阅读位置同时写入失败时仍刷新清单并报告 | [用例](../desktop/backups.test.cjs) |
| 排队 | 并发上限为 1，切换到无效目标后可取消并恢复草稿。重新发送后切换到原运行会话，槽位释放时只发一次 | [队列专项](../output/implementation/task-queue-smoke-rc.log) |
| 压缩与上下文 | 两次 HTTP 429 后切换模型，保留草稿。相同请求更换备用模型仍有参考内容，新排队消息不继承上一条的注入内容 | [正常路径](../output/implementation/summary-route-smoke-rc.log) · [拒绝路径](../output/implementation/summary-route-retry.log) |
| 升级与重启 | 从 1.6.0 的临时配置升级至 2.1.0 解包版模块，5 次独立启动，验证旧记录、继续发送、本地密钥读取、两套配置的往返和不完整文件拒绝 | [升级日志](../output/implementation/release-d2018c3d/profiles.log) |
| 中断恢复 | 4 组独立子进程异常退出，覆盖排队、暂停、准备派发和已经派发。未重发结果未知的请求 | [中断日志](../output/implementation/release-d2018c3d/recovery.log) |
| 模型协议 | 本地 HTTP 模拟 Chat Completions、Responses、Claude Messages 与 Gemini，均经桌面端发起 | [回环日志](../output/implementation/loopback-smoke-rc.log) |
| 网络服务 | 解包版通过本地 HTTPS 搜索、重定向、正文上限及 MCP 鉴权、授权撤销、分段响应、损坏帧恢复与模式隔离 | [服务日志](../output/implementation/release-d2018c3d/services.log) |
| 更新器 | 用当前安装包的实际字节验证 1.6.0 与 2.1.0 更新器。缺少匹配架构、预发布、截断和下载后被改动的副本都被拒绝。2.1.1 仅为模拟版本号，安装动作由测试替身接收 | [更新日志](../output/implementation/release-d2018c3d/updates.log) · [核对脚本](../scripts/gate-updates.cjs) |
| 安装器内容 | 20,538 个文件，692,520,480 字节。核对包内大小、CRC 和解包目录，另比对桌面产品源文件。包中有 x86 提权辅助程序和终端库的 ARM64 预编译组件 | [清单](../output/implementation/release-d2018c3d/payloads.json) · [核对脚本](../scripts/check-settings-package.cjs) |

## 历史候选包

[Windows x64 内部测试安装包](../output/implementation/release-d2018c3d/dist/Pi-Desktop-Setup-x64.exe) 的 SHA-256 为 `B0AD36B2E9E5397D2800769CF12CAF558FFDDBD1A7ED6D3FD86B4FAB3A5CEAA4`。文件签名状态为 NotSigned。与原安装版使用相同应用标识，直接安装可能更新已有版本。检查过程中只运行解包目录中的应用，使用隔离测试参数。

上一轮的 [内部包](../output/implementation/release-996f753d/dist/Pi-Desktop-Setup-x64.exe) 与中间构建均不作为本轮交付物。

## 异常与复测

本轮在初次源码回归期间补充了超限清理统一提交、备份写入保护和局部选区提示。最终构建目录 release-d2018c3d 已与桌面源码进行文件比对。中间构建 release-4513db43 不作为交付物。PDF 测试使用本地生成的三页样例，PDF.js 在 Node 端提示建议使用 legacy 构建。沿用既有提取路径。

此前合成截图测试首次拖选仍保留了整张图。已修复拖动结束时的坐标结算，取消时还原之前选区。测试改为等待鼠标按下和移动事件生效，重新核对实际草稿图片尺寸通过。引用测试限定当前打开的对话框，防止误点退出动画中的旧按钮。

上一轮源码首次回归在快捷选择器失焦时超时。原断言不变，重新启动后通过。最终候选包包含后续旧索引及跨模式保护修复，解包程序的完整回归和专项均在修复后运行。本轮排队、压缩与模型协议的独立日志沿用此前验收结果。

### 历史复测

- 多步工作流曾触发窗口关闭监听器过多的警告。偏好同步计时器现按窗口建立，释放后台运行时会清除尚未使用的加密同步预览。复测未再出现该警告。Electron 的同步 safeStorage API 仍有弃用提示。

- 工作流审批与历史风险提示分开后，先前候选包与工作区的 changes.cjs 对比失败，已排除该包。复审中发现历史高风险写入的项目外目标路径缺失，现已显示该路径和无法撤销的提示。普通完全访问保持原有范围。

- 上一轮第一次从源码目录启动打包版，拖入目录时测试等待超时。改用解包目录中的 resources/app 作为工作目录，完整回归通过。[第一次日志](../output/implementation/release-09c84ea0/packaged-error.log)
- 文件清单第一次比较发现冒烟测试在解包目录生成 preview.png。将这张测试截图移至候选包根目录后重新检查，无额外文件。安装器本身没有修改。
- 正常摘要测试曾在模拟服务收到压缩请求之前发生 ECONNRESET。原用例重跑通过，此后又连续复测三轮，每轮五项检查均通过。暂时未复现连接重置，原因尚未确定。不把连接中断视作可以自动重发的明确拒绝。[第一轮](../output/implementation/summary-repeat-1.log) · [第二轮](../output/implementation/summary-repeat-2.log) · [第三轮](../output/implementation/summary-repeat-3.log) [失败日志](../output/implementation/summary-route-reset.log)

## 未验证的发布条件

- 尚需在独立 Windows 环境验证真实安装、覆盖升级、卸载与回退。未验证 ARM64 设备，本次构建仅针对 x64。
- 没有代码签名证书配置，未验证签名版本的系统信誉提示。构建沿用仓库现有的未启用 ASAR 配置。
- 本次只使用回环服务和临时配置，未使用实际付费服务、真实用户密钥或跨设备云盘。真实提供商授权、计费与设备间同步仍待验收。
- 不能从这些测试推断所有 141 组需求已完成。工作流的浏览器和电脑授权、自定义权限、敏感资料自动同步及真实设备间核验、作品运行环境等仍在未完成清单中。
