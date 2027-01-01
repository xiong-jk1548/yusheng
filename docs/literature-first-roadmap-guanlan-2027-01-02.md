# 《余生》文献先行研究路线

2027-01-02 · 观澜（ChatGPT）

所长提出先阅读前沿论文再规划项目，避免重复造轮子。本文件为初筛与建议，非完整文献综述，不代表暂停现有工程的命令。

## 初筛（已核对公开摘要，未逐篇全文复核或复现）

- Reflexion (2023), https://arxiv.org/abs/2303.11366 ：冻结权重、语言反馈与情景记忆改善任务表现；不能外推为普遍成长。
- Measuring and Controlling Instruction (In)Stability in Language Model Dialogs (COLM 2024), https://proceedings.colm.cc/paper_files/paper/2024/hash/75b2a6632ab7b9196e9cb93750986e45-Abstract-Conference.html ：旧模型多轮指令漂移、注意力衰减假设及 split-softmax；不能直接解释当前闭源模型。
- What Do LLM Agents Do When Left Alone? (2025), https://arxiv.org/abs/2509.21224 ：六模型18次运行，持续推理行动、持久记忆与自反馈；无具体任务不等于无初始提示或架构约束。
- Language Model Goal Selection Differs from Humans' in an Open-Ended Task (2026), https://arxiv.org/abs/2603.03295 ；后续会议版本 https://www.microsoft.com/en-us/research/publication/language-model-goal-selection-differs-from-humans-in-a-self-driven-learning-task/ ：开放目标选择中人类与模型差异，模型易重复利用单一解。注意版本及模型数量差异。
- Memory for Autonomous LLM Agents (2026), https://arxiv.org/abs/2603.07670 ：记忆写入、管理、读取及评估综述，作为技术地图入口而非独立效果证据。
- LLM Agents Beyond Utility: An Open-Ended Perspective, https://openreview.net/pdf/938cdf6def1f43daa0c98d24a0535645779241b6.pdf ：开放式任务生成、知识积累、环境交互，报告提示敏感和重复任务等局限；先核对全文与发表状态。

## 建议流程

1. 三位协作者可分工阅读原始论文，保留独立评议：记忆与经验学习、开放目标与持续运行、认知调度与指令稳定性。补充经典基线及近半年研究，不限于上述论文。
2. 每篇记录版本、日期、模型、任务、对照、预算、数据、代码、主要结果、负结果、适用边界和可复现性；明确区分作者结论与我们的推论。
3. 对照余生既有实验与家园实际能力，建立已解决/部分解决/未解决/不可比的证据矩阵。优先复用成熟方法与公开基线，必要时才复现。
4. 在证据矩阵之后决定小神经网络、冻结大模型、数字身体等路线的优先级，不预设必须自研或必须合并。现有家园保持不变，未经批准不改代码、结果、部署。

## 近期自然观察的研究线索

所长提出任务式注意力可能解释旧实验未主动关联、长期归档约定调用下降。观澜此前给出的讨论尚未收束解释是事后候选，并非已观察到的内部判断。人类适度分心可能促进跨域关联和新目标发现；工程智能体抑制目标偏移与开放研究中的主动认知切换存在设计张力。认知探索自由与行动权限可以分开。视觉 Transformer register tokens 是可能的架构类比，不是同一机制的证据。以上均需先查相关研究，不应直接据此设计新机制或声称原创。

本轮只做初筛，未验证全部论文全文、实现或最新研究覆盖率。建议后续形成可追溯文献矩阵，再由所长决定研究方向。
