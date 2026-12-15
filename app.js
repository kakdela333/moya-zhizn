/* Моя жизнь — мобильная версия (PWA). Тот же документ состояния, что у ПК. */
(function () {
  'use strict';

  var KEY = 'mz_state_v1';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var CHK = '<svg viewBox="0 0 24 24"><path d="M4 12l6 6L20 6"/></svg>';

  var DEF_HABITS = [
    { k: 'wake', n: 'Подъём 6:40' },
    { k: 'block', n: 'Клип-блок' },
    { k: 'banner', n: 'Баннер в клипе' },
    { k: 'workout', n: 'Тренировка' },
    { k: 'care', n: 'Уход за лицом' },
    { k: 'water', n: 'Вода 1,5 л' },
    { k: 'phone', n: 'Телефон вне спальни' },
    { k: 'sleep', n: 'Сон в 22:00' }
  ];

  var WARM_ITEMS = [
    { k: 'watch', n: '15 минут смотрю ролики в своей нише' },
    { k: 'like', n: '5 лайков и 2 комментария' },
    { k: 'sub', n: '1–2 подписки на похожие аккаунты' },
    { k: 'quiet', n: 'Ничего не выкладываю и не загружаю' }
  ];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dkey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function defDoc() {
    return {
      settings: { wake: '06:40', sleep: '22:00', blockStart: '16:15', blockMin: 60, goalClips: 6, accent: 'mint' },
      days: {},
      alarms: [
        { id: 'a1', t: '06:40', label: 'Подъём', days: [1, 2, 3, 4, 5], on: true, sound: '' },
        { id: 'a2', t: '16:15', label: 'Клип-блок', days: [1, 2, 3, 4, 5, 6], on: true, sound: '' },
        { id: 'a3', t: '21:30', label: 'Восстановление', days: [1, 2, 3, 4, 5, 6, 7], on: true, sound: '' },
        { id: 'a4', t: '22:00', label: 'Сон', days: [1, 2, 3, 4, 5, 6, 7], on: true, sound: '' }
      ],
      habits: clone(DEF_HABITS),
      warm: { start: dkey(), days: {} },
      journal: {},
      sync: {}
    };
  }

  var S;
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null') || defDoc(); } catch (e) { S = defDoc(); }
  if (!S.habits || !S.habits.length) S.habits = clone(DEF_HABITS);
  if (!S.warm) S.warm = { start: dkey(), days: {} };
  if (!S.warm.days) S.warm.days = {};
  if (!S.warm.start) S.warm.start = dkey();
  if (!S.days) S.days = {};
  if (!S.alarms) S.alarms = [];
  if (!S.journal) S.journal = {};

  var booted = false;
  var applyingRemote = false;

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }

  function save() {
    persist();
    if (booted && !applyingRemote && window.MZSync && window.MZSync.ready()) {
      window.MZSync.stamp(S, 'iphone');
    }
    if (MZ) MZ.autoPush();
  }

  /* ---------- интерфейс ---------- */
  function toast(t) {
    var el = $('#toast');
    el.textContent = t;
    el.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('on'); }, 2100);
  }

  function dayRec(key) {
    if (!S.days[key]) S.days[key] = { h: {}, c: 0 };
    if (!S.days[key].h) S.days[key].h = {};
    return S.days[key];
  }

  function renderToday() {
    var now = new Date();
    $('#topDate').textContent = now.getDate() + ' ' + MONTHS[now.getMonth()] + ', ' + WD[(now.getDay() + 6) % 7];
    var rec = dayRec(dkey(now));
    var done = S.habits.filter(function (h) { return rec.h[h.k]; }).length;
    var total = S.habits.length || 1;
    $('#habDone').textContent = done;
    $('#habTotal').textContent = total;
    var C = 2 * Math.PI * 52;
    $('#ringFg').style.strokeDashoffset = String(C * (1 - done / total));
    $('#heroTitle').textContent = done === total ? 'Всё закрыто' : (done ? 'В процессе' : 'Начало дня');
    $('#heroSub').textContent = done + ' из ' + total + ' привычек отмечено';
    $('#habSub').textContent = Math.round((done / total) * 100) + '%';

    $('#habitList').innerHTML = S.habits.map(function (h) {
      var on = !!rec.h[h.k];
      return '<div class="row ' + (on ? 'done' : '') + '" data-h="' + h.k + '">' +
        '<button class="cb">' + CHK + '</button><span class="nm">' + esc(h.n) + '</span></div>';
    }).join('');

    var next = nextAlarm();
    $('#nextAlarm').innerHTML = next
      ? next.t + ' <small>' + esc(next.label || '') + (next.tomorrow ? ' · завтра' : '') + '</small>'
      : '<small>нет включённых будильников</small>';
  }

  function nextAlarm() {
    var now = new Date();
    var hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    var dow = ((now.getDay() + 6) % 7) + 1;
    var best = null;
    S.alarms.forEach(function (a) {
      if (!a.on || !(a.days || []).length) return;
      var mins = a.days.map(function (d) {
        var delta = (d - dow + 7) % 7;
        if (delta === 0) return a.t > hm ? 0 : 7;
        return delta;
      }).sort(function (x, y) { return x - y; })[0];
      if (mins === undefined) return;
      if (!best || mins < best.mins) best = { mins: mins, t: a.t, label: a.label, tomorrow: mins > 0 };
    });
    return best;
  }

  function renderAlarms() {
    var on = S.alarms.filter(function (a) { return a.on; }).length;
    $('#alarmSub').textContent = on + ' из ' + S.alarms.length + ' включено';
    $('#alarmList').innerHTML = S.alarms.map(function (a) {
      return '<div class="alarm ' + (a.on ? '' : 'off') + '" data-id="' + a.id + '">' +
        '<div class="alarmTop">' +
          '<input class="tm" type="time" value="' + a.t + '">' +
          '<input class="lb" type="text" value="' + esc(a.label || '') + '" placeholder="подпись">' +
          '<button class="sw ' + (a.on ? 'on' : '') + '" data-tg="1" aria-label="вкл/выкл"></button>' +
          '<button class="xbtn" data-del="1" aria-label="удалить">✕</button>' +
        '</div>' +
        '<div class="days">' + WD.map(function (w, i) {
          var d = i + 1;
          return '<button data-d="' + d + '" class="' + ((a.days || []).indexOf(d) >= 0 ? 'on' : '') + '">' + w + '</button>';
        }).join('') + '</div>' +
      '</div>';
    }).join('');
  }

  function warmDayNo() {
    var start = new Date(S.warm.start + 'T00:00:00');
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    var diff = Math.floor((now - start) / 86400000);
    return Math.max(1, diff + 1);
  }

  function renderWarm() {
    var day = warmDayNo();
    $('#warmDay').textContent = day;
    $('#warmStart').value = S.warm.start;
    var phase, hint;
    if (day <= 2) { phase = 'осторожный вход'; hint = 'Только смотрю, лайкаю, подписываюсь. Ничего не выкладываю.'; }
    else if (day <= 5) { phase = 'лёгкая активность'; hint = 'Можно чаще заходить в приложение, комментарии короткие и живые.'; }
    else { phase = 'почти режим'; hint = 'Аккаунт готов. Публикации — стабильно: 3–4 ролика в неделю.'; }
    $('#warmPhase').textContent = phase;
    $('#warmHint').textContent = hint;

    var key = dkey();
    if (!S.warm.days[key]) S.warm.days[key] = {};
    var rec = S.warm.days[key];
    $('#warmList').innerHTML = WARM_ITEMS.map(function (it) {
      return '<div class="row ' + (rec[it.k] ? 'done' : '') + '" data-w="' + it.k + '">' +
        '<button class="cb">' + CHK + '</button><span class="nm">' + esc(it.n) + '</span></div>';
    }).join('');
  }

  var jDate = dkey();
  var jTimer = null;

  function journalEntry(key) {
    if (!S.journal[key]) S.journal[key] = { did: '', happened: '', next: '', mood: 0, ts: 0 };
    return S.journal[key];
  }

  function renderJournal() {
    var e = journalEntry(jDate);
    $('#jDate').value = jDate;
    $('#jDid').value = e.did || '';
    $('#jHappened').value = e.happened || '';
    $('#jNext').value = e.next || '';
    $$('#jMood button').forEach(function (b) { b.classList.toggle('on', +b.dataset.m === e.mood); });
    $('#jSub').textContent = jDate === dkey() ? 'сегодня' : jDate;
  }

  function renderSync() {
    var cfg = window.MZSync ? window.MZSync.cfg() : {};
    $('#syncUrl').value = cfg.url || '';
    $('#syncKey').value = cfg.key || '';
    $('#syncAuto').classList.toggle('on', !!cfg.enabled);
    $('#syncState').textContent = window.MZSync && window.MZSync.ready() ? (cfg.enabled ? 'авто' : 'вручную') : 'выключена';
  }

  function renderAll() {
    renderToday(); renderAlarms(); renderWarm(); renderJournal(); renderSync();
  }

  /* ---------- синхронизация ---------- */
  var MZ = null;

  function syncStatus(st) {
    var dot = $('#syncDot');
    dot.className = 'syncDot ' + (st.state === 'ok' ? 'ok' : st.state === 'err' ? 'err' : st.state === 'busy' ? 'busy' : '');
    $('#syncDotText').textContent = st.state === 'ok' ? 'синхронно' : st.state === 'err' ? 'ошибка' : st.state === 'busy' ? '…' : 'офлайн';
    var t = st.text || '';
    if (st.at) {
      var d = new Date(st.at);
      t += ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    $('#syncStatus').textContent = t || 'Введи URL и ключ — те же, что на ПК.';
    if (st.state === 'err') toast(st.text);
  }

  function initSync() {
    if (MZ || !window.MZSync) return;
    MZ = window.MZSync.create({
      device: 'iphone',
      isReady: function () { return booted; },
      getDoc: function () { return S; },
      setDoc: function (doc) {
        applyingRemote = true;
        try {
          S = doc || defDoc();
          if (!S.habits || !S.habits.length) S.habits = clone(DEF_HABITS);
          if (!S.warm) S.warm = { start: dkey(), days: {} };
          if (!S.warm.days) S.warm.days = {};
          if (!S.days) S.days = {};
          if (!S.journal) S.journal = {};
          if (!S.alarms) S.alarms = [];
          persist();
          renderAll();
        } finally { applyingRemote = false; }
      },
      backup: function () {
        try { localStorage.setItem('mz_backup_iphone_' + Date.now(), JSON.stringify(S)); } catch (e) {}
      },
      onStatus: syncStatus,
      onDocChanged: function () { renderAll(); }
    });
  }

  function cfgFromFields() {
    var cfg = (window.MZSync ? window.MZSync.cfg() : {}) || {};
    cfg.url = ($('#syncUrl').value || '').trim();
    cfg.key = ($('#syncKey').value || '').trim();
    window.MZSync.saveCfg(cfg);
    return cfg;
  }

  /* ---------- события ---------- */
  $('#habitList').addEventListener('click', function (e) {
    var row = e.target.closest('[data-h]');
    if (!row) return;
    var rec = dayRec(dkey());
    var k = row.dataset.h;
    if (rec.h[k]) delete rec.h[k]; else rec.h[k] = 1;
    save(); renderToday();
  });

  $('#alarmList').addEventListener('click', function (e) {
    var row = e.target.closest('[data-id]');
    if (!row) return;
    var a = S.alarms.filter(function (x) { return x.id === row.dataset.id; })[0];
    if (!a) return;
    if (e.target.closest('[data-tg]')) { a.on = !a.on; save(); renderAlarms(); return; }
    if (e.target.closest('[data-del]')) {
      S.alarms = S.alarms.filter(function (x) { return x.id !== a.id; });
      save(); renderAlarms(); return;
    }
    var d = e.target.closest('[data-d]');
    if (d) {
      var n = +d.dataset.d;
      a.days = a.days || [];
      if (a.days.indexOf(n) >= 0) a.days = a.days.filter(function (x) { return x !== n; });
      else a.days.push(n);
      a.days.sort(function (x, y) { return x - y; });
      save(); renderAlarms();
    }
  });

  $('#alarmList').addEventListener('change', function (e) {
    var row = e.target.closest('[data-id]');
    if (!row) return;
    var a = S.alarms.filter(function (x) { return x.id === row.dataset.id; })[0];
    if (!a) return;
    if (e.target.classList.contains('tm')) a.t = e.target.value;
    if (e.target.classList.contains('lb')) a.label = e.target.value;
    save(); renderToday();
  });

  $('#addAlarm').addEventListener('click', function () {
    S.alarms.push({ id: 'a' + Date.now(), t: '07:00', label: 'Новый будильник', days: [1, 2, 3, 4, 5, 6, 7], on: true, sound: '' });
    save(); renderAlarms(); toast('Добавлен');
  });

  $('#warmList').addEventListener('click', function (e) {
    var row = e.target.closest('[data-w]');
    if (!row) return;
    var key = dkey();
    if (!S.warm.days[key]) S.warm.days[key] = {};
    var rec = S.warm.days[key];
    var k = row.dataset.w;
    if (rec[k]) delete rec[k]; else rec[k] = 1;
    save(); renderWarm();
  });

  $('#warmStart').addEventListener('change', function () {
    S.warm.start = this.value || dkey();
    save(); renderWarm();
  });

  $('#jDate').addEventListener('change', function () {
    jDate = this.value || dkey();
    renderJournal();
  });

  ['#jDid', '#jHappened', '#jNext'].forEach(function (sel) {
    $(sel).addEventListener('input', function () {
      var e = journalEntry(jDate);
      e.did = $('#jDid').value;
      e.happened = $('#jHappened').value;
      e.next = $('#jNext').value;
      e.ts = Date.now();
      $('#jSaved').textContent = 'сохранено';
      clearTimeout(jTimer);
      jTimer = setTimeout(function () { save(); $('#jSaved').textContent = ''; }, 500);
    });
  });

  $('#jMood').addEventListener('click', function (e) {
    var b = e.target.closest('[data-m]');
    if (!b) return;
    var e2 = journalEntry(jDate);
    e2.mood = +b.dataset.m === e2.mood ? 0 : +b.dataset.m;
    e2.ts = Date.now();
    save(); renderJournal();
  });

  $('#syncUrl').addEventListener('change', cfgFromFields);
  $('#syncKey').addEventListener('change', cfgFromFields);
  $('#syncNow').addEventListener('click', function () { cfgFromFields(); initSync(); if (MZ) MZ.sync(); });
  $('#syncPull').addEventListener('click', function () { cfgFromFields(); initSync(); if (MZ) MZ.pullOnly(); });
  $('#syncPush').addEventListener('click', function () { cfgFromFields(); initSync(); if (MZ) MZ.pushOnly(); });
  $('#syncAuto').addEventListener('click', function () {
    var cfg = cfgFromFields();
    cfg.enabled = !cfg.enabled;
    window.MZSync.saveCfg(cfg);
    $('#syncAuto').classList.toggle('on', !!cfg.enabled);
    renderSync();
    if (cfg.enabled) { initSync(); if (MZ) MZ.autoPush(); toast('Автосинхронизация включена'); }
  });

  $('#btnExport').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'moya-zhizn-' + dkey() + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  });

  $('#btnPushAll').addEventListener('click', function () {
    cfgFromFields(); initSync(); if (MZ) MZ.pushOnly();
  });

  $$('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.tab').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      $$('.view').forEach(function (v) { v.classList.remove('on'); });
      var v = $('#v-' + b.dataset.tab);
      if (v) v.classList.add('on');
      $('#wrap').scrollTop = 0;
    });
  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------- старт ---------- */
  $('#appVer').textContent = 'Моя жизнь · мобильная версия · ' + dkey();

  window.addEventListener('online', function () {
    if (MZ && window.MZSync.ready()) MZ.sync();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && MZ && window.MZSync.ready()) MZ.sync();
  });

  renderAll();
  booted = true;
  persist();
  initSync();
  if (window.MZSync && window.MZSync.ready()) {
    if (window.MZSync.cfg().enabled) MZ.sync();
  } else {
    syncStatus({ state: 'off', text: 'Синхронизация не настроена — вкладка «Синхр.»' });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})();