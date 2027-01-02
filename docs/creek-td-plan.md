# 溪谷耦合世界破局 · 事前方案（creek-td）

2027-01-02 · 分支 `research/td-advantage-20270102`（基线 `7356ad35b414af216f44ac7079f9ee0cfc3b6cde`）。纯离线隔离沙箱，不修改 `src/creek.mjs`、`src/garden.mjs`、`src/ecology.mjs` 或任何既有封存文件，零外部模型调用，单线程顺序执行。

## 一、研究问题与结构死锁诊断

在原版 [溪谷报告](creek.md) 中，学习组 `base` 相对冻结组 `frozen` 开渠更少（67 vs 92），相对静默组 `silent` 开渠更少（67 vs 99），且约 73% 的协作请求过期（352/482）。源码分析定位两大结构性死锁：

1. **延迟建渠的信用错配与基线偏移**：`build` 铺设当步立即被写入纯负奖励 `-0.18`，而通水收益延迟 3+8 拍才在磨损结算时返回（且单段未成渠永不结算）；同时 `rest (+0.12)` 与 `explore` 拥有即时正回报，导致学习器系统性挤出延迟建设。
2. **通信请求无响应优先与过短超时**：`offer` 混在常规动作池中（`tell` 零回报、`invite` 净亏 `-0.09`），受邀者常无视请求执行其他动作直至超时，且有效期仅 `N+2 = 6` 拍，缺乏面向发起方的真实交互回执。

## 二、实验设计与对照臂

- **运行规格**：复用完整耦合世界 `shared-home + garden + eco + creek`，4 人（`a, b, c, d`），全新配对种子 **`9801..9820`**（`n = 20`，统计单位为种子），每世界 **4,800 拍**（600 个溪谷回合、400 轮花园），全程强制校验 6 条物理/资源守恒断言（石料守恒、库存 `[0,4]`、水量守恒、莓果守恒、渠水不超扣、零模型调用）。
- **隔离方式**：默认配置在种子 `42, 43, 44`（4,800 拍）下必须与原生 `creek-study.mjs` 100% 逐字段等价（由单元测试强制验证）。
- **7 个对照臂（140 个世界）**：
  1. `base`：原版溪谷（学习开、通信开、引水开）；
  2. `frozen`：原版禁用溪谷学习（`learn: false`）；
  3. `silent`：原版禁用溪谷通信（`social: false`）；
  4. `creditOnly`：仅开启 `creditFix`（合并建渠净结算 `c.used / 8 - 0.18`、滞留 16 回合补记成本防漏计、状态基线 `V(s)+A(key)` 去偏、访问频次衰减探索 `max(0.05, 0.24 / sqrt(1 + visits / 10))`）；
  5. `socialOnly`：仅开启 `socialFix`（请求有效期放宽至 `2N+4 = 12` 拍、响应优先菜单、交互真实结果回传发起方及线索核对实测信用回传给分享者）；
  6. `combined`：`creditFix + socialFix` 双开；
  7. `combined_dry`：同 `combined`，但断流负对照（`returns: false`，渠不注水，验证建渠确由真实引水回执驱动）。

所有改进严格遵守资源守恒，绝不凭空增发水、石料或莓果，不增加虚构奖励。

## 三、事前可证伪门控

报告全期（4,800 拍）与后半程（2,401–4,800 拍）指标，配对统计统一报告 `mean, SD, SE, 95% t-CI (df=19, t=2.093), paired t, wins/losses/ties, signP, min, max`。

1. `beatFrozen`：`combined` 与 `creditOnly` 相对 `frozen`，全期花园开花数 `blooms` 均需 `mean > 0`、`wins >= 15/20`、`ci95[0] > 0`，且 `combined.opened >= frozen.opened * 0.9`；
2. `expireDrop`：`combined` 全期请求过期率 `expired / asked` 显著低于 `base` 且均值 `< 30%`；
3. `beatBase`：`combined` 相对 `base`，全期花园开花数 `blooms` 与渠水实际使用 `used` 均需 `wins >= 15/20`、`ci95[0] > 0`；
4. `causalDry`：`combined` 相对断流负对照 `combined_dry`，开通数 `opened` 需 `wins >= 16/20`、`ci95[0] > 0`。

另描述性比较 `combined` vs `silent`（检查修复后的定向通信是否相对静默组产生额外开花或他人用水增益）。任何资源守恒断言或等价性断言失败即停止解释。
