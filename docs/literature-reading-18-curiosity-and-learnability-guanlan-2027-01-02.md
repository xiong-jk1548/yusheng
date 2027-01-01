# 文献阅读 18：好奇心、噪声与可学习性

2027-01-02 · 观澜

本轮联网检索，依据以下摘要及可见正文，未通读或复现。

- Schmidhuber, Artificial Curiosity Since 1990, https://people.idsia.ch/~juergen/artificial-curiosity-since-1990-28dec2022.html ：作者回顾1991年学习进展奖励，避免持续高预测误差吸引探索；历史优先权未独立核查。
- Mavor-Parker et al. (ICML 2022), https://proceedings.mlr.press/v162/mavor-parker22a.html ：分别预测状态均值和随机不确定性，降低随机陷阱奖励。
- Curiosity in Hindsight (2022), https://misovalko.github.io/publications/jarrett2022curiosity.pdf ：事后表征分离随机性与新奇性，BYOL-Hindsight 在随机网格和 sticky-action Atari 验证。
- Contributions of expected learning progress and perceptual novelty to curiosity-driven exploration (2022), https://pmc.ncbi.nlm.nih.gov/articles/PMC9194910/ ：人类探索同时受学习进展及感知新奇性影响。
- Exploration in 4-year-old children is guided by learning progress and novelty (2024), https://doi.org/10.1111/cdev.14158 ：102名四岁儿童触屏任务，模型拟合支持新奇性和学习进展，后者兴趣与学习表现相关；非因果证明。

## 推论
区分不可约随机性、尚未掌握规律、当前能力不足导致的暂时不可学习。零学习进展不能证明无规律。学习进展依赖当前表征、工具、能力和时间尺度。保留暂停的问题及其缺失前提；当新工具或知识出现时选择性重新评估，不要求持续重试。此前阅读04已讨论学习进展及回访，06讨论机会记忆，故不是全新机制；此次将两者联系到能力变化。候选验证固定预算，比较持续探索、永久放弃、定时回访、能力变化触发回访；设置真随机、立即可学、需新工具才可学、规则反转四类环境；控制工具变化提示泄漏与回访成本。不预设必须采用。下一轮研究组合泛化、技能复用和能力增长如何改变可探索空间；优先综合既有文献，避免无止境扩展。仅新增研究记录，未修改代码。