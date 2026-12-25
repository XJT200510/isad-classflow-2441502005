#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""后端单测（扫码课堂 server.py）：标准库 unittest。运行：python tests/test_server.py"""
import http.client
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import server as srv  # noqa: E402

# 1×1 也可以；这里用一张 320×150 的示例图（data URL）验证配图链路
PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAACWCAIAAAAg4sZ7AAACZklEQVR42u3TMQ2AMBRF0Y4IKAaqAWOVgye2+mAmTCggYQDSn57kKnh5J5W2SwpaMoEEsCSAJQEsASwpIOApF0kdBrAEsCSAJQEsAQywBLAkgCUBLAEsCWBJAEsAAywBLAlgSQBLAAMsASwJYEkASwBLAlgSwBLAAEsA33XUGjEvEcAASwADLAEMsAAGWAIYYOWytHW0AAYYYIABBhhggAEWwAADDDDAAAMMMMAAAwwwwAALYIABBhhggAEGGGCAH3Vu82gBDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwwwwAADDDDAAAMMMMAAAwzwO4AFMMAAAwwwwAADDDDAAhhggAUwwAADDDDAAAMMMMACGGCAAQYYYIABBhhggNV7AAMsgAGWAAZYAhhgAfwBYEkASwJYAlgSwJIAlgAGWAJYEsCSAJYAlgSwJIAlASwBLAlgSQBLAAMsASwJYEkASwBLAljSL4AlRQlgCWBJAEsCWAJYUvddPJ07grx6RBMAAAAASUVORK5CYII="


class Client:
    def __init__(self, base):
        self.base = base

    def req(self, method, path, body=None, token=None, timeout=6):
        data = None
        headers = {}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = "Bearer " + token
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8")
                try:
                    return r.status, json.loads(raw)
                except Exception:
                    return r.status, raw
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            try:
                obj = json.loads(raw)
            except Exception:
                obj = {"raw": raw}
            return e.code, obj


class QRServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="cf_qr_test_")
        cls.httpd = srv.create_server(
            0, "127.0.0.1", root=ROOT, db_path=os.path.join(cls.tmp, "test.db"), host_ip="127.0.0.1"
        )
        cls.port = cls.httpd.server_address[1]
        cls.base = "http://127.0.0.1:%d" % cls.port
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        cls.thread.start()
        cls.c = Client(cls.base)
        # 名单：两个虚构学号
        st, res = cls.c.req("POST", "/api/roster", {"replace": True, "students": [
            {"studentId": "2440000001", "name": "张三"},
            {"studentId": "2440000002", "name": "李四"},
        ]})
        assert st == 200 and res["loaded"] == 2, (st, res)

    @classmethod
    def tearDownClass(cls):
        try:
            cls.httpd.shutdown()
            cls.httpd.server_close()
        finally:
            shutil.rmtree(cls.tmp, ignore_errors=True)

    def start(self, room="ISAD"):
        st, res = self.c.req("POST", "/api/session/start", {"room": room, "force": True})
        self.assertEqual(st, 200, res)
        return res

    def join(self, code, sid="2440000001", name="张三"):
        return self.c.req("POST", "/api/participants", {"code": code, "studentId": sid, "name": name})

    # 1) 健康检查、静态白名单、/j 跳转
    def test_health_static_and_redirect(self):
        st, h = self.c.req("GET", "/health")
        self.assertEqual(st, 200)
        self.assertTrue(h["ok"])
        self.assertEqual(h["port"], self.port)
        self.assertEqual(h["lanIps"][0]["ip"], "127.0.0.1")
        with urllib.request.urlopen(self.base + "/stage.html", timeout=5) as r:
            html = r.read().decode("utf-8")
        self.assertIn("课堂大屏", html)
        # 仓库其他文件不对外
        st, _ = self.c.req("GET", "/server.py")
        self.assertEqual(st, 404)
        st, _ = self.c.req("GET", "/" + urllib.parse.quote("01-规划与可行性.md"))
        self.assertEqual(st, 404)
        sess = self.start()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", "/j/" + sess["code"])
        resp = conn.getresponse()
        self.assertEqual(resp.status, 302)
        self.assertEqual(resp.getheader("Location"), "/s.html?c=" + sess["code"])
        conn.close()

    # 2) 课堂码生成、重复开课 409、换码后旧码失效、已加入 token 保留、旧设备被顶
    def test_session_code_rotate(self):
        s1 = self.start()
        self.assertEqual(len(s1["code"]), 6)
        self.assertTrue(all(ch in srv.CODE_ALPHABET for ch in s1["code"]))
        st, res = self.c.req("POST", "/api/session/start", {"room": "ISAD"})
        self.assertEqual(st, 409)
        self.assertEqual(res["error"]["code"], "session_exists")

        st, j1 = self.join(s1["code"])
        self.assertEqual(st, 200, j1)
        self.assertEqual(j1["displayName"], "张三（0001）")
        self.assertTrue(j1["verified"])
        token1 = j1["token"]

        st, rot = self.c.req("POST", "/api/session/rotate", {"sessionId": s1["sessionId"]})
        self.assertEqual(st, 200)
        self.assertNotEqual(rot["code"], s1["code"])
        # 旧码不能新加入
        st, bad = self.join(s1["code"])
        self.assertEqual(st, 404)
        # 已加入 token 仍可用
        st, state = self.c.req("GET", "/api/state?token=" + token1)
        self.assertEqual(st, 200)
        self.assertTrue(state["live"])
        # 同账号新设备加入 → 旧 token 失效
        st, j2 = self.join(rot["code"])
        self.assertEqual(st, 200, j2)
        self.assertTrue(j2["rejoined"])
        st, _ = self.c.req("GET", "/api/state?token=" + token1)
        self.assertEqual(st, 401)
        st, state2 = self.c.req("GET", "/api/state?token=" + j2["token"])
        self.assertEqual(st, 200)

    # 3) 加入校验：课堂码格式、学号格式、名单核验统一文案
    def test_join_validation(self):
        s = self.start()
        st, _ = self.c.req("POST", "/api/participants", {"code": s["code"], "studentId": "1234567", "name": "张三"})
        self.assertEqual(st, 400)
        st, _ = self.c.req("POST", "/api/participants", {"code": s["code"], "studentId": "2440000001", "name": ""})
        self.assertEqual(st, 400)
        st, e1 = self.join(s["code"], sid="2440009999", name="王五")
        self.assertEqual(st, 403)
        st, e2 = self.join(s["code"], sid="2440000001", name="李四")
        self.assertEqual(st, 403)
        self.assertEqual(e1["error"]["message"], e2["error"]["message"])  # 不区分学号不存在 / 姓名不符
        st, e3 = self.c.req("POST", "/api/participants", {"code": "ZZZZZZ", "studentId": "2440000001", "name": "张三"})
        self.assertEqual(st, 404)

    # 4) 发布题目 → 学生看不到答案 → 作答 → 重复提交 409 → 教师统计
    def test_question_answer_and_stats(self):
        s = self.start()
        st, j = self.join(s["code"])
        token = j["token"]
        # 配图校验：非图片 data URL / 超限图片一律 400，不产生题目
        st, badimg = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "坏图", "options": ["A", "B"], "answerIndex": 0,
            "image": "data:text/html;base64,PHNjcmlwdD4="
        })
        self.assertEqual(st, 400)
        self.assertEqual(badimg["error"]["code"], "invalid_image")
        big = "data:image/png;base64," + "A" * (srv.IMAGE_MAX_BYTES * 2)
        st, bigr = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "大图", "options": ["A", "B"], "answerIndex": 0,
            "image": big
        }, timeout=20)
        self.assertEqual(st, 400)
        self.assertEqual(bigr["error"]["code"], "image_too_large")
        # 正常发布（带配图）
        st, pub = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "3NF 消除什么？",
            "options": ["重复记录", "传递依赖", "冗余索引"], "answerIndex": 1,
            "image": PNG_DATA_URL
        })
        self.assertEqual(st, 200, pub)
        qid = pub["question"]["id"]
        self.assertEqual(pub["question"]["image"], PNG_DATA_URL)
        st, state = self.c.req("GET", "/api/state?token=" + token)
        self.assertEqual(st, 200)
        self.assertEqual(state["currentQuestion"]["id"], qid)
        self.assertEqual(state["currentQuestion"]["image"], PNG_DATA_URL)
        self.assertNotIn("answerIndex", state["currentQuestion"])
        self.assertIsNone(state["myAnswer"])
        st, ans = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 1}, token=token)
        self.assertEqual(st, 200, ans)
        self.assertTrue(ans["ok"])
        self.assertNotIn("revealed", ans)  # 默认不揭示对错
        st, dup = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 0}, token=token)
        self.assertEqual(st, 409)
        self.assertEqual(dup["error"]["code"], "already_answered")
        st, bad = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 9}, token=token)
        self.assertEqual(st, 400)
        st, ts = self.c.req("GET", "/api/session/state?sessionId=" + s["sessionId"])
        self.assertEqual(st, 200)
        stats = ts["stats"]
        self.assertEqual(stats["total"], 1)
        self.assertEqual(stats["counts"], [0, 1, 0])
        self.assertEqual(stats["correct"], 1)
        self.assertEqual(stats["accuracy"], 100)
        self.assertEqual(stats["joined"], 1)
        self.assertEqual(stats["completion"], 100)
        self.assertEqual(ts["online"], 1)  # last_seen 25 秒内算在线
        self.assertEqual(ts["participants"][0]["studentId"], "2440000001")
        self.assertTrue(ts["participants"][0]["answered"])

    # 5) 揭示对错设置
    def test_reveal_setting(self):
        s = self.start()
        st, _ = self.c.req("POST", "/api/session/settings", {"sessionId": s["sessionId"], "reveal": True})
        self.assertEqual(st, 200)
        st, j = self.join(s["code"])
        token = j["token"]
        st, pub = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "1+1=?", "options": ["1", "2"], "answerIndex": 1
        })
        qid = pub["question"]["id"]
        st, ans = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 0}, token=token)
        self.assertEqual(st, 200)
        self.assertTrue(ans["revealed"])
        self.assertFalse(ans["correct"])
        self.assertEqual(ans["answerIndex"], 1)
        st, state = self.c.req("GET", "/api/state?token=" + token)
        self.assertEqual(state["myAnswer"], 0)
        self.assertTrue(state["reveal"])
        self.assertEqual(state["answerIndex"], 1)

    # 6) 弹幕：实名、限流、隐藏
    def test_danmaku_and_rate_limit(self):
        s = self.start()
        st, j = self.join(s["code"])
        token = j["token"]
        st, dm = self.c.req("POST", "/api/danmaku", {"text": "老师再讲一遍"}, token=token)
        self.assertEqual(st, 200, dm)
        self.assertIn("张三", dm["displayName"])
        st, fast = self.c.req("POST", "/api/danmaku", {"text": "第二条"}, token=token)
        self.assertEqual(st, 429)
        self.assertEqual(fast["error"]["code"], "too_fast")
        st, ts = self.c.req("GET", "/api/session/state?sessionId=" + s["sessionId"])
        self.assertEqual(len(ts["danmaku"]), 1)
        self.assertEqual(ts["danmaku"][0]["studentId"], "2440000001")
        self.assertEqual(ts["danmaku"][0]["displayName"], "张三（0001）")
        st, _ = self.c.req("POST", "/api/danmaku/hide", {"sessionId": s["sessionId"], "id": dm["id"], "visible": False})
        self.assertEqual(st, 200)
        st, ts = self.c.req("GET", "/api/session/state?sessionId=" + s["sessionId"])
        self.assertFalse(ts["danmaku"][0]["visible"])
        st, bad = self.c.req("POST", "/api/danmaku", {"text": "x" * 61}, token=token)
        self.assertEqual(st, 400)

    # 7) 重置某学号作答、结束课堂
    def test_reset_and_end(self):
        s = self.start()
        st, j = self.join(s["code"])
        token = j["token"]
        st, pub = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "题", "options": ["A", "B"], "answerIndex": 0
        })
        qid = pub["question"]["id"]
        st, _ = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 0}, token=token)
        self.assertEqual(st, 200)
        st, _ = self.c.req("POST", "/api/participants/reset", {"sessionId": s["sessionId"], "studentId": "2440000001"})
        self.assertEqual(st, 200)
        st, again = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 1}, token=token)
        self.assertEqual(st, 200, again)
        st, _ = self.c.req("POST", "/api/session/end", {"sessionId": s["sessionId"]})
        self.assertEqual(st, 200)
        st, ended = self.join(s["code"])
        self.assertEqual(st, 410)
        st, state = self.c.req("GET", "/api/state?token=" + token)
        self.assertEqual(st, 200)
        self.assertTrue(state["ended"])
        self.assertFalse(state["live"])
        st, _ = self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 0}, token=token)
        self.assertEqual(st, 410)

    # 8) 无名单：只校验格式并标记未核验
    def test_unverified_when_no_roster(self):
        tmp = tempfile.mkdtemp(prefix="cf_qr_noroster_")
        httpd = srv.create_server(0, "127.0.0.1", root=ROOT, db_path=os.path.join(tmp, "t.db"), host_ip="127.0.0.1")
        t = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        t.start()
        try:
            c = Client("http://127.0.0.1:%d" % httpd.server_address[1])
            st, sess = c.req("POST", "/api/session/start", {"room": "ISAD", "force": True})
            self.assertEqual(st, 200)
            st, j = c.req("POST", "/api/participants", {"code": sess["code"], "studentId": "999900001", "name": "无名单"})
            self.assertEqual(st, 200, j)
            self.assertFalse(j["verified"])
            self.assertEqual(j["displayName"], "无名单（0001）")
            st, ts = c.req("GET", "/api/session/state?sessionId=" + sess["sessionId"])
            self.assertEqual(ts["roster"]["loaded"], 0)
            self.assertFalse(ts["participants"][0]["verified"])
        finally:
            httpd.shutdown()
            httpd.server_close()
            shutil.rmtree(tmp, ignore_errors=True)

    # 8b) 归档：6 文件、HMAC 假名化（无明文完整学号）、链式哈希
    def test_archive_zip(self):
        s = self.start()
        st, j = self.join(s["code"])
        token = j["token"]
        st, pub = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "归档题", "options": ["A", "B"], "answerIndex": 1
        })
        qid = pub["question"]["id"]
        self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 1}, token=token)
        self.c.req("POST", "/api/danmaku", {"text": "归档测试弹幕"}, token=token)
        url = self.base + "/api/archive?sessionId=" + s["sessionId"]
        with urllib.request.urlopen(urllib.request.Request(url), timeout=8) as r:
            data = r.read()
            self.assertEqual(r.status, 200)
            self.assertIn("application/zip", r.headers.get("Content-Type", ""))
            self.assertIn("classroom-data-", r.headers.get("Content-Disposition", ""))
        z = zipfile.ZipFile(io.BytesIO(data))
        names = z.namelist()
        self.assertEqual(len(names), 6)
        base = [n.rsplit("/", 1)[-1] for n in names]
        for f in ("roster.json", "attendance.json", "questions.json", "danmaku.jsonl", "answers.jsonl", "summary.json"):
            self.assertIn(f, base)
        folder = names[0].rsplit("/", 1)[0]
        self.assertTrue(folder.startswith("classroom-data/"))
        blob = b"".join(z.read(n) for n in names).decode("utf-8")
        self.assertNotIn("2440000001", blob)  # 归档内无明文完整学号
        summary = json.loads(z.read(folder + "/summary.json").decode("utf-8"))
        self.assertEqual(summary["counts"], {"participants": 1, "questions": 1, "answers": 1, "danmaku": 1})
        self.assertEqual(len(summary["archiveId"]), 12)
        self.assertEqual(summary["chainHash"][:12], summary["archiveId"])
        self.assertEqual(len(summary["files"]), 5)
        self.assertEqual(summary["pseudonym"]["alg"], "HMAC-SHA-256")
        self.assertIn("keyId", summary["pseudonym"])
        self.assertIsNone(summary["prevChainHash"])
        # 二次导出：prevChainHash = 上次 chainHash
        with urllib.request.urlopen(urllib.request.Request(url), timeout=8) as r2:
            z2 = zipfile.ZipFile(io.BytesIO(r2.read()))
            f2 = [n for n in z2.namelist() if n.endswith("summary.json")][0]
            summary2 = json.loads(z2.read(f2).decode("utf-8"))
        self.assertEqual(summary2["prevChainHash"], summary["chainHash"])

    # 9) SSE：连上后教师发题，学生端能收到 question.new
    def test_sse_question_push(self):
        s = self.start()
        st, j = self.join(s["code"])
        token = j["token"]
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=6)
        conn.request("GET", "/api/stream?token=" + token)
        resp = conn.getresponse()
        self.assertEqual(resp.status, 200)
        lines = []

        def reader():
            try:
                while True:
                    line = resp.readline()
                    if not line:
                        break
                    lines.append(line.decode("utf-8", "replace"))
            except Exception:
                pass

        th = threading.Thread(target=reader, daemon=True)
        th.start()
        time.sleep(0.4)
        self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "SSE 推送题", "options": ["对", "错"], "answerIndex": 0
        })
        ok = False
        for _ in range(40):
            if any("question.new" in x for x in lines):
                ok = True
                break
            time.sleep(0.1)
        try:
            conn.close()
        except Exception:
            pass
        self.assertTrue(ok, "未收到 question.new，已读: %r" % (lines[:10],))

    # 11) 置顶提问加分（相似度 90% / 前 N 名 / 防重复）与综合结算（随堂题 + 弹幕加分 + 在线分）
    def test_bonus_similarity_and_settlement(self):
        # 相似度：归一化后相同 / 包含标准答案 / 编辑距离
        self.assertEqual(srv.text_similarity("经济可行性。", srv.norm_text("经济可行性")), 1.0)
        self.assertEqual(srv.text_similarity("我觉得是经济可行性", srv.norm_text("经济可行性")), 1.0)
        self.assertGreaterEqual(srv.text_similarity("经济可行生", srv.norm_text("经济可行性")), 0.79)
        self.assertLess(srv.text_similarity("完全不相干", srv.norm_text("经济可行性")), 0.9)

        s = self.start("BONUS")
        st, j1 = self.join(s["code"], "2440000001", "张三")
        self.assertEqual(st, 200, j1)
        st, j2 = self.join(s["code"], "2440000002", "李四")
        self.assertEqual(st, 200, j2)
        t1, t2 = j1["token"], j2["token"]

        # 随堂题：张三答对，李四答错
        st, pub = self.c.req("POST", "/api/questions", {
            "sessionId": s["sessionId"], "stem": "可行性分析？", "options": ["A", "B"], "answerIndex": 1
        })
        self.assertEqual(st, 200, pub)
        qid = pub["question"]["id"]
        self.assertEqual(self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 1}, token=t1)[0], 200)
        self.assertEqual(self.c.req("POST", "/api/answers", {"questionId": qid, "choice": 0}, token=t2)[0], 200)

        # 教师置顶提问：阈值 90%、名额 1（验证只取第一个命中）、+2 分
        st, b = self.c.req("POST", "/api/bonus", {
            "sessionId": s["sessionId"], "question": "可行性分析的核心维度是哪一项？",
            "answer": "经济可行性", "threshold": 0.9, "quota": 1, "points": 2
        })
        self.assertEqual(st, 200, b)
        self.assertEqual(b["bonus"]["quota"], 1)
        self.assertEqual(b["bonus"]["answer"], "经济可行性")

        # 学生 state 只看到提问，不泄露标准答案
        st, st1 = self.c.req("GET", "/api/state?token=" + t1)
        self.assertEqual(st, 200)
        self.assertEqual(st1["bonus"][0]["question"], "可行性分析的核心维度是哪一项？")
        self.assertNotIn("answer", st1["bonus"][0])

        # 李四先发无关弹幕：不命中
        st, d0 = self.c.req("POST", "/api/danmaku", {"text": "完全不相干"}, token=t2)
        self.assertEqual(st, 200, d0)
        self.assertEqual(d0["bonus"], [])

        # 张三发「我觉得是经济可行性」→ 命中第 1 名 +2 分
        st, d1 = self.c.req("POST", "/api/danmaku", {"text": "我觉得是经济可行性"}, token=t1)
        self.assertEqual(st, 200, d1)
        self.assertEqual(len(d1["bonus"]), 1)
        self.assertEqual(d1["bonus"][0]["rank"], 1)
        self.assertEqual(d1["bonus"][0]["points"], 2.0)

        # 同一学生再发（换说法）不重复加分；李四达到阈值但名额已满（quota=1）也不加分
        time.sleep(2.05)
        st, d2 = self.c.req("POST", "/api/danmaku", {"text": "经济可行性"}, token=t1)
        self.assertEqual(st, 200, d2)
        self.assertEqual(d2["bonus"], [])
        st, d3 = self.c.req("POST", "/api/danmaku", {"text": "经济可行性"}, token=t2)
        self.assertEqual(st, 200, d3)
        self.assertEqual(d3["bonus"], [])

        # 综合结算：总分 = 随堂题答对（每题 1 分）+ 弹幕加分 + 在线分（上限 0.2，权重很小）
        st, stl = self.c.req("GET", "/api/bonus/settlement?sessionId=" + s["sessionId"])
        self.assertEqual(st, 200, stl)
        rows = {r["studentId"]: r for r in stl["students"]}
        a, c = rows["2440000001"], rows["2440000002"]
        self.assertEqual(a["questionPoints"], 1.0)
        self.assertEqual(a["correctCount"], 1)
        self.assertEqual(a["bonusPoints"], 2.0)
        self.assertEqual(a["bonusHits"], 1)
        self.assertEqual(c["questionPoints"], 0.0)
        self.assertEqual(c["bonusPoints"], 0.0)
        self.assertLessEqual(a["onlinePoints"], srv.ONLINE_MAX_POINTS)
        self.assertEqual(srv.ONLINE_MAX_POINTS, 0.2)
        self.assertAlmostEqual(a["total"], round(a["questionPoints"] + a["bonusPoints"] + a["onlinePoints"], 2), places=2)
        self.assertGreater(a["total"], c["total"])
        self.assertEqual(stl["questions"][0]["awards"][0]["name"], "张三")

        # 归档 summary 含 bonus（学号已 HMAC 假名化，姓名仅留姓氏；无明文完整学号）
        with urllib.request.urlopen(self.base + "/api/archive?sessionId=" + s["sessionId"], timeout=8) as r:
            z = zipfile.ZipFile(io.BytesIO(r.read()))
        sf = [n for n in z.namelist() if n.endswith("summary.json")][0]
        summ = json.loads(z.read(sf).decode("utf-8"))
        self.assertIn("bonus", summ)
        self.assertEqual(summ["bonus"]["questions"][0]["answer"], "经济可行性")
        self.assertEqual(len(summ["bonus"]["questions"][0]["awards"]), 1)
        blob = b"".join(z.read(n) for n in z.namelist()).decode("utf-8")
        self.assertNotIn("2440000001", blob)
        self.assertNotIn("2440000002", blob)


if __name__ == "__main__":
    unittest.main(verbosity=2)
