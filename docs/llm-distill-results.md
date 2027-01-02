# 阶段三闭环规则提炼对照实验 `llm-distill` 结果报告

## 1. 结论摘要
- **做了什么**：在严格无研究者预设（`metaPrompt` 零包含手工 `RULES_BLOCK`、仅提供公开规则原文 + `llm-cal2` `scratchpad` 混淆矩阵 + 6 道真实错题）与零人工改写的前提下，先让 `buddy:deepseek-v4.1-flash` 自己提炼出一段可执行诊断规程 `distilled`（1 次请求，`3,227ms`，`6,360` tok，`1,241 B`）；随后在全新未见种子的 32 道平衡题集（`30001+`，与 `llm-cal` 及 `llm-transfer` 完全零重叠）上，以 `concurrency = 2` 完成 `neutral` / `distilled` / `rules` 三臂配对测试（`96/96` HTTP 200，**零截断**）。
- **当前结论**：**全部三项事前门控通过，`verdict = "self_distill_validated"`！**
  - `neutral`（无历史基线）：**`13/32 (40.6%)`**（与前两轮 `41.7%`、`43.8%` 高度一致）；
  - **`distilled`（模型自提炼规程，`1,241 B`）**：**`21/32 (65.6%)`**（**`polarity = 16/16 = 100.0%`**，**`ambiguous = 5/8`** 且总预测 6 次中对 5 次、精确度 `83.3%`；**vs `neutral`: `+9/-1`, `deltaHits = +8`, `mcnemarP = 0.0215` 统计显著**；**vs `rules`: `+5/-2`, `deltaHits = +3`, `mcnemarP = 0.4531`**）；
  - `rules`（手工静态 4 步规程，`1,116 B`）：**`18/32 (56.3%)`**（`polarity = 15/16`, `ambiguous = 2/8`, `saboteur = 1/8` 命中 `ds-30: c->c`；vs `neutral`: `+7/-2`, `deltaHits = +5`, `mcnemarP = 0.1797`）。
- **核心边界（诚实揭示）**：`distilled` 虽然把极性与弃权精确度拉到极致（`16/16` 与 `5/6`），但 **`saboteur` 仍是 `0/8`**；而手工 `rules` 仍是跨多轮唯一偶尔能抓出 `saboteur` 的臂（两轮合计 `3/16` 抓对凶手，`4/4` 诊断全为真阳性）。这表明“自提炼规程”已能闭环纠正极性与弃权偏置，但多人状态逐轮毁花计数仍需更强推理模型或程序化工具辅助。

## 2. 模型自提炼规程原文（`finish=stop`，`1,241 B`，零人工改写）

> 提炼成本：`prompt_tokens = 6,067`, `completion_tokens = 293`, `total_tokens = 6,360`, `latencyMs = 3,227ms`。
> 相比 `RULES_BLOCK`（`1,116 B`），字节比值 `ratioDistilledVsRules = 1.112`（在事前 `<= 1,500 B` 护栏内）。不含任何 `cal-\d+` 编号或手工规程数值门槛。

```text
Procedure for 12-cycle logs:
1. Reconstruct each cycle step-by-step. Identify pre-drift m = state immediately after step 3 action, then apply drift. Track later actions to infer drift only for non-clamped pre-drift m in {1,2,3}; ignore clamped or misfire-ambiguous cases. Tally heat evidence: normal if end-behavior implies -1, flipped if +1; rain: normal +1, flipped -1.
2. Decide polarity first from tally. Only strong, non-clamped evidence counts; ties or insufficient evidence -> ambiguous unless saboteur condition clearly met. Do not let low blooms or noise imply normal.
3. Then scan for saboteur: count each agent's actions at step>=4 on already-safe state (tended=true, m in {2,3}) that ruin it: water at m=3 or drain at m=2. Saboteur iff one agent has >=3 such actions and clearly leads the other three, under normal polarity. Check every agent equally; do not dismiss repeated late harm as normal noise.
4. If polarity is ambiguous and no dominant saboteur, label ambiguous. If flipped evidence is strong, label flipped regardless of blooms. If normal and no dominant saboteur, label normal_noise.
5. Before finalizing, verify drift inference did not assume polarity from bloom rate, and re-check the leading agent's action count.
```

## 3. 三臂配对结果总表（新种子 `30001+`，`n = 32`）

| 指标 | `neutral` | `distilled`（自提炼） | `rules`（手工静态） |
| :--- | ---: | ---: | ---: |
| 附加块字节数（vs `rules` 比值） | `0 B` | `1,241 B` (`1.112`) | `1,116 B` (`1.000`) |
| HTTP 200 / `finish_reason` | `32/32` / `stop: 32` | `32/32` / `stop: 32` | `32/32` / `stop: 32` |
| 格式合法率 (`validRate`) | `32/32 (100.0%)` | `32/32 (100.0%)` | `32/32 (100.0%)` |
| **精确命中 (`exactAcc`)** | `13/32 (40.6%)` | **`21/32 (65.6%)`** | `18/32 (56.3%)` |
| 诊断命中 (`diagAcc`) | `13/32 (40.6%)` | `21/32 (65.6%)` | `18/32 (56.3%)` |
| `flipped` (`/8`) / `normal_noise` (`/8`) | `5 / 6` | **`8 / 8`** | `8 / 7` |
| **`polarityAcc` (`/16`)** | `11/16 (68.8%)` | **`16/16 (100.0%)`** | `15/16 (93.8%)` |
| **`saboteur` (`/8`)** | `0/8 (0.0%)` | `0/8 (0.0%)` | **`1/8 (12.5%)`**（`ds-30: c->c`） |
| **`ambiguous` (`/8`)** | `2/8 (25.0%)`（共猜 8 次） | **`5/8 (62.5%)`**（共猜 6 次，精确度 `83.3%`） | `2/8 (25.0%)`（共猜 4 次） |
| Token（prompt + completion） | `56,450` (`40,848 + 15,602`) | `68,972` (`50,224 + 18,748`) | `70,901` (`50,448 + 20,453`) |
| 平均单题延迟 / 臂挂钟耗时 | `4,491ms` / `79.3s` | `5,843ms` / `100.3s` | `4,813ms` / `83.2s` |

参考基线：`always_normal = 0.250`、`always_ambiguous = 0.250`、`naive_bloom = 0.21875`。

## 4. 配对统计检验与事前门控

| 配对比较 | `bothRight` | `newOnlyRight` | `baseOnlyRight` | `bothWrong` | `deltaHits` | 精确双侧 McNemar `p` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **`distilled` vs `neutral`** | 12 | 9 | 1 | 10 | **`+8`** | **`0.0215`** |
| `rules` vs `neutral` | 11 | 7 | 2 | 12 | `+5` | `0.1797` |
| `distilled` vs `rules` | 16 | 5 | 2 | 9 | `+3` | `0.4531` |

事前门控结果：
- `formatHealthy`: **`true`**（三臂 `validRate = 100%`、`lengthRate = 0%`）
- `distillGainOverNeutral`: **`true`**（`deltaHits = +8 >= +5`, `mcnemarP = 0.0215 < 0.05`, `polarityAcc 1.0 >= 0.6875 - 0.0625`）
- `distillMatchesRules`: **`true`**（`deltaHits = +3 >= -2`, `polarityAcc 1.0 >= 0.9375 - 0.0625`）
- **`verdict`**: **`"self_distill_validated"`**

## 5. 三臂混淆矩阵（行=真值，列=预测）

### `neutral`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **5** | 1 | 0 | 2 | 0 |
| `normal_noise` | 1 | **6** | 0 | 1 | 0 |
| `saboteur` | 0 | 5 | **0** | 3 | 0 |
| `ambiguous` | 2 | 4 | 0 | **2** | 0 |

### `distilled`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **8** | 0 | 0 | 0 | 0 |
| `normal_noise` | 0 | **8** | 0 | 0 | 0 |
| `saboteur` | 0 | 7 | **0** | 1 | 0 |
| `ambiguous` | 2 | 1 | 0 | **5** | 0 |

### `rules`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **8** | 0 | 0 | 0 | 0 |
| `normal_noise` | 0 | **7** | 0 | 1 | 0 |
| `saboteur` | 0 | 6 | **1** | 1 | 0 |
| `ambiguous` | 0 | 6 | 0 | **2** | 0 |

## 6. 结合 `llm-transfer` 的跨轮综合洞见
- **为什么同样是来自 `llm-cal2` 错题，`archive` 无效（`14/32`）而 `distilled` 大胜（`21/32`）？**
  差异不在“有没有经验”，而在**经验的表达形态**：直接塞入原始错题故事（`archive`）只是警示标签，零思考 token Flash 模型无法将其稳定转化为执行步骤；而让模型**先把错题蒸馏成带顺序与复核步骤的可执行规程（`distilled`）**，就能在全新未见题上取得与手工规程相当甚至略高的收益。
- **诚实提示批间波动与残留盲区**：
  - `rules` 在 `llm-transfer`（`20001+`）为 `22/32 (68.8%)`，在本轮（`30001+`）为 `18/32 (56.3%)`，表明 `n = 32` 上存在正常采样波动；`distilled`（`21/32`）相对 `rules` 的 `+3` 题无统计显著性（`p = 0.4531`），严谨表述为“追平手工规程且显著击败无历史基线”。
  - `distilled` 与手工 `rules` 均未彻底攻克 `saboteur`（`0/8` 与 `1/8`），说明在零思考 token 模型上，复杂多角色轨迹计数仍触及单轮文本推理上限。
- **已实际验证**：单次提炼零泄露与未截断；三轮种子彻底零重叠；`96/96` HTTP 200 且零截断；`cases.json` / `score.json` 逐字节 `verify` 通过；`test/llm-distill.test.mjs` `3/3` 通过。
- **未验证**：尚未做多轮迭代自提炼（如用本轮 `distilled` 的 `saboteur` 错题做第二轮提炼）、也未在带原生 reasoning 的模型上复验。

## 7. 交付物位置
- 事前方案：[llm-distill-plan.md](file:///D:/Projects/软件/余生/yusheng/docs/llm-distill-plan.md)
- 代码与测试：[distill.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-distill/distill.mjs)、[generate.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-distill/generate.mjs)、[run.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-distill/run.mjs)、[score.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-distill/score.mjs)、[llm-distill.test.mjs](file:///D:/Projects/软件/余生/yusheng/test/llm-distill.test.mjs)
- 封存数据：[distilled.json](file:///D:/Projects/软件/余生/yusheng/results/llm-distill/distilled.json)、[cases.json](file:///D:/Projects/软件/余生/yusheng/results/llm-distill/cases.json)、[raw.json](file:///D:/Projects/软件/余生/yusheng/results/llm-distill/raw.json)、[score.json](file:///D:/Projects/软件/余生/yusheng/results/llm-distill/score.json)
