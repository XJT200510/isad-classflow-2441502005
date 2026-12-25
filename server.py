#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ClassFlow 课堂服务（课堂码 + 扫码手机互动）。仅用 Python 标准库，零第三方依赖。

用法：
  python server.py                     # 0.0.0.0:8000（端口被占自动顺延）
  python server.py --port 8000 --no-open
  python server.py --host-ip 192.168.1.20

页面：
  http://127.0.0.1:<port>/stage.html   教师大屏（教师接口仅本机 127.0.0.1 可调）
  http://<局域网IP>:<port>/j/<课堂码>   学生扫码入口
  http://<局域网IP>:<port>/health      连接自检

设计要点（详见 docs/qr-classroom-plan.md）：
- 页面与 API 同源，不需要 CORS；不依赖外网/云端。
- 学生身份 = 学号 + 姓名（已导入名单时服务端核验）；不提供匿名。
- 教师操作只接受 127.0.0.1/::1 的请求；手机端只能访问加入/答题/弹幕接口。
- 课堂码只存哈希；学生 token 只存哈希；学号明文只留在服务端 SQLite。
"""
import argparse
import base64
import datetime
import hashlib
import hmac
import io as _io
import json
import os
import queue
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
import traceback
import unicodedata
import urllib.parse
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.11.0"
ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.path.join(ROOT, "classroom.db")

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 去掉 0/O/1/I/L
CODE_LEN = 6
CODE_RE = re.compile(r"^[A-Z0-9]{%d}$" % CODE_LEN)
STUDENT_ID_RE = re.compile(r"^\d{8,12}$")
ROOM_RE = re.compile(r"^[A-Za-z0-9_-]{1,24}$")
SESSION_TTL = 2 * 3600          # 开课有效期 2 小时
DANMAKU_INTERVAL = 2.0          # 同一学生弹幕最小间隔（秒）
DANMAKU_MAX_PER_SESSION = 800
MAX_BODY = 64 * 1024
QUESTION_BODY_LIMIT = 3 * 1024 * 1024   # 发题可带图片（data URL base64）
IMAGE_MAX_BYTES = 1200 * 1024           # 图片二进制上限 1.2 MB
ROSTER_BODY_LIMIT = 512 * 1024
SSE_HEARTBEAT = 12.0
# 弹幕置顶提问加分（默认：相似度阈值 90%、前 10 名、每题 +1 分）
BONUS_THRESHOLD_DEFAULT = 0.9
BONUS_QUOTA_DEFAULT = 10
BONUS_POINTS_DEFAULT = 1.0
# 结算：在线分只是「参与门槛」，不与学习证据等权（参考形成性评价：出勤通常仅占 5% 左右）
# 在线满 60 秒得 0.2 分，按秒折算，上限 0.2 分
ONLINE_FULL_SECONDS = 60.0
ONLINE_MAX_POINTS = 0.2

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at REAL NOT NULL,
  expires_at REAL NOT NULL,
  settings_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_sessions_code ON sessions(code_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_room ON sessions(room, status);

CREATE TABLE IF NOT EXISTS participants(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  student_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  joined_at REAL NOT NULL,
  last_seen_at REAL NOT NULL,
  UNIQUE(session_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_participants_token ON participants(token_hash);

CREATE TABLE IF NOT EXISTS questions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  stem TEXT NOT NULL,
  options_json TEXT NOT NULL,
  answer_index INTEGER NOT NULL,
  image_data TEXT NOT NULL DEFAULT '',
  created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS answers(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  question_id INTEGER NOT NULL,
  choice INTEGER NOT NULL,
  created_at REAL NOT NULL,
  UNIQUE(session_id, student_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_answers_question ON answers(question_id);

CREATE TABLE IF NOT EXISTS danmaku(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  content TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS roster(
  student_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  major TEXT DEFAULT '',
  class_name TEXT DEFAULT '',
  updated_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS meta(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- v1.11 弹幕置顶提问 + 加分记录
CREATE TABLE IF NOT EXISTS bonus(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  answer_norm TEXT NOT NULL,
  threshold REAL NOT NULL DEFAULT 0.9,
  quota INTEGER NOT NULL DEFAULT 10,
  points REAL NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bonus_session ON bonus(session_id, active);
CREATE TABLE IF NOT EXISTS bonus_awards(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  bonus_id INTEGER NOT NULL,
  student_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  danmaku_id INTEGER,
  text TEXT NOT NULL,
  similarity REAL NOT NULL,
  rank INTEGER NOT NULL,
  points REAL NOT NULL,
  created_at REAL NOT NULL,
  UNIQUE(bonus_id, student_id)
);
"""

# 只对外提供这几个前端资源，避免把仓库其他内容暴露到局域网
STATIC_FILES = {
    "/stage.html": ("stage.html", "text/html; charset=utf-8"),
    "/stage.js": ("stage.js", "application/javascript; charset=utf-8"),
    "/qr-stage.css": ("qr-stage.css", "text/css; charset=utf-8"),
    "/s.html": ("s.html", "text/html; charset=utf-8"),
    "/s.js": ("s.js", "application/javascript; charset=utf-8"),
    "/qr-student.css": ("qr-student.css", "text/css; charset=utf-8"),
    "/vendor/qrcode.js": ("vendor/qrcode.js", "application/javascript; charset=utf-8"),
    "/vendor/xlsx.full.min.js": ("vendor/xlsx.full.min.js", "application/javascript; charset=utf-8"),
}


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def sha256_hex(text):
    return hashlib.sha256(str(text).encode("utf-8")).hexdigest()


def public_display(name, student_id):
    tail = str(student_id or "")[-4:]
    name = str(name or "").strip()
    if name:
        return "%s（%s）" % (name, tail) if tail else name
    return "学号尾号 %s" % tail if tail else "同学"


def tail_of(student_id):
    return str(student_id or "")[-4:]


def clean_code(v):
    return re.sub(r"\s+", "", str(v or "")).upper()


def clean_room(v):
    room = str(v or "").strip()
    if not room:
        return "ISAD"
    if not ROOM_RE.match(room):
        raise ApiError(400, "invalid_room", "课堂号只能包含字母、数字、下划线和短横线（1–24 位）")
    return room


def clean_image(raw):
    """校验并发规范化题目配图（data URL）。空值返回 ''。"""
    if raw is None or raw == "":
        return ""
    if not isinstance(raw, str):
        raise ApiError(400, "invalid_image", "图片格式不正确")
    m = re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$", raw.strip())
    if not m:
        raise ApiError(400, "invalid_image", "只支持 PNG / JPG / WebP / GIF 图片")
    try:
        blob = base64.b64decode(re.sub(r"\s+", "", m.group(2)), validate=False)
    except Exception:
        raise ApiError(400, "invalid_image", "图片数据损坏，请重新选择")
    if len(blob) > IMAGE_MAX_BYTES:
        raise ApiError(400, "image_too_large", "图片过大（需 ≤ 1.2 MB，请压缩后重试）")
    mime = "jpeg" if m.group(1) == "jpg" else m.group(1)
    return "data:image/%s;base64,%s" % (mime, base64.b64encode(blob).decode("ascii"))


def norm_text(s):
    """文本归一化：NFKC、小写、去空白与标点符号（用于答案相似度）。"""
    t = unicodedata.normalize("NFKC", str(s or "")).lower()
    t = re.sub(r"[\s\u3000]+", "", t)
    t = re.sub(r"[^\w\u3400-\u9fff]+", "", t)
    return t


def levenshtein(a, b):
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if ca == cb else 1)))
        prev = cur
    return prev[-1]


def text_similarity(text, norm_answer):
    """弹幕内容与标准答案的接近程度（0~1）：
    归一化后完全相同 → 1；标准答案（≥2 字）完整出现在弹幕里 → 1；
    否则 1 - 编辑距离 / 较长长度（字符级 Levenshtein）。"""
    c = norm_text(text)
    a = norm_answer or ""
    if not a or not c:
        return 0.0
    if c == a:
        return 1.0
    if len(a) >= 2 and a in c:
        return 1.0
    return max(0.0, 1.0 - levenshtein(c, a) / float(max(len(c), len(a))))


def get_lan_ips():
    """返回候选局域网 IP：[{ip, hint, primary}]。不写死任何地址，运行时探测。"""
    found = []
    primary = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("8.8.8.8", 80))
            primary = s.getsockname()[0]
        finally:
            s.close()
    except Exception:
        primary = None
    candidates = []
    if primary and not primary.startswith("127."):
        candidates.append(primary)
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            if ip and not ip.startswith("127.") and ip not in candidates:
                candidates.append(ip)
    except Exception:
        pass
    for ip in candidates:
        if ip.startswith("169.254."):
            continue
        hint = "默认网卡"
        if ip.startswith("192.168.137."):
            hint = "Windows 移动热点"
        elif ip.startswith("192.168.42.") or ip.startswith("192.168.43."):
            hint = "手机热点"
        elif ip == primary:
            hint = "默认网卡（校园网/路由器）"
        found.append({"ip": ip, "hint": hint, "primary": ip == primary})
    return found


def normalize_students(raw):
    """把各种名单行规整为 [(student_id, name, major, class_name)]。"""
    out = []
    if isinstance(raw, dict):
        raw = raw.get("学生") or raw.get("students") or []
    if not isinstance(raw, list):
        return out
    for item in raw:
        if not isinstance(item, dict):
            continue
        sid = str(item.get("学号") or item.get("studentId") or item.get("student_id") or item.get("id") or "").strip()
        sid = re.sub(r"\s+", "", sid)
        name = str(item.get("姓名") or item.get("name") or item.get("displayName") or "").strip()
        if not sid or not name:
            continue
        if not STUDENT_ID_RE.match(sid):
            continue
        major = str(item.get("专业") or item.get("major") or "").strip()[:40]
        cls = str(item.get("班级") or item.get("className") or item.get("class") or "").strip()[:40]
        out.append((sid, name[:32], major, cls))
    return out


class EventHub:
    """SSE 订阅中心：server → 浏览器 单向推送。"""

    def __init__(self):
        self.lock = threading.Lock()
        self.subs = []

    def subscribe(self, session_id, role, token_hash=None, participant_id=None):
        sub = {
            "session_id": session_id,
            "role": role,
            "token_hash": token_hash,
            "participant_id": participant_id,
            "queue": queue.Queue(maxsize=300),
        }
        with self.lock:
            self.subs.append(sub)
        return sub

    def unsubscribe(self, sub):
        with self.lock:
            if sub in self.subs:
                self.subs.remove(sub)

    def publish(self, session_id, event, data, roles=None, token_hash=None):
        with self.lock:
            targets = list(self.subs)
        for sub in targets:
            if sub["session_id"] != session_id:
                continue
            if roles is not None and sub["role"] not in roles:
                continue
            if token_hash is not None and sub["token_hash"] != token_hash:
                continue
            try:
                sub["queue"].put_nowait((event, data))
            except queue.Full:
                pass

    def online_participant_ids(self, session_id):
        with self.lock:
            return {
                s["participant_id"]
                for s in self.subs
                if s["session_id"] == session_id and s["role"] == "student" and s["participant_id"] is not None
            }

    def kick_token(self, session_id, token_hash, message):
        self.publish(session_id, "kicked", {"message": message}, roles=("student",), token_hash=token_hash)

    def kick_students(self, session_id, message):
        self.publish(session_id, "kicked", {"message": message}, roles=("student",))


class ClassroomApp:
    def __init__(self, root=ROOT, db_path=DEFAULT_DB):
        self.root = root
        self.db_path = db_path
        self.port = 8000
        self.lan_ips = []
        self.lock = threading.RLock()
        self.hub = EventHub()
        self._init_db()
        self._load_default_roster()

    # ---------- 基础设施 ----------
    def connect(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        with self.lock:
            conn = self.connect()
            try:
                conn.execute("PRAGMA journal_mode=WAL")
                conn.executescript(SCHEMA)
                self._migrate(conn)
                conn.commit()
            finally:
                conn.close()

    def _migrate(self, conn):
        """兼容旧库：补齐后加的列（v1.9 起 questions.image_data）。"""
        cols = {r[1] for r in conn.execute("PRAGMA table_info(questions)").fetchall()}
        if "image_data" not in cols:
            conn.execute("ALTER TABLE questions ADD COLUMN image_data TEXT NOT NULL DEFAULT ''")
        pcols = {r[1] for r in conn.execute("PRAGMA table_info(participants)").fetchall()}
        if "online_seconds" not in pcols:
            conn.execute("ALTER TABLE participants ADD COLUMN online_seconds REAL NOT NULL DEFAULT 0")

    def qone(self, sql, args=()):
        with self.lock:
            conn = self.connect()
            try:
                return conn.execute(sql, args).fetchone()
            finally:
                conn.close()

    def qall(self, sql, args=()):
        with self.lock:
            conn = self.connect()
            try:
                return conn.execute(sql, args).fetchall()
            finally:
                conn.close()

    def qexec(self, sql, args=()):
        with self.lock:
            conn = self.connect()
            try:
                cur = conn.execute(sql, args)
                conn.commit()
                return cur
            finally:
                conn.close()

    def _touch_participant(self, p, now):
        """记录在线心跳并累计在线时长：间隔在 15 秒内按间隔累加（单次上限 10 秒），长时间离开不计。"""
        last = p["last_seen_at"] or 0
        delta = 0.0
        if last and 0 < now - last <= 15:
            delta = min(now - last, 10.0)
        self.qexec("UPDATE participants SET last_seen_at=?, online_seconds=online_seconds+? WHERE id=?",
                   (now, delta, p["id"]))

    def _load_default_roster(self):
        path = os.path.join(self.root, "选课名单.json")
        if not os.path.exists(path):
            return
        try:
            if self.qone("SELECT COUNT(*) AS n FROM roster")["n"]:
                return
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            rows = normalize_students(data)
            if rows:
                self.set_roster(rows, replace=True)
        except Exception:
            pass

    # ---------- 名单 ----------
    def set_roster(self, rows, replace=True):
        rows = normalize_students(rows)
        now = time.time()
        with self.lock:
            conn = self.connect()
            try:
                if replace:
                    conn.execute("DELETE FROM roster")
                for sid, name, major, cls in rows:
                    conn.execute(
                        "INSERT INTO roster(student_id, name, major, class_name, updated_at) VALUES(?,?,?,?,?) "
                        "ON CONFLICT(student_id) DO UPDATE SET name=excluded.name, major=excluded.major, "
                        "class_name=excluded.class_name, updated_at=excluded.updated_at",
                        (sid, name, major, cls, now),
                    )
                conn.commit()
                n = conn.execute("SELECT COUNT(*) AS n FROM roster").fetchone()["n"]
            finally:
                conn.close()
        return n

    def get_roster(self):
        rows = self.qall("SELECT student_id, name, major, class_name FROM roster ORDER BY student_id")
        return [
            {"studentId": r["student_id"], "name": r["name"], "major": r["major"], "className": r["class_name"]}
            for r in rows
        ]

    # ---------- 会话 ----------
    def _unique_code(self):
        for _ in range(200):
            code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LEN))
            ch = sha256_hex(code)
            row = self.qone("SELECT 1 AS x FROM sessions WHERE code_hash=? AND status='active'", (ch,))
            if not row:
                return code
        raise ApiError(500, "code_exhausted", "生成课堂码失败")

    def _session_row(self, sid):
        row = self.qone("SELECT * FROM sessions WHERE id=?", (str(sid or ""),))
        if not row:
            raise ApiError(404, "session_not_found", "课堂不存在")
        return row

    def _settings(self, row):
        try:
            return json.loads(row["settings_json"] or "{}")
        except Exception:
            return {}

    def session_public(self, row, code=None):
        return {
            "sessionId": row["id"],
            "room": row["room"],
            "code": code,
            "expiresAt": row["expires_at"],
            "serverNow": time.time(),
            "settings": self._settings(row),
            "lanIps": self.lan_ips,
            "port": self.port,
        }

    def _end_session_internal(self, sid, reason="ended"):
        self.qexec("UPDATE sessions SET status='ended' WHERE id=?", (sid,))
        data = {"sessionId": sid, "reason": reason, "serverNow": time.time()}
        self.hub.publish(sid, "session.ended", data, roles=("student", "teacher"))

    def _expire_if_needed(self, row):
        if row["status"] == "active" and row["expires_at"] <= time.time():
            self._end_session_internal(row["id"], "expired")
            row = self._session_row(row["id"])
        return row

    def _ensure_active(self, row):
        row = self._expire_if_needed(row)
        if row["status"] != "active":
            raise ApiError(410, "session_ended", "本节课已结束")
        return row

    def start_session(self, room="ISAD", force=False):
        room = clean_room(room)
        now = time.time()
        prev_id = None
        with self.lock:
            prev = self.qone(
                "SELECT * FROM sessions WHERE room=? AND status='active' ORDER BY created_at DESC LIMIT 1", (room,)
            )
            if prev and prev["expires_at"] <= now:
                self.qexec("UPDATE sessions SET status='ended' WHERE id=?", (prev["id"],))
                prev = None
            if prev and not force:
                raise ApiError(409, "session_exists", "已有进行中的课堂，是否结束并重新开始？")
            if prev:
                self.qexec("UPDATE sessions SET status='ended' WHERE id=?", (prev["id"],))
                prev_id = prev["id"]
            sid = secrets.token_hex(8)
            code = self._unique_code()
            self.qexec(
                "INSERT INTO sessions(id, room, code_hash, status, created_at, expires_at, settings_json) "
                "VALUES(?,?,?,?,?,?,?)",
                (sid, room, sha256_hex(code), "active", now, now + SESSION_TTL, json.dumps({"reveal": False})),
            )
        if prev_id:
            self.hub.publish(prev_id, "session.ended", {"sessionId": prev_id, "reason": "replaced"}, roles=("student", "teacher"))
        row = self._session_row(sid)
        return self.session_public(row, code)

    def rotate_code(self, sid, reset_all=False):
        row = self._ensure_active(self._session_row(sid))
        now = time.time()
        with self.lock:
            code = self._unique_code()
            self.qexec("UPDATE sessions SET code_hash=? WHERE id=?", (sha256_hex(code), row["id"]))
            if reset_all:
                self.qexec(
                    "UPDATE participants SET token_hash='kicked-' || lower(hex(randomblob(16))) WHERE session_id=?",
                    (row["id"],),
                )
        if reset_all:
            self.hub.kick_students(row["id"], "课堂码已更换，请重新扫码加入")
        row = self._session_row(row["id"])
        return self.session_public(row, code)

    def update_settings(self, sid, payload):
        row = self._ensure_active(self._session_row(sid))
        settings = self._settings(row)
        if "reveal" in payload:
            settings["reveal"] = bool(payload.get("reveal"))
        self.qexec("UPDATE sessions SET settings_json=? WHERE id=?", (json.dumps(settings), row["id"]))
        self.hub.publish(row["id"], "settings", settings, roles=("teacher", "student"))
        return settings

    def end_session(self, sid):
        row = self._session_row(sid)
        if row["status"] == "active":
            self._end_session_internal(row["id"], "ended")
        return {"ok": True, "sessionId": row["id"]}

    # ---------- 加入 / 学生认证 ----------
    def join(self, code, student_id, name):
        code = clean_code(code)
        student_id = re.sub(r"\s+", "", str(student_id or ""))
        name = str(name or "").strip()
        if not CODE_RE.match(code):
            raise ApiError(400, "invalid_code", "课堂码应为 6 位字母数字")
        if not STUDENT_ID_RE.match(student_id):
            raise ApiError(400, "invalid_student_id", "学号需为 8–12 位数字")
        if not name:
            raise ApiError(400, "invalid_name", "请填写姓名")
        if len(name) > 16:
            raise ApiError(400, "invalid_name", "姓名过长（最多 16 字）")
        acc = self.qone("SELECT * FROM sessions WHERE code_hash=? ORDER BY created_at DESC LIMIT 1", (sha256_hex(code),))
        if not acc:
            raise ApiError(404, "invalid_code", "课堂码无效或已更换，请重新扫码")
        if acc["status"] != "active":
            raise ApiError(410, "session_ended", "本节课已结束")
        if acc["expires_at"] <= time.time():
            self._end_session_internal(acc["id"], "expired")
            raise ApiError(410, "session_expired", "课堂已过期，请老师重新开课")
        verified = 0
        roster_n = self.qone("SELECT COUNT(*) AS n FROM roster")["n"]
        if roster_n:
            r = self.qone("SELECT * FROM roster WHERE student_id=?", (student_id,))
            if not r or str(r["name"]).strip() != name:
                # 统一文案，避免被用来枚举学号是否存在
                raise ApiError(403, "invalid_identity", "学号或姓名不正确，请核对后重试")
            name = str(r["name"]).strip()
            verified = 1
        token = secrets.token_urlsafe(24)
        th = sha256_hex(token)
        now = time.time()
        old_hash = None
        with self.lock:
            existing = self.qone(
                "SELECT * FROM participants WHERE session_id=? AND student_id=?", (acc["id"], student_id)
            )
            if existing:
                old_hash = existing["token_hash"]
                self.qexec(
                    "UPDATE participants SET token_hash=?, display_name=?, verified=?, last_seen_at=? WHERE id=?",
                    (th, name, verified, now, existing["id"]),
                )
                rejoined = True
            else:
                self.qexec(
                    "INSERT INTO participants(session_id, token_hash, student_id, display_name, verified, joined_at, last_seen_at) "
                    "VALUES(?,?,?,?,?,?,?)",
                    (acc["id"], th, student_id, name, verified, now, now),
                )
                rejoined = False
        if old_hash:
            self.hub.kick_token(acc["id"], old_hash, "该学号已在其他设备加入，本设备已退出")
        self.hub.publish(acc["id"], "participant", {"studentId": student_id}, roles=("teacher",))
        q = self.current_question(acc["id"])
        return {
            "sessionId": acc["id"],
            "room": acc["room"],
            "token": token,
            "displayName": public_display(name, student_id),
            "name": name,
            "studentIdTail": tail_of(student_id),
            "verified": bool(verified),
            "rejoined": rejoined,
            "live": True,
            "session": {"room": acc["room"], "expiresAt": acc["expires_at"]},
            "currentQuestion": self.student_question_view(q) if q else None,
            "myAnswer": self.my_answer(acc["id"], student_id, q["id"]) if q else None,
        }

    def auth_student(self, token):
        token = str(token or "").strip()
        if not token:
            raise ApiError(401, "unauthorized", "请先加入课堂")
        row = self.qone(
            "SELECT p.*, s.room AS s_room, s.status AS s_status, s.expires_at AS s_expires_at, s.settings_json AS s_settings "
            "FROM participants p JOIN sessions s ON s.id=p.session_id WHERE p.token_hash=?",
            (sha256_hex(token),),
        )
        if not row:
            raise ApiError(401, "unauthorized", "登录状态已失效，请重新扫码加入")
        return row

    def student_state(self, token):
        p = self.auth_student(token)
        now = time.time()
        live = p["s_status"] == "active" and p["s_expires_at"] > now
        if live:
            self._touch_participant(p, now)
        try:
            settings = json.loads(p["s_settings"] or "{}")
        except Exception:
            settings = {}
        q = self.current_question(p["session_id"]) if live else None
        reveal = bool(settings.get("reveal"))
        my_ans = self.my_answer(p["session_id"], p["student_id"], q["id"]) if q else None
        out = {
            "live": live,
            "ended": not live,
            "session": {"room": p["s_room"], "expiresAt": p["s_expires_at"], "reveal": reveal},
            "reveal": reveal,
            "me": {
                "displayName": public_display(p["display_name"], p["student_id"]),
                "name": p["display_name"],
                "studentIdTail": tail_of(p["student_id"]),
                "verified": bool(p["verified"]),
            },
            "currentQuestion": self.student_question_view(q) if q else None,
            "myAnswer": my_ans,
            "bonus": self.bonus_active(p["session_id"], False),
        }
        if reveal and q and my_ans is not None:
            out["answerIndex"] = int(q["answer_index"])
        return out

    # ---------- 题目 / 作答 ----------
    def current_question(self, sid):
        return self.qone("SELECT * FROM questions WHERE session_id=? ORDER BY id DESC LIMIT 1", (sid,))

    def student_question_view(self, q):
        if not q:
            return None
        return {
            "id": q["id"],
            "stem": q["stem"],
            "options": json.loads(q["options_json"]),
            "image": q["image_data"] or "",
            "createdAt": q["created_at"],
        }

    def teacher_question_view(self, q):
        if not q:
            return None
        out = self.student_question_view(q)
        out["answerIndex"] = q["answer_index"]
        return out

    def my_answer(self, sid, student_id, qid):
        row = self.qone(
            "SELECT choice FROM answers WHERE session_id=? AND student_id=? AND question_id=?",
            (sid, student_id, qid),
        )
        return row["choice"] if row else None

    def publish_question(self, sid, payload):
        row = self._ensure_active(self._session_row(sid))
        stem = str(payload.get("stem") or "").strip()
        image = clean_image(payload.get("image"))
        if not stem and not image:
            raise ApiError(400, "invalid_stem", "请输入题干或上传一张图片")
        if len(stem) > 500:
            raise ApiError(400, "invalid_stem", "题干过长（最多 500 字）")
        raw_opts = payload.get("options")
        if not isinstance(raw_opts, list):
            raise ApiError(400, "invalid_options", "选项格式不正确")
        options = [str(o or "").strip()[:120] for o in raw_opts if str(o or "").strip()]
        if len(options) < 2:
            raise ApiError(400, "invalid_options", "至少填写两个选项")
        if len(options) > 6:
            raise ApiError(400, "invalid_options", "最多 6 个选项")
        try:
            answer_index = int(payload.get("answerIndex"))
        except Exception:
            raise ApiError(400, "invalid_answer", "正确答案无效")
        if answer_index < 0 or answer_index >= len(options):
            raise ApiError(400, "invalid_answer", "正确答案超出选项范围")
        now = time.time()
        with self.lock:
            conn = self.connect()
            try:
                cur = conn.execute(
                    "INSERT INTO questions(session_id, stem, options_json, answer_index, image_data, created_at) VALUES(?,?,?,?,?,?)",
                    (row["id"], stem, json.dumps(options, ensure_ascii=False), answer_index, image, now),
                )
                conn.commit()
                qid = cur.lastrowid
            finally:
                conn.close()
        q = self.qone("SELECT * FROM questions WHERE id=?", (qid,))
        self.hub.publish(row["id"], "question.new", self.student_question_view(q), roles=("student",))
        self.hub.publish(row["id"], "question", self.teacher_question_view(q), roles=("teacher",))
        stats = self.compute_stats(row["id"], q)
        self.hub.publish(row["id"], "stats", stats, roles=("teacher",))
        return {"question": self.teacher_question_view(q), "stats": stats}

    def compute_stats(self, sid, q=None):
        if q is None:
            q = self.current_question(sid)
        if not q:
            return None
        try:
            options = json.loads(q["options_json"])
        except Exception:
            options = []
        counts = [0] * len(options)
        rows = self.qall("SELECT choice FROM answers WHERE session_id=? AND question_id=?", (sid, q["id"]))
        for r in rows:
            c = int(r["choice"])
            if 0 <= c < len(counts):
                counts[c] += 1
        total = len(rows)
        ans = int(q["answer_index"])
        correct = counts[ans] if 0 <= ans < len(counts) else 0
        joined = self.qone("SELECT COUNT(*) AS n FROM participants WHERE session_id=?", (sid,))["n"]
        try:
            settings = json.loads(self._session_row(sid)["settings_json"] or "{}")
        except Exception:
            settings = {}
        return {
            "questionId": q["id"],
            "total": total,
            "counts": counts,
            "correct": correct,
            "accuracy": round(correct * 100.0 / total) if total else None,
            "joined": joined,
            "answered": total,
            "completion": round(total * 100.0 / joined) if joined else 0,
            "reveal": bool(settings.get("reveal")),
        }

    def submit_answer(self, token, question_id, choice):
        p = self.auth_student(token)
        row = self._ensure_active(self._session_row(p["session_id"]))
        q = self.current_question(row["id"])
        if not q:
            raise ApiError(409, "no_question", "老师还没有发布题目")
        try:
            qid = int(question_id)
            ch = int(choice)
        except Exception:
            raise ApiError(400, "invalid_answer", "提交内容无效")
        if qid != q["id"]:
            raise ApiError(409, "not_current", "题目已更换，请查看当前题目")
        try:
            options = json.loads(q["options_json"])
        except Exception:
            options = []
        if ch < 0 or ch >= len(options):
            raise ApiError(400, "invalid_choice", "选项无效")
        now = time.time()
        try:
            with self.lock:
                self.qexec(
                    "INSERT INTO answers(session_id, student_id, question_id, choice, created_at) VALUES(?,?,?,?,?)",
                    (row["id"], p["student_id"], q["id"], ch, now),
                )
        except sqlite3.IntegrityError:
            raise ApiError(409, "already_answered", "已提交过该题")
        self._touch_participant(p, now)
        self.hub.publish(row["id"], "stats", self.compute_stats(row["id"], q), roles=("teacher",))
        out = {"ok": True, "questionId": q["id"], "choice": ch}
        settings = self._settings(row)
        if settings.get("reveal"):
            ans = int(q["answer_index"])
            out["correct"] = ch == ans
            out["revealed"] = True
            out["answerIndex"] = ans
        return out

    # ---------- 置顶提问加分（v1.11） ----------
    def _bonus_public(self, b, with_answer=False):
        out = {
            "id": b["id"],
            "question": b["question"],
            "threshold": b["threshold"],
            "quota": b["quota"],
            "points": b["points"],
            "active": bool(b["active"]),
            "createdAt": b["created_at"],
            "awarded": self.qone("SELECT COUNT(*) AS n FROM bonus_awards WHERE bonus_id=?", (b["id"],))["n"],
        }
        if with_answer:
            out["answer"] = b["answer"]
            out["awards"] = [
                {"studentId": a["student_id"], "name": a["display_name"], "rank": a["rank"],
                 "similarity": a["similarity"], "text": a["text"], "points": a["points"], "createdAt": a["created_at"]}
                for a in self.qall("SELECT * FROM bonus_awards WHERE bonus_id=? ORDER BY rank", (b["id"],))
            ]
        return out

    def bonus_active(self, sid, with_answer=False):
        return [self._bonus_public(b, with_answer)
                for b in self.qall("SELECT * FROM bonus WHERE session_id=? AND active=1 ORDER BY id", (sid,))]

    def create_bonus(self, sid, payload):
        row = self._ensure_active(self._session_row(sid))
        question = str(payload.get("question") or "").strip()
        answer = str(payload.get("answer") or "").strip()
        if not question:
            raise ApiError(400, "invalid_bonus", "请输入置顶提问")
        if len(question) > 200:
            raise ApiError(400, "invalid_bonus", "提问过长（最多 200 字）")
        if not answer:
            raise ApiError(400, "invalid_bonus", "请设置标准答案")
        if len(answer) > 100:
            raise ApiError(400, "invalid_bonus", "标准答案过长（最多 100 字）")
        an = norm_text(answer)
        if not an:
            raise ApiError(400, "invalid_bonus", "标准答案不能只有标点或空格")
        try:
            threshold = float(payload.get("threshold", BONUS_THRESHOLD_DEFAULT))
        except Exception:
            threshold = BONUS_THRESHOLD_DEFAULT
        threshold = max(0.5, min(1.0, threshold))
        try:
            quota = int(payload.get("quota", BONUS_QUOTA_DEFAULT))
        except Exception:
            quota = BONUS_QUOTA_DEFAULT
        quota = max(1, min(50, quota))
        try:
            points = float(payload.get("points", BONUS_POINTS_DEFAULT))
        except Exception:
            points = BONUS_POINTS_DEFAULT
        points = max(0.5, min(10.0, points))
        now = time.time()
        with self.lock:
            conn = self.connect()
            try:
                cur = conn.execute(
                    "INSERT INTO bonus(session_id, question, answer, answer_norm, threshold, quota, points, active, created_at) "
                    "VALUES(?,?,?,?,?,?,?,?,?)",
                    (row["id"], question, answer, an, threshold, quota, points, 1, now),
                )
                conn.commit()
                bid = cur.lastrowid
            finally:
                conn.close()
        b = self.qone("SELECT * FROM bonus WHERE id=?", (bid,))
        self.hub.publish(row["id"], "bonus", {"action": "created", "id": bid}, roles=("teacher", "student"))
        return {"bonus": self._bonus_public(b, True)}

    def close_bonus(self, sid, bid):
        row = self._session_row(sid)
        try:
            bid = int(bid)
        except Exception:
            raise ApiError(400, "invalid_bonus", "参数无效")
        b = self.qone("SELECT * FROM bonus WHERE id=? AND session_id=?", (bid, row["id"]))
        if not b:
            raise ApiError(404, "bonus_not_found", "置顶提问不存在")
        self.qexec("UPDATE bonus SET active=0 WHERE id=?", (b["id"],))
        self.hub.publish(row["id"], "bonus", {"action": "closed", "id": b["id"]}, roles=("teacher", "student"))
        return {"ok": True, "id": b["id"]}

    def _check_bonus(self, sid, participant, dm_id, content, now):
        """弹幕入队后判断能否命中置顶提问：相似度 ≥ 阈值、该生未命中过、名额未满 → 按时间顺序占名次。"""
        out = []
        for b in self.qall("SELECT * FROM bonus WHERE session_id=? AND active=1 ORDER BY id", (sid,)):
            if self.qone("SELECT 1 AS x FROM bonus_awards WHERE bonus_id=? AND student_id=?",
                         (b["id"], participant["student_id"])):
                continue
            cnt = self.qone("SELECT COUNT(*) AS n FROM bonus_awards WHERE bonus_id=?", (b["id"],))["n"]
            if cnt >= b["quota"]:
                continue
            sim = text_similarity(content, b["answer_norm"])
            if sim + 1e-9 < b["threshold"]:
                continue
            rank = cnt + 1
            try:
                self.qexec(
                    "INSERT INTO bonus_awards(session_id, bonus_id, student_id, display_name, danmaku_id, text, similarity, rank, points, created_at) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (sid, b["id"], participant["student_id"], participant["display_name"], dm_id,
                     content, round(sim, 4), rank, b["points"], now),
                )
            except sqlite3.IntegrityError:
                continue
            out.append({"bonusId": b["id"], "question": b["question"], "points": b["points"],
                        "rank": rank, "quota": b["quota"], "similarity": round(sim, 4)})
        return out

    def settlement(self, sid):
        """课程结算：总分 = 随堂题答对得分（每题 1 分）+ 弹幕置顶加分 + 在线分（满 60 秒计 1 分，按秒折算）。"""
        row = self._session_row(sid)
        now = time.time()
        qs = self.qall("SELECT * FROM questions WHERE session_id=? ORDER BY id", (row["id"],))
        qmap = {q["id"]: q for q in qs}
        ans = self.qall("SELECT * FROM answers WHERE session_id=? ORDER BY id", (row["id"],))
        parts = self.qall("SELECT * FROM participants WHERE session_id=? ORDER BY joined_at", (row["id"],))
        bs = self.qall("SELECT * FROM bonus WHERE session_id=? ORDER BY id", (row["id"],))
        bmap = {b["id"]: b for b in bs}

        students = {}

        def stu(sid_key, name):
            if sid_key not in students:
                students[sid_key] = {
                    "studentId": sid_key, "name": name,
                    "answeredCount": 0, "correctCount": 0, "questionPoints": 0.0,
                    "bonusPoints": 0.0, "bonusHits": 0,
                    "onlineSeconds": 0.0, "onlinePoints": 0.0, "total": 0.0,
                    "details": {"questions": [], "bonus": []},
                }
            return students[sid_key]

        for p in parts:
            st = stu(p["student_id"], p["display_name"])
            st["onlineSeconds"] = round(float(p["online_seconds"] or 0.0), 1)
            st["onlinePoints"] = round(min(ONLINE_MAX_POINTS, st["onlineSeconds"] / ONLINE_FULL_SECONDS * ONLINE_MAX_POINTS), 2)

        for a in ans:
            q = qmap.get(a["question_id"])
            if not q:
                continue
            st = stu(a["student_id"], "")
            correct = int(a["choice"]) == int(q["answer_index"])
            st["answeredCount"] += 1
            if correct:
                st["correctCount"] += 1
            ch = int(a["choice"])
            st["details"]["questions"].append({
                "questionId": q["id"], "stem": q["stem"], "choice": "ABCDEF"[ch] if 0 <= ch < 6 else str(ch),
                "correct": correct, "points": 1.0 if correct else 0.0, "at": a["created_at"],
            })

        for aw in self.qall("SELECT * FROM bonus_awards WHERE session_id=? ORDER BY bonus_id, rank", (row["id"],)):
            b = bmap.get(aw["bonus_id"])
            st = stu(aw["student_id"], aw["display_name"])
            st["bonusHits"] += 1
            st["bonusPoints"] = round(st["bonusPoints"] + float(aw["points"]), 2)
            st["details"]["bonus"].append({
                "bonusId": aw["bonus_id"], "question": b["question"] if b else "",
                "answer": b["answer"] if b else "", "rank": aw["rank"], "quota": b["quota"] if b else 0,
                "similarity": aw["similarity"], "text": aw["text"], "points": aw["points"], "at": aw["created_at"],
            })

        q_total = len(qs)
        for st in students.values():
            st["questionPoints"] = float(st["correctCount"])
            st["total"] = round(st["questionPoints"] + st["bonusPoints"] + st["onlinePoints"], 2)
            st["questionTotal"] = q_total

        ranked = sorted(students.values(), key=lambda x: (-x["total"], -x["correctCount"], x["studentId"]))
        questions = [self._bonus_public(b, True) for b in bs]
        return {
            "sessionId": row["id"], "room": row["room"], "generatedAt": now,
            "rules": {
                "question": "随堂题答对 1 题得 1 分",
                "bonus": "弹幕命中置顶提问：按老师设置加分（默认 +1 分/题，前 10 名）",
                "online": "在线只是参与分：在线满 %d 秒得 %s 分（按秒折算，上限 %s 分，不与答对等权）" % (int(ONLINE_FULL_SECONDS), ONLINE_MAX_POINTS, ONLINE_MAX_POINTS),
            },
            "questionTotal": q_total,
            "bonusCount": len(bs),
            "awardCount": sum(q["awarded"] for q in questions),
            "questions": questions,
            "students": ranked,
        }

    # ---------- 弹幕 ----------
    def send_danmaku(self, token, text):
        p = self.auth_student(token)
        row = self._ensure_active(self._session_row(p["session_id"]))
        content = str(text or "").strip()
        if not content:
            raise ApiError(400, "empty_danmaku", "弹幕内容不能为空")
        if len(content) > 60:
            raise ApiError(400, "too_long", "弹幕最多 60 字")
        now = time.time()
        last = self.qone(
            "SELECT MAX(created_at) AS m FROM danmaku WHERE session_id=? AND student_id=?",
            (row["id"], p["student_id"]),
        )
        if last and last["m"] and now - last["m"] < DANMAKU_INTERVAL:
            raise ApiError(429, "too_fast", "发得太快了，请 2 秒后再试")
        total = self.qone("SELECT COUNT(*) AS n FROM danmaku WHERE session_id=?", (row["id"],))["n"]
        if total >= DANMAKU_MAX_PER_SESSION:
            raise ApiError(429, "session_limit", "本课堂弹幕数量已达上限")
        with self.lock:
            conn = self.connect()
            try:
                cur = conn.execute(
                    "INSERT INTO danmaku(session_id, student_id, display_name, content, visible, created_at) VALUES(?,?,?,?,?,?)",
                    (row["id"], p["student_id"], p["display_name"], content, 1, now),
                )
                conn.commit()
                did = cur.lastrowid
            finally:
                conn.close()
        disp = public_display(p["display_name"], p["student_id"])
        payload = {
            "id": did,
            "studentId": p["student_id"],
            "name": p["display_name"],
            "displayName": disp,
            "content": content,
            "visible": True,
            "createdAt": now,
        }
        self.hub.publish(row["id"], "danmaku", payload, roles=("teacher",))
        self._touch_participant(p, now)
        # 置顶提问加分：与标准答案相似度达到阈值、且未超过名额的前 N 名学生记一次加分
        awards = self._check_bonus(row["id"], p, did, content, now)
        if awards:
            self.hub.publish(row["id"], "bonus", {"action": "awarded"}, roles=("teacher", "student"))
        return {"ok": True, "id": did, "displayName": disp, "createdAt": now, "bonus": awards}

    def hide_danmaku(self, sid, did, visible):
        row = self._session_row(sid)
        d = self.qone("SELECT * FROM danmaku WHERE id=? AND session_id=?", (int(did), row["id"]))
        if not d:
            raise ApiError(404, "danmaku_not_found", "弹幕不存在")
        self.qexec("UPDATE danmaku SET visible=? WHERE id=?", (1 if visible else 0, d["id"]))
        self.hub.publish(row["id"], "danmaku.update", {"id": d["id"], "visible": bool(visible)}, roles=("teacher", "student"))
        return {"ok": True, "id": d["id"], "visible": bool(visible)}

    # ---------- 归档（与 A5 同构：6 文件 + HMAC 假名化 + 链式哈希 + archiveId） ----------
    def _pseudo_key(self):
        row = self.qone("SELECT value FROM meta WHERE key='pseudonym_key'")
        if row:
            return bytes.fromhex(row["value"])
        with self.lock:
            row = self.qone("SELECT value FROM meta WHERE key='pseudonym_key'")
            if row:
                return bytes.fromhex(row["value"])
            key = secrets.token_hex(32)
            self.qexec("INSERT OR REPLACE INTO meta(key,value) VALUES('pseudonym_key',?)", (key,))
            return bytes.fromhex(key)

    def archive_zip(self, sid):
        row = self._session_row(sid)
        key = self._pseudo_key()
        now = time.time()

        def pid(student_id):
            return "stu-" + hmac.new(key, str(student_id).encode("utf-8"), hashlib.sha256).hexdigest()[:10]

        def mask(name):
            n = str(name or "").strip()
            return (n[0] + "**") if n else "**"

        def iso(ts):
            return datetime.datetime.fromtimestamp(ts).astimezone().isoformat(timespec="seconds")

        parts = self.qall("SELECT * FROM participants WHERE session_id=? ORDER BY joined_at", (row["id"],))
        qs = self.qall("SELECT * FROM questions WHERE session_id=? ORDER BY id", (row["id"],))
        dms = self.qall("SELECT * FROM danmaku WHERE session_id=? ORDER BY id", (row["id"],))
        ans = self.qall("SELECT * FROM answers WHERE session_id=? ORDER BY id", (row["id"],))
        pmap = {p["student_id"]: p for p in parts}
        qmap = {q["id"]: q for q in qs}

        roster = {
            "room": row["room"],
            "generatedAt": iso(now),
            "students": [
                {"id": pid(p["student_id"]), "name": mask(p["display_name"]), "verified": bool(p["verified"]),
                 "joinedAt": iso(p["joined_at"])}
                for p in parts
            ],
        }
        attendance = {
            "room": row["room"], "sessionId": row["id"], "joined": len(parts),
            "students": [
                {"id": pid(p["student_id"]), "name": mask(p["display_name"]), "verified": bool(p["verified"])}
                for p in parts
            ],
        }
        questions = {
            "room": row["room"],
            "questions": [
                {"id": q["id"], "stem": q["stem"], "options": json.loads(q["options_json"]),
                 "answerIndex": q["answer_index"], "hasImage": bool(q["image_data"]),
                 "createdAt": iso(q["created_at"])}
                for q in qs
            ],
        }
        danmaku_lines = []
        for d in dms:
            obj = {
                "id": d["id"],
                "actor": {"id": pid(d["student_id"]), "name": mask(d["display_name"])},
                "verb": {"id": "http://adlnet.gov/expapi/verbs/asked", "display": {"zh-CN": "发言"}},
                "object": {"id": "danmaku", "type": "message"},
                "result": {"response": d["content"], "completion": True},
                "context": {"room": row["room"], "session": row["id"]},
                "timestamp": iso(d["created_at"]),
                "visible": bool(d["visible"]),
            }
            danmaku_lines.append(json.dumps(obj, ensure_ascii=False))
        answer_lines = []
        for a in ans:
            q = qmap.get(a["question_id"])
            p = pmap.get(a["student_id"])
            correct = bool(q is not None and int(a["choice"]) == int(q["answer_index"]))
            choice = int(a["choice"])
            obj = {
                "id": a["id"],
                "actor": {"id": pid(a["student_id"]), "name": mask(p["display_name"] if p else "")},
                "verb": {"id": "http://adlnet.gov/expapi/verbs/answered", "display": {"zh-CN": "作答"}},
                "object": {"id": "q-%s" % a["question_id"], "type": "question"},
                "result": {"success": correct, "response": ("ABCDEF"[choice] if 0 <= choice < 6 else str(choice)),
                           "completion": True, "scaled": 1.0 if correct else 0.0},
                "context": {"room": row["room"], "session": row["id"], "attempt": 1},
                "timestamp": iso(a["created_at"]),
            }
            answer_lines.append(json.dumps(obj, ensure_ascii=False))

        files = {
            "roster.json": json.dumps(roster, ensure_ascii=False, indent=2),
            "attendance.json": json.dumps(attendance, ensure_ascii=False, indent=2),
            "questions.json": json.dumps(questions, ensure_ascii=False, indent=2),
            "danmaku.jsonl": ("\n".join(danmaku_lines) + "\n") if danmaku_lines else "",
            "answers.jsonl": ("\n".join(answer_lines) + "\n") if answer_lines else "",
        }
        file_meta = [
            {"name": k, "sha256": hashlib.sha256(v.encode("utf-8")).hexdigest(), "bytes": len(v.encode("utf-8"))}
            for k, v in files.items()
        ]
        date_str = time.strftime("%Y-%m-%d", time.localtime(row["created_at"]))
        prev_row = self.qone("SELECT value FROM meta WHERE key=?", ("chain:" + row["room"],))
        prev_chain = prev_row["value"] if prev_row else None
        chain_src = (prev_chain or "") + "|" + date_str + "|" + "|".join(
            f["name"] + ":" + f["sha256"] for f in file_meta)
        chain_hash = hashlib.sha256(chain_src.encode("utf-8")).hexdigest()
        # 置顶提问加分 + 综合结算（归档口径：学号 HMAC 假名化 + 姓名仅留姓氏）
        stl = self.settlement(row["id"])
        bonus_arc = {
            "rules": stl["rules"],
            "questions": [
                {"id": b["id"], "question": b["question"], "answer": b["answer"], "threshold": b["threshold"],
                 "quota": b["quota"], "points": b["points"],
                 "awards": [
                     {"id": pid(a["studentId"]), "name": mask(a["name"]), "rank": a["rank"],
                      "similarity": a["similarity"], "text": a["text"], "points": a["points"]}
                     for a in b["awards"]
                 ]}
                for b in stl["questions"]
            ],
            "students": [
                {"id": pid(s["studentId"]), "name": mask(s["name"]), "total": s["total"],
                 "questionPoints": s["questionPoints"], "correctCount": s["correctCount"],
                 "bonusPoints": s["bonusPoints"], "onlineSeconds": s["onlineSeconds"], "onlinePoints": s["onlinePoints"]}
                for s in stl["students"]
            ],
        }
        summary = {
            "room": row["room"],
            "sessionId": row["id"],
            "date": date_str,
            "generatedAt": iso(now),
            "counts": {"participants": len(parts), "questions": len(qs), "answers": len(ans), "danmaku": len(dms)},
            "pseudonym": {"alg": "HMAC-SHA-256", "keyId": hashlib.sha256(key).hexdigest()[:8],
                          "truncatedBits": 40, "domain": row["room"]},
            "files": file_meta,
            "prevChainHash": prev_chain,
            "chainHash": chain_hash,
            "archiveId": chain_hash[:12],
            "bonus": bonus_arc,
        }
        files["summary.json"] = json.dumps(summary, ensure_ascii=False, indent=2)
        folder = "classroom-data/%s/%s/" % (date_str, row["room"])
        buf = _io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for name, text in files.items():
                z.writestr(folder + name, text.encode("utf-8"))
        self.qexec("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", ("chain:" + row["room"], chain_hash))
        return buf.getvalue(), "classroom-data-%s-%s.zip" % (row["room"], date_str)

    # ---------- 教师大屏状态 ----------
    def reset_student(self, sid, student_id):
        row = self._session_row(sid)
        sid_txt = re.sub(r"\s+", "", str(student_id or ""))
        self.qexec("DELETE FROM answers WHERE session_id=? AND student_id=?", (row["id"], sid_txt))
        q = self.current_question(row["id"])
        if q:
            self.hub.publish(row["id"], "stats", self.compute_stats(row["id"], q), roles=("teacher",))
        return {"ok": True, "studentId": sid_txt}

    def online_ids(self, sid):
        now = time.time()
        ids = set(self.hub.online_participant_ids(sid))
        rows = self.qall("SELECT id FROM participants WHERE session_id=? AND last_seen_at > ?", (sid, now - 25))
        ids.update(r["id"] for r in rows)
        return ids

    def teacher_state(self, sid):
        row = self._session_row(sid)
        try:
            settings = json.loads(row["settings_json"] or "{}")
        except Exception:
            settings = {}
        now = time.time()
        live = row["status"] == "active" and row["expires_at"] > now
        q = self.current_question(row["id"])
        stats = self.compute_stats(row["id"], q) if q else None
        dms = self.qall(
            "SELECT id, student_id, display_name, content, visible, created_at FROM danmaku "
            "WHERE session_id=? ORDER BY id DESC LIMIT 80",
            (row["id"],),
        )
        participants = self.qall(
            "SELECT * FROM participants WHERE session_id=? ORDER BY joined_at ASC", (row["id"],)
        )
        online = self.online_ids(row["id"])
        answered_ids = set()
        if q:
            answered_ids = {
                r["student_id"]
                for r in self.qall(
                    "SELECT student_id FROM answers WHERE session_id=? AND question_id=?", (row["id"], q["id"])
                )
            }
        roster_n = self.qone("SELECT COUNT(*) AS n FROM roster")["n"]
        return {
            "session": {
                "id": row["id"],
                "room": row["room"],
                "status": row["status"],
                "live": live,
                "expiresAt": row["expires_at"],
                "settings": settings,
            },
            "currentQuestion": self.teacher_question_view(q) if q else None,
            "stats": stats,
            "danmaku": [
                {
                    "id": d["id"],
                    "studentId": d["student_id"],
                    "displayName": public_display(d["display_name"], d["student_id"]),
                    "content": d["content"],
                    "visible": bool(d["visible"]),
                    "createdAt": d["created_at"],
                }
                for d in dms
            ],
            "participants": [
                {
                    "studentId": p["student_id"],
                    "name": p["display_name"],
                    "displayName": public_display(p["display_name"], p["student_id"]),
                    "verified": bool(p["verified"]),
                    "joinedAt": p["joined_at"],
                    "online": p["id"] in online,
                    "answered": p["student_id"] in answered_ids,
                }
                for p in participants
            ],
            "online": len(online),
            "bonus": self.bonus_active(row["id"], True),
            "roster": {"loaded": roster_n},
            "serverNow": now,
        }


# ---------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ClassFlowQR/" + VERSION

    @property
    def app(self):
        return self.server.app

    def log_message(self, fmt, *args):
        pass  # 安静：课堂现场不刷日志；需要排查时看异常输出

    # ---------- 响应工具 ----------
    def _send_json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _send_error(self, err):
        try:
            self._send_json(err.status, {"error": {"code": err.code, "message": err.message}})
        except Exception:
            pass

    def _send_redirect(self, location):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def _send_static(self, path):
        rel, mime = STATIC_FILES[path]
        full = os.path.join(self.app.root, rel)
        try:
            with open(full, "rb") as f:
                data = f.read()
        except OSError:
            self._send_json(404, {"error": {"code": "not_found", "message": "文件不存在"}})
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _is_loopback(self):
        ip = (self.client_address[0] if self.client_address else "") or ""
        return ip in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def _require_teacher(self):
        if not self._is_loopback():
            raise ApiError(403, "teacher_only", "教师端操作仅限教师电脑本机（http://127.0.0.1 或 localhost）")

    def _read_json(self, limit=MAX_BODY):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "bad_request", "请求格式不正确")
        if length < 0:
            raise ApiError(400, "bad_request", "请求格式不正确")
        if length > limit:
            raise ApiError(413, "too_large", "请求内容过大")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError(400, "bad_json", "请求 JSON 无法解析")
        if not isinstance(data, dict):
            raise ApiError(400, "bad_json", "请求必须是 JSON 对象")
        return data

    def _token(self, query=None, body=None):
        auth = self.headers.get("Authorization") or ""
        if auth.lower().startswith("bearer "):
            return auth[7:].strip()
        if body is not None and body.get("token"):
            return str(body.get("token"))
        if query:
            vals = urllib.parse.parse_qs(query)
            return (vals.get("token") or [""])[0]
        return ""

    # ---------- GET ----------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path or "/"
        query = parsed.query or ""
        try:
            if path == "/":
                self._send_redirect("/stage.html")
                return
            if path == "/j" or path.startswith("/j/"):
                code = clean_code(path.split("/j/", 1)[1] if path.startswith("/j/") else "")
                safe = code if CODE_RE.match(code) else ""
                self._send_redirect("/s.html" + ("?c=" + safe if safe else ""))
                return
            if path == "/health":
                active = self.app.qone("SELECT COUNT(*) AS n FROM sessions WHERE status='active' AND expires_at>?", (time.time(),))["n"]
                self._send_json(200, {
                    "ok": True,
                    "version": VERSION,
                    "time": time.time(),
                    "port": self.app.port,
                    "lanIps": self.app.lan_ips,
                    "activeSessions": active,
                })
                return
            if path in STATIC_FILES:
                self._send_static(path)
                return
            if path == "/api/state":
                token = self._token(query=query)
                self._send_json(200, self.app.student_state(token))
                return
            if path == "/api/session/state":
                self._require_teacher()
                vals = urllib.parse.parse_qs(query)
                sid = (vals.get("sessionId") or [""])[0]
                self._send_json(200, self.app.teacher_state(sid))
                return
            if path == "/api/roster":
                self._require_teacher()
                rows = self.app.get_roster()
                self._send_json(200, {"loaded": len(rows), "students": rows})
                return
            if path == "/api/bonus/settlement":
                self._require_teacher()
                vals = urllib.parse.parse_qs(query)
                self._send_json(200, self.app.settlement((vals.get("sessionId") or [""])[0]))
                return
            if path == "/api/archive":
                self._require_teacher()
                vals = urllib.parse.parse_qs(query)
                data, fname = self.app.archive_zip((vals.get("sessionId") or [""])[0])
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", 'attachment; filename="%s"' % fname)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(data)
                return
            if path == "/api/stream":
                self._handle_stream(query)
                return
            self._send_json(404, {"error": {"code": "not_found", "message": "页面或接口不存在"}})
        except ApiError as e:
            self._send_error(e)
        except Exception:
            traceback.print_exc()
            self._send_error(ApiError(500, "internal", "服务器内部错误"))

    # ---------- POST ----------
    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path or "/"
        try:
            if path == "/api/roster":
                limit = ROSTER_BODY_LIMIT
            elif path == "/api/questions":
                limit = QUESTION_BODY_LIMIT
            else:
                limit = MAX_BODY
            body = self._read_json(limit)
            if path == "/api/session/start":
                self._require_teacher()
                self._send_json(200, self.app.start_session(body.get("room") or "ISAD", bool(body.get("force"))))
                return
            if path == "/api/session/rotate":
                self._require_teacher()
                self._send_json(200, self.app.rotate_code(body.get("sessionId"), bool(body.get("resetAll"))))
                return
            if path == "/api/session/end":
                self._require_teacher()
                self._send_json(200, self.app.end_session(body.get("sessionId")))
                return
            if path == "/api/session/settings":
                self._require_teacher()
                self._send_json(200, {"ok": True, "settings": self.app.update_settings(body.get("sessionId"), body)})
                return
            if path == "/api/roster":
                self._require_teacher()
                students = body.get("students")
                if not isinstance(students, list):
                    raise ApiError(400, "invalid_roster", "名单格式不正确（需要 students 数组）")
                n = self.app.set_roster(students, replace=bool(body.get("replace", True)))
                self._send_json(200, {"ok": True, "loaded": n})
                return
            if path == "/api/participants":
                self._send_json(200, self.app.join(body.get("code"), body.get("studentId"), body.get("name")))
                return
            if path == "/api/participants/reset":
                self._require_teacher()
                self._send_json(200, self.app.reset_student(body.get("sessionId"), body.get("studentId")))
                return
            if path == "/api/questions":
                self._require_teacher()
                self._send_json(200, self.app.publish_question(body.get("sessionId"), body))
                return
            if path == "/api/answers":
                token = self._token(body=body)
                self._send_json(200, self.app.submit_answer(token, body.get("questionId"), body.get("choice")))
                return
            if path == "/api/danmaku":
                token = self._token(body=body)
                self._send_json(200, self.app.send_danmaku(token, body.get("text")))
                return
            if path == "/api/danmaku/hide":
                self._require_teacher()
                self._send_json(200, self.app.hide_danmaku(body.get("sessionId"), body.get("id"), bool(body.get("visible", False))))
                return
            if path == "/api/bonus":
                self._require_teacher()
                self._send_json(200, self.app.create_bonus(body.get("sessionId"), body))
                return
            if path == "/api/bonus/close":
                self._require_teacher()
                self._send_json(200, self.app.close_bonus(body.get("sessionId"), body.get("id")))
                return
            self._send_json(404, {"error": {"code": "not_found", "message": "接口不存在"}})
        except ApiError as e:
            self._send_error(e)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            self._send_error(ApiError(500, "internal", "服务器内部错误"))

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Allow", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    # ---------- SSE ----------
    def _handle_stream(self, query):
        vals = urllib.parse.parse_qs(query)
        teacher = (vals.get("teacher") or [""])[0] == "1"
        sid = ""
        role = "student"
        token_hash = None
        pid = None
        if teacher:
            self._require_teacher()
            sid = (vals.get("sessionId") or [""])[0]
            row = self.app.qone("SELECT * FROM sessions WHERE id=?", (sid,))
            if not row:
                raise ApiError(404, "session_not_found", "课堂不存在")
            role = "teacher"
        else:
            token = (vals.get("token") or [""])[0]
            p = self.app.auth_student(token)
            sid = p["session_id"]
            row = self.app._session_row(sid)
            token_hash = p["token_hash"]
            pid = p["id"]
        live = row["status"] == "active" and row["expires_at"] > time.time()

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        self.close_connection = True

        def write_event(event, data):
            payload = "event: %s\ndata: %s\n\n" % (event, json.dumps(data, ensure_ascii=False))
            self.wfile.write(payload.encode("utf-8"))
            self.wfile.flush()

        def write_raw(text):
            self.wfile.write(text.encode("utf-8"))
            self.wfile.flush()

        sub = None
        try:
            write_raw("retry: 2000\n\n")
            if not live:
                write_event("session.ended", {"sessionId": sid, "reason": "ended", "serverNow": time.time()})
                return
            write_event("ready", {"ok": True, "sessionId": sid, "role": role})
            if role == "teacher":
                sub = self.app.hub.subscribe(sid, "teacher")
                write_event("online", {"online": len(self.app.online_ids(sid))})
            else:
                sub = self.app.hub.subscribe(sid, "student", token_hash=token_hash, participant_id=pid)
                q = self.app.current_question(sid)
                if q:
                    write_event("question.new", self.app.student_question_view(q))
                self.app.notify_online(sid)
            while True:
                try:
                    item = sub["queue"].get(timeout=SSE_HEARTBEAT)
                except queue.Empty:
                    write_raw(": ping\n\n")
                    continue
                if item is None:
                    break
                event, data = item
                write_event(event, data)
                if event in ("session.ended", "kicked"):
                    break
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            if sub is not None:
                self.app.hub.unsubscribe(sub)
                if role == "student":
                    try:
                        self.app.notify_online(sid)
                    except Exception:
                        pass


def _notify_online(self, sid):
    online = len(self.online_ids(sid))
    self.hub.publish(sid, "online", {"online": online}, roles=("teacher",))


ClassroomApp.notify_online = _notify_online


class ClassroomHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, addr, app):
        self.app = app
        super().__init__(addr, Handler)


def find_port(start=8000, tries=30):
    for p in range(start, start + tries):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(("0.0.0.0", p))
            return p
        except OSError:
            continue
        finally:
            s.close()
    raise RuntimeError("找不到可用端口（%d–%d）" % (start, start + tries - 1))


def create_server(port=8000, host="0.0.0.0", root=ROOT, db_path=DEFAULT_DB, host_ip=None):
    app = ClassroomApp(root=root, db_path=db_path)
    httpd = ClassroomHTTPServer((host, port), app)
    app.port = httpd.server_address[1]
    if host_ip:
        app.lan_ips = [{"ip": host_ip, "hint": "指定地址", "primary": True}]
    else:
        app.lan_ips = get_lan_ips()
        if not app.lan_ips:
            app.lan_ips = [{"ip": "127.0.0.1", "hint": "未检测到局域网地址（仅本机）", "primary": True}]
    return httpd


def print_banner(port, app):
    print("")
    print("=" * 64)
    print("  ClassFlow 课堂服务（扫码互动）已启动  ·  v%s" % VERSION)
    print("=" * 64)
    print("  教师大屏（本机） : http://127.0.0.1:%d/stage.html" % port)
    for item in app.lan_ips:
        print("  学生扫码入口     : http://%s:%d/j/<课堂码>   [%s]" % (item["ip"], port, item["hint"]))
    print("  连接自检         : http://<局域网IP>:%d/health" % port)
    print("-" * 64)
    print("  1) 在教师大屏点「开始上课」→ 大屏出现二维码与 6 位课堂码")
    print("  2) 学生手机连同一个 Wi-Fi（或教师热点），用相机/微信扫码进入")
    print("  3) 打不开？先看大屏「连接自检」：同 Wi-Fi / 防火墙 / 校园网 AP 隔离 → 用热点兜底")
    print("  4) 关闭本窗口或按 Ctrl+C 即停止服务（课堂数据在 classroom.db）")
    print("=" * 64)
    print("")


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(line_buffering=True)
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="ClassFlow 课堂服务（扫码互动，局域网）")
    ap.add_argument("--port", type=int, default=8000, help="起始端口，被占用自动顺延")
    ap.add_argument("--host", default="0.0.0.0", help="监听地址（默认 0.0.0.0，供手机局域网访问）")
    ap.add_argument("--db", default=DEFAULT_DB, help="SQLite 文件路径（默认 classroom.db）")
    ap.add_argument("--host-ip", default=None, help="强制二维码使用的局域网 IP（默认自动探测）")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    ap.add_argument("--reset-db", action="store_true", help="启动前清空课堂数据库（重新演示用）")
    args = ap.parse_args(argv)
    if args.reset_db:
        for suffix in ("", "-wal", "-shm"):
            target = args.db + suffix
            if os.path.exists(target):
                try:
                    os.remove(target)
                except OSError:
                    pass
    port = find_port(args.port)
    httpd = create_server(port, host=args.host, db_path=args.db, host_ip=args.host_ip)
    print_banner(port, httpd.app)
    if not args.no_open:
        try:
            webbrowser.open("http://127.0.0.1:%d/stage.html" % port, new=1)
        except Exception:
            pass
    try:
        httpd.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        print("\n已停止课堂服务。")
    finally:
        try:
            httpd.server_close()
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
