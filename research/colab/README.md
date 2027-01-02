# 首轮小语言模型标定（龙龙 · 2027-01-02）

使用 [Colab Notebook](yusheng_calibration.ipynb)，默认 Qwen3.5-2B / FP16 / 非思考 / greedy，备选 Qwen3-1.7B。同一运行目录锁定精确 HF revision、历史题目、模板、版本、GPU、生成配置和逐次记录哈希。

点击 Colab 文件中的「全部运行」并选择 T4；首次挂载 Drive 需要用户授权。默认保存到 MyDrive/yusheng/qwen35-2b-baseline-v1。保存后下载结果 ZIP 回传。重复运行同目录将复用已存答卷，拒绝不同配置。不同模型或全 dispatch 对比使用新 RUN_NAME。

首轮复用 d1192b48a74b59cfe136b485f48b4d931eb8f446 的 fact、notice 和 dispatch 中性两卷（26 次生成，14 个会话）。fact/notice 的两轮输入依次加入该会话首答，跨会话完全隔离。题目已公开，不是新盲测。不得将格式不合格或截断视为认知结论。原评分实现的输入标签及规则转写到 Python 用于逐题诊断，标签不进入推理输入。原 fact/notice 遇格式错停止；本笔记本为能力诊断逐卷继续并标记无效，不能直接当原采样复刻。dispatch 原格式严格，无自动纠偏。仅提供标定工具，不含权重更新或新结果。

测试：`python research/colab/test_notebook.py`（标准库，26 次 mock、上下文隔离、重复运行不生成、历史正确答案评分、存档异常拒绝、全部单元语法）。实际 Qwen3.5-2B 权重加载、Colab T4 算力与生成效果尚待所长首次执行。Qwen 官方模型卡：https://huggingface.co/Qwen/Qwen3.5-2B 。旧有 Qwen3-1.7B 手动冒烟已由所长在 T4 成功执行，但并非本 notebook 的实机验收。
