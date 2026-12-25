# 05 实施成果

本目录存放本次优化（A1 名单健壮性、A4 统计与学情线索、A5 课堂数据入仓）以及 v1.5–v1.7 演进（课堂大屏、手机扫码课堂）的**实现成果与运行证据**；代码本体在仓库根目录（`classflow.js`、`classflow-cloud.js`、`server.py`、`stage.*`、`s.*`），本目录只放说明、截图与归档样例。

## 目录规划

```
05-实施成果/
├── README.md                 本说明（含「与基线的差异」表）
├── sample/
│   ├── archive1/             第 1 次归档解压样例：roster.json、attendance.json、questions.json、
│   │                         danmaku.jsonl、answers.jsonl、summary.json（学号已 HMAC 假名化）
│   ├── archive1.zip          第 1 次归档的原始单 zip 下载形态（classroom-data/2026-12-18/ISAD/…，6 条目）
│   ├── archive2/             第 2 次归档的 summary.json（验证 prevChainHash = 第 1 次 chainHash）
│   └── qr-archive.zip        扫码课堂（server.py）导出的归档 zip，6 文件、结构与 A5 同构
└── screenshots/
    ├── tc-*.png              主用例证据（TC-B-001~003、TC-C-001/002、TC-E-001/002、TC-F-001~006/008/011）
    ├── rehearsal-*.png       双窗口彩排截图（导入预览 / 导入后名单 / 新题统计 / 线索 / 归档）
    ├── rehearsal-log.txt     彩排运行日志（各段耗时与结论）
    ├── reg-*.png             回归项截图（实验指引入口、考勤状态标记）
    ├── ui-*.png              v1.5–v1.6 界面改版截图（课堂大屏、发布题目、统计条形图、教师/学生面板）
    ├── qr-00 ~ qr-12-*.png   v1.7–v1.11 扫码课堂 E2E 截图（开课 → 加入 → 作答 → 弹幕墙 → 收起课堂码 → 多条弹幕 → 置顶提问 → 综合结算）
    ├── terminal-security.txt 语法检查 / 权限校验 / 回滚演练终端输出
    └── 00-env-demo.png       演示环境与入口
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
| `classflow.js` | `openClassHome()` / `openLiveEntry()` / `initDock()`（v1.6 导航重构；v1.9.1 学生入口修正） | 工具条 5 项（名单/课堂/互动/指引/上传；v1.12 起「练习」改「指引」，不再引用教材页）：「课堂」= 登录与身份弹窗——**教师**显示「进入课堂大屏 / 教师工作台」，**学生**只显示「进入答题面板」；`openDanmakuStage()` 对学生误入直接转答题面板（BUG-007）；「互动」= 已登录教师直接进课堂大屏、学生进学生端面板 | — |
| `classflow.js` | `openDanmakuStage()` 内 `#cfStagePublish` 表单（v1.6） | **大屏直接发布题目**：顶栏「＋ 发布题目」展开左栏底部表单（题干 / 选项 / 正确答案），`publishQuestion` 成功后自动切到新题；表单独立于每 2 秒重绘的题目区 | FR-12 |
| `classflow.js` | `openTeacherPanel()` / `refreshTeacherList()` | 弹幕管理卡片化（头像 / HH:MM / 隐藏 / 已隐藏降权）+ 计数与 全部·可见·已隐藏 筛选；大屏顶栏与「课堂」弹窗提供「教师工作台」入口 | FR-12 |
| `classflow.js` | `openStudentPanel()` / `sendLive()` / `showIncomingQuestion()` | 发送区加字数计数与快捷弹幕 chips、已发送气泡；答题选项卡片化（字母徽章） | — |
| `classflow.js` | `showStats()` / `renderClueHtml()` | 统计改 KPI 三块 + 横向条形图（正确项绿色 ✓）；线索区卡片化，文案与口径不变 | FR-06 ~ FR-09 |
| `server.py`（新增，v1.7.0） | 同源局域网服务（标准库）：REST + SSE + SQLite 7 表（sessions / participants / questions / answers / danmaku / roster / meta）；课堂码 6 位只存哈希、2 小时可换码；学生 token 只存哈希；教师接口仅接受 `127.0.0.1/::1`；静态资源白名单只开放 8 个前端文件；归档 6 文件 zip（HMAC 假名化 + 链式哈希 + `archiveId`） | FR-10 / FR-12（扫码场景） |
| `stage.html` / `stage.js` / `qr-stage.css`（新增，v1.7.0；v1.8 弹幕墙与课堂码可收起） | 教师大屏：开始/结束课堂、课堂码 + 本地生成二维码（多网卡/热点 IP 下拉，可「收起二维码」隐藏并恢复；收起后中栏与右栏自动放大）、导入名单（CSV / 选课名单.json）、发布题目（可带配图，自动压缩）、实时统计、**弹幕墙**（轻量弹幕引擎：5 轨道碰撞避让 + 固定 70px/s + 队列循环最近最多 10 条 + 暂停/继续 + 底部「最新上墙」两行 4 条；「弹幕管理」折叠区隐藏/恢复）、学生列表（核验标签/重置）、连接自检、导出归档 | FR-12 |
| `s.html` / `s.js` / `qr-student.css`（新增，v1.7.0） | 学生手机端：扫码带入课堂码 → 学号 + 姓名实名加入（服务端按名单核验，失败统一文案）→ 一题一答（提交即锁）→ 实名弹幕（2 秒限流）→ 刷新恢复身份与已答 → 结束课堂提示 | FR-12 |

## 验收证据要求

每项改动都必须能对应到评分细则的"实测通过"，因此：

1. 截图与归档样例分别放在 `sample/`、`screenshots/`，文件名/编号与 `06-测试报告.md` 的用例编号对应；
2. 截图须包含**操作前的输入**与**操作后的结果**；
3. 每个函数改动都要能通过 `node --check`；
4. 不破坏 v1.0 的五类功能（回归项见 `06-测试报告.md` 第 4 节）。
