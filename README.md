# isad-classflow-2441502005

《信息系统分析与设计》期末上机考试项目 —— **ClassFlow 课堂互动系统优化**

| 项 | 内容 |
|---|---|
| 学号 / 姓名 | 2441502005 / 徐吉涛 |
| 考核主题 | 面向真实课堂的 ClassFlow 系统优化与完善 |
| 选题 | 课堂数据归仓 + 考核公平性增强 |
| 成果形态 | 网页端（改造现有静态站点） |
| 基线版本 | 课程仓库 v1.0 原型（`classflow.js` 1143 行、`classflow-cloud.js` 208 行） |

## 快速开始

本项目是纯静态站点，无需构建，用任意静态服务器打开即可：

**方式 A：一键启动（推荐，Windows）**——双击 `start-demo.bat`，在菜单里按 `1`（安全演示 / 本地 mock）、`2`（真实云端演示）或 `5`（**手机扫码课堂**：局域网教师大屏 + 学生扫码答题弹幕）。启动器会自动找空闲端口（8000 起）、自动打开对应页面。

**方式 B：手动**——

```bash
python -m http.server 8000            # 或：python demo_launcher.py --mode mock
```

- 安全演示（本地 mock，不碰线上，双窗口共享状态）：`http://localhost:8000/tests/harness.html`
- 独立演示台（真实云端）：`http://localhost:8000/demo.html`
- 数字教材入口：`http://localhost:8000/html教材/index.html`
- 自检（语法 + 53 条 JS 单测 + 10 项后端单测）：`python demo_launcher.py --selftest`

> **这些是本机地址（`localhost` / `127.0.0.1`），不是在互联网上公开的链接**：必须先在演示机上运行 `start-demo.bat`（或 `python -m http.server 8000`）后才能打开；在 GitHub 页面上直接点击打不开是正常的。

**方式 C：在线浏览（GitHub Pages）**——仓库已开启 Pages（根目录 `.nojekyll`），可在线打开页面与数字教材：

- 演示台页面：`https://xjt200510.github.io/isad-classflow-2441502005/demo.html`
- 数字教材：`https://xjt200510.github.io/isad-classflow-2441502005/`

> **已知限制（实测，勿当跨设备方案）**：云端 SDK 的 CORS 白名单只放行 `localhost` 来源，`OPTIONS` 预检对 `https://xjt200510.github.io` 与 `http://<局域网IP>` 均返回 **403**（见 `docs/qr-classroom-plan.md` §跨设备连接方案）；且 SDK 不在本仓库分发。因此 Pages 上只适合**浏览页面与数字教材**（名单导入等纯本地交互可用），发题/答题/弹幕等云端互动会报 `Failed to fetch`。**两台电脑/手机跨设备请用方式 D（手机扫码课堂）**：教师电脑跑 `server.py`，学生用同一 Wi-Fi 扫二维码即可。

**方式 D：手机扫码课堂（v1.7.0，校园网 / 热点）**——教师在电脑开大屏、学生用手机扫码答题发弹幕（不装 App、不依赖外网）：

```bash
python server.py            # 绑定 0.0.0.0:8000（端口被占自动顺延）；或 start-demo.bat 选 5
```

- 教师大屏（仅本机打开）：`http://127.0.0.1:8000/stage.html`
- 点「开始上课」→ 大屏显示 **6 位课堂码 + 二维码**；学生手机与教师电脑连**同一 Wi-Fi（校园网）**，用系统相机/微信扫一扫或打开 `http://<教师电脑IP>:8000/s.html` 输入课堂码
- 学生用**学号 + 姓名**加入（不允许匿名）；大屏「导入名单」上传 `选课名单.json` 或 CSV（学号/姓名两列）后服务端按名单核验，不导入则只校验学号格式并标注「未核验」；仓库内 `选课名单.json` 是空模板（不含真实名单），演示请用 `tests/fixtures/roster-sample.csv` 或老师下发的名单，**真实名单不要提交入库**
- 教师大屏发题 → 学生手机作答（按学号一人一答）→ 大屏实时统计；学生发弹幕（实名，显示「姓名（学号后 4 位）」）→ 大屏可隐藏/恢复
- 手机打不开？大屏「连接自检」按序排查：同一 Wi-Fi → 手机开 `http://<IP>:8000/health` → Windows 防火墙放行 → 校园网 AP 隔离则改开**热点**（热点 IP 会自动出现在二维码地址下拉中并自动刷新二维码）
- 「导出归档」下载 zip（6 文件，HMAC 假名化 + 链式哈希 + `archiveId`，与 A5 同构）；数据只存本机 `classroom.db`（已忽略入库）
- 教师操作仅接受本机 `127.0.0.1` 请求；学生端只开放加入/答题/弹幕接口；服务只对外提供 7 个前端资源（不暴露仓库其他文件）

> **运行前须知**：`vendor/workbuddy-cloud-sdk.global.js` 由课程组发放、内含平台 AppID，**不在本仓库分发**（见 `vendor/README.md`）。从基线仓库复制到 `vendor/` 后云端互动可用；缺失时名单、考勤、统计、归档等本地功能不受影响。

> 不要用 `file://` 直接打开，浏览器会对 `fetch` 与模块加载做同源限制。

## 目录结构

```
├── demo.html / demo_launcher.py / start-demo.bat   演示台与一键启动器
├── server.py                                       手机扫码课堂后端（标准库：同源 API + SSE + SQLite）
├── stage.html / stage.js / qr-stage.css            教师大屏（课堂码、二维码、统计、弹幕、归档）
├── s.html / s.js / qr-student.css                  学生手机端（学号+姓名加入、作答、弹幕）
├── index.html / style.css / app.js                 基线页面与样式
├── classflow.js / classflow-cloud.js               主逻辑与云端互动（改造对象）
├── vendor/                                         本地内置依赖（xlsx、qrcode；cloud sdk 不入库）
├── html教材/                                       九章数字教材页面（基线）
├── docs/
│   ├── figs/                                       7 张设计图（SVG，PlantUML 导出）
│   ├── puml/                                       图源文件（PlantUML）
│   ├── improvement-plan-1218*.md                   前沿学习与改进方案（v2 为执行版，设计依据）
│   └── qr-classroom-plan.md                        课堂码+扫码手机互动方案与落地对照
├── tests/                                          自动化测试：3 个 JS 单测 + 后端 test_server.py + E2E/彩排/权限/扫码脚本 + fixtures + mock 云端
├── 05-实施成果/                                    差异说明、运行截图、归档样例（含 zip）
├── 08-AI交互过程证明/                              原始会话记录（50 轮）
├── 01-规划与可行性.md … 08-AI交互过程证明.md       D1–D8 交付物
├── SUBMISSION.md                                   最终提交清单与 Issue 正文
├── DEMO-CHECKLIST.md                               现场演示清单
├── CHANGELOG.md                                    变更记录（含验证命令与结果）
└── README.md
```

## 交付物索引

| 编号 | 文件 | 阶段 | 状态 |
|---|---|---|---|
| D1 | `01-规划与可行性.md` | 规划与可行性 | ✅ 已完成 |
| D2 | `02-需求分析.md` | 需求分析 | ✅ 已完成 |
| D3 | `03-总体设计.md` | 总体设计 | ✅ 已完成 |
| D4 | `04-详细设计.md` | 详细设计 | ✅ 已完成 |
| D5 | `05-实施成果/` + `CHANGELOG.md` | 实施 | ✅ 已完成 |
| D6 | `06-测试报告.md` | 测试 | ✅ 已完成 |
| D7 | `07-部署交付.md` | 交付与项目管理 | ✅ 已完成（现场演示记录待回填） |
| D8 | `08-AI交互过程证明.md` | 全程 | 持续记录 |

## 提交方式

在课程指定仓库新建 Issue，标题：

```
[期末上机] 2441502005-徐吉涛
```

正文包含本仓库完整地址、D8 文件路径、现场演示与验证记录。

## 数据与隐私

课堂过程数据以 JSON / JSONL 文本形式纳入 `classroom-data/` 目录版本化管理；学号一律假名化（HMAC-SHA-256 前 10 位，密钥仅存教师本机），姓名仅保留姓氏。详见 `04-详细设计.md` 与 `07-部署交付.md`。

## 许可

基线代码版权归课程组；本仓库的改造部分仅用于课程考核。
