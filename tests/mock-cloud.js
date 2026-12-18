/* 本地 mock 云端（测试 / 演示专用）：实现 classflow.js 调用的 ClassFlowCloud 接口。
   数据存 localStorage（cf_mock_state_v1），同浏览器多窗口共享 → 可做「教师端/学生端双窗口」联调。
   默认空数据：不保留上次演示 / 测试的题目、选项、作答、弹幕。
   需要示例题库时，由教师端按钮或测试脚本显式调用 ClassFlowCloud.__loadDemo()。
   不连接任何线上服务。 */
(function(){
  var KEY = "cf_mock_state_v2";
  var LEGACY_KEY = "cf_mock_state_v1";
  /* 以 ?fresh=1 打开（一键启动器每次带）：清空上次演示留下的所有 cf_* / isad_classflow_* 键，只清一次并抹掉查询串 */
  try {
    if(/[?&]fresh=1(&|$)/.test(location.search)){
      for(var i = localStorage.length - 1; i >= 0; i--){
        var k = localStorage.key(i);
        if(k && (k.indexOf("cf_") === 0 || k.indexOf("isad_classflow_") === 0)) localStorage.removeItem(k);
      }
      if(window.history && history.replaceState) history.replaceState(null, "", location.pathname);
    }
  } catch(e){}
  /* 旧键（v1）一律丢弃；本键超过 2 小时也视为上一场残留，自动清空 */
  try {
    localStorage.removeItem(LEGACY_KEY);
    var raw0 = localStorage.getItem(KEY);
    if(raw0){
      var st0 = JSON.parse(raw0);
      if(!st0 || !st0.savedAt || (Date.now() - st0.savedAt > 2 * 3600 * 1000)) localStorage.removeItem(KEY);
    }
  } catch(e){}
  var EMPTY = { questions: [], answerIndex: {}, answers: [], danmaku: [] };
  /* 演示题库（仅在显式调用 __loadDemo 时载入；来自 tests/fixtures 的虚构数据） */
  var DEMO = {
    questions: [
  {
    "id": 1,
    "room": "ISAD",
    "stem": "以下哪一项属于信息系统可行性分析的维度？",
    "options": [
      "界面美观度",
      "经济可行性",
      "代码风格",
      "图标设计"
    ],
    "created_at": "2026-12-19T09:01:00+08:00"
  },
  {
    "id": 2,
    "room": "ISAD",
    "stem": "需求规格说明书主要描述下列哪一项？",
    "options": [
      "系统如何编码",
      "数据库选型",
      "系统应当做什么",
      "服务器型号"
    ],
    "created_at": "2026-12-19T09:02:00+08:00"
  },
  {
    "id": 3,
    "room": "ISAD",
    "stem": "在 UML 中，用例图主要用来描述？",
    "options": [
      "参与者与系统的关系",
      "类的属性与方法",
      "对象的瞬时快照",
      "消息的先后顺序"
    ],
    "created_at": "2026-12-19T09:03:00+08:00"
  },
  {
    "id": 4,
    "room": "ISAD",
    "stem": "下列哪一项不是非功能需求？",
    "options": [
      "响应时间",
      "吞吐量",
      "可用性",
      "登录按钮颜色"
    ],
    "created_at": "2026-12-19T09:04:00+08:00"
  },
  {
    "id": 5,
    "room": "ISAD",
    "stem": "数据库规范化中，3NF 主要消除的是？",
    "options": [
      "重复记录",
      "传递依赖",
      "冗余索引",
      "无效连接"
    ],
    "created_at": "2026-12-19T09:05:00+08:00"
  }
],
    answerIndex: {"1": 1, "2": 2, "3": 0, "4": 3, "5": 1},
    answers: [{"id": 1, "question_id": 1, "display_name": "张伟", "choice": 1, "created_at": "2026-12-19T10:01:00+08:00"}, {"id": 2, "question_id": 2, "display_name": "张伟", "choice": 2, "created_at": "2026-12-19T10:02:00+08:00"}, {"id": 3, "question_id": 3, "display_name": "张伟", "choice": 0, "created_at": "2026-12-19T10:03:00+08:00"}, {"id": 4, "question_id": 1, "display_name": "李娜", "choice": 0, "created_at": "2026-12-19T10:04:00+08:00"}, {"id": 5, "question_id": 2, "display_name": "李娜", "choice": 1, "created_at": "2026-12-19T10:05:00+08:00"}, {"id": 6, "question_id": 3, "display_name": "李娜", "choice": 1, "created_at": "2026-12-19T10:06:00+08:00"}, {"id": 7, "question_id": 1, "display_name": "王强", "choice": 1, "created_at": "2026-12-19T10:07:00+08:00"}, {"id": 8, "question_id": 2, "display_name": "王强", "choice": 0, "created_at": "2026-12-19T10:08:00+08:00"}, {"id": 9, "question_id": 3, "display_name": "王强", "choice": 0, "created_at": "2026-12-19T10:09:00+08:00"}, {"id": 10, "question_id": 1, "display_name": "赵敏", "choice": 1, "created_at": "2026-12-19T10:10:00+08:00"}, {"id": 11, "question_id": 1, "display_name": "陈晨", "choice": 0, "created_at": "2026-12-19T10:11:00+08:00"}, {"id": 12, "question_id": 2, "display_name": "陈晨", "choice": 0, "created_at": "2026-12-19T10:12:00+08:00"}, {"id": 13, "question_id": 1, "display_name": "刘洋", "choice": 1, "created_at": "2026-12-19T10:13:00+08:00"}, {"id": 14, "question_id": 2, "display_name": "刘洋", "choice": 2, "created_at": "2026-12-19T10:14:00+08:00"}, {"id": 15, "question_id": 3, "display_name": "刘洋", "choice": 0, "created_at": "2026-12-19T10:15:00+08:00"}, {"id": 16, "question_id": 4, "display_name": "刘洋", "choice": 0, "created_at": "2026-12-19T10:16:00+08:00"}, {"id": 17, "question_id": 5, "display_name": "刘洋", "choice": 0, "created_at": "2026-12-19T10:17:00+08:00"}, {"id": 18, "question_id": 1, "display_name": "周杰", "choice": 2, "created_at": "2026-12-19T10:18:00+08:00"}, {"id": 19, "question_id": 4, "display_name": "周杰", "choice": 0, "created_at": "2026-12-19T10:19:00+08:00"}, {"id": 20, "question_id": 5, "display_name": "周杰", "choice": 1, "created_at": "2026-12-19T10:20:00+08:00"}],
    danmaku: [
      { id: 1, nickname: "张伟", content: "这个知识点考吗？", visible: true, created_at: "2026-12-19T10:00:00+08:00" },
      { id: 2, nickname: "李娜", content: "老师再讲一遍第 3 题", visible: true, created_at: "2026-12-19T10:01:00+08:00" }
    ]
  };
  function load(){
    try { var s = localStorage.getItem(KEY); if(s) return JSON.parse(s); } catch(e){}
    return JSON.parse(JSON.stringify(EMPTY));
  }
  function save(st){ try { st.savedAt = Date.now(); localStorage.setItem(KEY, JSON.stringify(st)); } catch(e){} }
  function maxId(arr){ return arr.reduce(function(m, x){ return Math.max(m, x.id); }, 0); }
  function rows(arr){ return arr.map(function(x){ return Object.assign({}, x); }); }

  var identity = null, tc = "";

  window.ClassFlowCloud = {
    config: { defaultRoom: "ISAD", pollMs: 2000 },
    ready: function(){ return Promise.resolve(); },
    getIdentity: function(){ return identity; },
    setIdentity: function(role, room, name){ identity = { role: role, room: room || "ISAD", nickname: name }; },
    clearIdentity: function(){ identity = null; },
    hasTeacherCode: function(){ return !!tc; },
    setTeacherCode: function(v){ tc = String(v || "").trim(); return !!tc; },
    checkTeacherCode: function(v){ return !!tc && String(v || "").trim() === tc; },

    fetchDanmaku: function(since, limit){
      var st = load();
      var r = st.danmaku.filter(function(x){ return x.id > (since || 0); });
      return Promise.resolve(rows(r.slice(0, limit || 100)));
    },
    sendDanmaku: function(text){
      if(!identity) return Promise.reject(new Error("请先进入课堂"));
      var t = String(text || "").trim();
      if(!t) return Promise.reject(new Error("弹幕不能为空"));
      var st = load();
      st.danmaku.push({ id: maxId(st.danmaku) + 1, nickname: identity.nickname, content: t, visible: true, created_at: new Date().toISOString() });
      save(st);
      return Promise.resolve(true);
    },
    hideDanmaku: function(id){
      var st = load();
      st.danmaku.forEach(function(x){ if(String(x.id) === String(id)) x.visible = false; });
      save(st);
      return Promise.resolve(true);
    },

    fetchQuestions: function(since){
      var st = load();
      return Promise.resolve(rows(st.questions.filter(function(x){ return x.id > (since || 0); })));
    },
    publishQuestion: function(q){
      var st = load();
      var item = { id: maxId(st.questions) + 1, room: "ISAD", stem: q.stem, options: q.options, created_at: new Date().toISOString() };
      st.questions.push(item);
      st.answerIndex[String(item.id)] = parseInt(q.answer_index, 10);
      save(st);
      return Promise.resolve({ id: item.id });
    },
    withdrawQuestion: function(id){
      var st = load();
      st.questions = st.questions.filter(function(x){ return String(x.id) !== String(id); });
      save(st);
      return Promise.resolve(true);
    },
    fetchQuestionAnswer: function(id){
      if(!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可查看标准答案"));
      var st = load();
      var q = st.questions.filter(function(x){ return String(x.id) === String(id); })[0];
      if(!q) return Promise.reject(new Error("题目不存在"));
      return Promise.resolve({ id: q.id, options: q.options, answer_index: st.answerIndex[String(q.id)], explanation: null });
    },

    fetchAnswers: function(qid){
      if(!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可查看作答统计"));
      var st = load();
      return Promise.resolve(rows(st.answers.filter(function(x){ return String(x.question_id) === String(qid); })));
    },
    submitAnswer: function(qid, choice){
      if(!identity) return Promise.reject(new Error("请先进入课堂"));
      var st = load();
      var dup = st.answers.some(function(x){ return String(x.question_id) === String(qid) && x.display_name === identity.nickname; });
      if(dup) return Promise.reject(new Error("已提交过该题"));
      st.answers.push({ id: maxId(st.answers) + 1, question_id: parseInt(qid, 10), display_name: identity.nickname,
                        choice: parseInt(choice, 10), created_at: new Date().toISOString() });
      save(st);
      return Promise.resolve(true);
    },
    __loadDemo: function(){ save(JSON.parse(JSON.stringify(DEMO))); return true; },
    __reset: function(){ save(JSON.parse(JSON.stringify(EMPTY))); return true; },
    poll: function(task, ms){
      var stopped = false;
      function run(){ if(stopped) return; try { task(); } catch(e){} }
      run();
      var timer = setInterval(run, ms || 2000);
      return function(){ stopped = true; clearInterval(timer); };
    }
  };
})();
