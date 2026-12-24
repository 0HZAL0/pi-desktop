# Computer Use 安装包实测

版本 0.1.1。测试脚本在独立数据目录中校验签名、安装并显式启用，重建管理器并按次校验插件文件。通过 Pi RPC 调用安装目录中的执行进程。任务使用专用资料，结束后停用并卸载。

采用[初筛公开题](computer-use-comparison.md)中的全部 20 题，每个模型各跑一轮。自主完成 59/60，未测 0 次。此处每组只有四次，用于核对打包前后行为，独立于[完整冻结复测](computer-use-revision.md)的 300 次。

## 实测分组

耗时含校验、启动和回收。请求、工具、Token 和截图按每次平均，截图按执行路径估算，含画布本地验收。缺可核对的单价，未换算费用。

| 模型 | 分组 | 自主完成 | 接管 | P50 秒 | P95 秒 | 模型请求 | 工具 | Token | 截图 |
|---|---|---|---|---|---|---|---|---|---|
| gpt-6.2-sol | 普通网页 | 4/4 | 0 | 10.23 | 13.72 | 2.3 | 1.3 | 1973.3 | 0.0 |
| gpt-6.2-sol | 复杂网页 | 4/4 | 0 | 9.79 | 20.02 | 2.8 | 1.8 | 2390.3 | 0.0 |
| gpt-6.2-sol | Windows | 4/4 | 0 | 12.39 | 24.19 | 3.3 | 2.3 | 1694.0 | 0.0 |
| gpt-6.2-sol | 自绘 | 4/4 | 0 | 17.59 | 21.02 | 4.3 | 3.3 | 2977.3 | 2.0 |
| gpt-6.2-sol | 跨应用 | 3/4 | 0 | 20.19 | 38.98 | 3.8 | 3.0 | 6355.8 | 0.0 |
| deepseek-v4.1-flash-1214 | 普通网页 | 4/4 | 0 | 4.32 | 5.38 | 2.3 | 1.3 | 2767.0 | 0.0 |
| deepseek-v4.1-flash-1214 | 复杂网页 | 4/4 | 0 | 4.52 | 12.02 | 3.0 | 2.3 | 4039.0 | 0.0 |
| deepseek-v4.1-flash-1214 | Windows | 4/4 | 0 | 6.48 | 9.99 | 3.5 | 2.5 | 3185.0 | 0.0 |
| deepseek-v4.1-flash-1214 | 自绘 | 4/4 | 0 | 8.39 | 8.84 | 5.0 | 4.0 | 6446.8 | 2.0 |
| deepseek-v4.1-flash-1214 | 跨应用 | 4/4 | 0 | 9.26 | 12.87 | 5.0 | 4.3 | 10234.8 | 0.0 |
| gemini-4-helium | 普通网页 | 4/4 | 0 | 25.49 | 54.51 | 2.3 | 1.3 | 2108.3 | 0.0 |
| gemini-4-helium | 复杂网页 | 4/4 | 0 | 24.82 | 59.12 | 2.8 | 1.8 | 2631.8 | 0.0 |
| gemini-4-helium | Windows | 4/4 | 0 | 44.83 | 55.81 | 3.5 | 2.5 | 1837.0 | 0.0 |
| gemini-4-helium | 自绘 | 4/4 | 0 | 51.16 | 66.22 | 4.3 | 3.3 | 3154.8 | 2.0 |
| gemini-4-helium | 跨应用 | 4/4 | 0 | 52.34 | 67.85 | 4.8 | 3.8 | 8139.0 | 0.0 |

## 动作与失败记录

核对到 38 个填写或绘图动作。工具拒绝 2 次，其中操作请求 0 次。已记录的调用中没有范围外操作、重复写入或缺少目标观察的成功项。

- gpt-6.2-sol，doccell，page.goto: net::ERR_CONNECTION_CLOSED at https://playwright.dev/docs/intro，0 个成功动作
- deepseek-v4.1-flash-1214，tabs，被拒绝的请求 other/observe/execution，最终通过
- deepseek-v4.1-flash-1214，excel，被拒绝的请求 excel/observe/execution，最终通过

## 可复查信息

- 题目编号为 release、form、docs、price、frame、dynamic、compare、tabs、editor、cell、notepad、electron、rectangle、ellipse、diamond、arrow、transfer、excel、booknote、doccell
- 批次 4b4a347b-7722-4ca1-b5e7-132c680e93bf
- 包 SHA-256 为 a70f2bf8b98f82b219c1a3ee88358fba9ebf33be19e062bbaf23ef329953ace0
- 运行开始时的源码指纹为 f9221bed8da3447735ec90fa8bf7500a37c22fb8e7e525b9a39a92f13f605510
- 使用本机保留的记录和包运行 `node scripts/cu-installed-report.mjs 4b4a347b-7722-4ca1-b5e7-132c680e93bf`。
