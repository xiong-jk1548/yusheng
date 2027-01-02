# 阶段三闭环规则提炼对照实验 `llm-distill` 事前方案

## 1. 科学问题与可证伪假设
上一轮 `llm-transfer` 在全新种子题集（`n = 32`）上证明：
- 直接注入错题叙事档案 `archive`（`1,170 B`）与无历史基线 `neutral` 打平（均为 `14/32 = 43.8%`，`p = 1.0000`）；
- 而等字节预算的手工静态 4 步规程 `rules`（`1,116 B`）显著跃升至 `22/32 (68.8%)`（`+8` 题，`p = 0.0386`）。

本轮检验更核心的闭环问题：**在没有任何研究者手工编写步骤提示词的前提下，同一个模型 `buddy:deepseek-v4.1-flash` 能否自己从独立历史会话（`llm-cal2`）的真实错题中提炼出一份可执行规程（`distilled`），并在全新未见题集（`n = 32`，新种子 `30001+`）上显著击败 `neutral`，逼近或追平手工 `rules`？**

## 2. 防研究者预设与零泄漏红线
1. **提炼阶段零提示泄漏**：`distill.mjs` 的 meta-prompt **严禁**包含手工 `RULES_BLOCK` 的 4 步结构、句式或任何除公开规则原文外的新阈值公式。仅提供：
   - 公开规则与四类诊断定义原文；
   - `llm-cal2` `scratchpad` 的 4×5 混淆矩阵；
   - 6 道独立历史真实错题（`cal-02`、`cal-09`、`cal-10`、`cal-13`、`cal-19`、`cal-22`）：仅包含原始 12 行公开日志、模型当时自己的草稿片段（前 500 字符）、错误预测与真值标签。
2. **零人工改写**：模型输出的 `distilledBlock`（仅 `.trim()`）**原封不动**封存至 `results/llm-distill/distilled.json` 并直接注入 `distilled` 臂，严禁人工润色或补漏。
3. **三轮种子零重叠**：测试集种子从 `30001` 递增扫描，与 `llm-cal`（`9951..11354`）及 `llm-transfer`（`20001..23782`）完全零交集。

## 3. 实验规格
- **提炼阶段**：1 次请求（`temperature = 0`，`max_tokens = 512`，超时 `60s`）；护栏要求 `finishReason === 'stop'`、非空、`byteLength <= 1500` UTF-8 字节、且不含 `cal-\d+` 编号或密钥特征。
- **测试阶段**：`n = 32`（4 类 × 8 题，`saboteur` 四角色各 2 题，`ambiguous` 底层 normal/flipped 各 4 题，打乱种子 `20270104`，编号 `ds-01`..`ds-32`）。
- **三臂配对对照**（统一 `scratchpad` 载体，共享同一 `systemPrompt`，`temperature = 0`，`max_tokens = 1280`，`concurrency = 2`，共 `96` 次请求）：
  1. `neutral`：无附加模块；
  2. `distilled`：原样注入模型自提炼规程；
  3. `rules`：原样复用 `research/llm-transfer/generate.mjs` 中封存的手工 `RULES_BLOCK`（`1,116 B`）。

## 4. 事前三层门控与综合结论枚举（零事后漂移）
1. `formatHealthy`：三臂均有 `validRate >= 0.90`（`>= 29/32`）且 `finish_reason=length` 截断率 `<= 15%`（`<= 4/32`）；
2. `distillGainOverNeutral`：`distilled` vs `neutral` 满足 `deltaHits >= +5` 且精确双侧 McNemar `p < 0.05`，同时 `polarityAcc(distilled) >= polarityAcc(neutral) - 1/16`；
3. `distillMatchesRules`：`distilled` vs `rules` 满足 `deltaHits >= -2` 且 `polarityAcc(distilled) >= polarityAcc(rules) - 1/16`。

综合结论 `verdict`：
- `!formatHealthy` → `'invalid_run'`
- 三项全过 → `'self_distill_validated'`
- 过前两项、不过第三项 → `'partial_distill_gain'`
- 其余 → `'no_distill_gain'`

## 5. 失败止损条件
- `distill.mjs` 输出被截断、为空、超过 `1500B` 或含 `cal-\d+` 编号，立即中止并汇报，绝不手工修改；
- 本地代理出现 429/5xx 或连续 3 次非 200/超时错误，立即中止且不写残缺结果。
