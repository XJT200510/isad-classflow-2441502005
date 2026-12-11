# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格；版本号自基线起递增。

## [Unreleased]

### 计划中
- A1 名单导入健壮性：重复学号检测、学号格式校验、专业缺省、导入汇总
- A4 答题统计增强：选项占比、正确率、CSV 导出、空状态
- A5 课堂数据入仓：按 xAPI 结构归档为 JSON / JSONL 文本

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
