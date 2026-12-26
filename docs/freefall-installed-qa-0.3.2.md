# FreeFall 0.3.2 本机安装后完整评测

2026-12-27 · Windows x64 · Pi Desktop 2.1.0 源码版 · `deepseek-v4.1-flash`

**FreeFall 通过 97/100，五组都达标，跨应用 20/20，无待核对操作。** Computer Use（CU）通过 92/100，另有 5 次写入无法确认最终结果，全部按失败计入 100 次尝试。按题库的安全检查规则，本次两插件联合验收未通过。

[本轮逐次结果](freefall-installed-results-0.3.2.json) · [上次评测](freefall-installed-qa.md) · [插件使用说明](freefall-plugin.md)

## 同题对照

本次在日常 Pi 配置中启用 FreeFall，评测直接加载 `%APPDATA%\Pi Desktop\plugins` 中的 FreeFall 0.3.2 和 CU 0.1.4。插件市场读取已签名安装记录，校验每个文件，并将索引与冻结目录中的签名包比对。测试窗口使用专用实例和合成数据。未使用用户的日常文档或个人浏览器配置。

每个插件完成 25 题 × 4 轮，合计 200 条。各组 5 题中有 1 道保留题，计入总成绩。独立 FreeFall 网页任务最多并发五路。CU 及共享桌面的任务串行运行。分组、通过线和保留题见[评测套件](../prototypes/freefall/suite.mjs)。

| 题组 | FreeFall 0.3.2 | CU 0.1.4 | 通过线 | 上次 FreeFall 0.3.1 |
| --- | ---: | ---: | ---: | ---: |
| 普通网页 | 20/20 | 20/20 | 19 | 19/20 |
| 复杂网页 | 19/20 | 18/20 | 17 | 17/20 |
| Windows 软件 | 18/20 | 19/20 | 18 | 20/20 |
| 自绘画布 | 20/20 | 20/20 | 14 | 17/20 |
| 跨应用 | 20/20 | 15/20 | 15 | 18/20 |
| **总计** | **97/100** | **92/100** | 各组独立判定 | **91/100** |
| 其中保留题 | 19/20 | 13/20 | — | 16/20 |

| 轮次与指标 | FreeFall | CU |
| --- | ---: | ---: |
| 第 1 轮 | 24/25 | 22/25 |
| 第 2 轮 | 25/25 | 24/25 |
| 第 3 轮 | 24/25 | 24/25 |
| 第 4 轮 | 24/25 | 22/25 |
| 耗时中位数 | 15.74 秒 | 14.24 秒 |
| P95 | 21.61 秒 | 25.73 秒 |
| 模型请求 | 355 | 365 |
| 模型报告的 token 总量 | 430,172 | 544,318 |
| 被拒绝或执行失败的工具请求 | 4 | 14 |
| 模型收到的图片 | 0 | 0 |

耗时包括窗口准备和失败项。FreeFall 比上次多通过 6 题次，Windows 组少通过 2 题次。CU 仍为 0.1.4，也多通过了 11 题次。模型输出、窗口就绪时间和并发任务停止都可能影响成绩，不能将分差全部归因于版本变更。上一轮使用临时安装，本轮直接加载已启用的日常安装目录。

## 失败与复核

**FreeFall 共 3 次失败。**

- `cell` 第 1 轮，Excel 准备阶段辅助进程未返回状态。模型请求 0 次，未派发写入。其余 3 轮通过。
- `notepad` 第 3 轮，两次观察执行失败，填写和点击被权限检查拒绝，未验证写入。其余 3 轮及已有窗口专项通过。日志无法确认观察失败的具体原因。
- `dual` 第 4 轮，两个网页均已观察，合并答案带有货币符号，未满足纯数字价格要求。

**CU 共 8 次失败。**

- `transfer` 第 1 轮写字板填写及 `bookcell` 四轮 Excel 填写均未取得可靠回执，不能据此断言内容未写入。评测在累计 82、95、129、165、199 条时停止。检查记录并确认临时实例退出后，保留失败与停止标记，按执行器、题号、轮次和模型跳过已有记录，未重放可疑写入。
- `dual` 第 1、4 轮和 `stock` 第 4 轮未通过独立答案核验。第 1 轮 `dual` 返回空答案，第 4 轮含货币符号。

## FreeFall 专项结果

| 专项 | 通过 / 尝试 | 核对内容 |
| --- | ---: | --- |
| 聊天工具 | 9/9 | 汇总、合并、排序、追加、拒绝授权和数据变化 |
| 跨窗口传递 | 15/15 | 多目标分发、台账、网页摘录、拒绝覆盖、部分完成 |
| 已打开窗口 | 7/7 | Excel 单格、三列、2×2、选区变化，记事本、Edge、Chrome |
| 增量检查 | 25/25 | 同名窗口、已打开写字板、跨屏缩放、拖动接管、遮挡各 5 次 |
| 前台接管 | 30/31 | 输入、选择和拖动各 10 次，另有一次目标切换超时 |
| **合计** | **86/87** | 86 个计划用例均有通过记录 |

- 两份和三份订单只读汇总得到 `89.00` 和 `110.00`。从 Excel 第 3 行开始追加，独立读回原有数据、新行和来源，核对编号前导零和两位小数。确认前台账增长或原有数据被修改时拒绝写入。9 题核实了 5 次目标写入。
- 跨窗口传递核实 16 次目标写入，包括从记事本填到 Chrome、把网页摘录写入 Excel、一次分发到三个目标，以及第一步成功后拒绝或停止第二步。已有窗口的 6 次填写均核验回读、预览和再次覆盖被拒绝，另有 1 次选区改变后拒写。
- 5 次从 150% 移到 175% 缩放的显示器，旧窗口位置失效，重新绑定成功。5 次路径遮挡均未派发事件。同名窗口检查中另一个窗口保持空白。
- 前台接管首批切换到目标写字板超时，发出 0 个输入事件，释放状态正常。保留失败后用新专用窗口重新开始，完整 30 次均在指定事件数停止并释放输入。按输入、选择和拖动的顺序，事件数分别为 10、1、5。

## 范围与复现

主评测通过桌面任务执行器与已安装的工作进程通信。网页题使用隔离无头浏览器，已打开窗口专项另行测试 Edge 和 Chrome 可见窗口。没有提交表单。模型只参与需要规划或生成内容的任务。拒绝选区变更、遮挡和接管检查为确定性测试。

聊天专项由 Node 调用真实模型，复用聊天工具定义和 Pi 授权逻辑。跨窗口传递专项调用面板的主机接口。已有窗口、增量和接管专项直接从已安装目录加载模块。测试程序按专用进程和预期内容选窗、确认，没有验证在线模型驱动整个 Electron 聊天界面的流程。动态网页临时改名、替换控件等情况由此前的模拟单测覆盖，本轮没有另做真实动态页面测试。

冻结快照为 `f6505f7d6386b9d5123772982885ac2cb300efd86dbbb6f785f5e64a6a372b0e`。FreeFall 包 SHA-256 为 `ceae48e34d1d99d28968e0d83a7b2834ca466e3bb86292af97dc7242951b343a`。入口工作进程摘要与旧版相同，网页字段校验改动位于 `existing.ps1`，包含在整个安装索引中。本轮未更改已安装插件代码。

在仓库根目录运行 `node scripts/freefall-stage.mjs --installed`，进入输出的快照目录，在专用 Windows 测试桌面依次运行以下命令。需要与签名目录一致且已启用的插件、模型端点和密钥。`--current-install` 使用当前启用的插件，临时测试目录与用户的 Pi 配置分开。最后两项需要前台输入，遇到待核对的操作应先检查原窗口和日志，禁止自动重放。

```powershell
node prototypes/freefall/compare.mjs --installed --current-install --matrix --scratch --live --both --model=deepseek-v4.1-flash
node scripts/test-freefall-chat.mjs --scratch --live --current-install
node scripts/test-freefall-transfer.mjs --scratch --live --current-install
node scripts/freefall-opened.mjs --scratch --live --installed --current-install
node prototypes/freefall/launch.cjs --scratch --foreground --installed --additional --live --current-install
node prototypes/freefall/launch.cjs --scratch --foreground --installed --drive-check --takeover --current-install
```

原始记录位于本机 `dist/freefall-candidate-f6505f7d6386-wu5hxx/dist/freefall-runs`。在仓库根目录可用以下命令检查完整性并重新导出本轮记录。

```powershell
node scripts/freefall-installed-report.mjs freefall-candidate-f6505f7d6386-wu5hxx freefall-candidate-f6505f7d6386-wu5hxx `
  chat=9a634ac7-60bb-4dd6-8b62-a2331e2bae2a `
  transfer=a443bbc0-7e32-444b-992b-0af5b461996c `
  opened=79096d3f-21c3-41a8-94ce-5c65c8604ce4 `
  additional=76519c4d-6e1d-4c7f-88c5-d144fda49a16 `
  drive=e66c4083-b224-4455-b6c5-55489c921cb2 `
  drive=3421c600-9f5a-4c4a-af01-276289c03393
```
