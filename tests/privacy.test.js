/**
 * 伪名化与学情线索单元测试（修正 1 / 修正 2）
 * 运行：node tests/privacy.test.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const nodeCrypto = require("crypto");

const code = fs.readFileSync(path.join(__dirname, "..", "classflow.js"), "utf8");
const noop = () => {};
const el = () => ({
  setAttribute: noop, appendChild: noop, addEventListener: noop,
  style: {}, hidden: false, innerHTML: "", className: "", textContent: "",
  querySelectorAll: () => [], querySelector: () => null,
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false }
});
const store = {};

const sandbox = {
  console, setTimeout, setInterval, clearInterval, clearTimeout, Promise,
  crypto: nodeCrypto.webcrypto,
  TextEncoder,
  btoa: (s) => Buffer.from(s, "binary").toString("base64"),
  atob: (s) => Buffer.from(s, "base64").toString("binary"),
  document: {
    createElement: el,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    head: { appendChild: noop },
    body: { appendChild: noop, removeChild: noop },
    getElementById: () => null
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  },
  sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  navigator: { userAgent: "node" },
  location: { href: "http://localhost/", pathname: "/", search: "", hash: "" },
  URL: { createObjectURL: () => "blob:x", revokeObjectURL: noop },
  Blob: function () {},
  fetch: () => Promise.reject(new Error("offline"))
};
sandbox.window = sandbox;
sandbox.window.addEventListener = noop;

vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const CF = sandbox.ClassFlow;
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log("  PASS " + name); } else { fail++; console.log("  FAIL " + name); } };

(async function () {
  console.log("[1] HMAC 伪名化");
  const keyA = nodeCrypto.webcrypto.getRandomValues(new Uint8Array(32));
  const keyB = nodeCrypto.webcrypto.getRandomValues(new Uint8Array(32));
  const id1 = await CF.hashId(keyA, "2441502005");
  const id2 = await CF.hashId(keyA, "2441502005");
  const id3 = await CF.hashId(keyB, "2441502005");
  ok("同一密钥同一学号结果稳定", id1 === id2);
  ok("不同密钥结果不同", id1 !== id3);
  ok("id 形如 stu- + 10 位十六进制", /^stu-[0-9a-f]{10}$/.test(id1));
  const hex = await CF.hmacHex(keyA, "2441502005");
  const expected = nodeCrypto.createHmac("sha256", Buffer.from(keyA)).update("2441502005").digest("hex");
  ok("与 Node crypto 的 HMAC-SHA-256 一致", hex === expected);
  const unsalted = "stu-" + nodeCrypto.createHash("sha256").update("2441502005").digest("hex").slice(0, 10);
  ok("不等于无盐 SHA-256 截断值", id1 !== unsalted);
  console.log("    (无盐值 " + unsalted + " / HMAC 值 " + id1 + ")");

  console.log("[2] Wilson 95% 区间");
  const near = (a, b) => Math.abs(a - b) < 0.002;
  let ci = CF.wilson95(0, 3);
  ok("n=3 k=0 上界 ≈ 0.562", near(ci[1], 0.562));
  ci = CF.wilson95(1, 3);
  ok("n=3 k=1 上界 ≈ 0.792", near(ci[1], 0.792));
  ci = CF.wilson95(1, 6);
  ok("n=6 k=1 上界 ≈ 0.564", near(ci[1], 0.564));
  ci = CF.wilson95(2, 8);
  ok("n=8 k=2 上界 ≈ 0.591", near(ci[1], 0.591));
  ci = CF.wilson95(0, 0);
  ok("n=0 不报错且为 [0,0]", ci[0] === 0 && ci[1] === 0);

  console.log("[3] 学情线索分档");
  const rows = CF.evaluateClues([
    { name: "甲", n: 1, k: 0, wrongs: [] },
    { name: "乙", n: 2, k: 0, wrongs: [] },
    { name: "丙", n: 3, k: 0, wrongs: [] },
    { name: "丁", n: 3, k: 1, wrongs: [] },
    { name: "戊", n: 5, k: 1, wrongs: [] },
    { name: "己", n: 6, k: 1, wrongs: [] },
    { name: "庚", n: 8, k: 2, wrongs: [] },
    { name: "辛", n: 4, k: 4, wrongs: [] }
  ]);
  const tier = (n) => rows.find((r) => r.name === n).tier;
  ok("1 题错 1 → 数据不足", tier("甲") === "insufficient");
  ok("2 题错 2 → 数据不足", tier("乙") === "insufficient");
  ok("3 题全错 → 待核对", tier("丙") === "check");
  ok("3 题对 1 → 暂不提示（区间上界 79%）", tier("丁") === "ok");
  ok("5 题对 1 → 暂不提示（上界 62.4%）", tier("戊") === "ok");
  ok("6 题对 1 → 待核对（上界 56.4%）", tier("己") === "check");
  ok("8 题对 2 → 待核对（上界 59.1%）", tier("庚") === "check");
  ok("4 题全对 → 暂未见异常", tier("辛") === "ok");

  console.log("\n结果：" + pass + " 通过 / " + fail + " 失败");
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
