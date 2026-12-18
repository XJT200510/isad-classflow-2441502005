/** 权限复核（上线清单 #1）：学生身份调用教师接口应被拒绝 */
const { chromium } = require(process.env.PW_PATH || "playwright-core");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8000";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  const page = await (await browser.newContext()).newPage();
  await page.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
  await page.waitForSelector("#cfToggle");
  const r = await page.evaluate(async () => {
    window.ClassFlowCloud.setIdentity("student", "ISAD", "学生甲");
    const out = {};
    try { await window.ClassFlowCloud.fetchAnswers(1); out.fetchAnswers = "ALLOWED"; }
    catch (e) { out.fetchAnswers = "REJECTED: " + e.message; }
    try { await window.ClassFlowCloud.fetchQuestionAnswer(1); out.fetchQuestionAnswer = "ALLOWED"; }
    catch (e) { out.fetchQuestionAnswer = "REJECTED: " + e.message; }
    return out;
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
})();
