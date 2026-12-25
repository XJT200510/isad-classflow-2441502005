/* ClassFlow 学生手机端：扫码加入（学号+姓名）→ 答题 → 弹幕 */
(function () {
  "use strict";

  var LS_TOK = "cf_qr_tok_";
  var LS_ME = "cf_qr_me_v1";
  var QUICK = ["没听懂", "再讲一遍", "选 B", "同意", "有疑问"];

  var M = {
    code: "",
    sessionId: null,
    token: null,
    me: null,
    reveal: false,
    q: null,
    answered: {},
    feedback: {},
    answerKey: {},
    submitting: false,
    joining: false,
    es: null,
    pollTimer: null,
    lastKey: ""
  };

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var toastTimer = null;
  function toast(msg, ms) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, ms || 2000);
  }
  function formErr(msg) { $("formMsg").textContent = msg || ""; }
  function loadMe() {
    try { return JSON.parse(localStorage.getItem(LS_ME) || "null") || {}; } catch (e) { return {}; }
  }
  function saveMe(obj) {
    try { localStorage.setItem(LS_ME, JSON.stringify(obj)); } catch (e) {}
  }
  function getToken(code) {
    try { return localStorage.getItem(LS_TOK + code) || ""; } catch (e) { return ""; }
  }
  function setToken(code, tok) {
    if (!code) return;
    try {
      if (tok) localStorage.setItem(LS_TOK + code, tok);
      else localStorage.removeItem(LS_TOK + code);
    } catch (e) {}
  }
  function api(method, path, body) {
    var opt = { method: method, cache: "no-store", headers: {} };
    if (M.token) opt.headers["Authorization"] = "Bearer " + M.token;
    if (body !== undefined) {
      opt.headers["Content-Type"] = "application/json";
      opt.body = JSON.stringify(body);
    }
    return fetch(path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var e = new Error((data.error && data.error.message) || ("请求失败（" + r.status + "）"));
          e.code = data.error && data.error.code;
          e.status = r.status;
          throw e;
        }
        return data;
      });
    });
  }
  function setConn(ok) {
    var el = $("connPill");
    if (!el) return;
    el.textContent = ok ? "已连接" : "重连中…";
    el.className = "conn " + (ok ? "ok" : "warn");
  }

  /* ---------------- 视图切换 ---------------- */
  function showJoin(msg) {
    $("joinView").hidden = false;
    $("roomView").hidden = true;
    formErr(msg || "");
    var me = loadMe();
    if (M.code) $("inCode").value = M.code;
    if (me.lastSid) $("inSid").value = me.lastSid;
    if (me.lastName) $("inName").value = me.lastName;
  }
  function renderHeader(room, me) {
    $("roomTitle").textContent = "课堂 " + (room || "");
    $("meLabel").textContent = me ? (me.displayName || me.name || "") : "";
  }
  function showRoom(room, me) {
    $("joinView").hidden = true;
    $("roomView").hidden = false;
    var composer = document.querySelector(".composer");
    if (composer) composer.hidden = false;
    renderHeader(room, me);
    setConn(true);
  }
  function renderWaiting() {
    $("waiting").hidden = false;
    $("qView").hidden = true;
    $("endedView").hidden = true;
    M.q = null;
    M.lastKey = "";
  }
  function showEnded() {
    closeSSE();
    stopPoll();
    $("waiting").hidden = true;
    $("qView").hidden = true;
    $("endedView").hidden = false;
    var composer = document.querySelector(".composer");
    if (composer) composer.hidden = true;
  }
  function handleKicked(msg) {
    closeSSE();
    stopPoll();
    if (M.code) setToken(M.code, "");
    M.token = null;
    M.answered = {};
    M.feedback = {};
    M.answerKey = {};
    M.lastKey = "";
    M.q = null;
    showJoin(msg || "本设备已退出，请重新扫码加入");
  }

  /* ---------------- 题目渲染与作答 ---------------- */
  var LETTERS = "ABCDEF";
  function renderQuestion(q, force) {
    if (!q) return;
    var answered = M.answered[q.id];
    var fb = M.feedback[q.id];
    var ak = M.answerKey[q.id];
    var key = q.id + "|" + (answered != null ? answered : "-") + "|" + (fb ? (fb.correct ? "c" : "w") : "") +
      "|" + (ak != null ? ak : "-") + "|" + (M.submitting ? "s" : "");
    if (!force && key === M.lastKey) return;
    M.lastKey = key;
    M.q = q;
    $("waiting").hidden = true;
    $("endedView").hidden = true;
    $("qView").hidden = false;
    $("qStem").textContent = q.stem || "";
    $("qStem").hidden = !q.stem;
    if (q.image) {
      $("qImgWrap").hidden = false;
      $("qImage").src = q.image;
    } else {
      $("qImgWrap").hidden = true;
      $("qImage").removeAttribute("src");
    }
    var locked = answered != null || M.submitting;
    $("qOptions").innerHTML = (q.options || []).map(function (text, i) {
      var cls = "opt";
      var mark = "";
      if (answered != null) {
        if (fb && fb.revealed && ak != null) {
          if (i === ak) { cls += " correct"; mark = "✓"; }
          if (i === answered && answered !== ak) { cls += " wrong"; mark = "✕"; }
        } else if (i === answered) {
          cls += " picked"; mark = "✓";
        }
      }
      return '<button type="button" class="' + cls + '" data-choice="' + i + '"' + (locked ? " disabled" : "") + ">" +
        '<span class="key">' + LETTERS[i] + "</span>" +
        '<span class="txt">' + esc(text) + "</span>" +
        '<span class="tick">' + mark + "</span></button>";
    }).join("");
    var st = $("answerState");
    st.className = "answer-state";
    if (M.submitting) {
      st.textContent = "提交中…";
    } else if (answered != null) {
      if (fb && fb.revealed && ak != null) {
        if (answered === ak) { st.classList.add("ok"); st.textContent = "回答正确 ✓"; }
        else { st.classList.add("bad"); st.textContent = "回答错误，正确答案是 " + (LETTERS[ak] || ""); }
      } else {
        st.textContent = "已提交，等待下一题";
      }
    } else {
      st.textContent = "";
    }
  }
  function renderBonus(list) {
    var box = $("bonusBox");
    if (!box) return;
    var arr = (list || []).filter(function (b) { return b && b.active !== false; });
    box.hidden = !arr.length;
    box.innerHTML = arr.map(function (b) {
      return '<div class="bonus-kicker">置顶提问 · 弹幕加分</div>' +
        '<div class="bonus-q">' + esc(b.question) + "</div>" +
        '<div class="bonus-tip">把答案发成弹幕：与标准答案相似度 ≥ ' + Math.round((b.threshold || 0.9) * 100) + "%，前 " + b.quota + " 名各 +" + b.points + " 分" +
        (b.awarded ? "（已命中 " + b.awarded + "/" + b.quota + "）" : "") + "</div>";
    }).join("");
  }
  function applyState(st) {
    if (!st) return;
    if (st.bonus) renderBonus(st.bonus);
    if (st.session) M.reveal = !!st.session.reveal;
    if (st.me) M.me = st.me;
    if (st.session && st.session.room) renderHeader(st.session.room, st.me || M.me);
    if (st.live === false || st.ended) { showEnded(); return; }
    var composer = document.querySelector(".composer");
    if (composer && composer.hidden) composer.hidden = false;
    if (st.currentQuestion) {
      var q = st.currentQuestion;
      if (st.myAnswer !== null && st.myAnswer !== undefined) {
        M.answered[q.id] = st.myAnswer;
        if (st.reveal && typeof st.answerIndex === "number") {
          M.answerKey[q.id] = st.answerIndex;
          M.feedback[q.id] = { revealed: true, correct: st.myAnswer === st.answerIndex };
        }
      }
      renderQuestion(q);
    } else {
      renderWaiting();
    }
  }
  function submitAnswer(choice) {
    if (!M.q || M.submitting) return;
    var qid = M.q.id;
    if (M.answered[qid] != null) return;
    M.submitting = true;
    renderQuestion(M.q, true);
    api("POST", "/api/answers", { questionId: qid, choice: choice }).then(function (res) {
      M.submitting = false;
      M.answered[qid] = choice;
      if (res.revealed) {
        M.reveal = true;
        M.feedback[qid] = { revealed: true, correct: !!res.correct };
        if (typeof res.answerIndex === "number") M.answerKey[qid] = res.answerIndex;
      }
      renderQuestion(M.q && M.q.id === qid ? M.q : { id: qid, stem: $("qStem").textContent, options: (M.q && M.q.options) || [], image: (M.q && M.q.image) || "" }, true);
      toast("已提交");
    }).catch(function (err) {
      M.submitting = false;
      if (err.status === 401) { handleKicked(err.message); return; }
      if (err.code === "already_answered") {
        M.answered[qid] = choice;
        renderQuestion(M.q, true);
        toast("该题已经提交过");
      } else if (err.code === "not_current" || err.code === "no_question") {
        renderQuestion(M.q, true);
        fetchState();
      } else if (err.code === "session_ended" || err.status === 410) {
        showEnded();
      } else {
        renderQuestion(M.q, true);
        toast(err.message || "提交失败，请重试");
      }
    });
  }

  /* ---------------- 状态同步 ---------------- */
  function fetchState() {
    if (!M.token) return Promise.resolve(null);
    return api("GET", "/api/state?token=" + encodeURIComponent(M.token)).then(function (st) {
      setConn(true);
      if (st.me) M.me = st.me;
      if (st.session && typeof st.session.reveal === "boolean") M.reveal = st.session.reveal;
      if (st.reveal && st.currentQuestion && st.myAnswer !== null && st.myAnswer !== undefined &&
          typeof st.answerIndex === "number") {
        M.answerKey[st.currentQuestion.id] = st.answerIndex;
        M.feedback[st.currentQuestion.id] = { revealed: true, correct: st.myAnswer === st.answerIndex };
      }
      applyState(st);
      return st;
    }).catch(function (err) {
      if (err && err.status === 401) { handleKicked(err.message || "登录状态已失效，请重新扫码加入"); }
      else if (err && !err.status) setConn(false);
      return null;
    });
  }
  function connectSSE() {
    closeSSE();
    if (!M.token) return;
    try {
      M.es = new EventSource("/api/stream?token=" + encodeURIComponent(M.token));
      M.es.onopen = function () { setConn(true); };
      M.es.onerror = function () { setConn(false); };
      M.es.addEventListener("ready", function () { setConn(true); });
      M.es.addEventListener("question.new", function () { fetchState(); });
      M.es.addEventListener("session.ended", function () { showEnded(); });
      M.es.addEventListener("bonus", function () { fetchState(); });
      M.es.addEventListener("kicked", function (e) {
        var msg = "本设备已退出，请重新扫码加入";
        try { var d = JSON.parse(e.data); if (d && d.message) msg = d.message; } catch (x) {}
        handleKicked(msg);
      });
    } catch (e) {}
  }
  function closeSSE() {
    if (M.es) { try { M.es.close(); } catch (e) {} M.es = null; }
  }
  function startPoll() {
    stopPoll();
    M.pollTimer = setInterval(fetchState, 3000);
  }
  function stopPoll() {
    if (M.pollTimer) { clearInterval(M.pollTimer); M.pollTimer = null; }
  }
  function tryResume() {
    api("GET", "/api/state?token=" + encodeURIComponent(M.token)).then(function (st) {
      M.state = st;
      if (st.me) M.me = st.me;
      showRoom((st.session && st.session.room) || "", st.me || M.me);
      if (st.live === false || st.ended) { showEnded(); return; }
      applyState(st);
      connectSSE();
      startPoll();
    }).catch(function () {
      setToken(M.code, "");
      M.token = null;
      showJoin("");
    });
  }

  /* ---------------- 弹幕 ---------------- */
  function updateDmLen() {
    var inp = $("dmInput");
    var len = $("dmLen");
    if (inp && len) len.textContent = inp.value.length + "/60";
  }
  function addSent(name, text) {
    var list = $("sentList");
    if (!list) return;
    var item = document.createElement("span");
    item.className = "sent-item";
    item.textContent = (name || "我") + "：" + text;
    list.insertBefore(item, list.firstChild);
    while (list.children.length > 5) list.removeChild(list.lastChild);
  }
  function sendDanmaku(text) {
    text = String(text || "").trim();
    if (!text) { toast("请输入弹幕内容"); return; }
    if (text.length > 60) { toast("弹幕最多 60 字"); return; }
    $("btnDm").disabled = true;
    api("POST", "/api/danmaku", { text: text }).then(function (res) {
      addSent(res.displayName || (M.me && M.me.displayName) || "我", text);
      $("dmInput").value = "";
      updateDmLen();
      $("btnDm").disabled = false;
      var aw = res.bonus && res.bonus.length ? res.bonus[0] : null;
      if (aw) toast("回答命中置顶提问：+" + aw.points + " 分（第 " + aw.rank + " 名）", 3600);
      else toast("弹幕已发送");
    }).catch(function (err) {
      $("btnDm").disabled = false;
      if (err.status === 401) { handleKicked(err.message); return; }
      if (err.code === "session_ended" || err.status === 410) { showEnded(); return; }
      toast(err.message || "发送失败", 2400);
    });
  }

  /* ---------------- 加入 ---------------- */
  function onJoin(wrapCode) {
    return function (e) {
      e.preventDefault();
      if (M.joining) return;
      var code = $("inCode").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      var sid = $("inSid").value.replace(/\D/g, "");
      var name = $("inName").value.trim();
      if (!/^[A-Z0-9]{6}$/.test(code)) { formErr("课堂码应为 6 位字母数字"); return; }
      if (!/^\d{8,12}$/.test(sid)) { formErr("学号需为 8–12 位数字"); return; }
      if (!name) { formErr("请填写姓名"); return; }
      if (name.length > 16) { formErr("姓名最多 16 字"); return; }
      formErr("");
      M.joining = true;
      $("btnJoin").disabled = true;
      $("btnJoin").textContent = "进入中…";
      api("POST", "/api/participants", { code: code, studentId: sid, name: name }).then(function (res) {
        M.joining = false;
        $("btnJoin").disabled = false;
        $("btnJoin").textContent = "进入课堂";
        M.code = code;
        M.sessionId = res.sessionId;
        M.token = res.token;
        setToken(M.code, res.token);
        saveMe({ lastSid: sid, lastName: name, code: M.code });
        M.me = { displayName: res.displayName, name: res.name, studentIdTail: res.studentIdTail };
        M.answered = {};
        M.feedback = {};
        M.answerKey = {};
        M.lastKey = "";
        M.reveal = false;
        showRoom(res.room, M.me);
        if (res.live === false) { showEnded(); return; }
        if (res.myAnswer !== null && res.myAnswer !== undefined && res.currentQuestion) {
          M.answered[res.currentQuestion.id] = res.myAnswer;
        }
        applyState({
          live: true,
          me: M.me,
          session: { room: res.room, reveal: false },
          currentQuestion: res.currentQuestion,
          myAnswer: res.myAnswer
        });
        connectSSE();
        startPoll();
        fetchState();
      }).catch(function (err) {
        M.joining = false;
        $("btnJoin").disabled = false;
        $("btnJoin").textContent = "进入课堂";
        formErr(err.message || "加入失败，请重试");
      });
    };
  }

  /* ---------------- 初始化 ---------------- */
  function bindEvents() {
    $("joinForm").addEventListener("submit", onJoin(false));
    $("inCode").addEventListener("input", function () {
      var v = $("inCode").value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      if ($("inCode").value !== v) $("inCode").value = v;
    });
    $("inSid").addEventListener("input", function () {
      var v = $("inSid").value.replace(/\D/g, "").slice(0, 12);
      if ($("inSid").value !== v) $("inSid").value = v;
    });
    $("qOptions").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-choice]") : null;
      if (!b || b.disabled) return;
      submitAnswer(parseInt(b.getAttribute("data-choice"), 10));
    });
    $("dmForm").addEventListener("submit", function (e) {
      e.preventDefault();
      sendDanmaku($("dmInput").value);
    });
    $("dmInput").addEventListener("input", updateDmLen);
    $("quickChips").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-quick]") : null;
      if (!b) return;
      sendDanmaku(b.getAttribute("data-quick"));
    });
    window.addEventListener("online", function () { if (M.token) fetchState(); });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && M.token) fetchState();
    });
  }
  function init() {
    $("quickChips").innerHTML = QUICK.map(function (q) {
      return '<button type="button" class="chip" data-quick="' + esc(q) + '">' + esc(q) + "</button>";
    }).join("");
    updateDmLen();
    bindEvents();
    var params = new URLSearchParams(location.search);
    var code = (params.get("c") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    var me = loadMe();
    if (code) { M.code = code; $("inCode").value = code; }
    else if (me.code) { $("inCode").value = me.code; }
    $("inSid").value = me.lastSid || "";
    $("inName").value = me.lastName || "";
    var tok = code ? getToken(code) : "";
    if (tok) {
      M.token = tok;
      tryResume();
    } else {
      showJoin("");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
