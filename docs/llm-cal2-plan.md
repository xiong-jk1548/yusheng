# 阶段三标定迭代 `llm-cal2` 事前方案

## 1. 背景与问题
第 1 轮本地大模型难度标定（`research/llm-cal/`，`direct_json`，`max_tokens=128`，`concurrency=1`）已完成并封存至 `results/llm-cal/`：
- 格式合法率 `24/24 (100%)`，全部直接输出裸 JSON；
- 精确命中率 `exactAcc = 2/24 (8.3%)`，跌穿随机/单类盲猜地板（`25%`）及 `naive_bloom`（`12.5%`），`saboteur` 预测次数 `0/24`，综合标定门控 `calibrated = false`。
- 诊断结论：`buddy:deepseek-v4.1-flash` 为零思考 token 直出模型（`completion_thinking_tokens: 0`）。强制单行直出 JSON 时，无法心算 12 轮 × 6 步 = 72 步截断水分轨迹，退化为凭表面开花率猜方向。

## 2. 两臂对照设计
本轮严格复用第 1 轮封存题集 `results/llm-cal/cases.json`（同一批 24 道真实日志题：`flipped` / `normal_noise` / `saboteur` / `ambiguous` 各 6 题），与 `direct_json`（`2/24`）构成同题配对对照。

- 公共推理参数：`model = buddy:deepseek-v4.1-flash`，`temperature = 0`，`concurrency = 3`，单槽请求间隔 `200ms`，臂间间隔 `500ms`，超时 `60s`，连续 `3` 次非 200/超时错误立即中止。
- 总请求数：2 臂 × 24 题 = `48` 次。

| 实验臂 | 输入呈现 | `max_tokens` | 设计目的 |
| :--- | :--- | ---: | :--- |
| `scratchpad`（臂 A） | 完全保留原始 12 轮公开日志与规则，仅取消“无草稿单行直出”限制，要求先用简洁步骤（<=15 行）逐轮核对非截断 `heat`/`rain` 漂移与后期安全态毁花，最后一行输出严格 JSON | `1024` | 隔离“是否允许外显推导草稿”这一单一变量的影响 |
| `precomputed`（臂 B） | 程序仅基于公开日志行做纯客观逐轮算术展开：`1..3` 步后（漂移前）的 `m3,t3`、兼容观测 `endM` 的漂移集合 `compat_d`（`d ∈ {-1,0,+1}`），以及 `4..6` 步每步执行前的公开状态 `@(m=...,t=...)`（`compat_d` 唯一时给出确定 `m`，不唯一时 `m=?`） | `768` | 剔除 72 步算术心算瓶颈，测试模型真实的归纳、权衡与克制弃权能力 |

### 零泄密边界（严格约束）
两臂均严禁向模型提供：
- 任何汇总证据计数（`normalHits`、`flippedHits`、`zeroEvents`、`safeRuins`）；
- 任何极性语义标签、毁花标记或阈值判定结论；
- 任何真值标签（`diagnosis`、`culprit`）或隐藏 `delta`。

## 3. 事前标定门控（沿用第 1 轮，零事后漂移）
任一臂同时满足以下三项，即可锁定该呈现方式进入后续跨会话外部经历迁移实验：
1. `validFormat`: `validRate >= 0.90`（`>= 22/24`）；
2. `nonSaturatedBand`: `0.35 <= exactAcc <= 0.70`（`9..16 / 24`）；
3. `coverageAndErrors`: 4 类中至少 3 类精确命中 `>= 1/6`，且 `totalErrors >= 7`。

## 4. 统计与证据封存
- 输入：`results/llm-cal2/inputs.json`（含两臂完整 prompt 及 `verify` 逐字节校验）。
- 原始回执：`results/llm-cal2/raw.json`（不含任何请求头或 API Key；含 `finishReason`、`usage`、`latencyMs` 与每臂挂钟耗时 `wallMs`）。
- 离线评分：`results/llm-cal2/score.json`（严格 JSON 提取，不改答不重试；输出 4×5 混淆矩阵、按类命中、相对 `direct_json` 与臂间精确双侧 McNemar 检验 p 值及成本汇总）。

## 5. 失败止损条件
- 本地代理出现 429 限流、5xx 或连续 3 次非 200/超时错误，立即中止并汇报；
- 若两臂均出现 `>20%` 的 `finish_reason=length` 截断导致 JSON 丢失，停止推进并重评输出上限；
- 若两臂均未通过事前标定门控，不擅自修改门控或直接启动迁移实验。
