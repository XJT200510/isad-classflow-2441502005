/** 回归检查 R2 / R5（12/20）：原有功能未被破坏 */
const path = require("path");
const { chromium } = require(process.env.PW_PATH || "playwright-core");
const ROOT = path.join(__dirname, "..");
const SHOTS = path.join(ROOT, "05-实施成果", "screenshots");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8000";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(BASE + "/tests/harness.html", { waitUntil: "load" });
  await page.waitForSelector("#cfToggle");
  async function openTools(){ const h = await page.locator("#cfTools").getAttribute("hidden"); if(h !== null) await page.click("#cfToggle"); }
  // 导入样例名单（回归起点）
  await openTools();
  await page.click('#cfDock [data-cf="roster"]');
  await page.waitForSelector("#cfInput", { state: "visible" });
  await page.fill("#cfInput", require("fs").readFileSync(path.join(ROOT, "tests/fixtures/roster-sample.csv"), "utf8"));
  await page.click("#cfParse");
  await page.waitForSelector("#cfPreview:not([hidden])");
  await page.click("#cfConfirm");
  await page.waitForSelector(".cf-modal-body .cf-ok");
  await page.click("#cfModal .cf-modal-close");
  // R2 考勤状态标记
  await openTools();
  await page.click('#cfDock [data-cf="roster"]');
  await page.waitForSelector("#cfRosterRows tr");
  const before = await page.evaluate(() => document.querySelector("#cfRosterRows tr select") ? document.querySelector("#cfRosterRows tr select").value : null);
  await page.evaluate(() => {
    const sel = document.querySelector('#cfRosterRows tr select');
    sel.value = "请假";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.querySelector("#cfRosterRows tr select").value);
  const toast = await page.evaluate(() => { const t = document.getElementById("cfToast"); return t ? t.textContent : ""; });
  console.log("R2:", before, "->", after, "| toast:", toast);
  await page.screenshot({ path: path.join(SHOTS, "reg-roster-status.png") });
  await page.click("#cfModal .cf-modal-close");
  // R5 练习入口
  await openTools();
  await page.click('#cfDock [data-cf="practice"]');
  await page.waitForTimeout(800);
  const pTitle = await page.evaluate(() => { const m = document.querySelector("#cfModal"); return m && !m.hidden ? (m.querySelector(".cf-modal-title") || {}).textContent : "(无弹窗)"; });
  console.log("R5 modal title:", pTitle, "| url:", page.url());
  await page.screenshot({ path: path.join(SHOTS, "reg-practice.png") });
  await browser.close();
})();
