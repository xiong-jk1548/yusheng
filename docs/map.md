# 余生 · 仓库地图

2027-01-02 · 研究分支 `research/goal-formation-20270101`。Node.js 24+，仓库根目录运行，离线验证免密钥、免安装。提交号用于定位材料；包版本 2.4.0 不能表示网站部署进度。
[Windows 固定版本复验与独立审阅](antigravity-replication-2027-01-02.md) · 外部报告转述，含未独立复验的探索诊断。


## 运行家园

| 目的 | 入口 | 验证范围 |
|---|---|---|
| 看精灵行动与反馈 | `npm run home` → [本地页面](http://127.0.0.1:4184/) · [说明](nursery.md) | [本地入口](../home.mjs)、[轻代理](../src/nursery.mjs)，合成伙伴，由操作者推进 |
| 接入已有宿主 | [共享世界](../src/shared-home.mjs) · [服务端约定](shared-home.md) · [渲染接口](home-stage.md) | 宿主负责事务、时钟、身份、私有档案和美术。此仓库不能独立验证线上部署 |
| 查看世界机制 | [花盆](../src/garden.mjs) · [工坊](../src/ecology.mjs) · [溪谷](../src/creek.mjs) | [花盆](garden.md)、[工坊](ecology.md)、[溪谷](creek.md)都有离线验收。分账候选未接入 |
| 观察历史实验 | `npm start` · `npm run blind` · [人工转接](blind.md) | 前者打开冻结模型实验室，后者做人工转接。复核留存答卷无需再请求模型 |

## 小参数语言模型研究

- [Colab 首轮标定](../research/colab/README.md)：冻结权重；复用历史题目，默认 Qwen3.5-2B，尚待 GPU 实测。

## 当前小决策模型研究

复验命令均为 `npm run` 后接表中名称。

|封存点|研究问题与结论|程序 / 记录 / 复验|
|---|---|---|
|ae3268a|[组合泛化](mapping-results.md)改善，花盆净值降低|[运行器](../mapping-study.mjs) · [数据](../results/mapping/) · `mapping:replay`|
|6aa466c|[单步贡献](credit-results.md)随伙伴能否补做而变|[代码](../research/credit/) · [数据](../results/credit/) · `credit:replay`|
|fc50dab|[行动排序](rank-results.md)未稳定胜过均值，个人与全体改变效果不同|[代码](../research/rank/) · [数据](../results/rank/) · `rank:replay`|
|861be58|[轮换分账](allocation-results.md)仍有成本转移，重复记账放大损失的证据不足|[代码](../research/allocation/) · [数据](../results/allocation/) · `allocation:replay`|
|f4e8367|[学习器与反馈交叉](factor-results.md)中原表在三种目标下均领先|[代码](../research/factor/) · [数据](../results/factor/) · `factor:replay`|
|f1c1c39|[经验共享范围](spill-results.md)中分区胜全局，未过替换原表的门槛|[代码](../research/spill/) · [数据](../results/spill/) · `spill:replay`|
|7962fb9|[同起点持续更新](fork-results.md)固定经历各胜一半，闭环未过升级线|[代码](../research/fork/) · [数据](../results/fork/) · `fork:replay`|

**停止点。** [本轮判据](fork-plan.md)要求同经历诊断和实际闭环同时通过。未通过，保留原表。即使离线达标，进入宿主前仍需隔离试验，验证存档升级和回滚、跨实例互斥、无访客推进、资源上限和私有日志边界。合成数据不能回答真实访客互动的长期影响。

## 历史证据与里程碑

- 54a583f · [V2.0](research.md)、[三种人生](lives.md)、[V2.2](meta.md)为规则机制研究。[V2.3](blind.md)开始人工转接与小样记录。
- e4aed2e · [V2.4](calibration.md)测出人为恢复的策略差异。d08eb18、f1405e2、23a575a 分别保存[事实判断](fact-results.md)、[觉察](notice-results.md)、[适时调用](dispatch-results.md)，小样触及天花板。
- 345d644、3969a4e · 共享工坊与溪谷。a392063 · [兴趣三轮](overview.md)封存。f50dbdc · [判断更新](revision-results.md)，本次核对的 main 到此。其后的[复核](probe-results.md)、[六项实验](series-results.md)、[适用性](applicability-results.md)、[停滞恢复](recovery-results.md)及上表是本研究分支记录。
- 历史根脚本及相对路径原位保留。按[详细导览](overview.md)找证据，按 [package.json](../package.json) 找命令。研究代码也分布在 src 中，例如 [mapping.mjs](../src/mapping.mjs)；目录名不代表已接入。新专题优先按 research/专题 与 results/专题 配对。

## 验证

`npm run verify:files` 逐项检查 [SHA256SUMS](../SHA256SUMS)，`npm run verify:scores` 按字节比较两套封存答卷的评分输出。`npm run check` 是早期检查集，`npm run check:all` 包含该集、后续回放与上述两项检查，可能耗时数分钟。Windows PowerShell 若限制脚本可用 npm.cmd。校验使用 Node 内置库，不依赖 cmp 或 sha256sum。保留 LF，勿把已封存文件转换为 CRLF。若旧工作树行尾不一致，优先在新克隆复查。Linux 已验证，尚未在原生 Windows 运行全套。详见[公开与复验边界](../PUBLICATION.md)。
