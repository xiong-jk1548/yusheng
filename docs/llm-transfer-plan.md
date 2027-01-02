# 阶段三跨会话迁移对照实验 `llm-transfer` 事前方案

## 1. 科学问题与可证伪假设
在上一轮标定实验 `llm-cal2` 中，锁定 `scratchpad` 载体已通过全部事前标定门控（`exactAcc = 10/24 = 41.7%`，`calibrated = true`），并暴露出两类稳定决策偏置：
1. **“为偶发毁花辩护”偏置**（两轮 72 次调用预测 `saboteur` 为 `0/72`）；
2. **“拒绝弃权”偏置**（`scratchpad` 中 `ambiguous` 仅 `1/6`，证据接近时强行站队）。

本轮在全新未见种子的独立题集上，严格检验以下两个可证伪假设：
- **H1（迁移增益）**：注入独立历史实验（`llm-cal2`）的真实错题复盘档案 `archive`，能否相对无历史基线 `neutral` 显著提升总精确率（重点拉起 `saboteur` 与 `ambiguous`），且不伤及基础极性判别（`flipped` / `normal_noise`）；
- **H2（超越静态规程）**：`archive` 的增益是否超越**等字节长度预算**的纯抽象静态 4 步规程 `rules`（用于剥离“提示变长/规则显式化”混淆）。

## 2. 题集规格与零重叠约束
- **样本量与平衡性**：`n = 32`（`flipped`、`normal_noise`、`saboteur`、`ambiguous` 各恰好 8 题）。
  - `saboteur` 子桶：破坏者角色 `a`、`b`、`c`、`d` 各恰好 `2` 题；
  - `ambiguous` 子桶：底层真实极性 `normal` 与 `flipped` 各恰好 `4` 题。
- **种子隔离**：起始种子 `20001`（上限扫描 `5000` 次），与 `llm-cal` 题集种子 `9951..11354` **零重叠**；确定性打乱种子 `20270103`，编号 `tr-01`..`tr-32`。
- **筛选口径**：沿用 `llm-cal` 同口径纯公开证据计数器 `publicEvidence(rounds)`。

## 3. 三臂配对设计与等预算约束
统一载体：`scratchpad`（`temperature = 0`，`max_tokens = 1280`，三臂共享完全相同的 `systemPrompt`）。全部对照差异仅存在于 user prompt 的附加模块：

| 实验臂 | 附加模块 | 设计目的 |
| :--- | :--- | :--- |
| `neutral` | 无 | 无历史中性基线（同 `llm-cal2` 已标定载体） |
| `rules` | 纯抽象 4 步静态决策清单（无任何历史案例） | 等预算强对照，剥离“提示变长/规程显式化”混淆 |
| `archive` | 源自 `llm-cal2` 独立历史真实错题的 4 条复盘（`cal-09`、`cal-12`、`cal-13/19`、`cal-10/22`） | 跨会话外部经历迁移臂（不含当前测试集任何样本或标签） |

- **等字节预算约束**：`Buffer.byteLength(RULES_BLOCK, 'utf8') / Buffer.byteLength(ARCHIVE_BLOCK, 'utf8')` 必须严格落在 `[0.90, 1.10]` 内（由 `generate.mjs` 与单测双重断言）。

## 4. 事前三层门控与结论枚举（零事后漂移）
1. `formatHealthy`：三臂均有 `validRate >= 0.90`（`>= 29/32`），且 `finish_reason=length` 截断率 `<= 15%`（`<= 4/32`）；
2. `transferGainOverNeutral`：`archive` vs `neutral` 满足 `deltaHits >= +5` 且精确双侧 McNemar `p < 0.05`，同时 `polarityAcc(archive) >= polarityAcc(neutral) - 1/16`；
3. `archiveBeatsRules`：`archive` vs `rules` 满足 `deltaHits >= +3` 且 `polarityAcc(archive) >= polarityAcc(rules) - 1/16`。

综合结论 `verdict`：
- `!formatHealthy` → `'invalid_run'`
- 三项全过 → `'strong_transfer'`
- 过前两项、不过第三项 → `'prompt_equivalent_gain'`
- 其余 → `'no_transfer_gain'`

## 5. 运行与止损约束
- 请求规模：`3` 臂 × `32` 题 = `96` 次请求（顺序：`neutral` → `rules` → `archive`）。
- 模型端点：`buddy:deepseek-v4.1-flash`（临时环境变量传入密钥，严禁落盘）。
- 并发控制：`CONCURRENCY = 2`，`SLOT_GAP_MS = 250`，`ARM_GAP_MS = 800`，`TIMEOUT_MS = 75000`，连续 `3` 次非 200/超时错误立即中止且不写残缺结果。
