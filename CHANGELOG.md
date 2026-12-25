# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格；版本号自基线起递增。

## 验证命令与结果（各版本实测）

| 命令 | 覆盖版本 | 结果 |
|---|---|---|
| `node --check classflow.js` / `classflow-cloud.js` / `app.js` | 1.1.0 → 1.3.2 | 全部 OK（见 `05-实施成果/screenshots/terminal-security.txt`；`app.js` 已于 1.12.0 随教材内容移除） |
| `node tests/privacy.test.js` | 1.2.0 → 1.3.2 | 18 通过 / 0 失败（HMAC≠无盐哈希、Wilson 区间、线索分档） |
| `node tests/roster.test.js` | 1.2.0 → 1.3.4 | 24 通过 / 0 失败（1.3.4 起新增 8 条班级断言；之前为 16） |
| `node tests/teacher-code.test.js` | 1.1.0 → 1.3.2 | 11 通过 / 0 失败 |
| `tests/e2e-run.js`（Playwright + Edge） | 1.3.1 → 1.3.2 | 21 PASS / 0 FAIL / 1 SKIP（23 条用例） |
| `tests/e2e-rehearsal.js` | 1.3.1 → 1.3.2 | 双窗口彩排通过（新题 1 份、57%、线索李娜、归档指纹） |
| `python tests/test_server.py` | 1.7.0 | 10 项全部通过（含 SSE 与归档 zip） |
| `tests/e2e-qr.js`（扫码课堂） | 1.7.0 | 22 PASS / 0 FAIL |
| `05-实施成果/sample/archive1.zip` → `zipfile.testzip()` | 1.3.2 | 6 条目，CRC 校验通过 |
| `python demo_launcher.py --selftest` | 1.3.2 → 1.7.1 | 语法 6 项（`py_compile` 2 个 Python + `node --check` 5 个 JS）+ 53 条 JS 单测 + 10 项后端单测全部通过 |
| `tests/e2e-run.js` | 1.7.1 | 21 PASS / 0 FAIL / 1 SKIP（复跑一致） |
| `tests/e2e-qr.js` | 1.7.1 | 22 PASS / 0 FAIL（复跑一致） |
| `tests/e2e-qr.js` | 1.8.0 | **24 PASS / 0 FAIL**（新增：弹幕墙多条同屏、课堂码面板收起/恢复） |
| `python tests/test_server.py` | 1.9.0 | 10 项通过（含题目配图校验与回传） |
| `tests/e2e-qr.js` | 1.9.0 | **24 PASS / 0 FAIL**（发题含配图：自动压缩预览、大屏与手机均显示 320×150） |
| `python tests/test_server.py` | 1.11.0 | **11/11**（新增置顶提问加分/相似度/结算/归档假名化） |
| `tests/e2e-qr.js` | 1.11.0 | **28 PASS / 0 FAIL**（新增置顶提问加分、综合结算、结算 CSV、结束自动结算） |
| `tests/e2e-rehearsal.js` | 1.9.1 | 第 6 遍通过（含学生「课堂」入口回归：仅「进入答题面板」，答 #6 统计 1 份） |
| `tests/e2e-run.js` | 1.12.0 | **21 PASS / 0 FAIL / 1 SKIP**（移除教材页、精简 style.css 后复跑一致） |
| `tests/e2e-regression.js` | 1.12.0 | 通过（R5 打开「实验指引」弹窗；无教材链接） |
| `tests/e2e-rehearsal.js` | 1.12.0 | 第 7 遍通过（独立实验站，无教材依赖） |
| `python demo_launcher.py --selftest` | 1.12.0 | 全过（语法 4 JS + 2 Python + 53 条 JS 单测 + 11 项后端单测） |

> 各条目的「改动文件 / 改动原因」见下；逐版本验证结果亦见 `06-测试报告.md`。

## [1.12.0] - 2026-12-25

### 变更（按要求移除全部原教材内容，改为独立实验站；补充改进方向说明）
- **移除原教材内容**
  - 删除 `html教材/`（ch01–ch09、index、lab-redesign、project-packs、课程实验环境 共 13 个教材页面）与 `app.js`（教材交互脚本：术语浮窗 / 进度 / 导出 PDF）
  - 重写根 `index.html`：由教材跳转页改为**独立实验站导航页**（四个实验入口：demo.html / tests/harness.html / stage.html / s.html；启动方式；文档索引；明确声明仓库不含原教材内容）
  - `style.css`：删除第 1–401 行教材页面样式（门户、章节布局、术语浮窗、课件画廊等），只保留 `:root` 基础变量 + 基础排版 + 全部 `.cf-*` ClassFlow 样式（938 → 559 行）
  - `demo.html`：移除 `<script src="app.js">`、教材提示与教材链接；改为独立演示台说明
  - `demo_launcher.py`：`--selftest` 语法检查去掉 `app.js`（4 个 JS + 2 个 Python）
- **ClassFlow 不再依赖教材页**
  - `classflow.js`：删除 `baseHref()` / `isHomepage()` 与教材首页自动弹导入逻辑；工具条「练习」（指向教材九章）改为「**指引**」（`openGuide()`，`data-cf="practice"` 保留）——打开仓库内「实验指引」弹窗：A1/A4/A5、手机扫码课堂、弹幕墙、测试与证据 6 张卡片 + 「打开名单导入」按钮，不引用任何教材页面
- **新增 `改进方向说明.md`**：对照作业要求（四个重点方向 + A1/A4/A5 + 加分项）逐项说明六个改进方向（名单健壮性、统计与学情线索、数据入仓与隐私、考核公平性与智能性、课堂交互与多端可用性、质量保障），附「改进方向总览表」与「仓库独立性与直接实验方式」
- **文档同步**：`README.md`（仓库独立性声明、改进方向表、快速开始/目录结构/交付物索引/许可）、`01`（Won't 论证与移除说明）、`02`（方向 4 去向）、`03`（静态资源承载内容）、`04`（导航 5 项、去教材页措辞）、`06`（回归 R5/R6）、`07`（运行方式/Pages/版权检查）、`05-实施成果/README.md`、`DEMO-CHECKLIST.md`、`SUBMISSION.md`、`docs/ui-redesign-plan.md`
- `server.py` `VERSION` 1.11.0 → 1.12.0

### 验证
- `python demo_launcher.py --selftest`：全部通过（53 条 JS 单测 + 11 项后端单测）
- `tests/e2e-run.js`：21 PASS / 0 FAIL / 1 SKIP；`tests/e2e-regression.js`：R5 打开「实验指引」弹窗；`tests/e2e-rehearsal.js` 第 7 遍通过
- 无头浏览器冒烟：`/` 返回 200（独立实验站导航，4 个入口链接正确）；`demo.html` 文本不含「html教材 / 数字教材」；`tests/harness.html` 指引弹窗 6 张卡片、0 页面错误
- 刷新截图 `05-实施成果/screenshots/reg-practice.png`（新「实验指引」弹窗）

## [1.11.0] - 2026-12-25

### 新增（弹幕置顶提问加分 + 综合结算；在线分降权；名单支持 Excel/GBK）
- **弹幕置顶提问（加分机制）**（`server.py` / `stage.*` / `s.*`）
  - 后端新增 `bonus`、`bonus_awards` 表；`POST /api/bonus`（教师）：提问、标准答案、相似度阈值（默认 90%）、名额（默认前 10）、每次加分（默认 1）；`POST /api/bonus/close` 撤下（已记加分保留）
  - 判定：学生发弹幕后服务端归一化（NFKC、小写、去空白/标点）与标准答案比较——相同或包含答案记 100%，否则 `1 - 编辑距离/较长长度`；达到阈值、名额未满且该生未命中过 → 记 `rank = 已命中 + 1`（同一学生同一题只加一次，防刷）；`POST /api/danmaku` 响应带 `bonus` 数组
  - 大屏：弹幕墙「＋置顶提问」表单、置顶条（答案 / 阈值 / 加分 / 已命中 n/N / 撤下）；学生手机：顶部置顶提问卡片（**只下发提问，绝不下发答案**），命中时 toast「回答命中置顶提问：+N 分（第 k 名）」；SSE 新增 `bonus` 事件
- **综合结算（随堂题 + 弹幕 + 在线）**
  - 总分 = 随堂题答对（每题 1 分）+ 弹幕置顶加分 + 在线参与分（**满 60 秒 0.2 分封顶、按秒折算**）；`participants.online_seconds` 通过心跳间隔累加（≤15 秒才计，单次 ≤10 秒）
  - **在线分为什么定 0.2**：参考高校形成性评价/平时分通行做法——出勤通常只占平时分 5%–20%（外国语学院例：出勤 5%–20%、课堂参与 20%），且多份研究/教务文件强调「重学习证据与参与质量、轻纯出勤」，避免挂机得高分；故在线只作参与门槛，不与答对等权（0.2 分 / 每题 1 分）
  - 大屏顶栏「加分结算」：表格列出 答题分 / 弹幕加分（命中次数）/ 在线分（秒数）/ 总分 + 规则区 + 置顶提问命中名单；支持「导出结算 CSV」（`bonus-<room>-<date>.csv`，BOM）；**结束课堂自动弹出结算**
  - 归档 `summary.json` 增加 `bonus`（提问、命中名单、学生三项得分；学号 HMAC 假名、姓名留姓）
- **名单识别修复**（`stage.js`）：大屏「导入名单」支持 **Excel `.xlsx/.xls`**（加载 `vendor/xlsx.full.min.js`，已加入静态白名单第 8 个文件）、**CSV（UTF-8 / GBK 自动判定）**、`选课名单.json`；自动定位表头「学号 / 姓名」列（允许表头前有标题行、学号为数字、含序号/专业/班级等列；无表头时自动找 8–12 位数字列）
- `server.py` `VERSION` 1.10.0 → 1.11.0

### 测试
- `tests/test_server.py` 新增第 11 项 `test_bonus_similarity_and_settlement`（相似度、命中第 1 名、超名额/重复不加、学生视图不含答案、结算三项、归档假名化）→ **11/11 通过**
- `tests/e2e-qr.js` 新增 4 条：置顶提问加分（学生端不含答案 / 命中 +1 分 / 超名额不加）、综合结算（张伟 1+1+0.03=2.03；李娜 0.02）、结算 CSV、结束课堂自动弹出结算 → **28 PASS / 0 FAIL**；新增截图 `qr-11-bonus-pin.png`、`qr-12-settle.png`
- 名单识别实测（无头浏览器）：带标题行 + 数字学号的 `.xlsx` → 载入 3 人；GBK 编码 CSV → 载入 2 人
- `python demo_launcher.py --selftest` 全过

### 文档
- `04-详细设计.md` 新增 §6（数据表 / 相似度算法 / 结算口径 / 接口与事件）；`03-总体设计.md` §5.4；`06-测试报告.md` §6（11 项后端 + 28 条 E2E）；`07-部署交付.md` §5/§5.0b；`SUBMISSION.md`；`DEMO-CHECKLIST.md` §5.6；`README.md` 方式 D；`05-实施成果/README.md`；`docs/qr-classroom-plan.md` §13（8–10 条）

## [1.10.0] - 2026-12-25

### 改进（参照主流弹幕实现重写扫码大屏弹幕墙）
> 学习来源：B 站级弹幕系统拆解、腾讯云《浅谈弹幕的设计》、SegmentFault《弹幕实现原理》、`danmu` 文档（imtaotao）、Starveil 弹幕引擎文档。主流做法归纳：**舞台 + 轨道 + 等待队列 + 弹幕池**；同轨只需与「最后一条」比较（右边界扫描/追及问题）；**固定像素速度**简化碰撞；密度控制（轨道数/上屏节拍/排队等待）；暂停冻结；`prefers-reduced-motion` 降级；主流大流量用 Canvas/WebGL，本场景在屏 ≤5 条用 DOM + `requestAnimationFrame` 足够轻。
- **重写弹幕墙引擎**（`stage.js` / `qr-stage.css` / `stage.html`）：去掉 CSS 负延迟铺满的做法，改为
  - 舞台 `#dmWall` + **5 条轨道** + 队列（最近最多 10 条可见弹幕循环上屏）
  - 胶囊**固定像素速度 70 px/s**（`requestAnimationFrame` 推进，离场即移除 DOM，不增长）
  - **轨道避让**：同轨只看最后一条，其右边缘退到入口左侧 `gap=26px` 之外才放新弹幕；都放不下就等下一帧（不丢弹幕、不重叠）；每 180ms 最多上屏一条
  - 同屏数量 ≤ `min(5, 弹幕条数)`：1 条不会铺满 5 份，5 条各占一轨，>5 条轮换上屏
  - 新弹幕优先上屏、隐藏的立即移除、恢复后重新入队；在屏动画不被打断
  - 新增「**暂停 / 继续**」按钮（冻结 / 恢复滚动，主流播放器标配）；`prefers-reduced-motion` 改为静态排列
- `server.py` `VERSION` 1.9.0 → 1.10.0
- **测试**：`tests/e2e-qr.js` 第 23 条强化——`pills=2`（两条文本都在屏）、暂停期间 `transform` 不变且按钮变「继续」、继续后位置变化且按钮回「暂停」、隐藏/恢复可清空与重新上屏；**24 PASS / 0 FAIL**；另 5 名学生×5 条实测 5 轨道各 1 个胶囊、上墙 2 行 4 条；截图 `qr-10-dm-wall.png` 刷新
- 文档：`06-测试报告.md` §6、`04-详细设计.md` §5.3、`07-部署交付.md`、`README.md` 方式 D、`DEMO-CHECKLIST.md` §5.6、`05-实施成果/README.md` 同步

## [1.9.3] - 2026-12-25

### 修复（扫码大屏弹幕墙「只显示两个 / 飞过去就没了」）
- **原因**：v1.8 的弹幕墙里胶囊只在到达时飞一次（`animationend` 即移除），停留几秒后墙就空了；底部「最新上墙」`slice(-2)` 只保留 2 条 → 看起来像「只显示两个」
- **修复**（`stage.js` / `qr-stage.css`）：弹幕墙改为**常显循环**——把最近最多 10 条可见弹幕铺到 5 条泳道（少于 5 条时均匀分布，如 2 条→泳道 0、2；1 条居中），`animation: dmwFly linear infinite` + 负延迟（每条一上屏就在途中），不再移除；仅在可见集合变化（新弹幕 / 隐藏 / 恢复）时重建，轮询不打断动画；底部「最新上墙」改为两行、保留最近 **4 条**（每行 2 条，省略号截断）
- **验证**：`tests/e2e-qr.js` 第 23 条强化为 `pills=2` 且两条文本都在墙上、上墙 4 条上限逻辑；另用 5 名学生各发 1 条实测——5 个胶囊分布在 5 条泳道、上墙 2 行共 4 条、共 5 条计数正确；`24 PASS / 0 FAIL`
- 文档：`06-测试报告.md` §6（#15/#23）、`07-部署交付.md` §5/§5.0b、`README.md` 方式 D、`DEMO-CHECKLIST.md` §5.6、`04-详细设计.md` §5.3、`05-实施成果/README.md` 同步

## [1.9.2] - 2026-12-25

### 修复（网页版/GitHub Pages：学生端与教师端不连通）
- **原因**：云端 SDK 的 CORS 白名单只放行 `localhost`；在 `https://xjt200510.github.io/.../demo.html`（或局域网 IP）打开时，`cf_questions` / `cf_danmaku` 等请求被浏览器 CORS 拦截（`Failed to fetch`），师生两端都读写不到数据 → 表现为「不连通」；且仓库不分发 SDK，Pages 上本地路径 404 后回退 CDN 也会慢
- **修复**（`demo.html`）：按 `location.hostname` 判断——仅 `localhost` / `127.x` / `::1` 走真实云端 `classflow-cloud.js`；**GitHub Pages、局域网 IP、`file://` 等非本机来源自动加载 `tests/mock-cloud.js`**（浏览器本地 mock，同源 `localStorage` 共享），并在页面上方显示提示条说明「同浏览器双窗口互通、不跨设备、不写线上」；支持 `?mock=1` 强制 mock 便于本机验证
- **验证**（本机 `demo.html?mock=1&fresh=1`，同浏览器两个标签页）：教师登录大屏发题 → 学生答题面板收到新题并点选提交「已提交答案 A」→ 教师大屏收到学生弹幕；控制台 0 报错
- 文档：`README.md` 方式 C、`07-部署交付.md` §1.1、`DEMO-CHECKLIST.md` §5.5 同步说明

## [1.9.1] - 2026-12-25

### 修复（云端/mock：学生从「课堂」弹窗进大屏后看不到作答按钮，无法答题）
- **入口按角色区分**（`classflow.js` `openClassHome()`）：教师端仍显示「进入课堂大屏 / 教师工作台」；学生端改为只显示「**进入答题面板**」，说明文案同步（大屏由教师投屏使用）
- 新增弹窗动作 `classAnswer` → 直接打开 `openStudentPanel()`；`openDanmakuStage()` 增加兜底：非教师身份（学生）误入时关闭大屏、打开答题面板并 toast「已为你打开答题面板（课堂大屏供教师投屏）」
- **回归**：`tests/e2e-rehearsal.js` 在学生登录后断言「课堂」弹窗不再出现「进入课堂大屏」、必须出现「进入答题面板」，并点开进入面板后再作答（第 6 遍通过，学生答 #6 后统计 1 份）
- **文档**：`06-测试报告.md` 新增 BUG-007（严重，含复现/修复/状态）与回归项 R7；`SUBMISSION.md` 缺陷数 6→7、回归 R1–R7；`05-实施成果/README.md`、`DEMO-CHECKLIST.md` §3 同步

### 验证
- `tests/e2e-rehearsal.js` 第 6 遍通过（总耗时 28.2 s，archiveId=8e655c61bdca；含学生入口回归）
- `node --check classflow.js` 通过

## [1.9.0] - 2026-12-25

### 新增（题目配图：老师在大屏直接发图片）
- **后端 `server.py`**：`questions` 表新增 `image_data`（`_migrate` 启动时给旧库自动 `ALTER TABLE` 补列）；`clean_image()` 只接受 PNG / JPG / WebP / GIF 的 data URL，解码后 ≤ 1.2 MB，非法 400 `invalid_image`、超限 400 `image_too_large`；`POST /api/questions` 支持 `image`，题干可留空（题干或图片至少其一）；该接口请求体上限 3 MB；学生/教师题目视图与 SSE 均带 `image`；归档 `questions.json` 增加 `hasImage`（不把 base64 塞进 zip）；`VERSION` 1.8.0 → 1.9.0
- **教师大屏**（`stage.html` / `stage.js` / `qr-stage.css`）：发布题目表单新增「选择图片」→ 前端 canvas 自动压缩（最长边 ≤ 1200px、JPEG 0.86→0.46、≤ 1.5M 字符，仍超限再缩 0.7 倍）→ 缩略图预览 + 「移除图片」；当前题目卡片显示配图（`#qImgWrap` / `#qImage`）；题干可只发图片
- **学生手机端**（`s.html` / `s.js` / `qr-student.css`）：题目卡片在题干与选项之间显示配图
- **测试**：`tests/test_server.py` 第 4 项补配图校验（非图片 data URL、超限、带图发布回传一致）；`tests/e2e-qr.js` 改为上传 320×150 PNG → 自动压缩预览 → 发布 → 断言大屏与手机 `#qImage` 均显示（naturalWidth=320），仍 **24 PASS / 0 FAIL**；刷新截图 `qr-01-stage-question.png`、`qr-03-student-question.png`

### 文档
- `06-测试报告.md` §6（#4 / #5 / #9 断言口径）、`07-部署交付.md` §5 / §5.0b、`SUBMISSION.md`、`DEMO-CHECKLIST.md` §5.6、`README.md` 方式 D、`05-实施成果/README.md`、`03-总体设计.md` §5、`04-详细设计.md` §5.1 / §5.3 同步

### 验证
- `python tests/test_server.py`：10/10 通过；`tests/e2e-qr.js`：24 PASS / 0 FAIL；`python demo_launcher.py --selftest` 全过

## [1.8.0] - 2026-12-25

### 新增（教师大屏交互完善：课堂码可收起 + 弹幕墙保留旧设计）
- **课堂码 / 二维码可收起**（`stage.html` / `stage.js` / `qr-stage.css`）：左栏新增「收起二维码」按钮，收起后**左栏整栏让出**（`#liveView.join-off` 两栏网格），中栏题目区与右栏弹幕墙自动放大（实测 602→704px / 360→612px），顶栏出现「显示课堂码」按钮可恢复；新开课/恢复会话默认展开；收起只隐藏展示，不影响已加入学生，要禁止旧码加入仍用顶栏「刷新课堂码」
- **弹幕墙沿用 v1.5 课堂大屏设计**（`stage.html` / `stage.js` / `qr-stage.css`）：右栏由单列列表改为**弹幕墙**——5 条泳道胶囊从右向左飞过（彩色头像 + 昵称 + 内容，按文本长度调速，泳道调度避让），底部「最新上墙」保留最近 2 条可见弹幕；隐藏的弹幕同步从泳道与上墙条移除，恢复后重新上墙；原隐藏/恢复列表折叠为「弹幕管理（隐藏 / 恢复）」；多条弹幕分泳道同屏，不再是一条接一条的列表
- `server.py`：`VERSION` 1.7.0 → 1.8.0（`/health` 与启动横幅）
- `tests/e2e-qr.js`：新增第 23 条「弹幕墙多条同屏（胶囊飞行 + 最新上墙 + 管理列表）」、第 24 条「课堂码/二维码可收起并恢复（其余区域放大）」（断言中栏/右栏宽度各增 >40px）；隐藏用例改为隐藏 + 恢复并校验弹幕墙同步；截图新增 `qr-09-join-collapsed.png`、`qr-10-dm-wall.png`

### 文档
- `06-测试报告.md` §6：用例 22 → **24** 条（新增 23/24，更新 14/15 断言口径），截图范围 `qr-00 ~ qr-10`
- `07-部署交付.md` §5/§5.0b、`SUBMISSION.md`、`DEMO-CHECKLIST.md` §3/§5.6、`05-实施成果/README.md`、`README.md` 方式 D、`docs/qr-classroom-plan.md` §13、`03-总体设计.md` §5、`04-详细设计.md` §5.3 同步

### 验证
- `tests/e2e-qr.js`：**24 PASS / 0 FAIL**（含弹幕墙 pills=2、隐藏后移除、恢复后上墙、收起/展开课堂码）
- `tests/test_server.py` 10 项通过；`node --check stage.js` 通过

## [1.7.1] - 2026-12-25

### 修复（整体检查后校正文档与实现不一致）
- **大屏学号脱敏补齐**（`stage.js`）：教师大屏的弹幕列表与学生列表原先直接显示完整学号（投影画面可见），与「大屏不出现完整学号」的设计不符；现统一显示掩码 `****2001`，完整学号仅放 `title` 悬停提示（教师本机核对），重置确认改为「姓名（学号后 4 位）」。`tests/e2e-qr.js` 第 14 条断言同步（22 PASS / 0 FAIL），并刷新 `qr-05/06` 等截图与 `sample/qr-archive.zip`；`04-详细设计.md` §5.2、`docs/qr-classroom-plan.md` D-01/T-01d 同步
- **GitHub Pages 说明**（`README.md` 方式 C、`07-部署交付.md` §1.1/§1.4、`DEMO-CHECKLIST.md` §5.5）：云端 SDK 的 CORS 只放行 `localhost`，实测 Pages / 局域网来源 `OPTIONS` 预检 **403**，SDK 也不入库——Pages 仅用于在线浏览页面与数字教材；跨设备统一用手机扫码课堂（§5.5 改写为扫码课堂备选，并给出两台电脑用 `/s.html` 的兜底）
- `README.md` 方式 D 注明：仓库内 `选课名单.json` 是空模板，演示用 `tests/fixtures/roster-sample.csv` 或老师下发的名单，真实名单不入库；D7 状态改为「现场演示记录待回填」
- `05-实施成果/README.md`：目录规划改为实际结构（`sample/archive1|archive2|qr-archive.zip`、按编号命名的截图、彩排日志），差异表补 v1.7 三行（`server.py`、`stage.*`、`s.*`）
- `06-测试报告.md`：新增第 6 节「扫码课堂补充测试」（后端 10 项 + 手机端 E2E 22 条 + 12-25 回归复跑 + 未自动化项如实标注）；第 2 节补 v1.7 增补说明
- `SUBMISSION.md`：缺陷数 5 → **6**（BUG-001~006，与 D6 一致）；Issue 正文、验证结果补 v1.7 扫码课堂与测试数据
- `03-总体设计.md` §5、`04-详细设计.md` §5：补扫码课堂子系统（组件、信任边界、SSE 选型、7 张服务端表、会话状态与时序、归档、残余风险）
- `07-部署交付.md`：运行方式补 `server.py`；§5.0b 补扫码课堂自动化验证记录；演示功能清单补第 8 项（可选扫码）

### 改进
- `demo_launcher.py --selftest`：新增 `py_compile`（`server.py` / `demo_launcher.py`）与 `node --check`（`stage.js` / `s.js`，共 5 个 JS）；docstring 与输出同步（原写 45 条）
- `.gitignore`：忽略 `__pycache__/`、`*.pyc`（自检生成）

### 说明
- 除 `stage.js` 的学号掩码修复与 `tests/e2e-qr.js` 对应断言外，其余业务代码（`classflow.js` / `classflow-cloud.js` / `server.py` / `stage.html` / `s.*`）本轮未改
- 验证：`--selftest` 全过；`tests/e2e-run.js` 21 PASS / 1 SKIP；`tests/e2e-qr.js` 22 PASS（均 12-25 复跑）；`tests/e2e-rehearsal.js` 第 5 遍通过（27.1 s，archiveId=7118e34af133）

## [1.7.0] - 2026-12-25

### 新增（手机扫码课堂：课堂码 + 二维码 + 学生手机答题/弹幕）
- **`server.py`**（Python 标准库，零第三方依赖）：同源静态服务 + REST API + SSE + SQLite（`classroom.db`，已忽略入库）；绑定 `0.0.0.0`，教师接口仅接受 `127.0.0.1`；静态资源白名单只开放 7 个前端文件
- **教师大屏 `stage.html`**：开始/结束课堂、6 位课堂码、二维码（`vendor/qrcode.js` 本地生成，不走 CDN）、二维码地址下拉（多网卡/热点自动刷新）、在线与已加入人数、发布题目、实时统计（选项条形/正确率/完成率）、「学生答完显示对错」开关、弹幕列表（隐藏/恢复）、学生列表（核验标签/已答/重置学号）、导入名单（CSV / 选课名单.json）、连接自检、导出归档
- **学生手机端 `s.html`**：扫码带入课堂码 → **学号 + 姓名**加入（不匿名；已导入名单时服务端按名单核验，失败统一文案）→ 一屏一题大按钮作答（提交即锁、按学号一人一答）→ 实名弹幕 + 快捷 chips + 字数限制 → 刷新自动恢复身份与已答状态 → 外发 `session.ended`
- **接口**：`/api/session/start|rotate|end|settings|state`、`/api/participants`（加入/重置）、`/api/questions`、`/api/answers`、`/api/danmaku`（2 秒限流）、`/api/danmaku/hide`、`/api/roster`、`/api/state`、`/api/stream`（SSE）、`/api/archive`、`/health`、`/j/<课堂码>` 跳转
- **课堂码与身份**：课堂码 6 位（去掉 0/O/1/I/L）只存哈希，2 小时有效、可换码（旧码不能再加入、已加入 token 保留）；学生 token 只存哈希；同一学号新设备顶掉旧设备；大屏/公开列表只显示「姓名（学号后 4 位）」，教师端显示完整学号
- **归档**：后端生成与 A5 同构的 6 文件 zip（roster/attendance/questions/danmaku.jsonl/answers.jsonl/summary），学号 HMAC-SHA-256 假名化（密钥仅服务端）、链式哈希 + `archiveId`
- **启动器**：`start-demo.bat` 菜单新增 `[5] 手机扫码课堂`；`python demo_launcher.py --mode qr`；自检纳入后端单测
- **文档**：`docs/qr-classroom-plan.md` 状态更新为已实施并记录落地对照；README 新增「方式 D」；DEMO-CHECKLIST 新增 §5.6 扫码演示流程

### 测试
- `python tests/test_server.py`：10 项全部通过（健康/静态白名单、开课与换码、加入校验与统一文案、发题作答统计、揭示对错、弹幕限流隐藏、重置与结束、无名单未核验、SSE 推送、归档 zip）
- `tests/e2e-qr.js`（Playwright + Edge）：**22 PASS / 0 FAIL**（大屏开课/二维码、导入名单、发题、手机加入含校验失败、作答、统计实时更新、弹幕、隐藏、换码与旧码拒绝、第二名学生在内的 50% 统计、刷新恢复、导出归档、结束）
- 回归：JS 单测 18/24/11 通过、原有 E2E 21 PASS / 1 SKIP、双窗口彩排通过

## [1.6.2] - 2026-12-18

### 部署（GitHub Pages 在线演示）
- 新增根目录 `.nojekyll`：Pages 按静态文件原样发布（不经过 Jekyll 处理，中文目录 `html教材/` 不被忽略）
- `classflow-cloud.js`：云端 SDK 加载改为候选路径依次尝试——`tests/` 页面优先 `../vendor/`、根页面优先 `vendor/`，都没有再回退 jsDelivr CDN（Pages 上走 CDN，本机有本地 SDK 时不再产生 404 噪音）
- 实测：本机 `demo.html` 无 4xx/5xx，真实云端只读请求成功（`ISAD`：3 条弹幕/4 题）；`tests/harness.html` mock 正常
- 文档：README 新增「方式 C：在线演示（GitHub Pages，两台电脑）」与跨设备步骤；DEMO-CHECKLIST 新增 §5.5 备选流程

## [1.6.1] - 2026-12-18

### 修复（学生重开面板 / 退出后重新登录看不到题目，无法作答）
- `classflow.js` `showIncomingQuestion()`：去重由 `state.live.currentQ` 改为按 DOM 上已渲染的题号（`#cfLiveQuestion[data-qid]`）判断——重开面板 / 重新登录后 DOM 是新的，会重新渲染
- 新增 `hydrateStudentQuestion()`：`openStudentPanel()` 打开时主动 `fetchQuestions(0)` 取最新一题渲染（轮询只拉 `id > lastQ` 的增量，已有题不会重推）
- `startLiveSync()` 重置 `state.live.currentQ`；`enterLive()` 清空本人已答表 `state.live.myAnswers`；渲染时已答题保留 `picked` 标记
- 验证：学生关面板后教师发 #2 → 重开面板显示 #2 且可提交「已提交答案 B」；退出课堂再登录同样显示 #2；首次登录 #1 正常；回归单测 53、E2E 21 PASS / 1 SKIP、双窗口彩排通过
- 文档：`06-测试报告.md` 新增 BUG-006（严重，含复现/修复/状态）

## [1.6.0] - 2026-12-18

### 重构（登录课堂独立 + 互动直达课堂大屏 + 大屏内直接发题）
- **工具条 5 项**：名单 / **课堂** / **互动** / 练习 / 上传
  - 「课堂」= 独立登录入口与身份管理：未登录打开「登录课堂」表单；已登录打开「课堂身份」弹窗（进入课堂大屏 / 教师工作台 / 切换身份·重新登录 / 退出课堂）
  - 「互动」= 已登录教师**直接打开课堂大屏**（不再弹教师面板）；已登录学生进入学生端（答题 + 发弹幕）；未登录打开登录表单并提示先登录
  - 教师登录成功后直接进入课堂大屏；学生进入学生端面板
- **大屏内直接发布题目**：教师端大屏顶栏新增「＋ 发布题目」，左栏底部展开表单（题干 / 选项每行一个 / 正确答案 A–D），提交 `publishQuestion` 后自动切到新题；表单独立于每 2 秒重绘的题目区，输入不会被刷掉；顶栏保留「教师工作台」（弹幕管理 / 统计弹窗 / 线索 / 归档 / 演示题库）
- **测试**：`tests/e2e-run.js` 与 `tests/e2e-rehearsal.js` 教师登录后改走「大屏 → 教师工作台」路径；单测 53、E2E 21 PASS / 0 FAIL / 1 SKIP、彩排通过
- **实测**：教师登录自动进大屏；大屏发题 #1 即显（0 份 / 选项 4 / 自动切题 / toast「题目已发布，已切到新题」）；「课堂」弹窗 4 个按钮；「互动」回大屏；学生从「课堂」登录进学生端
- **文档**：D4 §3.0 新增「入口与导航」与「大屏内直接发题」；05 README、SUBMISSION、DEMO-CHECKLIST §1/③–⑫、07 同步；截图 `ui-stage-publish.png`、`ui-stage-after-publish.png`

## [1.5.1] - 2026-12-18

### 移除（页面侧边的飘屏弹幕）
- 删除工具条「弹幕」按钮（`data-cf="danmaku"`）及 `toggleDanmaku` / `openDanmakuInput` / `shoot` 与 `SEEDS` 示例语料；页面不再创建 `#cfDanmaku` 飘屏层
- 弹幕统一只在三处呈现：**课堂大屏右侧**、**教师端弹幕管理台**、**学生端已发送列表**；学生 / 教师发送后不再在页面边缘飞出胶囊（避免盖住教材与弹窗）
- 清理 `wireFoot` 的 `send` / `stop` 分支与 `state.danmakuOn / danmakuTimer / dmTrack`
- 工具条保留 4 项：名单 / 互动 / 练习 / 上传；实测 `TOOLS=["roster","live","practice","export"]`，发送弹幕后 `#cfDanmaku` 不存在、`.cf-danmaku-item` 为 0
- 回归：单测 53 条、E2E 21 PASS / 0 FAIL / 1 SKIP、双窗口彩排通过
- 文档：D4 §3.0 移除本机飘屏行并注明、05 README、SUBMISSION

## [1.5.0] - 2026-12-18

### 重构（课堂大屏：题目与弹幕合并为一屏）
- **取消独立弹幕墙**：原全屏弹幕舞台改造为「课堂大屏」，对标 Slido / Mentimeter 的展示视图——左侧**当前题目 + 实时统计**，右侧**弹幕流**，投屏一屏看全
- **题目区**：当前题目 `#id` / 序号 `k / n`，`‹ ›` 或 `← →` 切题；题干 + 选项实时柱状条（人数、占比、正确项绿色高亮 + ✓）；KPI 作答 / 正确率 / 完成率；每 2 秒刷新（`fetchQuestions` + `fetchAnswers` + `fetchQuestionAnswer`，仅教师看统计）
- **弹幕区**：8 泳道（≤700px 4 泳道）彩色胶囊、最新上墙条、发送框（`sendDanmaku` → 增量 `pull()` 去重上墙）；顶栏 LIVE / 弹幕数 / 暂停弹幕·清屏·退出；`F` 隐藏顶栏、`Esc` 退出
- **无模板演示数据**：未进入课堂时不再循环假弹幕/假题目，显示「未进入课堂」空状态并禁用发送
- 入口文案统一改为「打开课堂大屏」（教师端弹幕管理右上、本地弹幕弹窗底部）
- 窄屏：上下分栏（题目 58% / 弹幕 42%），375px 实测无横向滚动
- 文档：D4 §3.0 重写为课堂大屏设计；05 README、SUBMISSION、DEMO-CHECKLIST ⑫、07 功能清单、UI 方案文档补记；截图 `ui-class-stage.png`、`ui-class-stage-latest.png`
- 回归：E2E 21 PASS / 0 FAIL / 1 SKIP；彩排通过；实测切题 #1 → 7 份 / 57% / 88% / B 57% ✓，发送后弹幕计数 3 且轮询不重复

## [1.4.3] - 2026-12-18

### 修复（弹幕墙发出的弹幕教师端看不到）
- `classflow.js` `openDanmakuStage()`：舞台试发由「仅本地上墙」改为——已进入课堂时先 `sendDanmaku()` 写入云端，成功后立即增量 `pull()` 上墙（`lastDm` 去重，轮询不会再重复显示）；提示「已发送弹幕：同步到弹幕管理台与学生端」
- 未进入课堂（本机演示）仍只做本地舞台展示，并提示「未同步到教师端」；发送失败给出错误 toast，不再假装成功
- 弹幕墙增量拉取增加 `r.id <= lastDm` 跳过，避免并发拉取重复上墙
- 实测：弹幕墙发送 1 条 → 舞台 1 个胶囊、计数 1（2.5 秒后轮询不重复）；退出后教师端弹幕管理显示「共 1 条 · 可见 1」且可隐藏；mock 存储记录 `教师:…`
- 回归：E2E 21 PASS / 0 FAIL / 1 SKIP
- 文档：D4 §3.0「舞台试发」说明、05 差异表、DEMO-CHECKLIST 步骤 ⑫

## [1.4.2] - 2026-12-18

### 修复（旧题目 / 旧弹幕在直接打开页面时仍出现）
- `tests/mock-cloud.js`：mock 存储键升级为 `cf_mock_state_v2`，加载时**丢弃旧 `v1` 键**；状态超过 2 小时视为上一场残留自动清空（带 `savedAt`）；不再依赖 `?fresh=1` 才会干净
- `classflow.js`：教师端底部新增「**清空演示数据**」按钮（仅 mock）：清空题目/选项/作答/弹幕/名单/归档链/密钥并刷新列表
- `tests/harness.html`：状态显示读取 v2 键
- 实测：预置 v1 旧数据后**不带 fresh 参数**直接打开 → 「暂无已发布题目 / 共 0 条 · 可见 0」；点「载入演示题库」→ 5 题 + 2 弹幕；点「清空演示数据」→ 归零且 `cf_*` 键为 0
- 回归：单测 53、E2E 21 PASS / 1 SKIP、彩排通过

## [1.4.1] - 2026-12-18

### 优化（上台演示不再保留历史测试数据）
- **`tests/mock-cloud.js` 默认空数据**：不再自动预置 5 道题 / 20 条作答 / 2 条弹幕；`load()` 空时返回空结构，上次演示的题目、选项、作答、弹幕不会延续到本次
- **`?fresh=1` 自动清理**：以该参数打开时清空 `cf_*` / `isad_classflow_*` 本机键（mock 状态、名单、归档链、假名化密钥、线索标记等）并抹掉查询串（只清一次，刷新不再重复清空）
- **一键启动器**（mock 模式）打开 `tests/harness.html?fresh=1`，每次演示自动从干净状态开始；横幅提示已清空
- **显式「载入演示题库」**：教师端底部与测试台页面新增按钮，按需载入示例题库（5 题 + 20 条作答 + 2 条弹幕，仅本机 mock）；不点就不会有旧题
- **测试台「清空演示数据」按钮**：随时手动恢复干净状态
- **测试**：`tests/e2e-run.js` / `tests/e2e-rehearsal.js` 显式调用 `ClassFlowCloud.__loadDemo()` 注入示例数据，断言数值不变；E2E 21 PASS / 1 SKIP、彩排通过；实测 `?fresh=1` 清除预置脏数据、空题库显示「暂无已发布题目」、载入后 5 题 + 2 弹幕
- **文档**：DEMO-CHECKLIST 步骤 ③ 增加「载入演示题库」（不点则新题为 #1）；SUBMISSION / D6 / fixtures README 同步

## [1.4.0] - 2026-12-18

### 界面与弹幕呈现升级（v1.5，纯展示层）
- **课堂弹幕墙（新增，`openDanmakuStage` / `stageShoot`）**：深色舞台 + 玻璃顶栏（LIVE / 课堂号 / 上墙计数 / 暂停·清屏·退出）+ 8 泳道调度的彩色弹幕胶囊（首字头像按昵称哈希取色、教师金色描边）+ 底部「最新上墙」实时条与试发输入；有云端身份时 2 秒增量拉取去重，无身份时本地示例循环；`F` 隐藏顶栏、`Esc` 退出、60 节点上限自动回收、`prefers-reduced-motion` 静态降级
- **教师端弹幕管理台**：卡片化消息流（头像 / 昵称 / 时间 / 隐藏或已隐藏），顶部计数与 全部·可见·已隐藏 筛选，标题行新增「打开弹幕墙」按钮
- **学生端发送区**：字数计数 `0/60`、快捷弹幕 chips（没听懂 / 再讲一遍 / 选 B / 同意 / 有疑问）、已发送气泡列表；答题选项改卡片式（字母徽章）
- **本机弹幕飘屏**：白字改半透明深色胶囊（头像 + 昵称），7 泳道不重叠；本地弹幕弹窗加 chips 与「打开弹幕墙」入口
- **答题统计**：KPI 三块（作答 / 正确率 / 完成率）+ 横向条形图（正确项绿色高亮 ✓，占比条动画）；作答名单折叠；学情线索卡片化（文案与口径不变）
- **整体样式**：悬浮工具条、弹窗、按钮、表单（含 select）、名单表、导入预览、Toast 统一设计令牌与焦点环；新样式作用域限定 `.cf-*` / `#cf*`，不影响教材页
- **兼容与回归**：全部 `id` / `data-*` / class / 文案断言保持不变；单测 53 通过、E2E 21 PASS / 1 SKIP、双窗口彩排通过；新增界面截图 `05-实施成果/screenshots/ui-*.png`；D4 §3.0 补充弹幕呈现设计

## [1.3.4] - 2026-12-18

### 新增（名单「班级」字段）
- **`classflow.js`**：名单结构正式增加「班级」字段——`normalizeData` / `parseRosterText`（JSON 键与表头识别）/ `guessMapping`（`班级|班别|class` 自动映射；无表头 5 列按 序号/学号/姓名/专业/班级 推断）/ `validateRoster`（映射了班级列且为空时提示「班级未填写」并回填「未填写」；未映射不校验）/ `renderPreview`（列映射下拉与灰字「未填写」）/ `confirmImport`（写入 `班级`）/ `rosterJson`（`选课名单.json` 增 `班级`）/ `loadFromRepo` / `rowsHtml`（名单表新增「班级」列，空值显示「—」，支持按班级搜索）/ `openRoster` 表头 7 列 / `exportSession`（归档 `roster.json` student 增 `class`）
- **兼容**：旧名单数据无 `班级` 字段时显示「—」、导出为空字符串；无班级列的 CSV 不产生异常提示
- **测试数据**：`tests/fixtures/roster-sample.csv` 与 `roster-500.csv` 增加「班级」列；`expectations.json` 补 `columns` 与班级期望值
- **测试**：`tests/roster.test.js` 新增 8 条班级断言（映射到第 4 列、取值、空班级标出并回填、无班级列不误报），共 **24 通过 / 0 失败**；E2E 21 PASS / 0 FAIL / 1 SKIP；彩排通过
- **文档同步**：D2 US-03 / FR-03、D4 §3.1 班级缺项与威胁模型重识别、D6 TC-F-006 / R3、05 差异表、SUBMISSION、DEMO-CHECKLIST

## [1.3.3] - 2026-12-18

### 文档（对照评分细则的终审对齐）
- **D4**：DDL 补齐外键要素（`cf_session.teacher_id → auth.users(id)`、新增 `cf_event` 表及 `session_id → cf_session` 外键/索引/CHECK）；两张时序图重绘（补「同步 / 去重 / 失败重试 / 归档」与 zip 下载、HMAC 假名化），重新导出 SVG；§4.1/§4.4 去重键对齐实现 `(room, question_id, display_name)`
- **D7**：新增 §1.4 线上分享链接与 sharecode 传递要求
- **D1**：MoSCoW 的 Should 项与实际实现对齐（本机口令；一次性课堂码列为 v1.3）；Could 标注已实现
- **D2 / D3 / D4**：每张图补图注与说明引用（避免「引用图表无文字说明」）；D3 系统管理模块输入输出对齐实际
- **CHANGELOG**：版本按倒序重排；新增「验证命令与结果（各版本实测）」表（四要素齐全）

## [Unreleased]

## [1.3.2] - 2026-12-18

### 优化（归档下载）
- `exportSession()` 由「连续触发 6 个 `<a download>`」改为**纯前端 ZIP 打包后一次下载**：`classroom-data-<room>-<date>.zip`，内含 `classroom-data/<日期>/<课堂号>/` 下 6 个文件（store 模式、UTF-8 文件名、CRC32 校验；无第三方库）
- 避免浏览器对多文件自动下载的权限拦截/逐个允许；`summary.json` 仍含 `pseudonym` / `files[].sha256` / `prevChainHash` / `chainHash` / `archiveId`
- 测试：`tests/e2e-run.js` 断言「1 个 zip + PK 头 + 6 条目」；`tests/e2e-rehearsal.js` 同步；标准库 `zipfile.testzip()` 校验通过

## [1.3.1] - 2026-12-18

### 修复（12/20 功能用例执行中发现）
- **BUG-001**：`classflow-cloud.js` 的 `fetchAnswers` 增加教师角色校验，非教师请求直接 reject（线上 RLS 仍需真实环境验证）
- **BUG-003**：学情线索「已核对，无碍」按钮无反应——把 `data-clue-clear` 处理移入 `wireFoot()` 统一委托（弹窗重建后仍生效）
- **BUG-004 / FR-12 补齐**：`startLiveSync` 两条轮询流各用独立失败计数；连续失败 3 次提示切本地兜底；新增 `visibilitychange` 可见时立即补拉
- **BUG-005**：`.cf-modal-close` 命中区 30×30 → 40×40
- 教师面板归档说明文案改为「HMAC-SHA-256 假名化」

### 测试（Week 16 执行）
- `tests/fixtures/`：roster-sample.csv、roster-500.csv、questions.json、answers.json、expectations.json
- `tests/mock-cloud.js` + `tests/harness.html`：本地 mock 云端（不读写线上）
- `tests/e2e-run.js`：功能/边界/异常/安全/兼容 用例执行，**21 通过 / 0 失败 / 1 跳过**
- `tests/e2e-regression.js`：R2 考勤标记、R5 练习入口通过
- `06-测试报告.md`：23 条执行记录、5 条缺陷（均含复现/修复/复测）、R1–R6 回归回填

## [1.3.0] - 2026-12-18

### 安全（修正 1 / P0-4：假名化）
- `hashId()` 由无盐 SHA-256 截断改为 **HMAC-SHA-256**，密钥 256 bit 随机、只存教师本机 `localStorage`（`cf_pseudonym_key_<room>`），不入归档/仓库
- 删除 FNV-1a 静默降级：无 `crypto.subtle` 时**拒绝归档**
- `summary.json` 增加 `pseudonym: { alg, keyId, truncatedBits, domain }`；`context.attempt = 1` 为二次作答预留；事件补 `actor.id` 与 xAPI 标准 verb URI
- 文档全文用词「脱敏」→「假名化」，并声明「假名化不是匿名化」

### 新增（修正 2：学情线索）
- 新增 `wilson95()` / `evaluateClues()` / `loadClues()` / `renderClueHtml()` / `clearClue()`
- 规则：累计作答 n ≥ 3 题、Wilson 95% 区间上界 < 60% 才列入「待核对」；三档中性措辞；仅教师可见；可「已核对，无碍」推翻

### 新增（修正 3：归档完整性）
- `exportSession()` 增加链式哈希（`prevChainHash` → `chainHash`）、12 位 `archiveId` 外部锚点、`files` 哈希清单

### 测试
- 新增 `tests/privacy.test.js`：18 条断言全部通过（HMAC 与 Node crypto 一致 / 不等于无盐哈希 / Wilson 数值 / 8 组线索分档）
- 回归：`roster.test.js` 16 / 16、`teacher-code.test.js` 11 / 11

## [1.2.0] - 2026-12-18

### 新增（Week 15）
- **A1 名单导入健壮性**：新增 `validateRoster()`，检测重复学号（提示与第 N 行重复）、学号格式（8–12 位数字）、专业缺省（回填"未填写"）；`renderPreview()` 全量渲染并标色（红=重复、黄=格式）；`confirmImport()` 跳过非法行并在导入汇总中列出跳过原因
- **A4 答题统计增强**：新增 `fetchQuestionAnswer()`（教师专用，取 answer_index/options）；`showStats()` 支持动态选项数、正确率、完成率、空状态；新增 `exportStatsCsv()` 导出 CSV
- **A5 课堂数据归档**：新增 `exportSession()` + `hashId()` + `maskName()`（1.3.0 起改为 HMAC-SHA-256，取消 FNV 降级）；教师端新增"归档课堂数据"按钮；新增未归档 `beforeunload` 提醒
- **D4 详细设计**：补齐 4 张图（ER、弹幕时序、发题时序、状态图），全部为 PlantUML 导出的 SVG

### 测试
- `tests/roster.test.js`：16 条断言全部通过（重复/格式/缺省/边界/不误判）
- `tests/teacher-code.test.js`：11 条断言全部通过
- 页面冒烟：`demo.html` 加载正常，浮层按钮挂载成功

## [1.1.0] - 2026-12-11

### Week 14 文档定稿
- **D1 规划与可行性**：6 条痛点按基线代码逐条校准（含行号与复现路径），修正"去重/占比/轮询去重其实已存在"的描述偏差；经济维度按教材 2.3 算法核算，回收期约 0.83 学年
- **D2 需求分析**：用例图 16 个用例（PlantUML → SVG）、6 条用户故事（Given-When-Then）、13 条 FR、6 条可度量 NFR、RTM 六列全覆盖
- **D3 总体设计**：体系架构图（五部分 + 三条信任边界）、功能模块结构图（五子系统）、三组技术选型权衡、13 个接口清单
- 图表统一改用 **PlantUML 导出 SVG** 存放 `docs/figs/`，规避 GitHub 对复杂 Mermaid 的渲染失败

### 安全
- 移除 `vendor/workbuddy-cloud-sdk.global.js`（含课程组平台 AppID），重写历史并加入 `.gitignore`，修复 GitHub Secret Scanning 告警
- 新增 `vendor/README.md` 说明该 SDK 的来源、不入库原因与获取方式
- **教师口令移出源码**：删除 `CFG.teacherCode` 常量，`checkTeacherCode` 改读本机 `sessionStorage`，新增 `setTeacherCode()` / `hasTeacherCode()`；教师端提供「在本机设置教师口令」入口；全仓库 `grep "isad-teacher"` 结果为 0

### 设计依据升级（对照 2025–2026 前沿实践）
- 归档事件 `result` 段补 `completion` 与 `scaled`：区分「答错」与「未答」，避免正确率虚高（依据 H5P + xAPI 实证做法）
- 归档触发增加「未归档提醒 + 本地暂存」，避免依赖教师手动点击导致整节课数据丢失
- `actor.id` 明确遵循 OneRoster `sourcedId` 的稳定键原则（永不复用、可跨学期 join）
- 统计字段补「完成率」「作答时长」，口径对齐 Caliper Assessment Profile
- 需求新增 FR-13，测试新增 TC-F-009 / TC-F-010 / TC-S-003，需求与测试覆盖率保持 100%

### 验证
- `node --check classflow.js` / `classflow-cloud.js` / `app.js` — 全部通过
- 本地 `python -m http.server` 下 `demo.html` 浮层挂载正常（截图见 `05-实施成果/`）

## [1.0.0] - 2026-12-11

### 基线导入
- 从课程仓库复制 v1.0 原型：`classflow.js`、`classflow-cloud.js`、`app.js`、`style.css`、`vendor/`、`html教材/`
- 新增 `demo.html` 独立演示台，便于脱离教材页面验证功能
- 建立交付物目录与文档骨架（D1–D8）

### 验证
- `node --check classflow.js` — 通过
- `node --check classflow-cloud.js` — 通过
- `python -m http.server` 启动后可打开 `demo.html`

### 已知问题（继承自基线）
- 名单解析无重复与格式校验（`classflow.js:131`）
- 教师身份为前端明文比较（`classflow-cloud.js:17`、`:84`）
- 考勤数据仅存 `localStorage`（`classflow.js:189`）
- 答题统计无占比与导出（`classflow.js:988`）
