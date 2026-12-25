/**
 * 演示彩排（12/23）：按 6 分钟分镜走完整流程，记录每段耗时与截图
 * 运行：PW_PATH=D:/_pw/node_modules/playwright-core node tests/e2e-rehearsal.js <第几次>
 */
const path = require("path");
const fs = require("fs");
const { chromium } = require(process.env.PW_PATH || "playwright-core");
const ROOT = path.join(__dirname, "..");
const SHOTS = path.join(ROOT, "05-实施成果", "screenshots");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8000";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const RUN = process.argv[2] || "1";
const OUT = process.env.E2E_OUT || "D:/_e2e";

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await fn()) return true; await sleep(120); }
  throw new Error("timeout: " + label);
}

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const A = await ctx.newPage();
  const B = await ctx.newPage();
  const downloads = [];
  const dlDir = path.join(OUT, "rehearsal" + RUN);
  fs.mkdirSync(dlDir, { recursive: true });
  A.on("download", async (d) => { try { await d.saveAs(path.join(dlDir, d.suggestedFilename())); downloads.push(d.suggestedFilename()); } catch (e) {} });
  A.on("dialog", async (d) => { if (d.type() === "prompt") await d.accept("test-teacher"); else await d.accept(); });

  const seg = [];
  async function mark(name, from) { seg.push({ step: name, ms: Date.now() - from }); }
  async function openTools(page) { const h = await page.locator("#cfTools").getAttribute("hidden"); if (h !== null) await page.click("#cfToggle"); }
  const t0 = Date.now();

  // ---- 0 步：进入教师端（含本机设置教师口令） ----
  let t = Date.now();
  await A.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
  await A.waitForSelector("#cfToggle");
  await A.evaluate(() => window.ClassFlowCloud.__loadDemo());   // mock 默认空数据，彩排显式载入演示题库
  await openTools(A);
  await A.click('#cfDock [data-cf="live"]');
  await A.waitForSelector("#cfLiveRole", { state: "visible" });
  await A.selectOption("#cfLiveRole", "teacher");
  await A.click("#cfSetTeacherCode");                    // 触发 prompt，由 dialog 处理器填入 test-teacher
  await A.waitForFunction(() => { const t = document.getElementById("cfToast"); return t && t.textContent.indexOf("已设置本机教师口令") > -1; });
  await A.fill("#cfLiveRoom", "ISAD");
  await A.fill("#cfLiveName", "教师");
  await A.fill("#cfTeacherCode", "test-teacher");
  await A.click('[data-cf-modal="liveEnter"]');
  await A.waitForSelector("#cfStage", { timeout: 8000 });             // 教师登录后直接进入课堂大屏
  await A.click('[data-stage="desk"]');                                // 顶栏「教师工作台」
  await A.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });
  await mark("0 进入教师端（含本机设置口令）", t);

  // ---- 1 A1：名单导入 ----
  t = Date.now();
  await A.click("#cfModal .cf-modal-close");
  await openTools(A);
  await A.click('#cfDock [data-cf="roster"]');
  await A.waitForSelector("#cfInput", { state: "visible" });
  await A.fill("#cfInput", read("tests/fixtures/roster-sample.csv"));
  await A.click("#cfParse");
  await A.waitForSelector("#cfPreview:not([hidden])");
  await A.screenshot({ path: path.join(SHOTS, "rehearsal-1-preview.png") });
  await A.click("#cfConfirm");
  await A.waitForSelector(".cf-modal-body .cf-ok");
  await A.screenshot({ path: path.join(SHOTS, "rehearsal-1-imported.png") });
  await A.click("#cfModal .cf-modal-close");
  await mark("1 A1 名单导入（预览→汇总）", t);

  // ---- 2 互动：双窗口发题与作答 ----
  t = Date.now();
  await B.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
  await B.waitForSelector("#cfToggle");
  await openTools(B);
  await B.click('#cfDock [data-cf="live"]');
  await B.waitForSelector("#cfLiveRole", { state: "visible" });
  await B.fill("#cfLiveRoom", "ISAD");
  await B.fill("#cfLiveName", "王五");
  await B.click('[data-cf-modal="liveEnter"]');
  await B.waitForSelector(".cf-modal-body", { state: "visible" });
  // 回归（12-25）：学生「课堂」弹窗只提供「进入答题面板」，不再出现「进入课堂大屏」（大屏没有作答按钮）
  await B.click("#cfModal .cf-modal-close");
  await openTools(B);
  await B.click('#cfDock [data-cf="class"]');
  await B.waitForSelector(".cf-class-actions");
  const stuBtns = await B.$$eval(".cf-class-actions button", (els) => els.map((e) => e.textContent.trim()));
  if (stuBtns.indexOf("进入课堂大屏") > -1 || stuBtns.indexOf("进入答题面板") === -1) {
    throw new Error("学生「课堂」弹窗入口异常: " + stuBtns.join(" / "));
  }
  await B.click('.cf-class-actions [data-cf-modal="classAnswer"]');
  await B.waitForSelector("#cfLiveQuestion", { timeout: 6000 });
  // 教师点「互动」→ 课堂大屏 → 顶栏「教师工作台」
  await openTools(A);
  await A.click('#cfDock [data-cf="live"]');
  await A.waitForSelector("#cfStage", { timeout: 8000 });
  await A.click('[data-stage="desk"]');
  await A.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });
  await A.fill("#cfQStem", "课堂小测：需求分析阶段的核心产出是什么？");
  await A.fill("#cfQOpts", "需求规格说明书\n项目计划\n测试报告\n用户手册");
  await A.selectOption("#cfQAnswer", "1");
  await A.click('[data-cf-modal="livePublish"]');
  await waitFor(async () => (await A.evaluate(() => { const t = document.getElementById("cfToast"); return t ? t.textContent : ""; })).indexOf("题目已发布") > -1, 6000, "publish");
  await B.waitForSelector('.cf-q-opt[data-answer^="6:"]', { timeout: 10000 });
  await B.click('.cf-q-opt[data-answer="6:1"]');
  await waitFor(async () => (await B.evaluate(() => { const t = document.getElementById("cfToast"); return t ? t.textContent : ""; })).indexOf("已提交答案") > -1, 5000, "student submit toast");
  await sleep(400);
  // 教师看新题统计（1 份作答 100%、线索为数据不足）
  await A.waitForSelector('#cfLiveQuestionList [data-stats="6"]', { timeout: 8000 });
  await A.click('#cfLiveQuestionList [data-stats="6"]');
  await A.waitForSelector(".cf-clue", { timeout: 8000 });
  const statsNew = (await A.evaluate(() => document.querySelector(".cf-modal-body").innerText)).replace(/\s+/g, " ");
  await A.screenshot({ path: path.join(SHOTS, "rehearsal-2-quiz-stats.png") });
  await mark("2 互动：双窗口发题→学生作答→新题统计", t);

  // ---- 3 A4：fixture 统计 + 学情线索 + CSV ----
  t = Date.now();
  await A.click('[data-cf-modal="liveBack"]');
  await A.waitForSelector('#cfLiveQuestionList [data-stats="1"]', { timeout: 8000 });
  await A.click('#cfLiveQuestionList [data-stats="1"]');
  await A.waitForSelector(".cf-clue", { timeout: 8000 });
  const stats1 = (await A.evaluate(() => document.querySelector(".cf-modal-body").innerText)).replace(/\s+/g, " ");
  await A.locator(".cf-clue").scrollIntoViewIfNeeded();
  await A.screenshot({ path: path.join(SHOTS, "rehearsal-3-stats-clue.png") });
  const dlBefore = downloads.length;
  await A.click('[data-cf-modal="statsCsv"]');
  await waitFor(() => downloads.length > dlBefore, 4000, "csv");
  await mark("3 A4 统计 + 学情线索 + CSV 导出", t);

  // ---- 4 A5：归档 ----
  t = Date.now();
  await A.click('[data-cf-modal="liveBack"]');
  await A.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });
  const dBefore = downloads.length;
  await A.click('[data-cf-modal="archive"]');
  await waitFor(() => downloads.length > dBefore && /\.zip$/.test(downloads[downloads.length - 1] || ""), 15000, "archive zip");
  await sleep(200);
  const toast = await A.evaluate(() => { const t = document.getElementById("cfToast"); return t ? t.textContent : ""; });
  await A.screenshot({ path: path.join(SHOTS, "rehearsal-4-archive.png") });
  const summary = JSON.parse((await A.evaluate(() => window.ClassFlow.lastArchiveFiles()))["summary.json"]);
  await mark("4 A5 归档（6 文件 + 指纹）", t);

  // ---- 5 安全：学生身份调教师接口被拒 ----
  t = Date.now();
  const role = await A.evaluate(async () => {
    const cf = window.ClassFlowCloud;
    const old = cf.getIdentity();
    cf.setIdentity("student", "ISAD", "校验用");
    let r = "";
    try { await cf.fetchAnswers(1); r = "ALLOWED"; } catch (e) { r = "REJECTED: " + e.message; }
    cf.setIdentity(old.role, old.room, old.nickname);
    return r;
  });
  await mark("5 安全：学生调教师接口被拒", t);

  const total = Date.now() - t0;
  const result = {
    run: RUN, totalMs: total, segments: seg,
    checks: {
      statsNewHas1: /共 1 份作答/.test(statsNew),
      stats1Has57: /正确率 57%/.test(stats1),
      clueHasLina: /李娜/.test(stats1),
      archiveId: summary.archiveId, files: summary.files.length,
      toast: toast,
      role: role
    }
  };
  fs.writeFileSync(path.join(OUT, "rehearsal-" + RUN + ".json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  process.exit(0);
})().catch((e) => { console.error("REHEARSAL FAILED:", e.message); process.exit(1); });
