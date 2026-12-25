/* ===========================================================
   ClassFlow · 《信息系统分析与设计》课堂悬浮条
   功能：名单导入 / 考勤状态标记 / 选课名单.json 生成 · 弹幕 · 练习入口
   依赖：无（原生 JS）；样式见 style.css 末尾 ClassFlow 段
   =========================================================== */
(function(){
  "use strict";

  var STORE_KEY  = "isad_classflow_roster_v1";
  var SESSION_KEY = "isad_classflow_prompted_v1";
  var ROSTER_URL = "../%E9%80%89%E8%AF%BE%E5%90%8D%E5%8D%95.json";
  var REPO_FILE = "选课名单.json";
  var XLSX_LIB = "../vendor/xlsx.full.min.js";
  var DB_NAME = "isad-classflow";
  var GH_API = "https://api.github.com/repos/DSDH-Python/ISAD";
  var GH_BRANCH = "main";
  var GH_TOKEN_KEY = "isad_classflow_github_token_v1";
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};

  var state = {
    roster: {课程:"信息系统分析与设计", 更新时间:"", 学生:[]},
    modal: null,
    lastFocus: null,
    toastTimer: null,
    rosterView: {filter:"全部", keyword:""},
    xlsxPromise: null,
    githubToken: "",
    live: {dmStop:null, qStop:null, lastDm:0, lastQ:0, currentQ:0, dmList:[], myAnswers:{}, fail:0, degraded:false, visBound:false, retry:null},
    dmFilter: "全部",
    stage: null
  };

  function cloud(){ return window.ClassFlowCloud || null; }

  /* ---------------- 通用工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function byId(id){ return document.getElementById(id); }
  function baseHref(){
    try { return decodeURIComponent(location.pathname).indexOf("html教材") > -1 ? "" : "../html教材/"; }
    catch(e){ return ""; }
  }
  function isHomepage(){
    return /index\.html$/.test(location.pathname) && decodeURIComponentSafe(location.pathname).indexOf("html教材") > -1;
  }
  function decodeURIComponentSafe(s){
    try { return decodeURIComponent(s); } catch(e){ return s; }
  }
  function toast(msg, type){
    var t = byId("cfToast");
    if(!t){
      t = document.createElement("div");
      t.id = "cfToast";
      t.className = "cf-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "cf-toast show" + (type ? " " + type : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function(){ t.className = "cf-toast"; }, 3200);
  }

  /* ---------------- 名单解析 ---------------- */
  function detectDelimiter(line){
    var s = String(line || "");
    var tabs = (s.match(/\t/g) || []).length;
    var commas = (s.match(/,/g) || []).length;
    var cn = (s.match(/，/g) || []).length;
    var semi = (s.match(/;/g) || []).length;
    var best = null, max = 0;
    if(tabs > max){ best = "\t"; max = tabs; }
    if(commas > max){ best = ","; max = commas; }
    if(cn > max){ best = "，"; max = cn; }
    if(semi > max){ best = ";"; max = semi; }
    return best;
  }
  function parseCsvLine(line){
    var out = [], cur = "", quoted = false;
    for(var i = 0; i < line.length; i++){
      var c = line.charAt(i);
      if(c === '"'){
        if(quoted && line.charAt(i + 1) === '"'){ cur += '"'; i++; }
        else quoted = !quoted;
      }else if(c === "," && !quoted){
        out.push(cur.trim()); cur = "";
      }else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function splitLine(line, delim){
    if(delim === null) return line.trim().split(/\s{2,}/).map(trim);
    if(delim === ",") return parseCsvLine(line);
    return line.split(delim).map(trim);
  }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o[keys[i]];
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function normalizeData(data){
    var arr = Array.isArray(data) ? data : ((data && (data.学生 || data.students || data.data)) || []);
    if(!Array.isArray(arr)) return [];
    return arr.map(function(o){
      return {
        序号: pick(o, ["序号", "no", "NO", "index", "order"]),
        学号: pick(o, ["学号", "studentId", "student_id", "sid", "id", "ID"]),
        姓名: pick(o, ["姓名", "name", "Name"]),
        专业: pick(o, ["专业", "major", "Major", "院系"]),
        班级: pick(o, ["班级", "class", "className", "班别", "Class"]),
        状态: pick(o, ["状态", "status", "statusText"]),
        备注: pick(o, ["备注", "note", "remark"])
      };
    });
  }
  function parseRosterText(text){
    var t = String(text || "").trim();
    if(!t) return {header:[], rows:[], hasHeader:false};
    if(t.charAt(0) === "[" || t.charAt(0) === "{"){
      var data;
      try { data = JSON.parse(t); }
      catch(e){ throw new Error("JSON 解析失败：" + e.message); }
      var arr = normalizeData(data);
      if(!arr.length) throw new Error("JSON 中没有读到学生记录");
      var keys = ["序号", "学号", "姓名", "专业", "班级", "状态", "备注"];
      return {
        header: keys,
        rows: arr.map(function(s){ return keys.map(function(k){ return s[k] || ""; }); }),
        hasHeader: true,
        json: true
      };
    }
    var lines = t.split(/\r?\n/).filter(function(l){ return l.trim(); });
    var delim = detectDelimiter(lines[0]);
    var matrix = lines.map(function(l){ return splitLine(l, delim); });
    var width = 0;
    matrix.forEach(function(r){ if(r.length > width) width = r.length; });
    if(width > 12) width = 12;
    matrix.forEach(function(r){ while(r.length < width) r.push(""); });
    var hasHeader = matrix[0].some(function(c){
      return /学号|姓名|专业|班级|序号|student|name|major|class|^id$|^no\.?$/i.test(trim(c));
    });
    var header = hasHeader ? matrix[0].slice(0, width) : [];
    if(!hasHeader){ for(var i = 0; i < width; i++) header.push("第" + (i + 1) + "列"); }
    var rows = hasHeader ? matrix.slice(1) : matrix;
    return {header:header, rows:rows, hasHeader:hasHeader, delimiter:delim};
  }
  function guessMapping(parsed){
    var g = {};
    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      班级: /班级|班别|^class(male)?$/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };
    ["学号", "姓名", "专业", "班级", "状态", "备注", "序号"].forEach(function(k){
      for(var i = 0; i < parsed.header.length; i++){
        if(g[k] === undefined && patterns[k].test(trim(parsed.header[i]))) g[k] = i;
      }
    });
    if(!parsed.hasHeader){
      if(parsed.header.length >= 5){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; g.班级 = 4; }
      else if(parsed.header.length === 4){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; }
      else if(parsed.header.length === 3){ g.学号 = 0; g.姓名 = 1; g.专业 = 2; }
      else if(parsed.header.length === 2){ g.学号 = 0; g.姓名 = 1; }
    }
    return g;
  }

  /* ---------------- 存取与 JSON ---------------- */
  function loadLocal(){
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.学生) ? data : null;
    } catch(e){ return null; }
  }
  function saveLocal(){
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.roster));
      return true;
    } catch(e){
      toast("本机存储不可用，状态可能无法保留", "warn");
      return false;
    }
  }
  function hasRoster(){ return state.roster.学生.length > 0; }
  function rosterJson(){
    return JSON.stringify({
      课程: state.roster.课程 || "信息系统分析与设计",
      更新时间: state.roster.更新时间 || "",
      学生: state.roster.学生.map(function(s){
        return {
          序号: Number(s.序号) || 0,
          学号: String(s.学号 || ""),
          姓名: String(s.姓名 || ""),
          专业: String(s.专业 || ""),
          班级: String(s.班级 || ""),
          状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
          备注: String(s.备注 || "")
        };
      })
    }, null, 2);
  }
  function downloadJson(text){
    try {
      var blob = new Blob([text], {type:"application/json;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "选课名单.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  /* ---- 导出到仓库：绑定目录后可一键写入 ---- */
  function openDb(){
    return new Promise(function(resolve, reject){
      if(!window.indexedDB){ reject(new Error("浏览器不支持目录记忆")); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function(){ req.result.createObjectStore("settings"); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error || new Error("数据库打开失败")); };
    });
  }
  function getRepoHandle(){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("settings", "readonly").objectStore("settings").get("repoDir");
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return null; });
  }
  function setRepoHandle(handle){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(handle, "repoDir");
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function canWrite(handle){
    if(!handle || !handle.queryPermission) return Promise.resolve(false);
    return handle.queryPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function askWrite(handle){
    if(!handle || !handle.requestPermission) return Promise.resolve(false);
    return handle.requestPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function writeToDir(handle, text){
    return handle.getFileHandle(REPO_FILE, {create:true})
      .then(function(fh){ return fh.createWritable(); })
      .then(function(w){ return w.write(text).then(function(){ return w.close(); }); });
  }
  function updateRepoState(){
    var el = byId("cfRepoState");
    if(!el) return;
    if(!window.showDirectoryPicker){ el.textContent = "本地目录：当前浏览器不支持直接写入，可使用下载方式。"; return; }
    getRepoHandle().then(function(h){
      if(!h){ el.textContent = "本地目录：尚未绑定，点「写入本地目录」时选择 ISAD 仓库根目录。"; return; }
      canWrite(h).then(function(ok){
        el.textContent = ok ? "本地目录：已绑定，可一键写入 " + REPO_FILE + "。" : "本地目录：已绑定，写入时会请求重新授权。";
      });
    });
  }
  function saveToRepo(forcePick){
    var text = rosterJson();
    if(!hasRoster()){ openImport(); return; }
    if(!window.showDirectoryPicker){
      downloadJson(text);
      toast("当前浏览器不支持直接写入目录，已下载 " + REPO_FILE);
      return;
    }
    getRepoHandle().then(function(handle){
      if(forcePick || !handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    }).then(function(handle){
      if(!handle) return;
      return writeToDir(handle, text).then(function(){
        toast("已写入仓库目录：" + REPO_FILE);
        updateRepoState();
      });
    }).catch(function(e){
      if(e && e.name === "AbortError"){ toast("已取消导出", "warn"); return; }
      downloadJson(text);
      toast("直接写入失败，已改为下载 JSON", "warn");
    });
  }
  function loadXlsxLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(state.xlsxPromise) return state.xlsxPromise;
    state.xlsxPromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = XLSX_LIB;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error("解析库未就绪")); };
      s.onerror = function(){ state.xlsxPromise = null; reject(new Error("解析库加载失败")); };
      document.head.appendChild(s);
    });
    return state.xlsxPromise;
  }
  function loadFromRepo(silent){
    return fetch(ROSTER_URL + "?t=" + Date.now(), {cache:"no-store"})
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(data){
        var arr = normalizeData(data);
        if(!arr.length) throw new Error("仓库名单为空");
        state.roster.学生 = arr.map(function(s, i){
          return {
            序号: s.序号 || (i + 1),
            学号: trim(s.学号),
            姓名: trim(s.姓名),
            专业: trim(s.专业),
            班级: trim(s.班级),
            状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
            备注: trim(s.备注)
          };
        });
        state.roster.更新时间 = (data && data.更新时间) || new Date().toLocaleString("zh-CN");
        saveLocal();
        refreshRosterRows();
        if(!silent) toast("已从仓库载入 " + arr.length + " 人");
        return arr.length;
      })
      .catch(function(e){
        if(!silent) toast("读取仓库名单失败：" + e.message, "warn");
        throw e;
      });
  }

  /* ---------------- 上传到线上仓库（GitHub Contents API） ---------------- */
  function toBase64(str){
    if(window.TextEncoder){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function ghPath(){ return encodeURIComponent(REPO_FILE); }
  function getOnlineSha(token){
    return fetch(GH_API + "/contents/" + ghPath() + "?ref=" + GH_BRANCH, {headers:ghHeaders(token)})
      .then(function(r){
        if(r.status === 200) return r.json().then(function(j){ return j.sha || null; });
        if(r.status === 404) return null;
        if(r.status === 401) throw new Error("令牌无效或已过期");
        if(r.status === 403) throw new Error("没有访问权限或请求过于频繁");
        throw new Error("HTTP " + r.status);
      });
  }
  function putOnline(token, text, sha){
    var payload = {message:"ClassFlow: 更新选课名单", content:toBase64(text), branch:GH_BRANCH};
    if(sha) payload.sha = sha;
    return fetch(GH_API + "/contents/" + ghPath(), {
      method:"PUT", headers:ghHeaders(token), body:JSON.stringify(payload)
    }).then(function(r){
      return r.json().then(function(j){
        var failed = (typeof r.status === "number") ? (r.status >= 400) : !r.ok;
        if(failed) throw new Error(j.message || ("HTTP " + (r.status || "")));
        return j;
      });
    });
  }
  function getToken(){
    if(state.githubToken) return state.githubToken;
    try { return sessionStorage.getItem(GH_TOKEN_KEY) || ""; } catch(e){ return ""; }
  }
  function openUploadModal(){
    var token = getToken();
    var body =
      '<p class="cf-sub">将当前名单直接提交到线上仓库 <code>DSDH-Python/ISAD</code> → <code>' + REPO_FILE + '</code>（<code>' + GH_BRANCH + '</code> 分支）。</p>' +
      '<label class="cf-field"><span>GitHub Personal Access Token</span>' +
        '<input type="password" id="cfToken" autocomplete="off" spellcheck="false" placeholder="ghp_… 或 github_pat_…" value="' + esc(token) + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfRememberToken"' + (token ? " checked" : "") + '> 本次会话记住令牌（只存于浏览器会话，不写入本地文件）</label>' +
      '<p class="cf-sub">令牌需对该仓库有 Contents 写权限：经典 token 勾选 <code>repo</code>；fine-grained token 授予该仓库 <code>Contents: write</code>。' +
        '<a href="https://github.com/settings/tokens/new?scopes=repo&description=ISAD%20ClassFlow" target="_blank" rel="noopener noreferrer">创建令牌 →</a></p>' +
      '<p class="cf-sub" id="cfUploadStatus">令牌只用于调用 GitHub API，不会随名单内容上传。</p>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doUpload">上传并提交</button>';
    openModal("上传到线上仓库", body, foot);
  }
  function performUpload(){
    var input = byId("cfToken");
    var token = input ? input.value.trim() : "";
    if(!token){ toast("请输入 GitHub 令牌", "warn"); return; }
    state.githubToken = token;
    try {
      if(byId("cfRememberToken").checked) sessionStorage.setItem(GH_TOKEN_KEY, token);
      else sessionStorage.removeItem(GH_TOKEN_KEY);
    } catch(e){}
    var status = byId("cfUploadStatus");
    status.textContent = "正在检查线上文件…";
    var text = rosterJson();
    getOnlineSha(token).then(function(sha){
      status.textContent = "正在提交到 GitHub…";
      return putOnline(token, text, sha);
    }).then(function(res){
      var url = res.html_url || ("https://github.com/DSDH-Python/ISAD/blob/" + GH_BRANCH + "/" + ghPath());
      status.innerHTML = '✓ 已上传并提交 · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看线上文件 →</a>';
      status.className = "cf-sub cf-ok-inline";
      toast("已上传到线上仓库");
    }).catch(function(e){
      var msg = (e && e.message) || "未知错误";
      if(msg.indexOf("fetch") > -1 || msg.indexOf("Failed") > -1) msg = "网络请求失败，请检查网络后重试";
      status.textContent = "上传失败：" + msg;
      status.className = "cf-sub";
      toast("上传失败：" + msg, "warn");
    });
  }

  /* ---------------- 悬浮条 ---------------- */
  function initDock(){
    if(byId("cfDock")) return;
    var dock = document.createElement("aside");
    dock.id = "cfDock";
    dock.className = "cf-dock";
    dock.setAttribute("aria-label", "ClassFlow 课堂工具");
    dock.innerHTML =
      '<div class="cf-tools" id="cfTools" hidden>' +
        '<button type="button" class="cf-tool" data-cf="roster"><span class="cf-ico">名</span><span>名单</span></button>' +
        '<button type="button" class="cf-tool" data-cf="class"><span class="cf-ico">堂</span><span>课堂</span></button>' +
        '<button type="button" class="cf-tool" data-cf="live"><span class="cf-ico">互</span><span>互动</span></button>' +
        '<button type="button" class="cf-tool" data-cf="practice"><span class="cf-ico">练</span><span>练习</span></button>' +
        '<button type="button" class="cf-tool" data-cf="export" title="上传到线上仓库（GitHub）"><span class="cf-ico">云</span><span>上传</span></button>' +
      '</div>' +
      '<button type="button" class="cf-toggle" id="cfToggle" aria-expanded="false" aria-controls="cfTools" aria-label="展开 ClassFlow 课堂工具">' +
        '<span class="cf-mark">CF</span><span class="cf-name">ClassFlow</span><span class="cf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    document.body.appendChild(dock);

    byId("cfToggle").addEventListener("click", function(){
      var tools = byId("cfTools");
      var open = tools.hidden;
      tools.hidden = !open;
      dock.classList.toggle("open", open);
      this.setAttribute("aria-expanded", String(open));
      this.setAttribute("aria-label", (open ? "收起" : "展开") + " ClassFlow 课堂工具");
      if(open && !hasRoster() && isHomepage()){
        var prompted = false;
        try { prompted = sessionStorage.getItem(SESSION_KEY) === "1"; } catch(e){}
        if(!prompted){
          try { sessionStorage.setItem(SESSION_KEY, "1"); } catch(e){}
          openImport();
        }
      }
    });

    dock.addEventListener("click", function(e){
      var btn = e.target.closest ? e.target.closest(".cf-tool") : null;
      if(!btn) return;
      var action = btn.getAttribute("data-cf");
      if(action === "roster"){ hasRoster() ? openRoster() : openImport(); }
      else if(action === "class") openClassHome();
      else if(action === "live"){
        var id0 = liveIdentity();
        if(!id0){ openLiveEntry(); toast("请先登录课堂，再进入互动", "warn"); }
        else if(id0.role === "teacher") openDanmakuStage();
        else openStudentPanel(id0);
      }
      else if(action === "practice") openPractice();
      else if(action === "export") openUploadModal();
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function ensureModal(){
    if(state.modal) return state.modal;
    var m = document.createElement("div");
    m.className = "cf-modal";
    m.id = "cfModal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cfModalTitle");
    m.innerHTML =
      '<div class="cf-modal-card">' +
        '<header class="cf-modal-head"><h3 class="cf-modal-title" id="cfModalTitle"></h3>' +
        '<button type="button" class="cf-modal-close" data-cf-modal="close" aria-label="关闭弹窗">×</button></header>' +
        '<div class="cf-modal-body"></div><footer class="cf-modal-foot"></footer>' +
      '</div>';
    document.body.appendChild(m);
    state.modal = m;
    m.addEventListener("click", function(e){
      if(e.target === m) closeModal();
    });
    m.querySelector(".cf-modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", function(e){
      if(!state.modal || state.modal.hidden) return;
      if(e.key === "Escape"){ closeModal(); return; }
      if(e.key !== "Tab") return;
      var f = state.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      if(!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    return m;
  }
  function wireFoot(){
    var foot = state.modal.querySelector(".cf-modal-foot");
    function handle(e){
      var cc = e.target.closest ? e.target.closest("[data-clue-clear]") : null;
      if(cc){ clearClue(cc.getAttribute("data-clue-clear")); return; }
      var b = e.target.closest ? e.target.closest("[data-cf-modal]") : null;
      if(!b) return;
      var a = b.getAttribute("data-cf-modal");
      if(a === "close") closeModal();
      else if(a === "liveEnter") enterLive();
      else if(a === "liveSwitch"){ cloud().clearIdentity(); stopLiveSync(); closeModal(); openLiveEntry(); }
      else if(a === "livePublish"){
        var stem = byId("cfQStem"), opts = byId("cfQOpts"), ans = byId("cfQAnswer");
        if(!stem || !stem.value.trim()){ toast("请输入题干", "warn"); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项", "warn"); return; }
        cloud().publishQuestion({stem:stem.value, options:list, answer_index:ans.value}).then(function(){
          toast("题目已发布给学生端"); stem.value = ""; opts.value = ""; refreshTeacherList();
        }).catch(function(err){ toast(err.message, "warn"); });
      }
      else if(a === "liveSend") sendLive();
      else if(a === "liveBack") openTeacherPanel(liveIdentity());
      else if(a === "stage") openDanmakuStage();
      else if(a === "classStage") openDanmakuStage();
      else if(a === "classAnswer"){ closeModal(); var sidAns = liveIdentity(); if(sidAns) openStudentPanel(sidAns); }
      else if(a === "classDesk") openTeacherPanel(liveIdentity());
      else if(a === "logout"){ cloud().clearIdentity(); stopLiveSync(); closeModal(); toast("已退出课堂"); }
      else if(a === "demoSeed"){
        if(cloud() && cloud().__loadDemo){
          cloud().__loadDemo();
          state.live.lastQ = 0; state.live.lastDm = 0; state.live.currentQ = 0;
          refreshTeacherList();
          toast("已载入演示题库（5 题 + 20 条作答 + 2 条弹幕，仅本机 mock）");
        }
      }
      else if(a === "demoReset"){
        if(cloud() && cloud().__reset){
          cloud().__reset();
          state.roster = {课程:"信息系统分析与设计", 更新时间:"", 学生:[]};
          state.live.lastQ = 0; state.live.lastDm = 0; state.live.currentQ = 0;
          try {
            for(var ii = localStorage.length - 1; ii >= 0; ii--){
              var kk = localStorage.key(ii);
              if(kk && (kk.indexOf("cf_") === 0 || kk.indexOf("isad_classflow_") === 0)) localStorage.removeItem(kk);
            }
          } catch(e){}
          refreshTeacherList();
          toast("已清空本场演示数据（题目 / 选项 / 作答 / 弹幕 / 名单）");
        }
      }
      else if(a === "statsCsv") exportStatsCsv();
      else if(a === "archive") exportSession();
      else if(a === "save") openUploadModal();
      else if(a === "doUpload") performUpload();
      else if(a === "localSave") saveToRepo();
      else if(a === "download"){ downloadJson(rosterJson()); toast("已下载 选课名单.json"); }
      else if(a === "roster") openRoster();
      else if(a === "import") openImport();
      else if(a === "reload") loadFromRepo(false).catch(function(){});
      else if(a === "rebind") saveToRepo(true);  /* 本地目录备用路径 */
      else if(a === "clear"){
        if(confirm("确定清空本机名单吗？仓库中的 JSON 文件不会被删除。")){
          state.roster.学生 = [];
          state.roster.更新时间 = "";
          saveLocal();
          closeModal();
          toast("名单已清空");
        }
      }
    }
    foot.onclick = handle;
    var mb = state.modal.querySelector(".cf-modal-body");
    if(mb) mb.addEventListener("click", handle);
  }
  function openModal(title, bodyHtml, footHtml){
    var m = ensureModal();
    state.lastFocus = document.activeElement;
    m.querySelector(".cf-modal-title").textContent = title;
    var oldBody = m.querySelector(".cf-modal-body");
    var freshBody = oldBody.cloneNode(false);
    oldBody.parentNode.replaceChild(freshBody, oldBody);
    freshBody.innerHTML = bodyHtml;
    m.querySelector(".cf-modal-foot").innerHTML = footHtml || "";
    m.hidden = false;
    document.body.classList.add("cf-lock");
    wireFoot();
    var f = m.querySelector(".cf-modal-body button, .cf-modal-body input, .cf-modal-body textarea, .cf-modal-body select");
    if(f) f.focus();
    return m;
  }
  function closeModal(){
    if(!state.modal || state.modal.hidden) return;
    state.modal.hidden = true;
    document.body.classList.remove("cf-lock");
    if(state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* ---------------- 导入名单 ---------------- */
  function openImport(){
    var body =
      '<p class="cf-sub">支持 Excel 复制粘贴（制表符分隔）、<b>.xls / .xlsx</b> 工作簿、CSV / TSV / TXT / JSON 文件；首行可以是表头。导入后生成 <code>选课名单.json</code>。</p>' +
      '<label class="cf-field"><span>粘贴名单</span><textarea id="cfInput" rows="8" spellcheck="false" placeholder="序号,学号,姓名,专业,班级&#10;1,2503408001,张三,信息资源管理,信息2401&#10;2,2503408002,李四,图书馆学,档案2401"></textarea></label>' +
      '<label class="cf-field"><span>或选择文件（.xls / .xlsx / .csv / .tsv / .txt / .json）</span><input type="file" id="cfFile" accept=".xls,.xlsx,.csv,.tsv,.txt,.json,text/csv,application/json,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>' +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<div id="cfPreview" class="cf-preview" hidden></div>';
    var foot =
      '<label class="cf-check"><input type="radio" name="cfMode" value="replace" checked> 替换现有名单</label>' +
      '<label class="cf-check"><input type="radio" name="cfMode" value="append"' + (hasRoster() ? "" : " disabled") + '> 追加到现有名单</label>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" id="cfParse">解析并预览</button>';
    var m = openModal("导入选课名单", body, foot);
    updateRepoState();

    byId("cfFile").addEventListener("change", function(e){
      var file = e.target.files && e.target.files[0];
      if(!file) return;
      var name = file.name.toLowerCase();
      var reader = new FileReader();
      if(/\.(xls|xlsx)$/.test(name)){
        reader.onload = function(){
          loadXlsxLib().then(function(XLSX){
            var wb = XLSX.read(new Uint8Array(reader.result), {type:"array"});
            var sheet = wb.SheetNames[0];
            if(!sheet) throw new Error("工作簿中没有工作表");
            var csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheet], {blankrows:false});
            byId("cfInput").value = csv;
            toast("已读取工作表“" + sheet + "”，请点击“解析并预览”");
          }).catch(function(err){
            toast("Excel 读取失败：" + err.message + "；可另存为 CSV 后导入", "warn");
          });
        };
        reader.onerror = function(){ toast("文件读取失败", "warn"); };
        reader.readAsArrayBuffer(file);
        return;
      }
      reader.onload = function(){ byId("cfInput").value = String(reader.result || ""); toast("文件已读入，请点击“解析并预览”"); };
      reader.onerror = function(){ toast("文件读取失败", "warn"); };
      reader.readAsText(file, "UTF-8");
    });
    byId("cfParse").addEventListener("click", function(){
      var text = byId("cfInput").value;
      if(!text.trim()){ toast("请先粘贴名单或选择文件", "warn"); return; }
      var parsed;
      try { parsed = parseRosterText(text); }
      catch(err){ toast(err.message, "warn"); return; }
      if(!parsed.rows.length){ toast("没有读到数据行", "warn"); return; }
      renderPreview(parsed);
    });
  }
  function validateRoster(parsed, mapping){
    var seen = {}, out = [];
    parsed.rows.forEach(function(row, idx){
      var sid = mapping.学号 !== undefined ? trim(row[mapping.学号]) : "";
      var name = mapping.姓名 !== undefined ? trim(row[mapping.姓名]) : "";
      var major = mapping.专业 !== undefined ? trim(row[mapping.专业]) : "";
      var cls = mapping.班级 !== undefined ? trim(row[mapping.班级]) : "";
      var msgs = [];
      if(!sid && !name){ out.push({ blank: true, msgs: [] }); return; }
      var badFmt = !!sid && !/^\d{8,12}$/.test(sid);
      if(badFmt) msgs.push("学号需 8–12 位数字");
      else if(sid && seen[sid] !== undefined) msgs.push("与第 " + seen[sid] + " 行重复");
      if(sid && seen[sid] === undefined) seen[sid] = idx + 1;
      if(!major) msgs.push("专业未填写");
      if(mapping.班级 !== undefined && !cls) msgs.push("班级未填写");
      out.push({ sid: sid, name: name, major: major || "未填写",
        cls: cls || (mapping.班级 !== undefined ? "未填写" : ""), badFmt: badFmt, msgs: msgs });
    });
    return out;
  }
  function renderPreview(parsed){
    var box = byId("cfPreview");
    if(!box) return;
    var guess = guessMapping(parsed);
    var keys = ["序号", "学号", "姓名", "专业", "班级", "状态", "备注"];
    var selects = parsed.header.map(function(h, i){
      return '<select data-col="' + i + '" aria-label="第' + (i + 1) + '列映射">' +
        '<option value="">不使用</option>' +
        keys.map(function(k){ return '<option value="' + k + '"' + (guess[k] === i ? " selected" : "") + '>' + k + "</option>"; }).join("") +
        "</select>";
    }).join("");
    var head = "<tr>" + selects + "</tr><tr>" + parsed.header.map(function(h){ return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>";
    var checks = validateRoster(parsed, guess);
    var abnormal = 0;
    var body = parsed.rows.map(function(row, idx){
      var c = checks[idx] || {};
      var msgs = c.msgs || [];
      var dup = msgs.some(function(m){ return m.indexOf("重复") > -1; });
      var style = dup ? ' style="background:#FDE8E8"' : (msgs.length ? ' style="background:#FEF3C7"' : "");
      var tip = msgs.length ? ' title="' + esc(msgs.join("；")) + '"' : "";
      if(msgs.length) abnormal++;
      return "<tr" + style + tip + ">" + row.map(function(cell, ci){
        var val = esc(cell);
        if((guess.专业 === ci || guess.班级 === ci) && !String(cell || "").trim()) val = '<span style="color:#9aa5b1">未填写</span>';
        return "<td>" + val + "</td>";
      }).join("") + "</tr>";
    }).join("");
    box.innerHTML =
      '<div class="cf-preview-head">识别到 ' + parsed.rows.length + " 行" +
      (abnormal ? " · 异常 " + abnormal + " 行（红色=重复，黄色=学号格式）" : "") +
      " · 请确认列对应关系</div>" +
      '<div class="cf-table-scroll" style="max-height:320px;overflow:auto"><table class="cf-table cf-preview-table"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
      '<button type="button" class="cf-btn" id="cfConfirm">确认导入</button>';
    box.hidden = false;
    byId("cfConfirm").addEventListener("click", function(){ confirmImport(parsed); });
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function confirmImport(parsed){
    var mapping = {};
    var sels = byId("cfPreview").querySelectorAll("select[data-col]");
    Array.prototype.forEach.call(sels, function(s){
      if(s.value) mapping[s.value] = parseInt(s.getAttribute("data-col"), 10);
    });
    if(mapping.学号 === undefined && mapping.姓名 === undefined){
      toast("请至少指定“学号”或“姓名”列", "warn"); return;
    }
    var mode = "replace";
    var checked = document.querySelector('input[name="cfMode"]:checked');
    if(checked) mode = checked.value;
    if(mode === "append" && !hasRoster()) mode = "replace";

    var list = mode === "append" ? state.roster.学生.slice() : [];
    var seen = {};
    list.forEach(function(s){ if(s.学号) seen[String(s.学号)] = true; });
    var added = 0, skipped = 0, skipDup = 0, skipFmt = 0, skipEmpty = 0;
    parsed.rows.forEach(function(row){
      var sid = mapping.学号 !== undefined ? trim(row[mapping.学号]) : "";
      var name = mapping.姓名 !== undefined ? trim(row[mapping.姓名]) : "";
      if(!sid && !name){ skipped++; skipEmpty++; return; }
      if(sid && !/^\d{8,12}$/.test(sid)){ skipped++; skipFmt++; return; }
      if(sid && seen[sid]){ skipped++; skipDup++; return; }
      var rawStatus = mapping.状态 !== undefined ? trim(row[mapping.状态]) : "";
      var major = mapping.专业 !== undefined ? trim(row[mapping.专业]) : "";
      var cls = mapping.班级 !== undefined ? trim(row[mapping.班级]) : "";
      var remark = mapping.备注 !== undefined ? trim(row[mapping.备注]) : "";
      var no = mapping.序号 !== undefined ? trim(row[mapping.序号]) : "";
      list.push({
        序号: no || (list.length + 1),
        学号: sid || ("—" + (list.length + 1)),
        姓名: name || "（未填）",
        专业: major || "未填写",
        班级: cls || (mapping.班级 !== undefined ? "未填写" : ""),
        状态: STATUS.indexOf(rawStatus) > -1 ? rawStatus : "正常",
        备注: remark
      });
      if(sid) seen[sid] = true;
      added++;
    });
    if(!added){ toast("没有可导入的有效行（跳过 " + skipped + " 行：重复 " + skipDup + " / 格式 " + skipFmt + " / 空行 " + skipEmpty + "）", "warn"); return; }
    list.forEach(function(s, i){ s.序号 = i + 1; });
    state.roster.学生 = list;
    state.roster.更新时间 = new Date().toLocaleString("zh-CN");
    saveLocal();
    var json = rosterJson();
    downloadJson(json);
    showImportSuccess(added, json, { skipped: skipped, dup: skipDup, fmt: skipFmt, empty: skipEmpty });
  }
  function showImportSuccess(added, json, skip){
    var m = state.modal;
    m.querySelector(".cf-modal-title").textContent = "导入完成";
    m.querySelector(".cf-modal-body").innerHTML =
      '<div class="cf-ok"><b>✓ 已导入 ' + added + " 条记录</b>" +
      (skip && skip.skipped ? '<p class="cf-sub" style="color:#b45309">跳过 ' + skip.skipped + " 行：重复 " + skip.dup + " · 学号格式 " + skip.fmt + " · 空行 " + skip.empty + "</p>" : "") +
      "<p>已生成 <code>选课名单.json</code>，包含序号、学号、姓名、专业、班级（另含状态、备注），并自动下载了一份。</p>" +
      '<p class="cf-sub">点击下方「上传到线上仓库」，用有写权限的 GitHub 令牌即可把 <code>选课名单.json</code> 直接提交到线上仓库；也可写入本地目录或下载后手动提交。</p></div>' +
      '<pre class="cf-json-preview">' + esc(json.slice(0, 1200)) + (json.length > 1200 ? "\n…" : "") + "</pre>";
    m.querySelector(".cf-modal-foot").innerHTML =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">重新下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">查看全班名单</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    wireFoot();
  }

  /* ---------------- 全班名单与考勤状态 ---------------- */
  function statsHtml(){
    var c = {全部:state.roster.学生.length};
    STATUS.forEach(function(s){ c[s] = 0; });
    state.roster.学生.forEach(function(s){
      var k = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      c[k]++;
    });
    var keys = ["全部"].concat(STATUS);
    return '<div class="cf-stats">' + keys.map(function(k){
      return '<span class="cf-stat">' + k + " <b>" + c[k] + "</b></span>";
    }).join("") + "</div>";
  }
  function rowsHtml(){
    var kw = state.rosterView.keyword.toLowerCase();
    var filter = state.rosterView.filter;
    var rows = [];
    state.roster.学生.forEach(function(s, i){
      if(filter !== "全部" && (STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常") !== filter) return;
      var hay = [s.序号, s.学号, s.姓名, s.专业, s.班级, s.备注].join(" ").toLowerCase();
      if(kw && hay.indexOf(kw) < 0) return;
      rows.push({i:i, s:s});
    });
    if(!rows.length) return '<tr><td colspan="7" class="cf-empty">没有符合条件的学生</td></tr>';
    return rows.map(function(r){
      var s = r.s, st = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      return "<tr>" +
        "<td>" + esc(s.序号) + "</td>" +
        "<td>" + esc(s.学号) + "</td>" +
        "<td><b>" + esc(s.姓名) + "</b></td>" +
        "<td>" + esc(s.专业) + "</td>" +
        "<td>" + esc(s.班级 || "—") + "</td>" +
        '<td><select class="cf-status cf-s-' + STATUS_CODE[st] + '" data-status="' + r.i + '" aria-label="' + esc(s.姓名) + '的考勤状态">' +
          STATUS.map(function(k){ return '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + k + "</option>"; }).join("") +
        "</select></td>" +
        '<td><input class="cf-remark" data-remark="' + r.i + '" value="' + esc(s.备注) + '" placeholder="备注" aria-label="' + esc(s.姓名) + '的备注"></td>' +
      "</tr>";
    }).join("");
  }
  function refreshRosterRows(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var body = m.querySelector(".cf-modal-body");
    var tbody = byId("cfRosterRows");
    if(!body || !tbody) return;
    tbody.innerHTML = rowsHtml();
    var stats = byId("cfStats");
    if(stats) stats.innerHTML = statsHtml();
    Array.prototype.forEach.call(body.querySelectorAll(".cf-chip"), function(chip){
      chip.classList.toggle("on", chip.getAttribute("data-filter") === state.rosterView.filter);
    });
  }
  function openRoster(){
    state.rosterView = {filter:"全部", keyword:""};
    var body =
      '<div id="cfStats">' + statsHtml() + "</div>" +
      '<div class="cf-toolbar"><input id="cfSearch" class="cf-search" type="search" placeholder="搜索学号 / 姓名 / 专业 / 班级" aria-label="搜索名单">' +
      '<div class="cf-chips">' + ["全部"].concat(STATUS).map(function(k){
        return '<button type="button" class="cf-chip' + (k === "全部" ? " on" : "") + '" data-filter="' + k + '">' + k + "</button>";
      }).join("") + "</div></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr>' +
        "<th>序号</th><th>学号</th><th>姓名</th><th>专业</th><th>班级</th><th>状态</th><th>备注</th>" +
      "</tr></thead><tbody id=\"cfRosterRows\">" + rowsHtml() + "</tbody></table></div>" +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<p class="cf-sub">状态与备注保存在本机浏览器；上传到线上仓库后全班可见。更新时间：' + esc(state.roster.更新时间 || "—") + "</p>";
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="rebind">换本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="reload">从仓库载入</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="import">重新导入</button>' +
      '<button type="button" class="cf-btn danger" data-cf-modal="clear">清空名单</button>';
    var m = openModal("全班名单 · 考勤标记", body, foot);
    updateRepoState();
    var mb = m.querySelector(".cf-modal-body");
    mb.addEventListener("input", function(e){
      if(e.target.id === "cfSearch"){
        state.rosterView.keyword = e.target.value.trim();
        refreshRosterRows();
      }
      if(e.target.matches && e.target.matches("[data-remark]")){
        var i = parseInt(e.target.getAttribute("data-remark"), 10);
        if(state.roster.学生[i]){
          state.roster.学生[i].备注 = e.target.value;
          state.roster.更新时间 = new Date().toLocaleString("zh-CN");
          saveLocal();
        }
      }
    });
    mb.addEventListener("change", function(e){
      if(!e.target.matches || !e.target.matches("[data-status]")) return;
      var i = parseInt(e.target.getAttribute("data-status"), 10);
      var s = state.roster.学生[i];
      if(!s) return;
      s.状态 = e.target.value;
      s.备注 = s.备注 || "";
      state.roster.更新时间 = new Date().toLocaleString("zh-CN");
      saveLocal();
      e.target.className = "cf-status cf-s-" + (STATUS_CODE[s.状态] || "other");
      refreshRosterRows();
      toast(s.姓名 + " 已标记为“" + s.状态 + "”");
    });
    mb.addEventListener("click", function(e){
      var chip = e.target.closest ? e.target.closest("[data-filter]") : null;
      if(!chip) return;
      state.rosterView.filter = chip.getAttribute("data-filter");
      refreshRosterRows();
    });
  }

  /* ---------------- 云端师生互动 ---------------- */
  function hasCloud(){ return !!cloud(); }
  function liveIdentity(){ return hasCloud() ? cloud().getIdentity() : null; }

  function openClassHome(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(!id){ openLiveEntry(); return; }
    var isT = id.role === "teacher";
    var body =
      '<div class="cf-live-head"><span class="cf-badge' + (isT ? " teacher" : "") + '">' + (isT ? "教师" : "学生") + '</span> 课堂 ' +
        esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) + '</div>' +
      '<p class="cf-sub">' + (isT
        ? '已登录课堂。点工具条「互动」直接进入课堂大屏；教师可在「教师工作台」发布题目、管理弹幕与归档。'
        : '已登录课堂。点「进入答题面板」（或工具条「互动」）看题作答、发弹幕；课堂大屏由教师投屏使用。') + '</p>' +
      '<div class="cf-class-actions">' +
        (isT
          ? '<button type="button" class="cf-btn" data-cf-modal="classStage">进入课堂大屏</button>' +
            '<button type="button" class="cf-btn ghost" data-cf-modal="classDesk">教师工作台</button>'
          : '<button type="button" class="cf-btn" data-cf-modal="classAnswer">进入答题面板</button>') +
        '<button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份 / 重新登录</button>' +
        '<button type="button" class="cf-btn danger" data-cf-modal="logout">退出课堂</button>' +
      '</div>';
    openModal("课堂身份", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }
  function openLiveEntry(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(id){ openLivePanel(); return; }
    var body =
      '<p class="cf-sub">输入课堂号与昵称即可进入；同一课堂号内学生弹幕与答题实时汇聚到教师端（约 2 秒同步）。</p>' +
      '<label class="cf-field"><span>身份</span><select id="cfLiveRole">' +
        '<option value="student">学生（发弹幕 / 答题）</option>' +
        '<option value="teacher">教师（发布题目 / 管理弹幕）</option>' +
      '</select></label>' +
      '<label class="cf-field"><span>课堂号</span><input id="cfLiveRoom" type="text" maxlength="24" value="' + esc(cloud().config.defaultRoom) + '" placeholder="ISAD"></label>' +
      '<label class="cf-field"><span>昵称 / 姓名</span><input id="cfLiveName" type="text" maxlength="40" placeholder="例如：张三"></label>' +
      '<div id="cfTeacherGate" hidden><label class="cf-field"><span>教师口令</span><input id="cfTeacherCode" type="password" autocomplete="off" placeholder="请输入本机设置的教师口令"></label>' +
      '<button type="button" class="cf-btn ghost" id="cfSetTeacherCode">在本机设置教师口令</button>' +
      '<p class="cf-sub">口令不写入源码、不上传云端，仅存于本机 sessionStorage（关闭浏览器即失效）；它是演示用的角色开关，不构成服务端鉴权。</p></div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveEnter">进入课堂</button>';
    openModal("登录课堂", body, foot);
    var role = byId("cfLiveRole");
    role.addEventListener("change", function(){ byId("cfTeacherGate").hidden = role.value !== "teacher"; });
    var setTc = byId("cfSetTeacherCode");
    if(setTc){
      setTc.addEventListener("click", function(){
        var v = window.prompt("设置本机教师口令（仅本次浏览器会话有效）", "");
        if(v === null) return;
        if(!v.trim()){ toast("口令不能为空", "warn"); return; }
        if(cloud().setTeacherCode(v.trim())) toast("已设置本机教师口令，本次会话内有效");
        else toast("设置失败：浏览器存储不可用", "warn");
      });
    }
  }
  function enterLive(){
    var role = byId("cfLiveRole").value;
    var room = byId("cfLiveRoom").value.trim();
    var name = byId("cfLiveName").value.trim();
    if(!name){ toast("请输入昵称", "warn"); return; }
    if(role === "teacher"){
      if(!cloud().hasTeacherCode()){ toast("本机尚未设置教师口令，请先点「在本机设置教师口令」", "warn"); return; }
      if(!cloud().checkTeacherCode(byId("cfTeacherCode").value)){ toast("教师口令不正确", "warn"); return; }
    }
    cloud().setIdentity(role, room, name);
    state.live.myAnswers = {};
    startLiveSync();
    toast("已进入课堂：" + (room || cloud().config.defaultRoom));
    if(role === "teacher") openDanmakuStage();
    else openLivePanel();
  }
  function stopLiveSync(){
    if(state.live.dmStop){ state.live.dmStop(); state.live.dmStop = null; }
    if(state.live.qStop){ state.live.qStop(); state.live.qStop = null; }
    state.live.retry = null;
    state.live.fail = 0;
    state.live.degraded = false;
  }
  function startLiveSync(){
    stopLiveSync();
    var id = liveIdentity();
    if(!id || !hasCloud()) return;
    state.live.lastDm = 0;
    state.live.lastQ = 0;
    state.live.currentQ = 0;
    state.live.fail = 0;
    state.live.degraded = false;

    function makeGuard(){
      var f = 0, degraded = false;
      return {
        ok: function(){ if(f){ f = 0; degraded = false; } },
        fail: function(){
          f++;
          if(f >= 3 && !degraded){
            degraded = true;
            toast("云端同步已连续失败 " + f + " 次，已切换为本地弹幕兜底（仍会自动重试）", "warn");
          }
        }
      };
    }
    var gDm = makeGuard(), gQ = makeGuard();
    function pullDm(){
      return cloud().fetchDanmaku(state.live.lastDm).then(function(rows){
        gDm.ok();
        if(!rows.length) return;
        rows.forEach(function(r){
          state.live.lastDm = Math.max(state.live.lastDm, r.id);
          /* 页面不再飘屏：弹幕只在教师端弹幕管理台 / 课堂大屏 / 学生端已发送列表中呈现 */
        });
        if(id.role === "teacher") refreshTeacherList();
      }).catch(gDm.fail);
    }
    function pullQ(){
      return cloud().fetchQuestions(state.live.lastQ).then(function(rows){
        gQ.ok();
        if(!rows.length) return;
        rows.forEach(function(r){ state.live.lastQ = Math.max(state.live.lastQ, r.id); });
        if(id.role === "student") showIncomingQuestion(rows[rows.length - 1]);
        else refreshTeacherList();
      }).catch(gQ.fail);
    }
    state.live.retry = function(){ pullDm(); pullQ(); };
    state.live.dmStop = cloud().poll(pullDm);
    state.live.qStop = cloud().poll(pullQ);
    if(!state.live.visBound && document.addEventListener){
      state.live.visBound = true;
      document.addEventListener("visibilitychange", function(){
        if(!document.hidden && state.live && state.live.retry) state.live.retry();
      });
    }
  }
  function refreshTeacherList(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var box = byId("cfLiveDmList");
    if(box){
      cloud().fetchDanmaku(0, 100).then(function(rows){
        var all = rows.slice().reverse();
        var visibleCount = all.filter(function(r){ return r.visible !== false; }).length;
        var cnt = byId("cfDmCount");
        if(cnt) cnt.textContent = "共 " + all.length + " 条 · 可见 " + visibleCount;
        var filter = state.dmFilter || "全部";
        var list = all.filter(function(r){
          if(filter === "可见") return r.visible !== false;
          if(filter === "已隐藏") return r.visible === false;
          return true;
        });
        box.innerHTML = list.length ? list.map(function(r){
          var hidden = r.visible === false;
          var t = "";
          if(r.created_at){
            var d = new Date(r.created_at);
            if(!isNaN(d.getTime())) t = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
          }
          return '<div class="cf-dm-row' + (hidden ? " is-hidden" : "") + '">' +
            '<span class="cf-ava" style="--c:' + avatarColor(r.nickname) + '">' + esc(initialOf(r.nickname)) + '</span>' +
            '<div class="cf-dm-main"><div class="cf-dm-meta"><span class="cf-dm-nick">' + esc(r.nickname) + '</span>' +
              (t ? '<span class="cf-dm-time">' + t + '</span>' : '') + '</div>' +
              '<div class="cf-dm-text">' + esc(r.content) + '</div></div>' +
            (r.visible !== false
              ? '<button type="button" class="cf-dm-hide" data-hide="' + r.id + '">隐藏</button>'
              : '<span class="cf-dm-hidden">已隐藏</span>') +
            '</div>';
        }).join("") : '<div class="cf-empty">暂无弹幕</div>';
      }).catch(function(){});
    }
    var qbox = byId("cfLiveQuestionList");
    if(qbox){
      cloud().fetchQuestions(0).then(function(rows){
        qbox.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          var opts = parseOptions(r.options);
          return '<div class="cf-q-row"><b>#' + r.id + " " + esc(r.stem) + "</b>" +
            '<span class="cf-sub">' + opts.map(function(o, i){ return "ABCD"[i] + ". " + esc(o); }).join(" · ") + "</span>" +
            '<button type="button" class="cf-btn ghost" data-stats="' + r.id + '">答题统计</button>' +
            '<button type="button" class="cf-btn ghost" data-withdraw="' + r.id + '">撤回</button></div>';
        }).join("") : '<div class="cf-empty">暂无已发布题目</div>';
      }).catch(function(){});
    }
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }
  function openLivePanel(){
    var id = liveIdentity();
    if(!id) return openLiveEntry();
    if(id.role === "teacher") openTeacherPanel(id);
    else openStudentPanel(id);
  }
  function openTeacherPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge teacher">教师端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<h4 class="cf-h4">发布随堂题</h4>' +
      '<label class="cf-field"><span>题干</span><textarea id="cfQStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
      '<label class="cf-field"><span>选项（每行一个，A/B/C/D）</span><textarea id="cfQOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
      '<label class="cf-field"><span>正确答案</span><select id="cfQAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="livePublish">发布题目</button>' +
      '<div class="cf-sec-head"><h4 class="cf-h4">弹幕管理</h4>' +
        '<button type="button" class="cf-btn mini" data-cf-modal="stage">打开课堂大屏</button></div>' +
      '<div class="cf-dm-bar"><span class="cf-pill" id="cfDmCount">—</span>' +
        '<div class="cf-chips cf-chips-sm">' + ["全部", "可见", "已隐藏"].map(function(k){
          return '<button type="button" class="cf-chip' + ((state.dmFilter || "全部") === k ? " on" : "") + '" data-dm-filter="' + k + '">' + k + "</button>";
        }).join("") + '</div></div>' +
      '<div id="cfLiveDmList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">已发布题目</h4><div id="cfLiveQuestionList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">课堂数据归档</h4><p class="cf-sub">将名单、考勤、弹幕、题目、答卷按 xAPI 结构归档为 6 个 JSON / JSONL 文件；学号经 HMAC-SHA-256 假名化（密钥仅存本机），姓名仅保留姓氏。</p>';
    var foot = '<button type="button" class="cf-btn" data-cf-modal="archive">归档课堂数据</button>' +
      ((cloud() && cloud().__loadDemo) ? '<button type="button" class="cf-btn ghost mini" data-cf-modal="demoSeed">载入演示题库</button>' +
        '<button type="button" class="cf-btn ghost mini" data-cf-modal="demoReset">清空演示数据</button>' : '') +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂互动 · 教师端", body, foot);
    refreshTeacherList();
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var t = e.target;
      if(t.matches && t.matches("[data-hide]")){
        cloud().hideDanmaku(t.getAttribute("data-hide")).then(function(){ toast("已隐藏该弹幕"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-withdraw]")){
        cloud().withdrawQuestion(t.getAttribute("data-withdraw")).then(function(){ toast("题目已撤回"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-dm-filter]")){
        state.dmFilter = t.getAttribute("data-dm-filter");
        Array.prototype.forEach.call(mb.querySelectorAll("[data-dm-filter]"), function(x){
          x.classList.toggle("on", x.getAttribute("data-dm-filter") === state.dmFilter);
        });
        refreshTeacherList();
      }
      if(t.matches && t.matches("[data-stats]")) showStats(t.getAttribute("data-stats"));
      if(t.matches && t.matches("[data-csv]")) exportStatsCsv();
      if(t.matches && t.matches("[data-clue-clear]")) clearClue(t.getAttribute("data-clue-clear"));
    });
  }
  /* ---------------- 课堂数据归档（A5） ---------------- */
  /* 伪名化（修正 1 / P0-4）：HMAC-SHA-256，密钥 256 bit 随机生成，只存教师本机 localStorage。
     无盐 SHA-256 可被穷举（学号空间 2^33 < 截断输出 40 bit），不构成假名化；
     无 crypto.subtle 时拒绝归档，不做弱哈希降级。 */
  var PSEUDO_TRUNC_BITS = 40;

  function bytesFromB64(b64){
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function b64FromBytes(bytes){
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function hexFromBuf(buf){
    return Array.prototype.map.call(new Uint8Array(buf), function(b){ return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function cryptoReady(){
    return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues && window.TextEncoder);
  }
  function pseudoKeyName(room){ return "cf_pseudonym_key_" + (room || "ISAD"); }
  function getOrCreatePseudoKey(room){
    if(!cryptoReady()) return null;
    var name = pseudoKeyName(room), cached = null;
    try { cached = localStorage.getItem(name); } catch(e){}
    if(cached){
      try { var b = bytesFromB64(cached); if(b && b.length === 32) return b; } catch(e){}
    }
    var raw = new Uint8Array(32);
    window.crypto.getRandomValues(raw);
    try { localStorage.setItem(name, b64FromBytes(raw)); } catch(e){}
    return raw;
  }
  function sha256HexHex(text){
    return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || ""))).then(hexFromBuf);
  }
  function keyFingerprint(keyBytes){
    return window.crypto.subtle.digest("SHA-256", keyBytes).then(function(buf){ return hexFromBuf(buf).slice(0, 8); });
  }
  function hmacHex(keyBytes, text){
    return window.crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
      .then(function(k){ return window.crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(text || ""))); })
      .then(hexFromBuf);
  }
  function hashId(keyBytes, text){
    return hmacHex(keyBytes, text).then(function(hex){ return "stu-" + hex.slice(0, PSEUDO_TRUNC_BITS / 4); });
  }
  function maskName(name){
    var s = String(name || "").trim();
    return s ? s.charAt(0) + "**" : "**";
  }
  function downloadBlob(name, blob){
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  }
  function downloadText(name, text){
    downloadBlob(name, new Blob([text], { type: "application/json;charset=utf-8" }));
  }
  /* 纯前端 ZIP（store 模式，无第三方依赖）：归档 6 个文件打包为 1 个 zip，一次下载
     —— 避免浏览器对「连续多个下载」弹权限拦截 / 需要逐个允许 */
  var CRC_TABLE = null;
  function crc32(bytes){
    if(!CRC_TABLE){
      CRC_TABLE = [];
      for(var n = 0; n < 256; n++){
        var c = n;
        for(var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for(var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function makeZipBlob(entries){
    var enc = new TextEncoder();
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    function le(n, len){
      var a = new Uint8Array(len);
      for(var i = 0; i < len; i++){ a[i] = n & 0xFF; n = Math.floor(n / 256); }
      return a;
    }
    function u16(n){ return le(n, 2); }
    function u32(n){ return le(n, 4); }
    var parts = [], central = [], offset = 0;
    entries.forEach(function(e){
      var name = enc.encode(e.path), data = enc.encode(e.text), crc = crc32(data);
      parts.push(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), name, data);
      central.push(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0),
        u32(0), u32(offset), name);
      offset += 30 + name.length + data.length;
    });
    var cdSize = 0;
    central.forEach(function(a){ cdSize += a.length; });
    var eocd = [u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdSize), u32(offset), u16(0)];
    var all = [];
    parts.forEach(function(a){ all.push(a); });
    central.forEach(function(a){ all.push(a); });
    eocd.forEach(function(a){ all.push(a); });
    return new Blob(all, { type: "application/zip" });
  }
  function exportSession(){
    var id = liveIdentity();
    if(!id){ toast("请先进入课堂", "warn"); return; }
    var room = id.room || (cloud() && cloud().config.defaultRoom) || "ISAD";
    var roster = (state.roster && state.roster.学生) ? state.roster.学生 : [];
    if(!roster.length){ toast("请先导入名单再归档", "warn"); return; }
    if(!cryptoReady()){
      toast("当前环境不支持 Web Crypto（需 https 或 localhost），已拒绝归档：不能用弱哈希产出所谓「假名化」文件", "warn");
      return;
    }
    var key = getOrCreatePseudoKey(room);
    if(!key){ toast("无法生成伪名化密钥，归档已取消", "warn"); return; }
    toast("正在归档，请稍候…");

    var pDan = cloud().fetchDanmaku(0, 100).catch(function(){ return []; });
    var pQue = cloud().fetchQuestions(0).catch(function(){ return []; });

    Promise.all([pDan, pQue]).then(function(r0){
      var danmaku = r0[0] || [], questions = r0[1] || [];
      return Promise.all(questions.map(function(q){
        return cloud().fetchAnswers(q.id).catch(function(){ return []; }).then(function(rs){ return { q: q, answers: rs || [] }; });
      })).then(function(pairs){ return { danmaku: danmaku, pairs: pairs }; });
    }).then(function(data){
      var nameToId = {};
      return Promise.all(roster.map(function(st){
        return hashId(key, st.学号 || st.姓名).then(function(h){
          if(st.姓名) nameToId[String(st.姓名).trim()] = h;
          return { id: h, name: maskName(st.姓名), major: st.专业 || "未填写", "class": st.班级 || "", status: st.状态 || "正常", remark: st.备注 || "" };
        });
      })).then(function(students){
        var actorOf = function(nick){
          var key0 = String(nick || "").trim();
          return { id: nameToId[key0] || null, name: maskName(nick) };
        };
        var today = new Date().toISOString().slice(0, 10);
        var files = {};
        files["roster.json"] = JSON.stringify({ room: room, date: today, students: students }, null, 2);
        files["attendance.json"] = JSON.stringify({ room: room, date: today, records: students.map(function(s){
          return { id: s.id, name: s.name, status: s.status, remark: s.remark };
        }) }, null, 2);
        files["questions.json"] = JSON.stringify((data.pairs || []).map(function(p){
          var opts = p.q.options;
          try { opts = JSON.parse(opts); } catch(e){}
          return { id: p.q.id, stem: p.q.stem, options: opts };
        }), null, 2);
        var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        files["danmaku.jsonl"] = (data.danmaku || []).map(function(d){
          return JSON.stringify({ id: "evt-" + d.id, actor: actorOf(d.nickname),
            verb: { id: "http://adlnet.gov/expapi/verbs/asked", display: { "zh-CN": "发言" } },
            object: { type: "danmaku" }, result: { text: d.content },
            context: { room: room }, timestamp: d.created_at || "" });
        }).join("\n");
        var aLines = [];
        (data.pairs || []).forEach(function(p){
          (p.answers || []).forEach(function(a){
            aLines.push(JSON.stringify({ id: "evt-" + a.id, actor: actorOf(a.display_name),
              verb: { id: "http://adlnet.gov/expapi/verbs/answered", display: { "zh-CN": "作答" } },
              object: { id: "q-" + a.question_id, type: "question" },
              result: { response: letters.charAt(a.choice), completion: true },
              context: { room: room, attempt: 1 }, timestamp: a.created_at || "" }));
          });
        });
        files["answers.jsonl"] = aLines.join("\n");

        var names = Object.keys(files).sort();
        return Promise.all(names.map(function(n){
          return sha256HexHex(files[n]).then(function(h){
            var bytes = new TextEncoder().encode(files[n]).length;
            return { name: n, sha256: h, bytes: bytes };
          });
        })).then(function(fileHashes){
          var prev = "";
          try { prev = localStorage.getItem("cf_chain_" + room) || ""; } catch(e){}
          var material = (prev || "") + "\n" + today + "\n" + fileHashes.map(function(f){ return f.name + ":" + f.sha256; }).join("\n");
          return Promise.all([sha256HexHex(material), keyFingerprint(key)]).then(function(rr){
            var chain = rr[0], keyId = rr[1];
            var summary = {
              room: room, date: today, students: students.length,
              danmaku: (data.danmaku || []).length, questions: (data.pairs || []).length, answers: aLines.length,
              attemptCount: 1, generatedAt: new Date().toISOString(),
              pseudonym: { alg: "HMAC-SHA-256", truncatedBits: PSEUDO_TRUNC_BITS, keyId: keyId, domain: room,
                note: "假名化不是匿名化：密钥仅存教师本机，不入归档、不入仓库" },
              files: fileHashes,
              prevChainHash: prev || null,
              chainHash: chain,
              archiveId: chain.slice(0, 12)
            };
            files["summary.json"] = JSON.stringify(summary, null, 2);

            var folder = "classroom-data/" + today + "/" + room + "/";
            var entries = Object.keys(files).map(function(k){ return { path: folder + k, text: files[k] }; });
            var zipName = "classroom-data-" + room + "-" + today + ".zip";
            downloadBlob(zipName, makeZipBlob(entries));
            state.lastArchiveFiles = files;
            try { localStorage.setItem("cf_chain_" + room, chain); } catch(e){}
            state.archived = true;
            state.lastArchive = { room: room, date: today, archiveId: summary.archiveId, chainHash: chain, zip: zipName, files: Object.keys(files) };
            try { localStorage.setItem("cf_archived_" + room + "_" + today, "1"); } catch(e){}
            toast("已归档 " + Object.keys(files).length + " 个文件 → " + zipName + " · 归档指纹 " + summary.archiveId + "，请发到课程群作外部锚点");
          });
        });
      });
    }).catch(function(err){ toast("归档失败：" + (err && err.message ? err.message : "未知错误"), "warn"); });
  }

  /* ---------------- 学情线索（修正 2：门槛 + Wilson 区间 + 中性措辞） ---------------- */
  var CLUE_MIN_ANSWERS = 3;   /* 累计作答不足 3 题不下判断 */
  var CLUE_CI_UPPER = 0.60;   /* Wilson 95% 区间上界低于此值才列为「待核对」 */

  function wilson95(k, n){
    if(!n || n < 0 || k < 0) return [0, 0];
    var z = 1.96, p = k / n, d = 1 + z * z / n;
    var c = (p + z * z / (2 * n)) / d;
    var h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
  }
  function evaluateClues(students){
    return (students || []).map(function(s){
      var ci = wilson95(s.k, s.n);
      var tier = (s.n < CLUE_MIN_ANSWERS) ? "insufficient" : (ci[1] < CLUE_CI_UPPER ? "check" : "ok");
      return { name: s.name, n: s.n, k: s.k, ci: ci, tier: tier, wrongs: s.wrongs || [] };
    });
  }
  function clueClearedKey(room){ return "cf_clue_cleared_" + (room || "ISAD"); }
  function clueClearedList(room){
    try { return JSON.parse(localStorage.getItem(clueClearedKey(room)) || "[]") || []; } catch(e){ return []; }
  }
  function renderClueHtml(){
    var c = state.clues;
    if(!c) return "";
    if(!c.list || !c.list.length) return "";
    var cleared = clueClearedList(c.room);
    var byTier = { check: [], insufficient: [], ok: [] };
    c.list.forEach(function(x){ if(byTier[x.tier]) byTier[x.tier].push(x); });
    var check = byTier.check.filter(function(x){ return cleared.indexOf(x.name) === -1; });
    var html = '<div class="cf-clue" data-clue-box><h4 class="cf-h4">学情线索</h4>' +
      '<p class="cf-sub">仅教师可见 · 需结合课堂观察核对 · 不构成对学生的评价、评分或处分</p>';
    if(!check.length){
      html += '<p class="cf-sub">' + (byTier.check.length
        ? "待核对项均已由教师确认无碍。"
        : "暂无满足条件的线索（每人累计作答 ≥ " + CLUE_MIN_ANSWERS + " 题才判断）。") + '</p>';
    } else {
      html += '<div class="cf-clue-list">' + check.map(function(x){
        var detail = x.wrongs.slice(0, 4).map(function(w){
          return "第 " + w.qid + " 题选 " + w.chose + "（正确 " + w.answer + "）";
        }).join("；");
        return '<div class="cf-clue-row"><span class="cf-clue-name">' + esc(x.name) + '</span>' +
          '<span class="cf-clue-text">累计 ' + x.n + ' 题对 ' + x.k + '（' + Math.round(x.k * 100 / x.n) + '%，95% 区间 ' +
          Math.round(x.ci[0] * 100) + '–' + Math.round(x.ci[1] * 100) + '%）' + (detail ? '：' + esc(detail) : '') + '</span>' +
          '<button type="button" class="cf-btn ghost" data-clue-clear="' + esc(x.name) + '">已核对，无碍</button></div>';
      }).join("") + '</div>';
    }
    html += '<p class="cf-sub">数据不足（累计作答 < ' + CLUE_MIN_ANSWERS + ' 题）：' + byTier.insufficient.length +
      ' 人 · 暂未见异常：' + byTier.ok.length + ' 人</p></div>';
    return html;
  }
  function clearClue(name){
    var c = state.clues;
    var room = (c && c.room) || ((liveIdentity() && liveIdentity().room) || "ISAD");
    var list = clueClearedList(room);
    if(list.indexOf(name) === -1) list.push(name);
    try { localStorage.setItem(clueClearedKey(room), JSON.stringify(list)); } catch(e){}
    var m = state.modal;
    if(m){
      var box = m.querySelector("[data-clue-box]");
      if(box) box.outerHTML = renderClueHtml();
    }
    toast("已标记「" + name + "」为已核对，本机后续不再提示");
  }
  function loadClues(room){
    return cloud().fetchQuestions(0).then(function(qs){
      var list = (qs || []).slice(0, 30);
      return Promise.all(list.map(function(q){
        return Promise.all([
          cloud().fetchAnswers(q.id).catch(function(){ return []; }),
          cloud().fetchQuestionAnswer(q.id).catch(function(){ return null; })
        ]).then(function(r){
          return { q: q, answers: r[0] || [], ansIdx: r[1] ? parseInt(r[1].answer_index, 10) : -1 };
        });
      }));
    }).then(function(pairs){
      var map = {};
      var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      pairs.forEach(function(p){
        if(p.ansIdx < 0) return;
        p.answers.forEach(function(a){
          var name = a.display_name || "匿名";
          if(!map[name]) map[name] = { name: name, n: 0, k: 0, wrongs: [] };
          map[name].n++;
          var chose = parseInt(a.choice, 10);
          if(chose === p.ansIdx) map[name].k++;
          else map[name].wrongs.push({ qid: p.q.id, chose: letters.charAt(chose) || "?", answer: letters.charAt(p.ansIdx) });
        });
      });
      var students = Object.keys(map).map(function(k){ return map[k]; });
      return { room: room, list: evaluateClues(students) };
    });
  }

  function showStats(qid){
    var id0 = liveIdentity();
    var room = (id0 && id0.room) || (cloud().config && cloud().config.defaultRoom) || "ISAD";
    var pClue = loadClues(room).catch(function(){ return { room: room, list: [] }; });
    Promise.all([
      cloud().fetchAnswers(qid),
      cloud().fetchQuestionAnswer(qid).catch(function(){ return null; }),
      pClue
    ]).then(function(res){
      var rows = res[0] || [];
      var q = res[1];
      state.clues = res[2];
      var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      var opts = (q && q.options) ? parseOptions(q.options) : ["A", "B", "C", "D"];
      if(!opts.length) opts = ["A", "B", "C", "D"];
      var total = rows.length;
      var counts = opts.map(function(){ return 0; });
      rows.forEach(function(r){
        var i = parseInt(r.choice, 10);
        if(i >= 0 && i < counts.length) counts[i]++;
      });
      var ansIdx = q ? parseInt(q.answer_index, 10) : -1;
      var correct = (ansIdx >= 0 && ansIdx < counts.length) ? counts[ansIdx] : null;
      var acc = (correct !== null && total) ? Math.round(correct * 100 / total) : null;
      var rosterSize = (state.roster && state.roster.学生) ? state.roster.学生.length : 0;
      var completion = rosterSize ? Math.round(total * 100 / rosterSize) : null;
      state.stats = { qid: qid, opts: opts, counts: counts, total: total, ansIdx: ansIdx, acc: acc };

      var foot = '<button type="button" class="cf-btn" data-cf-modal="statsCsv">导出 CSV</button>' +
        '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>';
      if(!total){
        openModal("答题统计", '<p class="cf-sub">题目 #' + esc(qid) + '</p><div class="cf-empty">暂无作答：学生端尚未提交任何答案</div>' + renderClueHtml(), foot);
        return;
      }
      var maxCount = Math.max.apply(null, counts.concat([1]));
      var body = '<div class="cf-kpis">' +
          '<div class="cf-kpi"><span>作答</span><b>' + total + '</b><i>份</i></div>' +
          '<div class="cf-kpi"><span>正确率</span><b>' + (acc !== null ? acc + "%" : "—") + '</b></div>' +
          '<div class="cf-kpi"><span>完成率</span><b>' + (completion !== null ? completion + "%" : "—") + '</b></div>' +
        '</div>' +
        '<p class="cf-sub">题目 #' + esc(qid) + " · 共 " + total + " 份作答" +
        (acc !== null ? " · 正确率 " + acc + "%" : " · 未获取到标准答案") +
        (completion !== null ? " · 完成率 " + completion + "%" : "") + "</p>" +
        '<div class="cf-stats cf-bars">' + opts.map(function(o, i){
          var pct = total ? Math.round(counts[i] * 100 / total) : 0;
          var w = Math.max(0, Math.round(counts[i] * 100 / maxCount));
          var isAns = i === ansIdx;
          return '<div class="cf-stat cf-bar' + (isAns ? " is-correct" : "") + '">' +
            '<span class="cf-bar-key">' + letters.charAt(i) + '</span>' +
            '<div class="cf-bar-main"><div class="cf-bar-label"><span class="cf-bar-opt">' + esc(o) + '</span>' +
              '<b>' + counts[i] + ' 人（' + pct + '%）' + (isAns ? ' ✓' : '') + '</b></div>' +
              '<div class="cf-bar-track"><i style="width:' + w + '%"></i></div></div></div>';
        }).join("") + "</div>" +
        '<details class="cf-answers"><summary>作答名单（最近 20 条）</summary>' +
        '<div class="cf-live-list cf-answer-list">' + rows.slice(-20).reverse().map(function(r){
          return '<div class="cf-dm-row"><span class="cf-ava" style="--c:' + avatarColor(r.display_name) + '">' + esc(initialOf(r.display_name)) + '</span>' +
            '<span class="cf-dm-nick">' + esc(r.display_name) + '</span>' +
            '<span class="cf-dm-text cf-ans-letter">' + (letters.charAt(r.choice) || "?") + "</span></div>";
        }).join("") + "</div></details>" + renderClueHtml();
      openModal("答题统计", body, foot);
    }).catch(function(err){ toast(err.message, "warn"); });
  }
  function exportStatsCsv(){
    var s = state.stats;
    if(!s || !s.total){ toast("暂无作答数据可导出", "warn"); return; }
    var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    var lines = ["question_id,option,count,ratio,is_correct,total,accuracy"];
    s.opts.forEach(function(o, i){
      var ratio = (s.counts[i] * 100 / s.total).toFixed(1);
      lines.push([s.qid, letters.charAt(i), s.counts[i], ratio, (i === s.ansIdx ? 1 : 0), s.total,
        (s.acc === null ? "" : s.acc)].join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = "q-" + s.qid + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
    toast("已导出 q-" + s.qid + ".csv");
  }
  function openStudentPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge">学生端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<div class="cf-compose">' +
        '<label class="cf-field cf-tight"><span>发送弹幕到教师端</span>' +
          '<div class="cf-input-wrap"><input id="cfLiveDmText" type="text" maxlength="60" autocomplete="off" placeholder="说点什么…（回车发送）">' +
          '<span class="cf-input-count" id="cfDmLen">0/60</span></div></label>' +
        '<div class="cf-quick" aria-label="快捷弹幕">' + QUICK_DM.map(function(q){
          return '<button type="button" class="cf-chip" data-quick="' + esc(q) + '">' + esc(q) + '</button>';
        }).join("") + '</div>' +
        '<div class="cf-compose-foot"><button type="button" class="cf-btn" data-cf-modal="liveSend">发送弹幕</button>' +
          '<span class="cf-sub">弹幕与题目每 2 秒自动同步</span></div>' +
      '</div>' +
      '<div id="cfSentList" class="cf-sent" aria-live="polite"></div>' +
      '<h4 class="cf-h4">当前题目</h4><div id="cfLiveQuestion" class="cf-q-card"><div class="cf-empty">等待教师发布题目…</div></div>' +
      '<p class="cf-sub">无需刷新页面；同一昵称同一题只能提交一次。</p>';
    openModal("课堂互动 · 学生端", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
    hydrateStudentQuestion();
    var f = byId("cfLiveDmText");
    f.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); sendLive(); } });
    f.addEventListener("input", updateDmLen);
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var q = e.target.closest ? e.target.closest("[data-quick]") : null;
      if(!q) return;
      f.value = q.getAttribute("data-quick");
      updateDmLen();
      sendLive();
    });
  }
  function updateDmLen(){
    var f = byId("cfLiveDmText"), c = byId("cfDmLen");
    if(f && c) c.textContent = f.value.length + "/" + (f.getAttribute("maxlength") || "60");
  }
  function sendLive(){
    var f = byId("cfLiveDmText");
    if(!f || !f.value.trim()){ toast("请输入弹幕内容", "warn"); return; }
    var text = f.value.trim();
    cloud().sendDanmaku(text).then(function(){
      f.value = ""; updateDmLen();
      var id = liveIdentity();
      var who = (id && id.nickname) || "我";
      var list = byId("cfSentList");
      if(list){
        var item = document.createElement("span");
        item.className = "cf-sent-item";
        item.innerHTML = '<i class="cf-ava" style="--c:' + avatarColor(who) + '">' + esc(initialOf(who)) + '</i>' + esc(text);
        list.insertBefore(item, list.firstChild);
        while(list.children.length > 5) list.removeChild(list.lastChild);
      }
      f.focus();
    }).catch(function(err){ toast(err.message, "warn"); });
  }
  /* 学生面板打开时主动取最新一题渲染：重开面板 / 退出后重新登录 / 切换身份后都能看到题
     （轮询 fetchQuestions(lastQ) 只拉增量，已有题不会重推） */
  function hydrateStudentQuestion(){
    var id = liveIdentity();
    if(!cloud() || !id || id.role !== "student") return;
    cloud().fetchQuestions(0).then(function(rows){
      if(!rows || !rows.length) return;
      var cur = liveIdentity();
      if(!cur || cur.role !== "student") return;
      showIncomingQuestion(rows[rows.length - 1]);
    }).catch(function(){});
  }
  function showIncomingQuestion(q){
    var box = byId("cfLiveQuestion");
    if(!box) return;
    /* 以 DOM 上已渲染的题号去重（不再只看 state.live.currentQ：
       重开面板 / 重新登录后 DOM 是新的，必须重绘） */
    if(box.getAttribute("data-qid") === String(q.id) && box.querySelector(".cf-q-opt")) return;
    state.live.currentQ = q.id;
    box.setAttribute("data-qid", String(q.id));
    var opts = parseOptions(q.options);
    var mine = (state.live.myAnswers || {})[q.id];
    box.innerHTML = '<div class="cf-q-stem">#' + q.id + " " + esc(q.stem) + "</div>" +
      opts.map(function(o, i){
        return '<button type="button" class="cf-q-opt' + (mine === i ? " picked" : "") + '" data-answer="' + q.id + ":" + i + '">' +
          '<span class="cf-q-letter">' + "ABCD"[i] + '</span><span class="cf-q-text">' + esc(o) + "</span></button>";
      }).join("");
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(!mb) return;
    mb.onclick = function(e){
      var b = e.target.closest ? e.target.closest("[data-answer]") : null;
      if(!b) return;
      var parts = b.getAttribute("data-answer").split(":");
      cloud().submitAnswer(parts[0], parts[1]).then(function(){
        state.live.myAnswers[parts[0]] = parseInt(parts[1], 10);
        toast("已提交答案 " + "ABCD"[parseInt(parts[1], 10)]);
        Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){ x.classList.remove("picked"); });
        b.classList.add("picked");
      }).catch(function(err){ toast(err.message, "warn"); });
    };
  }

  /* ---------------- 弹幕工具函数（大屏 / 列表共用） ---------------- */
  var AVATAR_COLORS = ["#2dd4bf", "#60a5fa", "#fbbf24", "#f87171", "#c084fc", "#38bdf8", "#f472b6", "#34d399"];
  var QUICK_DM = ["没听懂", "再讲一遍", "选 B", "同意", "有疑问"];
  function avatarColor(name){
    var s = String(name || "?"), h = 0;
    for(var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }
  function initialOf(name){ var s = String(name || "").trim(); return s ? s.charAt(0).toUpperCase() : "?"; }
  function pickLane(free, now){
    var idx = 0;
    for(var i = 1; i < free.length; i++){ if(free[i] < free[idx]) idx = i; }
    return idx;
  }

  /* ---------------- 课堂大屏（题目 + 实时统计 + 弹幕 一体化） ---------------- */
  function openDanmakuStage(){
    if(byId("cfStage")) return;
    /* 课堂大屏是教师投屏视图（只有题目与弹幕墙，没有作答按钮）；
       学生误入时直接打开答题面板，避免「看不到作答选项」 */
    var curId = liveIdentity();
    if(curId && curId.role !== "teacher"){
      if(state.modal && !state.modal.hidden) closeModal();
      openStudentPanel(curId);
      toast("已为你打开答题面板（课堂大屏供教师投屏）");
      return;
    }
    if(state.modal && !state.modal.hidden) closeModal();
    var id = liveIdentity();
    var room = (id && id.room) || (cloud() && cloud().config.defaultRoom) || "ISAD";
    var who = (id && id.nickname) || "本机";
    var isTeacher = !!(id && id.role === "teacher");
    var host = document.createElement("div");
    host.id = "cfStage";
    host.className = "cf-stage";
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-label", "课堂大屏：题目与弹幕");
    host.innerHTML =
      '<div class="cf-stage-aurora" aria-hidden="true"></div>' +
      '<header class="cf-stage-hud" id="cfStageHud">' +
        '<span class="cf-stage-live"><i></i>LIVE</span>' +
        '<b class="cf-stage-title">课堂大屏</b>' +
        '<span class="cf-stage-meta" id="cfStageMeta">课堂 ' + esc(room) + ' · ' + esc(who) + (id ? "" : " · 未进入课堂") + '</span>' +
        '<span class="cf-stage-count"><b id="cfStageCount">0</b> 条弹幕</span>' +
        '<span class="cf-stage-actions">' +
          (isTeacher ? '<button type="button" data-stage="publish">＋ 发布题目</button><button type="button" data-stage="desk">教师工作台</button>' : '') +
          '<button type="button" data-stage="pause">暂停弹幕</button>' +
          '<button type="button" data-stage="clear">清屏</button>' +
          '<button type="button" data-stage="close">退出</button>' +
        '</span>' +
      '</header>' +
      '<div class="cf-stage-body">' +
        '<div class="cf-stage-left">' +
          '<section class="cf-stage-q" id="cfStageQ" aria-label="当前题目与实时统计"><div class="cf-stage-q-empty">加载中…</div></section>' +
          (isTeacher
            ? '<form class="cf-stage-publish" id="cfStagePublish" hidden>' +
                '<div class="cf-stage-pub-head"><b>发布随堂题</b><span>发布后立即出现在大屏与学生端</span></div>' +
                '<textarea id="cfStageQStem" rows="2" maxlength="500" placeholder="题干，例如：需求分析阶段的核心产出是什么？"></textarea>' +
                '<textarea id="cfStageQOpts" rows="4" placeholder="选项，每行一个（A/B/C/D）&#10;需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea>' +
                '<div class="cf-stage-pub-row"><label>正确答案 <select id="cfStageQAns"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
                '<span class="cf-stage-pub-btns"><button type="button" class="ghost" data-stage="publishCancel">取消</button><button type="submit">发布题目</button></span></div>' +
              '</form>'
            : '') +
        '</div>' +
        '<section class="cf-stage-wall" aria-label="弹幕墙">' +
          '<div class="cf-stage-lanes" id="cfStageLanes" aria-hidden="true"></div>' +
          '<div class="cf-stage-foot">' +
            '<div class="cf-stage-feed" id="cfStageFeed"><span class="cf-stage-feed-empty">弹幕将在这里实时上墙…</span></div>' +
            '<form class="cf-stage-send" id="cfStageSend">' +
              '<input id="cfStageInput" type="text" maxlength="60" autocomplete="off" placeholder="' + (id ? "发一条弹幕（回车上墙）" : "进入课堂后可发送弹幕") + '" aria-label="发送弹幕"' + (id ? "" : " disabled") + '>' +
              '<button type="submit"' + (id ? "" : " disabled") + '>上墙</button>' +
            '</form>' +
          '</div>' +
        '</section>' +
      '</div>' +
      '<p class="cf-stage-tip" id="cfStageTip">← → 切题 · F 隐藏顶栏 · Esc 退出</p>';
    document.body.appendChild(host);
    document.body.classList.add("cf-stage-open");

    var lanesEl = byId("cfStageLanes"), feedEl = byId("cfStageFeed"), cntEl = byId("cfStageCount"), qEl = byId("cfStageQ");
    var lanesN = (window.matchMedia && window.matchMedia("(max-width:700px)").matches) ? 4 : 8;
    var st = { open:true, paused:false, count:0, lanes:lanesN, free:[], lastDm:0, poll:null, pull:null, feed:[], hud:true, onKey:null,
      qs:[], qid:null, qIndex:-1 };
    for(var i = 0; i < st.lanes; i++) st.free.push(0);
    state.stage = st;

    function pushFeed(name, text){
      st.feed.unshift({ name: name, text: text });
      if(st.feed.length > 6) st.feed.pop();
      feedEl.innerHTML = st.feed.map(function(m){
        return '<span class="cf-stage-feed-item"><b style="--c:' + avatarColor(m.name) + '">' + esc(m.name) + '</b>' + esc(m.text) + '</span>';
      }).join("");
    }
    function stageShoot(name, text, kind){
      if(!st.open || st.paused) return;
      var now = Date.now();
      var lane = pickLane(st.free, now);
      var dur = Math.max(9, Math.min(16, 9 + String(text).length * 0.16));
      st.free[lane] = now + dur * 480;
      var pill = document.createElement("div");
      pill.className = "cf-stage-pill" + (kind === "teacher" ? " is-teacher" : "");
      pill.style.top = (4 + lane * (80 / st.lanes)) + "%";
      pill.style.animationDuration = dur + "s";
      pill.style.setProperty("--c", avatarColor(name));
      pill.innerHTML = '<i class="cf-stage-ava">' + esc(initialOf(name)) + '</i>' +
        '<b class="cf-stage-nick">' + esc(name) + '</b><span class="cf-stage-text">' + esc(text) + '</span>';
      lanesEl.appendChild(pill);
      if(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches){
        pill.classList.add("is-static");
        setTimeout(function(){ if(pill.parentNode) pill.remove(); }, 3200);
      } else {
        pill.addEventListener("animationend", function(){ pill.remove(); });
      }
      st.count++;
      cntEl.textContent = String(st.count);
      pushFeed(name, text);
      while(lanesEl.children.length > 60){ lanesEl.removeChild(lanesEl.firstChild); }
    }

    /* ---- 题目 + 实时统计（与弹幕同屏） ---- */
    function renderStageQ(q, data){
      if(!q){
        qEl.innerHTML = '<div class="cf-stage-q-empty">' +
          (id ? "暂无已发布题目" : "未进入课堂") +
          '<span>' + (id ? "教师在「互动」面板发布题目后，这里实时显示题干、选项与作答统计" : "请在教师端进入课堂后打开大屏，题目、统计与弹幕将实时汇聚") + '</span></div>';
        return;
      }
      var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      var opts = data ? data.opts : parseOptions(q.options);
      if(!opts.length) opts = ["A", "B", "C", "D"];
      var total = data ? data.total : 0;
      var maxCount = data ? Math.max.apply(null, data.counts.concat([1])) : 1;
      var optsHtml = opts.map(function(o, i){
        var isAns = data && data.ansIdx !== undefined && i === data.ansIdx;
        var cnt = data ? data.counts[i] : null;
        var pct = data && total ? Math.round(cnt * 100 / total) : 0;
        var w = data && total ? Math.max(0, Math.round(cnt * 100 / maxCount)) : 0;
        return '<div class="cf-stage-opt' + (isAns ? " is-correct" : "") + '">' +
          '<span class="cf-stage-opt-key">' + letters.charAt(i) + '</span>' +
          '<div class="cf-stage-opt-main"><div class="cf-stage-opt-label"><span class="cf-stage-opt-text">' + esc(o) + '</span>' +
            (data ? '<b>' + cnt + ' 人（' + pct + '%）' + (isAns ? ' ✓' : '') + '</b>' : '') + '</div>' +
            (data ? '<div class="cf-stage-opt-bar"><i style="width:' + w + '%"></i></div>' : '') + '</div></div>';
      }).join("");
      var kpis = data
        ? '<div class="cf-stage-kpis">' +
            '<div><span>作答</span><b>' + total + '</b><i>份</i></div>' +
            '<div><span>正确率</span><b>' + (data.acc !== null ? data.acc + "%" : "—") + '</b></div>' +
            '<div><span>完成率</span><b>' + (data.completion !== null ? data.completion + "%" : "—") + '</b></div>' +
          '</div>'
        : '<p class="cf-stage-q-note">' + (id && !isTeacher ? "实时统计仅教师端可见" : "正在获取作答统计…") + '</p>';
      qEl.innerHTML = '<div class="cf-stage-q-head"><span class="cf-stage-q-tag">当前题目</span>' +
          '<span class="cf-stage-q-id">#' + q.id + '</span>' +
          '<span class="cf-stage-q-pos">' + (st.qIndex + 1) + ' / ' + st.qs.length + '</span>' +
          '<span class="cf-stage-q-nav">' +
            '<button type="button" data-stage="prev"' + (st.qIndex <= 0 ? " disabled" : "") + ' aria-label="上一题">‹</button>' +
            '<button type="button" data-stage="next"' + (st.qIndex >= st.qs.length - 1 ? " disabled" : "") + ' aria-label="下一题">›</button>' +
          '</span></div>' +
        '<div class="cf-stage-q-stem">' + esc(q.stem) + '</div>' +
        '<div class="cf-stage-qopts">' + optsHtml + '</div>' + kpis +
        '<div class="cf-stage-q-foot">数据每 2 秒自动刷新 · 用 ‹ › 或 ← → 切换题目</div>';
    }
    function refreshStageQ(){
      if(!st.qs.length){ renderStageQ(null, null); return Promise.resolve(); }
      if(st.qIndex < 0 || st.qIndex >= st.qs.length) st.qIndex = st.qs.length - 1;
      var q = st.qs[st.qIndex];
      st.qid = q.id;
      if(!(id && isTeacher && cloud())){
        renderStageQ(q, null);
        return Promise.resolve();
      }
      return Promise.all([
        cloud().fetchAnswers(q.id).catch(function(){ return []; }),
        cloud().fetchQuestionAnswer(q.id).catch(function(){ return null; })
      ]).then(function(res){
        if(!state.stage || state.stage !== st || String(st.qid) !== String(q.id)) return;
        var rows = res[0] || [], ans = res[1];
        var opts = parseOptions(q.options);
        if(!opts.length) opts = ["A", "B", "C", "D"];
        var counts = opts.map(function(){ return 0; });
        rows.forEach(function(r){ var i = parseInt(r.choice, 10); if(i >= 0 && i < counts.length) counts[i]++; });
        var ansIdx = ans ? parseInt(ans.answer_index, 10) : -1;
        if(isNaN(ansIdx)) ansIdx = -1;
        var total = rows.length;
        var correct = (ansIdx >= 0 && ansIdx < counts.length) ? counts[ansIdx] : null;
        var acc = (correct !== null && total) ? Math.round(correct * 100 / total) : null;
        var rosterSize = (state.roster && state.roster.学生) ? state.roster.学生.length : 0;
        var completion = rosterSize ? Math.round(total * 100 / rosterSize) : null;
        renderStageQ(q, { opts: opts, counts: counts, ansIdx: ansIdx, total: total, acc: acc, completion: completion });
      });
    }
    function loadStageQuestions(){
      if(!(id && cloud() && id.room)){ renderStageQ(null, null); return Promise.resolve(); }
      return cloud().fetchQuestions(0).then(function(rows){
        if(!state.stage || state.stage !== st) return;
        st.qs = (rows || []).slice().sort(function(a, b){ return a.id - b.id; });
        var idx = -1;
        if(st.qid !== null){
          for(var k = 0; k < st.qs.length; k++){ if(String(st.qs[k].id) === String(st.qid)){ idx = k; break; } }
        }
        if(idx < 0) idx = st.qs.length - 1;
        st.qIndex = idx < 0 ? -1 : idx;
      }).catch(function(){}).then(refreshStageQ);
    }

    function startSource(){
      if(id && cloud() && id.room){
        var pull = function(first){
          return cloud().fetchDanmaku(first ? 0 : st.lastDm, 100).then(function(rows){
            if(!state.stage || state.stage !== st) return;
            if(!rows || !rows.length) return;
            rows.forEach(function(r){
              if(r.id <= st.lastDm) return;
              st.lastDm = Math.max(st.lastDm, r.id);
              if(r.visible !== false && r.content) stageShoot(r.nickname || "同学", r.content, r.nickname === who && isTeacher ? "teacher" : "");
            });
          }).catch(function(){});
        };
        st.pull = function(){ return pull(false); };
        pull(true);
        loadStageQuestions();
        st.poll = setInterval(function(){ pull(false); loadStageQuestions(); }, 2000);
      } else {
        renderStageQ(null, null);
      }
    }
    startSource();

    host.addEventListener("click", function(e){
      var b = e.target.closest ? e.target.closest("[data-stage]") : null;
      if(!b) return;
      var a = b.getAttribute("data-stage");
      if(a === "close"){ closeDanmakuStage(); }
      else if(a === "clear"){
        lanesEl.innerHTML = "";
        st.count = 0; cntEl.textContent = "0";
        st.feed = []; feedEl.innerHTML = '<span class="cf-stage-feed-empty">弹幕将在这里实时上墙…</span>';
        for(var k = 0; k < st.lanes; k++) st.free[k] = 0;
      }
      else if(a === "pause"){
        st.paused = !st.paused;
        b.textContent = st.paused ? "继续弹幕" : "暂停弹幕";
        b.classList.toggle("on", st.paused);
      }
      else if(a === "desk"){ closeDanmakuStage(); openTeacherPanel(id); }
      else if(a === "publish"){
        var pf = byId("cfStagePublish");
        if(pf){ pf.hidden = !pf.hidden; if(!pf.hidden){ var stemI = byId("cfStageQStem"); if(stemI) stemI.focus(); } }
      }
      else if(a === "publishCancel"){ var pf2 = byId("cfStagePublish"); if(pf2) pf2.hidden = true; }
      else if(a === "prev"){ if(st.qIndex > 0){ st.qIndex--; refreshStageQ(); } }
      else if(a === "next"){ if(st.qIndex < st.qs.length - 1){ st.qIndex++; refreshStageQ(); } }
    });
    byId("cfStageSend").addEventListener("submit", function(e){
      e.preventDefault();
      var inp = byId("cfStageInput");
      var v = inp.value.trim();
      if(!v) return;
      if(!id || !cloud()){ toast("请先在教师端进入课堂后再发送弹幕", "warn"); return; }
      inp.value = "";
      if(st.paused){ toast("弹幕已暂停，点「继续弹幕」后上墙", "warn"); return; }
      cloud().sendDanmaku(v).then(function(){
        if(st.pull) st.pull();
        toast("已发送弹幕：同步到弹幕管理台与学生端");
        inp.focus();
      }).catch(function(err){
        toast("发送失败：" + ((err && err.message) || "未知错误"), "warn");
        inp.focus();
      });
    });
    var pubForm = byId("cfStagePublish");
    if(pubForm){
      pubForm.addEventListener("submit", function(e){
        e.preventDefault();
        var stemEl = byId("cfStageQStem"), optsEl = byId("cfStageQOpts"), ansEl = byId("cfStageQAns");
        var stem = stemEl.value.trim();
        if(!stem){ toast("请输入题干", "warn"); stemEl.focus(); return; }
        var list = optsEl.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项（每行一个）", "warn"); optsEl.focus(); return; }
        cloud().publishQuestion({ stem: stem, options: list, answer_index: ansEl.value }).then(function(){
          stemEl.value = ""; optsEl.value = ""; ansEl.value = "0";
          pubForm.hidden = true;
          st.qid = null;                       // 发布后自动切到最新题目
          loadStageQuestions();
          toast("题目已发布，已切到新题");
        }).catch(function(err){ toast((err && err.message) || "发布失败", "warn"); });
      });
    }
    st.onKey = function(e){
      if(!state.stage || !state.stage.open) return;
      if(e.key === "Escape"){ closeDanmakuStage(); return; }
      var tag = (e.target && e.target.tagName) || "";
      if(tag === "INPUT" || tag === "TEXTAREA") return;
      if(e.key === "f" || e.key === "F"){
        st.hud = !st.hud;
        host.classList.toggle("hud-off", !st.hud);
      }
      if(e.key === "ArrowLeft" && st.qIndex > 0){ st.qIndex--; refreshStageQ(); }
      if(e.key === "ArrowRight" && st.qIndex < st.qs.length - 1){ st.qIndex++; refreshStageQ(); }
    };
    document.addEventListener("keydown", st.onKey);
  }
  function closeDanmakuStage(){
    var host = byId("cfStage");
    var st = state.stage;
    if(st){
      if(st.poll) clearInterval(st.poll);
      if(st.demo) clearInterval(st.demo);
      if(st.onKey) document.removeEventListener("keydown", st.onKey);
    }
    state.stage = null;
    if(host) host.remove();
    document.body.classList.remove("cf-stage-open");
  }

  /* ---------------- 练习入口 ---------------- */
  function openPractice(){
    var titles = [
      "信息系统与智能体概述", "规划与可行性", "需求分析", "总体设计与架构",
      "知识库与提示词", "记忆与多模态", "工作流与多智能体", "低代码与 AI 编程", "实施测试与项目管理"
    ];
    var cards = titles.map(function(t, i){
      var n = i + 1 < 10 ? "0" + (i + 1) : String(i + 1);
      return '<a class="cf-practice-card" href="' + baseHref() + 'ch' + n + '.html"><b>第 ' + n + " 章</b>" + esc(t) + "</a>";
    }).join("");
    var body =
      '<p class="cf-sub">九章练习与实验入口均来自教材现有页面，点击即可打开。</p>' +
      '<div class="cf-practice-grid">' + cards +
        '<a class="cf-practice-card" href="' + baseHref() + 'lab-redesign.html"><b>实验体系</b>抗 AI 代做四机制</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + 'project-packs.html"><b>场景项目包</b>三套贯穿式项目</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + '课程实验环境.html"><b>实验环境</b>平台与工具说明</a>' +
      "</div>";
    openModal("练习入口", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }

  /* ---------------- 启动 ---------------- */
  document.addEventListener("DOMContentLoaded", function(){
    var local = loadLocal();
    if(local) state.roster = local;
    else loadFromRepo(true).catch(function(){});
    initDock();
    if(cloud() && cloud().getIdentity()){
      cloud().ready().then(startLiveSync).catch(function(){});
    }
  });

  /* 未归档提醒：教师离堂前若未归档，浏览器会弹出确认（FR-13） */
  window.addEventListener("beforeunload", function(e){
    var id = liveIdentity();
    if(id && id.role === "teacher" && !state.archived){
      e.preventDefault();
      e.returnValue = "";
    }
  });

  /* 供自动化检查使用 */
  window.ClassFlow = {
    parseText: parseRosterText,
    guessMapping: guessMapping,
    validateRoster: validateRoster,
    rosterJson: rosterJson,
    wilson95: wilson95,
    evaluateClues: evaluateClues,
    lastArchiveFiles: function(){ return state.lastArchiveFiles || null; },
    lastArchive: function(){ return state.lastArchive || null; },
    hmacHex: function(keyBytes, text){ return hmacHex(keyBytes, text); },
    hashId: function(keyBytes, text){ return hashId(keyBytes, text); },
    getRoster: function(){ return state.roster; }
  };
})();
