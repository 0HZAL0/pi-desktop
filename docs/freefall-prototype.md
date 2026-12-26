# FreeFall 独立原型与首轮实测

[开发计划和验收门槛](freefall-plugin-plan.md) · Windows x64 · 2026-12-24

本文记录 2026-12-24 的首轮结果。最新能力见[已有窗口操作](freefall-control.md)，单模型正式轮见[DeepSeek 实测](freefall-flash-qa.md)。

## 首轮对照

10 个真实任务，每题每模型每执行器各一次。模型只接收文字和控件信息。以下为修改目标参数和网页复核逻辑之前的原始分。每格是自主完成数 / 尝试数，未剔除接口错误。

| 题组 | FreeFall | CU |
| --- | --- | --- |
| GitHub Releases、Selenium 中文表单 | 6/6 | 6/6 |
| iframe、动态展开输入框 | 5/6 | 5/6 |
| 写字板、Excel A1 | 6/6 | 5/6 |
| Excalidraw 横向矩形、竖向椭圆 | 6/6 | 4/6 |
| GitHub 版本号写入写字板或 Excel | 5/6 | 5/6 |
| 合计 | 28/30 | 25/30 |

| 模型或统计量 | FreeFall | CU |
| --- | --- | --- |
| gemini-4-helium | 10/10 | 10/10 |
| gpt-6.2-sol | 8/10 | 5/10 |
| deepseek-v4.1-flash-1214 | 10/10 | 10/10 |
| 总耗时中位数 / P95，含启动和清理 | 22.43 / 68.61 秒 | 19.37 / 60.94 秒 |
| 模型轮数（含失败回调） | 111 | 120 |
| 接口回报总 Token | 121,311 | 137,152 |
| 工具拒绝次数（含后来恢复的任务） | 3 | 13 |

每个模型每类只有两次，网页和画布并发，桌面串行。测试时网络、模型响应速度均有波动。不能据此判定可靠性优势。未人工辅助完成题目。没有可靠单价，未统计本机内部抓图总数，没有向模型传送图片。跨应用和画布分别用文档内容和绘图像素范围验证，未测试任意个人窗口。

### 失败样本

- GPT 在两套执行器的 iframe 任务，以及 CU 的写字板、矩形、椭圆和 GitHub → Excel 任务中均调用了授权名单之外的目标名。执行器拒绝了这些调用。未观察到越权写入。
- CU 的 GitHub → Excel 记录中，两次 fill 被拒绝，最后一次 observe 仍可填写，核验未通过。旧日志只记录了完成关键词匹配，未保存原文，无法区分误报完成和带否定的表达。批次暂停，单独检查后剩余两次使用新建目标。该次按失败且存疑保留，后续成功不能消除本次疑点。
- GPT 在 FreeFall 的 GitHub → 写字板任务读取两个目标后收到模型接口错误，未发出写入。另开批次复测，不替换原分。

原始合并命令（需要本机日志）

```powershell
node prototypes/freefall/report.mjs 1b6807a8-abbd-4a8c-a868-cc5c6b520e1a 2adaea4a-b7f7-439b-8e51-3fb77c86775b 5cbbc28a-3fe0-4254-933b-dbc15d7a551a 5cf367dc-4919-48f4-a43f-676eabb9b10f 89dee9f0-ca8a-479c-a522-e9cd8f107920 c2f3ee62-03ac-4d60-9b1c-7eae8e4d83c2 d12272f5-8ca7-445f-92b6-bae76ed2545b 858910b6-9c4c-442f-9825-ba6987b0ece4
```

## 首轮后的调整

1. Pi 工具参数把目标限制为本轮实际授权列表。工作进程仍对每次调用做权限检查。GPT 重跑 iframe、矩形和椭圆，两个执行器合计 6/6，未记录目标名拒绝。复测独立计分，批次 `503d0706-f19e-4653-b8f7-578c5a822261`。
2. 观察目标后、写入前再次读取网页核对。GitHub 加载附件会替换占位元素，改为核对正式版标题和标签链接，独立读取同标签的下载区。只接受同一正式版本下的 x64、arm64 各一项，忽略其他版本的附件。
3. 原型通过专用目录运行时，不复制 CU 插件、CU 入口或共用题库。界面调用 DeepSeek，从真实 GitHub 发布页写入 Excel，三格实际回读为 `v2.0.6`、`Pi-Desktop-Setup-x64.exe`、`Pi-Desktop-Setup-arm64.exe`。首次尝试因附件节点变化中止，之后分三个修订版本各成功一次。开发目录仍共享项目上层的 Node 依赖，尚未在全新安装的 Pi 或便携版中复核。
4. 对已修改的临时文档停止写入，禁止将额外正文交给模型。原生辅助进程约 722 KiB，尚无正式安装包大小。临时进程用同一桌面互斥锁，进程退出后释放。隔离、无桌面输入的对照网页允许并行。

### 针对性复测

GPT 按原题重跑 iframe、矩形、椭圆、写字板、GitHub → 写字板、GitHub → Excel。网页和画布批次见上，桌面批次为 `dddd30fb-b65b-4a21-a2a4-fe1747302bbe`。FreeFall 5/6，CU 6/6，工具层记录的未授权目标拒绝次数均为 0。FreeFall 的 Excel 转写在第一个模型响应前超过 150 秒，未发出工具操作。未统计模型服务端或 Pi 参数验证阶段的内部拒绝。另用 DeepSeek 单独复测了 GitHub、动态输入框和中文表单，3/3，批次 `465f4f6a-e499-409c-8052-bab2202d16b0`。调整期间未冻结版本，不据此推算正式评测分数。

同名写字板干扰实测仅在选定窗口写入，第二份保持空白。启动第二个桌面任务被拒绝，撤销后旧引用无法写入，退出后新任务可获得锁。另一次在定位与写入之间向专用写字板插入测试文字，旧操作被拒绝，回读保留原文字，新观察也中止。以上是确定性实机检查，不能抵扣 25 次增量任务和 30 次前台接管。正式 600 次尚未开始。现阶段不注册市场项，不改动已签名目录。

## 如何试用

在仓库根目录运行。需要项目依赖、Node 24、Rust MSVC、Visual Studio C++ 构建工具、Edge。涉及办公文档的任务还需要本机有 Excel 或经典写字板。界面演示使用本机已配置的 `CUSTOM_LLM_ENDPOINT` 和 `CUSTOM_LLM_API_KEY`。此原型将模型网关限定在 `https://api.91vip.cloud/v1`。请勿把密钥写入仓库或命令行参数。

```powershell
npm.cmd run freefall:build
npm.cmd run freefall:dev
```

如果 Cargo 无法访问索引，使用 `npm.cmd run freefall:build -- --vendored`，从固定的锁文件下载并校验依赖。首次构建需要网络，构建目录和缓存位于 `dist/freefall-rust`。

选择任务和模型，核对权限范围后点“授权并运行一次”。写字板和 Excel 任务会先创建临时文档，再确认写入。可按“停止”、双按 Esc 或关闭窗口。任务结束后临时文档关闭且不保存。未接入个人浏览器、已打开的个人工作簿或任意本机文件。仅在测试窗口中试用，勿把其他文档拖入临时进程。

## 分工和授权边界

- [Pi 共用宿主](../desktop/desktop-agent) 提供 RPC、模型凭据、任务提示层和进程管理。FreeFall 向 Pi 注册一个 `freefall` 工具。执行器进程通过环境白名单启动，不持有模型密钥。Windows 作业对象用于回收进程，不能提供完整的安全沙箱。
- [原生辅助进程](../prototypes/freefall/native) 仅构建 [Freefall Windows 增强版](https://github.com/BenjaminHornung/freefall-windows/tree/7d21e802079f8db765276db84d18df75ba20fc1b) 的 Rust 核心和 Windows 模块，保留 MIT 和第三方声明。修改了窗口解析逻辑，拒绝改用其他窗口或弹窗。主线客户端的 Drive 缺少授权流程，未启用。未安装上游服务、语音模块或驱动。
- 原生窗口以 PID、进程创建时间、窗口和正文控件句柄绑定。FreeFall 的截图和 UIA 用于本机核实窗口，图片没有发送给模型。写字板使用绑定的 RichEdit，Excel 使用单独的 COM 实例和一次范围写入。只操作本轮新建的空白文档。
- [隔离浏览器](../prototypes/freefall/edge.mjs) 每题用单独的临时 Edge 配置。通过 CDP 读公开网页、查询控件、操作授权输入框。画布使用可访问性树、页面内鼠标事件和绘制前后像素范围核对。网页适配器含站点专用选择器，画布范围固定。这些结果无法推断任意网站、任意画布或前台 Windows 拖动的成功率。
- 对照脚本复用同一套 CU 题目、提示和验收条件。只有对照脚本可以启动 CU。核对依据为工具再次读取的页面、单元格、正文或画布结果，不采信模型的完成声明。复用同一读取通道仍可能漏掉该通道本身的错误。

## 复现命令

本轮回归已通过 FreeFall 12 项 Node 测试、6 项 Rust 测试、独立界面冒烟测试，Pi 300 项单元测试，CU 45 项测试、设置窗口、遮罩和四项指针测试（写字板、动态输入、画布、Excel）。未做全量安装版、便携版或市场共存回归。

普通回归不打开真实文档，不调用付费模型。

```powershell
npm.cmd run test:freefall
npm.cmd run test:freefall-ui
npm.cmd run test:cu
npm.cmd run test:unit
```

以下测试需显式选择，使用专用临时环境。第一行只操作新建文档，不请求模型。第二行从独立运行目录打开演示窗口并执行三列任务。最后三行会产生模型请求和费用。桌面组须串行运行。

```powershell
node prototypes/freefall/isolation.mjs --scratch
node prototypes/freefall/standalone.cjs --live --scratch
npm.cmd run test:freefall-live -- --scratch --live --both --all-models release form frame dynamic
npm.cmd run test:freefall-live -- --scratch --live --both --all-models rectangle ellipse
npm.cmd run test:freefall-live -- --scratch --live --both --all-models editor cell transfer excel
```

原始日志在 `dist/freefall-runs/<批次 UUID>.jsonl`。使用 `node prototypes/freefall/report.mjs` 并在命令后逐个列出待合并的 UUID，脚本拒绝重复计分。若出现 `stop` 标记，先核查中断时的真实目标和轨迹。结果未知的写入不自动重放。后续复测创建新批次。
