# 第一次接入真实模型

默认实验不联网。只有选中 `remote:<模型名>` 且进程显式授权时，模型适配器才会发请求。这里的 `remote:` 表示使用 HTTP 接口，也可指向本机推理服务。适配器本身不提供模型。已验证范围仅限自动化测试中的本机 HTTP 替身，没有向任何模型供应商发出请求。

## 先在本机做一次单步试验

使用 Node.js 24。在项目根目录运行 `node --test test/remote.test.mjs`，这一步无需模型服务或密钥。要单步试用，请先自行启动一个受信任的本地推理服务，确认它支持下方协议，并把示例端口、路径与模型名替换为该服务的实际值。使用全新的实验目录，确保只有合成数据。所有设置都只在当前进程环境生效，适配器不读取 .env 文件。

Bash 示例在子 Shell 内执行，结束后恢复环境。仅已知免费的本机服务可使用示例零价格。

```bash
(
  unset YUSHENG_API_KEY
  export YUSHENG_ENDPOINT=http://127.0.0.1:8080/v1/chat/completions
  export YUSHENG_INPUT_USD_PER_M=0 YUSHENG_OUTPUT_USD_PER_M=0
  export YUSHENG_MAX_TOKENS=512 YUSHENG_ALLOW_REMOTE=1
  node cli.mjs run --dir .lab/first --model remote:my-local-model --steps 1 --calls 2 --tokens 20000 --cost 0.5
)
```

PowerShell 示例建议在独立的临时终端运行，完成后关闭该终端。

```powershell
Remove-Item Env:YUSHENG_API_KEY -ErrorAction SilentlyContinue
$env:YUSHENG_ENDPOINT = "http://127.0.0.1:8080/v1/chat/completions"
$env:YUSHENG_INPUT_USD_PER_M = "0"
$env:YUSHENG_OUTPUT_USD_PER_M = "0"
$env:YUSHENG_MAX_TOKENS = "512"
$env:YUSHENG_ALLOW_REMOTE = "1"
node cli.mjs run --dir .lab/first --model remote:my-local-model --steps 1 --calls 2 --tokens 20000 --cost 0.5
Remove-Item Env:YUSHENG_ALLOW_REMOTE
```

检查该轮活动记录、任务选择、Token 与成本后再追加步数。恢复旧实验时继续提供原配置。若要替换单个伙伴的模型，在同一授权环境使用 `node cli.mjs switch --dir .lab/first --agent a --model remote:another-model`。切换可能让新服务看到旧的实验记忆。请勿在包含私人资料的目录执行。

## 有授权后才可连接外部服务

- 端点须为完整 HTTPS URL。仅 `127.0.0.1`、`[::1]` 和 `localhost` 允许 HTTP。禁用跳转、地址内凭据、查询参数和 URL 片段。把 `YUSHENG_API_KEY` 通过受信任的环境变量管理工具注入进程，非本机必须设置。它仅用于 Bearer 请求头。不要写进命令参数、代码、快照或版本库。
- 配置 `YUSHENG_INPUT_USD_PER_M` 和 `YUSHENG_OUTPUT_USD_PER_M`，分别填写每百万输入和输出 Token 的美元单价。真实单价需由操作者核实。确认数据处理范围、服务方留存策略、账户消费上限和试验预算后，才在临时会话启用 `YUSHENG_ALLOW_REMOTE=1`。同一进程中的模型共享端点、密钥和价格。不同价格的模型不能用同一组数字精确结算。
- 传给模型的是当前事件、检索到的本角色记忆、允许使用的自我状态和关系、交流及反思开关。伙伴原文与记忆作为用户消息中的 JSON 数据传入，系统指令固定。仅分离消息角色不能保证模型免受提示注入。不要导入真实私人记忆。适配器无发布、工具调用和命令执行接口。

## 协议和费用边界

发送兼容 Chat Completions 的非流式 POST，包含 `model`、`messages`、`temperature: 0`、`max_tokens`、`stream: false`。输出上限 `YUSHENG_MAX_TOKENS` 默认为 512，允许 1 至 65536。请求和响应正文各限 1 MiB，网络请求超时 30 秒，无自动重试。

服务必须让 `choices[0].message.content` 为一个 JSON 对象的字符串，不带 Markdown 围栏。例如任务决策可为 `{"action":"act","choice":"L","used":[]}`。如有 `finish_reason`，仅接受 `stop`。要求 `usage.prompt_tokens` 与 `usage.completion_tokens` 均为正整数。若服务需要其他字段或无法报告用量，应先修改并测试适配器，切勿默认为零消耗。

调用前按请求 UTF-8 字节数加 512 预留输入，再加最大输出。成功时按供应方报告的输入、输出分别乘单价并除以一百万。请求失败或无法解析用量时引擎保留预留额。已收到用量后，即使决策未通过引擎校验，仍按实际报告结算。失败不表示服务方未收费。聊天模板、分词、缓存、额外推理、费率分档及账户其他调用都可能使估算与账单不同。此预算无法保证供应商实际收费封顶，应另设服务端限额。零温度也无法保证跨服务或跨版本复现。记录服务版本、单价、参数、数据集和运行时间，单独报告真实试验。
