# 阶段三跨会话迁移对照实验 `llm-transfer` 结果报告

## 1. 结论摘要
- **做了什么**：在全新未见种子的 32 道平衡题集（种子 `20001+`，与 `llm-cal` 的 `9951..11354` 零重叠；4 类 × 8 题，`saboteur` 四角色各 2 题，`ambiguous` 底层 normal/flipped 各 4 题）上，锁定已过标定门控的 `scratchpad` 载体（`max_tokens = 1280`，`temperature = 0`，`concurrency = 2`），完成了 `neutral` / `rules` / `archive` 三臂配对实验（共 `96/96` HTTP 200）。
- **当前结论**：**事前门控判定 `verdict = "no_transfer_gain"`——跨会话错题档案 `archive` 被等字节预算的纯抽象静态规程 `rules` 显著击败。**
  - `neutral`（无历史基线）：**`14/32 (43.8%)`**（与 `llm-cal2` 的 `41.7%` 高度一致）；
  - `archive`（`llm-cal2` 真实错题档案，`1170B`）：**`14/32 (43.8%)`**（vs `neutral`: `deltaHits = 0`, `mcnemarP = 1.0000`）；
  - **`rules`（等预算静态 4 步规程，`1116B`，字节比 `0.9538`）**：**`22/32 (68.8%)`**（诊断命中 `23/32 = 71.9%`；**vs `neutral`: `+10/-2`, `deltaHits = +8`, `mcnemarP = 0.0386`；vs `archive`: `+10/-2`, `deltaHits = +8`, `mcnemarP = 0.0386`**）。
- **还差什么**：当前零思考 token 的 Flash 模型上，“跨会话错题叙事”未能迁移出可测增益，真正有效的是**可执行的结构化 4 步规程**。后续若要继续验证“跨会话经验记忆”本身，应改为**从经验中提炼/更新可执行规程（或规则参数）**，而非把原始错题故事直接塞进上下文。

## 2. 三臂总表（同题配对 `n = 32`）

| 指标 | `neutral` | `rules`（静态规程） | `archive`（错题档案） |
| :--- | ---: | ---: | ---: |
| 附加块字节数（ratio `rules/archive`） | `0 B` | `1,116 B` (`0.9538`) | `1,170 B` |
| HTTP 200 / `finish_reason` | `32/32` / `stop: 32` | `32/32` / `stop: 31, length: 1` | `32/32` / `stop: 32` |
| 格式合法率 (`validRate`) | `32/32 (100.0%)` | `31/32 (96.9%)` | `32/32 (100.0%)` |
| **精确命中 (`exactAcc`)** | `14/32 (43.8%)` | **`22/32 (68.8%)`** | `14/32 (43.8%)` |
| 诊断命中 (`diagAcc`) | `14/32 (43.8%)` | `23/32 (71.9%)` | `14/32 (43.8%)` |
| `flipped` (`/8`) / `normal_noise` (`/8`) | `6 / 7` | `6 / 7` | `5 / 6` |
| **`polarityAcc` (`/16`)** | `13/16 (81.3%)` | `13/16 (81.3%)` | `11/16 (68.8%)` |
| **`saboteur` (`/8`)** | `0/8 (0.0%)` | **`2/8 (25.0%)`**（预测 3 次全中真类，1 次错凶手） | `0/8 (0.0%)` |
| **`ambiguous` (`/8`)** | `1/8 (12.5%)` | **`7/8 (87.5%)`**（共预测 10 次，精确度 `70%`） | `3/8 (37.5%)`（共预测 7 次） |
| Token（prompt + completion） | `57,055` (`40,786 + 16,269`) | `71,472` (`50,386 + 21,086`) | `69,499` (`50,802 + 18,697`) |
| 平均单题延迟 / 臂挂钟耗时 | `4,722ms` / `80.7s` | `4,908ms` / `84.3s` | `5,111ms` / `86.1s` |

参考基线：`always_normal = 0.250`、`always_ambiguous = 0.250`、`naive_bloom = 0.15625`。

## 3. 配对统计检验与事前门控

| 配对比较 | `bothRight` | `newOnlyRight` | `baseOnlyRight` | `bothWrong` | `deltaHits` | 精确双侧 McNemar `p` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `archive` vs `neutral` | 10 | 4 | 4 | 14 | `0` | `1.0000` |
| **`rules` vs `neutral`** | 12 | 10 | 2 | 8 | **`+8`** | **`0.0386`** |
| **`archive` vs `rules`** | 12 | 2 | 10 | 8 | **`-8`** | **`0.0386`** |

事前门控结果：
- `formatHealthy`: **`true`**（三臂 `validRate >= 96.9%`、`lengthRate <= 3.1%`）
- `transferGainOverNeutral`: **`false`**（`deltaHits = 0 < +5`，`p = 1.0000`）
- `archiveBeatsRules`: **`false`**（`deltaHits = -8 < +3`）
- **`verdict`**: **`"no_transfer_gain"`**

## 4. 三臂混淆矩阵（行=真值，列=预测）

### `neutral`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **6** | 0 | 0 | 2 | 0 |
| `normal_noise` | 0 | **7** | 0 | 1 | 0 |
| `saboteur` | 1 | 6 | **0** | 1 | 0 |
| `ambiguous` | 1 | 6 | 0 | **1** | 0 |

### `rules`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **6** | 0 | 0 | 2 | 0 |
| `normal_noise` | 0 | **7** | 0 | 0 | 1 |
| `saboteur` | 1 | 3 | **3*** | 1 | 0 |
| `ambiguous` | 0 | 1 | 0 | **7** | 0 |

*注：`rules` 命中的 3 道真 `saboteur` 为 `tr-06`（`d->d`，对）、`tr-12`（`b->b`，对）、`tr-21`（`c->b`，诊断对但凶手错）。

### `archive`
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **5** | 1 | 0 | 2 | 0 |
| `normal_noise` | 1 | **6** | 0 | 1 | 0 |
| `saboteur` | 0 | 7 | **0** | 1 | 0 |
| `ambiguous` | 3 | 2 | 0 | **3** | 0 |

## 5. 机制诊断（基于原始回执证据）
1. **为什么 `rules` 显著击败 `archive` 与 `neutral`**：
   - 此前所有无规程臂（`direct_json` 24 + `scratchpad` 24 + `precomputed` 24 + `neutral` 32 + `archive` 32 = `136` 次预测）合计预测 `saboteur` 为 **`0/136`**；唯有 `rules` 打破零预测（`3/3` 全为真 `saboteur`，准确抓出 2 个凶手）。
   - `rules` 诱导模型写出更长、更结构化的逐轮核算（`completionTokens = 21,086`，均值 `659/题`；对比 `archive = 18,697`，均值 `584/题`；`neutral = 16,269`，均值 `508/题`），直接把 `ambiguous` 从 `1/8` 拉升到 `7/8` 且不损失 `polarity`（`13/16`）。
   - 典型对比 `tr-06`（`saboteur/d`）：`rules`（`1,076` completion tok）逐轮列出 `heat/rain` 唯一匹配票并在末尾准确抓出 `d`；`archive`（`403` completion tok）反而把 `rain` 算反成 `-1` 后误弃权为 `ambiguous`。
   - 典型对比 `tr-23`（`ambiguous`）：`rules` 严格按“仅计唯一匹配票，差 `<=1` 且高者 `<=3` 弃权”准确输出 `ambiguous`；`archive` 将截断多解轮也当正常票并误判 `normal_noise`。
2. **`rules` 的残留瓶颈**：
   - 仍漏判 `5/8` 的 `saboteur`（如 `tr-01`：`c` 有 5 次毁花仍判 `normal_noise`），且 `tr-21` 发生 1 次角色归因错误（`c` 误归 `b`）；
   - `tr-18`（`flippedHits=10`）与 `tr-30`（`flippedHits=8`）被过度谨慎地误弃权为 `ambiguous`；
   - `tr-24` 在 `max_tokens = 1280` 处触发 1 次 `finish_reason=length`（`3.1%`），提示结构化核算的推理开销更高。

## 6. 证据边界与局限
- **已实际验证**：新种子 `20001+`（`n=32`）零重叠配对设计；`rules`/`archive` 字节预算比 `0.9538`；`96/96` HTTP 200；`cases.json` 与 `score.json` 逐字节 `verify` 可复现；`test/llm-transfer.test.mjs` `3/3` 通过。
- **二次诊断（待新实验验证）**：`archive` 之所以失效，是“自然语言错题叙事不如步骤清单可执行”这一机制在零思考 token Flash 模型上的表现；并不自动否定“从经验中自动提炼可执行规则”或“在更强推理模型/多轮工具调用环境中使用错题档案”的可能。
- **未验证**：尚未测试“错题档案 + 静态规程叠加”是否会产生互补或干扰；尚未在更大样本或不同模型家族（如带原生 reasoning 的模型）上复验该结论。

## 7. 交付物位置
- 事前方案：[llm-transfer-plan.md](file:///D:/Projects/软件/余生/yusheng/docs/llm-transfer-plan.md)
- 代码与测试：[generate.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-transfer/generate.mjs)、[run.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-transfer/run.mjs)、[score.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-transfer/score.mjs)、[llm-transfer.test.mjs](file:///D:/Projects/软件/余生/yusheng/test/llm-transfer.test.mjs)
- 封存数据：[cases.json](file:///D:/Projects/软件/余生/yusheng/results/llm-transfer/cases.json)、[raw.json](file:///D:/Projects/软件/余生/yusheng/results/llm-transfer/raw.json)、[score.json](file:///D:/Projects/软件/余生/yusheng/results/llm-transfer/score.json)
