/* Моя жизнь — общая синхронизация с Supabase (PostgREST).
   Один документ состояния = одна строка таблицы life_state (id = 'main').
   Внутри документа живёт sync.updated_at — по нему и решаем, чья версия новее. */
(function (global) {
  'use strict';

  var TABLE = 'life_state';
  var ROW = 'main';
  var CFG_KEY = 'mz_sync_cfg_v1';

  function trim(u) { return String(u || '').trim().replace(/\/+$/, ''); }

  function ready(c) {
    return !!(c && /^https?:\/\//.test(trim(c.url)) && String(c.key || '').trim().length > 20);
  }

  function isJwt(k) { return /^eyJ/.test(String(k || '').trim()); }

  function headers(c, extra) {
    var k = String(c.key || '').trim();
    var h = {
      'apikey': k,
      'Content-Type': 'application/json'
    };
    /* sb_publishable_... — не JWT. Если продублировать его в Authorization,
       Supabase пробует прочитать его как JWT и отвечает 401. Legacy anon (eyJ...) — можно. */
    if (isJwt(k)) h['Authorization'] = 'Bearer ' + k;
    if (extra) { for (var x in extra) h[x] = extra[x]; }
    return h;
  }

  function cfgLoad() {
    try { return JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function cfgSave(c) {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c || {})); } catch (e) {}
  }

  function stamp(doc, device) {
    doc.sync = doc.sync || {};
    doc.sync.updated_at = new Date().toISOString();
    doc.sync.device = device || 'app';
    return doc;
  }

  function docTime(doc) {
    var t = doc && doc.sync && doc.sync.updated_at;
    var ms = t ? Date.parse(t) : 0;
    return isNaN(ms) ? 0 : ms;
  }

  function rowTime(row) {
    if (!row) return 0;
    var a = docTime(row.payload);
    var b = row.updated_at ? Date.parse(row.updated_at) : 0;
    if (isNaN(b)) b = 0;
    return Math.max(a, b);
  }

  function errText(e) {
    var m = String((e && e.message) || e || '');
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Нет связи с Supabase';
    if (/42501|permission denied/i.test(m)) return 'Нет прав у таблицы: выполни GRANT из supabase.sql';
    if (/^401|401/.test(m)) return 'Ключ не подошёл: нужен Publishable key (sb_publishable_...) или legacy anon';
    if (/^404|404/.test(m)) return 'Таблица life_state не найдена — выполни SQL из инструкции';
    if (/^400|400/.test(m)) return 'Supabase отклонил запрос: ' + m.slice(0, 120);
    return m.slice(0, 160) || 'Ошибка синхронизации';
  }

  async function request(c, path, opts) {
    var res = await fetch(trim(c.url) + path, Object.assign({ headers: headers(c) }, opts || {}));
    var text = await res.text();
    if (!res.ok) throw new Error(res.status + ' ' + text.slice(0, 200));
    return text ? JSON.parse(text) : null;
  }

  async function pull(c) {
    var rows = await request(c, '/rest/v1/' + TABLE + '?id=eq.' + ROW + '&select=payload,updated_at');
    return (rows && rows[0]) ? rows[0] : null;
  }

  async function push(c, doc) {
    await request(c, '/rest/v1/' + TABLE + '?on_conflict=id', {
      method: 'POST',
      headers: headers(c, { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([{
        id: ROW,
        payload: doc,
        updated_at: new Date().toISOString()
      }])
    });
  }

  /* adapter: {
       getDoc()      -> текущий документ состояния
       setDoc(doc)   -> применить документ из облака (с бэкапом локального)
       backup()      -> сделать локальный бэкап перед перезаписью
       device        -> 'pc' | 'iphone'
       onStatus(s)   -> {state:'off'|'busy'|'ok'|'err', text, at}
       onDocChanged()-> перерисовать интерфейс после прихода данных
     } */
  function create(adapter) {
    var busy = false;

    function status(state, text) {
      try { adapter.onStatus({ state: state, text: text, at: Date.now() }); } catch (e) {}
    }

    async function sync(mode) {
      var cfg = cfgLoad();
      if (!ready(cfg)) { status('off', 'Синхронизация не настроена'); return false; }
      if (busy) return false;
      busy = true;
      status('busy', 'Синхронизирую…');
      try {
        var local = adapter.getDoc();
        var row = await pull(cfg);
        var lt = docTime(local);
        var rt = rowTime(row);

        if (!row || !row.payload) {
          stamp(local, adapter.device);
          await push(cfg, local);
          adapter.setDoc(local);
          adapter.onDocChanged && adapter.onDocChanged();
          status('ok', 'Облако пустое — залил данные с этого устройства');
          return true;
        }

        if (rt > lt + 999) {
          adapter.backup && adapter.backup();
          var remote = row.payload;
          adapter.setDoc(remote);
          adapter.onDocChanged && adapter.onDocChanged();
          status('ok', 'Загрузил свежую версию из облака');
          return true;
        }

        if (lt > rt + 999) {
          var doc = local;
          if (!doc.sync || !doc.sync.updated_at) stamp(doc, adapter.device);
          await push(cfg, doc);
          adapter.setDoc(doc);
          adapter.onDocChanged && adapter.onDocChanged();
          status('ok', 'Отправил свои изменения в облако');
          return true;
        }

        status('ok', 'Уже синхронно');
        return true;
      } catch (e) {
        status('err', errText(e));
        return false;
      } finally {
        busy = false;
      }
    }

    async function pushOnly() {
      var cfg = cfgLoad();
      if (!ready(cfg)) { status('off', 'Синхронизация не настроена'); return false; }
      if (busy) return false;
      busy = true;
      status('busy', 'Отправляю…');
      try {
        var doc = adapter.getDoc();
        stamp(doc, adapter.device);
        adapter.setDoc(doc);
        await push(cfg, doc);
        status('ok', 'Отправлено в облако');
        return true;
      } catch (e) {
        status('err', errText(e));
        return false;
      } finally {
        busy = false;
      }
    }

    async function pullOnly() {
      var cfg = cfgLoad();
      if (!ready(cfg)) { status('off', 'Синхронизация не настроена'); return false; }
      if (busy) return false;
      busy = true;
      status('busy', 'Скачиваю…');
      try {
        var row = await pull(cfg);
        if (!row || !row.payload) { status('err', 'В облаке пока ничего нет'); return false; }
        adapter.backup && adapter.backup();
        adapter.setDoc(row.payload);
        adapter.onDocChanged && adapter.onDocChanged();
        status('ok', 'Скачано из облака');
        return true;
      } catch (e) {
        status('err', errText(e));
        return false;
      } finally {
        busy = false;
      }
    }

    var timer = null;
    function autoPush() {
      var cfg = cfgLoad();
      if (!cfg.enabled || !ready(cfg)) return;
      clearTimeout(timer);
      timer = setTimeout(function () { sync('auto'); }, 2500);
    }

    /* Автономная работа: раз в минуту и при возврате в приложение —
       сами тянем/отправляем, кнопки не нужны. */
    var autoTimer = null;
    function startAuto() {
      if (autoTimer) return;
      autoTimer = setInterval(function () {
        var cfg = cfgLoad();
        if (cfg.enabled) sync('auto');
      }, 60000);
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (document.hidden) return;
          var cfg = cfgLoad();
          if (cfg.enabled) sync('focus');
        });
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('focus', function () {
          var cfg = cfgLoad();
          if (cfg.enabled) sync('focus');
        });
      }
    }
    startAuto();

    return {
      sync: sync,
      pushOnly: pushOnly,
      pullOnly: pullOnly,
      autoPush: autoPush,
      startAuto: startAuto,
      cfg: cfgLoad,
      saveCfg: function (c) { cfgSave(c); },
      ready: function () { return ready(cfgLoad()); }
    };
  }

  global.MZSync = {
    create: create,
    cfg: cfgLoad,
    saveCfg: cfgSave,
    ready: function () { return ready(cfgLoad()); },
    stamp: stamp
  };
})(window);
