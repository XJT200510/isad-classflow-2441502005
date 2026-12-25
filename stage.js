/* 课堂大屏（扫码互动）前端：教师端仅本机使用 */
(function () {
  "use strict";

  var LS = "cf_qr_stage_v1";
  var LS_IP = "cf_qr_ip_v1";

  var S = {
    sessionId: null,
    code: null,
    room: "ISAD",
    expiresAt: 0,
    health: null,
    lanIps: [],
    port: Number(location.port) || 80,
    ip: null,
    state: null,
    es: null,
    pollTimer: null,
    refreshTimer: null,
    lastLanJson: "",
    dmSig: "",
    pendingImage: "",
    settlement: null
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
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, ms || 2200);
  }
  function fmtTime(ts) {
    if (!ts) return "";
    var d = new Date(ts * 1000);
    if (isNaN(d.getTime())) return "";
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  // 大屏是投影画面：学号只显示掩码（完整学号放 title 供教师本机悬停核对，不进画面）
  function maskSid(sid) {
    var s = String(sid == null ? "" : sid);
    return s.length > 4 ? "****" + s.slice(-4) : s;
  }

  /* ---------------- 弹幕墙（胶囊泳道，沿用课堂大屏视觉） ---------------- */
  var DM_COLORS = ["#2dd4bf", "#60a5fa", "#f472b6", "#a78bfa", "#fbbf24", "#34d399", "#38bdf8", "#fb923c"];
  function dmColor(name) {
    var s = String(name || "?"), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
    return DM_COLORS[h % DM_COLORS.length];
  }
  function initialOf(name) {
    var s = String(name || "?").trim();
    return s ? s.charAt(0) : "?";
  }
  /* ---------------- 弹幕墙引擎（参考主流弹幕实现：舞台 + 轨道 + 追及碰撞 + 固定像素速度 + 队列） ---------------- */
  var DME = {
    lanes: 5,          // 轨道数（与 5 条泳道一致）
    speed: 70,         // 固定像素速度（px/s）：同一速度，无需处理快追慢
    gap: 26,           // 同一轨道前一条弹幕尾部与入口的最小间距（px）
    list: [],          // 最近最多 10 条可见弹幕（循环上屏）
    cursor: 0,         // 下一条待上屏的下标
    pills: [],         // 在屏胶囊 {id, lane, x, w, born, el}
    raf: 0,
    lastTs: 0,
    lastSpawn: 0,
    paused: false
  };
  function dmReduced() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function dmStop() {
    if (DME.raf) { cancelAnimationFrame(DME.raf); DME.raf = 0; }
    DME.lastTs = 0;
  }
  function dmRemovePill(p) {
    if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
    var i = DME.pills.indexOf(p);
    if (i > -1) DME.pills.splice(i, 1);
  }
  function dmClearPills() {
    DME.pills.forEach(function (p) { if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el); });
    DME.pills = [];
  }
  function dmPillHtml(d, style) {
    return '<div class="dm-pill" style="' + (style || "") + ';--c:' + dmColor(d.displayName) + '">' +
      '<i class="dm-ava">' + esc(initialOf(d.displayName)) + "</i>" +
      '<b class="dm-nick">' + esc(d.displayName) + "</b>" +
      '<span class="dm-msg">' + esc(String(d.content || "")) + "</span></div>";
  }
  /* 找一条能安全放进新弹幕的轨道：轨道最后一条的右边缘已退到入口左侧 gap 之外（主流「右边界扫描」） */
  function dmPickLane(wallW) {
    for (var l = 0; l < DME.lanes; l++) {
      var last = null;
      for (var i = 0; i < DME.pills.length; i++) {
        var p = DME.pills[i];
        if (p.lane === l && (!last || p.born > last.born)) last = p;
      }
      if (!last || last.x + last.w <= wallW - DME.gap) return l;
    }
    return -1;
  }
  function dmSpawn(d, wallW) {
    var lanesEl = $("dmLanes");
    if (!lanesEl) return false;
    var lane = dmPickLane(wallW);
    if (lane < 0) return false;
    lanesEl.insertAdjacentHTML("beforeend", dmPillHtml(d, "top:" + (lane * 20 + 2) + "%"));
    var el = lanesEl.lastElementChild;
    if (!el) return false;
    var w = Math.ceil(el.getBoundingClientRect().width) || 120;
    el.style.transform = "translateX(" + wallW + "px)";
    DME.pills.push({ id: d.id, lane: lane, x: wallW, w: w, born: (window.performance ? performance.now() : Date.now()), el: el });
    return true;
  }
  function dmFrame(ts) {
    DME.raf = 0;
    if (!DME.lastTs) DME.lastTs = ts;
    var dt = Math.min(0.08, Math.max(0, (ts - DME.lastTs) / 1000));
    DME.lastTs = ts;
    var lanesEl = $("dmLanes");
    if (!lanesEl) return;
    var wallW = lanesEl.clientWidth || 300;
    if (!DME.paused) {
      // 1) 匀速左移 + 回收已完全离开的胶囊（DOM 不增长）
      for (var i = DME.pills.length - 1; i >= 0; i--) {
        var p = DME.pills[i];
        p.x -= DME.speed * dt;
        if (p.x + p.w < 0) { dmRemovePill(p); continue; }
        p.el.style.transform = "translateX(" + p.x.toFixed(1) + "px)";
      }
      // 2) 每 180ms 从最近弹幕队列取一条尝试上屏；轨道都放不下就等下一帧（不丢弹幕、不重叠）
      // 同时在屏的胶囊不超过 min(轨道数, 弹幕条数)：同一条弹幕不会同时出现多份
      if (DME.list.length && DME.pills.length < Math.min(DME.lanes, DME.list.length) && ts - DME.lastSpawn >= 180) {
        DME.lastSpawn = ts;
        DME.cursor = DME.cursor % DME.list.length;
        if (dmSpawn(DME.list[DME.cursor], wallW)) DME.cursor = (DME.cursor + 1) % DME.list.length;
      }
    }
    DME.raf = requestAnimationFrame(dmFrame);
  }
  function dmStart() {
    if (DME.raf || dmReduced()) return;
    DME.lastTs = 0;
    DME.raf = requestAnimationFrame(dmFrame);
  }
  /* 可见集合变化时调用：隐藏的胶囊立即移除，新弹幕优先上屏，其余继续飞（不打断在屏动画） */
  function dmSetList(list) {
    var old = DME.list;
    var next = (list || []).slice(-10);
    var oldIds = {}, firstNew = -1;
    old.forEach(function (d) { oldIds[d.id] = true; });
    for (var k = 0; k < next.length; k++) { if (!oldIds[next[k].id]) { firstNew = k; break; } }
    DME.list = next;
    var keep = {};
    next.forEach(function (d) { keep[d.id] = true; });
    for (var i = DME.pills.length - 1; i >= 0; i--) {
      if (!keep[DME.pills[i].id]) dmRemovePill(DME.pills[i]);
    }
    var lanesEl = $("dmLanes");
    if (!lanesEl) return;
    if (!next.length) { dmStop(); dmClearPills(); lanesEl.innerHTML = ""; return; }
    if (dmReduced()) {
      // 减少动态：不滚动，静态排成 5 条轨道
      lanesEl.innerHTML = next.slice(-5).map(function (d, i) {
        return dmPillHtml(d, "position:absolute;left:6px;top:" + (i * 20 + 2) + "%;transform:none");
      }).join("");
      return;
    }
    if (firstNew > -1) DME.cursor = firstNew;
    DME.cursor = DME.cursor % next.length;
    dmStart();
  }
  function dmReset() {
    dmStop();
    dmClearPills();
    DME.list = [];
    DME.cursor = 0;
    DME.lastTs = 0;
    DME.lastSpawn = 0;
    var lanesEl = $("dmLanes");
    if (lanesEl) lanesEl.innerHTML = "";
  }
  function api(method, path, body) {
    var opt = { method: method, cache: "no-store", headers: {} };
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

  /* ---------------- 健康检查与网络地址 ---------------- */
  function loadHealth() {
    return fetch("/health", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (h) {
      S.health = h;
      if (h.port) S.port = h.port;
      var lanJson = JSON.stringify(h.lanIps || []);
      var firstLoad = !S.lastLanJson;
      var changed = lanJson !== S.lastLanJson;
      S.lanIps = h.lanIps || [];
      S.lastLanJson = lanJson;
      renderIpSelect();
      renderDiag();
      if (changed && S.sessionId && S.code) {
        renderCodeAndQR();
        if (!firstLoad) toast("网络地址已更新：" + currentIp(), 2600);
      }
    }).catch(function () {
      S.health = null;
      renderDiag();
    });
  }
  function currentIp() {
    var saved = null;
    try { saved = localStorage.getItem(LS_IP); } catch (e) {}
    var ips = S.lanIps || [];
    if (S.ip && (ips.length === 0 || ips.some(function (x) { return x.ip === S.ip; }))) return S.ip;
    if (saved && ips.some(function (x) { return x.ip === saved; })) return saved;
    if (ips.length) return ips[0].ip;
    return location.hostname;
  }
  function joinUrl() {
    return location.protocol + "//" + currentIp() + ":" + S.port + "/j/" + (S.code || "");
  }
  function renderIpSelect() {
    var sel = $("ipSelect");
    if (!sel) return;
    var ips = (S.lanIps && S.lanIps.length) ? S.lanIps : [{ ip: location.hostname, hint: "当前地址", primary: true }];
    var cur = currentIp();
    S.ip = cur;
    sel.innerHTML = ips.map(function (x) {
      var label = x.ip + (x.hint ? " · " + x.hint : "");
      return '<option value="' + esc(x.ip) + '"' + (x.ip === cur ? " selected" : "") + ">" + esc(label) + "</option>";
    }).join("");
  }
  function renderDiag() {
    var d = $("diagBody");
    if (!d) return;
    var h = S.health;
    var lines = [];
    if (!h) {
      lines.push('<div class="bad">服务状态：读取 /health 失败（请确认服务已启动）</div>');
    } else {
      lines.push('<div class="ok">服务状态：正常 · v' + esc(h.version) + " · 端口 " + esc(h.port) + " · 进行中课堂 " + esc(h.activeSessions) + "</div>");
      (h.lanIps || []).forEach(function (x) {
        lines.push("本机地址：<code>" + esc(x.ip) + "</code> " + esc(x.hint || ""));
      });
      if (h.lanIps && h.lanIps.length) {
        lines.push("手机自检：浏览器打开 <code>http://" + esc(h.lanIps[0].ip) + ":" + esc(h.port) + "/health</code>，应返回 JSON");
      } else {
        lines.push('<div class="bad">未检测到局域网 IP：请连接校园网 Wi-Fi 或开热点</div>');
      }
    }
    lines.push("<div>排查：同一 Wi-Fi → 手机能开 /health → 防火墙放行 → 校园网 AP 隔离则改开热点</div>");
    lines.push("<div>教师大屏请用 <code>http://127.0.0.1:" + esc(S.port) + "/stage.html</code> 打开</div>");
    d.innerHTML = lines.join("");
  }

  /* ---------------- 二维码 ---------------- */
  function renderQR(text) {
    var box = $("qrBox");
    if (!box) return;
    if (typeof window.qrcode !== "function") {
      box.innerHTML = '<div class="hint">二维码库未加载</div>';
      return;
    }
    try {
      var qr = window.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      var n = qr.getModuleCount();
      var q = 4;
      var total = n + q * 2;
      var path = "";
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (qr.isDark(r, c)) path += "M" + (c + q) + " " + (r + q) + "h1v1h-1z";
        }
      }
      box.innerHTML =
        '<svg viewBox="0 0 ' + total + " " + total + '" shape-rendering="crispEdges" role="img" aria-label="课堂二维码">' +
        '<rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' +
        '<path d="' + path + '" fill="#000000"/></svg>';
    } catch (e) {
      box.innerHTML = '<div class="hint">二维码生成失败</div>';
    }
  }
  function renderCodeAndQR() {
    $("classCode").textContent = S.code || "------";
    $("headRoom").textContent = "课堂 " + S.room;
    var url = joinUrl();
    $("joinUrl").textContent = url;
    renderQR(url);
  }

  /* ---------------- 会话状态 ---------------- */
  function saveSession() {
    try {
      localStorage.setItem(LS, JSON.stringify({
        sessionId: S.sessionId, code: S.code, room: S.room, expiresAt: S.expiresAt
      }));
      localStorage.setItem("cf_qr_room", S.room);
    } catch (e) {}
  }
  function clearSaved() {
    try { localStorage.removeItem(LS); } catch (e) {}
  }
  // 课堂码 / 二维码面板：默认展开，教师可收起；收起后左栏整体让出，中栏题目区与右栏弹幕墙自动放大
  function setJoinOpen(open) {
    var p = $("joinPanel"), g = $("liveView"), b = $("btnShowJoin");
    if (!p || !g || !b) return;
    p.hidden = !open;
    g.classList.toggle("join-off", !open);
    b.hidden = !!open;
  }
  function showStart(msg) {
    $("liveView").hidden = true;
    $("startView").hidden = false;
    $("btnRotate").hidden = true;
    $("btnArchive").hidden = true;
    $("btnSettle").hidden = true;
    $("btnEnd").hidden = true;
    if ($("bonusPins")) { $("bonusPins").hidden = true; $("bonusPins").innerHTML = ""; }
    if ($("bonusModal")) $("bonusModal").hidden = true;
    if ($("settleModal")) $("settleModal").hidden = true;
    $("onlinePill").hidden = true;
    $("startHint").textContent = msg || "";
    $("btnStart").disabled = false;
    setJoinOpen(true);
    S.dmSig = "";
    dmReset();
    DME.paused = false;
    if ($("btnDmPause")) $("btnDmPause").textContent = "暂停";
    if ($("dmWall")) $("dmWall").classList.remove("paused");
    S.sessionId = null;
    S.code = null;
    S.state = null;
  }

  function startSSE() {
    stopSSE();
    if (!S.sessionId) return;
    try {
      S.es = new EventSource("/api/stream?teacher=1&sessionId=" + encodeURIComponent(S.sessionId));
      ["ready", "online", "stats", "danmaku", "danmaku.update", "question", "participant", "settings", "bonus"].forEach(function (ev) {
        S.es.addEventListener(ev, function () { scheduleRefresh(); });
      });
      S.es.addEventListener("session.ended", function () { onEnded("课堂已结束"); });
    } catch (e) {}
  }
  function stopSSE() {
    if (S.es) {
      try { S.es.close(); } catch (e) {}
      S.es = null;
    }
  }
  function scheduleRefresh() {
    if (S.refreshTimer) return;
    S.refreshTimer = setTimeout(function () {
      S.refreshTimer = null;
      refreshState();
    }, 90);
  }
  function refreshState() {
    if (!S.sessionId) return;
    api("GET", "/api/session/state?sessionId=" + encodeURIComponent(S.sessionId)).then(function (st) {
      if (st.session && st.session.live) {
        S.state = st;
        renderState(st);
      } else {
        onEnded("课堂已结束");
      }
    }).catch(function (err) {
      if (err && (err.status === 404 || err.status === 410)) onEnded("课堂不存在或已结束");
    });
  }

  function applySession(st) {
    $("startView").hidden = true;
    $("liveView").hidden = false;
    $("btnRotate").hidden = false;
    $("btnArchive").hidden = false;
    $("btnSettle").hidden = false;
    $("btnEnd").hidden = false;
    $("onlinePill").hidden = false;
    setJoinOpen(true);
    renderCodeAndQR();
    startSSE();
    if (S.pollTimer) clearInterval(S.pollTimer);
    S.pollTimer = setInterval(refreshState, 2500);
    if (st) renderState(st); else refreshState();
  }

  function onEnded(msg) {
    stopSSE();
    if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; }
    clearSaved();
    showStart(msg || "课堂已结束");
  }

  /* ---------------- 渲染 ---------------- */
  var LETTERS = "ABCDEF";
  function renderState(st) {
    var q = st.currentQuestion;
    var stats = st.stats;
    var joined = (st.participants || []).length;
    $("miniOnline").textContent = st.online || 0;
    $("miniJoined").textContent = joined;
    $("miniRoster").textContent = (st.roster && st.roster.loaded) || 0;
    $("onlinePill").textContent = "在线 " + (st.online || 0);
    $("rosterNote").textContent = (st.roster && st.roster.loaded)
      ? "名单已载入 " + st.roster.loaded + " 人：加入时按「学号 + 姓名」核验"
      : "未载入名单：只校验学号格式，学生标注「未核验」";
    if (st.session && st.session.settings) {
      $("revealChk").checked = !!st.session.settings.reveal;
    }

    if (!q || !stats) {
      $("noQuestion").hidden = false;
      $("qCard").hidden = true;
      $("qMeta").textContent = "";
      $("qImgWrap").hidden = true;
      $("qImage").removeAttribute("src");
    } else {
      $("noQuestion").hidden = true;
      $("qCard").hidden = false;
      $("qMeta").textContent = "#" + q.id + " · " + fmtTime(q.createdAt) + " 发布";
      $("qStem").textContent = q.stem || "";
      $("qStem").hidden = !q.stem;
      if (q.image) {
        $("qImgWrap").hidden = false;
        $("qImage").src = q.image;
      } else {
        $("qImgWrap").hidden = true;
        $("qImage").removeAttribute("src");
      }
      var total = stats.total || 0;
      $("qOpts").innerHTML = (q.options || []).map(function (text, i) {
        var cnt = (stats.counts && stats.counts[i]) || 0;
        var pct = total ? Math.round(cnt * 100 / total) : 0;
        var isCorrect = i === q.answerIndex;
        return '<div class="q-opt' + (isCorrect ? " correct" : "") + '">' +
          '<span class="key">' + LETTERS[i] + "</span>" +
          '<span class="text">' + esc(text) + "</span>" +
          '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
          '<span class="num">' + cnt + " 人 · " + pct + "%</span>" +
          "</div>";
      }).join("");
      $("kpiTotal").textContent = total + " 份";
      $("kpiAcc").textContent = stats.accuracy == null ? "—" : stats.accuracy + "%";
      $("kpiComp").textContent = (stats.completion || 0) + "%";
    }

    var dms = st.danmaku || [];
    var visibleDms = dms.filter(function (d) { return d.visible !== false; });
    $("dmCount").textContent = dms.length ? "共 " + dms.length + " 条" : "";

    // 置顶提问（弹幕加分）
    var pins = (st.bonus || []).filter(function (b) { return b.active !== false; });
    $("bonusPins").hidden = pins.length === 0;
    $("bonusPins").innerHTML = pins.map(function (b) {
      return '<div class="bonus-pin"><span class="pin-tag">置顶提问</span><b class="pin-q">' + esc(b.question) + "</b>" +
        '<span class="pin-meta">答案：' + esc(b.answer || "") + " · ≥" + Math.round((b.threshold || 0.9) * 100) + "% · +" + b.points + " 分 · 已命中 " + (b.awarded || 0) + "/" + b.quota + "</span>" +
        '<button type="button" class="btn ghost mini" data-close-bonus="' + b.id + '">撤下</button></div>';
    }).join("");

    // 弹幕墙：可见弹幕最多 10 条铺在 5 条泳道循环滚动；只在可见集合变化时重建（不打断滚动）
    var wallDms = visibleDms.slice(-10);
    var sig = wallDms.map(function (d) { return d.id; }).join(",") + "|" + dms.length;
    if (sig !== S.dmSig) {
      S.dmSig = sig;
      dmSetList(wallDms);
    }
    $("dmEmpty").hidden = visibleDms.length > 0;
    var feedDms = visibleDms.slice(-4);
    $("dmFeed").innerHTML = feedDms.length ? feedDms.map(function (d) {
      return '<span class="dm-feed-item" style="--c:' + dmColor(d.displayName) + '"><b>' + esc(d.displayName) + "</b>" + esc(d.content) + "</span>";
    }).join("") : '<span class="dm-feed-empty">弹幕将在这里实时上墙…</span>';

    // 管理列表（隐藏 / 恢复），放在可折叠的「弹幕管理」里
    $("dmList").innerHTML = dms.length ? dms.map(function (d) {
      var hidden = d.visible === false;
      return '<div class="dm-row' + (hidden ? " hidden" : "") + '">' +
        '<div class="dm-main"><div class="dm-meta"><b>' + esc(d.displayName) + "</b>" +
        '<span class="sid" title="完整学号：' + esc(d.studentId) + '">' + esc(maskSid(d.studentId)) + "</span><span>" + fmtTime(d.createdAt) + "</span></div>" +
        '<div class="dm-text">' + esc(d.content) + "</div></div>" +
        '<button type="button" class="dm-hide" data-toggle-dm="' + d.id + '" data-visible="' + (hidden ? "0" : "1") + '">' +
        (hidden ? "恢复" : "隐藏") + "</button></div>";
    }).join("") : '<div class="empty small">暂无弹幕</div>';

    var ps = st.participants || [];
    $("stuCount").textContent = ps.length ? "已加入 " + ps.length + " 人" : "";
    $("stuList").innerHTML = ps.length ? ps.map(function (p) {
      return '<div class="stu-row' + (p.online ? " online" : "") + '">' +
        '<span class="dot" title="' + (p.online ? "在线" : "离线") + '"></span>' +
        '<div class="who"><b>' + esc(p.name) + "</b><span title=\"完整学号：" + esc(p.studentId) + '">' + esc(maskSid(p.studentId)) + "</span></div>" +
        '<div class="tags">' +
        (p.verified ? '<span class="tag ok">已核验</span>' : '<span class="tag warn">未核验</span>') +
        (p.answered ? '<span class="tag done">已答</span>' : "") +
        '<button type="button" class="reset" data-reset-stu="' + esc(p.studentId) + '">重置</button>' +
        "</div></div>";
    }).join("") : '<div class="empty small">还没有学生加入</div>';
  }

  /* ---------------- 动作 ---------------- */
  function onStart() {
    var room = ($("roomInput").value || "ISAD").trim() || "ISAD";
    $("btnStart").disabled = true;
    function go(force) {
      api("POST", "/api/session/start", { room: room, force: !!force }).then(function (res) {
        S.sessionId = res.sessionId;
        S.code = res.code;
        S.room = res.room;
        S.expiresAt = res.expiresAt;
        if (res.lanIps && res.lanIps.length) S.lanIps = res.lanIps;
        if (res.port) S.port = res.port;
        S.ip = null;
        renderIpSelect();
        saveSession();
        applySession(null);
        toast("已开始上课 · 课堂码 " + res.code);
      }).catch(function (err) {
        if (err && err.code === "session_exists" && !force) {
          if (window.confirm("已有进行中的课堂，是否结束并重新开始？")) { go(true); return; }
        } else {
          toast((err && err.message) || "开课失败", 3500);
        }
        $("btnStart").disabled = false;
      });
    }
    go(false);
  }

  function onRotate() {
    if (!S.sessionId) return;
    if (!window.confirm("刷新后旧课堂码立即失效（已加入的学生不受影响），确定吗？")) return;
    api("POST", "/api/session/rotate", { sessionId: S.sessionId }).then(function (res) {
      S.code = res.code;
      saveSession();
      renderCodeAndQR();
      toast("已刷新课堂码：" + res.code);
    }).catch(function (err) { toast((err && err.message) || "刷新失败", 3500); });
  }

  function onEnd() {
    if (!S.sessionId) return;
    if (!window.confirm("确定结束课堂？请先确认已导出归档；结束后学生手机将立即显示「已结束」，并弹出综合结算（随堂题 + 弹幕加分 + 在线）。")) return;
    var endSid = S.sessionId;
    api("POST", "/api/session/end", { sessionId: endSid }).then(function () {
      onEnded("课堂已结束");
      openSettle(endSid);           // 课程结束后自动结算
    }).catch(function (err) { toast((err && err.message) || "结束失败", 3500); });
  }

  /* ---------------- 置顶提问 + 综合结算（v1.11） ---------------- */
  function openBonusModal() {
    if (!S.sessionId) return;
    $("bonusQ").value = ""; $("bonusA").value = "";
    $("bonusTh").value = "90"; $("bonusQuota").value = "10"; $("bonusPoints").value = "1";
    $("bonusModal").hidden = false;
    setTimeout(function () { try { $("bonusQ").focus(); } catch (e) {} }, 30);
  }
  function onBonusSubmit(e) {
    e.preventDefault();
    if (!S.sessionId) return;
    var q = $("bonusQ").value.trim(), a = $("bonusA").value.trim();
    if (!q) { toast("请输入置顶提问", 2500); $("bonusQ").focus(); return; }
    if (!a) { toast("请设置标准答案", 2500); $("bonusA").focus(); return; }
    var th = Math.max(50, Math.min(100, parseInt($("bonusTh").value, 10) || 90)) / 100;
    var quota = Math.max(1, Math.min(50, parseInt($("bonusQuota").value, 10) || 10));
    var pts = Math.max(0.5, Math.min(10, parseFloat($("bonusPoints").value) || 1));
    $("btnBonusSave").disabled = true;
    api("POST", "/api/bonus", { sessionId: S.sessionId, question: q, answer: a, threshold: th, quota: quota, points: pts }).then(function () {
      $("btnBonusSave").disabled = false;
      $("bonusModal").hidden = true;
      toast("已置顶提问：前 " + quota + " 名回答接近答案（≥" + Math.round(th * 100) + "%）各 +" + pts + " 分", 3800);
      refreshState();
    }).catch(function (err) {
      $("btnBonusSave").disabled = false;
      toast((err && err.message) || "发布失败", 3200);
    });
  }
  function onBonusPinsClick(e) {
    var b = e.target.closest ? e.target.closest("[data-close-bonus]") : null;
    if (!b) return;
    var id = parseInt(b.getAttribute("data-close-bonus"), 10);
    if (!window.confirm("撤下这条置顶提问？已经记录的加分保留。")) return;
    api("POST", "/api/bonus/close", { sessionId: S.sessionId, id: id }).then(function () {
      toast("已撤下置顶提问");
      refreshState();
    }).catch(function (err) { toast((err && err.message) || "操作失败", 3000); });
  }
  function fmtSecs(sec) {
    sec = Math.round(sec || 0);
    if (sec < 60) return sec + " 秒";
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + " 分" + (r ? " " + r + " 秒" : "");
  }
  function openSettle(sid) {
    sid = sid || S.sessionId;
    if (!sid) return;
    $("settleModal").hidden = false;
    $("settleBody").innerHTML = '<div class="hint">加载结算中…</div>';
    api("GET", "/api/bonus/settlement?sessionId=" + encodeURIComponent(sid)).then(function (d) {
      S.settlement = d;
      renderSettle(d);
    }).catch(function (err) {
      $("settleBody").innerHTML = '<div class="hint">' + esc((err && err.message) || "加载失败") + "</div>";
    });
  }
  function renderSettle(d) {
    var rules = d.rules || {};
    var html = '<div class="settle-rules"><b>计分规则</b>' +
      "<span>随堂题：" + esc(rules.question || "") + "</span>" +
      "<span>弹幕置顶：" + esc(rules.bonus || "") + "</span>" +
      "<span>在线：" + esc(rules.online || "") + "</span>" +
      "<span>本场：随堂题 " + (d.questionTotal || 0) + " 道 · 置顶提问 " + (d.bonusCount || 0) + " 条 · 弹幕加分 " + (d.awardCount || 0) + " 次</span></div>";
    if (!d.students || !d.students.length) {
      html += '<div class="empty small">还没有学生加入或作答</div>';
    } else {
      html += '<div class="settle-table-wrap"><table class="settle-table"><thead><tr>' +
        "<th>#</th><th>学号</th><th>姓名</th><th>答题分</th><th>弹幕加分</th><th>在线分</th><th>总分</th></tr></thead><tbody>" +
        d.students.map(function (st, i) {
          return "<tr><td>" + (i + 1) + "</td><td>" + esc(st.studentId || "") + "</td><td>" + esc(st.name || "") + "</td>" +
            '<td title="答对 ' + st.correctCount + " / " + st.questionTotal + ' 题">' + st.correctCount + "/" + st.questionTotal + "（+" + st.questionPoints + "）</td>" +
            "<td>+" + st.bonusPoints + (st.bonusHits ? "（" + st.bonusHits + " 次）" : "") + "</td>" +
            '<td title="在线 ' + fmtSecs(st.onlineSeconds) + '">+' + st.onlinePoints + "（" + fmtSecs(st.onlineSeconds) + "）</td>" +
            "<td><b>" + st.total + "</b></td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if (d.questions && d.questions.length) {
      html += '<div class="settle-bonus"><b>弹幕置顶提问</b>' + d.questions.map(function (b) {
        return '<div class="settle-bq"><b>' + esc(b.question) + '</b> <span class="hint">答案：' + esc(b.answer) + " · ≥" + Math.round(b.threshold * 100) + "% · +" + b.points + " 分 · 已命中 " + b.awarded + "/" + b.quota + "</span>" +
          (b.awards && b.awards.length ? '<div class="hint">' + b.awards.map(function (a) {
            return "#" + a.rank + " " + esc(a.name) + "（" + esc(a.text) + "，" + Math.round(a.similarity * 100) + "%）";
          }).join("；") + "</div>" : "") + "</div>";
      }).join("") + "</div>";
    }
    html += '<div class="hint" style="margin-top:8px">说明：弹幕加分只记给前 N 名且相似度达到阈值的学生（同一学生同一题只加一次）；在线分只是「参与门槛」，不与答对等权。</div>';
    $("settleBody").innerHTML = html;
  }
  function csvCell(v) {
    v = String(v == null ? "" : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function exportSettleCsv() {
    var d = S.settlement;
    if (!d || !d.students) { toast("请先打开结算面板", 2500); return; }
    var rows = [["排名", "学号", "姓名", "答题分", "答对题数", "随堂题总数", "弹幕加分", "弹幕命中次数", "在线秒数", "在线分", "总分"]];
    d.students.forEach(function (st, i) {
      rows.push([i + 1, st.studentId, st.name, st.questionPoints, st.correctCount, st.questionTotal, st.bonusPoints, st.bonusHits, st.onlineSeconds, st.onlinePoints, st.total]);
    });
    var csv = "\uFEFF" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var day = new Date();
    function p2(n) { return (n < 10 ? "0" : "") + n; }
    a.href = url;
    a.download = "bonus-" + (d.room || S.room || "ISAD") + "-" + day.getFullYear() + "-" + p2(day.getMonth() + 1) + "-" + p2(day.getDate()) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast("已导出结算 CSV");
  }

  function onArchive() {
    if (!S.sessionId) return;
    fetch("/api/archive?sessionId=" + encodeURIComponent(S.sessionId), { cache: "no-store" }).then(function (r) {
      if (!r.ok) {
        return r.json().then(function (d) { throw new Error((d.error && d.error.message) || "导出失败"); });
      }
      var cd = r.headers.get("Content-Disposition") || "";
      var m = /filename="?([^";]+)"?/.exec(cd);
      return r.blob().then(function (blob) { return { blob: blob, name: m ? m[1] : "classroom-data.zip" }; });
    }).then(function (res) {
      var url = URL.createObjectURL(res.blob);
      var a = document.createElement("a");
      a.href = url; a.download = res.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      toast("已导出归档：" + res.name);
    }).catch(function (err) {
      toast((err && err.message) || "导出失败", 3500);
    });
  }

  /* ---------------- 题目配图：读取 → 压缩（≤1200px、≤1.2MB）→ data URL ---------------- */
  var IMG_MAX_SIDE = 1200;
  var IMG_MAX_CHARS = 1500000;   // base64 字符上限（约 1.1 MB 二进制）
  function fileToImageDataUrl(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error("未选择图片"));
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type || "")) return reject(new Error("只支持 PNG / JPG / WebP / GIF 图片"));
      if (file.size > 8 * 1024 * 1024) return reject(new Error("图片过大（请选 ≤ 8 MB 的图片）"));
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("读取图片失败")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("图片无法解析，请换一张")); };
        img.onload = function () {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) return reject(new Error("图片尺寸无效"));
          function draw(scale) {
            var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement("canvas");
            canvas.width = cw; canvas.height = ch;
            var ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);
            return canvas;
          }
          var canvas = draw(Math.min(1, IMG_MAX_SIDE / Math.max(w, h)));
          var q = 0.86;
          var out = canvas.toDataURL("image/jpeg", q);
          while (out.length > IMG_MAX_CHARS && q > 0.46) {
            q -= 0.12;
            out = canvas.toDataURL("image/jpeg", q);
          }
          if (out.length > IMG_MAX_CHARS) {
            canvas = draw(Math.min(1, IMG_MAX_SIDE / Math.max(w, h)) * 0.7);
            out = canvas.toDataURL("image/jpeg", 0.7);
          }
          if (out.length > IMG_MAX_CHARS) return reject(new Error("图片压缩后仍过大，请换小一点的图片"));
          resolve(out);
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }
  function clearImage() {
    S.pendingImage = "";
    $("inImage").value = "";
    $("imgPreview").hidden = true;
    $("imgPreviewEl").removeAttribute("src");
    $("imgNote").textContent = "";
  }
  function onImagePick(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    $("imgNote").textContent = "正在压缩…";
    fileToImageDataUrl(f).then(function (url) {
      S.pendingImage = url;
      $("imgPreviewEl").src = url;
      $("imgPreview").hidden = false;
      $("imgNote").textContent = "已就绪：约 " + Math.max(1, Math.round(url.length * 0.75 / 1024)) + " KB（已压缩，可发布）";
    }).catch(function (err) {
      clearImage();
      $("imgNote").textContent = (err && err.message) || "图片处理失败";
    });
  }

  function onPublish(e) {
    e.preventDefault();
    if (!S.sessionId) return;
    var stem = $("inStem").value.trim();
    var image = S.pendingImage || "";
    var opts = $("inOpts").value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var ans = parseInt($("inAns").value, 10);
    if (!isFinite(ans)) ans = 0;
    if (!stem && !image) { toast("请输入题干或选择一张图片"); $("inStem").focus(); return; }
    if (opts.length < 2) { toast("至少填写两个选项"); $("inOpts").focus(); return; }
    if (opts.length > 6) { toast("最多 6 个选项"); return; }
    if (ans >= opts.length) { toast("正确答案超出选项范围，请调整"); return; }
    $("btnPublish").disabled = true;
    api("POST", "/api/questions", { sessionId: S.sessionId, stem: stem, options: opts, answerIndex: ans, image: image }).then(function () {
      $("inStem").value = "";
      $("inOpts").value = "";
      clearImage();
      toast(image ? "图片题目已发布，学生端将自动切到新题" : "题目已发布，学生端将自动切到新题");
      refreshState();
      $("btnPublish").disabled = false;
    }).catch(function (err) {
      toast((err && err.message) || "发布失败", 3500);
      $("btnPublish").disabled = false;
    });
  }

  function onRevealChange() {
    if (!S.sessionId) return;
    api("POST", "/api/session/settings", { sessionId: S.sessionId, reveal: $("revealChk").checked }).then(function () {
      toast($("revealChk").checked ? "学生答完将显示对错" : "学生答完不显示对错");
    }).catch(function (err) {
      toast((err && err.message) || "设置失败", 3000);
      $("revealChk").checked = !$("revealChk").checked;
    });
  }

  function onDmListClick(e) {
    var b = e.target.closest ? e.target.closest("[data-toggle-dm]") : null;
    if (!b) return;
    var id = parseInt(b.getAttribute("data-toggle-dm"), 10);
    var visible = b.getAttribute("data-visible") === "1";
    api("POST", "/api/danmaku/hide", { sessionId: S.sessionId, id: id, visible: !visible }).then(function () {
      refreshState();
    }).catch(function (err) { toast((err && err.message) || "操作失败", 3000); });
  }

  function onStuListClick(e) {
    var b = e.target.closest ? e.target.closest("[data-reset-stu]") : null;
    if (!b) return;
    var sid = b.getAttribute("data-reset-stu");
    var who = b.closest ? b.closest(".stu-row") : null;
    var label = who && who.querySelector(".who b") ? who.querySelector(".who b").textContent + "（" + String(sid).slice(-4) + "）" : maskSid(sid);
    if (!window.confirm("清空 " + label + " 的作答，允许其重新作答？")) return;
    api("POST", "/api/participants/reset", { sessionId: S.sessionId, studentId: sid }).then(function () {
      toast("已清空该学号的作答");
      refreshState();
    }).catch(function (err) { toast((err && err.message) || "操作失败", 3000); });
  }

  function parseCSVLine(line, sep) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === sep && !inQ) {
        out.push(cur); cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }
  function cellStr(v) {
    if (v == null) return "";
    if (typeof v === "number") return isFinite(v) ? String(Math.round(v)) : "";
    return String(v).trim();
  }
  /* 从二维表（Excel 行 / CSV 行）识别学生：优先按表头「学号 / 姓名」列，缺表头则自动找 8–12 位数字列与其右侧非数字列 */
  function studentsFromRows(rows) {
    rows = (rows || []).map(function (r) { return (Array.isArray(r) ? r : [r]).map(cellStr); })
      .filter(function (r) { return r.some(function (c) { return c !== ""; }); });
    if (!rows.length) return [];
    var hdr = -1, iSid = -1, iName = -1;
    for (var h = 0; h < Math.min(rows.length, 8); h++) {
      var a = -1, b = -1;
      rows[h].forEach(function (c, i) {
        if (a < 0 && /学\s*号|student[\s_]*id/i.test(c)) a = i;
        if (b < 0 && /姓\s*名|name/i.test(c)) b = i;
      });
      if (a >= 0 || b >= 0) { hdr = h; iSid = a; iName = b; break; }
    }
    var start = hdr >= 0 ? hdr + 1 : 0;
    if (iSid < 0) {
      for (var r1 = start; r1 < Math.min(rows.length, start + 8) && iSid < 0; r1++) {
        for (var c1 = 0; c1 < rows[r1].length; c1++) {
          if (/^\d{8,12}$/.test(rows[r1][c1])) { iSid = c1; break; }
        }
      }
    }
    if (iSid < 0) return [];
    if (iName < 0) {
      for (var r3 = start; r3 < rows.length && iName < 0; r3++) {
        for (var c3 = iSid + 1; c3 < rows[r3].length; c3++) {
          var t3 = rows[r3][c3];
          if (t3 && !/^\d{8,12}$/.test(t3) && !/^[\d.\-]+$/.test(t3)) { iName = c3; break; }
        }
        if (iName < 0) {
          for (var c4 = iSid - 1; c4 >= 0; c4--) {
            var t4 = rows[r3][c4];
            if (t4 && !/^\d{8,12}$/.test(t4) && !/^[\d.\-]+$/.test(t4)) { iName = c4; break; }
          }
        }
      }
      if (iName < 0) iName = iSid === 0 ? 1 : 0;
    }
    var out = [];
    for (var r = start; r < rows.length; r++) {
      var cells = rows[r];
      var sid = String(cells[iSid] || "").replace(/\.0+$/, "").replace(/\s+/g, "");
      var nm = String(cells[iName] || "").replace(/\s+/g, "");
      if (/^\d{8,12}$/.test(sid) && nm && !/学\s*号|姓\s*名/.test(nm)) out.push({ studentId: sid, name: nm });
    }
    return out;
  }
  function parseRoster(text, filename) {
    text = String(text || "").replace(/^\uFEFF/, "");
    var students = [];
    try {
      var data = JSON.parse(text);
      var arr = data && (data.学生 || data.students || (Array.isArray(data) ? data : null));
      if (arr && arr.length) {
        students = arr.map(function (it) {
          it = it || {};
          return {
            studentId: String(it.学号 || it.studentId || it.student_id || it.id || "").replace(/\s+/g, ""),
            name: String(it.姓名 || it.name || it.displayName || "").trim()
          };
        }).filter(function (x) { return /^\d{8,12}$/.test(x.studentId) && x.name; });
        if (students.length) return students;
      }
    } catch (e) { /* 不是 JSON，按表格处理 */ }
    var lines = text.split(/\r?\n/).filter(function (s) { return s.trim() !== ""; });
    if (!lines.length) return [];
    var sep = lines[0].indexOf("\t") > -1 ? "\t" : (lines[0].indexOf(",") > -1 ? "," : (lines[0].indexOf(";") > -1 ? ";" : ","));
    var rows = lines.map(function (ln) { return parseCSVLine(ln, sep); });
    return studentsFromRows(rows);
  }
  function decodeUploadedText(buf) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) {}
    try { return new TextDecoder("gbk").decode(buf); } catch (e) {}
    return new TextDecoder("utf-8").decode(buf);
  }
  function onRosterFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var isXls = /\.(xlsx|xls)$/i.test(f.name || "");
    var reader = new FileReader();
    reader.onerror = function () { toast("读取名单文件失败", 3200); };
    reader.onload = function () {
      var students = [];
      try {
        var bytes = new Uint8Array(reader.result);
        var head2 = bytes.length >= 2 ? String.fromCharCode(bytes[0], bytes[1]) : "";
        if (isXls || head2 === "PK") {
          if (!window.XLSX) { toast("Excel 解析库未加载，请改用 CSV / JSON", 3600); return; }
          var wb = window.XLSX.read(bytes, { type: "array" });
          var ws = wb.Sheets[wb.SheetNames[0]];
          var rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
          students = studentsFromRows(rows);
        } else {
          students = parseRoster(decodeUploadedText(bytes.buffer || bytes), f.name);
        }
      } catch (err) {
        toast("名单解析失败：" + ((err && err.message) || "格式不支持"), 3800);
        return;
      }
      if (!students.length) {
        toast("没解析到学生：需要包含「学号」「姓名」两列（支持 Excel .xlsx/.xls、CSV、选课名单.json；CSV 支持 UTF-8/GBK）", 4400);
        return;
      }
      api("POST", "/api/roster", { students: students, replace: true }).then(function (res) {
        $("rosterMsg").textContent = "已载入名单 " + res.loaded + " 人；未在名单中的学号无法加入。";
        toast("已导入名单 " + res.loaded + " 人");
        refreshState();
      }).catch(function (err) { toast((err && err.message) || "导入失败", 3500); });
    };
    reader.readAsArrayBuffer(f);
    e.target.value = "";
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    $("roomInput").value = localStorage.getItem("cf_qr_room") || "ISAD";
    $("btnStart").addEventListener("click", onStart);
    $("btnRotate").addEventListener("click", onRotate);
    $("btnArchive").addEventListener("click", onArchive);
    $("btnEnd").addEventListener("click", onEnd);
    $("btnHideJoin").addEventListener("click", function () { setJoinOpen(false); });
    $("btnDmPause").addEventListener("click", function () {
      DME.paused = !DME.paused;
      this.textContent = DME.paused ? "继续" : "暂停";
      $("dmWall").classList.toggle("paused", DME.paused);
      if (!DME.paused) dmStart();
    });
    $("btnShowJoin").addEventListener("click", function () { setJoinOpen(true); });
    $("pubForm").addEventListener("submit", onPublish);
    $("inImage").addEventListener("change", onImagePick);
    $("btnClearImage").addEventListener("click", function () { clearImage(); });
    $("revealChk").addEventListener("change", onRevealChange);
    $("dmList").addEventListener("click", onDmListClick);
    $("stuList").addEventListener("click", onStuListClick);
    $("rosterFile").addEventListener("change", onRosterFile);
    $("btnSettle").addEventListener("click", function () { openSettle(); });
    $("btnBonusNew").addEventListener("click", openBonusModal);
    $("bonusForm").addEventListener("submit", onBonusSubmit);
    $("bonusPins").addEventListener("click", onBonusPinsClick);
    $("btnSettleCsv").addEventListener("click", exportSettleCsv);
    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", function () {
        var t = $(b.getAttribute("data-close"));
        if (t) t.hidden = true;
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".st-overlay"), function (ov) {
      ov.addEventListener("click", function (e) { if (e.target === ov) ov.hidden = true; });
    });
    $("ipSelect").addEventListener("change", function (e) {
      S.ip = e.target.value;
      try { localStorage.setItem(LS_IP, S.ip); } catch (err) {}
      if (S.code) renderCodeAndQR();
    });

    loadHealth();
    setInterval(loadHealth, 8000);

    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS) || "null"); } catch (e) {}
    if (saved && saved.sessionId) {
      S.sessionId = saved.sessionId;
      S.code = saved.code;
      S.room = saved.room || "ISAD";
      api("GET", "/api/session/state?sessionId=" + encodeURIComponent(S.sessionId)).then(function (st) {
        if (st.session && st.session.live) {
          applySession(st);
        } else {
          clearSaved();
          showStart("上一节课已结束，可点「开始上课」重新开课。");
        }
      }).catch(function () {
        clearSaved();
        showStart("");
      });
    } else {
      showStart("");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
