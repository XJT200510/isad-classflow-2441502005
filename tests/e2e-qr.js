/** 扫码课堂端到端测试（Playwright + Edge）：
 *  教师大屏开课 → 二维码/课堂码 → 导入名单 → 发题 → 学生扫码加入（学号+姓名）→ 作答 → 弹幕 → 换码 → 第二名学生 → 结束课堂
 *  运行：PW_PATH=D:/_pw/node_modules/playwright-core E2E_BASE=http://127.0.0.1:8200 node tests/e2e-qr.js
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PW_PATH || "playwright-core");

const ROOT = path.join(__dirname, "..");
const SHOTS = path.join(ROOT, "05-实施成果", "screenshots");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8200";
const EDGE = process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROSTER = path.join(ROOT, "tests", "fixtures", "roster-sample.csv");

const results = [];
function rec(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS " : "FAIL ") + name + "  " + (detail || ""));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, label) {
  const end = Date.now() + (timeout || 8000);
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) { last = e.message; }
    await sleep(120);
  }
  throw new Error("超时: " + (label || "") + " | " + String(last));
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ["--no-sandbox"] });
  const errors = [];

  // ---------- 教师大屏 ----------
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 840 } });
  const A = await ctx.newPage();
  A.on("pageerror", (e) => errors.push("stage pageerror: " + e.message));
  A.on("dialog", (d) => d.accept());   // 确认框（已有课堂重开 / 换码 / 结束）一律确认
  await A.goto(BASE + "/stage.html", { waitUntil: "load" });
  await A.waitForSelector("#btnStart", { timeout: 10000 });
  await A.screenshot({ path: path.join(SHOTS, "qr-00-start.png") });

  await A.click("#btnStart");
  await A.waitForSelector("#liveView:not([hidden])", { timeout: 8000 });
  const code = (await A.textContent("#classCode")).trim();
  rec("开课生成课堂码", /^[A-Z0-9]{6}$/.test(code), "code=" + code);
  const qrInfo = await A.evaluate(() => {
    const svg = document.querySelector("#qrBox svg");
    return { hasSvg: !!svg, pathLen: svg ? (svg.querySelector("path") || {}).getAttribute("d") || "" : "" };
  });
  rec("二维码已生成(SVG)", qrInfo.hasSvg && qrInfo.pathLen.length > 200, "pathLen=" + qrInfo.pathLen.length);
  const joinUrl = (await A.textContent("#joinUrl")).trim();
  rec("加入链接正确", joinUrl.endsWith("/j/" + code), joinUrl);

  // 导入名单（fixture CSV）
  await A.setInputFiles("#rosterFile", ROSTER);
  await waitFor(async () => {
    const t = await A.textContent("#rosterNote");
    return t && t.indexOf("名单已载入 8 人") > -1;
  }, 6000, "名单载入");
  rec("导入名单(CSV)成功", true, await A.textContent("#rosterNote"));

  // 发布题目
  await A.fill("#inStem", "以下哪一项属于信息系统可行性分析的维度？");
  await A.fill("#inOpts", "界面美观度\n经济可行性\n代码风格\n图标设计");
  await A.selectOption("#inAns", "1");
  await A.click("#btnPublish");
  await waitFor(async () => {
    const s = (await A.textContent("#qStem")).trim();
    return s.indexOf("可行性分析") > -1;
  }, 6000, "题目展示");
  rec("发布题目", true, "题干已显示");
  await A.screenshot({ path: path.join(SHOTS, "qr-01-stage-question.png") });

  // ---------- 学生 1（手机视口）：扫码进入 ----------
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const S = await mctx.newPage();
  S.on("pageerror", (e) => errors.push("student pageerror: " + e.message));
  await S.goto(BASE + "/j/" + code, { waitUntil: "load" });
  await S.waitForSelector("#joinView:not([hidden])", { timeout: 8000 });
  const prefCode = await S.inputValue("#inCode");
  rec("扫码进入加入页并带入课堂码", prefCode === code, "inCode=" + prefCode);
  await S.screenshot({ path: path.join(SHOTS, "qr-02-join.png") });

  // 学号格式错误提示（前端）
  await S.fill("#inSid", "1234567");
  await S.fill("#inName", "张伟");
  await S.click("#btnJoin");
  const msg1 = (await S.textContent("#formMsg")).trim();
  rec("学号格式前端拦截(7位)", msg1.indexOf("8–12") > -1, msg1);

  // 名单核验失败（未在名单/姓名不符统一文案）
  await S.fill("#inSid", "2441502001");
  await S.fill("#inName", "张伟伟");
  await S.click("#btnJoin");
  const msg2 = await waitFor(async () => {
    const t = (await S.textContent("#formMsg")).trim();
    return t && t.indexOf("学号或姓名不正确") > -1 ? t : "";
  }, 5000, "核验失败提示");
  rec("名单核验失败统一文案", msg2.indexOf("学号或姓名不正确") > -1, msg2);

  // 正确加入
  await S.fill("#inName", "张伟");
  await S.click("#btnJoin");
  await S.waitForSelector("#qView:not([hidden])", { timeout: 8000 });
  const qStem = (await S.textContent("#qStem")).trim();
  rec("学生加入后看到当前题", qStem.indexOf("可行性分析") > -1, qStem.slice(0, 24));
  const meLabel = (await S.textContent("#meLabel")).trim();
  rec("学生昵称显示 姓名(学号后4位)", meLabel === "张伟（2001）", meLabel);
  await S.screenshot({ path: path.join(SHOTS, "qr-03-student-question.png") });

  // 作答 B（正确项下标 1）
  await S.click('#qOptions .opt[data-choice="1"]');
  await waitFor(async () => (await S.textContent("#answerState")).indexOf("已提交") > -1, 5000, "作答反馈");
  const picked = await S.evaluate(() => document.querySelectorAll("#qOptions .opt.picked").length);
  rec("学生作答并锁定", picked === 1, "picked=" + picked + " state=" + (await S.textContent("#answerState")).trim());
  await S.screenshot({ path: path.join(SHOTS, "qr-04-student-answered.png") });

  // 教师大屏统计更新
  await waitFor(async () => (await A.textContent("#kpiTotal")).indexOf("1 份") > -1, 6000, "教师统计 total");
  const acc = (await A.textContent("#kpiAcc")).trim();
  const comp = (await A.textContent("#kpiComp")).trim();
  rec("教师端统计实时更新", acc === "100%", "作答=" + (await A.textContent("#kpiTotal")) + " 正确率=" + acc + " 完成率=" + comp);

  // 学生发弹幕
  await S.fill("#dmInput", "老师，再讲一遍");
  await S.click("#btnDm");
  await waitFor(async () => (await S.textContent("#sentList")).indexOf("老师，再讲一遍") > -1, 5000, "学生已发送列表");
  rec("学生发送弹幕", true, (await S.textContent("#sentList")).trim().slice(0, 40));

  // 教师端弹幕（实名 + 学号掩码；完整学号仅悬停 title 可见，不进投影画面）
  await waitFor(async () => (await A.textContent("#dmList")).indexOf("老师，再讲一遍") > -1, 6000, "教师弹幕列表");
  const dmText = (await A.textContent("#dmList")).replace(/\s+/g, " ");
  const dmTitle = await A.evaluate(() => {
    const el = document.querySelector("#dmList .sid");
    return el ? el.getAttribute("title") || "" : "";
  });
  const stuText = (await A.textContent("#stuList")).replace(/\s+/g, " ");
  rec("大屏弹幕实名且学号掩码(悬停可见完整学号)",
    dmText.indexOf("张伟（2001）") > -1 && dmText.indexOf("****2001") > -1 && dmText.indexOf("2441502001") === -1 &&
    dmTitle.indexOf("2441502001") > -1 &&
    stuText.indexOf("****2001") > -1 && stuText.indexOf("2441502001") === -1,
    dmText.slice(0, 48) + " | title=" + dmTitle);
  await A.screenshot({ path: path.join(SHOTS, "qr-05-stage-stats-danmaku.png") });

  // 隐藏弹幕
  await A.click("#dmList [data-toggle-dm]");
  await waitFor(async () => (await A.textContent("#dmList")).indexOf("恢复") > -1, 5000, "弹幕隐藏");
  rec("教师隐藏弹幕", true, "");

  // 刷新课堂码（确认 + 新码）
  await A.click("#btnRotate");
  const newCode = await waitFor(async () => {
    const c = (await A.textContent("#classCode")).trim();
    return c !== code && /^[A-Z0-9]{6}$/.test(c) ? c : "";
  }, 6000, "换码生效");
  rec("刷新课堂码", newCode !== code, code + " -> " + newCode);

  // 旧码新设备无法加入（用全新浏览器上下文：无旧 token，避免自动恢复）
  const octx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const S0 = await octx.newPage();
  await S0.goto(BASE + "/j/" + code, { waitUntil: "load" });
  await S0.waitForSelector("#joinView:not([hidden])");
  await S0.fill("#inSid", "2441502003");
  await S0.fill("#inName", "王强");
  await S0.click("#btnJoin");
  const oldMsg = await waitFor(async () => {
    const t = (await S0.textContent("#formMsg")).trim();
    return t && t.indexOf("无效或已更换") > -1 ? t : "";
  }, 5000, "旧码拒绝");
  rec("换码后旧码不能新加入", oldMsg.indexOf("无效或已更换") > -1, oldMsg);
  await octx.close();

  // 学生 2（李娜）用新码加入并答 A
  const mctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const S2 = await mctx2.newPage();
  S2.on("pageerror", (e) => errors.push("student2 pageerror: " + e.message));
  await S2.goto(BASE + "/j/" + newCode, { waitUntil: "load" });
  await S2.waitForSelector("#joinView:not([hidden])");
  await S2.fill("#inSid", "2441502002");
  await S2.fill("#inName", "李娜");
  await S2.click("#btnJoin");
  await S2.waitForSelector("#qView:not([hidden])", { timeout: 8000 });
  await S2.click('#qOptions .opt[data-choice="0"]');
  await waitFor(async () => (await S2.textContent("#answerState")).indexOf("已提交") > -1, 5000, "S2 作答");
  await waitFor(async () => (await A.textContent("#kpiTotal")).indexOf("2 份") > -1, 6000, "教师统计 2 份");
  const acc2 = (await A.textContent("#kpiAcc")).trim();
  rec("第二名学生加入并作答（50%）", acc2 === "50%", "正确率=" + acc2 + " 加入=" + (await A.textContent("#miniJoined")));
  await A.screenshot({ path: path.join(SHOTS, "qr-06-stage-two-students.png") });

  // 学生刷新页面可恢复身份（token）
  await S.reload({ waitUntil: "load" });
  await waitFor(async () => {
    const hv = await S.evaluate(() => !document.getElementById("roomView").hidden);
    return hv;
  }, 6000, "刷新恢复");
  const stAfter = await S.evaluate(() => ({
    hidden: document.getElementById("qView").hidden,
    state: (document.getElementById("answerState") || {}).textContent.trim(),
    me: document.getElementById("meLabel").textContent.trim()
  }));
  rec("学生刷新后恢复身份与已答状态", stAfter.state.indexOf("已提交") > -1 && stAfter.me === "张伟（2001）", JSON.stringify(stAfter));

  // 导出归档 zip
  const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 8000 }), A.click("#btnArchive")]);
  const zipName = dl.suggestedFilename();
  const zipPath = path.join(SHOTS, "..", "sample", "qr-archive.zip");
  await dl.saveAs(zipPath);
  const zsize = fs.statSync(zipPath).size;
  rec("导出归档 zip（6 文件）", /^classroom-data-ISAD-\d{4}-\d{2}-\d{2}\.zip$/.test(zipName) && zsize > 800, zipName + " (" + zsize + " B)");

  // 结束课堂
  await A.click("#btnEnd");
  await A.waitForSelector("#startView:not([hidden])", { timeout: 6000 });
  await S.waitForSelector("#endedView:not([hidden])", { timeout: 6000 });
  const endedText = (await S.textContent("#endedView")).replace(/\s+/g, " ");
  rec("结束课堂后学生端显示已结束", endedText.indexOf("已结束") > -1, endedText.slice(0, 30));
  await S.screenshot({ path: path.join(SHOTS, "qr-07-student-ended.png") });
  await A.screenshot({ path: path.join(SHOTS, "qr-08-stage-ended.png") });

  // 页脚错误
  rec("无未捕获页面错误", errors.length === 0, errors.slice(0, 3).join(" | "));

  const passed = results.filter((r) => r.ok).length;
  console.log("\n==== " + passed + " PASS / " + (results.length - passed) + " FAIL ====");
  await browser.close();
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => {
  console.log("ERR:", (e && e.message ? e.message : String(e)).split("\n").slice(0, 4).join(" | "));
  process.exit(1);
});
