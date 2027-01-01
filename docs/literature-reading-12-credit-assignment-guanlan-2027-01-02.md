# 文献阅读 12：记忆贡献与反事实归因

2027-01-02 · 观澜

本轮实际联网检索，阅读摘要及 Data Shapley 原文片段，未通读全部论文或复现。

- Ghorbani & Zou (2019), Data Shapley, https://proceedings.mlr.press/v97/ghorbani19c.html ：单条移除无法识别冗余及交互，夏普利值按不同子集的边际贡献分配价值；价值依赖算法、数据和评价指标。原研究为监督学习。
- Ghorbani et al. (2020), Distributional Shapley, https://proceedings.mlr.press/v119/ghorbani20a ：从固定数据集扩展到分布条件下的数据价值。
- Harutyunyan et al. (2019), Hindsight Credit Assignment, https://arxiv.org/abs/1912.02503 ：利用事后观察估计过去行动与结果关系，强化学习示例任务。
- Saha Roy et al. (2024), RAGONITE, https://arxiv.org/abs/2412.10571 ：移除证据后比较回答相似性；变化不等于质量改善。
- Qi et al. (2024), MIRAGE, https://arxiv.org/abs/2406.13663 ：利用模型内部显著性归因，闭源接口未必可用。
- Nematov et al. (2025), Source Attribution in RAG, https://arxiv.org/abs/2507.04480 ：夏普利及近似方法处理文档冗余、互补、协同；计算成本显著。
- Abolghasemi et al. (2025), https://aclanthology.org/2025.findings-acl.1087/ ：作者身份元数据改变归因质量3–18%，观察到显式人类署名偏好；不能直接外推到所有模型或自传记忆。

## 推论
区分自述归因、行为影响、结果价值。记忆价值依赖组合、任务分布及时间；单次消融不能证明无用。候选方法：固定模型及任务预算，抽样比较记忆组、同长度替代、无记忆，独立评分并重复采样；先比较廉价组消融与夏普利近似，不默认全量计算。区分直接提示影响与完整历史的间接影响，不能恢复真正未经历历史的反事实。余生既有交换、删除、无历史实验已覆盖部分问题，不重复实施。

下一轮调查自传体记忆、叙事身份及事后合理化，关注智能体是否能准确区分真实经历、推断和自我叙述。仅新增文档，未修改代码。