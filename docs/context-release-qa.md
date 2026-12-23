# E 批次交接摘要与发布准备

本阶段把 D 的续接方案接入自动压缩设置中的“任务中自动续接（试用）”。默认关闭，按运行开始时的设置决定本轮行为。开发版仍可用环境变量启用，打包版忽略环境变量。开启可能多发摘要请求，保留旧会话和已有回读能力。开关不绕过自动压缩总开关、工具权限和自动任务限制。

## 变更及验证

- T01–T05、T07、T12–T16 继续使用 [预算](context-budget-qa.md)、[工具](context-tools-qa.md)和[续接](context-continuity-qa.md)专项。发送前与任务中都检查实际工作窗口，界面列出输出预留和估算可输入量。
- T06、T10 沿用会话写入锁、运行池与队列日志。后台未确认的整理延迟处理，硬拦截原因随会话返回。队列变化、取消和运行切换使候选失效。现有运行池、自动工作流、便携权限单测及 RPC 故障模拟分开计。没有做实体 U 盘拔出或操作系统断电实验。
- T08 摘要在进入传输适配器时按操作 ID 建立未提交记录，用量缺失记未知。收到用量后更新，读到持久化检查点时转为成功。重复导入及复制分支不重复累计。每个恢复操作最多尝试一次网络请求。真实服务账单仍以供应商为准。
- T09 校验编辑、切点和状态引用的祖先关系。含已识别附件的会话选择不导出附件时，移除派生摘要、状态和上下文编辑，重连幸存的分支。助手答复和工具原文曾引用的内容不做自动脱敏。写入中断按不同追加边界模拟，损坏 JSONL 停止写入，缺失的附加状态从原始消息重建。
- T11 四种 SDK 适配器均在实际序列化钩子检查普通、摘要和带工具组的请求及输出上限。只有 OpenAI Chat 进行了桌面 HTTP 回环，不代表其他协议的在线验收。
- T17 桌面回环使用仓内固定补丁。6 次用户请求、7 次真实写入，E 版本自然触发 8 次摘要。逐阶段校验落盘文件。第三阶段保留 480 和 refund-audit.tsv，第四至六阶段用 320 和 refund-final.tsv，第六阶段按开关另写城市汇总。最终 11 个公开、41 个隐藏和 100 组追加输入通过。坏行返回 23 且无部分输出。固定补丁验证执行和交接，不能视为模型编程成绩。
- T18 空载对照在 96 MiB 下读完 90,000 条，保留所有行的故障版读到 69,120 条后返回 23。按票号保留胜出记录的版本读完且输出两份正确文件。缺少结束标志和夹带工具的摘要均不提交。

## 复测

~~~powershell
node --test desktop/context-recovery.test.cjs desktop/context-protocol.test.cjs
$env:PI_REPLAY_PHASES='1'
try {
  & .\node_modules\.bin\electron.cmd .\scripts\test-context-continuity-ui.cjs --smoke --disable-renderer-backgrounding --disable-background-timer-throttling
} finally { Remove-Item Env:PI_REPLAY_PHASES -ErrorAction SilentlyContinue }
node scripts/context-coding/verify-replay.mjs dist/context-replay
~~~

下一步 F 以可定位的事件增强交接。发布前仍需实际供应商、便携介质和多窗口长期运行验证。
