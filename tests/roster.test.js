/**
 * 名单校验单元测试（A1）
 * 覆盖：重复学号、学号格式、专业缺省、正常数据不误判
 * 运行：node tests/roster.test.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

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
  sessionStorage: {
    getItem: () => null, setItem: noop, removeItem: noop
  },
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

console.log("[1] 解析与列映射");
const text = [
  "学号,姓名,专业",
  "2441502005,张三,信息管理",
  "2441502005,李四,信息管理",
  "1234,王五,",
  "2441502006,赵六,档案学"
].join("\n");
const parsed = CF.parseText(text);
ok("解析出 4 行数据", parsed.rows.length === 4);
const mapping = CF.guessMapping(parsed);
ok("学号列映射正确", mapping.学号 === 0);
ok("姓名列映射正确", mapping.姓名 === 1);
ok("专业列映射正确", mapping.专业 === 2);

console.log("[2] 重复学号");
const checks = CF.validateRoster(parsed, mapping);
ok("第 2 行标记与第 1 行重复", checks[1].msgs.some((m) => m.indexOf("第 1 行重复") > -1));
ok("第 1 行不误判重复", checks[0].msgs.every((m) => m.indexOf("重复") === -1));

console.log("[3] 学号格式");
ok("第 3 行学号 1234 判为格式错误", checks[2].msgs.some((m) => m.indexOf("8–12 位") > -1));
ok("第 1 行合法学号不报格式", checks[0].msgs.every((m) => m.indexOf("8–12") === -1));

console.log("[4] 专业缺省");
ok("第 3 行专业缺失被标出", checks[2].msgs.some((m) => m.indexOf("专业未填写") > -1));
ok("专业缺省回填为未填写", checks[2].major === "未填写");

console.log("[5] 正常数据不误判");
ok("第 4 行无任何异常", checks[3].msgs.length === 0);

console.log("[6] 边界：全空行");
const blank = CF.parseText("学号,姓名,专业\n,,\n,, ");
const bmap = CF.guessMapping(blank);
const bchk = CF.validateRoster(blank, bmap);
ok("空行不产生异常提示", bchk.every((c) => c.msgs.length === 0));

console.log("[7] 边界：学号位数");
const edge = CF.parseText("学号,姓名,专业\n1234567,七位,\n12345678,八位,甲\n123456789012,十二位,乙\n1234567890123,十三位,丙");
const echk = CF.validateRoster(edge, CF.guessMapping(edge));
ok("7 位判非法", echk[0].msgs.some((m) => m.indexOf("8–12") > -1));
ok("8 位合法", echk[1].msgs.every((m) => m.indexOf("8–12") === -1));
ok("12 位合法", echk[2].msgs.every((m) => m.indexOf("8–12") === -1));
ok("13 位判非法", echk[3].msgs.some((m) => m.indexOf("8–12") > -1));

console.log("[8] 班级字段");
const clsText = [
  "学号,姓名,专业,班级",
  "2441502005,张三,信息管理,信息2401",
  "2441502006,李四,信息管理,",
  "2441502007,王五,档案学,档案2401"
].join("\n");
const clsParsed = CF.parseText(clsText);
const clsMap = CF.guessMapping(clsParsed);
ok("班级列映射到第 4 列", clsMap.班级 === 3);
const clsChk = CF.validateRoster(clsParsed, clsMap);
ok("第 1 行班级取值为 信息2401", clsChk[0].cls === "信息2401" && clsChk[0].msgs.length === 0);
ok("第 2 行班级为空被标出", clsChk[1].msgs.some((m) => m.indexOf("班级未填写") > -1));
ok("第 2 行班级缺省回填为未填写", clsChk[1].cls === "未填写");
ok("第 3 行班级 档案2401 正常", clsChk[2].cls === "档案2401" && clsChk[2].msgs.length === 0);

console.log("[9] 无班级列不误报");
const noCls = CF.parseText("学号,姓名,专业\n2441502005,张三,信息管理");
const noClsMap = CF.guessMapping(noCls);
ok("无班级列时映射为空", noClsMap.班级 === undefined);
const noClsChk = CF.validateRoster(noCls, noClsMap);
ok("无班级列不报班级未填写", noClsChk[0].msgs.every((m) => m.indexOf("班级") === -1));
ok("无班级列时 cls 为空字符串", noClsChk[0].cls === "");

console.log("\n结果：" + pass + " 通过 / " + fail + " 失败");
process.exit(fail === 0 ? 0 : 1);
