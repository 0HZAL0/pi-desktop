# Pi 浏览器与电脑操作验收

所有联测仅选择 deepseek-v4.1-flash。模型使用文本，游戏可借助本机 OCR 和人工标明的坐标。操作回执、服务端记录、文件内容、截图是独立证据。只有最终回答的记录不能单独证明通过。

## 六阶段记录

|阶段|验收方法|证据与限制|
|---|---|---|
|后台可靠性|隐藏 Electron 宿主，3、5、8 个执行单元对应 10、10、20 个标签。每批 1000 次点击，每两次更换随机输入。|每次同时核对目标回执、页面计数和服务端路径。任意缺失或重复即失败。并发数指受控页面操作数。|
|网页感知|对照局部滚动、遮挡、输入回滚、截图、表单、iframe、视口布局。|选区工具必须返回原文。上传通过已授权文件引用、页面事件和随机码三重核对。弹窗要求取得子标签且只访问一次。|
|独立智能体|在两个聊天模式分别启动任务，验证任务归属、等待、并行汇总、异常恢复。|独立任务恢复压力脚本使用模拟规划器。真实模型联测单独检查任务终态和返回内容。|
|工具与交互|在发出点击前校验等待条件。窗口交还后先复核原目标，绑定后等待空闲，再次复核焦点、标题和最小化状态。|只对尚未派发的指定文件打开操作放行。结果不明时停止复发。不要自动按继续。|
|真实场景|公开只读网页、7-Zip 与 VS Code、记事本与字符映射表及写字板、Microsoft Solitaire。|真实网站仅限低频读取。桌面测试串行，使用专用实例。不要对变化后的牌局复用坐标。|
|故障与耐久性|本地代理在登记后注入 429、502、503、504。独立任务模拟网络断开、超时、服务错误、限流、非法 JSON。|每次必须只有一条登记记录。短时压力数据不能替代长时连续运行。|

## 复现

在项目根目录执行。真实模型脚本需要已配置的 CUSTOM_LLM_ENDPOINT 和 CUSTOM_LLM_API_KEY，不将值写入命令行或报告。普通聊天不加 --coding，编程模式追加 --coding。临时用户目录与日常会话隔离。

~~~powershell
node --test desktop/*.test.cjs
node_modules\.bin\electron.cmd scripts/test-browser-workflows.cjs --scratch
node_modules\.bin\electron.cmd scripts/test-browser-input-stress.cjs --scratch --workers=8 --tabs=20 --count=1000
node_modules\.bin\electron.cmd scripts/test-browser-recovery-stress.cjs --scratch --count=100
node_modules\.bin\electron.cmd scripts/test-browser-live.cjs --scratch --live --smoke
node_modules\.bin\electron.cmd scripts/test-browser-live.cjs --scratch --live --smoke --coding --cases=retry --fault=429
node_modules\.bin\electron.cmd scripts/test-browser-live.cjs --scratch --live --smoke --public --cases=rfc,mdn,python,github,compare
node_modules\.bin\electron.cmd scripts/cu-chat-real.cjs --scratch --live --smoke --model=deepseek-v4.1-flash --full --third-party --text-only
node_modules\.bin\electron.cmd scripts/cu-chat-real.cjs --scratch --live --smoke --model=deepseek-v4.1-flash --full --cross
~~~

将每批标准输出独立保存到 dist，不覆盖已有日志。scripts/report-pi-acceptance.cjs 为本轮固定批次汇总，运行前核对批次文件名。报告中原始结果和修复后复测分开统计。JSON 仅收录白名单统计字段。原始日志可能包含本机路径或网页文本，仅留本机。检查工具错误时区分保护性拒绝、脚本误判、重试恢复和实际失败。

## 连续运行

使用 node_modules\.bin\electron.cmd scripts/test-browser-input-stress.cjs --scratch --workers=3 --tabs=3 --hours=8 --count=5760 启动低频本地耐久测试。保持同一进程、三个隔离标签，每个标签约 15 秒一次点击。每分钟记录工作集占用和回执数。出现超过 90 秒的采样间隔即中断。系统睡眠、提前退出或缺少最终统计均不算通过。此用例不访问公网，不自动控制桌面，也不能代替真实模型长任务测试。

## 真实模型耐久验收

在独立的 PowerShell 会话中分别运行以下命令。使用同一个 Electron 实例持续至少 8 小时，每半小时新建临时聊天，实际通过 deepseek-v4.1-flash 执行一组双任务并行读取和一次库存查询。每次以不同随机值校验，保留进程号、分钟采样、子任务摘要、状态、执行证据和最终回复。只针对本机临时网页，不对公开网站进行重复请求。

~~~powershell
node_modules\.bin\electron.cmd scripts/test-browser-live.cjs --live --scratch --smoke --cases=parallel,job --rounds=17 --soak
node_modules\.bin\electron.cmd scripts/test-browser-live.cjs --live --scratch --smoke --cases=parallel,job --rounds=17 --soak --coding
~~~

去掉 --soak 即为集中验收。两种运行均要求每个模式 34 项通过。并行读取必须采样到两个独立任务同时运行，逐项核对不同页面的编号与各任务的证据和摘要，并核对汇总。库存查询要求一次启动、一次点击、一次服务端登记且结果一致。耐久测试还需每个进程的采样间隔不超过 90 秒、17 轮覆盖完整且最终统计通过。发生中断时保留原批次，不能跨进程累计时长。
