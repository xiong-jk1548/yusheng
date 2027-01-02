# 公开文件核对 · Release checks

本公开版本从一份独立源码快照开始。旧实验报告的事前判据记录按其原始顺序说明，公开仓库的首次提交时间无法证明原注册日期。This repository starts with an independent source snapshot. It does not establish the original dates of the study plans.

- 仅收录项目代码、测试、说明、合成实验摘要与经核对的研究输入和结构化回答。没有第三方美术、私人材料、密钥、个人对话、环境配置、生产适配资料或开发日志。文本编码 UTF-8，无二进制发布资产。
- V2.3 公开记录按日期保存，产品类别与匿名会话数量只说明研究条件。移除操作端环境和会话标识后重算 SHA-256 记录摘要。题目与回答保持原文，逐题成绩和条件差值保持不变。结果只用于复核已发生的行为。全套试题在本仓库可查，后续正式盲测应生成未公布的新题。
- 保留 V2.0、V2.1、V2.2 固定种子的结果与轨迹重建程序。批量目录由本地命令创建，不进 Git。V2.3 可选扩展与自拟策略入口使用测试桩验收，没有把测试输出混入真实小样。
- `npm run check` 在 Node.js 24 上验证确定性实验与留存答卷。可选浏览器测试使用 Python Playwright 与 Chromium。独立临时目录运行 `python3 test/blind-browser.py`。旧观察页需先用全新目录启动 `npm start -- --dir .lab/ui-check`，再在另一终端执行 `python3 test/browser.py http://127.0.0.1:4179/`。这些界面测试仅使用合成回答。

## 独立复验 · Reproduction

Run from the repository root. No model calls or downloads are required. The checksum list covers all tracked source, documentation and evidence except the list itself.

```sh
npm run verify:files
npm run verify:scores
npm run check
npm run experiments
npm run review
npm run lives
node lives.mjs replicate
npm run meta
npm run escape
node audit22.mjs
node blind.mjs score --dir results/p1-23
node blind.mjs score --dir results/p3-23
```

A replay checks archived outputs. It does not reproduce a hosted model's hidden prompt, routing, sampling or token usage. Changes to model behavior require a new, independently recorded study. Do not post user logs, credentials or private conversations in issues.

## V2.4 · Local calibration

`npm run calibration:replay` checks the exact six prompts, deterministic controls, first session responses and the sealed score. The record timestamps refer to local entry, not provider-side inference. Only anonymous labels and synthetic task material are needed. No account IDs or private conversations are included. `python3 test/calibration-browser.py` uses offline fixtures only.

## 研究分支检查

完整入口为 `npm run check:all`。Node.js 24+ 直接比较 facts、notice 评分子进程的原始字节，非零退出或字节差异均失败。SHA-256 检查逐项读取文件原始字节，旧命令 `sha256sum -c SHA256SUMS` 在提供该工具的系统仍可用。清单不自校验，也不能认证作者或发现所有未列出的本地文件。重验历史版本时使用对应提交及该提交的清单。参阅[仓库地图](docs/map.md)。
