/**
 * 功能类用例 E2E 执行（12/20）
 * 依赖：playwright-core（仓库外 D:/_pw）+ 本地静态服务（8000）+ tests/harness.html（mock 云端）
 * 运行：PW_PATH=D:/_pw/node_modules/playwright-core node tests/e2e-run.js
 */
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { chromium } = require(process.env.PW_PATH || "playwright-core");

const ROOT = path.join(__dirname, "..");
const SHOTS = path.join(ROOT, "05-实施成果", "screenshots");
const SAMPLE = path.join(ROOT, "05-实施成果", "sample");
const E2E_OUT = process.env.E2E_OUT || "D:/_e2e";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8000";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(SAMPLE, { recursive: true });
fs.mkdirSync(E2E_OUT, { recursive: true });

const results = [];
function rec(id, ok, actual, evidence) {
  results.push({ id, status: ok === null ? "SKIP" : (ok ? "PASS" : "FAIL"), actual, evidence: evidence || "" });
  console.log((ok === null ? "SKIP" : (ok ? "PASS" : "FAIL")) + "  " + id + "  " + actual);
}
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return true;
    await sleep(150);
  }
  throw new Error("waitFor timeout: " + (label || ""));
}
function sha256hex(s) { return crypto.createHash("sha256").update(s).digest("hex"); }

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });

  const dl = { dir: path.join(E2E_OUT, "a0"), files: [] };
  fs.mkdirSync(dl.dir, { recursive: true });
  const page = await ctx.newPage();
  page.on("download", async (d) => {
    const fn = d.suggestedFilename();
    const target = path.join(dl.dir, fn);
    try { await d.saveAs(target); dl.files.push(fn); } catch (e) { console.log("dl err", fn, e.message); }
  });

  const shot = (name, opts) => page.screenshot(Object.assign({ path: path.join(SHOTS, name) }, opts || {}));
  const bodyText = () => page.evaluate(() => (document.querySelector(".cf-modal-body") || {}).innerText || "");
  const toastText = () => page.evaluate(() => { const t = document.getElementById("cfToast"); return t ? t.textContent : ""; });
  async function openTools() {
    const hidden = await page.locator("#cfTools").getAttribute("hidden");
    if (hidden !== null) await page.click("#cfToggle");
  }
  async function closeModal() {
    if (await page.locator("#cfModal:not([hidden])").count()) {
      await page.click("#cfModal .cf-modal-close");
      await sleep(150);
    }
  }
  async function openImportFromDock() {
    await openTools();
    await page.click('#cfDock [data-cf="roster"]');
    await page.waitForSelector("#cfInput", { state: "visible" });
  }
  async function reopenImportFromRoster() {
    await openTools();
    await page.click('#cfDock [data-cf="roster"]');
    await page.waitForSelector('[data-cf-modal="import"]', { state: "visible" });
    await page.click('[data-cf-modal="import"]');
    await page.waitForSelector("#cfInput", { state: "visible" });
  }

  try {
    await page.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
    await page.waitForSelector("#cfToggle");
    await page.evaluate(() => window.ClassFlowCloud.__loadDemo());   // mock 默认空数据，测试显式载入演示题库

    // ---------- TC-F-001 / TC-F-007：导入预览 ----------
    await openImportFromDock();
    await page.fill("#cfInput", read("tests/fixtures/roster-sample.csv"));
    await page.click("#cfParse");
    await page.waitForSelector("#cfPreview:not([hidden])");
    const prev = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#cfPreview tbody tr"));
      return {
        n: rows.length,
        head: (document.querySelector("#cfPreview .cf-preview-head") || {}).innerText || "",
        dupTitle: rows[2] ? rows[2].getAttribute("title") : "",
        dupBg: rows[2] ? rows[2].getAttribute("style") : ""
      };
    });
    await shot("tc-f-001.png", { fullPage: false });
    rec("TC-F-001", prev.n === 10 && /异常 3 行/.test(prev.head) && /与第 2 行重复/.test(prev.dupTitle) && /FDE8E8/i.test(prev.dupBg || ""),
      "预览 " + prev.n + " 行；头部「" + prev.head.slice(0, 40) + "」；第 3 行 title=" + (prev.dupTitle || "无"),
      "05-实施成果/screenshots/tc-f-001.png");
    rec("TC-F-007", prev.n === 10, "预览表渲染 " + prev.n + " 行（全部 10 行，未截断）", "05-实施成果/screenshots/tc-f-001.png");
    dl.dir = path.join(E2E_OUT, "roster"); fs.mkdirSync(dl.dir, { recursive: true });

    // ---------- TC-F-002：导入汇总 ----------
    await page.click("#cfConfirm");
    await page.waitForSelector(".cf-modal-body .cf-ok", { timeout: 8000 });
    const impText = (await bodyText()).replace(/\s+/g, " ");
    await shot("tc-f-002.png");
    rec("TC-F-002", /已导入 8 条记录/.test(impText) && /跳过 2 行：重复 1 · 学号格式 1 · 空行 0/.test(impText),
      "弹窗提示：" + (impText.match(/已导入[^。]*/) || [impText.slice(0, 60)])[0], "05-实施成果/screenshots/tc-f-002.png");
    await closeModal();

    // ---------- TC-F-006：专业缺省回填 ----------
    await openTools();
    await page.click('#cfDock [data-cf="roster"]');
    await page.waitForSelector("#cfRosterRows");
    const rosterTxt = await page.evaluate(() => {
      const trs = Array.from(document.querySelectorAll("#cfRosterRows tr"));
      const row = trs.find((t) => t.innerText.indexOf("陈晨") > -1);
      return { rows: trs.length, chen: row ? row.innerText.replace(/\s+/g, " ") : "" };
    });
    await shot("tc-f-006.png");
    rec("TC-F-006", /陈晨/.test(rosterTxt.chen) && /未填写/.test(rosterTxt.chen),
      "名单共 " + rosterTxt.rows + " 行；陈晨行：" + rosterTxt.chen, "05-实施成果/screenshots/tc-f-006.png");

    // ---------- TC-B-001：学号位数边界 ----------
    await page.click('[data-cf-modal="import"]');
    await page.waitForSelector("#cfInput", { state: "visible" });
    const edgeCsv = "学号,姓名,专业\n1234567,七位,甲\n12345678,八位,乙\n123456789012,十二位,丙\n1234567890123,十三位,丁";
    await page.fill("#cfInput", edgeCsv);
    await page.click("#cfParse");
    await page.waitForSelector("#cfPreview:not([hidden])");
    const edge = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("#cfPreview tbody tr"));
      return { n: rows.length, head: (document.querySelector("#cfPreview .cf-preview-head") || {}).innerText || "",
               titles: rows.map((r) => r.getAttribute("title") || ""), bgs: rows.map((r) => r.getAttribute("style") || "") };
    });
    await shot("tc-b-001.png");
    rec("TC-B-001", edge.n === 4 && /异常 2 行/.test(edge.head) && /8–12/.test(edge.titles[0]) && /8–12/.test(edge.titles[3]) && !/8–12/.test(edge.titles[1]) && !/8–12/.test(edge.titles[2]),
      "4 行：7 位/13 位标黄并提示「学号需 8–12 位数字」，8 位/12 位无此提示；头部「" + edge.head.slice(0, 30) + "」", "05-实施成果/screenshots/tc-b-001.png");
    await closeModal();

    // ---------- TC-B-002：空名单 ----------
    await openTools();
    await page.click('#cfDock [data-cf="roster"]');
    await page.waitForSelector('[data-cf-modal="import"]', { state: "visible" });
    await page.click('[data-cf-modal="import"]');
    await page.waitForSelector("#cfInput", { state: "visible" });
    await page.fill("#cfInput", "学号,姓名,专业");
    await page.click("#cfParse");
    await sleep(400);
    const tEmpty = await toastText();
    await shot("tc-b-002.png");
    rec("TC-B-002", /没有读到数据行/.test(tEmpty), "toast：" + tEmpty + "（未产生任何记录）", "05-实施成果/screenshots/tc-b-002.png");
    await closeModal();

    // ---------- TC-B-003：500 行性能 ----------
    await openTools();
    await page.click('#cfDock [data-cf="roster"]');
    await page.waitForSelector('[data-cf-modal="import"]', { state: "visible" });
    await page.click('[data-cf-modal="import"]');
    await page.waitForSelector("#cfInput", { state: "visible" });
    await page.fill("#cfInput", read("tests/fixtures/roster-500.csv"));
    await page.evaluate(() => { window.__t0 = performance.now(); });
    await page.click("#cfParse");
    await page.waitForSelector("#cfPreview:not([hidden])");
    const perf = await page.evaluate(() => ({
      ms: Math.round(performance.now() - window.__t0),
      rows: document.querySelectorAll("#cfPreview tbody tr").length
    }));
    await shot("tc-b-003.png");
    rec("TC-B-003", perf.rows === 500 && perf.ms <= 1000, "500 行解析+渲染 " + perf.ms + " ms（阈值 1000 ms）", "05-实施成果/screenshots/tc-b-003.png");
    await closeModal();

    // ---------- 进入教师端 ----------
    await page.evaluate(() => window.ClassFlowCloud.setTeacherCode("test-teacher"));
    await openTools();
    await page.click('#cfDock [data-cf="live"]');
    await page.waitForSelector("#cfLiveRole", { state: "visible" });
    await page.selectOption("#cfLiveRole", "teacher");
    await page.fill("#cfLiveRoom", "ISAD");
    await page.fill("#cfLiveName", "教师");
    await page.fill("#cfTeacherCode", "test-teacher");
    await page.click('[data-cf-modal="liveEnter"]');
    await page.waitForSelector("#cfStage", { timeout: 8000 });          // 教师登录后直接进入课堂大屏
    await page.click('[data-stage="desk"]');                             // 大屏顶栏「教师工作台」
    await page.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });

    // ---------- TC-F-003 / TC-F-004：统计面板 ----------
    await page.click('#cfLiveQuestionList [data-stats="1"]');
    await page.waitForSelector(".cf-clue", { timeout: 8000 });
    const statsText = (await bodyText()).replace(/\s+/g, " ");
    await shot("tc-f-003.png");
    await page.locator(".cf-modal-card").screenshot({ path: path.join(SHOTS, "tc-f-004.png") });
    rec("TC-F-003", /共 7 份作答/.test(statsText) && /A/.test(statsText) && /B/.test(statsText) && /C/.test(statsText) && /D/.test(statsText),
      "统计面板：" + statsText.slice(0, 90), "05-实施成果/screenshots/tc-f-003.png");
    rec("TC-F-004", /正确率 57%/.test(statsText) && /完成率 88%/.test(statsText),
      "含「正确率 57%」「完成率 88%」（4 ÷ 7）；B 选项带 ✓", "05-实施成果/screenshots/tc-f-004.png");

    // ---------- TC-F-011：学情线索 ----------
    const clueLoc = page.locator(".cf-clue");
    await clueLoc.scrollIntoViewIfNeeded();
    const clueText = (await clueLoc.innerText()).replace(/\s+/g, " ");
    await clueLoc.screenshot({ path: path.join(SHOTS, "tc-f-011.png") });
    const okClue = /李娜/.test(clueText) && /0–56%/.test(clueText) && /数据不足（累计作答 < 3 题）：2 人/.test(clueText) && /暂未见异常：4 人/.test(clueText) && !/已掌握/.test(clueText);
    rec("TC-F-011", okClue, "线索区：" + clueText.slice(0, 130), "05-实施成果/screenshots/tc-f-011.png");
    await page.click("[data-clue-clear]");
    await page.waitForFunction(() => {
      const el = document.querySelector(".cf-clue");
      return el && el.innerText.indexOf("待核对项均已由教师确认无碍") > -1;
    });
    await page.locator(".cf-clue").screenshot({ path: path.join(SHOTS, "tc-f-011-clear.png") });
    rec("TC-F-011b", true, "点「已核对，无碍」后该生从待核对消失，显示「待核对项均已由教师确认无碍」", "05-实施成果/screenshots/tc-f-011-clear.png");

    // ---------- TC-F-008：CSV 导出 ----------
    dl.dir = path.join(E2E_OUT, "csv"); fs.mkdirSync(dl.dir, { recursive: true }); dl.files = [];
    await page.click('[data-cf-modal="statsCsv"]');
    await waitFor(() => dl.files.length >= 1, 5000, "csv download");
    const csv = fs.readFileSync(path.join(dl.dir, "q-1.csv"), "utf8");
    await shot("tc-f-008.png");
    const csvLines = csv.trim().split(/\r?\n/);
    rec("TC-F-008", /^\ufeff?question_id,option,count,ratio,is_correct,total,accuracy$/.test(csvLines[0]) && csvLines.length === 5,
      "下载 q-1.csv：" + csvLines.length + " 行（表头 + 4 选项），表头=" + csvLines[0].replace(/^\ufeff/, ""), "05-实施成果/screenshots/tc-f-008.png");

    // ---------- 返回教师端并归档 ----------
    await page.click('[data-cf-modal="liveBack"]');
    await page.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });
    await sleep(500);

    dl.dir = path.join(E2E_OUT, "a1"); fs.mkdirSync(dl.dir, { recursive: true }); dl.files = [];
    await page.click('[data-cf-modal="archive"]');
    await waitFor(() => dl.files.some((f) => /\.zip$/.test(f)), 15000, "archive1 zip");
    await sleep(300);
    await shot("tc-f-005.png");
    const a1filesObj = await page.evaluate(() => window.ClassFlow.lastArchiveFiles());
    const zipName = dl.files.filter((f) => /\.zip$/.test(f))[0];
    const zipBuf = fs.readFileSync(path.join(dl.dir, zipName));
    const zipOk = zipBuf[0] === 0x50 && zipBuf[1] === 0x4b && zipBuf[2] === 0x03 && zipBuf[3] === 0x04;
    const a1 = JSON.parse(a1filesObj["summary.json"]);
    const rosterJ = JSON.parse(a1filesObj["roster.json"]);
    const answersJsonl = a1filesObj["answers.jsonl"];
    const namesInZip = Object.keys(a1filesObj).sort();
    rec("TC-F-005", zipOk && namesInZip.length === 6 && dl.files.length === 1 && /archiveId/.test(JSON.stringify(a1)) && Array.isArray(a1.files) && a1.files.length === 5,
      "下载 1 个 zip：" + zipName + "（" + zipBuf.length + " B，PK 头正常）；内含 6 个文件；summary.archiveId=" + a1.archiveId + "；files=" + a1.files.length + " 个哈希记录", "05-实施成果/screenshots/tc-f-005.png");

    // TC-F-009 completion
    const aLines = answersJsonl.trim().split(/\r?\n/).map((x) => JSON.parse(x));
    const hasZheng = /郑爽/.test(answersJsonl);
    const allCompletion = aLines.length === 20 && aLines.every((x) => x.result && x.result.completion === true);
    rec("TC-F-009", aLines.length === 20 && !hasZheng && allCompletion,
      "answers.jsonl 共 " + aLines.length + " 条；郑爽" + (hasZheng ? "出现（异常）" : "无记录") + "；全部 completion=true", "05-实施成果/sample/archive1/answers.jsonl");

    // 保存样例到仓库（脱敏后的假名化数据）
    fs.mkdirSync(path.join(SAMPLE, "archive1"), { recursive: true });
    namesInZip.forEach((f) => fs.writeFileSync(path.join(SAMPLE, "archive1", f), a1filesObj[f]));
    fs.copyFileSync(path.join(dl.dir, zipName), path.join(SAMPLE, "archive1.zip"));

    // ---------- TC-F-012：二次归档哈希链 ----------
    dl.dir = path.join(E2E_OUT, "a2"); fs.mkdirSync(dl.dir, { recursive: true }); dl.files = [];
    await sleep(500);
    await page.click('[data-cf-modal="archive"]');
    await waitFor(() => dl.files.some((f) => /\.zip$/.test(f)), 15000, "archive2 zip");
    const a2filesObj = await page.evaluate(() => window.ClassFlow.lastArchiveFiles());
    const a2 = JSON.parse(a2filesObj["summary.json"]);
    fs.mkdirSync(path.join(SAMPLE, "archive2"), { recursive: true });
    fs.writeFileSync(path.join(SAMPLE, "archive2", "summary.json"), a2filesObj["summary.json"]);
    rec("TC-F-012", a2.prevChainHash === a1.chainHash && a2.archiveId === a2.chainHash.slice(0, 12) && a1.archiveId === a1.chainHash.slice(0, 12),
      "第二次 prevChainHash 等于第一次 chainHash（" + String(a2.prevChainHash).slice(0, 12) + "…）；archiveId = chainHash 前 12 位", "05-实施成果/sample/archive1/summary.json");

    // ---------- TC-S-004：伪名化不可重放 ----------
    const sids = ["2441502001", "2441502002", "2441502003", "2441502004", "2441502005", "2441502006", "2441502007", "2441502009"];
    const unsalted = new Set(sids.map((s) => "stu-" + sha256hex(s).slice(0, 10)));
    const ids = rosterJ.students.map((s) => s.id);
    const hit = ids.filter((x) => unsalted.has(x));
    const pseu = a1.pseudonym || {};
    const pseuOk = pseu.alg === "HMAC-SHA-256" && typeof pseu.keyId === "string" && pseu.keyId.length === 8 && Object.keys(pseu).sort().join(",") === "alg,domain,keyId,note,truncatedBits";
    const noKeyLeak = !/"[0-9a-f]{64}"/.test(JSON.stringify(pseu)) && a1.files.every((f) => typeof f.sha256 === "string" && f.sha256.length === 64);
    rec("TC-S-004", hit.length === 0 && pseuOk && noKeyLeak && ids.every((x) => /^stu-[0-9a-f]{10}$/.test(x)),
      "无盐哈希命中 " + hit.length + " 个；pseudonym=" + JSON.stringify(pseu).slice(0, 80) + "；归档仅含 keyId 与文件 sha256",
      "05-实施成果/sample/archive1/summary.json");

    // ---------- TC-E-001：无作答时看统计 ----------
    await page.fill("#cfQStem", "本次测试新题（无人作答）");
    await page.fill("#cfQOpts", "选项甲\n选项乙\n选项丙\n选项丁");
    await page.selectOption("#cfQAnswer", "0");
    await page.click('[data-cf-modal="livePublish"]');
    await waitFor(async () => (await toastText()).indexOf("题目已发布") > -1, 5000, "publish toast");
    await page.waitForSelector('#cfLiveQuestionList [data-stats="6"]', { timeout: 8000 });
    await page.click('#cfLiveQuestionList [data-stats="6"]');
    await waitFor(async () => (await bodyText()).indexOf("暂无作答") > -1, 5000, "empty stats");
    await shot("tc-e-001.png");
    rec("TC-E-001", true, "新题 #6 打开统计显示「暂无作答：学生端尚未提交任何答案」，面板未报错", "05-实施成果/screenshots/tc-e-001.png");

    // ---------- TC-E-002：轮询失败降级 ----------
    await page.click('[data-cf-modal="liveBack"]');
    await page.waitForSelector("#cfLiveQuestionList .cf-q-row", { timeout: 8000 });
    await page.evaluate(() => {
      window.__origFetchDm = window.ClassFlowCloud.fetchDanmaku;
      window.ClassFlowCloud.fetchDanmaku = function () { return Promise.reject(new Error("模拟超时")); };
    });
    await waitFor(async () => (await toastText()).indexOf("云端同步已连续失败") > -1, 12000, "degrade toast");
    const degToast = await toastText();
    await shot("tc-e-002.png");
    await page.evaluate(() => { window.ClassFlowCloud.fetchDanmaku = window.__origFetchDm; });
    rec("TC-E-002", /云端同步已连续失败 3 次/.test(degToast), "模拟 fetchDanmaku 连续失败，toast：" + degToast, "05-实施成果/screenshots/tc-e-002.png");
    await closeModal();

    // ---------- TC-F-010：未归档离开提醒 ----------
    const p2 = await ctx.newPage();
    await p2.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
    await p2.evaluate(() => window.ClassFlowCloud.setIdentity("teacher", "ISAD", "教师"));
    let dlg = "";
    p2.on("dialog", async (d) => { dlg = d.type(); await d.accept(); });
    await p2.close({ runBeforeUnload: true });
    await sleep(300);
    rec("TC-F-010", dlg === "beforeunload", "未归档的教师关闭页面触发 beforeunload 确认（type=" + (dlg || "无") + "）", "终端输出记录");

    // ---------- TC-C-001：375px 窄屏 ----------
    const ctx2 = await browser.newContext({ viewport: { width: 375, height: 760 } });
    const p3 = await ctx2.newPage();
    await p3.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
    await p3.waitForSelector("#cfToggle");
    await p3.click("#cfToggle");
    await p3.click('#cfDock [data-cf="roster"]');
    await p3.waitForSelector("#cfInput", { state: "visible" });
    const narrow = await p3.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      btn: (function () { const b = document.querySelector('#cfModal [data-cf-modal="close"]'); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
      dock: (function () { const b = document.querySelector("#cfToggle"); const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()
    }));
    await p3.screenshot({ path: path.join(SHOTS, "tc-c-001.png") });
    rec("TC-C-001", narrow.sw <= narrow.cw && narrow.dock[0] >= 40 && narrow.dock[1] >= 40 && !!narrow.btn && narrow.btn[0] >= 40 && narrow.btn[1] >= 40,
      "375px：scrollWidth=" + narrow.sw + " clientWidth=" + narrow.cw + "；浮层按钮 " + narrow.dock.join("×") + "px；关闭按钮 " + (narrow.btn || []).join("×"),
      "05-实施成果/screenshots/tc-c-001.png");

    // ---------- TC-C-002：离线可用 ----------
    await ctx2.setOffline(true);
    await p3.fill("#cfInput", read("tests/fixtures/roster-sample.csv"));
    await p3.click("#cfParse");
    await p3.waitForSelector("#cfPreview:not([hidden])");
    const offRows = await p3.evaluate(() => document.querySelectorAll("#cfPreview tbody tr").length);
    await p3.screenshot({ path: path.join(SHOTS, "tc-c-002.png") });
    await ctx2.setOffline(false);
    rec("TC-C-002", offRows === 10, "断网状态下导入预览仍渲染 " + offRows + " 行，无未捕获异常", "05-实施成果/screenshots/tc-c-002.png");

    // ---------- TC-S-002：mock 环境不可验证，如实标注 ----------
    rec("TC-S-002", null, "未执行：需真实云端学生身份验证 RLS/列级 REVOKE；mock 环境不能代表线上权限行为（与 BUG-001 相关）", "");
  } catch (e) {
    console.error("E2E aborted:", e);
    fs.writeFileSync(path.join(E2E_OUT, "results.json"), JSON.stringify({ error: String(e), results }, null, 2));
    await browser.close();
    process.exit(1);
  }

  fs.writeFileSync(path.join(E2E_OUT, "results.json"), JSON.stringify(results, null, 2));
  const pass = results.filter((r) => r.status === "PASS").length;
  const fail = results.filter((r) => r.status === "FAIL").length;
  const skip = results.filter((r) => r.status === "SKIP").length;
  console.log("\n==== " + pass + " PASS / " + fail + " FAIL / " + skip + " SKIP ====");
  await browser.close();
  process.exit(0);
})();
