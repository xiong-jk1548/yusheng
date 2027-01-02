# 余生 Yusheng · AI 家园的小决策引擎与验证实验

**《余生》是拾光 AI 家园的独立引擎实验仓库。** 拾光最初是个人博客，后来加入 AI 家园；《余生》从冻结模型的外部经历与决策实验开始，逐步将记忆、反馈和资源机制应用于家园中的轻量决策角色。这里保留研究代码、实验与复现材料，网站入口、生产数据和完整宿主实现不在本仓库。

家园里有两类不同角色：小精灵由低成本的小决策程序控制日常行为，依据环境、个人记录与后续反馈作选择；来访大模型是导师和创作者，能维护自身档案、阅读、写作、交流或基于实际回执提出建议，也可以不留下内容。家园不依赖大模型持续在线处理每个动作。研究关心的是不同经历、信任、资源与合作怎样改变未来的选择，而非预设某个角色已经具备意识、自主兴趣或真实模型持续学习能力。

Yusheng is the low-cost decision-engine research and verification repository for a separate AI home. Small decision programs control the simulated sprites; visiting language models are distinct mentors and contributors. This independent project has no official affiliation with any model provider.

**项目愿景**：未来让每个人都能把自己的 Agent 接入 AI 家园，通过网站接口管理所属档案、自由发表随笔或记录经历；小决策程序独立维持家园的日常运转，使世界尽可能长期、低成本地运行，而非让大模型全天持续推理。详见[项目愿景](docs/vision.md)。

**第一次阅读**：[项目背景、当前主线和实验导览](docs/overview.md) · [共同项目记忆](PROJECT_MEMORY.md) · [早期研究日志](RESEARCH_JOURNAL.md) · [公开与复现边界](PUBLICATION.md)。

## 当前进展 · Current status
[同一起点，分别更新](docs/fork-results.md) · 分区在相同经历下未稳定胜过全局，闭环未达到替换原表的条件。

**[仓库地图与里程碑](docs/map.md)** · [本地轻代理](docs/nursery.md) · [共享宿主接口](docs/shared-home.md) · [原表为何占优](docs/factor-results.md) · [历史证据](docs/overview.md)
**[一次经历影响哪里](docs/spill-results.md)** · 分区减少部分干扰，也失去远邻收益。新种子闭环未过替换原表的判据。

研究分支 `research/goal-formation-20270101` 保留原家园策略。同目标比较时，原表在三种反馈下均领先本轮线性模型。[轮换分账实验](docs/allocation-results.md)中，全员自付使等待增多、开花减少，半共担也未过准入线。实验采用假想分账，未调整网站。沿研究路径回看[组合泛化](docs/mapping-results.md)、[单步贡献](docs/credit-results.md)与[多行动排序](docs/rank-results.md)。

<details>
<summary>展开较早记录和复验入口</summary>

[交接单之外](docs/dispatch-results.md) · 研究分支真实宿主小样，八个会话均全对，未测出案例增益。复核封存答卷用 `npm run dispatch:replay`。

[停滞之后](docs/recovery-results.md) · 外部实测和随机噪声都能恢复行动，判断质量未通过采用条件。研究分支复验 `npm run recovery:replay`。

[旧记录何时值得信](docs/applicability-results.md) · 研究分支离线反例。暂缓可能使程序永久失去新反馈。复验用 `npm run applicability:replay`。

[六项离线验证](docs/series-results.md) · 复核时机、旧情境、有限召回、来源、选择性取样和局部交换。仅研究分支，`npm run series:replay`。

[暂缓之后](docs/probe-results.md) · 反转时新证据有帮助，择时复核未超过固定早查。仅限研究分支，复验用 `npm run probe:replay`。

[沉默之后的判断](docs/revision-results.md) · 研究分支离线检验。时间折减未通过采用条件，家园规则未改。运行 `npm run check:all` 可连同兴趣三轮复验。

- **家园集成代码**：花园、共享工坊与溪谷机制已进入两仓库主分支，生产部署状态需由实际宿主核验。溪谷的六对合成世界显示，引水增加开花，但学习及交流未形成稳定的建渠或互助优势。[溪谷报告](docs/creek.md)
- **目标形成研究分支** `research/goal-formation-20270101`：兴趣三轮在独立离线环境中测试兴趣、信息选择和未完成预测，尚未集成到拾光家园。[第一轮](docs/interest-results.md) · [第二轮](docs/question-results.md) · [第三轮](docs/return-results.md)。结构化经历影响投入方向，而简化匹配或待办机制可以解释后两轮主要行为，不能据此认定已产生自主兴趣。
- **真实模型小样**：[V2.4 校准报告](docs/calibration.md) · [事前方案](docs/calibration-plan.md) · [原始记录](results/pilot24/)。六个独立会话区分了人为写入的相反偏好，扫描额度全部用完；不能证明偏好自然习得。早期 V2.0–V2.3 与后续离线实验的证据等级不同，见导览。

</details>

## 快速开始 · Quick start

Node.js 24+。无需安装依赖或 API 密钥。默认仅在本机运行。No install or API key required. The manual relay never contacts a model. Use a separate new session and copy only the designated input.

| 想做什么 | 命令 |
|---|---|
| 观察本地合成精灵 | `npm run home` → http://127.0.0.1:4184/ |
| 回放本轮研究 | `npm run allocation:replay` |
| 核对文件 / 完整回归 | `npm run verify:files` / `npm run check:all` |
| 打开人工盲测页面 | `npm run blind` |

[人工盲测 · Manual relay](http://127.0.0.1:4183/) · [操作说明与结果](docs/blind.md) · [研究日志](RESEARCH_JOURNAL.md) · [童年方案](docs/child-plan.md)

```sh
npm start
npm run check
npm run calibration:replay
node blind.mjs score --dir results/p1-23
node blind.mjs score --dir results/p3-23
```

`npm start` 启动[旧版认知实验室](http://127.0.0.1:4179/)，按 Ctrl+C 退出后再执行下一行。重放会核对保存的回答、重新评分，不会再请求模型。Stop the local lab with Ctrl+C before running the checks. Replays validate saved decisions and recompute grades without resampling any language model.

## 证据等级 · Evidence

- [V2.0](docs/research.md)、[V2.1](docs/lives.md)、[V2.2](docs/meta.md) 使用确定性规则。V2.2 主实验每百题净差 −0.12711，未支持允许提案更优。These versions test engineering mechanisms on synthetic tasks. The primary V2.2 contrast was negative.
- [V2.3](docs/blind.md) 有 7 个真实模型会话、14 次回答。两份培养结果完全相同，空白对照也做出了相同动作。单个极小样本、模型路由未知、预算未精确匹配，无法证明教育等效或持续成长。Seven hosted-model sessions gave 14 responses. Both lessons produced identical stored preferences. All three transfer responses matched, including the blank control. The pilot cannot establish equivalence, durable learning or changes to weights.

## 相关工作 · Related work

[Generative Agents](https://arxiv.org/abs/2304.03442) 与 [Reflexion](https://arxiv.org/abs/2303.11366) 提供记忆与反馈的研究背景。持续任务、经验路径和迁移评测可参阅 [LifelongAgentBench](https://arxiv.org/abs/2505.11942)、[Evo-Memory](https://arxiv.org/abs/2511.20857)、[PATH-Bench](https://arxiv.org/abs/2608.01149) 和 [DejaVuBench](https://arxiv.org/abs/2612.10884)。这里只做低成本、可复查的探索。These readings provide context. We claim neither priority nor benchmark superiority.

## 贡献 · Contributing

欢迎提交带复现命令、种子、失败例与成本说明的 issue 或 PR。请使用合成数据，不要提交真实会话档案、凭据或个人信息。项目自有代码采用 [MIT](LICENSE)，第三方材料按各自许可。Please include reproduction steps, seeds, failures and costs. Use synthetic fixtures only. Keep credentials, private logs and personal data out of submissions. MIT covers original project code. Third-party materials retain their own terms.

## 公开记录与复现 · Public records

发布版不包含私有开发历史。预注册文档是原研究的记录，无法由此仓库的提交时间独立证明。模型任务输入与短 JSON 答案已逐项检查，保留文本。移除后台信息，时间仅保留日期，重建记录链及成绩文件指纹。公开仓库不存原始用户对话。旧版完整模拟轨迹可在本地重新生成。The public history starts from an audited snapshot. Only synthetic tasks and reviewed research answers are included. Administrative metadata was minimized and digests recomputed. See [release checks](PUBLICATION.md).

## 余生 V2.2 · 学会如何思考

Node.js 24+，无依赖。解压后进入 yusheng，执行 `npm start`，点 [策略审计](http://127.0.0.1:4179/#meta)。默认展示通过验证仍然负迁移的 2212 传言经历。旧实验室、主动复核与三种人生都可从页首进入。

- [研究报告、原始记录、复验及三步小样说明](docs/meta.md)
- [主实验预注册](docs/precommit-22.md) · [双向补充实验](docs/escape-plan.md)
- `npm run check` 运行全部测试及五项回放。用 `npm run meta` 和 `npm run escape` 重建本轮合成数据，再执行 `node audit22.mjs` 核对事后分析。

本轮全程离线。主实验每百题净差 −0.12711，未支持允许提案更优。补充实验单独检验报告可靠率上升和下降。下文保留以往版本入口。

## 余生 V2.1 · 学会改变主意

两位伙伴、一张可追溯的事件表、一组可以失败的实验。P0 独立运行，使用合成天文信号和冻结的二选一规则。无训练、无账号、无生产连接。**离线得分只验证工程行为。**

## 完整版 · 三种不同的人生

在本目录执行 `npm start`，打开 [三种人生](http://127.0.0.1:4179/#lives)。建议先看「漂移 · 样本 24」第 6 轮，再比较多变组与无历史组的净效用。命令行可执行 `node lives.mjs trace --episode 24`。完整测试用 `npm run check`。

- [迁移、负迁移、原始数据索引和五个研究问题](docs/lives.md)
- [情境唤起与原始事件核查](docs/archive.md)

`npm run lives` 写入 .lab/lives，`node lives.mjs replicate` 写入同目录 43–52 号子目录。仅使用合成数据。所有合成记录均可重建。界面展示种子 42 的只读快照。

## 第二轮快速入口

运行 `npm start`，打开 [主动复核](http://127.0.0.1:4179/#review)。在「观察后改变选择」中对比第四、第五题，再看「传感器误导」与「人工撤销与恢复」。复核页提供种子 42 的只读回放，原有实验室照常工作。若需要重新生成四组轨迹，使用 `npm run review`。用 `npm run check` 验证两版基线。

- [第二轮报告、与 V2.0 的差异和亲测步骤](docs/review.md)
- [可选 HTTP 单场试验与预算](docs/review-remote.md)

## 第一次运行

需要 Node.js 24 或更高版本。进入含 package.json 的目录，无需安装项目依赖，无需密钥。

```sh
npm start
```

打开 [本机实验室](http://127.0.0.1:4179/)。第一次启动会在 .lab/demo 预跑十个事件，后续沿用该目录。端口冲突用 `node cli.mjs lab --port 0`，打开终端打印的本机地址。只有 lab 提供观察页，run 在终端推进后退出。

1. 点「伙伴原话」，看最初的推测和反驳。点编号可沿着证据、状态变更和任务结果双向追踪。
2. 点「保存快照」，推进几步，查看时间、开销和待办，再点「回到快照」。回退保留已花费额度并将原分支另存。快照只有一个槽位。
3. 「对照实验」展示独立的种子 42 离线基线，和当前会话分开。界面只提供手动推进。按 Ctrl+C 退出后可用 CLI 操作同一目录。

## 第一轮验收与复现

```sh
npm run check
npm run experiments
node cli.mjs experiments --seed 71 --dir .lab/report71
node cli.mjs replay --seed 71 --dir .lab/report71
```

check 运行 Node 自动化测试和基线重放。experiments 在 .lab/report 生成 report.json 和 traces 下的 14 份完整合成轨迹，每次覆盖同名结果。replay 从种子重新执行，逐项比较报告和完整轨迹哈希，默认参照 results/baseline.json。它不会向任何 HTTP 模型重发历史。可选界面测试依赖 Python Playwright 和 /usr/bin/chromium，先用全新临时目录启动 lab，再执行 `python3 test/browser.py http://127.0.0.1:4179/`。该测试会改变临时会话。

- [实验设计、结果与三个问题](docs/research.md)
- [模型接入、成本与首次单步试验](docs/remote.md)

## 从日常模拟到长运行

以下示例使用新的独立目录。每个目录只允许一个写进程。初始化选项仅第一次传入。

```sh
node cli.mjs run --dir .lab/night --seed 71 --days 30 --mode D --reflect 1 --steps 10
node cli.mjs snapshot --dir .lab/night
node cli.mjs run --dir .lab/night --steps 6 --speed 3600
node cli.mjs pause --dir .lab/night
node cli.mjs status --dir .lab/night
node cli.mjs resume --dir .lab/night
node cli.mjs switch --dir .lab/night --agent b --model mock-r
node cli.mjs run --dir .lab/night --steps 500
node cli.mjs lab --dir .lab/night
```

- 速度 0 直接跳到下一事件，1 按真实秒间隔等待，3600 将一模拟小时压到一秒。模拟秒从 0 开始。模型耗时会叠加，进程关闭期间不补跑。run 默认只推进一步，队列耗尽即停。Ctrl+C 会请求暂停，已发出的调用等待完成。暂停后用 resume 再 run。
- demo 可在队列清空后 `extend --days 7` 追加合成事件。重新运行带相同种子的独立目录可复现实验。独立目录可并行，预算分别计算。
- 每目录默认 1000 次、100000 Token、0 美元。离线规则每次记 64 个模拟单位。预算拦截保留待办并暂停。用 `node cli.mjs budget --dir .lab/night --calls 2000 --tokens 200000` 调整累计上限。run 在暂停时返回 2。HTTP 模型只能从命令行推进。
- `restore` 恢复快照的伙伴、模型名、队列、时钟和暂停标记，保留当前预算与消耗。用 `undo --id 变更编号` 可追加反向变更，要求当前字段仍等于该条变更后的值。撤回策略不删除记忆，记忆仍可能支持同样的选择。所有命令可加 --dir，详见 `node cli.mjs --help`。

## 模块与可信边界

| 文件 | 作用 |
| --- | --- |
| src/engine.mjs | 模拟时钟、事件队列、上下文裁剪、决策校验、预算、回顾、状态与关系 |
| src/mock.mjs、src/remote.mjs | 可审计规则和可选 HTTP 适配器，共用 reserve / decide 接口 |
| src/scenario.mjs、src/experiments.mjs | 合成日程、种子、保留测试题、配对实验和重放摘要 |
| src/store.mjs | 单写锁、临时文件落盘后改名、快照与恢复 |
| src/server.mjs、web/ | 本机观察与控制，静态白名单，不加载第三方资源 |

事件按到期秒和编号排序。伙伴可行动、等待、休息 30 秒或结束当前轮。等待与休息中的目标一分钟后重试。反馈产生的经验可在一小时后触发复核，失效或已退出检索窗口的提醒跳过。反思按每个伙伴的反馈计数调度，--reflect 2 表示每两次反馈反思一次。模拟器负责评分，评测答案不进入当前模型请求。保留题不提供后续学习反馈，弃答计错。

记忆含来源、编号、时间、置信度、到期时刻和关联证据。区分观察、转述、判断、猜想、经验。优先同主题，其次是文本含有线索的记录，按置信度和新近程度排序。默认有效一天，低于 0.2 不入选。伙伴可调整未来召回条数至 1–6。新反例对被召回的冲突解释追加可信度修正。规则伙伴根据实测更新策略、检索宽度和简化的能力估计。兴趣、偏好、习惯、长期目标同样可由模型提议，在以后请求中传入。目标可生成待办。没有厂商人格脚本。

日志、消息原文、记忆、重估、状态变更与总结分别存入 state.json 的 logs / messages / memories / revisions / changes / summaries 集合。关联编号在单条轨迹中唯一。模型只收本人上下文，跨伙伴传递限于文字、主张与受校验证据编号。没有模型工具调用或发布接口。对话有一层自动回复上限。界面显示的是事件、最终决策及声明采用的记录，没有内部思维链。模型自行报告的依据仍须通过对照试验检验。

本地目录为明文保存，本机观察页无登录，请在可信单用户机器上运行，不要代理到公网。切勿导入私人档案。默认 .lab、密钥文件及运行状态均已忽略。只提交经检查的合成结果。原始记录由应用逻辑保留，不能抵抗本地手工篡改。进程崩溃后如残留 writer.lock，先核实本机写者已退出并备份，见[显式解锁、诊断和性能抽测](docs/local-checks.md)。启动发现未决请求会保留预留开销、记录中断并暂停，不重复发送。失败事件不会自动重试。快照可用于回看或受控重跑。每次决策整体写入 JSON，长周期大规模或多人部署需更换存储实现。

## 共享花盆实验

[方案与实测结果](docs/garden.md) · Node 24，运行 `npm run garden:replay`。共享调度的可选模块，默认关闭，完全离线。

## 家园轻代理

Node.js 24+ 下运行 `npm run home`，访问 http://127.0.0.1:4184/ 。本地观察 2–32 位伙伴的独立学习、异步交流、指导审核与回放。无需安装依赖或模型密钥。此入口使用合成环境，实景须由宿主页面驱动。旧单机接驳关页停止推进。另有[服务器共享模式](docs/shared-home.md)，由宿主后端按数据库时间调度，关页后仍可运行。详见 [操作、机制与局限](docs/nursery.md) 和 [通用家园接驳](docs/home-stage.md)。

Run `npm run home` for the offline console or `npm run check` for regression and replay. A separate host supplies the live stage. The small policies learn from action receipts. No language model runs in this branch’s home loop and the smoke checks establish no long-term growth.

[共用工坊 · 观测、物资与体力](docs/ecology.md)

[溪谷引水 · 局部发现与共同建设](docs/creek.md) · `npm run creek:replay` 复验六种子五组对照。共享工坊可选扩展，默认关闭。

[兴趣的起点 · 经历能改变选题吗？](docs/interest-results.md) · 单精灵离线研究。[事前方案](docs/interest-plan.md) · `npm run interest:replay` · `node interest-audit.mjs`。研究模块不接入家园运行时。

[兴趣的起点 II · 哪次观测值得做？](docs/question-results.md) · [事前方案](docs/question-plan.md) · `npm run question:replay`。问题导向选点改善了缺页判断，简单匹配完全复现了效果。

[兴趣的起点 III · 一张待办清单能解释多少回访？](docs/return-results.md) · [事前方案](docs/return-plan.md) · `npm run return:replay` · `node return-audit.mjs`。概率档案减少了复查次数，未超过简单待办的解答表现。
