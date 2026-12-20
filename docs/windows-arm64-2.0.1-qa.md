# Pi Desktop 2.0.1 · Windows ARM64 补充发布验收

2026-12-21 在 [v2.0.1 Release](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.1) 补充 ARM64 安装版。原版本标签仍指向 `80d8cae`。本次调整了构建和核验脚本、下载链接及文档，应用代码与该标签一致。此前的 [x64 两份构建](windows-x64-2.0.1-qa.md) 保留原文件和摘要。便携版仅提供 x64。

## 下载和校验

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| [ARM64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-arm64.exe) | 184782715 | `d56640c69cced533fdbb44b21c196047c7b2e9211e8062b85d8a21d4e86dd139` |
| [x64 安装版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-x64.exe) | 198322875 | `fbdb7a9c33293e5b26d289cc15ecd8fcecea31d5ecd0f281ce8ada199d327327` |
| [x64 便携版](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Portable-x64.zip) | 442292129 | `487014cdaf79a8f55c95635fe703e0d19fa9d90e430ac11d521ac02001a2d584` |

三份文件均未签名。请将下载文件与 [SHA256SUMS.txt](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/SHA256SUMS.txt) 核对。使用 PowerShell 可运行 `Get-FileHash .\Pi-Desktop-Setup-arm64.exe -Algorithm SHA256`。

## 构建与归档

- 使用 Windows x64、Node.js 24.24.0、Electron 45.7.0 和 electron-builder 26.18.0。通过 `npm.cmd run dist:win:arm64` 在独立临时目录安装 Windows ARM64 运行依赖。选择与 Electron 校验清单一致的本地压缩包，未使用摘要不符的另一份缓存。
- [构建脚本](../scripts/build-arm64.cjs) 从项目打包配置取得明确列出的资源，确保附件说明等文档随包交付。[检查脚本](../scripts/check-installers.cjs) 验证版本、入口、图标、8 项明确列出的资源和桌面代码。
- 从最终 NSIS 提取 `app-arm64.7z` 并完整解包。20,340 个文件共 660,352,292 字节，路径和 SHA-256 均与暂存目录一致。93 个 desktop 文件与构建时源码一致，并在统一换行符后与 v2.0.1 标签逐个核对。核对文件清单，未见预置用户配置、会话数据库、业务单元测试或临时日志。
- NSIS 外壳为 x86。解包目录内核对了 13 个 Windows 二进制文件。主程序、Node.js、Koffi、Skia、ARM64 终端模块和 6 个 DLL 共 11 个为 ARM64。其余为构建工具附带的 x86 `elevate.exe` 以及 Pi TUI 附带的 x64 终端预编译文件。Pi TUI 按 `process.arch` 选择模块。

## 测试结果和边界

- 源码单元测试 163 项通过，无失败或跳过。
- 在隔离目录使用 ARM64 包中解出的桌面代码、页面和资源，配合同版本 x64 Electron、Node.js 与运行依赖，通过 25 组常规桌面检查。覆盖启动、聊天、流式回复、中止、项目、分支、历史和设置，使用临时配置与本机模拟服务。
- 在 x64 主机上模拟 ARM64 更新器，使用 v2.0.0 标签中的代码和本次真实安装包。截断下载及校验后遭修改的副本均被拒绝，完整包交给模拟安装回调。验证两种安装架构和 x64 便携 ZIP 的 URL、版本、大小与摘要，验证缺少对应文件时不会切换到其他架构。
- 使用未登录请求读取 GitHub 最新正式版数据，核对三份程序的完整文件摘要和大小。通过公开下载地址分别比对三份程序的前 4,096 字节和完整的 281 字节校验清单，内容与本地一致。两份 x64 资产的 GitHub 编号均未变化。
- 本机没有 ARM64 运行环境。尚未在 ARM64 Windows 上实测程序启动、原生模块加载、安装、覆盖升级、卸载或真实模型服务。桌面回归仅验证共用应用逻辑。

本地保留[归档核对结果](../dist/windows-arm64-2.0.1-20261220-235828/work/payload-audit.json)、[单元日志](../dist/windows-arm64-2.0.1-20261220-235828/work/unit.log)、[桌面回归日志](../dist/windows-arm64-2.0.1-20261220-235828/work/host-smoke.log)、[更新器测试](../dist/windows-arm64-2.0.1-20261220-235828/work/updates.log)及[公开下载复核](../dist/windows-arm64-2.0.1-20261220-235828/work/public-check.log)。这些文件位于 Git 忽略的构建目录。
