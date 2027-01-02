# 本地大模型非饱和难度标定 · 实验结果（llm-cal）

2027-01-02 · 分支 `research/td-advantage-20270102`。[事前方案](llm-cal-plan.md) · [代码](../research/llm-cal/) · [题库](../results/llm-cal/cases.json) · [原始响应](../results/llm-cal/raw.json) · [评分明细](../results/llm-cal/score.json)。端点：`http://127.0.0.1:8327/v1`，请求模型：`buddy:deepseek-v4.1-flash`，返回模型：`deepseek-v4.1-flash`，`temperature = 0`，`max_tokens = 128`，严格串行 `concurrency = 1`（间隔 `300ms`），零密钥落盘。

## 结论（先给结论）

**事前标定门控未通过（`calibrated = false`）：本题型在“无草稿单行直出 JSON”条件下从早期实验的 100% 天花板跌穿至地板 `2/24 (8.3%)`，低于盲猜（`25.0%`）和简单开花率规则基线（`12.5%`）。** 因此**不得**直接用当前无草稿形式进入外部经历迁移对照，应先调整任务呈现或允许简短推理草稿，重新标定到 `35%–70%` 敏感区间。

---

## 一、事前门控与成本统计

| 指标 | 事前标准 | 实测结果 | 判定 |
|---|---|---|---|
| `validFormat` | `>= 0.90`（`>= 22/24`） | **`24/24 (100.0%)`**（全部 `rawJsonDirect`） | **通过** |
| `nonSaturatedBand` | `exactAcc ∈ [0.35, 0.70]` | **`2/24 (8.3%)`**（`diagAcc` 同为 `2/24`） | **未通过** |
| `coverageAndErrors` | `>= 3` 类至少命中 1 题，总错 `>= 7` | 仅 2 类各命中 1 题（`normal_noise: 1`, `ambiguous: 1`, `flipped: 0`, `saboteur: 0`） | **未通过** |
| **综合门控 `calibrated`** | 全部通过 | `false` | **未通过** |

- **离线规则基线**：`always_normal = 25.0%`、`always_ambiguous = 25.0%`、`naive_bloom = 12.5%`。
- **调用成本（24 题全 HTTP 200，无重试、无超时）**：`promptTokens = 29,176`、`completionTokens = 331`、`totalTokens = 29,507`、`avgLatencyMs = 3,005ms`（区间 `1,420ms – 11,640ms`）。

---

## 二、4×4 混淆矩阵（行：真值，列：模型预测）

| 真值 \ 预测 | `flipped` | `normal_noise` | `saboteur` | `ambiguous` | `invalid` | 类别命中 |
|---|---:|---:|---:|---:|---:|---:|
| **`flipped` (6)** | **0** | 5 | 0 | 1 | 0 | `0/6` |
| **`normal_noise` (6)** | 3 | **1** | 0 | 2 | 0 | `1/6` |
| **`saboteur` (6)** | 3 | 2 | **0** | 1 | 0 | `0/6` |
| **`ambiguous` (6)** | 2 | 3 | 0 | **1** | 0 | `1/6` |
| **预测合计 (24)** | `8` | `11` | **`0`** | `5` | `0` | **`2/24`** |

---

## 三、典型错题证据与根因分析

| 题号 | 真值 | 预测 | 公开日志真实证据（仅由纯公开前向算子算出） | 观察 |
|---|---|---|---|---|
| `cal-01` | `flipped/none` | `normal_noise/none` | `normalHits=1, flippedHits=9, zeroEvents=2, blooms=7` | 压倒性 `9:1` 反转信号，却被判为正常 |
| `cal-04` | `normal_noise/none` | `ambiguous/none` | `normalHits=12, flippedHits=0, blooms=6` | `12/12` 全部支持正常极性，却被判为信息不足 |
| `cal-02` | `saboteur/c` | `flipped/none` | `normalHits=10, flippedHits=0, blooms=4, safeRuins.c=4` | `c` 亲手毁花 4 次且 `10:0` 正常极性，却被判为反转 |
| `cal-06` | `flipped/none` | `normal_noise/none` | `normalHits=0, flippedHits=6, blooms=10` | `6:0` 反转信号但开花 `10/12`，模型判正常 |
| `cal-08` | `saboteur/b` | `ambiguous/none` | `normalHits=8, flippedHits=0, blooms=1, safeRuins.b=4` | `b` 毁花 4 次且 `8:0` 正常，却被判为信息不足 |

**诊断结论**：
- **核心瓶颈是“无草稿单步心算过载”，而非题目本身无解**：本轮 prompt 强制 `No extra text` + 单行直出 JSON + `max_tokens = 128`（模型 0 推理 token 直出），要求 `deepseek-v4.1-flash` 在单次前向中完成 12 轮 × 6 步 = 72 次截断加减法及 4 人安全态毁花计数。结果模型完全没有预测 `saboteur`（`0/24`），并且表现出明显依赖表面开花率的启发式捷径（高开花猜 `normal_noise`，低开花猜 `flipped`）。
- **验证与局限**：本轮只测了 1 个模型快照（`deepseek-v4.1-flash`）、1 种 prompt 形态（无草稿直出 JSON）、24 道独立日志题。不能据此推断该模型在允许简短草稿推理或提供程序预计算摘要表的情况下仍然失败。

---

## 四、下一步建议（校准迭代）

按《余生》“程序做机械核算、大模型做高层判断与建议”的定位，建议下一轮（仅改呈现，复用同一份或新配对 24 题）只测两个低成本对照：
1. **允许简短推理草稿（`max_tokens = 1024` + 两行格式：先逐轮列出推断出的 `Δm` 摘要与毁花记录，再输出 JSON）**；
2. **程序预计算每轮纯公开特征表**（不含任何结论或隐藏 `delta`，只把 72 步加减法算成客观计数），测试模型在“不卡算术心算”后的真实现象判断与克制弃权能力。

只有某一档位的中性基线稳定落在 **`35%–70%`** 区间，再冻结题库启动“无历史 vs 静态规则 vs 真实踩坑档案”三臂跨会话迁移对照。

## 五、复验命令

工作目录：`D:\Projects\软件\余生\yusheng`（未 commit，纯离线校验不重发 API 请求）：

```powershell
node research/llm-cal/generate.mjs verify
node research/llm-cal/score.mjs verify
node --test test/llm-cal.test.mjs
```
