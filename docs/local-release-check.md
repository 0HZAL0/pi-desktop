# Pi Desktop 2.0.0 · 发布前补充验收

2026-12-19 • Windows 11 x64 • 本机隔离测试

**结论：本机可执行的补充检查通过，保留内部测试状态。** 未发布、未推送、未执行安装器，未使用日常账号、真实密钥或付费服务。沿用[上轮验收](preflight-qa.md)的两份未签名安装包和[哈希清单](../dist/preflight-build/SHA256SUMS.txt)。本轮只增加脚本与验收记录，产品代码和安装包未变。上轮全量单测和界面回归的数字不重复计入本轮。

## 结果与证据

| 本机检查 | 方法及实测结果 | 证据 |
| --- | --- | --- |
| 四份 NSIS 包 | 比对本地 SHA-256，读取安装器内归档，逐文件核对解包树的长度和非空文件 CRC32。v1.6.0 两个架构各 19,915 个文件，v2.0.0 x64 共 20,319 个，ARM64 共 20,318 个。新版两份解包树均无额外文件。旧版 x64 目录另有测试生成的 preview.png，不在安装包中。 | [运行记录](../dist/release-gate/payloads.log) · [原生文件和架构](../dist/release-gate/payloads.json) |
| 架构 | 主程序、Node、Koffi、Canvas 和对应 Pi 原生组件存在。每个包同时附带 Pi 终端库两个平台的预编译文件，另有 32 位辅助程序 elevate.exe。仅 x64 做了运行测试。 | [核验脚本](../scripts/gate-payloads.cjs) |
| 更新器 | 分别执行旧版和新版包中的更新逻辑。注入目标架构和本地发布元数据，流式读取真实安装包文件。验证匹配架构、完整接收、截断、下载后内容改变、缺少目标架构和预发布情形。已验证文件只传给测试回调。2.0.1 仅是新版更新检查使用的虚拟版本号，沿用 2.0.0 文件，没有创建或发布新版本。 | [四组结果](../dist/release-gate/updates.log) |
| Windows 快捷方式 | 校对旧版和新版配置中的应用标识、产品名和安装范围。在工作区临时目录通过 Windows Shell 创建、替换、读回含中文路径的快捷方式，逐项核对目标、工作目录、图标和 AppID。读取两种架构程序的 32 × 32 图标，移除临时链接。 | [Windows 日志](../dist/release-gate/windows.log) |
| 跨版本数据兼容 | 用本地 Electron 在五个独立进程中加载经核对的旧版和新版包内应用模块。旧版创建测试会话、账号、27 MB 上限和三组加密样例配置。新版继续原会话，重启后两轮文本完整，重复读取用量仍为两条。通过内存模拟接口确认能复用旧密钥。此前旧版退出时出现 RPC 断开日志，等提供商重载完成后复测通过。 | [五次启动](../dist/release-gate/profiles.log) · [测试代码](../scripts/gate-profiles.cjs) |
| 两个独立资料目录 | 测试替代目录选择动作，其余使用客户端 IPC 和同步模块。A 写入 27 MB 与深色偏好，B 拒绝截断 JSON 后保持 5 MB，文件恢复后读取 27 MB 并改写 41 MB。A 读回 41 MB。B 重启后保持独立账号，未出现 A 的提供商或统计记录。日志的 JSON 解析异常是主动注入的测试输入。 | [同步过程](../dist/release-gate/profiles.log) |
| 搜索与网页读取 | 使用绑定 127.0.0.1 的临时 HTTPS 服务，验证拒绝授权时零请求、关键词编码、来源筛选、正文过滤、拒绝重定向及 2 MiB 限制。临时证书的信任范围仅限测试子进程，未修改系统信任库。 | [服务日志](../dist/release-gate/services.log) |
| MCP | HTTPS 测试覆盖 401、样例 Bearer、初始化、会话头、工具列表、分工具授权、撤销、分块中文 SSE、无效帧后恢复及模式隔离。另以安装包中的 x64 Node 启动本地 stdio 测试服务，验证发现、授权前拒绝、授权后调用及停用。 | [HTTPS](../dist/release-gate/services.log) · [stdio](../dist/release-gate/windows.log) |
| 进程意外退出 | 仅强制结束脚本创建的专用写入子进程，在新进程中重开数据。队列保留追加和排队顺序、重复文本及不确定状态。暂停工作流只执行第二步，执行结果不明的工作流阻止计划和手动重发。三种场景下 SQLite 都保留两条同毫秒记录，重复写入不增加计数。测试使用打包的队列、工作流和用量模块，模拟模型响应并按主进程方式写入临时 JSON。 | [恢复记录](../dist/release-gate/recovery.log) |

## 连续升级截图

[旧版创建记录](../dist/release-gate/legacy.png) · [新版续聊](../dist/release-gate/upgrade.png) · [重启后重新打开](../dist/release-gate/restart.png)

## 仍需外部条件

- Windows 安装器的全新安装、覆盖升级、卸载、真实注册表和开始菜单写入、安装后资料保留。宿主未提供可用的隔离 Windows 桌面。测试快捷方式和加载解包应用不能替代这些步骤。
- ARM64 实机启动、模型请求、原生模块加载和升级。架构分支注入只验证更新器选择逻辑。
- 真实服务的认证、价格、扣费、网络环境、跨设备同步冲突及物理断电。用户限定为隔离测试，不连接外部服务。
- 两个本地安装包均未签名，公开分发前应评估签名与 Windows 信誉提示。未做任何上线操作。

## 本机复测

在当前工作区根目录运行，依赖已保存的旧版和新版安装包与各自解包目录、Git for Windows 中的 OpenSSL 和本地 Electron。临时数据位于 dist/release-gate。脚本均不执行安装、上传或发布。

```powershell
node scripts/gate-payloads.cjs
node scripts/gate-updates.cjs
node scripts/gate-profiles.cjs
node scripts/gate-services.cjs
& .\node_modules\node-win-x64\bin\node.exe scripts/gate-recovery.cjs
& .\node_modules\electron\dist\electron.exe scripts/gate-windows.cjs
```
