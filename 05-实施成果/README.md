# 05 实施成果

本目录存放本次两项优化（A1、A4）与加分项（A5）的**实现成果与运行证据**。

## 目录规划

```
05-实施成果/
├── README.md                 本说明
├── classflow.js              改造后的主逻辑（与基线 diff 见下）
├── classflow-cloud.js        改造后的云端与身份（如涉及）
├── screenshots/              运行截图
│   ├── import-duplicate.png  重复学号标红
│   ├── import-invalid.png    非法学号行号提示
│   ├── import-summary.png    导入汇总
│   ├── stats-ratio.png       选项占比
│   ├── stats-accuracy.png    正确率
│   ├── stats-empty.png       空状态
│   ├── stats-csv.png         CSV 导出
│   └── archive-files.png     归档文件结构
└── samples/
    ├── roster-bad.csv        含 3 类错误的测试名单
    ├── q-001.csv             统计导出样例
    └── classroom-data-sample/ 归档样例（已脱敏）
```

## 与基线的差异（待实现后填写）

| 文件 | 函数 | 改动摘要 | 对应需求 |
|---|---|---|---|
| `classflow.js` | `parseRosterText()` | 增加重复学号检测、格式校验 | FR-01、FR-02 |
| `classflow.js` | `renderPreview()` | 标红/标黄、行号提示、缺省专业 | FR-03 |
| `classflow.js` | `confirmImport()` | 成功/跳过汇总 | FR-04 |
| `classflow.js` | `showStats()` | 占比、正确率、CSV、空状态 | FR-05 ~ FR-08 |
| `classflow.js` | `exportSession()`（新增） | 归档 6 个文件 | FR-09、FR-12 |
| `classflow-cloud.js` | `checkTeacherCode()` | 一次性码 + 哈希校验 | FR-11 |

## 验收证据要求

每项改动都必须能对应到评分细则的"实测通过"，因此：

1. 每张截图文件名与上表一致，便于对照；
2. 截图须包含**操作前的输入**与**操作后的结果**；
3. 每个函数改动都要能通过 `node --check`；
4. 不破坏 v1.0 的五类功能（回归项见 `06-测试报告.md` 第 4 节）。
