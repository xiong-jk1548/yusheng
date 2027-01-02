# 去偏优势（V+A）与多步时序信用分配（TD） · 事前方案

2027-01-02 · 研究分支 `research/td-advantage-20270102`（基于 `7356ad35b414af216f44ac7079f9ee0cfc3b6cde`）。纯离线隔离沙箱实验，不修改 `src/garden.mjs` 或任何历史封存文件，零外部模型调用，单线程顺序执行。

## 一、研究问题

基于前序独立复验与反事实诊断，当前花盆离线小模型停留在 ~4.55 净值/轮（同探索率物理上限 ~7.91，无探索上限 ~11.13），主要受三个耦合因素制约：

1. **状态价值 `V(s)` 与动作优势 `A(s,a)` 混叠**：一阶线性模型将按指征混杂的状态基线写入全局动作截距，并存在 `m` 与 `m:jfree` 共线及 `help` 三动作混叠，导致危急态误等与安全态毁花；
2. **终局单标量广播缺乏时序信用分配**：原表 `TO` 与线性 `LO` 都把第 6 步结果等权广播给全部 6 步，且未显式区分剩余步数；
3. **固定 22% 随机探索与环境混淆**：不衰减探索持续在已完成状态毁花；原模拟器第 101 轮同时绑定天气分布切换（`weatherShift`）与隐藏物理极性反转（`polarityFlip`）。

## 二、环境解耦与配对设计

- **隔离沙箱**：`research/td/env.mjs` 逐拍复刻 `src/garden.mjs` 在 4 人（`a, b, c, d`）、无 `held`、无 `eco` 条件下的物理、随机流、调度、请求投递、过期与 `partners` 统计逻辑（由单元测试与原生引擎逐拍比对验证）。
- **三种环境条件**（每 100 轮切换）：
  - `coupled`：`weatherShift = true, polarityFlip = true`（对齐原模拟器）；
  - `flipOnly`：`weatherShift = false, polarityFlip = true`（固定天气分布，纯极性反转）；
  - `shiftOnly`：`weatherShift = true, polarityFlip = false`（固定极性，纯天气分布切换）。
- **种子与时长**：全新配对种子 `9601..9620`（`n = 20`，统计单位为种子），每世界 600 轮 × 6 步。第 `1..50` 轮所有学习臂均由原表 `TO` 驱动实际动作以匹配预热经历，各学习臂同步在后台以各自规则更新；第 `51..600` 轮由本臂接管决策。
- **评估窗口**：
  - `all`：`51..600`（550 轮主窗口）
  - `short`：`51..200`（150 轮，对齐前序实验）
  - `steady`：`401..600`（200 轮稳态窗口）
  - `transient`：三次切换后前 25 轮合集（`101..125`, `301..325`, `501..525`，共 75 轮）
  - `recovered`：三次切换后末 25 轮合集（`176..200`, `376..400`, `576..600`，共 75 轮）
- **单步奖励守恒**：TD 与去偏模型均直接使用真实守恒奖励 `r_step = (step === 6 ? bloom : 0) - cost / 16`（取消手工常数 `-0.45`），每轮严格满足 `sum(r_step) === net / 16`。`TO` 与 `LO` 完整保留原奖励 `round4(bloom - 0.45 - 0.06 * cost)`。

## 三、对照臂定义（共 11 臂）

所有学习臂均不读取隐藏 `delta`、未来回执或未选动作价值。新模型统一 `round6` 舍入，权重护栏 `[-4, 4]`（若触发则记录 `clamped = true` 并停止解释）。

1. `TO`：原表双 EMA（精确格 `0.28`、粗格 `soil×tended` `0.16`、65:35 混合，固定 22% 探索，`round4`）。
2. `LO`：原 5 项纯一阶线性（`[m, m:s, m:p, m:t, m:j]`，步长 `0.036`，固定 22% 探索，`round4`）。
3. `L_adv_MC`：去偏 `V(s)+A(s,a)`（无 `step` 特征，拆分 `help-*`，去 `jfree`），MC 整轮目标 `bloom - totalCost/16`，固定 22% 探索。
4. `T_TD`：原表相同键 + 1-step Expected SARSA，固定 22% 探索。
5. `T_TD_step`：精确键追加步号 `|n{step}`，粗键保持 `soil×tended` + 1-step Expected SARSA，固定 22% 探索。
6. `Adv_TD`（**主候选**）：去偏 `V(s)+A(s,a)` + `step` 感知 + 1-step Expected SARSA，固定 22% 探索（与 `TO` 同探索率）。
7. `Adv_TDL`：特征同 `Adv_TD`，目标为半步混合 `0.5 * (r_step + V_next) + 0.5 * G_remaining`（仅计剩余步费用，不含沉没成本），固定 22% 探索。
8. `Adv_TD_decay`：模型同 `Adv_TD`，探索率按个人分桶访问频次衰减 `max(0.04, 0.22 / sqrt(1 + count / 8))`。
9. `T_TD_decay`：模型同 `T_TD_step`，探索率同 `Adv_TD_decay`。
10. `Heur_22`：在线物理规则参考上界（已知当轮百轮极性方向，不知 8% 失灵随机数），固定 22% 探索。
11. `Heur_0`：同 `Heur_22`，0% 探索（用于环境健全性校验与天花板参考）。

## 四、统计口径与事前可证伪门控

- 所有配对对比均以 20 个配对种子为样本单位，报告 `mean, SD, SE, 95% t-CI (df=19, t=2.093), paired t, wins/losses/ties, two-sided sign test p, min, max`。
- 诊断指标：`dangerWaitPct`（非探索且处于 `moisture <= 1 || moisture === 4 || !tended` 时误选 `wait` 的比例）和 `safeRuinPct`（非探索且无挂起请求、第 4–6 步处于 `moisture ∈ {2,3} && tended` 时主动在 `m=3` 浇水/求助浇水或在 `m=2` 排水/求助排水的比例）。
- **主候选 `Adv_TD` 事前通过门控（须同时满足）**：
  1. 在 `coupled` 与 `flipOnly` 的 `all` 与 `steady` 窗口相对 `TO`，均需：`mean >= +1.5/轮`、`wins >= 17/20`、`ci95[0] > +1.0`；
  2. 在 `flipOnly` 的 `transient` 窗口，`Adv_TD - TO` 的 `mean >= -0.3/轮`；
  3. 在 `coupled` 与 `flipOnly` 的 `all` 窗口，`safeRuinPct <= 3.5%` 且严格低于 `LO`。
- **推翻与停止条件**：若 `Adv_TD` 未满足上述门控，则推翻“去偏优势 + 1-step TD 是突破花盆瓶颈的核心路线”的假设，保留 `src/garden.mjs` 不变，据实报告反例与各拆分项贡献。任何臂出现 `NaN`、权重触发裁剪或与原生引擎不等价时立即停止解释。
- **工程边界**：本实验为孤立沙箱，即使门控通过也不自动修改生产 `src/garden.mjs`，进入宿主前仍需在阶段二（`eco + creek` 耦合）验证。
