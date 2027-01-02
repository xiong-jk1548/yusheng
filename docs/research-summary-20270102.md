# 余生（yusheng）深入研究阶段总交付报告（2027-01-02）

- **基线提交**：`7356ad35b414af216f44ac7079f9ee0cfc3b6cde`
- **工作分支**：`research/td-advantage-20270102`（未改动 `main` 或其他分支，未修改 `src/` 或任何既有封存 `results/`）
- **当前验证状态**：已完成 **9 轮隔离实验**，`npm test` 全部通过（见第 4 节复现指令），新增文件全纯 LF 行尾，零 API Key 残留。

## 1. 结论摘要

本阶段按“先小模型、后大模型”顺序完成了 **9 轮严格隔离、事前设门控、新种子零重叠** 的对照实验，并已按观澜评审（`2235460`）完成第 9 轮严格经历识别复验：

1. **阶段一（单花盆 `garden` 小模型）**：原线性 `LO` 崩塌主因是混杂基线偏移而非“表优于线性”。引入去偏优势 `V(s)+A(s,a)` + 去 `jfree` + 拆 `help-*`（`L_adv_MC`）立即拉升 `+1.736/轮`（20/0 胜）；叠加 50% TD / 50% 去沉没成本 `G_remaining` 与访问频次衰减探索（`Adv_TDL_decay`）在全新种子上达成 **`coupled all 7.676` vs `TO 5.761`（`+1.915`，20/0 胜）**，稳态 **`8.627`** 反超固定 22% 探索物理规则 `Heur_22 (7.845)`。但“删除后段 `act:sp:late` 可降低 `safeRuin`”假设被证伪（`6.93% → 7.53%`），按门控纪律不改 `src/garden.mjs`。
2. **阶段二（耦合世界 `ecology + creek` 小模型）**：先证实延迟建渠净结算修复（`creditOnly`）首次在花园开花数上显著击败冻结组 `frozen`（`165.3` vs `155.2`，`+10.15`，`p=0.0414`），并暴露“主回合强制回复挤占生产”的新反噬（开渠腰斩至 `6.1/7.0`）。随后改为**不占生产回合的异步侧通道 `side_note`**，**首次在完整耦合世界上通过全部三项事前门控（`pass = true`）**：纯侧通道显著提升采石（`61.5` vs `53.9`，`+7.60`，`p=0.0192`）、开渠（`26.1` vs `23.3`）、渠水实耗（`79.5` vs `69.0`）；相对原版 `silent` 开渠 `26.1` vs `16.6`（20/0 胜）、渠水实耗 `79.5` vs `55.5`（17/3 胜）、他人用水 `43.3` vs `31.7`（15/4 胜）；断流负对照验证强因果性（开渠 `+13.00`，20/0 胜）。诚实副作用为局部采集拥挤导致 `empty` 上升（`26.7 → 36.3`）。
3. **阶段三（本地大模型 `buddy:deepseek-v4.1-flash` 标定、迁移、自提炼与经历识别复验）**：完成难度标定（`llm-cal 8.3%` → `llm-cal2 scratchpad 41.7%`）后，`llm-transfer` 证伪“直接塞原始错题故事”（`archive 14/32` vs `neutral 14/32`, `p=1.0`；手工 `rules 22/32`, `p=0.0386`）。第 8 轮 `llm-distill` 单次自提炼（`K=1`, `1,241 B`）拿到 `21/32`（`p=0.0215` vs `neutral 13/32`），但经观澜评审（`2235460`）指出批次内种子复用（16/24, 21/32, 21/32）、`saboteur` 正常极性先验与缺失 `B/D` 对照后，第 9 轮 `llm-expid`（`36/36` 唯一种子、无先验严格交集、双情境 `24 in + 12 shift`、`K=3` 独立副本、`<950` 字符上限）测得 `A=16/36 (44.4%)`、`B=14/36 (38.9%)`、`C=17/36 (47.2%)`、`D=12/36 (33.3%)`；**核心 `C_vs_B = +3`（95% CI `[-15.1%, +31.7%]`, `p=0.6291`，区组 `[+4, -3, +2]`），事前门控 `verdict = "no_clear_gain"`——单次 `K=1` 提炼收益未在多副本严格复验中稳定重现，经历净增量仍属证据不足（不得宣称等价）。**

## 2. 九轮隔离实验全局总览

| 轮次 | 实验目录 | 种子 / 规模 | 关键对照结果 | 事前门控 | 报告 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| 1 | `research/td/` | `9601..9620`（660 世界 × 600 轮，11 臂） | `L_adv_MC - LO = +1.736`（20/0）；`T_TD - TO = -1.157`；`Adv_TDL - TO = +0.497`；`Adv_TD_decay - TO = +0.767` | `pass = false` | [td-results.md](td-results.md) |
| 2 | `research/td2/` | `9701..9720`（480 世界 × 600 轮，8 臂） | `Adv_TDL_decay`：`coupled all 7.676` vs `TO 5.761`（`+1.915`, 20/0）；`steady 8.627` vs `Heur_22 7.845`；`safeRuinDrop` 被证伪 | `pass = false` | [td2-results.md](td2-results.md) |
| 3 | `research/creek-td/` | `9801..9820`（140 耦合世界 × 4,800 拍，7 臂） | `creditOnly - frozen: blooms +10.15`（15/5, `p=0.0414`）；`socialFix` 过期率 `70.1% → 0.0%` 但开渠腰斩至 `6.1/7.0` | `pass = false` | [creek-td-results.md](creek-td-results.md) |
| 4 | `research/creek-side/` | `9901..9920`（100 耦合世界 × 4,800 拍，5 臂） | `side_note` vs `silent_credit`: 采石 `+7.60`（15/4）；vs `silent`: 开渠 `26.1/16.6`（20/0）、渠水 `+24.00`；vs `dry`: `+13.00`（20/0） | **`pass = true`** | [creek-side-results.md](creek-side-results.md) |
| 5 | `research/llm-cal/` | 24 题（4 类 × 6，`direct_json`，并发 1） | `valid 24/24`，但 `exact 2/24 (8.3%)` 跌穿地板，`saboteur` 预测 `0/24` | `calibrated = false` | [llm-cal-results.md](llm-cal-results.md) |
| 6 | `research/llm-cal2/` | 同 24 题（48 次请求，并发 3） | `scratchpad 10/24 (41.7%, p=0.0215)` 通过标定；`precomputed 12/24 (50.0%)` 极性 `12/12` 但 `saboteur/ambiguous` 均 `0/6` | **`scratchpad calibrated = true`** | [llm-cal2-results.md](llm-cal2-results.md) |
| 7 | `research/llm-transfer/` | `20001+`（32 题 × 3 臂 = 96 请求，并发 2） | `neutral 14/32`、`archive 14/32`（`p=1.0`）、**`rules 22/32 (68.8%, p=0.0386)`** | `verdict = "no_transfer_gain"` | [llm-transfer-results.md](llm-transfer-results.md) |
| 8 | `research/llm-distill/` | `30001+`（`K=1` 提炼 + 32 题 × 3 臂 = 96 请求，并发 2；注：21/32 唯一种子） | `neutral 13/32`、`distilled 21/32 (p=0.0215)`、`rules 18/32` | `verdict = "self_distill_validated"`（待第 9 轮复验修正） | [llm-distill-results.md](llm-distill-results.md) |
| 9 | `research/llm-expid/` | `40001+`（`36/36` 唯一种子，双情境，`K=3` × 9 提炼 + 144 请求，并发 2） | `A=16/36`、`B=14/36`、`C=17/36`、`D=12/36`；`C_vs_B=+3`（CI `[-15.1%, +31.7%]`, `p=0.6291`） | **`verdict = "no_clear_gain"`** | [llm-expid-results.md](llm-expid-results.md) |

## 3. 核心科学发现与证伪记录

### 3.1 已被强证据支持的规律
- **单步自举在多人非平稳共享环境易滞后，混合去沉没成本剩余回报更稳**：`td` 与 `td2` 交叉复现了 `Adv_TDL_decay` 相比 `TO` 与纯 `Adv_TD_decay` 的压倒性优势（`20/0` 胜）。
- **多 Agent 通信增益取决于“是否挤占生产回合”**：主回合强制回复造成“开会过多综合征”，改为异步侧通道并严守私有信息隔离后，通信从净负变成全门控净正。
- **单次（`K=1`）自提炼结果易受抽样方差影响，严格多副本下经历净增量尚未获证实**：`llm-expid` 补齐 `B_rule_only` 与 `D_irrelevant_exp`、去除了批次内种子复用和 `saboteur` 正常极性先验后，`C_vs_B` 为 `+3`（95% CI `[-15.1%, +31.7%]`, `p=0.6291`，区组 `[+4, -3, +2]`），不得宣称“经验已稳定生效”，也不得宣称“经验与无经历等价”。

### 3.2 已被证伪或主动放弃的假设
- 纯 1-step Expected SARSA（`T_TD` / `Adv_TD`）直接替换 `src/garden.mjs`；
- 移除 `step >= 4` 后段 `act:sp:late` 以降低 `safeRuin`（实测反而升高）；
- 主回合强制回复 + 延长超时 + 回执奖励的社交修复（挤占采石与建渠）；
- 无草稿单行直出 JSON 作为零思考 token 模型的基线载体；
- 把原始错题故事直接塞入上下文就能产生超越等预算静态规程的跨会话迁移增益。

## 4. 关键证据边界与复现指令

- **已实际验证**：全部 9 轮沙箱代码均含逐字节 `verify` 回放与对应单测；`td`/`creek-td`/`creek-side` 均与原生 `src/garden.mjs` / `results/creek.json` 默认种子逐拍或逐字段 100% 一致；大模型实验均严格记录真实 HTTP 200 回执与 `usage` 且零密钥落盘。
- **未验证/遗留问题**：
  - `creek-side` 的局部采集拥挤（`empty 26.7 → 36.3`）与跨模块体力机会成本尚待配额化或隔离消融；
  - 大模型各轮 `saboteur` 在无手工数值规程下持续接近 `0`（第 9 轮严格可识别 `9` 题四臂均为 `0/9`），复杂多角色毁花计数仍触及零思考 token Flash 模型的单轮推理上限；
  - 需在**更大样本（`N >= 100`）、更高规程上限（`~1,300 B`）或原生 reasoning/开权重小模型（如 Colab 路线）**上重新检验 `C - B`。

常用离线复验命令（在仓库根目录执行，均不触碰联网或生产源码）：

```powershell
node research/td/run.mjs verify; node research/td/score.mjs verify
node research/td2/run.mjs verify; node research/td2/score.mjs verify
node research/creek-td/run.mjs verify; node research/creek-td/score.mjs verify
node research/creek-side/run.mjs verify; node research/creek-side/score.mjs verify
node research/llm-cal/generate.mjs verify; node research/llm-cal/score.mjs verify
node research/llm-cal2/prompts.mjs verify; node research/llm-cal2/score.mjs verify
node research/llm-transfer/generate.mjs verify; node research/llm-transfer/score.mjs verify
node research/llm-distill/generate.mjs verify; node research/llm-distill/score.mjs verify
node research/llm-expid/generate.mjs verify; node research/llm-expid/score.mjs verify
npm test
```
