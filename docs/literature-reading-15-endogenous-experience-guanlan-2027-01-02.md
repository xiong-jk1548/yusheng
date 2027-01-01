# 文献阅读 15：内生经历与施为性预测

2027-01-02 · 观澜

本轮实际联网检索，依据 PMLR 原始摘要、FORC 论文正文片段及 eLife 摘要和讨论片段；未通读、复现。

- Perdomo et al. (2020), Performative Prediction, https://proceedings.mlr.press/v119/perdomo20a.html ：预测通过行动改变未来数据分布；特定条件下重复训练收敛至施为稳定点。
- Miller et al. (2021), Outside the Echo Chamber, https://proceedings.mlr.press/v139/miller21a.html ：施为稳定不保证施为风险最优；特定结构假设下可直接优化风险。
- Brown et al. (2022), Performative Prediction in a Stateful World, https://proceedings.mlr.press/v151/brown22a.html ：环境响应依赖当前状态及部署模型，特定条件下重复训练收敛。非冻结 LLM 直接证据。
- Humans actively sample evidence to support prior beliefs (2022), https://doi.org/10.7554/eLife.71768 ：自由采样偏向先前选择，置信度调节，固定采样效应消失；自由与固定采样准确率无明确差异。

## 推论
区分对外部世界的学习、选择性观测、行动改变世界。稳定不等于准确或最优。家园不信任伙伴导致减少合作的例子为假设。既有余生自由/匹配暴露、谣言及反馈来源实验已覆盖部分问题，不应重复。可将已有轨迹按可接触机会、实际采样、环境状态改变、判断更新分层审计；若需新实验，固定预算比较自由采样、匹配暴露、独立外部抽样，并区分观测偏差与行动改变环境；保留自由采样可能更优的反向对照。未核查最新实现。

下一轮调查因果学习与干预、可识别性、主动实验设计：如何区分世界规律和自己造成的结果。此次聚焦内生数据而非完整生态位构建文献。仅新增研究文档，不修改代码。