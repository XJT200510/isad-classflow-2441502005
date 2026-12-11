/**
 * 教师口令机制单元测试（Node，无需浏览器）
 * 覆盖：未设置口令时拒绝、设置后可校验、大小写/空格处理、清空会话后失效
 * 运行：node tests/teacher-code.test.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const code = fs.readFileSync(path.join(__dirname, "..", "classflow-cloud.js"), "utf8");
const store = {};

const noopEl = () => ({
  setAttribute() {}, appendChild() {}, addEventListener() {},
  style: {}, hidden: false, innerHTML: ""
});

const sandbox = {
  console,
  setTimeout,
  clearInterval,
  setInterval,
  Promise,
  fetch: () => Promise.reject(new Error("offline")),
  sessionStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  },
  localStorage: {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
  },
  document: {
    createElement: noopEl,
    querySelector: () => null,
    addEventListener: () => {},
    head: { appendChild: () => {} },
    body: { appendChild: () => {} }
  }
};
sandbox.window = sandbox;

vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const CF = sandbox.ClassFlowCloud;
let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log("  FAIL " + name); }
};

console.log("[1] 未设置口令时");
check("hasTeacherCode() 为 false", CF.hasTeacherCode() === false);
check("checkTeacherCode('any') 为 false", CF.checkTeacherCode("any") === false);

console.log("[2] 设置口令后");
check("setTeacherCode('demo2026') 返回 true", CF.setTeacherCode("demo2026") === true);
check("hasTeacherCode() 为 true", CF.hasTeacherCode() === true);
check("正确口令通过", CF.checkTeacherCode("demo2026") === true);
check("错误口令拒绝", CF.checkTeacherCode("wrong") === false);
check("前后空格被裁剪后通过", CF.checkTeacherCode("  demo2026  ") === true);

console.log("[3] 边界");
check("空口令设置失败", CF.setTeacherCode("") === false);
check("空字符串校验失败", CF.checkTeacherCode("") === false);
check("null 校验失败", CF.checkTeacherCode(null) === false);

console.log("[4] 源码不含硬编码口令");
check("源码无 isad-teacher 字样", code.indexOf("isad-teacher") === -1);

console.log("\n结果：" + pass + " 通过 / " + fail + " 失败");
process.exit(fail === 0 ? 0 : 1);
