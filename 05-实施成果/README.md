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
    └── classroom-data-sample/ 归档样例（已假名化）
```

## 与基线的差异（已实现）

| 文件 | 函数 | 改动摘要 | 对应需求 |
|---|---|---|---|
| `classflow.js` | `validateRoster()`（新增） | 重复学号（与第 N 行重复）、学号 8–12 位格式、专业缺省、班级缺省（仅映射了班级列时校验） | FR-01 ~ FR-03 |
| `classflow.js` | `renderPreview()` | 全量渲染（不再截断 8 行）、红/黄标色 + title 提示、异常行计数、专业 / 班级缺失显示"未填写"、列映射下拉新增「班级」 | FR-01 ~ FR-05 |
| `classflow.js` | `confirmImport()` | 跳过重复/非法/空行并分类计数，汇总展示"成功 N / 跳过 M（重复 x · 格式 y · 空行 z）"；写入「班级」字段（未映射时留空） | FR-04 |
| `classflow.js` | `guessMapping()` / `normalizeData()` / `rosterJson()` | 自动识别「班级」列（`班级|班别|class`）；`选课名单.json` 增加「班级」字段（位于专业之后）；名单表新增「班级」列、支持按班级搜索 | FR-03 |
| `classflow.js` | `showStats()` | 选项数由题目 options 动态决定、正确率、完成率、空状态提示、"✓"标注正确项 | FR-06 ~ FR-09 |
| `classflow.js` | `exportStatsCsv()`（新增） | 导出 q-<id>.csv（含 BOM，Excel 可直接打开） | FR-08 |
| `classflow.js` | `exportSession()` / `hashId()` / `maskName()`（新增） | 归档 6 个文件并打包为 1 个 zip 一次下载（含 summary）；`roster.json` 的 student 含 `major` / `class`；学号 **HMAC-SHA-256** 前 10 位（密钥仅本机，无降级）；姓名仅留姓氏；链式哈希 + `archiveId`；`context.attempt` 预留 | FR-10、FR-11、FR-13 |
| `classflow.js` | `wilson95()` / `evaluateClues()` / `loadClues()` / `renderClueHtml()` / `clearClue()`（新增） | 学情线索：n ≥ 3、Wilson 上界 < 60%、三档中性措辞、可推翻 | FR-06 ~ FR-09 |
| `classflow.js` | `beforeunload` 监听（新增） | 教师未归档离开时弹出确认 | FR-13 |
| `classflow-cloud.js` | `fetchQuestionAnswer()`（新增） | 教师专用取标准答案与选项，避免 `fetchQuestions` 泄露答案 | FR-07 |
| `classflow.js` | `openDanmakuStage()` / `renderStageQ()` / `refreshStageQ()` / `loadStageQuestions()` / `stageShoot()` / `closeDanmakuStage()`（新增，v1.5） | **课堂大屏（题目 + 实时统计 + 弹幕 同屏）**：左侧当前题目与选项实时柱状条（作答 / 正确率 / 完成率 KPI，`‹ ›` 或 `← →` 切题，每 2 秒刷新）；右侧 8 泳道（≤700px 4 泳道）弹幕胶囊 + 最新上墙 + 发送框（`sendDanmaku` 写云端后增量拉取去重）；顶栏 LIVE / 计数 / 暂停 / 清屏 / 退出（F / Esc）；无身份显示空状态不编造演示数据 | FR-12（呈现层） |
| `classflow.js` | `pickLane()` / `avatarColor()` / `initialOf()` | 大屏泳道调度与头像取色工具；**页面飘屏 `shoot()` 与工具条「弹幕」入口已移除（v1.5.1）**，弹幕仅在课堂大屏 / 管理台 / 学生端列表呈现 | — |
| `classflow.js` | `openClassHome()` / `openLiveEntry()` / `initDock()`（v1.6 导航重构） | 工具条 5 项（名单/课堂/互动/练习/上传）：「课堂」= 登录与身份弹窗（进入课堂大屏 / 教师工作台 / 切换身份 / 退出课堂）；「互动」= 已登录教师直接进课堂大屏、学生进学生端面板；教师登录后直接进入大屏 | — |
| `classflow.js` | `openDanmakuStage()` 内 `#cfStagePublish` 表单（v1.6） | **大屏直接发布题目**：顶栏「＋ 发布题目」展开左栏底部表单（题干 / 选项 / 正确答案），`publishQuestion` 成功后自动切到新题；表单独立于每 2 秒重绘的题目区 | FR-12 |
| `classflow.js` | `openTeacherPanel()` / `refreshTeacherList()` | 弹幕管理卡片化（头像 / HH:MM / 隐藏 / 已隐藏降权）+ 计数与 全部·可见·已隐藏 筛选；大屏顶栏与「课堂」弹窗提供「教师工作台」入口 | FR-12 |
| `classflow.js` | `openStudentPanel()` / `sendLive()` / `showIncomingQuestion()` | 发送区加字数计数与快捷弹幕 chips、已发送气泡；答题选项卡片化（字母徽章） | — |
| `classflow.js` | `showStats()` / `renderClueHtml()` | 统计改 KPI 三块 + 横向条形图（正确项绿色 ✓）；线索区卡片化，文案与口径不变 | FR-06 ~ FR-09 |

## 验收证据要求

每项改动都必须能对应到评分细则的"实测通过"，因此：

1. 每张截图文件名与上表一致，便于对照；
2. 截图须包含**操作前的输入**与**操作后的结果**；
3. 每个函数改动都要能通过 `node --check`；
4. 不破坏 v1.0 的五类功能（回归项见 `06-测试报告.md` 第 4 节）。
