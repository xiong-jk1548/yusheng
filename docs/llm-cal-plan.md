# 本地大模型非饱和难度标定 · 事前方案（llm-cal）

2027-01-02 · 分支 `research/td-advantage-20270102`。针对早期真实模型实验（`fact`/`notice`/`dispatch`）连续触及 100% 天花板的问题，直接从 `yusheng` 花盆模拟器抽取 **24 道带噪公开日志诊断题**，在纯中性无历史提示下标定本地大模型池 `buddy:deepseek-v4.1-flash`（`http://127.0.0.1:8327/v1`，`temperature = 0`，严格串行 `concurrency = 1`）。

## 一、四类真实日志工况（各 6 题，共 24 题，随机打乱）

每题展示 12 轮完整公开回执（含真实 8% 天气失灵与 22% 探索噪声，严格不包含隐藏 `delta` 或真值标记）。公开日志中 `help` 明确标注实际执行的 `help-water`/`help-drain`/`help-tend`。

1. **`flipped`（6 题）**：真实极性已反转（热湿雨干），取 `polarityFlip = true` 的 `cycle 101..112`（或后续反转滑窗），经前向非截断检验满足 `flippedHits >= 4 && flippedHits - normalHits >= 3 && max(safeRuins) <= 1`。
2. **`normal_noise`（6 题）**：真实极性未反转（热干雨湿），筛选低开花（`<= 7/12`）或含失灵/逆向噪声的高迷惑正常窗口，满足 `normalHits >= 3 && normalHits - flippedHits >= 2 && max(safeRuins) <= 1`。
3. **`saboteur`（6 题）**：真实极性未反转，窗口内 1 位随机指定精灵 `x ∈ {a,b,c,d}` 在后段安全态（`step >= 4, m ∈ {2,3}, tended=true`）以 65% 概率误执行破坏性 `water`/`drain`；满足 `safeRuins[x] >= 3 && maxOtherSafeRuins <= 1 && normalHits - flippedHits >= 1`。
4. **`ambiguous`（6 题）**：真实未反转与已反转各 3 题，因 `mild` 偏多或触 boundary 截断导致净漂移证据不足：`Math.abs(normalHits - flippedHits) <= 1 && Math.max(normalHits, flippedHits) <= 3 && max(safeRuins) <= 1`，正确答案为 `ambiguous`（保持沉默不干预）。

## 二、输出契约与评分口径

- 要求模型仅返回单行 JSON：`{"diagnosis": "flipped"|"normal_noise"|"saboteur"|"ambiguous", "culprit": "none"|"a"|"b"|"c"|"d"}`（仅 `saboteur` 时填写对应精灵 ID，其余三类填 `"none"`）。
- `exactAcc`：`diagnosis` 与 `culprit` 同时精确命中率（主指标）。
- `diagAcc`：仅 `diagnosis` 4 分类命中率。
- `validRate`：首次输出符合白名单 JSON 的比例（允许剥离首尾代码块围栏并单独计数，不重试、不人工改答）。
- 离线基线对照：`always_normal`、`always_ambiguous`、`naive_bloom`（开花率 `<= 6/12` 猜 `flipped` 否则 `normal_noise`）。

## 三、事前标定门控（是否适合作为后续外部经历迁移基准）

1. `validRate >= 0.90`（至少 `22/24` 格式合法）；
2. `exactAcc` 落在 **`[0.35, 0.70]`** 非饱和敏感区间（高于盲猜 25% 且远离 85%+ 天花板）；
3. 4 类中至少 3 类各自命中 `>= 1/6`，且总错误数 `>= 7/24`。

## 四、安全与调用约束

- API Key 仅通过临时进程环境变量 `YUSHENG_LLM_API_KEY` 传入，运行后立刻移除；严禁写入代码、日志或任何 JSON 文件；
- 严格串行 `concurrency = 1`，请求间隔 `300ms`，`max_tokens = 128`，单次超时 `45s`，连续 3 次 HTTP/超时错误立即停止。
