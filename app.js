/* 小升初学习工作台 · 主逻辑 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var STORE_KEY = 'xuexi_workbench_v1';
  var BACKUP_KEY = 'xuexi_workbench_v1_backup';
  var PENDING_KEY = 'xuexi_workbench_pending';
  var BANK = window.QUESTION_BANK || [];
  var SETS = window.SETS || [];
  var REWARDS = window.REWARDS || [];
  var PET_FOODS = window.PET_FOODS || [];
  var PROMPTS = window.COMPOSITION_PROMPTS || [];

  /* ---------- 云同步 ---------- */
  var cloud = null;
  var cloudUser = null;
  var cloudTimer = null;
  var cloudSaving = false;
  var cloudSuppress = false;
  var cloudRev = 0;
  var pushedRev = 0;
  var cloudFailCount = 0;

  var SUBJECTS = {
    math: { name: '数学', icon: '🧮', color: 'math' },
    chinese: { name: '语文', icon: '📖', color: 'chinese' },
    english: { name: '英语', icon: '🔤', color: 'english' },
    science: { name: '科普', icon: '🔬', color: 'science' },
    composition: { name: '作文', icon: '✍️', color: 'composition' },
    shengchu: { name: '小升初', icon: '🎓', color: 'shengchu' }
  };
  var VIEW_META = {
    dashboard: { title: '今日总览', crumb: '学习专区 / 今日总览' },
    math: { title: '数学', crumb: '学习专区 / 数学' },
    chinese: { title: '语文', crumb: '学习专区 / 语文' },
    english: { title: '英语', crumb: '学习专区 / 英语' },
    shengchu: { title: '小升初', crumb: '学习专区 / 小升初' },
    composition: { title: '作文专项', crumb: '学习专区 / 作文专项' },
    science: { title: '科普天地', crumb: '学习专区 / 科普天地' },
    wrong: { title: '错题本', crumb: '辅助功能 / 错题本' },
    rewards: { title: '奖励中心', crumb: '辅助功能 / 奖励中心' },
    pet: { title: '宠物中心', crumb: '辅助功能 / 宠物中心' },
    calendar: { title: '打卡日历', crumb: '辅助功能 / 打卡日历' }
  };
  var CAT_TABS = {
    math: ['单元闯关', '计算练习', '考点专项', '单元测', '期末测'],
    chinese: ['字词巩固', '单元考点', '短文阅读', '考点专项', '单元测', '期末测'],
    english: ['单词巩固', '单元考点', '短文阅读', '知识闯关', '单元测', '期末测'],
    science: ['知识闯关', '期末测'],
    shengchu: ['模拟卷']
  };

  /* ---------- 日期与工具 ---------- */
  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function parseYmd(s) {
    var p = String(s).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function dayDiff(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
  function today() { return ymd(new Date()); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normalize(s) {
    return String(s == null ? '' : s).trim().toLowerCase()
      .replace(/[\s，。、；：！？“”"'\u2018\u2019]/g, '');
  }
  function icon(name, cls) { return '<svg class="icon ' + (cls || '') + '"><use href="#i-' + name + '"/></svg>'; }
  function shuffle(a) {
    var r = a.slice();
    for (var i = r.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)); var t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }

  /* ---------- 状态 ---------- */
  function defaultState() {
    return {
      points: 0, totalEarned: 0,
      wrong: [], redeemed: [],
      stats: { answered: 0, correct: 0, bySubject: {} },
      daily: {}, streak: 0, lastCheck: '',
      pet: { name: '小豆', exp: 0, hunger: 60, happiness: 70, logs: [] },
      progress: {}, essays: {},
      settings: {},
      updatedAt: 0
    };
  }
  function load() {
    var s = null;
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) s = JSON.parse(raw);
    } catch (e) {}
    if (!s || typeof s !== 'object') {
      try {
        var bk = localStorage.getItem(BACKUP_KEY);
        if (bk) s = JSON.parse(bk);
      } catch (e2) {}
    }
    if (!s || typeof s !== 'object') return defaultState();
    var d = defaultState();
    for (var k in d) if (!Object.prototype.hasOwnProperty.call(s, k)) s[k] = d[k];
    if (!s.pet || typeof s.pet !== 'object') s.pet = d.pet;
    for (var k2 in d.pet) if (!Object.prototype.hasOwnProperty.call(s.pet, k2)) s.pet[k2] = d.pet[k2];
    return s;
  }

  // 同步双写主键 + 备份：关机/强制退出时进度不会丢
  function flushLocal() {
    try {
      var json = JSON.stringify(state);
      localStorage.setItem(STORE_KEY, json);
      localStorage.setItem(BACKUP_KEY, json);
      return true;
    } catch (e) {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e2) {}
      return false;
    }
  }
  function markPending() {
    try { localStorage.setItem(PENDING_KEY, '1'); } catch (e) {}
  }
  function clearPending() {
    try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
  }
  function isPending() {
    try { return localStorage.getItem(PENDING_KEY) === '1'; } catch (e) { return false; }
  }

  function save() {
    if (!flushLocal()) toast('本地保存失败，请检查浏览器存储权限', 'warn');
    cloudRev++;
    if (cloud && cloudUser) markPending();
    scheduleCloudSave();
  }
  var state = load();
  // 若主存储损坏、刚从备份恢复，立即写回主键，避免下次仍读损坏数据
  flushLocal();
  var currentView = 'dashboard';
  var currentTab = {};
  var wrongFilter = 'all';
  var calOffset = 0;
  var quiz = null;

  function level() { return Math.floor(state.totalEarned / 150) + 1; }
  function petLevel() { return Math.floor(state.pet.exp / 60) + 1; }
  function ensureDaily(key) {
    key = key || today();
    if (!state.daily[key]) state.daily[key] = { answered: 0, correct: 0, points: 0, checked: false };
    return state.daily[key];
  }
  function todayData() { return ensureDaily(today()); }

  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    $('toastWrap').appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; }, 2200);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2600);
  }

  /* ---------- 云同步实现 ---------- */
  function initCloud() {
    var cfg = window.WORKBUDDY_CLOUD_CONFIG;
    if (!window.WorkBuddyCloud || !cfg) return false;
    try {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey
      });
      return true;
    } catch (e) {
      cloud = null;
      return false;
    }
  }

  function updateSyncUI(text) {
    var btn = $('syncBtn');
    var foot = $('syncFoot');
    if (!btn) return;
    var label = text;
    if (!label) {
      if (!cloud) label = '云端不可用';
      else if (cloudUser) label = '已同步';
      else label = '登录';
    }
    btn.textContent = label;
    if (btn.classList) btn.classList.toggle('synced', !!cloudUser);
    btn.title = cloudUser ? '点击可退出云同步登录' : '使用 WorkBuddy 账号登录并同步进度';
    if (foot) foot.textContent = cloudUser ? '进度已开启云同步' : '登录后可跨设备同步';
  }

  function scheduleCloudSave() {
    if (!cloud || !cloudUser || cloudSuppress) return;
    clearTimeout(cloudTimer);
    var delay = cloudFailCount > 0 ? Math.min(30000, 1000 * Math.pow(2, cloudFailCount)) : 900;
    cloudTimer = setTimeout(function () { cloudTimer = null; pushCloud(); }, delay);
  }

  function normalizeState(s) {
    var d = defaultState();
    if (!s || typeof s !== 'object') return d;
    for (var k in d) if (!Object.prototype.hasOwnProperty.call(s, k)) s[k] = d[k];
    if (!s.pet || typeof s.pet !== 'object') s.pet = d.pet;
    for (var k2 in d.pet) if (!Object.prototype.hasOwnProperty.call(s.pet, k2)) s.pet[k2] = d.pet[k2];
    return s;
  }

  async function pushCloud() {
    if (!cloud || !cloudUser || cloudSaving) return;
    cloudSaving = true;
    var rev = cloudRev;
    updateSyncUI('同步中…');
    try {
      var payload = JSON.parse(JSON.stringify(state));
      payload.updatedAt = Date.now();
      state.updatedAt = payload.updatedAt;
      flushLocal();
      var res = await cloud.database.from('learning_progress').upsert({
        state: payload,
        updated_at: new Date(payload.updatedAt).toISOString()
      }, { onConflict: 'owner_id' });
      if (res.error) throw res.error;
      cloudFailCount = 0;
      pushedRev = rev;
      // 只有推送期间没有新改动时才清除待同步标记，否则保留并继续推送
      if (cloudRev === rev) clearPending();
      updateSyncUI('已同步');
    } catch (e) {
      // 失败或关机中断：保留待同步标记，下次打开自动补传
      markPending();
      cloudFailCount++;
      updateSyncUI('待同步');
      toast('进度已存本机，联网后自动补传', 'warn');
    } finally {
      cloudSaving = false;
      if (isPending() && cloudRev > pushedRev) scheduleCloudSave();
    }
  }

  async function pullCloud() {
    if (!cloud || !cloudUser) return;
    updateSyncUI('同步中…');
    try {
      var res = await cloud.database.from('learning_progress').select('state, updated_at').maybeSingle();
      if (res.error) throw res.error;
      var row = res.data;
      if (!row) {
        await pushCloud();
        return;
      }
      var remoteTime = row.updated_at ? new Date(row.updated_at).getTime() : 0;
      var localTime = state.updatedAt || 0;
      if (remoteTime > localTime) {
        state = normalizeState(JSON.parse(JSON.stringify(row.state || {})));
        state.updatedAt = remoteTime;
        clearPending();
        cloudFailCount = 0;
        cloudSuppress = true;
        flushLocal();
        cloudSuppress = false;
        renderChrome();
        renderView();
        toast('已同步云端最新进度', 'good');
      } else if (localTime > remoteTime || isPending()) {
        await pushCloud();
      }
      updateSyncUI('已同步');
    } catch (e) {
      updateSyncUI('同步失败');
      toast('读取云端进度失败，当前使用本机进度', 'warn');
    }
  }

  // 登录成功后：若上次退出/关机中断了云端同步，先补传本机进度，再拉取最新
  function onCloudUserReady(user) {
    if (!user) return;
    if (cloudUser && cloudUser.id === user.id) return;
    cloudUser = user;
    updateSyncUI('已同步');
    if (isPending()) {
      pushCloud().then(function () { pullCloud(); });
    } else {
      pullCloud();
    }
  }

  async function restoreAuth() {
    if (!cloud) return null;
    try {
      var url = new URL(location.href);
      if (!url.searchParams.has('code') && !url.searchParams.has('error')) {
        var s = await cloud.auth.getSession();
        return s.error ? null : (s.data || null);
      }
      var provider = url.searchParams.get('provider');
      if (provider !== 'workbuddy') {
        toast('登录回调无效，请重新登录', 'warn');
        return null;
      }
      if (typeof cloud.auth.handleWorkBuddyCallback !== 'function') {
        toast('登录组件暂不支持该方式，请刷新重试', 'warn');
        return null;
      }
      var cb = await cloud.auth.handleWorkBuddyCallback();
      if (cb.error) {
        toast(cb.error.message || '登录失败，请重试', 'warn');
        return null;
      }
      ['code', 'state', 'provider'].forEach(function (k) { url.searchParams.delete(k); });
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      return cb.data || null;
    } catch (e) {
      return null;
    }
  }

  async function startWorkBuddyLogin() {
    if (!cloud) {
      toast('云同步组件未加载，请联网后重试', 'warn');
      return;
    }
    try {
      var back = new URL(location.href);
      back.pathname = '/';
      ['code', 'state', 'provider'].forEach(function (k) { back.searchParams.delete(k); });
      var res = await cloud.auth.signInWithOAuth({
        provider: 'workbuddy',
        redirectTo: back.toString()
      });
      if (res.error) {
        toast(res.error.message || '登录失败，请重试', 'warn');
        return;
      }
      location.assign(res.data.url);
    } catch (e) {
      toast('登录失败，请重试', 'warn');
    }
  }

  async function signOutCloud() {
    if (!cloud) return;
    try {
      await cloud.auth.signOut();
      cloudUser = null;
      updateSyncUI('登录');
      toast('已退出云同步，进度仍保存在本机', 'good');
    } catch (e) {
      toast('退出登录失败，请重试', 'warn');
    }
  }

  function bindSyncButton() {
    var btn = $('syncBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (cloudUser) {
        if (window.confirm('退出云同步登录？本机进度仍会保留。')) signOutCloud();
      } else {
        startWorkBuddyLogin();
      }
    });
    // 退出/切后台/关机：先无条件同步落盘，再尽力把未同步进度推到云端。
    // 即便异步请求被系统中断，待同步标记仍在，下次打开会自动补传。
    function flushAndTryPush() {
      flushLocal();
      if (!cloud || !cloudUser || !isPending()) return;
      if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
      pushCloud();
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushAndTryPush();
    });
    window.addEventListener('pagehide', flushAndTryPush);
    window.addEventListener('beforeunload', flushAndTryPush);
  }

  /* ---------- 题库查询 ---------- */
  function resolveIds(setId, seen) {
    seen = seen || {};
    if (seen[setId]) return [];
    seen[setId] = true;
    var set = SETS.filter(function (s) { return s.id === setId; })[0];
    if (!set) return [];
    var sources = set.sources && set.sources.length ? set.sources : [setId];
    var out = [];
    sources.forEach(function (sid) {
      var nested = resolveIds(sid, seen);
      if (nested.length) out = out.concat(nested);
      else BANK.forEach(function (q) { if (q.setId === sid) out.push(q); });
    });
    return out;
  }
  function pickQuestions(setId, n) {
    n = n || 10;
    var pool = resolveIds(setId);
    var uniq = {}; var list = [];
    pool.forEach(function (q) { if (!uniq[q.id]) { uniq[q.id] = 1; list.push(q); } });
    if (list.length < n) {
      BANK.forEach(function (q) { if (!uniq[q.id]) { uniq[q.id] = 1; list.push(q); } });
    }
    return shuffle(list).slice(0, n);
  }
  function setById(id) {
    return SETS.filter(function (s) { return s.id === id; })[0] || { id: id, name: id, icon: '📘', color: 'math' };
  }
  function questionCount(setId) {
    var uniq = {};
    resolveIds(setId).forEach(function (q) { uniq[q.id] = 1; });
    return Object.keys(uniq).length;
  }

  /* ---------- 顶栏与导航 ---------- */
  function renderChrome() {
    $('sideLevel').textContent = level();
    $('sideStreak').textContent = state.streak;
    $('sidePoints').textContent = state.points;
    $('topStreak').textContent = state.streak;
    $('topPoints').textContent = state.points;
    $('wrongBadge').textContent = state.wrong.length;
    var d = new Date();
    var wk = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    $('todayText').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 · 周' + wk;
    var meta = VIEW_META[currentView] || VIEW_META.dashboard;
    $('pageTitle').textContent = meta.title;
    $('crumb').textContent = meta.crumb;
    Array.prototype.forEach.call(document.querySelectorAll('.nav-item'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === currentView);
    });
  }
  function navigate(view) {
    currentView = view;
    renderChrome();
    renderView();
    $('content').scrollTop = 0;
  }

  /* ---------- 页面渲染 ---------- */
  function renderView() {
    var c = $('content');
    switch (currentView) {
      case 'dashboard': c.innerHTML = viewDashboard(); break;
      case 'math': case 'chinese': case 'english': case 'science': case 'shengchu':
        c.innerHTML = viewSubject(currentView); break;
      case 'composition': c.innerHTML = viewComposition(); bindEssayInputs(); break;
      case 'wrong': c.innerHTML = viewWrong(); break;
      case 'rewards': c.innerHTML = viewRewards(); break;
      case 'pet': c.innerHTML = viewPet(); break;
      case 'calendar': c.innerHTML = viewCalendar(); break;
      default: c.innerHTML = viewDashboard();
    }
  }

  function viewDashboard() {
    var d = todayData();
    var hour = new Date().getHours();
    var greet = hour < 6 ? '夜深了，注意休息' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    var total = BANK.length;
    var acc = state.stats.answered ? Math.round(state.stats.correct / state.stats.answered * 100) : 0;
    var kpis = [
      { cls: 'blue', icon: 'check', label: '今日答题', value: d.answered, sub: '目标 30 题' },
      { cls: 'green', icon: 'chart', label: '累计正确率', value: acc + '%', sub: '累计 ' + state.stats.answered + ' 题' },
      { cls: 'orange', icon: 'coin', label: '可用积分', value: state.points, sub: '累计获得 ' + state.totalEarned },
      { cls: 'purple', icon: 'fire', label: '连续打卡', value: state.streak, sub: '天 · 坚持就是胜利' }
    ];
    var recommended = [
      { id: 'm-final-s1', label: '数学六上期末测', icon: '🧮', sub: '10题 · 综合检测' },
      { id: 'c-words-main', label: '语文字词巩固', icon: '📖', sub: '10题 · 基础过关' },
      { id: 'e-s2-u4', label: '英语六下 Unit 4', icon: '🔤', sub: '10题 · 单词巩固' },
      { id: 'science-nature', label: '科普自然科学', icon: '🔬', sub: '10题 · 开阔眼界' }
    ];
    var subjOrder = ['math', 'chinese', 'english', 'science'];
    var progressHtml = subjOrder.map(function (k) {
      var m = SUBJECTS[k];
      var done = 0, all = 0;
      SETS.forEach(function (s) {
        if (s.subject !== k || s.category === '单元测' || s.category === '期末测') return;
        all++;
        if (state.progress[s.id] && state.progress[s.id].attempts) done++;
      });
      var pct = all ? Math.round(done / all * 100) : 0;
      return '<div><div class="progress-row"><span class="chip ' + m.color + '">' + m.icon + ' ' + m.name + '</span>' +
        '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%;background:var(--' + (m.color === 'shengchu' ? 'primary' : m.color) + ')"></div></div>' +
        '<span class="progress-num">' + pct + '%</span></div></div>';
    }).join('');

    return '' +
      '<div class="hero"><div class="hero-left"><h2>' + greet + '，小小学习家 👋</h2>' +
      '<p>今天也要元气满满！题库共 ' + total + ' 道题，点下面任意按钮开始 10 题闯关。</p></div>' +
      '<div class="hero-actions"><button class="btn" data-action="start" data-set="m-final-s1">' + icon('play') + ' 数学热身</button>' +
      '<button class="btn ghost" data-action="nav" data-view="shengchu">小升初模拟</button>' +
      '<button class="btn ghost" data-action="nav" data-view="calendar">' + icon('calendar') + (d.checked ? ' 今日已打卡' : ' 去打卡') + '</button></div></div>' +

      '<div class="kpi-grid">' + kpis.map(function (k) {
        return '<div class="card kpi ' + k.cls + '"><div class="k-top"><span class="k-label">' + k.label + '</span>' +
          '<span class="k-icon">' + icon(k.icon) + '</span></div><div class="k-value">' + k.value + '</div><div class="k-sub">' + k.sub + '</div></div>';
      }).join('') + '</div>' +

      '<div class="section-title"><h2>今日推荐</h2><span class="hint">每轮 10 题 · 自动判分 · 错题自动收录</span></div>' +
      '<div class="grid g4">' + recommended.map(function (r) {
        return '<div class="card set-card"><div class="set-top"><div><div class="set-name">' + r.icon + ' ' + r.label + '</div>' +
          '<div class="set-desc">' + r.sub + '</div></div></div><div class="set-foot"><span class="tiny muted">推荐练习</span>' +
          '<button class="btn" data-action="start" data-set="' + r.id + '">开始</button></div></div>';
      }).join('') + '</div>' +

      '<div class="section-title"><h2>学科学习进度</h2><span class="hint">按已练习的单元统计</span></div>' +
      '<div class="card panel">' + progressHtml + '</div>' +

      '<div class="section-title"><h2>学习速览</h2></div>' +
      '<div class="grid g2">' +
      '<div class="card panel"><div class="panel-head"><h3>错题本</h3><span>答错的题会自动收进来</span></div>' +
      '<div class="task-item"><div class="task-dot" style="background:var(--red-soft)">📕</div><div class="t-main"><div class="t-title">待攻克错题 ' + state.wrong.length + ' 道</div>' +
      '<div class="t-sub">重做正确后自动移出错题本</div></div><button class="btn ghost" data-action="nav" data-view="wrong">去看看</button></div>' +
      '<div class="task-item"><div class="task-dot" style="background:var(--orange-soft)">🐣</div><div class="t-main"><div class="t-title">宠物 ' + esc(state.pet.name) + ' · Lv.' + petLevel() + '</div>' +
      '<div class="t-sub">喂食 ' + state.pet.logs.length + ' 次 · 心情 ' + state.pet.happiness + '</div></div><button class="btn ghost" data-action="nav" data-view="pet">去喂养</button></div></div>' +
      '<div class="card panel"><div class="panel-head"><h3>今日目标</h3><span>' + d.answered + ' / 30 题</span></div>' +
      '<div class="progress-row"><div class="progress-track"><div class="progress-fill" style="width:' + Math.min(100, d.answered / 30 * 100) + '%;background:var(--green)"></div></div>' +
      '<span class="progress-num">' + Math.min(100, Math.round(d.answered / 30 * 100)) + '%</span></div>' +
      '<p class="tiny muted" style="margin:14px 0 0">完成 30 题即可获得今日学习达人称号。积分可以兑换奖励，也可以喂养宠物哦！</p></div>' +
      '</div>';
  }

  function viewSubject(subject) {
    var meta = SUBJECTS[subject] || SUBJECTS.math;
    var tabs = CAT_TABS[subject] || ['单元闯关'];
    var active = currentTab[subject] || tabs[0];
    var sets = SETS.filter(function (s) { return s.subject === subject && s.category === active; });
    if (subject === 'math') {
      sets = SETS.filter(function (s) {
        if (s.subject !== 'math') return false;
        if (active === '单元闯关') return s.category === '单元闯关';
        return s.category === active;
      });
    }
    var totalQ = 0;
    SETS.forEach(function (s) { if (s.subject === subject) totalQ += questionCount(s.id); });
    var bannerDesc = {
      math: '人教版 · 六年级上下册（2026秋 / 2027春新教材）',
      chinese: '统编版 · 六年级上下册（2026秋 / 2027春新教材）',
      english: '人教精通版 · 六年级上下册（2026秋 / 2027春新教材）',
      science: '课外科普拓展，边玩边学',
      shengchu: '语数英全科综合模拟，冲刺小升初'
    };
    return '' +
      '<div class="subject-banner ' + meta.color + '"><div class="sb-left"><div class="sb-icon">' + meta.icon + '</div>' +
      '<div><h2>' + (VIEW_META[subject] ? VIEW_META[subject].title : meta.name) + '学习专区</h2>' +
      '<p>' + (bannerDesc[subject] || '') + ' · 共 ' + totalQ + ' 道可选题</p></div></div>' +
      '<button class="btn ' + (subject === 'shengchu' ? 'purple' : '') + '" data-action="start" data-set="' +
      (subject === 'shengchu' ? 'sc-mock-mix' : subject === 'science' ? 'sc-final' : ({ math: 'm-final-all', chinese: 'c-final-all', english: 'e-final-all' }[subject] || 'm-final-all')) + '">' + icon('play') + ' 综合挑战</button></div>' +

      '<div class="tabs">' + tabs.map(function (t) {
        return '<button class="tab' + (t === active ? ' active' : '') + '" data-action="tab" data-subject="' + subject + '" data-tab="' + t + '">' + t + '</button>';
      }).join('') + '</div>' +

      '<div class="subhead"><div><h2>' + active + '</h2><p>共 ' + sets.length + ' 个练习 · 每轮随机抽取 10 道题</p></div></div>' +

      (sets.length ? '<div class="grid g3">' + sets.map(function (s) {
        var pr = state.progress[s.id] || { attempts: 0, best: 0 };
        var cnt = questionCount(s.id);
        var pct = pr.best ? Math.round(pr.best / 10 * 100) : 0;
        var sm = SUBJECTS[s.subject] || meta;
        return '<div class="card set-card"><div class="set-top"><div><div class="set-name">' + esc(s.name) + '</div>' +
          '<div class="set-desc">' + esc(s.desc || '') + '</div></div><div class="set-icon" style="background:var(--' +
          (sm.color === 'shengchu' ? 'primary' : sm.color) + '-soft);color:var(--' + (sm.color === 'shengchu' ? 'primary' : sm.color) + ')">' + s.icon + '</div></div>' +
          '<div class="set-stats"><span>题量 <b>' + cnt + '</b></span><span>练习 <b>' + pr.attempts + '</b> 次</span>' +
          '<span>最佳 <b>' + (pr.best ? pr.best + '/10' : '—') + '</b></span></div>' +
          '<div class="mini-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="set-foot"><span class="chip ' + sm.color + '">' + (s.book || sm.name) + '</span>' +
          '<button class="btn" data-action="start" data-set="' + s.id + '">' + icon('play') + ' 闯关</button></div></div>';
      }).join('') + '</div>' : '<div class="card empty"><span class="em">📭</span><h3>这里还没有练习</h3><p>换一个分项试试吧</p></div>');
  }

  function viewComposition() {
    var set = setById('c-writing-quiz');
    var pr = state.progress['c-writing-quiz'] || { attempts: 0, best: 0 };
    return '' +
      '<div class="subject-banner composition"><div class="sb-left"><div class="sb-icon">✍️</div><div><h2>作文专项</h2>' +
      '<p>审题、立意、结构和修改技巧 · 附带写作练习与本地保存</p></div></div>' +
      '<button class="btn orange" data-action="start" data-set="c-writing-quiz">' + icon('play') + ' 技巧闯关</button></div>' +
      '<div class="card panel" style="margin-bottom:18px"><div class="panel-head"><h3>技巧闯关成绩</h3><span>练习 ' + pr.attempts + ' 次 · 最佳 ' + (pr.best || '—') + '/10</span></div>' +
      '<p class="tiny muted" style="margin:0">10 道客观题帮你会审题、会选材、会修改；下面的写作练习可以直接在页面里完成，内容自动保存在本机。</p></div>' +
      '<div class="section-title"><h2>写作练习</h2><span class="hint">输入后自动保存，刷新不丢失</span></div>' +
      '<div class="grid g2">' + PROMPTS.map(function (p) {
        var text = state.essays[p.id] || '';
        return '<div class="card prompt-card"><span class="prompt-tag">' + esc(p.tag) + '</span>' +
          '<div class="prompt-title">' + esc(p.title) + '</div><div class="prompt-desc">' + esc(p.desc) + '</div>' +
          '<div class="prompt-tips">💡 ' + esc(p.tips) + '</div>' +
          '<textarea class="essay" data-essay="' + p.id + '" placeholder="在这里写下你的作文……">' + esc(text) + '</textarea>' +
          '<div class="tiny muted essay-count" data-count="' + p.id + '">' + text.length + ' 字 · 已自动保存</div></div>';
      }).join('') + '</div>';
  }
  function bindEssayInputs() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-essay]'), function (ta) {
      ta.addEventListener('input', function () {
        var id = ta.getAttribute('data-essay');
        state.essays[id] = ta.value;
        var cnt = document.querySelector('[data-count="' + id + '"]');
        if (cnt) cnt.textContent = ta.value.length + ' 字 · 已自动保存';
        save();
      });
    });
  }

  function viewWrong() {
    var list = state.wrong.filter(function (w) { return wrongFilter === 'all' || w.q.subject === wrongFilter; });
    var filters = ['all', 'math', 'chinese', 'english', 'science', 'composition'];
    return '' +
      '<div class="card panel" style="margin-bottom:18px"><div class="panel-head"><h3>错题本</h3><span>共 ' + state.wrong.length + ' 道 · 重做正确后自动移除</span></div>' +
      '<div class="filter-bar">' + filters.map(function (f) {
        var n = f === 'all' ? state.wrong.length : state.wrong.filter(function (w) { return w.q.subject === f; }).length;
        return '<button class="filter-btn' + (wrongFilter === f ? ' active' : '') + '" data-action="wrong-filter" data-filter="' + f + '">' +
          (f === 'all' ? '全部' : SUBJECTS[f].name) + ' ' + n + '</button>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn red" data-action="redo-wrong">' + icon('refresh') + ' 重做' + (wrongFilter === 'all' ? '' : SUBJECTS[wrongFilter].name) + '错题（最多10题）</button>' +
      '<button class="btn ghost" data-action="clear-wrong">' + icon('check') + ' 清空' + (wrongFilter === 'all' ? '全部' : '该学科') + '</button></div></div>' +
      (list.length ? list.map(function (w, i) {
        var q = w.q;
        var opts = (q.options || []).map(function (o, oi) {
          var key = 'ABCD'[oi];
          var cls = key === q.answer ? ' correct' : (key === w.pick ? ' wrongpick' : '');
          return '<span class="opt-mini' + cls + '">' + key + '. ' + esc(o) + '</span>';
        }).join('');
        return '<div class="card wrong-item"><div class="wrong-q">' + (i + 1) + '. ' + esc(q.stem) + '</div>' +
          (q.passage ? '<div class="q-passage">' + esc(q.passage) + '</div>' : '') +
          '<div class="wrong-opts">' + opts + '</div>' +
          '<div class="wrong-exp"><b>正确答案：' + esc(q.answer) + (q.type === 'fill' ? '（' + esc(q.answer) + '）' : '') + '</b>' + esc(q.explanation || '') + '</div>' +
          '<div class="wrong-foot"><span>' + esc(setById(q.setId).name) + ' · 错误 ' + w.times + ' 次 · ' + esc(w.date) + '</span>' +
          '<span><button class="btn ghost" style="padding:5px 10px" data-action="remove-wrong" data-id="' + w.id + '">移除</button></span></div></div>';
      }).join('') : '<div class="card empty"><span class="em">🎉</span><h3>这里没有错题</h3><p>保持住！答错的题目会自动出现在这里</p><button class="btn" data-action="nav" data-view="dashboard">去做题</button></div>');
  }

  function viewRewards() {
    return '' +
      '<div class="card panel" style="margin-bottom:18px"><div class="panel-head"><h3>我的积分</h3><span>答对 1 题 +5 分 · 满分额外 +20 分</span></div>' +
      '<div style="display:flex;align-items:baseline;gap:10px"><div style="font-size:40px;font-weight:800;color:var(--orange)">' + state.points + '</div>' +
      '<div class="muted">可用积分 · 累计获得 ' + state.totalEarned + '</div></div></div>' +
      '<div class="section-title"><h2>奖励商城</h2><span class="hint">兑换后可在下方查看记录</span></div>' +
      '<div class="grid g3">' + REWARDS.map(function (r) {
        var ok = state.points >= r.cost;
        return '<div class="card reward-card"><div class="reward-emoji">' + r.emoji + '</div>' +
          '<div class="reward-name">' + esc(r.name) + '</div><div class="reward-desc">' + esc(r.desc) + '</div>' +
          '<div class="reward-cost">' + icon('coin') + r.cost + ' 积分</div>' +
          '<button class="btn ' + (ok ? 'orange' : '') + '" data-action="redeem" data-id="' + r.id + '"' + (ok ? '' : ' disabled') + '>' +
          (ok ? '立即兑换' : '积分不足') + '</button></div>';
      }).join('') + '</div>' +
      '<div class="section-title"><h2>兑换记录</h2></div>' +
      '<div class="card panel">' + (state.redeemed.length ? state.redeemed.slice().reverse().map(function (r) {
        return '<div class="redeemed-item"><span class="re">' + esc(r.emoji) + '</span><div class="rt">' + esc(r.name) +
          '<small>' + esc(r.date) + ' · 花费 ' + r.cost + ' 积分</small></div><span class="chip">已兑换</span></div>';
      }).join('') : '<div class="empty"><span class="em">🎁</span><p>还没有兑换记录，努力攒积分吧！</p></div>') + '</div>';
  }

  var PET_STAGES = ['🥚', '🐣', '🐤', '🐥', '🐔', '🦜'];
  function viewPet() {
    var lv = petLevel();
    var emoji = PET_STAGES[Math.min(lv - 1, PET_STAGES.length - 1)];
    var expPct = Math.min(100, (state.pet.exp % 60) / 60 * 100);
    var moods = ['今天也要加油哦！', '主人最好啦～', '肚子有点饿……', '一起去学习吧！', '我长大啦！'];
    var mood = moods[(state.stats.answered + lv) % moods.length];
    return '' +
      '<div class="grid g2" style="grid-template-columns:1.2fr .8fr">' +
      '<div><div class="pet-stage"><div class="pet-bubble">' + mood + '</div><div class="pet-avatar">' + emoji + '</div></div>' +
      '<div class="card panel" style="margin-top:14px"><div class="panel-head"><h3>' + esc(state.pet.name) + ' · Lv.' + lv + '</h3><span>成长值 ' + state.pet.exp + '</span></div>' +
      '<div class="pet-stat-row"><span class="name">成长值</span><div class="progress-track"><div class="progress-fill" style="width:' + expPct + '%;background:var(--purple)"></div></div><span>' + Math.round(expPct) + '%</span></div>' +
      '<div class="pet-stat-row"><span class="name">饱食度</span><div class="progress-track"><div class="progress-fill" style="width:' + state.pet.hunger + '%;background:var(--orange)"></div></div><span>' + state.pet.hunger + '</span></div>' +
      '<div class="pet-stat-row"><span class="name">心情值</span><div class="progress-track"><div class="progress-fill" style="width:' + state.pet.happiness + '%;background:var(--red)"></div></div><span>' + state.pet.happiness + '</span></div>' +
      '<div class="pet-actions">' + PET_FOODS.map(function (f) {
        return '<button class="btn ' + (state.points >= f.cost ? 'green' : '') + '" data-action="feed" data-id="' + f.id + '"' + (state.points >= f.cost ? '' : ' disabled') + '>' + f.emoji + ' ' + f.name + ' · ' + f.cost + '分</button>';
      }).join('') + '</div></div></div>' +
      '<div><div class="card panel"><div class="panel-head"><h3>喂养记录</h3><span>共 ' + state.pet.logs.length + ' 次</span></div>' +
      (state.pet.logs.length ? state.pet.logs.slice().reverse().slice(0, 20).map(function (l) {
        return '<div class="pet-log">' + esc(l.date) + ' · ' + esc(l.text) + '</div>';
      }).join('') : '<div class="empty"><span class="em">🍖</span><p>还没有喂养记录</p></div>') + '</div>' +
      '<div class="card panel" style="margin-top:14px"><div class="panel-head"><h3>养成小贴士</h3></div>' +
      '<p class="tiny muted" style="margin:0">答题赚积分 → 用积分买食物 → 喂食提升成长值、饱食度和心情值。成长值每满 60 点升 1 级，宠物会慢慢长大！</p></div></div></div>';
  }

  function viewCalendar() {
    var now = new Date();
    var year = now.getFullYear(), month = now.getMonth() + calOffset;
    var d = new Date(year, month, 1);
    year = d.getFullYear(); month = d.getMonth();
    var first = d.getDay();
    var days = new Date(year, month + 1, 0).getDate();
    var cells = '';
    for (var i = 0; i < first; i++) cells += '<div class="cal-cell blank"></div>';
    for (var day = 1; day <= days; day++) {
      var key = ymd(new Date(year, month, day));
      var rec = state.daily[key];
      var checked = rec && rec.checked;
      var isToday = key === today();
      cells += '<div class="cal-cell' + (checked ? ' checked' : '') + (isToday ? ' today' : '') + '" title="' + key + '">' +
        '<span>' + day + '</span><span class="cd">' + (checked ? '✓' : (rec && rec.answered ? rec.answered + '题' : '')) + '</span></div>';
    }
    var checkedCount = Object.keys(state.daily).filter(function (k) { return state.daily[k].checked; }).length;
    var td = todayData();
    return '' +
      '<div class="streak-hero"><div style="font-size:46px">🔥</div><div><div class="streak-num">' + state.streak + ' <span style="font-size:14px;color:var(--muted)">天</span></div>' +
      '<div class="sh-title">连续打卡中</div><div class="sh-sub">累计打卡 ' + checkedCount + ' 天 · 今天答题 ' + td.answered + ' 道</div></div></div>' +
      '<div class="card panel"><div class="panel-head"><h3>' + year + ' 年 ' + (month + 1) + ' 月</h3>' +
      '<div style="display:flex;gap:7px"><button class="btn ghost" data-action="cal-prev" style="padding:5px 10px">上月</button>' +
      '<button class="btn ghost" data-action="cal-next" style="padding:5px 10px">下月</button></div></div>' +
      '<div class="calendar-grid">' + ['日','一','二','三','四','五','六'].map(function (w) { return '<div class="cal-head">' + w + '</div>'; }).join('') + cells + '</div>' +
      '<div style="margin-top:18px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">' +
      '<button class="btn orange" data-action="checkin"' + (td.checked ? ' disabled' : '') + '>' + (td.checked ? '今日已打卡' : '立即打卡 +10积分') + '</button>' +
      '<span class="tiny muted">每天打卡一次，连续天数会帮你记录成长轨迹。</span></div></div>';
  }

  /* ---------- 答题流程 ---------- */
  function startQuiz(setId, sourceQuestions) {
    var set = setById(setId);
    var qs = sourceQuestions || pickQuestions(setId, 10);
    if (!qs.length) { toast('题库为空，无法开始', 'warn'); return; }
    quiz = {
      setId: setId, title: set.name, kicker: set.category || '闯关练习',
      questions: qs.slice(0, 10), index: 0, selected: null, filled: '',
      answers: [], score: 0, answered: false
    };
    $('quizOverlay').hidden = false;
    $('quizKicker').textContent = quiz.kicker;
    $('quizTitle').textContent = quiz.title;
    renderQuestion();
  }
  function renderQuestion() {
    var q = quiz.questions[quiz.index];
    var n = quiz.questions.length;
    $('quizProgressBar').style.width = (quiz.index / n * 100) + '%';
    $('quizIndex').textContent = '第 ' + (quiz.index + 1) + ' / ' + n + ' 题';
    $('quizScore').textContent = '答对 ' + quiz.score + ' 题';
    var html = '';
    if (q.passage) html += '<div class="q-passage">' + esc(q.passage) + '</div>';
    html += '<div class="q-stem">' + esc(q.stem) + '</div>';
    if (q.type === 'fill') {
      html += '<input class="q-fill" id="fillInput" placeholder="在这里输入答案" autocomplete="off" />';
    } else {
      html += '<div class="q-options">' + (q.options || []).map(function (o, i) {
        return '<button class="q-option" data-key="' + 'ABCD'[i] + '"><span class="key">' + 'ABCD'[i] + '</span><span>' + esc(o) + '</span></button>';
      }).join('') + '</div>';
    }
    html += '<div id="explainBox"></div>';
    $('quizBody').innerHTML = html;
    $('quizFoot').innerHTML = '<button class="btn ghost" data-action="quiz-exit">退出本轮</button>' +
      '<button class="btn" id="quizNext" data-action="quiz-next" style="display:none">' +
      (quiz.index === n - 1 ? '查看结果' : '下一题') + '</button>';
    if (q.type === 'fill') {
      $('quizFoot').insertAdjacentHTML('afterbegin', '<button class="btn green" data-action="quiz-submit-fill" style="margin-right:auto">提交答案</button>');
    }
    quiz.answered = false;
    quiz.selected = null;
    quiz.filled = '';
  }
  function answerQuestion(pickKey) {
    if (!quiz || quiz.answered) return;
    var q = quiz.questions[quiz.index];
    var correct = normalize(pickKey) === normalize(q.answer);
    quiz.answered = true;
    quiz.picked = pickKey;
    if (correct) quiz.score++;
    quiz.answers.push({ q: q, pick: pickKey, correct: correct });

    var optEls = document.querySelectorAll('.q-option');
    Array.prototype.forEach.call(optEls, function (el) {
      var k = el.getAttribute('data-key');
      if (k === q.answer) el.classList.add('correct');
      else if (k === pickKey) el.classList.add('wrong');
      el.disabled = true;
    });
    $('explainBox').innerHTML = '<div class="q-explain ' + (correct ? 'ok' : 'no') + '"><b>' +
      (correct ? '✅ 回答正确！' : '❌ 回答错误，正确答案是 ' + esc(q.answer)) + '</b>' + esc(q.explanation || '') + '</div>';
    $('quizScore').textContent = '答对 ' + quiz.score + ' 题';
    $('quizNext').style.display = 'inline-flex';
    updateStats(q, correct, pickKey);
  }
  function subjectOfSet(setId) {
    setId = String(setId || '');
    if (setId.indexOf('c-writing') === 0) return 'composition';
    if (setId.indexOf('science') === 0) return 'science';
    if (setId.indexOf('m') === 0) return 'math';
    if (setId.indexOf('c') === 0) return 'chinese';
    if (setId.indexOf('e') === 0) return 'english';
    return 'math';
  }
  function updateStats(q, correct, pick) {
    var subject = q.subject || subjectOfSet(q.setId);
    var d = todayData();
    state.stats.answered++; d.answered++;
    if (correct) { state.stats.correct++; d.correct++; }
    if (!state.stats.bySubject[subject]) state.stats.bySubject[subject] = { answered: 0, correct: 0 };
    state.stats.bySubject[subject].answered++;
    if (correct) state.stats.bySubject[subject].correct++;
    // 错题本：答错收录/累加，答对则移出
    var idx = -1;
    for (var i = 0; i < state.wrong.length; i++) if (state.wrong[i].q.id === q.id) { idx = i; break; }
    if (!correct) {
      if (idx >= 0) { state.wrong[idx].times++; state.wrong[idx].pick = pick; state.wrong[idx].date = today(); }
      else state.wrong.unshift({ id: 'w' + Date.now() + Math.floor(Math.random() * 1000), q: q, pick: pick, times: 1, date: today() });
    } else if (idx >= 0) {
      state.wrong.splice(idx, 1);
    }
    save();
    renderChrome();
  }
  function closeQuiz() {
    $('quizOverlay').hidden = true;
    quiz = null;
  }
  function finishQuiz() {
    if (!quiz) return;
    var score = quiz.score;
    var gained = score * 5 + (score === quiz.questions.length ? 20 : 0);
    state.points += gained;
    state.totalEarned += gained;
    todayData().points += gained;
    var pr = state.progress[quiz.setId] || { attempts: 0, best: 0, last: '' };
    pr.attempts++;
    pr.best = Math.max(pr.best || 0, score);
    pr.last = today();
    state.progress[quiz.setId] = pr;
    // 新用户完成首轮后自动完成今日打卡
    if (!todayData().checked) doCheckin(true);
    save();
    $('quizOverlay').hidden = true;
    var pct = Math.round(score / quiz.questions.length * 100);
    var wrongCount = quiz.questions.length - score;
    var emoji = pct === 100 ? '🏆' : pct >= 80 ? '🎉' : pct >= 60 ? '👍' : '💪';
    $('resultModal').innerHTML = '' +
      '<div class="result-icon">' + emoji + '</div><h2>' + (pct === 100 ? '满分！太棒了' : pct >= 80 ? '表现很棒！' : pct >= 60 ? '继续加油！' : '别灰心，再练一次') + '</h2>' +
      '<div class="rsub">' + esc(quiz.title) + '</div>' +
      '<div class="result-score"><b>' + score + '</b><span>/ ' + quiz.questions.length + ' 题正确</span></div>' +
      '<div class="result-badges"><span class="chip green">正确率 ' + pct + '%</span><span class="chip orange">+' + gained + ' 积分</span>' +
      '<span class="chip red">错题 ' + wrongCount + ' 道</span></div>' +
      '<div class="result-actions"><button class="btn" data-action="retry-set" data-set="' + quiz.setId + '">' + icon('refresh') + ' 再做一轮</button>' +
      (wrongCount ? '<button class="btn red" data-action="redo-last-wrong">重做本轮错题</button>' : '') +
      '<button class="btn ghost" data-action="close-result">返回</button></div>';
    $('resultOverlay').hidden = false;
    renderChrome();
  }
  function doCheckin(silent) {
    var d = todayData();
    if (d.checked) { if (!silent) toast('今天已经打过卡啦', 'warn'); return false; }
    d.checked = true;
    var t = today();
    if (state.lastCheck && dayDiff(state.lastCheck, t) === 1) state.streak++;
    else state.streak = 1;
    state.lastCheck = t;
    state.points += 10; state.totalEarned += 10; d.points += 10;
    save();
    if (!silent) toast('打卡成功！连续 ' + state.streak + ' 天，+10 积分', 'good');
    return true;
  }
  function redoWrong(filter) {
    var list = state.wrong.filter(function (w) { return filter === 'all' || w.q.subject === filter; });
    if (!list.length) { toast('没有可重做的错题', 'warn'); return; }
    var qs = shuffle(list).slice(0, 10).map(function (w) { return w.q; });
    startQuiz('wrong-redo', qs);
    quiz.title = '错题重做';
    quiz.kicker = '错题本 · 重做';
    $('quizTitle').textContent = quiz.title;
    $('quizKicker').textContent = quiz.kicker;
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action],[data-view]');
    if (!btn) return;
    var navView = btn.getAttribute('data-view');
    if (navView && btn.classList.contains('nav-item')) { navigate(navView); return; }
    var action = btn.getAttribute('data-action');
    if (!action) return;
    switch (action) {
      case 'nav': navigate(btn.getAttribute('data-view')); break;
      case 'tab':
        var sub = btn.getAttribute('data-subject');
        currentTab[sub] = btn.getAttribute('data-tab');
        renderView(); break;
      case 'start': startQuiz(btn.getAttribute('data-set')); break;
      case 'quiz-exit': closeQuiz(); break;
      case 'quiz-next':
        if (quiz.index < quiz.questions.length - 1) { quiz.index++; renderQuestion(); }
        else finishQuiz();
        break;
      case 'quiz-submit-fill':
        var inp = $('fillInput');
        if (!inp) return;
        answerQuestion(inp.value || '（空）');
        break;
      case 'close-result': $('resultOverlay').hidden = true; renderView(); renderChrome(); break;
      case 'retry-set':
        var sid = btn.getAttribute('data-set');
        $('resultOverlay').hidden = true;
        startQuiz(sid); break;
      case 'redo-last-wrong':
        $('resultOverlay').hidden = true;
        var lastQs = quiz ? quiz.answers.filter(function (a) { return !a.correct; }).map(function (a) { return a.q; }) : [];
        if (lastQs.length) startQuiz('wrong-redo', lastQs);
        break;
      case 'wrong-filter': wrongFilter = btn.getAttribute('data-filter'); renderView(); break;
      case 'remove-wrong':
        var wid = btn.getAttribute('data-id');
        state.wrong = state.wrong.filter(function (w) { return w.id !== wid; });
        save(); renderView(); renderChrome(); toast('已移除', 'good'); break;
      case 'clear-wrong':
        state.wrong = state.wrong.filter(function (w) { return wrongFilter !== 'all' && w.q.subject !== wrongFilter; });
        save(); renderView(); renderChrome(); toast('已清空', 'good'); break;
      case 'redo-wrong': redoWrong(wrongFilter); break;
      case 'redeem':
        var rid = btn.getAttribute('data-id');
        var r = REWARDS.filter(function (x) { return x.id === rid; })[0];
        if (!r || state.points < r.cost) return;
        state.points -= r.cost;
        state.redeemed.push({ id: r.id, name: r.name, emoji: r.emoji, cost: r.cost, date: today() });
        save(); renderView(); renderChrome(); toast('兑换成功：' + r.name, 'good');
        break;
      case 'feed':
        var fid = btn.getAttribute('data-id');
        var f = PET_FOODS.filter(function (x) { return x.id === fid; })[0];
        if (!f || state.points < f.cost) return;
        state.points -= f.cost;
        state.pet.hunger = Math.min(100, state.pet.hunger + f.hunger);
        state.pet.happiness = Math.min(100, state.pet.happiness + f.happiness);
        var before = petLevel();
        state.pet.exp += f.exp;
        var after = petLevel();
        state.pet.logs.push({ date: today(), text: '喂食' + f.name + '，' + f.emoji + ' 成长值 +' + f.exp });
        save();
        if (after > before) toast('宠物升级啦！Lv.' + after, 'good');
        else toast('喂食成功，心情 +' + f.happiness, 'good');
        renderView(); renderChrome();
        break;
      case 'checkin': doCheckin(); renderView(); renderChrome(); break;
      case 'cal-prev': calOffset--; renderView(); break;
      case 'cal-next': calOffset++; renderView(); break;
    }
  });
  $('quizOverlay').addEventListener('click', function (e) {
    var opt = e.target.closest('.q-option');
    if (opt && quiz && !quiz.answered) { answerQuestion(opt.getAttribute('data-key')); return; }
    if (e.target === $('quizOverlay')) closeQuiz();
  });
  $('quizClose').addEventListener('click', closeQuiz);
  $('resultOverlay').addEventListener('click', function (e) {
    if (e.target === $('resultOverlay')) $('resultOverlay').hidden = true;
  });
  document.addEventListener('keydown', function (e) {
    if (!quiz || $('quizOverlay').hidden) return;
    if (e.key === 'Escape') closeQuiz();
    if (quiz.answered && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (quiz.index < quiz.questions.length - 1) { quiz.index++; renderQuestion(); } else finishQuiz();
    }
  });

  /* ---------- 启动 ---------- */
  initCloud();
  bindSyncButton();
  updateSyncUI();
  var authReady = restoreAuth();

  ensureDaily();
  renderChrome();
  renderView();

  authReady.then(function (session) {
    if (session && session.user) {
      onCloudUserReady(session.user);
    } else {
      cloudUser = null;
      updateSyncUI();
    }
  });

  if (cloud && cloud.auth && typeof cloud.auth.onAuthStateChange === 'function') {
    cloud.auth.onAuthStateChange(function (event, session) {
      if (event === 'SIGNED_OUT') {
        cloudUser = null;
        updateSyncUI();
      } else if (session && session.user && !cloudUser) {
        onCloudUserReady(session.user);
      }
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})();
