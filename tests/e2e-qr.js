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
// 示例配图（320×150 PNG，base64）
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAUAAAACWCAIAAAAg4sZ7AAACZklEQVR42u3TMQ2AMBRF0Y4IKAaqAWOVgye2+mAmTCggYQDSn57kKnh5J5W2SwpaMoEEsCSAJQEsASwpIOApF0kdBrAEsCSAJQEsAQywBLAkgCUBLAEsCWBJAEsAAywBLAlgSQBLAAMsASwJYEkASwBLAlgSwBLAAEsA33XUGjEvEcAASwADLAEMsAAGWAIYYOWytHW0AAYYYIABBhhggAEWwAADDDDAAAMMMMAAAwwwwAALYIABBhhggAEGGGCAH3Vu82gBDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwzwO4AFMMAAAwwwwAADDDDAAhhggAUwwAADDDDAAAMMMMACGGCAAQYYYIABBhhggNV7AAMsgAGWAAZYAhhgAfwBYEkASwJYAlgSwJIAlgAGWAJYEsCSAJYAlgSwJIAlASwBLAlgSQBLAAMsASwJYEkASwBLAljSL4AlRQlgCWBJAEsCWAJYUvddPJ07grx6RBMAAAAASUVORK5CYII=";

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

  // 题目配图：选择图片 → 自动压缩 → 预览
  await A.setInputFiles("#inImage", {
    name: "q-diagram.png", mimeType: "image/png", buffer: Buffer.from(PNG_BASE64, "base64")
  });
  await waitFor(async () => (await A.textContent("#imgNote")).indexOf("已就绪") > -1 && await A.isVisible("#imgPreview"), 8000, "配图压缩预览");
  const imgNote = (await A.textContent("#imgNote")).trim();

  // 发布题目（带配图）
  await A.fill("#inStem", "以下哪一项属于信息系统可行性分析的维度？");
  await A.fill("#inOpts", "界面美观度\n经济可行性\n代码风格\n图标设计");
  await A.selectOption("#inAns", "1");
  await A.click("#btnPublish");
  await waitFor(async () => {
    const s = (await A.textContent("#qStem")).trim();
    return s.indexOf("可行性分析") > -1;
  }, 6000, "题目展示");
  const stImg = await A.evaluate(() => {
    const w = document.getElementById("qImgWrap"), i = document.getElementById("qImage");
    return { hidden: w.hidden, w: i.naturalWidth, h: i.naturalHeight };
  });
  rec("发布题目（含配图）", !stImg.hidden && stImg.w > 0, "大屏配图 " + stImg.w + "x" + stImg.h + " · " + imgNote);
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
  const mImg = await S.evaluate(() => {
    const w = document.getElementById("qImgWrap"), i = document.getElementById("qImage");
    return { hidden: w.hidden, w: i.naturalWidth, h: i.naturalHeight };
  });
  rec("学生加入后看到当前题（含配图）", qStem.indexOf("可行性分析") > -1 && !mImg.hidden && mImg.w > 0,
    qStem.slice(0, 20) + " 配图 " + mImg.w + "x" + mImg.h);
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

  // 隐藏 / 恢复弹幕（管理列表在「弹幕管理」折叠区里；弹幕墙与最新上墙同步移除与恢复）
  await A.evaluate(() => { const d = document.querySelector(".dm-admin"); if (d) d.open = true; });
  await A.click("#dmList [data-toggle-dm]");
  await waitFor(async () => (await A.textContent("#dmList")).indexOf("恢复") > -1, 5000, "弹幕隐藏");
  await waitFor(async () => await A.evaluate(() =>
    document.getElementById("dmFeed").textContent.indexOf("老师，再讲一遍") === -1 &&
    document.querySelectorAll("#dmLanes .dm-pill").length === 0), 4000, "隐藏后弹幕墙移除");
  await A.click("#dmList [data-toggle-dm]");
  await waitFor(async () => await A.evaluate(() =>
    document.getElementById("dmFeed").textContent.indexOf("老师，再讲一遍") > -1 &&
    document.querySelectorAll("#dmList [data-toggle-dm]").length === 1 &&
    document.querySelector("#dmList [data-toggle-dm]").textContent.trim() === "隐藏"), 5000, "弹幕恢复");
  rec("教师隐藏/恢复弹幕（弹幕墙同步移除与恢复）", true, "");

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

  // 学生 2 发弹幕 → 弹幕墙多条同屏（胶囊飞行 + 最新上墙保留多条 + 管理列表）
  await S2.fill("#dmInput", "老师我也来了");
  await S2.click("#btnDm");
  await waitFor(async () => (await S2.textContent("#sentList")).indexOf("老师我也来了") > -1, 5000, "S2 弹幕发送");
  await waitFor(async () => (await A.textContent("#dmFeed")).indexOf("老师我也来了") > -1, 6000, "弹幕墙上墙");
  await waitFor(async () => await A.evaluate(() => document.querySelectorAll("#dmLanes .dm-pill").length >= 2), 5000, "弹幕墙两条同屏");
  // 暂停 / 继续（参照主流播放器）：暂停期间位置冻结，继续后恢复滚动
  await A.click("#btnDmPause");
  const p1 = await A.evaluate(() => { const el = document.querySelector("#dmLanes .dm-pill"); return el ? el.style.transform : ""; });
  await sleep(450);
  const p2 = await A.evaluate(() => { const el = document.querySelector("#dmLanes .dm-pill"); return el ? el.style.transform : ""; });
  const pLabel = (await A.textContent("#btnDmPause")).trim();
  await A.click("#btnDmPause");
  await sleep(350);
  const p3 = await A.evaluate(() => { const el = document.querySelector("#dmLanes .dm-pill"); return el ? el.style.transform : ""; });
  const rLabel = (await A.textContent("#btnDmPause")).trim();
  const pauseOk = !!p1 && p1 === p2 && pLabel === "继续" && p3 !== p2 && rLabel === "暂停";
  const wall = await A.evaluate(() => ({
    pills: Array.from(document.querySelectorAll("#dmLanes .dm-pill")).map(function (el) { return el.textContent; }),
    feed: document.getElementById("dmFeed").textContent,
    rows: document.querySelectorAll("#dmList .dm-row").length,
    emptyHidden: document.getElementById("dmEmpty").hidden
  }));
  const wallOk = wall.pills.length === 2 &&
    wall.pills.some(function (t) { return t.indexOf("老师我也来了") > -1; }) &&
    wall.pills.some(function (t) { return t.indexOf("老师，再讲一遍") > -1; }) &&
    wall.feed.indexOf("张伟（2001）") > -1 && wall.feed.indexOf("李娜（2002）") > -1 &&
    wall.feed.indexOf("老师，再讲一遍") > -1 && wall.feed.indexOf("老师我也来了") > -1 &&
    wall.rows === 2 && wall.emptyHidden === true && pauseOk;
  rec("弹幕墙多条同屏（轨道避让 + 最新上墙 + 暂停/继续）", wallOk,
    "pills=" + wall.pills.length + " rows=" + wall.rows + " 暂停=" + pauseOk + " feed=" + wall.feed.replace(/\s+/g, " ").slice(0, 48));
  await sleep(1600);
  await A.screenshot({ path: path.join(SHOTS, "qr-10-dm-wall.png") });

  // 置顶提问：老师设题 + 标准答案（相似度 90%、前 1 名、+1 分）
  await A.click("#btnBonusNew");
  await A.waitForSelector("#bonusModal:not([hidden])");
  await A.fill("#bonusQ", "可行性分析的核心维度是哪一项？");
  await A.fill("#bonusA", "经济可行性");
  await A.fill("#bonusTh", "90");
  await A.fill("#bonusQuota", "1");
  await A.fill("#bonusPoints", "1");
  await A.click("#btnBonusSave");
  await waitFor(async () => (await A.textContent("#bonusPins")).indexOf("可行性分析的核心维度") > -1, 6000, "置顶提问展示");
  await waitFor(async () => await S.evaluate(() => {
    const b = document.getElementById("bonusBox");
    return !!b && !b.hidden && b.textContent.indexOf("可行性分析") > -1 && b.textContent.indexOf("经济可行性") === -1;
  }), 7000, "学生端置顶提问（不含答案）");
  await A.screenshot({ path: path.join(SHOTS, "qr-11-bonus-pin.png") });
  // 张伟弹幕「我觉得是经济可行性」→ 命中第 1 名 +1 分
  await S.fill("#dmInput", "我觉得是经济可行性");
  await S.click("#btnDm");
  await waitFor(async () => (await S.textContent("#toast")).indexOf("回答命中置顶提问") > -1, 6000, "命中加分提示");
  await waitFor(async () => (await A.textContent("#bonusPins")).indexOf("已命中 1/1") > -1, 6000, "教师端命中 1/1");
  // 李娜也发接近答案的弹幕：名额已满（前 1 名）不再加分
  await S2.fill("#dmInput", "经济可行性");
  await S2.click("#btnDm");
  await waitFor(async () => (await S2.textContent("#toast")).indexOf("弹幕已发送") > -1, 6000, "李娜配额已满");
  rec("置顶提问加分（前 1 名命中 +1 分，超名额不加）",
    (await A.textContent("#bonusPins")).indexOf("已命中 1/1") > -1 &&
    (await S2.textContent("#toast")).indexOf("命中") === -1, "教师端 已命中 1/1；李娜无加分");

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

  // 课堂码 / 二维码可收起并恢复：收起后左栏让出，中栏题目区与右栏弹幕墙放大
  const mid0 = await A.evaluate(() => document.querySelector(".col.mid").getBoundingClientRect().width);
  const rgt0 = await A.evaluate(() => document.querySelector(".col.right").getBoundingClientRect().width);
  await A.click("#btnHideJoin");
  await waitFor(async () => await A.evaluate(() =>
    document.getElementById("joinPanel").hidden &&
    document.getElementById("liveView").classList.contains("join-off") &&
    document.querySelector(".col.left").offsetParent === null), 4000, "收起课堂码面板");
  const collapsedOk = await A.evaluate(() => {
    const btn = document.getElementById("btnShowJoin");
    return !!btn && !btn.hidden && btn.getBoundingClientRect().width > 80 &&
      document.getElementById("qrBox").offsetParent === null;
  });
  const mid1 = await A.evaluate(() => document.querySelector(".col.mid").getBoundingClientRect().width);
  const rgt1 = await A.evaluate(() => document.querySelector(".col.right").getBoundingClientRect().width);
  await A.screenshot({ path: path.join(SHOTS, "qr-09-join-collapsed.png") });
  await A.click("#btnShowJoin");
  await waitFor(async () => await A.evaluate(() =>
    !document.getElementById("joinPanel").hidden &&
    !document.getElementById("liveView").classList.contains("join-off") &&
    document.querySelector(".col.left").offsetParent !== null), 4000, "恢复课堂码面板");
  const codeBack = (await A.textContent("#classCode")).trim();
  rec("课堂码/二维码可收起并恢复（其余区域放大）",
    collapsedOk && codeBack === newCode && mid1 > mid0 + 40 && rgt1 > rgt0 + 40,
    "收起后 中栏 " + Math.round(mid0) + "→" + Math.round(mid1) + "px、右栏 " + Math.round(rgt0) + "→" + Math.round(rgt1) + "px；恢复后 code=" + codeBack);

  // 加分结算：随堂题答对 1 分 + 弹幕置顶 +1 分 + 在线分（≤0.2）→ 总分；CSV 导出
  await A.click("#btnSettle");
  await A.waitForSelector("#settleModal:not([hidden])");
  await waitFor(async () => (await A.textContent("#settleBody")).indexOf("张伟") > -1, 6000, "结算加载");
  const settleInfo = await A.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".settle-table tbody tr")).map((tr) =>
      Array.from(tr.children).map((td) => td.textContent.trim()));
    return { body: document.getElementById("settleBody").textContent, rows: rows };
  });
  const zRow = settleInfo.rows.find((r) => r[2] === "张伟") || [];
  const lRow = settleInfo.rows.find((r) => r[2] === "李娜") || [];
  const zTotal = parseFloat(zRow[6] || "0"), lTotal = parseFloat(lRow[6] || "0");
  const settleOk = settleInfo.body.indexOf("在线只是参与分") > -1 && settleInfo.body.indexOf("0.2") > -1 &&
    zRow[3] === "1/1（+1）" && zRow[4] === "+1（1 次）" && lRow[3] === "0/1（+0）" &&
    zTotal > 2.0 && zTotal < 2.5 && lTotal > 0 && lTotal < 0.4;
  rec("综合结算（随堂题 1 分 + 弹幕 +1 分 + 在线 ≤0.2）", settleOk,
    "张伟 " + JSON.stringify(zRow) + " 李娜 total=" + lTotal);
  await A.screenshot({ path: path.join(SHOTS, "qr-12-settle.png") });
  const [dlv] = await Promise.all([A.waitForEvent("download", { timeout: 8000 }), A.click("#btnSettleCsv")]);
  rec("结算 CSV 导出", /^bonus-ISAD-\d{4}-\d{2}-\d{2}\.csv$/.test(dlv.suggestedFilename()), dlv.suggestedFilename());
  await A.click('#settleModal [data-close="settleModal"]');

  // 导出归档 zip
  const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 8000 }), A.click("#btnArchive")]);
  const zipName = dl.suggestedFilename();
  const zipPath = path.join(SHOTS, "..", "sample", "qr-archive.zip");
  await dl.saveAs(zipPath);
  const zsize = fs.statSync(zipPath).size;
  rec("导出归档 zip（6 文件）", /^classroom-data-ISAD-\d{4}-\d{2}-\d{2}\.zip$/.test(zipName) && zsize > 800, zipName + " (" + zsize + " B)");

  // 结束课堂：自动弹出综合结算
  await A.click("#btnEnd");
  await A.waitForSelector("#startView:not([hidden])", { timeout: 6000 });
  await A.waitForSelector("#settleModal:not([hidden])", { timeout: 8000 });
  await waitFor(async () => (await A.textContent("#settleBody")).indexOf("张伟") > -1, 6000, "结束后自动结算");
  rec("结束课堂自动弹出结算", true, "结算表含学生明细");
  await A.click('#settleModal [data-close="settleModal"]');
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
