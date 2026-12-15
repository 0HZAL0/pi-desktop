# Pi Desktop

基于 Electron 和 [Pi Coding Agent](https://github.com/earendil-works/pi) 的非官方 Windows x64 桌面客户端，支持流式对话、模型切换、本地项目、附件和会话恢复。

**[下载 Windows x64 安装包](https://github.com/0HZAL0/pi-desktop/releases/latest/download/Pi-Desktop-Setup-x64.exe)** · [版本说明与 SHA-256 校验值](https://github.com/0HZAL0/pi-desktop/releases/latest)

## 界面预览

| 浅色模式 | 深色模式 |
| :---: | :---: |
| [![Pi Desktop 浅色模式主页](docs/screenshots/home-light.png)](docs/screenshots/home-light.png) | [![Pi Desktop 深色模式主页](docs/screenshots/home-dark.png)](docs/screenshots/home-dark.png) |

## 安装与启动

下载并运行 `Pi-Desktop-Setup-x64.exe`，按向导完成安装，然后从开始菜单打开 Pi Desktop。安装包已内置 Node.js、Electron 和 Pi Coding Agent。编程模式运行 Bash 命令需要可用的 Bash 环境，推荐安装 [Git for Windows](https://git-scm.com/download/win)。

当前安装包未进行代码签名，Windows 可能提示发布者未知。可在下载目录运行以下 PowerShell 命令，将结果与对应版本发布页的 SHA-256 值核对。

```powershell
Get-FileHash .\Pi-Desktop-Setup-x64.exe -Algorithm SHA256
```

安装版的默认工作区位于 `%APPDATA%\Pi Desktop\workspace`。首次使用请按下方说明登录或配置模型服务。

## 从源码运行

安装 Git for Windows 和 Node.js 24.x（含 npm），然后在 PowerShell 中运行以下命令。

```powershell
git clone https://github.com/0HZAL0/pi-desktop.git
cd pi-desktop
npm.cmd ci
npm.cmd run desktop
```

首次启动可能需要下载 Electron。依赖安装完成后也可以双击 `Pi Desktop.cmd`。运行 `npm start` 可启动命令行 Pi。

## 首次使用

点击左下角账户，选择用户名打开终端，输入 `/login`。登录完成后回到桌面客户端，在账户菜单里刷新模型配置，再从输入框右下方选择模型。可用模型来自 Pi，能否访问取决于对应服务的凭据和权限。

聊天模式禁用工具。查阅模式允许查找和读取文件。编程模式允许直接运行命令、编辑和写入文件。项目文件夹只是工作目录，查阅和编程均没有文件系统沙箱。仅对可信项目使用这些模式。切换模式或项目会新建会话。桌面端关闭扩展、MCP、技能和提示词模板。

附件随消息发给所选服务。支持文本、源码和常用图片，合计上限 5 MB。桌面会话和附件存放于本机用户数据目录的 sessions 下，默认在 %APPDATA%\Pi Desktop。不会自动导入命令行会话。

侧栏顶部的三段滑块支持点击、拖动和左右方向键。收起侧栏后，滑块保留在窗口左上方。切换模式会保留待发文字和附件，点击当前模式不会重开会话。生成回复时，请先停止或等待完成再切换。

重启后会在上一次成功进入的模式和工作目录中新建会话。「新对话」也会沿用当前模式和目录。原目录不可用时，本次启动会临时进入聊天模式，保留原来的模式偏好。

在模型菜单中成功选择模型后，客户端会在本机记住供应商和模型 ID。重启、新建对话和切换模式时都会沿用这项选择。历史对话优先恢复各自的模型，查看历史不会改变新对话的默认模型。若无法恢复，界面会提示你检查当前模型。

## 文件选择与操作确认

将鼠标悬停在侧栏「项目」标题上，点击右侧加号，选择本地文件夹，填写项目名称或沿用文件夹名，再点击「创建项目」。项目名称只影响应用内的显示。项目行的加号会在该项目下新建会话。「最近会话」标题右侧的加号会沿用当前模式，在默认工作区新建不关联项目的会话。

点击输入框的加号选择附件。单击文件夹进入，点击向上箭头返回上一级。也可以在地址栏输入带盘符的绝对路径并按 Enter 切换目录。搜索仅筛选当前目录。附件支持跨目录多选，点击已选文件可取消选择。选择器不支持直接输入 UNC 网络共享路径。

首次选择新项目文件夹时，确认「信任并添加」后才会保存并打开。默认工作区和已有项目无需重复确认，切换或恢复编程模式也不会弹出权限提示。添加项目、删除对话和打开外部链接时默认聚焦「取消」，按 Esc 可取消。外部链接确认后由系统默认浏览器打开。

## 项目、会话与回收站

按 Ctrl+K 搜索会话标题、项目名、路径以及已保存的用户消息和 Pi 回复。搜索结果会显示最近一条匹配消息的片段。点击结果可跳转到该消息，消息中的关键词会高亮显示。仅标题、项目名或路径匹配时，会话打开到末尾。搜索在本机完成，跳过归档和回收站中的会话。

将鼠标悬停在「最近对话」的会话上，点击右侧归档图标。也可以在「设置 → 项目与会话管理 → 会话」中归档。归档会话从侧栏和普通搜索中隐藏，可在「已归档」中按标题或路径搜索、打开、继续对话或取消归档。打开归档会话后，点击标题旁的「已归档」即可取消归档。

归档不受回收站自动清理影响。删除项目会将其中的归档会话一起移到回收站，此时适用回收站保留期限。还原后原有归档状态不变。

从左下角账户进入「设置 → 项目与会话管理」。可按名称或路径筛选，打开或删除会话，也可删除已添加的项目。默认工作区用于新建对话，保留在列表中。删除项目时，项目记录和它当前的会话作为一项移到应用内回收站，可整体还原。磁盘上的源文件始终保留。单独删除的会话独立管理，若所属项目也已删除，先还原或重新添加项目。

「设置 → 回收站」支持还原、永久删除和清空。自动删除默认关闭，可选 1 天、7 天或 30 天，从每项移入时开始按 24 小时计。应用运行时每分钟检查一次，退出期间到期的内容在下次启动时清理。永久删除会移除本地会话文件，无法撤销。旧版已移到 Windows 回收站的内容仍需在 Windows 中处理。

## 插件与功能

点击左下角账户，进入「设置 → 插件与功能」。界面动效、首页快捷提示、侧栏最近对话、文件与图片附件、回车发送和复制回答默认开启。修改立即生效并保存在当前设备上。关闭回车发送后使用 Ctrl + Enter 发送。隐藏最近对话不会删除会话。关闭附件前请先处理待发附件。

关闭「界面动效」可立即停用过渡和等待动画。即使开关开启，客户端也会尊重系统的减少动态效果偏好。

开发时，在 `desktop/features.js` 的 `catalog` 中添加唯一且稳定的 `id`、图标名 `icon`、名称 `name`、说明 `detail` 和默认状态 `defaultOn`，管理页会自动生成开关。用 `features.enabled(id)` 控制功能入口和事件处理，在 `applyFeatures()` 中同步界面。这些设置只管理客户端功能，不加载外部插件，也不替代主进程的权限检查。

## 快捷键

- Ctrl + N 新建对话
- Ctrl + K 搜索会话与正文
- Ctrl + B 切换侧栏
- Enter 发送，Shift + Enter 换行
- Esc 停止生成

## 开发

在 Windows x64 上使用 Node.js 24.x 和 npm，执行 `npm ci` 后运行 `npm run dist:win`，生成 `dist/Pi-Desktop-Setup-x64.exe`。打包命令不会自动发布。

使用 Node.js 22.19+ 或 24.x 和 npm，运行 `npm ci` 还原依赖。需要 Git for Windows。运行 `npm test` 启动独立临时配置和回环地址上的模拟模型，检查桌面窗口、真实 Pi RPC、流式输出、中止和会话恢复，并更新 preview.png。测试不会验证线上账号。

- desktop/main.cjs 负责窗口、进程、会话和 RPC
- desktop/preload.cjs 提供隔离的 IPC 接口
- desktop/index.html、style.css 和 ui.js 负责界面
- desktop/smoke.cjs 负责本地集成测试
- desktop/layout.cjs 负责多尺寸布局检查。运行测试前可在 PowerShell 中设置 `$env:PI_LAYOUT_DIR="$env:TEMP\pi-layout"` 启用检查，截图写入该目录。截图含本机用户名，请在分享前检查。

## 许可与标志

本项目的原创代码采用 [MIT 许可证](LICENSE)。第三方依赖保留各自的许可证。首页使用的 Claude 标志（`desktop/index.html` 中的 `greeting-mark`）不在本项目的 MIT 授权范围内。相关商标和标志归各自权利人所有。本项目与 Anthropic 及 Pi 官方团队均无隶属关系。
