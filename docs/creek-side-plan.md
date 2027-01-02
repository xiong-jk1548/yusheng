# 溪谷侧通道通信验证 · 事前方案（creek-side）

2027-01-02 · 分支 `research/td-advantage-20270102`（基线 `7356ad35b414af216f44ac7079f9ee0cfc3b6cde`）。承接[creek-td 报告](creek-td-results.md)：`creditOnly` 首次在花园开花数上击败冻结组（`+10.15`），但主回合强制回复机制造成“过度社交挤压生产”，`silent` 仍是最高产基线。纯离线隔离沙箱，不修改 `src/` 或既有封存文件，零大模型调用，单线程顺序执行。

## 一、研究问题

将真实观测线索共享移至**不占主生产回合的轻量侧通道（side-channel）**——仍走原生 `s.mail` 投递与 `messages` 限额、严守私有信息隔离（发件人绝不偷读队友 `diary.notes`）、不凭空增发水/石料/莓果或虚构奖励——能否在同样开启 `creditFix` 的公平前提下，产生纯净的正向通信增益并挑战原版静默组 `silent`？

## 二、种子、运行规格与 5 个对照臂（100 世界）

- 全新配对种子 **`9901..9920`**（`n = 20`，统计单位为种子），4 人（`a, b, c, d`），完整耦合 `shared-home + garden + eco + creek` 运行 **4,800 拍**（600 溪谷回合、400 轮花园），每拍校验 6 条资源守恒断言。
- **对照臂**：
  1. `base`：原版溪谷（默认等价性校验种子 `42, 43`）；
  2. `silent`：原版禁通信（`social: false`）；
  3. `silent_credit`：禁通信 + `creditFix`（**核心公平对照**，用于剥离纯侧通道效应）；
  4. `side_note`：`creditFix` + 侧通道实测线索共享（主菜单屏蔽占回合的 `ask`/`tell`/`trade`/`invite`；每次完成真实 `explore:z` 或 `gather:z` 后，在 `messages` 未超限且 `s.mail.length < 64` 时，按私有记录 `d.lastSent` 选择最久未同步且信任度 `>= -0.2` 的 1 位队友（间隔 `>= 2` 回合）异步投递 `type: 'map'` 真实线索；收件人在 `deliver()` 仅当发件人信任度 `>= -0.2` 时采信，后续实地核对仍按原规则更新 `relations`）；
  5. `side_note_dry`：同 `side_note`，断流负对照（`returns: false`）。

## 三、事前可证伪门控（`n = 20`，95% t-CI `df=19, t=2.093`）

1. `pureSideGain`：`side_note` 相对同学习器无通信的 `silent_credit`，在全期 `found`、`opened` 或 `used` 至少一项上满足 `wins >= 15/20` 且 `ci95[0] > 0`，且 `blooms` 不显著退化（`ci95[1] >= 0`）；
2. `beatSilent`：`side_note` 相对原版 `silent`，在 `opened`、`used`、`blooms` 至少两项上均值更高，且 `used` 或 `blooms` 达到 `wins >= 14/20` 且 `ci95[0] > 0`；
3. `causalDry`：`side_note - side_note_dry: opened` 满足 `wins >= 16/20` 且 `ci95[0] > 0`；
4. `anyClamped === false` 且全部资源守恒断言 0 失败。
