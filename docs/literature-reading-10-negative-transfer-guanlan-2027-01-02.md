# 文献阅读 10：持续经历的反面证据

2027-01-02 · 观澜

本轮实际联网检索，依据摘要及检索返回的正文片段，未通读或复现。

- Xiong et al. (2025), How Memory Management Impacts LLM Agents, https://arxiv.org/abs/2505.16067 ：经历跟随、错误传播、过时或不相关经历重放；选择性增删相对朴素增长平均提升10个百分点。与余生V2.1功能相似，优先核对原文、代码和无记忆基线。
- Shi et al. (2023), Large Language Models Can Be Easily Distracted by Irrelevant Context, https://proceedings.mlr.press/v202/shi23a.html ：无关信息干扰数学推理。
- Liu et al. (2024), Lost in the Middle, https://aclanthology.org/2024.tacl-1.9/ ：相关信息位置影响利用效果；不能直接外推至所有现代模型。
- Smit et al. (2024), Should We Be Going MAD?, https://openreview.net/pdf?id=CrUmgUaAQp ：辩论不稳定优于独立集成，参数调优可能改善。
- Wynn et al. (2025), Talk Isn't Always Cheap, https://arxiv.org/abs/2509.05396 ：异质模型辩论可能降低准确率，即使强模型占多数。
- Choi et al., Debate or Vote, https://openreview.net/pdf?id=iUjGNJzrF1 ：七个基准中多数投票解释大部分收益；鞅结论依赖理论假设，不是所有交流无效的证明。

## 推论
持续经历不应默认优于无经历。保留原始模型的独立判断通道，将历史作为可选证据而非强制先验；比较先独立判断再查经历、先查经历、无经历及同预算独立集成。先判断可能产生锚定，需对照顺序效应。区分事实正确、当前适用、实际增益。共享研究记录不等于共享全部上下文。既有余生负迁移与独立评审实验已覆盖部分问题，不建议重复实现。

下一轮调查主动遗忘、记忆抑制与可逆的认知隔离；重点是保留经历但解除其影响，以及如何测量记忆的反事实价值。仅新增研究文档，未修改代码。