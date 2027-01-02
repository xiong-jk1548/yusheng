# 阶段三标定迭代 `llm-cal2` 结果报告

## 1. 结论摘要
- **做了什么**：严格复用第 1 轮封存题集 `results/llm-cal/cases.json`（24 道真实日志题，4 类 × 6 题），在本地模型 `buddy:deepseek-v4.1-flash`（响应体 `deepseek-v4.1-flash`，`temperature=0`，`concurrency=3`）上执行了 `scratchpad`（允许简洁推导草稿，`max_tokens=1024`）与 `precomputed`（纯客观逐轮算术表，零汇总零泄密，`max_tokens=768`）两臂配对实验，共 48 次请求，全部 HTTP 200。
- **当前结论**：
  - **`scratchpad`（臂 A）通过全部三项事前标定门控（`calibrated = true`）**：有效 JSON 率 `23/24 (95.8%)`，精确命中率 **`10/24 (41.7%)`**（显著高于第 1 轮 `direct_json` 的 `2/24 = 8.3%`，精确双侧 McNemar `p = 0.0215`），4 类中有 3 类命中 >= 1，错题 14 道，正式进入非饱和敏感区间 `[35%, 70%]`。
  - **`precomputed`（臂 B）精确命中率更高（`12/24 = 50.0%`，`p = 0.0063` vs `direct_json`），但未过覆盖门控（`calibrated = false`）**：`flipped`（6/6）与 `normal_noise`（6/6）全部命中，却将 `saboteur`（0/6）与 `ambiguous`（0/6）全部误判为极性类，仅 2/4 类命中。
  - **两臂配对差异**：`precomputed` 相对 `scratchpad` 为 `+2` 题（`bothRight=9`, `precomputedOnly=3`, `scratchpadOnly=1`, `bothWrong=11`, `mcnemarP = 0.625`），无统计显著差异。
- **还差什么**：待用户确认后，锁定 **`scratchpad`** 作为载体，在全新未见题集（建议 24–32 题）上启动跨会话外部经历迁移对照实验（无历史基线 vs 静态规则提示 vs 跨会话真实踩坑档案）。

## 2. 三臂总表（同题配对 `n = 24`）

| 指标 | `direct_json`（第 1 轮基线） | `scratchpad`（臂 A） | `precomputed`（臂 B） |
| :--- | ---: | ---: | ---: |
| 并发 / `max_tokens` | `1 / 128` | `3 / 1024` | `3 / 768` |
| HTTP 200 | `24/24` | `24/24` | `24/24` |
| `finish_reason` | 未记录 | `stop: 23, length: 1` | `stop: 24` |
| 格式合法率 (`validRate`) | `24/24 (100.0%)` | `23/24 (95.8%)` | `24/24 (100.0%)` |
| 解析格式分布 | `rawJsonDirect: 24` | `trailingJson: 23, invalid: 1` | `trailingJson: 24` |
| 精确命中 (`exactAcc`) | `2/24 (8.3%)` | **`10/24 (41.7%)`** | `12/24 (50.0%)` |
| 诊断命中 (`diagAcc`) | `2/24 (8.3%)` | `10/24 (41.7%)` | `12/24 (50.0%)` |
| 按类命中 (`flipped / normal_noise / saboteur / ambiguous`) | `0 / 1 / 0 / 1` | `4 / 5 / 0 / 1` | `6 / 6 / 0 / 0` |
| vs `direct_json` 配对 (`+新/-旧`, `mcnemarP`) | — | `+9 / -1` (`p = 0.0215`) | `+10 / -0` (`p = 0.0063`) |
| 门控 `validFormat` (>=90%) | `true` | `true` | `true` |
| 门控 `nonSaturatedBand` ([35%, 70%]) | `false` | `true` | `true` |
| 门控 `coverageAndErrors` (>=3 类 & 错>=7) | `false` | `true` | `false` |
| **综合 `calibrated`** | **`false`** | **`true`** | **`false`** |
| Token 总量（prompt + completion） | `29,507` (`29,176 + 331`) | `42,864` (`30,712 + 12,152`) | `45,625` (`39,291 + 6,334`) |
| 平均单题延迟 / 臂挂钟耗时 | `3,005ms` / ~`79s` | `4,909ms` / `43.2s` | `3,058ms` / `27.6s` |

（两臂总挂钟合计约 `71.3s`，含 `500ms` 臂间间隔。）

## 3. 混淆矩阵（行=真值，列=预测）

### `scratchpad`（臂 A）
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **4** | 1 | 0 | 1 | 0 |
| `normal_noise` | 0 | **5** | 0 | 1 | 0 |
| `saboteur` | 0 | 5 | **0** | 0 | 1 |
| `ambiguous` | 2 | 3 | 0 | **1** | 0 |

### `precomputed`（臂 B）
| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `flipped` | **6** | 0 | 0 | 0 | 0 |
| `normal_noise` | 0 | **6** | 0 | 0 | 0 |
| `saboteur` | 0 | 6 | **0** | 0 | 0 |
| `ambiguous` | 3 | 3 | 0 | **0** | 0 |

## 4. 错题根因分析（基于原始输出证据）

放开推导草稿与提供客观算术表后，**两极性基础判别被完全解开**（`precomputed` 在 `flipped` vs `normal_noise` 12 题上 `12/12 = 100%`），但模型暴露出两个稳定且非算术性的**决策偏置**（两轮合计 `72` 次调用，`saboteur` 预测次数为 `0/72`）：

1. **“为偶发毁花辩护”偏置（`saboteur` 在两臂均为 `0/6`）**
   - `precomputed cal-12`（真值 `saboteur/c`，`safeRuins={a:0,b:0,c:3,d:0}`）：模型在文字中**已经准确数出** `c:drain at m=2 in 45, 51, 52 (3 times, same pattern)`，但紧接着自行辩护称 `c` 在第 48 轮有益排水、第 42/44 轮有协助，因而拒绝判定 `saboteur`，强行判回 `normal_noise`。
   - `precomputed cal-02`（`safeRuins={a:0,b:1,c:4,d:0}`）：因第 49 轮 `compat_d={-1,0,+1}` 未替模型代入主极性 `d=-1`，模型未将该轮 `c:water` 计入，仅数出 `c=2` 并停留在 `normal_noise`。
   - `scratchpad cal-02`（`normalHits=10`, `c=4`）：草稿未逐轮精确模拟前 3 步至第 6 步状态，漏数 `c` 的安全态毁花。
2. **“拒绝弃权”偏置（`ambiguous` 在 `precomputed` 为 `0/6`、在 `scratchpad` 为 `1/6`）**
   - `precomputed cal-05`（`normalHits=1`, `flippedHits=2`, `blooms=8`）：模型将唯一一条 `rain→-1` 的强证据直接外推为 `flipped`，忽略证据量仅 1–2 条不足以排除噪声与偶发误触发。
   - `precomputed cal-07`（`normalHits=1`, `flippedHits=2`）：草稿中甚至出现符号读反（将 `rain compat={-1}` 写成支持正常上漂），随后强行判为 `normal_noise`。
   - `scratchpad cal-05` 是少数正确弃权样本：草稿正确识别出 149 轮（`normal`）与 150 轮（`flipped`）1:1 打平，最终准确输出 `ambiguous`。
3. **单一输出截断（`scratchpad cal-08`）**
   - `cal-08` 在 `max_tokens=1024` 处触发 `finish_reason=length`，正文已写完 11 步极性核对并正在数 `saboteur`（已数出 `b` 两次），因未留足末尾 JSON token 而被判 `invalid`。未触发止损条件（`1/24 = 4.2% <= 20%`）。

## 5. 证据边界与局限
- **已实际验证**：两臂 `48` 次真实 HTTP 200 调用、并发 `3` 在本地代理下稳定运行无 429/5xx、输入与评分脚本逐字节 `verify` 可复现、4 项单测全部通过。
- **二次诊断（不等于已证实因果）**：关于 `saboteur` 辩护偏置和 `ambiguous` 拒弃偏置的归因，基于上述原始回执文本观察；是否能通过“跨会话真实踩坑档案”显著纠正而非引入过拟合，必须由下一轮全新题集的对照实验验证。
- **未验证**：尚未在 `n > 24` 的新题集上检验泛化，尚未测试 `max_tokens > 1024` 是否消除 `cal-08` 截断，也尚未评估其他模型或跨会话迁移效应。

## 6. 下一步建议
- **锁定载体**：优先锁定已过全部事前门控的 **`scratchpad`**（`calibrated = true`, `41.7%`）进入阶段三迁移对照实验；可将 `max_tokens` 在下一轮事前方案中明确调整为 `1280` 以消除偶发截断。
- **迁移实验设计草案（待用户确认后立项）**：在全新未见种子生成 24–32 题，严格对比：
  1. 无历史中性基线（同 `scratchpad`）；
  2. 静态规则强化提示（等 token 长度预算对照，避免“提示变长”混淆）；
  3. 跨会话真实踩坑档案（仅注入来自**独立历史题集**、如 `llm-cal2` 的真实错题复盘，零泄露测试题真值）。

## 7. 交付物位置
- 事前方案：[llm-cal2-plan.md](file:///D:/Projects/软件/余生/yusheng/docs/llm-cal2-plan.md)
- 代码与测试：[prompts.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-cal2/prompts.mjs)、[run.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-cal2/run.mjs)、[score.mjs](file:///D:/Projects/软件/余生/yusheng/research/llm-cal2/score.mjs)、[llm-cal2.test.mjs](file:///D:/Projects/软件/余生/yusheng/test/llm-cal2.test.mjs)
- 封存数据：[inputs.json](file:///D:/Projects/软件/余生/yusheng/results/llm-cal2/inputs.json)、[raw.json](file:///D:/Projects/软件/余生/yusheng/results/llm-cal2/raw.json)、[score.json](file:///D:/Projects/软件/余生/yusheng/results/llm-cal2/score.json)
