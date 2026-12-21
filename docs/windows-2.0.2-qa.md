# Pi Desktop 2.0.2 · Windows 发布验收

[GitHub Release](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.2) · [SHA-256 校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/SHA256SUMS.txt) · [更新日志](../CHANGELOG.md)

2026-12-21 在 Windows x64 上使用 Node.js 24.24.0、Electron 45.7.0 和 electron-builder 26.18.0，按批次 `windows-2.0.2-20261221-2049` 单独构建。三份文件均未签名。此前的 [2.0.1 x64](windows-x64-2.0.1-qa.md) 和 [2.0.1 ARM64](windows-arm64-2.0.1-qa.md) 保留原有产物和校验值。

| 下载文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| [Pi-Desktop-Setup-x64.exe](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Setup-x64.exe) | 198333035 | `75042331aa3d5335799a7dd782a691078f1cf94de037dd66e5894ec0e651219d` |
| [Pi-Desktop-Setup-arm64.exe](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Setup-arm64.exe) | 184793144 | `8e429b3a52224dedce0297d864c5d3eec1071771ce290feb6286b9af37e972ff` |
| [Pi-Desktop-Portable-x64.zip](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Portable-x64.zip) | 442303687 | `190e6c865e825f8b00cc479c6fab1ed6c71ca8b6570d49699c70ae9f11db9ad1` |

## 构建与解包核对

- 安装版通过 `dist:win` 和 `dist:win:arm64` 构建。ARM64 首次运行读取 npm 缓存受限，随后在独立临时目录内使用离线依赖和通过 Electron 官方清单校验的压缩包完成构建。两个 NSIS 引导程序均为 x86，应用本体、Node.js、Koffi 和对应架构的终端原生模块分别核对为 x64 和 ARM64。
- 从两个最终安装程序分别提取 `app-64.7z` 和 `app-arm64.7z`，核对解包目录中 20,344 和 20,343 个文件的相对路径和 SHA-256，与各自暂存目录一致。两版均包含 96 个桌面源码文件和 8 项指定资源。
- 便携版通过 `dist:portable:win` 构建。Git 自解压包包含末尾附加数据提示，来源摘要与自检通过。最终 ZIP 完整性验证通过。App 内 31,230 个文件与暂存目录一致，105 个桌面源码文件和 7 项指定资源与工作区一致。另核对 Git、Bash、Python、pip、安全弹出工具、使用说明和空白资料状态。
- 全部产物核对应用版本、入口、图标、依赖清单及运行时代码，包含独立标题模型、工作区、斜杠菜单、工具统计、消息操作和文件修改记录气泡。未检出预置会话数据库、常见密钥文件、用户配置、临时日志和桌面单元测试。

## 验证结果

- 初次单元测试在受限环境中读取用户信息失败。在正常用户环境下降低并发重跑完整套件，170 项通过，失败和跳过均为 0。
- 使用 v2.0.1 更新器及 v2.0.2 版本信息核对三种下载地址、大小和 SHA-256，验证同版本、草稿、预发布和缺少目标架构的处理。模拟 ARM64 更新时，截断下载和校验后被改动的副本均被拒绝，完整包交给模拟安装回调。
- x64 安装包解出的原始程序通过 25 组常规桌面冒烟检查，覆盖启动、项目、聊天、流式响应、历史、分支、设置与中止。随后仅在解包目录临时切换测试入口，完成斜杠菜单与工具统计 7 组、独立标题模型 3 组、消息操作 2 组检查，测试后恢复原入口。斜杠菜单专项采用深色和减少动效。
- ZIP 原始程序使用独立空白资料，完成设密、模拟聊天、模型思考选项、附件及普通正文隔离、进程重启、解锁、历史恢复、混合整轮撤销、冲突保护、单文件恢复和正常退出。
- 另用同一 ZIP 的临时副本加载跨盘测试入口，在同机 E → C → E 三次启动，验证聊天与项目记忆、便携目录隔离、Git Bash、PowerShell、Git 暂存与差异、Python、pip、离线 wheel 安装和迁移后复用。
- GitHub 发布草稿的三个程序文件和校验清单均已逐项比对大小与 SHA-256。清单首次上传连接中断，复核已有资产后单独补传成功。版本库暂存内容与工作区的 117 个运行文件和资源按统一换行核对一致。

## 验证边界

运行测试使用 Windows x64 临时资料、本机模拟模型服务及测试项目。没有覆盖日常安装，未实测安装、系统级升级、卸载、真实提供商、真实 U 盘弹出或跨电脑迁移。ARM64 仅核对归档、资源、原生模块架构和模拟更新，未在 ARM64 真机启动。

[本地验收报告和 28 张截图](../dist/windows-2.0.2-20261221-2049/验收报告.html)与原始日志保存在 Git 忽略的构建目录中。实际下载请使用本页顶部的发布链接。
