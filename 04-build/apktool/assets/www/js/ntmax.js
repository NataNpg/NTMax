/* NTMax — modo lista M3U sobre a UI original do app.
   Mantem todas as telas originais; troca so a tela de entrada (login) e a de
   adicionar lista, e liga a API local no catalogo lido do M3U (link ou QR). */
(function () {
  if (window.NTMax) return;
  var doc = (typeof document !== 'undefined') ? document : null;
  var LISTS_KEY = 'ntmax.lists.v2';
  var PENDING_KEY = 'ntmax.pending.v1';
  var prog = { text: '', at: 0 };
  var memCats = {};
  var loginTab = 'm3u';
  var ingestP = null;
  var XT_BAD_LOGIN_MSG = 'Usuario ou senha Xtream incorretos. Confira e tente de novo.';
  var XT_INACTIVE_MSG = 'Sua conta Xtream nao esta ativa (expirada, bloqueada ou desativada).';
  var XT_NOT_XTREAM_MSG = 'O servidor nao respondeu como Xtream. Confira o endereco, usuario e senha.';
  var XT_EMPTY_MSG = 'Nenhum canal, filme ou serie encontrado nessa conta Xtream. Confira usuario, senha e servidor.';
  var WA_NUMBER = '5542998040495';
  var WA_DISPLAY = '(42) 99804-0495';
  var WA_TEXT = 'Quero solicitar minha lista do NTMax';
  var WA_URL = 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(WA_TEXT);

  function log() {
    try {
      var a = ['[NTMax]'];
      for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
      console.log.apply(console, a);
    } catch (e) {}
  }
  function norm(s) {
    s = String(s || '');
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return s.toLowerCase();
  }
  function safeLogo(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u) || /^data:image\//i.test(u)) return u;
    return '';
  }

  /* ================= M3U: leitura e validacao ================= */
  function parseM3U(text) {
    if (!text) return null;
    var t = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!/#EXTM3U/i.test(t) && !/#EXTINF:/i.test(t)) return null;
    // playlist HLS (lista de segmentos de um canal) nao e lista de canais
    if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|PLAYLIST-TYPE)/i.test(t) && !/group-title=|tvg-logo=|tvg-id=|tvg-name=/i.test(t)) {
      return { hlsStream: true };
    }
    var lines = t.split('\n');
    var out = [], pending = null, extgrp = '';
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (/^#EXTINF/i.test(line)) {
        var body = line.substring(line.indexOf(':') + 1);
        var comma = body.lastIndexOf(',');
        var head = comma >= 0 ? body.substring(0, comma) : body;
        var title = comma >= 0 ? body.substring(comma + 1).trim() : '';
        var attrs = {};
        var re = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g, m;
        while ((m = re.exec(head))) attrs[m[1].toLowerCase()] = m[2];
        pending = {
          name: title || attrs['tvg-name'] || '',
          logo: attrs['tvg-logo'] || '',
          group: attrs['group-title'] || '',
          tvgId: attrs['tvg-id'] || ''
        };
      } else if (/^#EXTGRP:/i.test(line)) {
        extgrp = line.substring(line.indexOf(':') + 1).trim();
      } else if (line.charAt(0) === '#') {
        // #EXTVLCOPT, #KODIPROP, #EXTM3U etc: ignorados
      } else {
        var url = line;
        var c = pending || { name: '', logo: '', group: '', tvgId: '' };
        var nm = (c.name || '').trim();
        if (!nm) {
          try { nm = decodeURIComponent(url.split('?')[0].split('#')[0].split('/').pop() || ''); } catch (e) { nm = ''; }
          if (!nm) nm = url;
        }
        var grp = (c.group || extgrp || 'Sem grupo').trim() || 'Sem grupo';
        out.push({ name: nm, url: url, logo: safeLogo(c.logo), group: grp, tvgId: c.tvgId || '' });
        pending = null;
      }
    }
    return out.length ? out : null;
  }

  function normalizeUrl(u) {
    u = String(u || '').trim();
    if (/^https?:\/\//i.test(u)) return u;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(u) || /^localhost(:\d+)?(\/|$)/i.test(u)) return 'http://' + u;
    return '';
  }

  function checkPlaylistText(txt) {
    if (!txt || !String(txt).trim()) return { ok: false, msg: 'O link respondeu vazio. Confira o endereco da lista.' };
    var head = String(txt).substr(0, 600).toLowerCase();
    if (head.indexOf('#extm3u') < 0 && head.indexOf('#extinf') < 0) {
      if (head.indexOf('<html') >= 0 || head.indexOf('<!doctype') >= 0) return { ok: false, msg: 'O link abriu uma pagina, nao uma lista M3U.' };
      if (head.indexOf('#ext-x-') >= 0) return { ok: false, msg: 'Esse link e de um canal (.m3u8), nao de uma lista M3U.' };
      return { ok: false, msg: 'O link nao retornou uma lista M3U (nao encontrei #EXTM3U).' };
    }
    var parsed = parseM3U(txt);
    if (parsed && parsed.hlsStream) return { ok: false, msg: 'Esse link e de um canal (.m3u8), nao uma lista M3U de canais.' };
    if (!parsed || !parsed.length) return { ok: false, msg: 'O conteudo nao parece uma lista M3U (precisa comecar com #EXTM3U e ter canais).' };
    return { ok: true, parsed: parsed };
  }

  var FETCH_TIMEOUT_MS = 180000;
  function fetchText(url, timeoutMs, onProg) {
    var ms = timeoutMs || FETCH_TIMEOUT_MS;
    var secs = Math.round(ms / 1000);
    var t0 = Date.now();
    return new Promise(function (resolve, reject) {
      log('fetch start ' + String(url).replace(/(password|username|token)=([^&]+)/gi, '$1=***'));
      var x = new XMLHttpRequest();
      var done = false, wd = null, lastProg = 0;
      function finish(err, val) {
        if (done) return;
        done = true;
        if (wd) { clearTimeout(wd); wd = null; }
        if (err) reject(err); else resolve(val);
      }
      try { x.open('GET', url, true); } catch (e) { finish({ message: 'Nao consegui iniciar a busca do link.' }); return; }
      x.timeout = ms;
      try { x.setRequestHeader('Accept', '*/*'); } catch (e) {}
      x.onprogress = function (ev) {
        try {
          var loaded = (ev && ev.loaded) || 0, total = (ev && ev.lengthComputable) ? ev.total : 0;
          if (Date.now() - lastProg >= 1000) { lastProg = Date.now(); log('fetch progress loaded=' + loaded + (total ? ' total=' + total : '')); }
          if (typeof onProg === 'function') onProg(loaded, total);
        } catch (e) {}
      };
      x.onload = function () {
        var st = x.status || 0;
        log('fetch done status=' + st + ' bytes=' + (x.responseText ? x.responseText.length : 0) + ' ms=' + (Date.now() - t0));
        if (st && (st < 200 || st >= 300)) { finish({ message: 'O servidor respondeu HTTP ' + st + ' ao buscar a lista.' }); return; }
        finish(null, x.responseText || '');
      };
      x.onerror = function () { log('fetch error ms=' + (Date.now() - t0)); finish({ message: 'Falha de rede: nao consegui acessar o link. Verifique a internet e o endereco.' }); };
      x.ontimeout = function () { log('fetch timeout ms=' + (Date.now() - t0)); finish({ message: 'Tempo esgotado (' + secs + 's) ao buscar a lista no link. O servidor demorou muito para responder; tente de novo.' }); };
      wd = setTimeout(function () {
        if (done) return;
        log('fetch watchdog ms=' + (Date.now() - t0));
        try { if (typeof x.abort === 'function') x.abort(); } catch (e) {}
        finish({ message: 'Tempo esgotado (' + secs + 's) ao buscar a lista no link. O servidor demorou muito para responder; tente de novo.' });
      }, ms + 5000);
      try { x.send(); } catch (e) { finish({ message: 'Nao consegui iniciar a busca do link.' }); }
    });
  }

  function ingestText(text, source, url) {
    var txt = String(text || '').trim();
    var chk = checkPlaylistText(txt);
    if (!chk.ok) return { ok: false, msg: chk.msg };
    var title = (source === 'url' && url) ? titleOfUrl(url) : 'Lista do QR';
    return { ok: true, raw: txt, count: chk.parsed.length, source: source, url: url || '', title: title };
  }

  /* ================= progresso e ponte nativa ================= */
  function setProg(text) { if (text) { prog.text = String(text); prog.at = Date.now(); } }
  function resetProg() { prog.text = ''; prog.at = 0; }
  function fmtBytes(n) {
    if (n == null) return '';
    if (n < 1048576) return Math.round(n / 1024) + ' KB';
    return (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
  }
  function fmtProg(loaded, total) {
    var s = 'Baixando a lista… ' + fmtBytes(loaded);
    if (total && total > 0 && loaded <= total) s += ' de ' + fmtBytes(total) + ' (' + Math.min(100, Math.floor(loaded * 100 / total)) + '%)';
    return s;
  }
  function progressText(base, s) {
    if (prog.text && (Date.now() - prog.at) < 5000) return prog.text;
    return s >= 3 ? base + ' ' + s + 's' : base;
  }
  function startBusyTicker(base, apply) {
    resetProg();
    return waitTicker(function (s) { apply(progressText(base, s)); });
  }
  function ingestBridge() {
    var nb = (typeof window !== 'undefined') ? window.NtIngest : null;
    return (nb && typeof nb.start === 'function' && typeof nb.readChunk === 'function') ? nb : null;
  }
  function isNative(l) { return !!(l && l.native === true && (l.kind === 'm3u' || l.kind === 'xtream')); }
  function isXtream(l) { return !!(l && l.kind === 'xtream'); }
  function newListId() { return 'l' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }

  function nativeRun(kind, listId, a, b, c, onProg) {
    return new Promise(function (resolve, reject) {
      var nb = ingestBridge();
      if (!nb) { reject({ message: 'Ponte de download indisponivel.' }); return; }
      var info = null;
      try {
        var st = nb.start(String(kind), String(listId), String(a == null ? '' : a), String(b == null ? '' : b), String(c == null ? '' : c));
        info = (st && typeof st === 'object') ? st : JSON.parse(String(st || '{}'));
      } catch (e) { info = null; }
      if (!info || !info.ok || !info.job) { reject({ message: 'Nao consegui iniciar o download da lista.' }); return; }
      var job = info.job;
      var prev = ingestP;
      if (prev) {
        if (prev.timer) clearTimeout(prev.timer);
        ingestP = null;
        try { if (typeof prev.reject === 'function') prev.reject({ message: 'Outra lista comecou a carregar.' }); } catch (e) {}
      }
      function arm() {
        if (!ingestP || ingestP.job !== job) return;
        if (ingestP.timer) clearTimeout(ingestP.timer);
        ingestP.timer = setTimeout(function () {
          if (!ingestP || ingestP.job !== job) return;
          log('ingest watchdog job=' + job);
          try { nb.cancel(); } catch (e) {}
          var rej = ingestP.reject;
          ingestP = null;
          rej({ message: 'Tempo esgotado: a lista parou de responder. Verifique a internet e tente de novo.' });
        }, 75000);
      }
      ingestP = { job: job, timer: null, onProg: onProg, reject: reject, arm: arm, resolve: resolve };
      arm();
    });
  }
  if (typeof window !== 'undefined') {
    window.__ntIngestProg = function (ev) {
      try {
        if (!ingestP || !ev || ingestP.job !== ev.job) return;
        if (typeof ingestP.arm === 'function') ingestP.arm();
        if (ev.text) setProg(String(ev.text));
        if (typeof ingestP.onProg === 'function') { try { ingestP.onProg(ev); } catch (e) {} }
      } catch (e) {}
    };
    window.__ntIngestDone = function (ev) {
      try {
        if (!ingestP || !ev || ingestP.job !== ev.job) return;
        var p = ingestP;
        ingestP = null;
        if (p.timer) clearTimeout(p.timer);
        p.resolve(ev);
      } catch (e) {}
    };
  }

  /* intencao de download salva fora da lista: sobrevive a recarga da pagina.
     o job nativo continua rodando e o boot seguinte se reconecta a ele. */
  function setPendingIntent(p) {
    var rec = {}, k;
    for (k in p) { if (Object.prototype.hasOwnProperty.call(p, k)) rec[k] = p[k]; }
    rec.at = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    try { localStorage.setItem(PENDING_KEY, JSON.stringify(rec)); } catch (e) { log('pending write fail ' + ((e && e.message) || e)); }
    return rec.at;
  }
  function readPendingIntent() {
    try {
      var s = localStorage.getItem(PENDING_KEY);
      if (!s) return null;
      var p = JSON.parse(s);
      if (!p || !p.id) return null;
      if (p.kind === 'm3u' && p.url) return p;
      if (p.kind === 'xtream' && p.base && p.user && p.pass) return p;
      return null;
    } catch (e) { return null; }
  }
  function clearPendingIntent(nonce) {
    try {
      if (nonce) {
        var cur = readPendingIntent();
        if (cur && cur.at !== nonce) return;
      }
      localStorage.removeItem(PENDING_KEY);
    } catch (e) {}
  }

  function findM3uList(url) {
    var ls = snapshotLists(), nu = String(url || '').replace(/\/+$/, '');
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (l.kind === 'xtream') continue;
      if (nu && l.url && String(l.url).replace(/\/+$/, '') === nu) return l;
    }
    return null;
  }
  function findXtreamList(base, user) {
    var ls = snapshotLists(), nb = String(base || '').replace(/\/+$/, '');
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (l.kind === 'xtream' && String(l.base || '').replace(/\/+$/, '') === nb && String(l.user || '') === String(user || '')) return l;
    }
    return null;
  }

  function savePreparedList(spec, source, bytes) {
    var lists = snapshotLists();
    var id = String(spec.id);
    var found = null, now = Date.now();
    for (var i = 0; i < lists.length; i++) {
      var l = lists[i];
      if (String(l.id) === id) { found = l; break; }
      if (spec.kind === 'xtream') {
        if (l.kind === 'xtream' && String(l.base || '').replace(/\/+$/, '') === String(spec.base || '').replace(/\/+$/, '') && String(l.user || '') === String(spec.user || '')) { found = l; break; }
      } else if (spec.url && l.url && l.kind !== 'xtream' && String(l.url).replace(/\/+$/, '') === String(spec.url).replace(/\/+$/, '')) { found = l; break; }
    }
    var existed = !!found, list, oldId = '';
    if (found) {
      list = found;
      oldId = String(found.id);
    } else {
      list = { id: id };
    }
    list.id = id;
    list.title = spec.title || list.title || 'Lista M3U';
    list.host = spec.host || list.host || '';
    list.kind = spec.kind || 'm3u';
    list.source = spec.source || source || 'url';
    list.native = spec.native !== false;
    list.updatedAt = now;
    delete list.metaOnly;
    delete list.raw;
    if (list.kind === 'xtream') {
      list.base = String(spec.base || ''); list.user = String(spec.user || ''); list.pass = String(spec.pass || '');
      delete list.url;
    } else {
      list.url = String(spec.url || '');
    }
    if (spec.counts) list.counts = spec.counts;
    if (spec.items != null) list.items = spec.items;
    list.bytes = bytes || spec.bytes || 0;
    if (spec.cat) memCats[String(list.id)] = spec.cat;
    if (oldId && oldId !== id) {
      try { var nb0 = ingestBridge(); if (nb0 && typeof nb0.remove === 'function') nb0.remove(oldId); } catch (e) {}
    }
    var dedup = [];
    for (var j = 0; j < lists.length; j++) {
      var x = lists[j];
      if (x === list) { dedup.push(x); continue; }
      if (String(x.id) === String(list.id)) continue;
      if (list.kind === 'xtream' && x.kind === 'xtream' && String(x.base || '').replace(/\/+$/, '') === String(list.base || '').replace(/\/+$/, '') && String(x.user || '') === String(list.user || '')) continue;
      if (list.kind !== 'xtream' && x.kind !== 'xtream' && x.url && list.url && String(x.url).replace(/\/+$/, '') === String(list.url).replace(/\/+$/, '')) continue;
      dedup.push(x);
    }
    if (dedup.indexOf(list) < 0) dedup.push(list);
    var persisted = persistLists(dedup);
    catCache = { id: null, updatedAt: 0, cat: null };
    log('list added id=' + list.id + ' existed=' + existed + ' bytes=' + (bytes || 0) + ' persisted=' + persisted);
    return { list: list, existed: existed, persisted: persisted };
  }

  /* ================= Xtream: enderecos e leitura ================= */
  function encComp(s) {
    try { return encodeURIComponent(String(s == null ? '' : s)); } catch (e) { return String(s == null ? '' : s); }
  }
  function hostOk(h) {
    if (!h) return false;
    if (/^localhost$/i.test(h)) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(h);
  }
  function normXtreamBase(host) {
    var s = String(host == null ? '' : host).trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return '';
      s = 'http://' + s;
    }
    s = s.replace(/^([a-z][a-z0-9+.-]*):\/\//i, function (m, p) { return p.toLowerCase() + '://'; });
    s = s.replace(/[?#].*$/, '');
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/(player_api\.php|get\.php|xmltv\.php)$/i, '');
    s = s.replace(/\/+$/, '');
    if (!/^https?:\/\/[a-z0-9._-]+(:\d{1,5})?(\/[^\s]*)?$/i.test(s)) return '';
    var h = hostOf(s);
    if (!hostOk(h)) return '';
    return s;
  }
  function decodeQ(s) { try { return decodeURIComponent(String(s).replace(/\+/g, ' ')); } catch (e) { return String(s); } }
  function qp(q, name) {
    var parts = String(q || '').split('&');
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      var k = eq >= 0 ? parts[i].substring(0, eq) : parts[i];
      if (k === name) return eq >= 0 ? decodeQ(parts[i].substring(eq + 1)) : '';
    }
    return null;
  }
  function detectXtream(text) {
    var t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!t) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?\//i.test(t)) return null;
      t = 'http://' + t;
    }
    if (!/^https?:\/\//i.test(t)) return null;
    var m = /^(https?:\/\/[^\s?#]+?\.php)(\?[^\s#]*)/i.exec(t);
    if (m) {
      var q = m[2].substring(1);
      var u = qp(q, 'username'), p = qp(q, 'password');
      if (u != null && u !== '' && p != null && p !== '') {
        var base1 = normXtreamBase(m[1]);
        if (base1) return { base: base1, user: u, pass: p };
      }
      return null;
    }
    var mm = /^(https?:\/\/[^\/?#]+(?:\/[^\/?#]+)*?)\/(live|movie|series)\/([^\/?#]+)\/([^\/?#]+)\/([^\/?#]+)\.([A-Za-z0-9]{1,6})(?:[?#].*)?$/i.exec(t);
    if (mm) {
      var base2 = normXtreamBase(mm[1]);
      if (!base2) return null;
      var u2, p2;
      try { u2 = decodeURIComponent(mm[3]); } catch (e) { u2 = mm[3]; }
      try { p2 = decodeURIComponent(mm[4]); } catch (e) { p2 = mm[4]; }
      if (!u2 || !p2) return null;
      return { base: base2, user: u2, pass: p2 };
    }
    return null;
  }

  function xb(v) { return String(v == null ? '' : v).replace(/[^\w-]/g, '').slice(0, 40); }
  function xExt(v) { var s = String(v || ''); return /^[A-Za-z0-9]{1,5}$/.test(s) ? s : 'mp4'; }
  function xCatName(v) { var s = String(v || '').replace(/^(filmes?|movies?|vod|s[eé]ries?|canais|canal|tv|ao vivo|live)\s*[|:\-]\s*/i, ''); return s || 'Outros'; }
  function xYear(v) { var m = /\((\d{4})\)/.exec(v || ''); return m ? +m[1] : null; }
  function xTitle(v) { return String(v || '').replace(/\s*\(\d{4}\)\s*/, ' ').trim(); }
  function xKey(v) { return v == null ? '' : String(v); }
  function xCatMap(list) {
    var map = {};
    if (Object.prototype.toString.call(list) !== '[object Array]') return map;
    for (var i = 0; i < list.length; i++) {
      var a = list[i] || {};
      map[xKey(a.category_id)] = { g: xCatName(a.category_name), i: i };
    }
    return map;
  }
  function xPick(map, it) { return (map && map[xKey(it && it.category_id)]) || { g: 'Outros', i: 100000 }; }
  function xtreamErr(err) {
    var msg = (err && err.message) || '';
    if (/Tempo esgotado/.test(msg)) return 'O servidor Xtream demorou para responder. Tente de novo.';
    var m = /HTTP (\d+)/.exec(msg);
    if (m) return 'O servidor Xtream respondeu com erro ' + m[1] + '.';
    if (/Falha de rede/.test(msg)) return 'Nao consegui conectar ao servidor Xtream. Verifique a internet e o endereco.';
    return msg || 'Nao consegui conectar ao servidor Xtream. Verifique a internet e o endereco.';
  }
  function fetchJson(url, timeoutMs) {
    return fetchText(url, timeoutMs || 120000).then(function (txt) {
      try { return JSON.parse(txt); } catch (e) { throw { message: XT_NOT_XTREAM_MSG }; }
    }, function (err) {
      throw { message: xtreamErr(err) };
    });
  }

  /* Xtream pelo JS (sem a ponte nativa: Chromium/testes; tambem serve de reserva) */
  function xtreamLoadJs(base, user, pass, onProg, cb) {
    var N = String(base).replace(/\/+$/, '');
    var O = encComp(user), P = encComp(pass);
    var authUrl = N + '/player_api.php?username=' + O + '&password=' + P;
    var Q = authUrl + '&action=';
    function note(t) { if (typeof onProg === 'function') { try { onProg(t); } catch (e) {} } }
    var p;
    try {
      note('Conectando ao Xtream…');
      p = fetchJson(authUrl, 90000).then(function (au) {
        var ui = null, empty = false;
        if (Object.prototype.toString.call(au) === '[object Array]') empty = au.length === 0;
        else if (au && typeof au === 'object') {
          if (Object.prototype.toString.call(au.user_info) === '[object Array]') empty = au.user_info.length === 0;
          else if (au.user_info && typeof au.user_info === 'object') ui = au.user_info;
        }
        if (ui) {
          var stt = String(ui.status || '').toLowerCase();
          if (/expired|banned|disabled|inactive/.test(stt)) throw { message: XT_INACTIVE_MSG };
          var a = ui.auth;
          if (!(a === true || a === 1 || a === '1' || String(a).toLowerCase() === 'true')) throw { message: XT_BAD_LOGIN_MSG };
        } else if (empty) { throw { message: XT_BAD_LOGIN_MSG }; }
        else { throw { message: XT_NOT_XTREAM_MSG }; }
        note('Buscando canais…');
        var liveCats = null, live = null, vodCats = null, vod = null, serCats = null, ser = null;
        return fetchJson(Q + 'get_live_categories', 120000).then(function (r) {
          liveCats = xCatMap(r);
          return fetchJson(Q + 'get_live_streams', 180000);
        }).then(function (r) {
          live = Object.prototype.toString.call(r) === '[object Array]' ? r : [];
          note('Buscando canais… ' + live.length);
          return fetchJson(Q + 'get_vod_categories', 120000);
        }).then(function (r) {
          vodCats = xCatMap(r);
          return fetchJson(Q + 'get_vod_streams', 180000);
        }).then(function (r) {
          vod = Object.prototype.toString.call(r) === '[object Array]' ? r : [];
          note('Buscando filmes… ' + vod.length);
          return fetchJson(Q + 'get_series_categories', 120000);
        }).then(function (r) {
          serCats = xCatMap(r);
          return fetchJson(Q + 'get_series', 180000);
        }).then(function (r) {
          ser = Object.prototype.toString.call(r) === '[object Array]' ? r : [];
          var channels = [], movies = [], series = [], T = 100, i, a0, cat;
          for (i = 0; i < live.length; i++) {
            a0 = live[i] || {};
            cat = xPick(liveCats, a0);
            channels.push({ id: 'c' + xb(a0.stream_id), type: 'live', number: ++T, name: a0.name || '', genre: cat.g, gi: cat.i, poster: a0.stream_icon || '', stream: N + '/live/' + user + '/' + pass + '/' + xb(a0.stream_id) + '.ts', now: '', next: '', progress: 0 });
          }
          for (i = 0; i < vod.length; i++) {
            a0 = vod[i] || {};
            cat = xPick(vodCats, a0);
            movies.push({ id: 'm' + xb(a0.stream_id), type: 'movie', title: xTitle(a0.name), year: xYear(a0.name) || (+a0.year || null), genre: cat.g, gi: cat.i, poster: a0.stream_icon || '', stream: N + '/movie/' + user + '/' + pass + '/' + xb(a0.stream_id) + '.' + xExt(a0.container_extension), plot: a0.plot || '', added: +a0.added || 0 });
          }
          for (i = 0; i < ser.length; i++) {
            a0 = ser[i] || {};
            cat = xPick(serCats, a0);
            series.push({ id: 's' + xb(a0.series_id), type: 'series', title: xTitle(a0.name), name: a0.name || '', year: xYear(a0.name), genre: cat.g, gi: cat.i, poster: a0.cover || '', plot: a0.plot || '', episodes: [], seasons: 0, added: (+a0.last_modified || +a0.added) || 0, _xt: { api: Q, base: N, user: user, pass: pass, id: xb(a0.series_id) } });
          }
          var items = channels.length + movies.length + series.length;
          if (!items) throw { message: XT_EMPTY_MSG };
          note('Buscando séries… ' + series.length);
          note('Salvando lista…');
          return { ok: true, cat: { channels: channels, movies: movies, series: series }, counts: { channels: channels.length, movies: movies.length, series: series.length }, items: items, bytes: 0 };
        });
      });
    } catch (e) { cb({ ok: false, msg: (e && e.message) || XT_NOT_XTREAM_MSG }); return; }
    p.then(function (res) { cb(res); }, function (err) { cb({ ok: false, msg: (err && err.message) || XT_NOT_XTREAM_MSG }); });
  }

  function runXtreamData(v, onProg, cb) {
    var base = normXtreamBase(v && v.base), user = String((v && v.user) || '').trim(), pass = String((v && v.pass) || '');
    if (!base) { cb({ ok: false, msg: 'Endereco do servidor Xtream invalido. Use algo como http://servidor.com:8080.' }); return; }
    if (!user) { cb({ ok: false, msg: 'Digite o usuario do Xtream.' }); return; }
    if (!pass) { cb({ ok: false, msg: 'Digite a senha do Xtream.' }); return; }
    var existing = findXtreamList(base, user);
    var id = existing ? existing.id : newListId();
    var host = hostOf(base) || 'Xtream';
    var title = host + ' · Xtream';
    var nb = ingestBridge();
    var t0 = Date.now();
    if (!nb) {
      setProg('Conectando ao Xtream…');
      try {
        xtreamLoadJs(base, user, pass, function (t) { setProg(t); }, function (res) {
          if (!res.ok) { log('xtream fail ' + (res.msg || '')); cb(res); return; }
          log('xtream done items=' + res.items + ' ms=' + (Date.now() - t0));
          var spec = { id: id, title: title, host: host, base: base, user: user, pass: pass, kind: 'xtream', source: 'xtream', native: false, counts: res.counts, items: res.items, bytes: 0, cat: res.cat };
          var saved = savePreparedList(spec, 'xtream', 0);
          cb({ ok: true, prepared: true, list: saved.list, existed: saved.existed, persisted: saved.persisted, count: spec.items, source: 'xtream', bytes: 0 });
        });
      } catch (e) { cb({ ok: false, msg: (e && e.message) || XT_NOT_XTREAM_MSG }); }
      return;
    }
    log('xtream start host=' + host);
    var pnonce = setPendingIntent({ kind: 'xtream', id: id, base: base, user: user, pass: pass, title: title, host: host });
    nativeRun('xtream', id, base, user, pass, onProg).then(function (ev) {
      if (ev.cancelled) return;
      if (!ev.ok) { clearPendingIntent(pnonce); log('xtream fail ms=' + (Date.now() - t0) + ' msg=' + (ev.msg || '')); cb({ ok: false, msg: ev.msg || XT_NOT_XTREAM_MSG }); return; }
      log('xtream done items=' + (ev.items || 0) + ' ms=' + (ev.ms || (Date.now() - t0)));
      var spec = { id: id, title: title, host: host, base: base, user: user, pass: pass, kind: 'xtream', source: 'xtream', native: true, counts: ev.counts || null, items: ev.items || 0, bytes: ev.bytes || 0 };
      var saved = savePreparedList(spec, 'xtream', ev.bytes || 0);
      clearPendingIntent(pnonce);
      cb({ ok: true, prepared: true, list: saved.list, existed: saved.existed, persisted: saved.persisted, count: spec.items, source: 'xtream', bytes: ev.bytes || 0 });
    }, function (err) {
      clearPendingIntent(pnonce);
      log('xtream fail ms=' + (Date.now() - t0));
      cb({ ok: false, msg: (err && err.message) || XT_NOT_XTREAM_MSG });
    });
  }

  function runM3uUrl(u, listId, onProg, cb) {
    var nb = ingestBridge();
    if (!nb) {
      fetchText(u, 0, function (loaded, total) { setProg(fmtProg(loaded, total)); }).then(function (txt) {
        var r;
        try { r = ingestText(txt, 'url', u); } catch (e) { r = { ok: false, msg: 'Nao consegui ler a lista: ela pode ser grande demais para este aparelho.' }; }
        cb(r);
      }, function (err) {
        cb({ ok: false, msg: (err && err.message) || 'Falha de rede: nao consegui acessar o link. Verifique a internet e o endereco.' });
      }).catch(function (e) { cb({ ok: false, msg: (e && e.message) || 'Falha ao ler a lista.' }); });
      return;
    }
    var existing = findM3uList(u);
    var id = listId || (existing ? existing.id : newListId());
    log('fetch start ' + String(u).replace(/(password|username|token)=([^&]+)/gi, '$1=***'));
    var t0 = Date.now();
    var pnonce = setPendingIntent({ kind: 'm3u', id: id, url: u, title: titleOfUrl(u), host: hostOf(u) });
    nativeRun('m3u', id, u, '', '', onProg).then(function (ev) {
      if (ev.cancelled) return;
      if (!ev.ok) {
        clearPendingIntent(pnonce);
        log('fetch error ms=' + (Date.now() - t0) + ' msg=' + (ev.msg || ''));
        cb({ ok: false, msg: ev.msg || 'Falha de rede: nao consegui acessar o link. Verifique a internet e o endereco.' });
        return;
      }
      log('fetch done status=200 bytes=' + (ev.bytes || 0) + ' ms=' + (ev.ms || (Date.now() - t0)));
      var spec = { id: id, title: titleOfUrl(u), host: hostOf(u), url: u, kind: 'm3u', source: 'url', native: true, counts: ev.counts || null, items: ev.items || 0, bytes: ev.bytes || 0 };
      var saved = savePreparedList(spec, 'url', ev.bytes || 0);
      clearPendingIntent(pnonce);
      cb({ ok: true, prepared: true, list: saved.list, existed: saved.existed, persisted: saved.persisted, count: spec.items, source: 'url', bytes: ev.bytes || 0 });
    }, function (err) {
      clearPendingIntent(pnonce);
      log('fetch error ms=' + (Date.now() - t0));
      cb({ ok: false, msg: (err && err.message) || 'Falha de rede: nao consegui acessar o link. Verifique a internet e o endereco.' });
    });
  }

  var resuming = false;
  function resumePending() {
    if (resuming) return Promise.resolve(false);
    var p = readPendingIntent();
    if (!p) return Promise.resolve(false);
    if (!ingestBridge()) return Promise.resolve(false);
    resuming = true;
    log('pending resume kind=' + p.kind + ' id=' + p.id);
    return new Promise(function (resolve) {
      function fin(r) {
        resuming = false;
        if (r && r.ok) {
          log('pending ok id=' + ((r.list && r.list.id) || p.id) + ' count=' + r.count);
          if (doc && doc.getElementById('nt-go') && !storeGet('token', '')) {
            try { finishLogin(r); } catch (e) { log('pending finish err ' + ((e && e.message) || e)); }
          }
        } else {
          log('pending fail id=' + p.id + ' msg=' + ((r && r.msg) || ''));
        }
        resolve(!!(r && r.ok));
      }
      try {
        if (p.kind === 'xtream') runXtreamData({ base: p.base, user: p.user, pass: p.pass }, null, fin);
        else runM3uUrl(p.url, p.id, null, fin);
      } catch (e) { fin({ ok: false, msg: (e && e.message) || String(e) }); }
    });
  }

  /* entrada unica: texto de QR, link digitado ou lista colada. NAO salva aqui. */
  function runLoad(input, onProg, cb) {
    var called = false;
    function done(r) {
      if (called) return;
      called = true;
      try { (cb || function () {})(r); } catch (e) { log('runLoad cb err ' + ((e && e.message) || e)); }
    }
    try {
      if (input && typeof input === 'object' && input.xtream) {
        runXtreamData(input.xtream, onProg, done);
        return;
      }
      var text = String(input || '').replace(/^\uFEFF/, '').trim();
      var xd0 = detectXtream(text);
      var kindTxt = (/#EXTM3U/i.test(text) || /#EXTINF:/i.test(text)) ? 'm3u' : (xd0 ? 'xtream' : (normalizeUrl(text) ? 'url' : 'other'));
      log('input len=' + text.length + ' kind=' + kindTxt);
      if (!text) { done({ ok: false, msg: 'Nada para carregar. Leia um QR ou cole o link da lista.' }); return; }
      if (/#EXTM3U/i.test(text) || /#EXTINF:/i.test(text)) { done(ingestText(text, 'qr', '')); return; }
      if (xd0) { runXtreamData(xd0, onProg, done); return; }
      var u = normalizeUrl(text);
      if (u) { runM3uUrl(u, null, onProg, done); return; }
      if (/^[A-Za-z0-9+/=\s]{40,}$/.test(text)) {
        try {
          var dec = atob(text.replace(/\s+/g, ''));
          if (/#EXTM3U/i.test(dec)) {
            var fixed = dec;
            try { fixed = decodeURIComponent(escape(dec)); } catch (e2) {}
            done(ingestText(fixed, 'qr', ''));
            return;
          }
        } catch (e) {}
      }
      done({ ok: false, msg: 'O QR foi lido, mas nao e um link nem uma lista M3U. Conteudo: ' + text.substr(0, 60) });
    } catch (e) {
      log('runLoad err ' + ((e && e.message) || e));
      done({ ok: false, msg: 'Nao consegui ler a lista. Tente de novo.' });
    }
  }
  function handleInput(rawText, cb) { runLoad(rawText, null, cb); }

  /* ================= listas salvas (v2) ================= */
  var memOnly = []; // listas que nao couberam no localStorage (valem nesta sessao)

  function readStore() {
    try {
      var raw = localStorage.getItem(LISTS_KEY);
      if (!raw) return { v: 2, lists: [] };
      var d = JSON.parse(raw);
      if (d && Object.prototype.toString.call(d.lists) === '[object Array]') {
        return { v: 2, lists: d.lists.filter(function (l) {
          return l && l.id && (typeof l.raw === 'string' || l.native === true || l.kind === 'xtream' || (l.metaOnly === true && !!(l.url || l.base)));
        }) };
      }
    } catch (e) { log('store read fail ' + e); }
    return { v: 2, lists: [] };
  }
  function writeStore(d) {
    try { localStorage.setItem(LISTS_KEY, JSON.stringify({ v: 2, lists: d.lists })); return true; }
    catch (e) { log('store write fail ' + (e && e.name)); return false; }
  }
  function snapshotLists() {
    var stored = readStore().lists;
    if (!memOnly.length) return stored;
    var byId = {}, seen = {}, out = [], i;
    for (i = 0; i < memOnly.length; i++) byId[String(memOnly[i].id)] = memOnly[i];
    for (i = 0; i < stored.length; i++) {
      var id = String(stored[i].id);
      seen[id] = 1;
      out.push(byId[id] || stored[i]);
    }
    for (i = 0; i < memOnly.length; i++) if (!seen[String(memOnly[i].id)]) out.push(memOnly[i]);
    return out;
  }
  function persistLists(lists) {
    if (writeStore({ v: 2, lists: lists })) { memOnly = []; return true; }
    // nao coube tudo: guarda o maximo possivel em disco, o resto fica so na memoria (sem cortar a lista).
    // listas de link que nao couberam guardam ao menos o link (metaOnly) para baixar de novo ao reabrir o app.
    var kept = [], keptIds = {};
    for (var i = lists.length - 1; i >= 0; i--) {
      var trial = [lists[i]].concat(kept);
      if (writeStore({ v: 2, lists: trial })) { kept = trial; keptIds[String(lists[i].id)] = 1; }
    }
    memOnly = [];
    var metas = [];
    for (var j = 0; j < lists.length; j++) {
      var l = lists[j];
      if (keptIds[String(l.id)]) continue;
      memOnly.push(l);
      if (l.kind === 'xtream' && l.base) {
        metas.push({ id: l.id, title: l.title, host: l.host, base: l.base, user: l.user, pass: l.pass, kind: 'xtream', source: 'xtream', updatedAt: l.updatedAt, metaOnly: true });
      } else if (l.source === 'url' && l.url) {
        metas.push({ id: l.id, title: l.title, host: l.host, url: l.url, source: 'url', updatedAt: l.updatedAt, metaOnly: true });
      }
    }
    var out = kept.concat(metas);
    var savedMeta = metas.length ? writeStore({ v: 2, lists: out }) : true;
    log('storage full: stored=' + kept.length + ' meta=' + (savedMeta ? metas.length : 0) + ' memory=' + memOnly.length);
    return false;
  }
  function getLists() { return snapshotLists(); }

  /* listas que precisam ser carregadas de novo ao reabrir o app (sem texto e sem arquivos prontos) */
  function bridgeHas(l) {
    if (!isNative(l)) return false;
    var nb = ingestBridge();
    if (!nb) return false;
    try { return String(nb.has(String(l.id))) === '1'; } catch (e) { return false; }
  }
  function pendingHydrate() {
    var ls = snapshotLists(), out = [];
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (typeof l.raw === 'string') continue;
      if (isNative(l)) { if (bridgeHas(l)) continue; out.push(l); continue; }
      if (isXtream(l)) { if (memCats[String(l.id)]) continue; out.push(l); continue; }
      if (l.metaOnly === true && (l.url || l.base)) { out.push(l); continue; }
    }
    return out;
  }
  var hydrating = false;
  function hydrateMissing() {
    if (hydrating) return Promise.resolve(false);
    var pend = pendingHydrate();
    if (!pend.length) return Promise.resolve(false);
    hydrating = true;
    log('hydrate start lists=' + pend.length);
    var i = 0, any = false;
    return new Promise(function (done) {
      function next() {
        if (i >= pend.length) {
          hydrating = false;
          log('hydrate done ok=' + any);
          if (any) {
            try {
              var tk = storeGet('token', '');
              if (!tk) {
                var lsH = getLists(), pick = null, plH = storeGet('pl', '');
                for (var h = 0; h < lsH.length; h++) if (String(lsH[h].id) === String(plH)) { pick = lsH[h]; break; }
                if (!pick) pick = lsH[0];
                if (pick) {
                  Store.set('pl', pick.id);
                  if (!storeGet('plBase', '')) Store.set('plBase', lsH[0].id);
                  tk = 'm3u-' + pick.id + '-' + Date.now();
                  Store.set('token', tk);
                }
              }
              if (tk && typeof App !== 'undefined' && App && typeof App.signedIn === 'function') App.signedIn(tk, true);
            } catch (e) { log('hydrate reload err ' + e); }
          }
          done(any);
          return;
        }
        var m = pend[i++];
        var finished = false;
        function finishOne(ok, extra) {
          if (finished) return;
          finished = true;
          if (ok) any = true;
          log((ok ? 'hydrate ok' : 'hydrate fail') + ' id=' + m.id + ' ' + (extra || ''));
          next();
        }
        try {
          if (isXtream(m)) {
            runXtreamData({ base: m.base, user: m.user, pass: m.pass }, null, function (r) {
              if (r.ok) finishOne(true, 'items=' + r.count + ' persisted=' + r.persisted);
              else finishOne(false, r.msg || '');
            });
            return;
          }
          if (m.url) {
            var nb = ingestBridge();
            if (nb) {
              runM3uUrl(m.url, m.id, null, function (r) {
                if (r.ok) finishOne(true, 'bytes=' + (r.bytes || 0) + ' persisted=' + r.persisted);
                else finishOne(false, r.msg || '');
              });
              return;
            }
            fetchText(m.url).then(function (txt) {
              var chk = checkPlaylistText(txt);
              if (!chk.ok) { finishOne(false, chk.msg); return; }
              var r = addListFromRaw(txt, { source: 'url', url: m.url, title: m.title });
              finishOne(true, 'bytes=' + txt.length + ' persisted=' + r.persisted);
            }, function (err) {
              finishOne(false, (err && err.message) || String(err));
            }).catch(function (e) { finishOne(false, (e && e.message) || String(e)); });
            return;
          }
          finishOne(false, 'sem origem');
        } catch (e) { finishOne(false, (e && e.message) || String(e)); }
      }
      next();
    });
  }
  function hostOf(u) {
    var m = /^[a-z][a-z0-9+.-]*:\/\/([^\/:?#]+)/i.exec(String(u || ''));
    return m ? m[1] : '';
  }
  function titleOfUrl(u) {
    u = String(u || '');
    var host = hostOf(u);
    var path = u.split(/[?#]/)[0].replace(/^[a-z][a-z0-9+.-]*:\/\/[^\/]*/i, '').replace(/\/+$/, '');
    var file = path.split('/').pop() || '';
    try { file = decodeURIComponent(file); } catch (e) {}
    if (host && file && /\.(m3u8?|txt)$/i.test(file)) return host + ' · ' + file;
    return host || file || 'Lista M3U';
  }
  function listTitleOf(l) { return l.title || (l.source === 'url' ? titleOfUrl(l.url) : 'Lista do QR') || 'Lista M3U'; }
  function metaOf(l) { return { id: l.id, title: listTitleOf(l), host: l.host || hostOf(l.url || ''), status: 'active', expires_at: null }; }

  function storeGet(k, d) {
    try { return Store.get(k, d); } catch (e) { return d; }
  }
  function currentList() {
    var ls = snapshotLists();
    if (!ls.length) return null;
    var id = storeGet('pl', '');
    if (id) for (var i = 0; i < ls.length; i++) if (String(ls[i].id) === String(id)) return ls[i];
    return ls[0];
  }

  function addListFromRaw(raw, meta) {
    meta = meta || {};
    var txt = String(raw || '').trim();
    if (!txt) return { error: 'A lista veio vazia.' };
    var lists = snapshotLists();
    var source = (meta.source === 'url' && meta.url) ? 'url' : 'qr';
    var url = source === 'url' ? String(meta.url || '') : '';
    var title = meta.title || (source === 'url' ? titleOfUrl(url) : 'Lista do QR');
    var host = source === 'url' ? hostOf(url) : '';
    var normUrl = url.replace(/\/+$/, '');
    var found = null, now = Date.now();
    for (var i = 0; i < lists.length; i++) {
      var l = lists[i];
      if (normUrl && l.url && l.url.replace(/\/+$/, '') === normUrl) { found = l; break; }
      if (!normUrl && !l.url && l.raw === txt) { found = l; break; }
    }
    var existed = !!found, list;
    if (found) {
      if (isNative(found)) { try { var nb0 = ingestBridge(); if (nb0 && typeof nb0.remove === 'function') nb0.remove(String(found.id)); } catch (e) {} }
      found.raw = txt; found.updatedAt = now;
      delete found.metaOnly; delete found.native; delete found.kind; delete found.base; delete found.user; delete found.pass;
      delete found.counts; delete found.items; delete found.bytes;
      delete memCats[String(found.id)];
      if (title) found.title = title;
      if (host) found.host = host;
      list = found;
    } else {
      list = {
        id: 'l' + now.toString(36) + Math.floor(Math.random() * 46656).toString(36),
        title: title, host: host, url: url, raw: txt, source: source, updatedAt: now
      };
      lists.push(list);
    }
    var persisted = persistLists(lists);
    log('list added id=' + list.id + ' existed=' + existed + ' bytes=' + txt.length + ' persisted=' + persisted);
    return { list: list, existed: existed, persisted: persisted };
  }

  function removeListFrom(id) {
    var lists = snapshotLists(), idx = -1;
    for (var i = 0; i < lists.length; i++) if (String(lists[i].id) === String(id)) { idx = i; break; }
    if (idx < 0) return { ok: true, lists: lists.map(metaOf) };
    var gone = lists[idx];
    lists.splice(idx, 1);
    persistLists(lists);
    delete memCats[String(id)];
    if (isNative(gone)) { try { var nb = ingestBridge(); if (nb && typeof nb.remove === 'function') nb.remove(String(id)); } catch (e) {} }
    catCache = { id: null, updatedAt: 0, cat: null };
    if (!lists.length) { syncDevCat(null); return { signed_out: true, lists: [] }; }
    return { ok: true, lists: lists.map(metaOf) };
  }

  function buildMe() {
    var ls = snapshotLists();
    var cur = currentList();
    return {
      name: '', expires_at: null, mode: 'list',
      list: cur ? metaOf(cur) : { status: 'unknown' },
      lists: ls.map(metaOf), max_lists: 5
    };
  }

  /* ================= catalogo (M3U -> canais / filmes / series) ================= */
  var RE_BRACKETS = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g;
  var RE_QUALITY = /\b(1080p|720p|480p|360p|2160p|4k|uhd|fhd|hd|sd|hq|hdtv|web-?dl|webrip|bluray|brrip|dvdrip|h264|x264|h265|x265|hevc|aac|ac3|dual|dual[ -]?audio|dublado|legendado|dublada|legendada|dub|leg)\b/gi;
  var RE_YEAR = /\b(19|20)\d{2}\b/;
  function cleanTitle(s) {
    s = String(s || '');
    s = s.replace(RE_BRACKETS, ' ');
    s = s.replace(RE_QUALITY, ' ');
    s = s.replace(/\s+/g, ' ');
    s = s.replace(/^[\s\-–—_:|.·]+/, '').replace(/[\s\-–—_:|.·]+$/, '');
    return s.trim();
  }
  function yearOf(s) {
    var m = /(19|20)\d{2}/.exec(String(s || ''));
    return m ? parseInt(m[0], 10) : 0;
  }
  var EP_PATTERNS = [
    /\bS(\d{1,2})\s*[.\-_ ]?\s*E(\d{1,3})\b/i,
    /\bT(\d{1,2})\s*[.\-_ ]?\s*Ep\.?\s*(\d{1,3})\b/i,
    /(?:^|\s)(\d{1,2})x(\d{1,3})(?=\s|$|\.|\[|\()/i,
    /\b(?:Temporada|Season)\s*(\d{1,2})\b[\s\S]*?\b(?:Ep(?:is[oó]dio)?|Cap[ií]tulo|Episode)\.?\s*(\d{1,3})\b/i
  ];
  var EP_FALLBACK = /\b(?:Ep\.?|Epis[oó]dio|Cap[ií]tulo|Episode)\s*(\d{1,3})\b/i;
  function matchEpisode(name) {
    var s = String(name || '');
    for (var i = 0; i < EP_PATTERNS.length; i++) {
      var m = EP_PATTERNS[i].exec(s);
      if (m) {
        var number = parseInt(m[2], 10) || 0;
        if (number > 0) return { season: Math.max(1, parseInt(m[1], 10) || 1), number: number, index: m.index, len: m[0].length };
      }
    }
    var f = EP_FALLBACK.exec(s);
    if (f) {
      var n2 = parseInt(f[1], 10) || 0;
      if (n2 > 0) return { season: 1, number: n2, index: f.index, len: f[0].length };
    }
    return null;
  }

  function buildCatalog(raw) {
    var out = { channels: [], movies: [], series: [] };
    var entries = parseM3U(raw);
    if (!entries || entries.hlsStream) return out;
    var groupIndex = {}, seriesByKey = {};
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var name = String(e.name || '').trim();
      var url = String(e.url || '').trim();
      if (!name || !url) continue;
      var group = String(e.group || '').trim() || 'Outros';
      var logo = e.logo || '';
      if (groupIndex[group] === undefined) groupIndex[group] = Object.keys(groupIndex).length;

      var grpSeries = /s[eé]ries?|seriados?|novelas?|animes?|desenhos?/i.test(group);
      var urlSeries = /\/(series|serie|s[eé]rie|tvshows?|tv-shows?)\//i.test(url);
      var grpMovie = /filmes?|movies?|vod|lan[cç]amentos?|cinema/i.test(group);
      var urlMovie = /\/(movie|movies|filmes?|vod|film)\//i.test(url);
      var urlLive = /\/live\//i.test(url) || /\.(ts|m3u8)(\?|#|$)/i.test(url);
      var fileMovie = /\.(mp4|mkv|avi|mov|m4v|webm|flv|wmv|mpg|mpeg|ogm)(\?|#|$)/i.test(url);
      var ep = matchEpisode(name);
      var isSeries = urlSeries || grpSeries || (!!ep && !urlLive);

      if (isSeries) {
        var seriesTitle, season, number, epTitle, before;
        if (ep) {
          before = name.slice(0, ep.index);
          seriesTitle = cleanTitle(before) || cleanTitle(name.slice(0, ep.index) + ' ' + name.slice(ep.index + ep.len)) || before.trim();
          if (!seriesTitle) seriesTitle = group;
          season = ep.season; number = ep.number;
          epTitle = cleanTitle(name.slice(ep.index + ep.len));
        } else {
          seriesTitle = cleanTitle(name) || name;
          season = 1; number = 1; epTitle = '';
        }
        var key = norm(seriesTitle);
        var se = seriesByKey[key];
        if (!se) {
          se = {
            id: 's' + (out.series.length + 1), type: 'series', title: seriesTitle, year: yearOf(name),
            genre: group, rating: '', seasons: 0, plot: '', poster: logo || '', episodes: [], _ids: {}
          };
          seriesByKey[key] = se;
          out.series.push(se);
        }
        if (!se.poster && logo) se.poster = logo;
        if (!se.year) se.year = yearOf(name);
        var baseId = se.id + 'e' + season + '-' + number, id = baseId, dup = 2;
        while (se._ids[id]) { dup++; id = baseId + '-' + dup; }
        se._ids[id] = 1;
        se.episodes.push({ id: id, title: epTitle, season: season, number: number, duration: 0, stream: url, seriesId: se.id, poster: logo || '' });
      } else if (urlMovie || fileMovie || (grpMovie && !urlLive)) {
        var mt = cleanTitle(name) || name;
        out.movies.push({
          id: 'm' + (out.movies.length + 1), type: 'movie', title: mt, year: yearOf(name),
          duration: 0, genre: group, rating: '', stream: url, plot: '', poster: logo
        });
      } else {
        var num = out.channels.length + 1;
        out.channels.push({
          id: 'c' + num, type: 'live', number: num, name: name, stream: url,
          genre: group, poster: logo, gi: groupIndex[group]
        });
      }
    }
    for (var s = 0; s < out.series.length; s++) {
      var sr = out.series[s];
      sr.episodes.sort(function (a, b) { return (a.season - b.season) || (a.number - b.number); });
      var seasons = {};
      for (var j = 0; j < sr.episodes.length; j++) seasons[sr.episodes[j].season] = 1;
      sr.seasons = Object.keys(seasons).length || 1;
      delete sr._ids;
    }
    return out;
  }

  var catCache = { id: null, updatedAt: 0, cat: null };
  function emptyCatalog() { return { channels: [], movies: [], series: [] }; }

  function readNativeKind(nb, id, kind) {
    var arr = [];
    var off = 0, guard = 0, tail = '';
    while (off >= 0) {
      guard++;
      if (guard > 200000) { log('catalog read limit ' + kind); break; }
      var raw = nb.readChunk(String(id), kind, off, 262144);
      var r = (raw && typeof raw === 'object') ? raw : null;
      if (!r) { try { r = JSON.parse(String(raw || '{}')); } catch (e) { log('catalog read err ' + kind + ' ' + ((e && e.message) || e)); return null; } }
      if (!r || r.missing) return null;
      var data = r.data || '';
      var next = (typeof r.next === 'number') ? r.next : -1;
      var text = tail + data;
      tail = '';
      if (next >= 0) {
        var cut = text.lastIndexOf('\n');
        if (cut >= 0) { tail = text.substring(cut + 1); text = text.substring(0, cut); }
        else { tail = text; text = ''; }
      }
      if (text) {
        var lines = text.split('\n');
        for (var i = 0; i < lines.length; i++) {
          var ln = lines[i];
          if (!ln) continue;
          try {
            var batch = JSON.parse(ln);
            if (batch && batch.length) { for (var k = 0; k < batch.length; k++) arr.push(batch[k]); }
          } catch (e) { log('catalog line err ' + kind + ' ' + ((e && e.message) || e)); }
        }
      }
      off = next;
    }
    return arr;
  }
  function loadNativeCatalog(nb, l) {
    var ch = readNativeKind(nb, l.id, 'channels');
    if (!ch) return null;
    var mv = readNativeKind(nb, l.id, 'movies');
    if (!mv) return null;
    var sr = readNativeKind(nb, l.id, 'series');
    if (!sr) return null;
    return { channels: ch, movies: mv, series: sr };
  }
  function syncDevCat(l) {
    try {
      if (typeof DevCat === 'undefined' || !DevCat || typeof DevCat.reset !== 'function') return;
      if (l && l.kind === 'xtream' && l.base && l.user != null) {
        var base = String(l.base).replace(/\/+$/, '');
        var user = String(l.user || ''), pass = String(l.pass || '');
        var api = base + '/player_api.php?username=' + encComp(user) + '&password=' + encComp(pass) + '&action=';
        DevCat.reset();
        if (typeof DevCat.restore === 'function') DevCat.restore([{ api: api, base: base, user: user, pass: pass, id: '' }]);
        log('devcat source xtream host=' + hostOf(base));
      } else {
        DevCat.reset();
      }
    } catch (e) { log('devcat sync err ' + ((e && e.message) || e)); }
  }
  function getCatalog() {
    var l = currentList();
    if (!l) return emptyCatalog();
    if (catCache.id === l.id && catCache.updatedAt === l.updatedAt && catCache.cat) return catCache.cat;
    var cat = null;
    if (typeof l.raw === 'string') {
      cat = buildCatalog(l.raw);
    } else if (isNative(l)) {
      var nb = ingestBridge();
      if (nb && bridgeHas(l)) cat = loadNativeCatalog(nb, l);
      if (!cat && isXtream(l) && memCats[String(l.id)]) cat = memCats[String(l.id)];
      if (!cat) { hydrateMissing(); return emptyCatalog(); }
    } else if (isXtream(l)) {
      if (memCats[String(l.id)]) cat = memCats[String(l.id)];
      else { hydrateMissing(); return emptyCatalog(); }
    } else {
      hydrateMissing();
      return emptyCatalog();
    }
    catCache = { id: l.id, updatedAt: l.updatedAt, cat: cat };
    syncDevCat(l);
    log('catalog built channels=' + cat.channels.length + ' movies=' + cat.movies.length + ' series=' + cat.series.length);
    return cat;
  }

  /* ================= API local (substitui o painel) ================= */
  function resolve(v) { return Promise.resolve(v); }
  function reject(msg, extra) {
    var o = extra || {};
    o.message = msg;
    return Promise.reject(o);
  }
  var LOCAL_PROFILES_MSG = 'Os perfis ficam salvos neste aparelho.';

  function listRefresh() {
    var l = currentList();
    if (!l) return reject('Nenhuma lista ativa.');
    if (isXtream(l)) {
      if (!l.base) return resolve({ ok: true });
      return new Promise(function (resolve2, reject2) {
        runXtreamData({ base: l.base, user: l.user, pass: l.pass }, null, function (r) {
          if (!r.ok) { reject2({ message: r.msg || 'Nao consegui atualizar a lista.' }); return; }
          log('refresh ok items=' + r.count);
          resolve2({ ok: true });
        });
      });
    }
    var nb = ingestBridge();
    if (isNative(l) && nb) {
      if (!l.url) return resolve({ ok: true });
      return new Promise(function (resolve2, reject2) {
        runM3uUrl(l.url, l.id, null, function (r) {
          if (!r.ok) { reject2({ message: r.msg || 'Nao consegui atualizar a lista.' }); return; }
          log('refresh ok bytes=' + (r.bytes || 0));
          resolve2({ ok: true });
        });
      });
    }
    if (!l.url) return resolve({ ok: true });
    return fetchText(l.url).then(function (txt) {
      var chk = checkPlaylistText(txt);
      if (!chk.ok) throw { message: chk.msg };
      var lists = snapshotLists(), hit = false, now = Date.now();
      for (var i = 0; i < lists.length; i++) {
        if (String(lists[i].id) === String(l.id)) {
          lists[i].raw = String(txt).trim(); lists[i].updatedAt = now; hit = true; break;
        }
      }
      if (!hit) throw { message: 'Esta lista não está mais salva.' };
      persistLists(lists);
      catCache = { id: null, updatedAt: 0, cat: null };
      log('refresh ok bytes=' + txt.length);
      return { ok: true };
    });
  }

  var api = {
    isDemo: false,
    requestCode: function () { return resolve({ code: '', expires_in: 0 }); },
    checkCode: function () { return resolve({ status: 'pending' }); },
    tvStatus: function () { return resolve({ status: 'pending' }); },
    tvLogin: function () { return resolve({ status: 'pending' }); },
    listAdd: function () { return resolve({ id: '', lists: [] }); },
    listRefresh: listRefresh,
    listRemove: function (id) { return resolve(removeListFrom(id)); },
    termsGet: function () { return resolve({ version: (Screens && Screens.termsVersion) || '1' }); },
    terms: function () { return resolve({ ok: true }); },
    login: function () { return resolve({ token: 'm3u' }); },
    episodes: function (sid) {
      var cat = getCatalog();
      for (var i = 0; i < cat.series.length; i++) {
        if (String(cat.series[i].id) === String(sid)) return resolve(cat.series[i].episodes.slice());
      }
      return reject('Série não encontrada.');
    },
    movies: function () { return resolve(getCatalog().movies); },
    series: function () { return resolve(getCatalog().series); },
    channels: function () { return resolve(getCatalog().channels); },
    info: function (type, a, b, c, item) {
      try {
        if (item && typeof DevCat !== 'undefined' && DevCat && typeof DevCat.info === 'function' && typeof DevCat.used === 'function' && DevCat.used()) {
          return Promise.resolve().then(function () { return DevCat.info(type, item); }).catch(function () { return {}; });
        }
      } catch (e) {}
      return resolve({});
    },
    infoExtra: function () { return resolve({}); },
    person: function () { return resolve({ credits: [] }); },
    epg: function () { return resolve({}); },
    epgDay: function () { return resolve([]); },
    brand: function () { return resolve({ logo: null }); },
    trending: function () { return resolve([]); },
    liveTicket: function () { return resolve({ base: '', ticket: '', exp: 0 }); },
    football: function () { return resolve({ games: [], aliases: [] }); },
    me: function () { return resolve(buildMe()); },
    profiles: function () { return reject(LOCAL_PROFILES_MSG, { status: 404, local: true }); },
    profileSave: function () { return reject(LOCAL_PROFILES_MSG, { status: 404, local: true }); },
    profileDelete: function () { return reject(LOCAL_PROFILES_MSG, { status: 404, local: true }); },
    profileUse: function () { return resolve({ ok: true }); },
    profilePing: function () { return resolve({ ok: true }); },
    profileRelease: function () { return resolve({}); },
    logout: function () { return resolve({}); }
  };
  window.API = api;

  /* ================= camera do QR ================= */
  var cam = { active: false, stream: null, timer: null, video: null, canvas: null, ctx: null, busy: false };

  function setLoginStatus(text, kind) {
    var p = doc && doc.getElementById('code-status');
    if (!p) return;
    p.className = 'act-status' + (kind ? ' ' + kind : '');
    var s = doc.getElementById('nt-status');
    if (s) s.textContent = text;
    var lab = doc.getElementById('nt-status-label');
    if (lab) lab.textContent = kind === 'err' ? 'Atenção' : kind === 'ok' ? 'Lista pronta' : kind === 'busy' ? 'Buscando…' : 'Aguardando leitura';
  }
  function showCamOff(why) {
    var box = doc && doc.getElementById('nt-cam');
    if (box) box.classList.add('nt-nocam');
    var off = doc && doc.getElementById('nt-camoff');
    if (off) off.textContent = why;
    cam.active = false;
    if (cam.timer) { clearInterval(cam.timer); cam.timer = null; }
  }
  function stopCamera() {
    cam.active = false;
    if (cam.timer) { clearInterval(cam.timer); cam.timer = null; }
    if (cam.stream) { try { cam.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} cam.stream = null; }
    try { if (cam.video) cam.video.srcObject = null; } catch (e) {}
  }
  function startCamera() {
    if (!doc) return;
    stopCamera();
    stopTvLink();
    cam.active = true;
    var box = doc.getElementById('nt-cam');
    if (box) box.classList.remove('nt-nocam');
    cam.video = doc.getElementById('nt-video');
    if (!cam.video) { cam.active = false; return; }
    setLoginStatus('Aponte a câmera para o QR Code da sua lista M3U.', '');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      log('camera: getUserMedia unavailable');
      if (enterTvMode(function () { showCamOff('Este aparelho não oferece acesso à câmera. Use o campo ao lado para colar o link da lista.'); })) return;
      return;
    }
    var md = navigator.mediaDevices;
    log('camera: requesting');
    md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then(onStream, function (e1) {
        log('camera: first request failed ' + (e1 && e1.name));
        if (e1 && /Overconstrained|ConstraintNotSatisfied/i.test(e1.name || '')) {
          return md.getUserMedia({ audio: false, video: true }).then(onStream, onCamErr);
        }
        onCamErr(e1);
      })
      .catch(function (e) { onCamErr(e); });
  }
  function onStream(stream) {
    if (!cam.active || !doc || !doc.getElementById('nt-video')) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      return;
    }
    cam.stream = stream;
    log('camera: stream ok');
    try { cam.video.srcObject = stream; } catch (e) { try { cam.video.src = URL.createObjectURL(stream); } catch (e2) {} }
    cam.video.muted = true;
    var pr = cam.video.play(); if (pr && pr.catch) pr.catch(function () {});
    cam.canvas = doc.createElement('canvas');
    cam.ctx = cam.canvas.getContext('2d', { willReadFrequently: true });
    cam.timer = setInterval(scanTick, 140);
    setLoginStatus('Aponte a câmera para o QR Code da sua lista M3U.', '');
  }
  function onCamErr(e) {
    var n = (e && e.name) || '';
    log('camera: error ' + n + ' ' + ((e && e.message) || ''));
    var why = 'nao foi possivel iniciar a camera';
    if (n === 'NotAllowedError' || n === 'PermissionDeniedError') why = 'permissao de camera negada';
    else if (n === 'NotFoundError' || n === 'DevicesNotFoundError') why = 'nenhuma camera encontrada';
    else if (n === 'NotReadableError' || n === 'TrackStartError') why = 'a camera esta ocupada por outro app';
    else if (n === 'SecurityError') why = 'camera bloqueada por seguranca';
    else if (n === 'TypeError') why = 'camera nao suportada neste aparelho';
    var showFallback = function () {
      showCamOff('Câmera indisponível: ' + why + '. Use o campo ao lado para colar o link da lista.');
      setLoginStatus('Sem câmera: cole o link da lista ao lado.', 'err');
    };
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError' || n === 'ConstraintNotSatisfiedError') {
      if (enterTvMode(showFallback)) return;
    }
    showFallback();
  }
  function scanTick() {
    if (!cam.active || cam.busy || !doc) return;
    var v = cam.video;
    if (!v || !doc.getElementById('nt-video')) { stopCamera(); return; }
    if (v.readyState < 2 || !v.videoWidth) return;
    var vw = v.videoWidth, vh = v.videoHeight;
    var w = Math.min(900, vw), h = Math.round(vh * w / vw);
    if (cam.canvas.width !== w) { cam.canvas.width = w; cam.canvas.height = h; }
    try { cam.ctx.drawImage(v, 0, 0, w, h); } catch (e) { return; }
    var img;
    try { img = cam.ctx.getImageData(0, 0, w, h); } catch (e) { return; }
    if (typeof window.jsQR !== 'function') return;
    var code = window.jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
    if (code && code.data) onQrText(String(code.data).trim());
  }
  function onQrText(txt) {
    log('qr decoded len=' + txt.length);
    if (cam.busy) return;
    if (!doc || !doc.getElementById('nt-video')) return; // so vale na tela de entrada
    cam.busy = true;
    var btn = doc.getElementById('nt-go'); if (btn) btn.classList.add('busy');
    setLoginStatus('QR lido! Carregando a lista…', 'busy');
    var stopTick = startBusyTicker('Buscando e lendo a lista…', function (t) { setLoginStatus(t, 'busy'); });
    runLoad(txt, null, function (r) {
      stopTick();
      cam.busy = false;
      var b2 = doc.getElementById('nt-go'); if (b2) b2.classList.remove('busy');
      if (!doc.getElementById('nt-go')) return;
      if (!r.ok) { setLoginStatus(r.msg + ' Aponte para outro QR ou use o campo ao lado.', 'err'); return; }
      finishLogin(r);
    });
  }

  /* ================= QR na TV: o celular envia o link ================= */
  var tv = { on: false, url: '', seq: 0 };

  function setText(id, text) {
    var el = doc && doc.getElementById(id);
    if (el) el.textContent = text;
  }
  function linkBridge() {
    var nb = (typeof window !== 'undefined') ? window.NtLink : null;
    return (nb && typeof nb.start === 'function') ? nb : null;
  }
  function bridgeCall(name) {
    var nb = linkBridge();
    if (!nb) return null;
    try {
      var raw = nb[name]();
      if (raw && typeof raw === 'object') return raw;
      return JSON.parse(String(raw || '{}'));
    } catch (e) { log('tv: ' + name + ' err ' + ((e && e.message) || e)); return null; }
  }
  function qrImage(text, targetPx) {
    if (typeof qrcode !== 'function') return null;
    try {
      var q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      var n = q.getModuleCount();
      var quiet = 4;
      var cell = Math.max(2, Math.floor(targetPx / (n + quiet * 2)));
      var px = (n + quiet * 2) * cell;
      return { data: q.createDataURL(cell, cell * quiet), px: px };
    } catch (e) { log('tv: qr err ' + ((e && e.message) || e)); return null; }
  }
  function stopTvLink() {
    tv.seq++;
    if (!tv.on) return;
    tv.on = false;
    tv.url = '';
    bridgeCall('stop');
    log('tv: link mode off');
  }
  function enterTvMode(onFail) {
    if (!doc || !doc.getElementById('act') || !doc.getElementById('nt-cam')) return false;
    log('tv: camera ausente, ativando envio pelo celular');
    stopCamera();
    cam.active = false;
    var seq = ++tv.seq;
    var tries = 0;
    var attempt = function () {
      // uma tentativa antiga (timer de espera de rede) nao pode reabrir a ponte por cima da atual
      if (seq !== tv.seq) return;
      if (!doc || !doc.getElementById('act')) { tv.on = false; return; }
      var info = bridgeCall('start');
      if (seq !== tv.seq) return;
      if (!info || !info.ok || !info.url) {
        // logo depois de ligar a TV a rede pode levar alguns segundos para ficar pronta
        if (info && info.error === 'sem_rede' && tries < 20) {
          tries++;
          if (tries === 1 || tries % 5 === 0) log('tv: rede ainda subindo, tentativa ' + (tries + 1));
          setTimeout(attempt, 1000);
          return;
        }
        log('tv: bridge unavailable ' + ((info && info.error) || ''));
        tv.on = false;
        if (typeof onFail === 'function') onFail();
        return;
      }
      tv.on = true;
      tv.url = String(info.url);
      doc.getElementById('act').classList.add('nt-tvmode');
      doc.getElementById('nt-cam').classList.add('nt-tv');
      setText('nt-side-eyebrow', 'Enviar pelo celular');
      setText('nt-side-title', 'Leia o QR com o celular');
      setText('nt-step-1', 'Abra a câmera ou o navegador do celular e leia o QR');
      setText('nt-step-2', 'Cole o link da sua lista ou os dados do Xtream na página que abrir');
      setText('nt-step-3', 'A lista carrega e o app abre');
      var qr = qrImage(tv.url, 280);
      var img = doc.getElementById('nt-tvqr-img');
      if (img && qr) {
        img.src = qr.data;
        img.style.width = qr.px + 'px';
        img.style.height = qr.px + 'px';
        img.style.display = 'block';
        var wait = doc.getElementById('nt-tvqr-wait');
        if (wait) wait.style.display = 'none';
      }
      setText('nt-tvurl', tv.url);
      log('tv: qr ready port=' + (String(tv.url).split(':')[2] || '').split('/')[0]);
      setLoginStatus('Leia o QR com a câmera do celular (mesmo Wi-Fi) e envie o link da lista ou os dados do Xtream.', '');
    };
    attempt();
    return true;
  }
  function onPhoneLink(link) {
    var txt = String(link == null ? '' : link).trim();
    log('tv: link from phone len=' + txt.length);
    if (!doc || !doc.getElementById('nt-go')) { log('tv: ignored outside login'); stopTvLink(); return; }
    if (cam.busy || !txt) return;
    cam.busy = true;
    var btn = doc.getElementById('nt-go'); if (btn) btn.classList.add('busy');
    setLoginStatus('Link recebido do celular! Carregando a lista…', 'busy');
    var stopTick = startBusyTicker('Buscando e lendo a lista…', function (t) { setLoginStatus(t, 'busy'); });
    runLoad(txt, null, function (r) {
      stopTick();
      cam.busy = false;
      var b2 = doc.getElementById('nt-go'); if (b2) b2.classList.remove('busy');
      if (!doc.getElementById('nt-go')) return;
      if (!r.ok) { setLoginStatus(r.msg + ' Envie de novo pelo celular ou use o campo ao lado.', 'err'); return; }
      finishLogin(r);
    });
  }
  function onPhoneXtream(host, user, pass) {
    var h = normXtreamBase(host);
    log('tv: xtream from phone host=' + (hostOf(h) || 'invalido'));
    if (!doc || !doc.getElementById('nt-go')) { log('tv: ignored outside login'); stopTvLink(); return; }
    if (cam.busy) return;
    var u = String(user == null ? '' : user).trim();
    var pw = String(pass == null ? '' : pass);
    if (!h || !u || !pw.trim()) {
      setLoginStatus('Dados do Xtream incompletos. Preencha servidor, usuario e senha na pagina do celular e envie de novo.', 'err');
      return;
    }
    cam.busy = true;
    var btn = doc.getElementById('nt-go'); if (btn) btn.classList.add('busy');
    setLoginStatus('Dados do Xtream recebidos do celular! Carregando a lista…', 'busy');
    var stopTick = startBusyTicker('Buscando e lendo a lista…', function (t) { setLoginStatus(t, 'busy'); });
    runLoad({ xtream: { base: h, user: u, pass: pw } }, null, function (r) {
      stopTick();
      cam.busy = false;
      var b2 = doc.getElementById('nt-go'); if (b2) b2.classList.remove('busy');
      if (!doc.getElementById('nt-go')) return;
      if (!r.ok) { setLoginStatus(r.msg + ' Envie de novo pelo celular ou use o campo ao lado.', 'err'); return; }
      finishLogin(r);
    });
  }
  if (typeof window !== 'undefined') { window.__ntLink = onPhoneLink; window.__ntXtream = onPhoneXtream; }

  /* ================= telas proprias: entrada e adicionar lista ================= */
  function tabsHtml() {
    return '<div class="nt-tabs" id="nt-tabs" data-tab="m3u">' +
      '<button type="button" class="nt-tab active" id="nt-tab-m3u" data-f data-nttab="m3u">Link M3U</button>' +
      '<button type="button" class="nt-tab" id="nt-tab-xtream" data-f data-nttab="xtream">Xtream</button>' +
      '</div>';
  }
  function xtreamFieldsHtml() {
    return '<div class="nt-pane nt-pane-xtream">' +
      '<div class="lg-field nt-field nt-field-sm" id="nt-field-xhost" data-f><span>Servidor Xtream</span>' +
        '<input id="nt-x-host" class="nt-input" type="text" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://servidor.com:8080">' +
      '</div>' +
      '<div class="lg-field nt-field nt-field-sm" id="nt-field-xuser" data-f><span>Usuario Xtream</span>' +
        '<input id="nt-x-user" class="nt-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="usuario">' +
      '</div>' +
      '<div class="lg-field nt-field nt-field-sm" id="nt-field-xpass" data-f><span>Senha Xtream</span>' +
        '<input id="nt-x-pass" class="nt-input" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="senha">' +
      '</div>' +
    '</div>';
  }
  function currentTab() { return loginTab === 'xtream' ? 'xtream' : 'm3u'; }
  function setTab(t, noFocus) {
    loginTab = (t === 'xtream') ? 'xtream' : 'm3u';
    if (!doc) return;
    var tabs = doc.getElementById('nt-tabs');
    if (!tabs) return;
    tabs.setAttribute('data-tab', loginTab);
    var b1 = doc.getElementById('nt-tab-m3u'), b2 = doc.getElementById('nt-tab-xtream');
    if (b1) b1.className = 'nt-tab' + (loginTab === 'm3u' ? ' active' : '');
    if (b2) b2.className = 'nt-tab' + (loginTab === 'xtream' ? ' active' : '');
    if (noFocus) return;
    var fid = loginTab === 'xtream' ? 'nt-field-xhost' : (doc.getElementById('nt-field-add') ? 'nt-field-add' : 'nt-field-url');
    try { Nav.first('#' + fid); } catch (e) { log('nav ' + e); }
    var wrap = doc.getElementById(fid);
    var inp = wrap && wrap.querySelector ? wrap.querySelector('.nt-input') : null;
    if (inp) { try { inp.focus(); } catch (e) {} }
  }
  function fieldVal(id, raw) {
    var el = doc && doc.getElementById(id);
    if (!el) return '';
    return raw ? String(el.value || '') : String(el.value || '').trim();
  }
  function focusId(id) { var el = doc && doc.getElementById(id); if (el) { try { el.focus(); } catch (e) {} } }
  function collectInput(where) {
    if (currentTab() === 'xtream') {
      var host = fieldVal('nt-x-host'), user = fieldVal('nt-x-user'), pass = fieldVal('nt-x-pass', true);
      if (!host) return { error: 'Digite o servidor Xtream (ex.: http://servidor.com:8080).', focus: 'nt-x-host' };
      var base = normXtreamBase(host);
      if (!base) return { error: 'Endereco do servidor Xtream invalido. Use algo como http://servidor.com:8080.', focus: 'nt-x-host' };
      if (!user) return { error: 'Digite o usuario do Xtream.', focus: 'nt-x-user' };
      if (!pass.trim()) return { error: 'Digite a senha do Xtream.', focus: 'nt-x-pass' };
      return { input: { xtream: { base: base, user: user, pass: pass } } };
    }
    var val = fieldVal('nt-url');
    if (!val) return { error: where === 'add' ? 'Cole o link da lista M3U.' : 'Cole o link da lista M3U ou aponte a câmera para o QR.', focus: 'nt-url' };
    return { input: val };
  }

  function loginHtml() {
    return '<div class="act" id="act">' +
      '<header class="act-top">' + Screens.m.brandMark('top') + '<span class="act-clock" data-clock></span></header>' +
      '<section class="act-panel">' +
        '<div class="act-login" data-zone data-exit-right=".act-side [data-f]|stay" data-exit-left="stay" data-exit-up="stay" data-exit-down="stay">' +
          '<p class="eyebrow">Conectar sua lista</p>' +
          '<h1>Já tem sua lista?</h1>' +
          '<p class="act-lead">Cole o link da lista M3U, leia o QR Code ou use o Xtream. Canais, filmes e séries aparecem na hora.</p>' +
          tabsHtml() +
          '<div class="nt-pane nt-pane-m3u">' +
            '<div class="lg-field nt-field" id="nt-field-url" data-f><span>Link da lista M3U</span>' +
              '<input id="nt-url" class="nt-input" type="text" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://servidor.com/lista.m3u">' +
            '</div>' +
          '</div>' +
          xtreamFieldsHtml() +
          '<button class="btn primary lg-go" id="nt-go" data-f data-act="nt-go">Carregar lista</button>' +
          '<p class="lg-msg" id="lg-msg"></p>' +
        '</div>' +
        '<div class="act-or"><i></i><span>ou</span><i></i></div>' +
        '<div class="act-side">' +
          '<p class="eyebrow" id="nt-side-eyebrow">Leitura pelo QR Code</p>' +
          '<h2 id="nt-side-title">Aponte a câmera para o QR</h2>' +
          '<div class="act-side-row">' +
            '<div class="act-qr"><div class="qr-frame"><div class="nt-cam" id="nt-cam">' +
              '<video id="nt-video" playsinline muted autoplay></video>' +
              '<div class="nt-frame"></div>' +
              '<div class="nt-camoff" id="nt-camoff">Câmera indisponível. Use o campo ao lado.</div>' +
              '<div class="nt-tvqr" id="nt-tvqr"><img id="nt-tvqr-img" alt="QR Code para enviar o link da lista"><span class="nt-tvqr-wait" id="nt-tvqr-wait">Gerando QR…</span></div>' +
            '</div></div></div>' +
            '<ol class="act-steps" id="act-steps">' +
              '<li><i>1</i><span id="nt-step-1">Abra o QR Code da sua lista no celular</span></li>' +
              '<li><i>2</i><span id="nt-step-2">Aponte a câmera para o QR</span></li>' +
              '<li><i>3</i><span id="nt-step-3">A lista carrega e o app abre</span></li>' +
            '</ol>' +
          '</div>' +
          '<p class="nt-tvurl" id="nt-tvurl"></p>' +
          '<div class="act-ids"><div class="act-id"><span>Lista</span><b id="nt-status-label">Aguardando leitura</b></div></div>' +
          '<p class="act-status" id="code-status"><i class="pulse"></i><span id="nt-status">Aponte a câmera para o QR Code da sua lista M3U.</span></p>' +
        '</div>' +
      '</section>' +
      '<footer class="act-foot"><span>Sem celular? Cole o link da sua lista M3U no campo ao lado.</span><span>Versão ' + String(CONFIG.APP_VERSION || '') + '</span></footer>' +
    '</div>';
  }

  function waitTicker(upd) {
    var t0 = Date.now();
    var id = setInterval(function () {
      var s = Math.round((Date.now() - t0) / 1000);
      if (s >= 1) upd(s);
    }, 1000);
    return function () { clearInterval(id); };
  }

  function submitLogin() {
    if (!doc || cam.busy) return;
    var col = collectInput('login');
    if (col.error) {
      setLoginStatus(col.error, 'err');
      focusId(col.focus);
      return;
    }
    cam.busy = true;
    var btn = doc.getElementById('nt-go'); if (btn) btn.classList.add('busy');
    setLoginStatus('Buscando e lendo a lista…', 'busy');
    var stopTick = startBusyTicker('Buscando e lendo a lista…', function (t) { setLoginStatus(t, 'busy'); });
    runLoad(col.input, null, function (r) {
      stopTick();
      cam.busy = false;
      var b2 = doc.getElementById('nt-go'); if (b2) b2.classList.remove('busy');
      if (!doc.getElementById('nt-go')) return;
      if (!r.ok) { setLoginStatus(r.msg, 'err'); return; }
      finishLogin(r);
    });
  }

  function finishLogin(r) {
    try {
      var res;
      if (r && r.prepared) res = { list: r.list, existed: r.existed, persisted: r.persisted };
      else res = addListFromRaw(r.raw, { source: r.source, url: r.url, title: r.title });
      if (res.error) { setLoginStatus(res.error, 'err'); return; }
      log('list ready id=' + res.list.id + ' existed=' + res.existed + ' count=' + r.count + ' persisted=' + res.persisted);
      setLoginStatus('Lista carregada: ' + r.count + ' itens. Abrindo…', 'busy');
      stopTvLink();
      stopCamera();
      Store.set('pl', res.list.id);
      var ls = getLists();
      if (!Store.get('plBase', '')) Store.set('plBase', ls.length ? ls[0].id : res.list.id);
      Store.set('token', 'm3u-' + res.list.id + '-' + Date.now());
      App.signedIn(Store.get('token', ''), true);
    } catch (e) {
      log('finishLogin err ' + ((e && e.message) || e));
      setLoginStatus('Nao consegui abrir a lista. Tente de novo.', 'err');
    }
  }

  function setAddMsg(text, cls) {
    var p = doc.getElementById('lg-msg');
    if (!p) return;
    p.className = 'lg-msg' + (cls ? ' ' + cls : '');
    p.textContent = text;
  }

  function submitAdd() {
    if (!doc || cam.busy) return;
    var col = collectInput('add');
    if (col.error) { setAddMsg(col.error, 'err'); focusId(col.focus); return; }
    cam.busy = true;
    var btn = doc.getElementById('nt-add-go'); if (btn) btn.classList.add('busy');
    setAddMsg('Buscando e lendo a lista…', 'wait');
    var stopTick = startBusyTicker('Buscando e lendo a lista…', function (t) { setAddMsg(t, 'wait'); });
    runLoad(col.input, null, function (r) {
      stopTick();
      cam.busy = false;
      var b2 = doc.getElementById('nt-add-go'); if (b2) b2.classList.remove('busy');
      if (!doc.getElementById('nt-add-go')) return;
      if (!r.ok) { setAddMsg(r.msg, 'err'); return; }
      try {
        var res;
        if (r.prepared) res = { list: r.list, existed: r.existed, persisted: r.persisted };
        else res = addListFromRaw(r.raw, { source: r.source, url: r.url, title: r.title });
        if (res.error) { setAddMsg(res.error, 'err'); return; }
        log('add ready id=' + res.list.id + ' existed=' + res.existed + ' count=' + r.count + ' persisted=' + res.persisted);
        setAddMsg('Lista pronta: ' + r.count + ' itens.', 'wait');
        App.listAdded({ id: res.list.id, lists: getLists().map(metaOf), existed: res.existed });
      } catch (e) {
        log('add err ' + ((e && e.message) || e));
        setAddMsg('Nao consegui adicionar a lista. Tente de novo.', 'err');
      }
    });
  }

  function submitActive() {
    if (!doc) return;
    if (doc.getElementById('nt-add-go')) submitAdd();
    else if (doc.getElementById('nt-go')) submitLogin();
  }

  /* ================= abertura (splash) ================= */
  var splash = (function () {
    var minMs = 2000, fadeMs = 640, started = nowMs(), done = false, timer = null, poll = null, guard = null;
    function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
    function node() { return (doc && doc.getElementById) ? doc.getElementById('nt-splash') : null; }
    function clearWait() {
      if (poll) { clearInterval(poll); poll = null; }
      if (guard) { clearTimeout(guard); guard = null; }
    }
    function reveal() {
      if (done) return;
      done = true;
      clearWait();
      var el = node();
      if (!el) return;
      if (el.classList) el.classList.add('nts-out');
      setTimeout(function () {
        try { if (el.parentNode) el.parentNode.removeChild(el); } catch (e) {}
        log('splash off');
      }, fadeMs + 40);
    }
    function schedule() {
      if (done || timer) return;
      timer = setTimeout(reveal, Math.max(0, minMs - (nowMs() - started)));
    }
    function ready() {
      if (!doc || !doc.getElementById) return false;
      var sr = doc.getElementById('screen');
      if (!sr || !sr.children || !sr.children.length) return false;
      return !(sr.querySelector && sr.querySelector('.boot'));
    }
    function auto() {
      if (done || timer || poll || !node()) return;
      if (ready()) { schedule(); return; }
      poll = setInterval(function () { if (ready()) schedule(); }, 120);
      guard = setTimeout(reveal, 15000);
    }
    return { auto: auto, done: schedule };
  })();

  /* ================= Configuracoes: cartao do WhatsApp ================= */
  // A tela Configuracoes e a original do app (Screens.accountScreen). Depois que ela
  // renderiza, o cartao da assinatura e o cartao do WhatsApp ficam juntos na coluna da esquerda.
  function addWaCard() {
    if (!doc) return;
    var main = doc.querySelector('.acc-main.acc2');
    if (!main || main.querySelector('.nt-wa')) return;
    var sum = main.querySelector('.acc-sum');
    if (!sum) return;
    var qr = qrImage(WA_URL, 190);
    if (!qr) return;
    var left = doc.createElement('div');
    left.className = 'nt-acc-left';
    main.insertBefore(left, sum);
    left.appendChild(sum);
    var a = doc.createElement('a');
    a.className = 'nt-wa';
    a.href = WA_URL;
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', 'Solicitar lista pelo WhatsApp: ' + WA_DISPLAY);
    a.innerHTML = '<span class="nt-wa-qr"><img alt="QR Code do WhatsApp para solicitar sua lista" /></span>' +
      '<span class="nt-wa-t">' +
        '<span class="nt-wa-eyebrow">Pedir uma lista</span>' +
        '<span class="nt-wa-title">Solicitar lista pelo WhatsApp</span>' +
        '<span class="nt-wa-sub">Aponte a câmera do celular para o QR Code e fale com a gente</span>' +
        '<span class="nt-wa-num">' + WA_DISPLAY + '</span>' +
      '</span>';
    var img = a.querySelector('img');
    if (img) img.src = qr.data;
    // no app da TV nao ha WhatsApp para abrir: o QR e o que vale; evita sair do app
    if (window.NtLink || window.AndroidApp) {
      a.addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); });
    }
    left.appendChild(a);
  }

  function installScreens() {
    if (typeof Screens === 'undefined' || !Screens) return;
    if (typeof Screens.accountScreen === 'function' && !Screens.accountScreen.__ntWa) {
      var origAccount = Screens.accountScreen;
      var accWa = function () {
        var r = origAccount.apply(this, arguments);
        try { addWaCard(); } catch (e) { log('wa: ' + ((e && e.message) || e)); }
        return r;
      };
      accWa.__ntWa = true;
      Screens.accountScreen = accWa;
    }
    Screens.login = function () {
      log('screen login');
      cam.busy = false;
      loginTab = 'm3u';
      resetProg();
      App.setMenu(null);
      var scr = doc.getElementById('screen');
      if (!scr) return;
      scr.innerHTML = loginHtml();
      try { App.tick(); Nav.reset(); Nav.first('#nt-field-url'); } catch (e) { log('nav ' + e); }
      startCamera();
      splash.done();
    };
    Screens.listAddScreen = function () {
      log('screen listAdd');
      cam.busy = false;
      loginTab = 'm3u';
      resetProg();
      App.setMenu('account');
      var back = (Screens.m && Screens.m.icons && Screens.m.icons.back) || '';
      var scr = doc.getElementById('screen');
      if (!scr) return;
      scr.innerHTML = '<div class="vod acc" id="ml-add">' +
        '<header class="lv-top"><span class="lv-back">' + back + '</span>' + Screens.m.brandMark('sm') +
        '<span class="lv-crumb"><b>Conta</b> <span class="muted">· Adicionar lista</span></span><span class="lv-clock" data-clock></span></header>' +
        '<div class="acc-main ml-add-main">' +
          '<div class="act-login nt-add-box" data-menu-target data-zone data-exit-up="#tb-right" data-exit-down="stay" data-exit-left="stay" data-exit-right="stay">' +
            '<p class="eyebrow">Nova lista</p><h1>Adicionar lista</h1>' +
            '<p class="act-lead">Cole o link de outra lista M3U ou use os dados do Xtream. Ela fica salva aqui para você trocar quando quiser.</p>' +
            tabsHtml() +
            '<div class="nt-pane nt-pane-m3u">' +
              '<div class="lg-field nt-field" id="nt-field-add" data-f><span>Link da lista M3U</span>' +
                '<input id="nt-url" class="nt-input" type="text" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://servidor.com/lista.m3u">' +
              '</div>' +
            '</div>' +
            xtreamFieldsHtml() +
            '<button class="btn primary lg-go" id="nt-add-go" data-f data-act="nt-add-go">Adicionar</button>' +
            '<p class="lg-msg" id="lg-msg"></p>' +
          '</div>' +
        '</div>' +
      '</div>';
      try { App.tick(); Nav.reset(); Nav.first('#nt-field-add'); } catch (e) { log('nav ' + e); }
    };
  }

  /* ================= teclado / toque / controle remoto ================= */
  function isNtInput(el) {
    return !!(el && el.classList && el.classList.contains('nt-input'));
  }
  function inputEl() {
    if (!doc || !doc.activeElement) return null;
    return isNtInput(doc.activeElement) ? doc.activeElement : null;
  }
  function fireInput(inp) {
    try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
  }
  function insertAt(inp, ch) {
    var s = inp.selectionStart, e = inp.selectionEnd;
    if (s == null) s = inp.value.length;
    if (e == null) e = s;
    inp.value = inp.value.slice(0, s) + ch + inp.value.slice(e);
    var pos = s + ch.length;
    try { inp.setSelectionRange(pos, pos); } catch (err) {}
    fireInput(inp);
  }
  function delBack(inp) {
    var s = inp.selectionStart, e = inp.selectionEnd;
    if (s == null) { s = inp.value.length; e = s; }
    if (s === e && s > 0) { inp.value = inp.value.slice(0, s - 1) + inp.value.slice(e); s--; }
    else inp.value = inp.value.slice(0, s) + inp.value.slice(e);
    try { inp.setSelectionRange(s, s); } catch (err) {}
    fireInput(inp);
  }
  function charFromKeyCode(c) {
    if (c >= 7 && c <= 16) return String(c - 7);            // KEYCODE_0..9
    if (c >= 29 && c <= 54) return String.fromCharCode(97 + (c - 29)); // KEYCODE_A..Z
    if (c >= 144 && c <= 153) return String(c - 144);        // NUMPAD_0..9
    if (c >= 48 && c <= 57) return String(c - 48);           // 0..9
    if (c >= 96 && c <= 105) return String(c - 96);          // numpad
    switch (c) {
      case 62: return ' ';
      case 55: return ',';
      case 56: return '.';
      case 69: return '-';
      case 70: return '=';
      case 71: return '[';
      case 72: return ']';
      case 73: return '\\';
      case 74: return ';';
      case 75: return "'";
      case 76: return '/';
      case 77: return '@';
      case 17: return '*';
      case 18: return '#';
      case 81: return '+';
    }
    return '';
  }
  function onNtAndroidKey(code, orig) {
    var inp = inputEl();
    if (inp) {
      if (code === 66 || code === 23) { submitActive(); return; }     // ENTER / DPAD_CENTER
      if (code === 67) { delBack(inp); return; }                      // DEL
      if (code === 4 || code === 0x2719 || code === 0x1cd || code === 0x1b || code === 8) {
        try { inp.blur(); } catch (e) {}
        return;
      }
      var ch = charFromKeyCode(code);
      if (ch) { insertAt(inp, ch); return; }
      // setas, info etc: devolve o controle para a navegacao normal
      try { inp.blur(); } catch (e) {}
    } else {
      var cur = null;
      try { cur = Nav.current(); } catch (e) {}
      var act = cur && cur.getAttribute ? cur.getAttribute('data-act') : '';
      var tabv = cur && cur.getAttribute ? cur.getAttribute('data-nttab') : '';
      if ((code === 66 || code === 23) && tabv) { setTab(tabv); return; }
      if ((code === 66 || code === 23) && (act === 'nt-go' || act === 'nt-add-go')) { submitActive(); return; }
    }
    if (typeof orig === 'function') orig(code);
  }
  function installKeys() {
    if (typeof window.__androidKey !== 'function' || window.__androidKey.NTMax) return;
    var orig = window.__androidKey;
    var wrapped = function (code) {
      try { onNtAndroidKey(code, orig); } catch (e) { log('key err ' + e); try { orig(code); } catch (e2) {} }
    };
    wrapped.NTMax = true;
    window.__androidKey = wrapped;
    log('keyboard bridge installed');
  }

  function installDomListeners() {
    if (!doc) return;
    // clique: botao de carregar/adicionar e foco no campo
    doc.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var tabBtn = t.closest('[data-nttab]');
      if (tabBtn) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        setTab(tabBtn.getAttribute('data-nttab'));
        return;
      }
      var btn = t.closest('[data-act="nt-go"],[data-act="nt-add-go"]');
      if (btn) { submitActive(); return; }
      var fld = t.closest('.nt-field');
      if (fld && t.tagName !== 'INPUT') {
        var i = fld.querySelector('.nt-input');
        if (i) { try { i.focus(); } catch (e) {} }
      }
    });
    // Enter pelo teclado/IME (DOM) enquanto o campo ou o botao estao em foco
    doc.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.keyCode !== 13) return;
      if (isNtInput(ev.target)) { ev.preventDefault(); ev.stopPropagation(); submitActive(); return; }
      var tb = (ev.target && ev.target.closest) ? ev.target.closest('[data-nttab]') : null;
      if (tb) { ev.preventDefault(); ev.stopPropagation(); setTab(tb.getAttribute('data-nttab')); return; }
      var cur = null;
      try { cur = Nav.current(); } catch (e) {}
      var act = cur && cur.getAttribute ? cur.getAttribute('data-act') : '';
      var tabv = cur && cur.getAttribute ? cur.getAttribute('data-nttab') : '';
      if (tabv) { ev.preventDefault(); ev.stopPropagation(); setTab(tabv); return; }
      if (act === 'nt-go' || act === 'nt-add-go') { ev.preventDefault(); ev.stopPropagation(); submitActive(); }
    }, true);
    // ponte do controle remoto/Android: roda depois do App.init (que registra no load)
    if (doc.readyState === 'complete') installKeys();
    else window.addEventListener('load', installKeys);
  }

  installScreens();
  if (doc) installDomListeners();
  log('adapter ready');
  splash.auto();
  hydrateMissing().then(resumePending, resumePending);

  window.NTMax = {
    version: '2.1',
    parseM3U: parseM3U, normalizeUrl: normalizeUrl, checkPlaylistText: checkPlaylistText, handleInput: handleInput,
    runLoad: runLoad, detectXtream: detectXtream, normXtreamBase: normXtreamBase, xtreamLoadJs: xtreamLoadJs,
    buildCatalog: buildCatalog, matchEpisode: matchEpisode, cleanTitle: cleanTitle,
    getLists: getLists, addListFromRaw: addListFromRaw, removeListFrom: removeListFrom, currentList: currentList,
    metaOf: metaOf, buildMe: buildMe, buildCatalogFor: buildCatalog,
    titleOfUrl: titleOfUrl, hostOf: hostOf, api: api, cam: cam, tv: tv,
    fetchText: fetchText, _splash: splash,
    _memOnly: function () { return memOnly; },
    _pendingHydrate: pendingHydrate, _hydrateMissing: hydrateMissing,
    _setPendingIntent: setPendingIntent, _readPendingIntent: readPendingIntent,
    _clearPendingIntent: clearPendingIntent, _resumePending: resumePending,
    _submitLogin: submitLogin, _submitAdd: submitAdd,
    _ingestBridge: ingestBridge, _setTab: setTab, _resetProg: resetProg
  };
})();
