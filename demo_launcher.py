#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ClassFlow 演示启动器（零依赖，仅用 Python 标准库）。

用法：
  python demo_launcher.py                 # 交互菜单（双击 start-demo.bat 等同）
  python demo_launcher.py --mode mock     # 安全演示：本地 mock，不碰线上（推荐）
  python demo_launcher.py --mode real     # 真实云端演示（需要 vendor/ 下 SDK）
  python demo_launcher.py --mode serve    # 只起服务，不自动开浏览器
  python demo_launcher.py --mode qr       # 手机扫码课堂（局域网：教师大屏 + 学生扫码）
  python demo_launcher.py --selftest      # 语法 + 单元测试（JS + 后端）
  可选：--port 8000  --no-open
"""
import argparse
import http.server
import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
SDK_REL = os.path.join("vendor", "workbuddy-cloud-sdk.global.js")
PAGES = {
    "mock": "tests/harness.html",   # 本地 mock 云端（默认空数据，可显式载入演示题库；双窗口共享状态）
    "real": "demo.html",            # 正式演示台（真实云端）
    "serve": "demo.html",
}


def has_sdk():
    return os.path.exists(os.path.join(ROOT, SDK_REL))


def port_in_use(p):
    # Windows 下 SO_REUSEADDR 允许重复绑同一端口，因此用「能否连上」判断占用
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(0.3)
    try:
        return s.connect_ex(("127.0.0.1", p)) == 0
    finally:
        s.close()


def find_port(start=8000, tries=30):
    for p in range(start, start + tries):
        if not port_in_use(p):
            return p
    raise RuntimeError("找不到可用端口（%d–%d）" % (start, start + tries - 1))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):  # 安静模式：不刷访问日志
        pass


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True


def serve(port):
    httpd = Server(("127.0.0.1", port), Handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd


def base_url(port):
    return "http://127.0.0.1:%d/" % port


def open_pages(port, mode):
    """mock / real 模式各开两个标签页（教师端+学生端双窗口演示用）。"""
    if mode == "serve":
        return
    url = base_url(port) + PAGES[mode] + ("?fresh=1" if mode == "mock" else "")
    try:
        webbrowser.open(url, new=1)
        time.sleep(0.4)
        webbrowser.open(url, new=1)
    except Exception as e:  # 打不开浏览器不影响服务
        print("  （自动打开浏览器失败：%s，请手动复制地址）" % e)


def banner(port, mode):
    url = base_url(port) + PAGES[mode]
    print("")
    print("=" * 58)
    print("  ClassFlow 演示服务已启动")
    print("=" * 58)
    print("  演示地址 : %s" % url)
    print("  根地址   : %s" % base_url(port))
    if mode == "mock":
        print("  模式     : 安全演示（本地 mock，不读写线上；默认空数据，已清空上次演示留下的题目/作答/弹幕/名单）")
        print("  演示题库 : 需要 5 题 + 20 条作答 + 2 条弹幕的示例题库时，在教师端点「载入演示题库」")
    elif mode == "real":
        print("  模式     : 真实云端演示")
        if not has_sdk():
            print("  ⚠ 未发现 %s" % SDK_REL)
            print("    云端功能会不可用；请按 vendor/README.md 从基线复制该文件，")
            print("    或改用菜单 [1] 安全演示（mock）。")
    print("-" * 58)
    print("  提示 1：教师端首次进入先点「在本机设置教师口令」（任意口令，如 demo123）")
    print("  提示 2：已自动打开两个标签页，把其中一个拖成独立窗口 = 学生端")
    print("  提示 3：关闭本窗口或按 Ctrl+C 即停止服务")
    print("=" * 58)
    print("")


def run_server_mode(mode, port_start, do_open):
    if mode == "real" and not has_sdk():
        print("")
        print("⚠ 真实云端演示需要 vendor/workbuddy-cloud-sdk.global.js，但当前不存在。")
        print("  请按 vendor/README.md 从基线复制，或改用安全演示（mock）。")
        if sys.stdin.isatty():
            ans = input("  仍然继续启动真实模式？[y/N] ").strip().lower()
            if ans != "y":
                return 1
        else:
            print("  非交互环境：继续启动（云端功能将不可用）")
    port = find_port(port_start)
    httpd = serve(port)
    banner(port, mode)
    if do_open:
        open_pages(port, mode)
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\n已停止演示服务。")
    finally:
        httpd.shutdown()
        httpd.server_close()
    return 0


def run_qr_mode(port_start, do_open):
    """手机扫码课堂：交给 server.py（局域网 0.0.0.0，同源 API + SSE）。"""
    port = find_port(port_start)
    cmd = [sys.executable, os.path.join(ROOT, "server.py"), "--port", str(port)]
    if not do_open:
        cmd.append("--no-open")
    try:
        return subprocess.call(cmd)
    except KeyboardInterrupt:
        return 0


def selftest():
    """语法检查（前端 JS + 后端 Python）+ 单元测试（53 条 JS + 10 项后端）。"""
    print("正在自检：语法 + 单元测试（JS + 后端）")
    ok_all = True
    node = None
    for cand in ("node", "node.exe"):
        try:
            subprocess.run([cand, "--version"], capture_output=True, check=True)
            node = cand
            break
        except Exception:
            continue
    # 后端语法检查（不依赖 node）
    r = subprocess.run([sys.executable, "-m", "py_compile",
                        os.path.join(ROOT, "server.py"), os.path.join(ROOT, "demo_launcher.py")],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    print("  %s py_compile server.py / demo_launcher.py" % ("PASS" if r.returncode == 0 else "FAIL"))
    ok_all = ok_all and r.returncode == 0
    if not node:
        print("  ⚠ 未检测到 node，跳过前端语法与 JS 单测（仅检查文件存在）")
        for f in ("classflow.js", "classflow-cloud.js", "stage.js", "s.js", "tests/privacy.test.js"):
            print("  %s %s" % ("OK " if os.path.exists(os.path.join(ROOT, f)) else "缺失", f))
        ok_all = ok_all and os.path.exists(os.path.join(ROOT, "classflow.js"))
    else:
        for f in ("classflow.js", "classflow-cloud.js", "app.js", "stage.js", "s.js"):
            r = subprocess.run([node, "--check", os.path.join(ROOT, f)], capture_output=True, text=True)
            print("  %s node --check %s" % ("PASS" if r.returncode == 0 else "FAIL", f))
            ok_all = ok_all and r.returncode == 0
        for t in ("tests/privacy.test.js", "tests/roster.test.js", "tests/teacher-code.test.js"):
            r = subprocess.run([node, os.path.join(ROOT, t)], capture_output=True, text=True, encoding="utf-8", errors="replace")
            last = (r.stdout or r.stderr or "").strip().splitlines()[-1:] or [""]
            passed = r.returncode == 0
            print("  %s %s  %s" % ("PASS" if passed else "FAIL", t, last[0]))
            ok_all = ok_all and passed
    # 后端（扫码课堂）单测
    r = subprocess.run([sys.executable, os.path.join(ROOT, "tests", "test_server.py")], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    tail_lines = [x for x in (r.stderr or r.stdout or "").strip().splitlines() if x.strip()]
    summary = tail_lines[-1] if tail_lines else ""
    passed = r.returncode == 0
    print("  %s tests/test_server.py  %s" % ("PASS" if passed else "FAIL", summary))
    ok_all = ok_all and passed
    print("自检结果：%s" % ("全部通过" if ok_all else "存在失败项，请查看上面输出"))
    return 0 if ok_all else 1


def menu():
    while True:
        print("")
        print("=" * 58)
        print("  ClassFlow 演示启动器")
        print("=" * 58)
        sdk = "已就绪" if has_sdk() else "未放置（真实模式不可用）"
        print("  云端 SDK：%s" % sdk)
        print("  [1] 安全演示（本地 mock，不碰线上）  ★推荐（单机双窗口）")
        print("  [2] 真实云端演示（需 SDK）")
        print("  [3] 仅启动服务（自己开浏览器）")
        print("  [4] 自检（语法 + 单元测试：JS + 后端）")
        print("  [5] 手机扫码课堂（校园网/热点：教师大屏 + 学生扫码答题弹幕）")
        print("  [0] 退出")
        print("-" * 58)
        try:
            c = input("  请选择 [1]: ").strip() or "1"
        except (EOFError, KeyboardInterrupt):
            return 0
        if c == "1":
            return run_server_mode("mock", 8000, True)
        if c == "2":
            return run_server_mode("real", 8000, True)
        if c == "3":
            return run_server_mode("serve", 8000, False)
        if c == "4":
            selftest()
            continue
        if c == "5":
            return run_qr_mode(8000, True)
        if c == "0":
            return 0
        print("  无效选项，请重新输入。")


def main():
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="ClassFlow 演示启动器")
    ap.add_argument("--mode", choices=["mock", "real", "serve", "qr"], help="非交互模式")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    ap.add_argument("--selftest", action="store_true", help="只做语法与单元测试")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.mode == "qr":
        return run_qr_mode(a.port, not a.no_open)
    if a.mode:
        return run_server_mode(a.mode, a.port, not a.no_open)
    return menu()


if __name__ == "__main__":
    sys.exit(main())
