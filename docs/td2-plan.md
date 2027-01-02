# 去偏剩余回报 + 衰减探索 + 后段安全态隔离 · 事前方案（td2）

2027-01-02 · 分支 `research/td-advantage-20270102`（基线 `7356ad35b414af216f44ac7079f9ee0cfc3b6cde`）。承接[阶段一报告](td-results.md)的两项探索性次级发现，在全新独立配对种子上做预注册确认。纯离线隔离沙箱，不修改 `src/` 或既有封存结果，零大模型调用，单线程顺序执行。

## 一、待检验假设

1. **叠加效应**：阶段一中，`Adv_TDL`（50% TD + 50% 去沉没成本 `G_remaining`）与 `Adv_TD_decay`（访问频次衰减探索）各自显著超越 `TO`；本轮验证二者叠加（`Adv_TDL_decay`）能否在 `coupled` 与 `flipOnly` 下全面跨越 `+1.5/轮` 门控。
2. **安全态毁花隔离**：阶段一中，去偏线性模型的 `safeRuinPct`（`5.03%–8.40%`）高于 `TO`（`2.02%–3.63%`）。假设主因是 `phiA` 在后段 `late`（`step >= 4`）保留了跨 `tended` 共享的 `act:sp:${s}late`；移除该项（`Adv_TDL_safe` / `Adv_TDL_safe_decay`）检验能否把 `safeRuinPct` 压至 `<= 3.5%` 以下。

## 二、环境、种子与窗口

- 复用 `research/td/env.mjs` 的三个解耦环境：`coupled`、`flipOnly`、`shiftOnly`。
- 全新独立配对种子 **`9701..9720`**（`n = 20`，统计单位为种子），每世界 600 轮 × 6 步，第 `1..50` 轮均由原表 `TO` 预热。
- 评估窗口同 `td`：`all`（`51..600`）、`short`（`51..200`）、`steady`（`401..600`）、`transient`（`101..125`, `301..325`, `501..525`）、`recovered`（`176..200`, `376..400`, `576..600`）。

## 三、对照臂定义（共 8 臂，480 世界）

- 复用 `research/td/models.mjs` 原实现：`TO`、`Adv_TDL`、`Adv_TD_decay`、`Heur_22`、`Heur_0`。
- 新增 3 臂（均保持 `round6` 舍入与 `[-4, 4]` 权重护栏，不读取隐藏 `delta`）：
  - `Adv_TDL_decay`：特征与半步混合目标 `0.5 * (r_step + V_next) + 0.5 * G_remaining` 同 `Adv_TDL`，探索率同 `Adv_TD_decay`：`max(0.04, 0.22 / sqrt(1 + count / 8))`。
  - `Adv_TDL_safe`：`phiV` 与目标同 `Adv_TDL`，固定 22% 探索；**`phiA` 仅在 `step <= 3` 时保留 `act:sp:${s}${p}`**，`step >= 4` 移除该跨 `tended` 共享项，仅留 `[act:st:${s}${t}, act:sth:${s}${t}l, ...(step===6 ? [act:last:${s}${t}] : [])]`。
  - `Adv_TDL_safe_decay`：特征与目标同 `Adv_TDL_safe`，探索率同 `Adv_TDL_decay`。

## 四、事前可证伪门控

所有配对对比报告 `mean, SD, SE, 95% t-CI (df=19, t=2.093), paired t, wins/losses/ties, two-sided signP, min, max`。

1. `mainGain`：`Adv_TDL_safe_decay - TO` 在 `coupled` 与 `flipOnly` 的 `all` 与 `steady` 窗口均满足 `mean >= +1.5/轮`、`wins >= 18/20`、`ci95[0] > +1.2`；
2. `safeRuinDrop`：在 `coupled` 与 `flipOnly` 的 `all` 窗口，`Adv_TDL_safe.safeRuinPct <= 3.5%` 且比 `Adv_TDL.safeRuinPct` 至少下降 `2.0` 个百分点；
3. `transientGain`：`flipOnly transient` 中 `Adv_TDL_safe_decay - TO` 满足 `mean >= +0.5/轮`；
4. `anyClamped === false`。

任何一项不达标即如实判定未通过，不事后替补或修改 `src/garden.mjs`。
