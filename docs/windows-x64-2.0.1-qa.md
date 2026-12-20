# Pi Desktop 2.0.1 · Windows x64 发布验收

[GitHub Release](https://github.com/0HZAL0/pi-desktop/releases/tag/v2.0.1) · [校验清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/SHA256SUMS.txt) · [更新日志](../CHANGELOG.md)

本批次 `20261220-234132` 从 2.0.1 工作区独立构建。下表两份文件均为 Windows x64，均未签名。后续在同一 Release 补充了 [ARM64 安装版](windows-arm64-2.0.1-qa.md)，线上校验清单已扩展至三份文件，原有 x64 文件及其摘要保持不变。

| 下载文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| [Pi-Desktop-Setup-x64.exe](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Setup-x64.exe) | 198322875 | `fbdb7a9c33293e5b26d289cc15ecd8fcecea31d5ecd0f281ce8ada199d327327` |
| [Pi-Desktop-Portable-x64.zip](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Portable-x64.zip) | 442292129 | `487014cdaf79a8f55c95635fe703e0d19fa9d90e430ac11d521ac02001a2d584` |

## 构建与完整性

使用 Node.js 24.24.0、Electron 45.7.0 和 electron-builder 26.18.0。在独立目录运行 `npm.cmd run dist:win` 和指定本批次输出目录的 [便携版构建脚本](../scripts/build-portable.cjs) 副本。构建与 GitHub 发布分开执行。两份交付文件、校验清单与 GitHub 资产逐项核对字节数和 SHA-256。

- 从最终 NSIS 提取 `app-64.7z`，解出程序目录。NSIS 引导程序为 x86，实际应用、Node.js、Koffi 和 Pi TUI 原生模块均为 x64。逐文件核对 20,341 个文件，其中 93 个 desktop 文件与工作区一致。应用入口为 `desktop/main.cjs`。
- 从最终 ZIP 解出完整便携版。App 内 31,227 个文件与构建暂存目录一致，其中 102 个 desktop 文件与工作区一致。应用入口为 `desktop/portable/entry.cjs`。额外核对说明文件及安全弹出工具。Git 自解压源存在归档末尾附加数据提示，来源摘要匹配，最终 ZIP 通过完整性检查。
- 核对包内文件清单、图标、文档、版本和依赖，未发现预置用户资料、常见凭据文件、临时日志或业务单元测试。便携版首次启动生成 Data 和 Workspace。运行验收后复核两个入口及打包文件摘要。

## 回归结果

| 测试对象 | 结果 |
| --- | --- |
| 2.0.1 工作区 | `npm.cmd run test:unit` 共 163 项通过，失败和跳过均为 0。 |
| NSIS 解出的原始程序 | 25 组常规冒烟检查通过，覆盖启动、流式对话、中止、项目、会话管理与设置。 |
| NSIS 解包副本，临时加载专项入口 | 14 组交互与 3 组深色减少动效思考专项通过。另用三个独立进程验证放弃、保存及重启恢复。测试后恢复原入口。 |
| ZIP 解出的原始程序 | 设密、空白资料、聊天、正常退出、重启解锁、会话历史和已关联编程项目操作通过。 |
| ZIP 独立测试副本 | 仅在临时副本入口加载测试驱动。同一电脑 E → C → E 三次启动通过，覆盖改密、错误密码、项目记忆、工具路径、Git Bash、PowerShell、离线 wheel 安装、换盘复用和独立 Python 依赖。 |
| 版本更新 | 用 v2.0.0 标签中的更新器读取 2.0.1 真实安装包，模拟下载。截断文件及下载后被修改的副本均被拒绝，完整文件通过校验并交给模拟安装回调。检查同版本、草稿、预发布及架构不匹配时的行为。 |

两版均核对普通正文与附件标记、代码块、多附件和图片、搜索定位、分支重发与移除。用本机模拟请求检查发送原文和本地附件元数据隔离。混合撤销测试覆盖取消、冲突、文件落盘与反向恢复。思考专项核对无思考能力时隐藏控件、强制思考时无关闭档以及可选思考时能关能开。

首次跨盘测试与解包核验并行时，首个进程停留在设密页面并触发 75 秒超时。保留原日志，在桌面回归结束后使用独立临时目录重新执行，完成三次启动。

## 验证边界

全部运行检查使用临时资料和本机模拟模型服务。未在日常系统实际安装、覆盖升级或卸载。未实测真实提供商、ARM64 真机、跨电脑迁移或物理 U 盘弹出。首批检查时模拟了缺少 ARM64 安装包的情形。补充发布后，更新器按应用架构选择对应安装包。

本机[离线验收报告与 89 张截图](../dist/windows-x64-2.0.1-20261220-234132/验收报告.html)和日志保存在 Git 忽略的构建目录，仅供本地复核。此前的 [2.0.0 本地批次](windows-x64-qa.md) 保留当时的结果及摘要。
