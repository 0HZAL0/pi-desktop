# Pi Desktop

基于 Electron 和 [Pi Coding Agent](https://github.com/earendil-works/pi) 的非官方 Windows x64 桌面客户端，支持流式对话、模型切换、本地项目、附件和会话恢复。

## 快速开始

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

附件随消息发给所选服务。支持文本、源码和常用图片，合计上限 5 MB。桌面会话和附件存放于本机用户数据目录的 sessions 下，默认在 %APPDATA%\Pi Desktop。不会自动导入命令行会话。对话列表可以按标题搜索，在全部对话中可将会话移到回收站。

侧栏顶部的三段滑块支持点击、拖动和左右方向键。收起侧栏后，滑块保留在窗口左上方。切换模式会保留待发文字和附件，点击当前模式不会重开会话。生成回复时，请先停止或等待完成再切换。

## 文件选择与操作确认

点击输入框的加号选择附件，或在「项目」「编程」中打开本地文件夹。单击文件夹进入，点击向上箭头返回上一级。也可以在地址栏输入带盘符的绝对路径并按 Enter 切换目录。搜索仅筛选当前目录。附件支持跨目录多选，点击已选文件可取消选择。选择器不支持直接输入 UNC 网络共享路径。

进入编程模式、删除对话和打开外部链接时，应用会展示操作对象并默认聚焦「取消」。按 Esc 可取消。外部链接确认后由系统默认浏览器打开。

## 插件与功能

点击左下角账户，进入「设置 → 插件与功能」。界面动效、首页快捷提示、侧栏最近对话、文件与图片附件、回车发送和复制回答默认开启。修改立即生效并保存在当前设备上。关闭回车发送后使用 Ctrl + Enter 发送。隐藏最近对话不会删除会话。关闭附件前请先处理待发附件。

关闭「界面动效」可立即停用过渡和等待动画。即使开关开启，客户端也会尊重系统的减少动态效果偏好。

开发时，在 `desktop/features.js` 的 `catalog` 中添加唯一且稳定的 `id`、图标名 `icon`、名称 `name`、说明 `detail` 和默认状态 `defaultOn`，管理页会自动生成开关。用 `features.enabled(id)` 控制功能入口和事件处理，在 `applyFeatures()` 中同步界面。这些设置只管理客户端功能，不加载外部插件，也不替代主进程的权限检查。

## 快捷键

- Ctrl + N 新建对话
- Ctrl + K 搜索标题
- Ctrl + B 切换侧栏
- Enter 发送，Shift + Enter 换行
- Esc 停止生成

## 开发

使用 Node.js 22.19+ 或 24.x 和 npm，运行 `npm ci` 还原依赖。需要 Git for Windows。运行 `npm test` 启动独立临时配置和回环地址上的模拟模型，检查桌面窗口、真实 Pi RPC、流式输出、中止和会话恢复，并更新 preview.png。测试不会验证线上账号。

- desktop/main.cjs 负责窗口、进程、会话和 RPC
- desktop/preload.cjs 提供隔离的 IPC 接口
- desktop/index.html、style.css 和 ui.js 负责界面
- desktop/smoke.cjs 负责本地集成测试
- desktop/layout.cjs 负责多尺寸布局检查。运行测试前可在 PowerShell 中设置 `$env:PI_LAYOUT_DIR="$env:TEMP\pi-layout"` 启用检查，截图写入该目录。截图含本机用户名，请在分享前检查。

## 许可与标志

本项目的原创代码采用 [MIT 许可证](LICENSE)。第三方依赖保留各自的许可证。首页使用的 Claude 标志（`desktop/index.html` 中的 `greeting-mark`）不在本项目的 MIT 授权范围内。相关商标和标志归各自权利人所有。本项目与 Anthropic 及 Pi 官方团队均无隶属关系。
