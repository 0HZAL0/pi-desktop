# Pi Desktop Portable · Windows x64 内置 Git Bash、Python 和 pip 版验收

## v2.0.2 · Windows x64

[下载便携 ZIP](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/Pi-Desktop-Portable-x64.zip) · [SHA-256 清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.2/SHA256SUMS.txt) · [发布验收](windows-2.0.2-qa.md)

最终 ZIP 解出的原始程序通过设密、聊天、附件、重启解锁、思考选项、混合撤销、恢复及正常退出。另在临时副本中加载测试入口，完成 E → C → E 三次启动。核对资料与项目记忆、Git Bash、PowerShell 及离线 Python 依赖在迁移后可用。未实测跨电脑或物理弹出。

## v2.0.1 · Windows x64

[下载便携 ZIP](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/Pi-Desktop-Portable-x64.zip) · [SHA-256 清单](https://github.com/0HZAL0/pi-desktop/releases/download/v2.0.1/SHA256SUMS.txt) · [2.0.1 发布验收](windows-x64-2.0.1-qa.md)

直接运行最终 ZIP 内的程序，验证设密、重启解锁、聊天记录、附件、思考档位及撤销恢复。跨盘使用独立的临时解包副本。首次启动超时后单独重跑，在同机 E → C → E 完成三次启动，验证项目记忆、内置 Git Bash、离线 wheel、Python 项目独立依赖和正常退出。未验证跨电脑或物理弹出。下文保留历史批次。

## v2.0.0 · 批次 20261220-231701

该批次便携版为 `Pi-Desktop-Portable-x64.zip`，共 442291003 字节，SHA-256 为 `484e0efb23b2aaf66db0e1ddf638ef03c8c3e9f872e8fff30940a5235b219d23`。未签名、未发布。解压后包含 App、使用说明和一键安全弹出工具，首次运行才生成 Data 和 Workspace。完整核对方法与限制见 [Windows x64 构建验收](windows-x64-qa.md)。

直接启动最终 ZIP 解出的原始程序，验证初次设置密码、空白资料、自定义提供商、聊天、附件、思考档位、正常退出和重启解锁。退出期间在临时资料中登记编程项目，重启后验证混合撤销、冲突保护与反向恢复。跨盘回归另外解出两份副本，只在副本入口加载测试驱动。

| 同机迁移顺序 | 通过的检查 |
| --- | --- |
| E 盘首次启动 | 创建并修改密码，添加本机模拟提供商，完成首轮聊天并退出。准备测试项目和本地 wheel。 |
| C 盘中文带空格目录 | 迁移 Data 和 Workspace，核对密码文件，拒绝错误密码后解锁，续接聊天。授权后使用内置 Bash 和 Git，离线安装 wheel，执行中文脚本和命令行入口，写入项目记忆。 |
| 返回 E 盘 | 删除测试 wheel 后迁回资料，解锁并继续原会话。复用已安装的包和命令行入口，读取项目记忆，核对工具路径、Git 差异与正常退出。 |

两次编程检查实际调用 Git for Windows 2.56.1.windows.2、Git Bash、Python 3.13.17 和 pip 26.2.2。默认共用便携依赖，两个盘符都验证了项目独立目录及切回共用目录。宿主机模拟的 Python 路径和 Pi 资料目录未被使用。跨盘测试只覆盖同机迁移，未实测换电脑或物理弹出 U 盘。

本机保留[便携程序日志](../dist/windows-x64-2.0.0-20261220-231701/work/usb-direct.log)、[跨盘日志](../dist/windows-x64-2.0.0-20261220-231701/work/cross-drive.log)和[离线报告](../dist/windows-x64-2.0.0-20261220-231701/验收报告.html)。以下各节保留历史构建当时的测试数据、命令及摘要。

## 历史构建

此前的复查见[项目验收记录](audit-acceptance.md)及[独立候选包](../dist/portable/candidate-2.0.0/Pi-Desktop-Portable-x64.zip)。

原版本为未签名的本地测试版，未发布到 GitHub。此前验收使用 [ZIP 压缩包](../dist/Pi-Desktop-Portable-x64-2.0.0-Git-Python/Pi-Desktop-Portable-x64.zip) 或[完整程序目录](../dist/Pi-Desktop-Portable-x64-2.0.0-Git-Python/Pi-Desktop-Portable)，不要复制 dist 下的构建和测试目录。

### 构建与复测

在 Windows x64 开发机及已安装依赖的仓库根目录执行以下命令。

~~~powershell
npm.cmd run test:portable
npm.cmd test
npm.cmd run dist:portable:win
node scripts/test-portable.cjs --cross-drive
~~~

构建脚本只写入 `dist/portable` 下的独立暂存目录及版本目录，生成 `Pi-Desktop-Portable-x64.zip` 和 `SHA256SUMS.txt`。测试脚本把 ZIP 解压到新建测试目录，仅在解压副本内装入测试驱动，启动本机模拟模型服务，使用虚拟凭据。跨盘参数要求系统临时目录和仓库在不同盘符。省略参数可测试同盘改名。

### 内置 Python 和 pip

- [Python Software Foundation 发布的 x64 NuGet 包](https://www.nuget.org/packages/python/3.13.17)包含 CPython 3.13.17 与 pip 26.2.2。核对 NuGet 响应中的 SHA-512 后，构建固定使用 SHA-256 为 `dce409744b088f94c6e37ba41f8100c384c27e029e843237364c602d30d475e5` 的文件。只解压到便携包内。构建过程使用刚解包的解释器，不调用系统 Python 或 pip。
- `scripts/configure-portable-python.py` 在打包时生成 pip 和 pip3 的相对路径启动器，并适配此版本 pip 的 wheel 安装逻辑，使便携用户目录内的命令行入口相对自身寻找 Python。调整了对应的 RECORD，来源、许可证和改动记录见 `App/PortablePython.txt`。
- 便携版仅为 Pi Agent 与工作台子进程配置 PATH、PYTHONHOME、PYTHONUSERBASE 和 pip 设置。默认安装使用用户目录 `Data/python/Python313`，缓存位于 `Data/python/cache`。不采用宿主机的 pip 配置。所有项目共用这套依赖，不保证项目自建虚拟环境、可编辑安装或带绝对路径的第三方包可移动。
- 使用隔离测试副本，在中文空格目录内通过带哈希的 requirements 文件从 PyPI 安装 Pygments 2.19.2。重命名后导入包并执行 pygmentize，另用 python -m pip 安装 MarkupSafe 3.0.3，确认 x64 原生扩展从副本 Data 下加载，pip check 通过。测试依赖未放入交付目录。

### 内置 Git Bash

- 便携构建从 [Git for Windows 官方发布页](https://github.com/git-for-windows/git/releases/tag/v2.56.1.windows.2) 获取 `PortableGit-2.56.1.2-64-bit.7z.exe`。构建脚本固定 SHA-256 为 `61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391`，校验缓存后用 7-Zip 解包，不运行自解压程序或安装器。官方组件和许可证位于 `App/Git`，来源记录在 `App/PortableGit.txt`。
- 每次解锁后按当前盘符更新 `Data/agent/settings.json` 的 shellPath，保留其他设置。仅便携版的 Pi 和工作台子进程优先使用 `App/Git/cmd` 和 `App/Git/bin`，不修改系统 PATH。手动终端继续使用 PowerShell。
- 已有便携版请退出并备份后替换整个 App 目录。保留原 Data 和 Workspace，无需重新配置模型或迁移会话。

### 已验证

- Windows 11 x64 上的原有 96 项单元测试和 25 组 Electron 界面检查通过。安装版目录构建保留 `desktop/main.cjs` 和 `pi.cmd`，不含便携入口、Git、Bash、Python 或 pip。原有 x64 与 ARM64 安装包的 SHA-256 和原清单一致。未执行安装、卸载和升级操作，未导入日常账户。
- 12 项便携专项测试通过。覆盖 Python 与 Git 压缩包校验、Python 依赖目录保护、环境变量隔离、工具路径变动与设置保留、错误密码、改密、损坏数据、模拟迁移提交失败、目录链接、工作区与外部项目、模拟更换电脑、用量和检查点、仅检查 ZIP 更新、配置和聊天备份导入及恢复点。
- 已检查 Electron、Node.js、Koffi、Pi TUI 本机二进制的 x64 架构。ZIP 完整性校验通过，31,208 个文件共 1,170,324,758 字节，压缩后 442,158,862 字节。已逐文件核对交付目录和 ZIP 的路径、大小与 CRC32，并比对桌面模块与工作区源码。压缩包只含 App 和使用说明，未包含用户资料、凭据文件、测试驱动或安装器。
- 最终 ZIP 在同一台电脑的 E 盘、C 盘中文带空格目录、E 盘之间完成三次启动。每次启动前复制同一份 Data 和 Workspace 并核对密码文件。首次设密和改密、拒绝错误密码、解密自定义提供商密钥、模拟服务连续三轮回复、各模式工作区唯一性和退出通过。Pi 登录与启用内置模型请求均按预期被拒绝。
- 跨盘测试的应用进程只继承 Windows 系统目录作为 PATH，Program Files 指向无 Git 的测试位置。C 盘和 E 盘上的编程模式均实际调用了 Bash，经过界面单次审批后执行管道、sed、git init、git add、git status。两次都核实 Bash 与 Git 的实际执行文件位于当前副本的 App/Git 下，工作台状态、暂存和未暂存差异、手动 PowerShell 里的 git --version 均通过。真实模型服务由本机模拟服务代替，Git 和 Bash 是实际执行的程序。
- 测试进程的 PATH 中没有宿主机 Python 或 pip，并设置了指向测试目录的宿主 PYTHONPATH、PYTHONHOME、PYTHONUSERBASE 和 PIP_TARGET。编程模式在 C 盘通过真实审批流程执行 pip 离线安装，随后删除 wheel 文件，将 Data 与 Workspace 复制到 E 盘的全新程序副本。两处都通过了中文脚本、本地模块、已安装依赖、命令行入口、pip check 和工作台 PowerShell 测试，未使用伪造的宿主目录。最终核对了 sys.executable、包文件、用户目录和缓存的实际路径。宿主机 Python 3.11 与 pip 可执行文件的 SHA-256 保持不变。
- 本机同时有 Git 2.50.0.windows.2。在系统 Git 可用时也验证过，便携子进程优先使用 2.56.1.windows.2，宿主进程的 Git 版本与 PATH 未改变。
- SHA-256 为 `b9696be61685e80031ee77e85b986c13194ef38cc5e068c96fe4301042fac5d8`。

### 使用边界

- 首版使用自定义提供商，未开放 Pi 终端登录。普通聊天、项目源码、一般设置不受便携密码加密。忘记密码或丢失 `Data/portable.key` 后无法恢复加密内容。
- 便携版对工作区内部目录自动恢复路径。切换电脑、账户或位置后，外部项目需要重新关联，定时工作流暂停，编程权限需要再次确认。项目自行指定的 shellPath、额外的编译器或 SDK 和私有仓库凭据仍需单独配置。部分 Python 包依赖外部程序、系统库或 C/C++ 构建工具，建议优先使用支持 CPython 3.13 和 Windows x64 的 wheel。
- 未在两台物理电脑、不同真实 Windows 账户、真实 exFAT U 盘或无开发工具的干净系统上验证。未做物理拔盘或真实磁盘耗尽测试。请保留另一份独立备份，退出后使用 Windows 安全弹出。
