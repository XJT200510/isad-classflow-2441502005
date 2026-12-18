# Issue 提交正文（12/24 演示后粘贴）

**标题**：`[期末上机] 2441502005-徐吉涛`

---

## 基本信息

- 学号 / 姓名：2441502005 徐吉涛
- 仓库地址：https://github.com/XJT200510/isad-classflow-2441502005
- AI 交互过程证明：https://github.com/XJT200510/isad-classflow-2441502005/blob/main/08-AI交互过程证明.md
  （原始会话导出：`08-AI交互过程证明/2026-12-18_会话记录.md`，50 轮问答原文）
- 现场演示：2026-12-24（时间/地点/验证人见 `07-部署交付.md` §5）

## 改造内容（对应考题 A 项）

| 项 | 内容 | 主要文件 |
|---|---|---|
| **A1 名单导入健壮性** | 重复学号（提示与第 N 行重复）、学号 8–12 位格式、专业缺省回填；预览全量标色；导入分类汇总 | `classflow.js` `validateRoster` / `renderPreview` / `confirmImport` |
| **A4 答题统计增强** | 动态选项数、正确率、完成率、空状态、CSV 导出；**学情线索**（n≥3、Wilson 95% 上界 <60%、三档中性措辞、可推翻） | `classflow.js` `showStats` / `exportStatsCsv` / `wilson95` / `evaluateClues`；`classflow-cloud.js` `fetchQuestionAnswer` |
| **A5 课堂数据入仓** | 6 个文件（roster/attendance/questions/danmaku.jsonl/answers.jsonl/summary）；xAPI 结构；**HMAC-SHA-256 假名化**（密钥仅教师本机）；链式哈希 + 12 位 `archiveId` 外部锚点 | `classflow.js` `exportSession` / `hashId` |
| 加分：公平性与智能性 | 教师/学生角色校验、轮询失败降级与补拉、主动学情提示（仅教师可见、可推翻） | `classflow-cloud.js`、`classflow.js` |

## 交付物

| 编号 | 文件 | 状态 |
|---|---|---|
| D1 | `01-规划与可行性.md` | ✅ |
| D2 | `02-需求分析.md` | ✅ |
| D3 | `03-总体设计.md` | ✅ |
| D4 | `04-详细设计.md` | ✅ |
| D5 | `05-实施成果/` + `CHANGELOG.md` | ✅ |
| D6 | `06-测试报告.md` | ✅（23 用例、5 缺陷、R1–R6 回归） |
| D7 | `07-部署交付.md` | ✅（上线 10 项、回滚演练 713 ms、彩排 2 遍） |
| D8 | `08-AI交互过程证明.md` + `08-AI交互过程证明/2026-12-18_会话记录.md` | ✅ |

## 验证结果

- 单元测试 **45 条通过**：`privacy.test.js` 18 / `roster.test.js` 16 / `teacher-code.test.js` 11
- E2E 执行 **21 通过 / 0 失败 / 1 跳过**（`tests/e2e-run.js`；TC-S-002 需真实云端 RLS 验证，已如实标注）
- 缺陷 5 条全部修复并复测（BUG-001 角色校验、BUG-002 选项硬编码、BUG-003 线索按钮、BUG-004 轮询计数、BUG-005 关闭按钮）
- 归档样例：`05-实施成果/sample/archive1/`（可核对 `summary.json` 的 `pseudonym.keyId`、`archiveId`、`files[].sha256`）

## 本地运行

```bash
python -m http.server 8000
# 打开 http://localhost:8000/demo.html
```

> 注意：教师端首次进入先点「在本机设置教师口令」；`vendor/workbuddy-cloud-sdk.global.js` 不入库，需按 `vendor/README.md` 从基线与课程环境复制。
