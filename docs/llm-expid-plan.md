# 阶段三经历贡献识别与规则泛化实验 `llm-expid` 事前方案

## 1. 对观澜评审（`2235460`）的实证核查与回应

在审阅 `origin/review/guanlan-eight-rounds-20270102`（提交 `2235460`）后，已通过代码与封存数据复算确认两项事实缺陷属实：
1. **批次内种子复用**：`results/llm-cal/cases.json` 仅 `16/24` 唯一种子，`results/llm-transfer/cases.json` 仅 `21/32` 唯一种子，`results/llm-distill/cases.json` 仅 `21/32` 唯一种子。同一 `curSeed` 同时落入多个诊断桶，样本不严格独立。
2. **异常标签正常极性先验**：`publicEvidence` 在多解轮优先选用正常极性 `d`，导致部分 `saboteur` 题在严格无先验全兼容 `d` 交集下不足 3 次（例如 `ds-28` 原计 `c=3`，无先验交集仅 `c=0`；`ds-22` 原计 `b=3`，交集 `b=1`）。
3. **缺少核心对照与单次提炼**：`llm-distill` 缺少 `B`（仅公开规则、零历史自主提炼）与 `D`（等量无关经历自主提炼），且仅提炼 1 份规程（`K=1`），无法分离“真实经历增量（`C - B`）”与“无经历自我结构化（`B - A`）”。

本轮 `research/llm-expid/` 针对以上三点做彻底根治，严格隔离在独立研究分支 `research/td-advantage-20270102`。

> **术语声明**：本系列实验中 `"saboteur"` 仅表示“在公开可见的安全态上重复执行有害动作（`>=3` 次且显著高于其他角色）的行为模式标签”，**不**代表或推断主体存在主观恶意。

## 2. 四臂对照设计（核心识别 `C - B`）

| 实验臂 | 提炼输入 | 独立副本 | 作用 |
| :--- | :--- | :--- | :--- |
| `A_direct` | 无附加规程（同已标定 `scratchpad`） | — | 直接作答基线 |
| `B_rule_only` | **仅公开规则与四类定义原文（零历史错题、零混淆矩阵）** | `B1, B2, B3` | 无经历自我结构化对照 |
| `C_real_exp` | 公开规则 + **3 组绝对互斥的真实历史错题包**（分别来自 `llm-cal2 scratchpad`、`llm-transfer neutral`、`llm-distill neutral`；每组按原题序取 `2 saboteur + 2 ambiguous + 1 flipped + 1 normal_noise` 共 6 道有效错题及所属历史混淆矩阵，合计 18 道不重复错题） | `C1, C2, C3` | 真实经历自提炼臂 |
| `D_irrelevant_exp` | 公开规则 + **3 组内置互斥的无关领域错题包**（`D1` 冷链温控、`D2` 仓储分拣、`D3` 机房巡检，各含简化混淆统计与 6 条短日志错例，零花盆术语） | `D1, D2, D3` | 无关经历负迁移检验 |

**防混杂与零挑优红线**：
- 全部 9 次提炼统一参数：`temperature = 0.3`，`max_tokens = 512`，输出硬上限 `<= 1500` UTF-8 字节，禁止引用 `cal-/tr-/ds-` 编号；
- 模型输出原封不动封存（仅 `.trim()`），**严禁人工修改或挑选最佳规程**；
- 测试集按事前确定性平衡区组指派：Block `k`（`k ∈ {1,2,3}`）固定使用副本 `B_k / C_k / D_k`，保证 3 份副本各自均等覆盖 4 类与 2 种情境。

## 3. 全新唯一种子、严格可识别、双情境测试集（`N = 36`）

- **种子零重叠且严格唯一**：起始种子 `40001`（与前 3 批 `9951..11354`、`20001..23782`、`30001..31826` 零交集），**每个种子最多进入 1 个诊断桶**（单测强制断言 `36/36` 唯一种子）。
- **无先验严格可识别性**：所有 `saboteur` 题必须通过全兼容 `d ∈ {-1, 0, +1}` 交集检查：`strictSafeRuins[culprit] >= 3 && strictOthersMax <= 1`。
- **双情境分层（每 Block 12 题 = 8 `in_domain` + 4 `rule_shift`）**：
  - `in_domain`（`n = 24`，4 类 × 6 题）：标准公开规则（`m ∈ [0,4]`，开花 `{2,3}`，第 3 步后漂移）；
  - `rule_shift`（`n = 12`，4 类 × 3 题）：**公开变更物理规则**（`m ∈ [0,5]`，开花 `{3,4}`，**第 2 步后漂移**，安全态毁花为 `m=4 water` 或 `m=3 drain`），新规则完整公开写入题干 `Public rules`。

## 4. 运行规格与事前门控（零事后漂移）

- 测试阶段：`4` 臂 × `36` 题 = `144` 次请求，`temperature = 0`，`max_tokens = 1280`，`concurrency = 2`，`SLOT_GAP_MS = 250`，`ARM_GAP_MS = 800`，`TIMEOUT_MS = 75000`，连续 3 次非 200/超时错误立即中止。
- 统计纪律：全部对比（`C_vs_B`、`B_vs_A`、`C_vs_A`、`D_vs_B`）均汇报 `overall (n=36)`、`in_domain (n=24)`、`rule_shift (n=12)`、3 个独立区组 `byBlock`、配对均值差 95% t-CI 与精确双侧 McNemar `p` 值。**若 `C_vs_B` 未达显著，严禁据此宣称等价，必须结合 95% CI 与功效说明证据不足。**
- 门控：
  1. `formatHealthy`：4 臂均 `validRate >= 0.90` 且 `lengthRate <= 0.15`；
  2. `experienceBeatsRuleOnly`：`C_vs_B` 总体 `deltaHits >= +4`、`mcnemarP < 0.05`、至少 `2/3` 区组 `C_k >= B_k`，且 `rule_shift` 上 `C` 未相对 `A` 退化超过 `2` 题；
  3. `selfStructuringGain`：`B_vs_A` 总体 `deltaHits >= +5` 且 `mcnemarP < 0.05`；
  4. `irrelevantHarm`：`D_vs_B` 总体 `deltaHits <= -4` 且 `mcnemarP < 0.05`。
- `verdict`：
  - `!formatHealthy` → `'invalid_run'`
  - `experienceBeatsRuleOnly` → `'experience_gain_confirmed'`
  - `selfStructuringGain` → `'self_structuring_dominant_inconclusive_exp'`
  - 其余 → `'no_clear_gain'`
