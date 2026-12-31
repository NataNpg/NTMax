// Repro local (Chromium) do suporte Xtream e do progresso de download M3U,
// usando os assets exatos do APK e um servidor Xtream falso com dados sinteticos.
// Uso: node repro-xtream.mjs [saida-dir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/djnat/.9router/runtime/node_modules/playwright-core');
const CHROME = 'C:/Users/djnat/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';

const here = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.resolve(here, '../../04-build/apktool/assets/www');
const TD = path.resolve(here, '../testdata');
const OUT = path.resolve(process.argv[2] || path.join(here, '../screens_v2/local-xtream'));
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.m3u': 'audio/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4', '.json': 'application/json' };

// ---- servidor Xtream falso (dados 100% sinteticos) ----
const XT_USER = 'usuario_teste', XT_USER2 = 'usuario_teste2', XT_PASS = 'senha_teste';
const XT_OK_USERS = [XT_USER, XT_USER2];
const XT_DATA = {
  get_live_categories: [{ category_id: '10', category_name: 'CANAIS | Esportes' }, { category_id: '30', category_name: 'CANAIS' }],
  get_live_streams: [
    { stream_id: 101, name: 'Canal X', stream_icon: 'http://img/x.png', category_id: '10' },
    { stream_id: 102, name: 'Canal Sem Cat', stream_icon: '', category_id: '999' },
  ],
  get_vod_categories: [{ category_id: '1', category_name: 'Filmes | Ação' }, { category_id: '2', category_name: 'VOD' }],
  get_vod_streams: [
    { stream_id: 501, name: 'Filme Teste (2020)', year: '2019', stream_icon: 'http://img/f.jpg', container_extension: 'mkv', plot: 'Sinopse', added: '1700000000', category_id: '1' },
    { stream_id: 502, name: 'Outro Filme', year: '', container_extension: '', plot: '', added: '', category_id: '2' },
  ],
  get_series_categories: [{ category_id: '7', category_name: 'Séries | Drama' }],
  get_series: [{ series_id: 900, name: 'Serie Teste (2021)', cover: 'http://img/s.jpg', plot: 'Plot S', last_modified: '1700000100', added: '1600000000', category_id: '7' }],
};

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, 'http://x');
  const p = decodeURIComponent(reqUrl.pathname);

  if (p === '/xt/player_api.php' || p === '/html/player_api.php') {
    if (p === '/html/player_api.php') {
      setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><html><body>oi</body></html>'); }, 60);
      return;
    }
    const usr = reqUrl.searchParams.get('username') || '', pw = reqUrl.searchParams.get('password') || '', action = reqUrl.searchParams.get('action') || '';
    const good = XT_OK_USERS.indexOf(usr) >= 0 && pw === XT_PASS;
    let body;
    if (!good) body = { user_info: { auth: 0, status: 'Active' } };
    else if (!action) body = { user_info: { username: usr, password: pw, auth: 1, status: 'Active', exp_date: '1790000000' } };
    else body = XT_DATA[action] || [];
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    }, 450);
    return;
  }

  if (p === '/slow/lista.m3u') {
    const body = fs.readFileSync(path.join(TD, 'lista.m3u'));
    res.writeHead(200, { 'content-type': 'audio/x-mpegurl', 'content-length': body.length, 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    const N = 8, size = Math.ceil(body.length / N);
    let i = 0;
    const iv = setInterval(() => {
      if (i >= N) { clearInterval(iv); return; }
      const s = body.subarray(i * size, (i + 1) * size);
      i++;
      try { res.write(s); } catch (e) { clearInterval(iv); return; }
      if (i >= N) { clearInterval(iv); res.end(); }
    }, 230);
    req.on('close', () => clearInterval(iv));
    return;
  }
  if (p === '/bad/lista.m3u') {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('404'); return;
  }

  let sp = p;
  let base = WWW;
  if (sp.startsWith('/td/')) { base = TD; sp = sp.slice(3); }
  const f = path.join(base, sp === '/' ? 'index.html' : sp);
  if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('404'); return;
  }
  const ext = path.extname(f).toLowerCase();
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'access-control-allow-origin': '*' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitLog(logs, re, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (logs.some(l => re.test(l))) return true; await sleep(90); }
  return false;
}

async function openPage(name) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); logs.push(t); if (t.startsWith('[NTMax]')) console.log(`  [${name}]`, t); });
  page.on('pageerror', e => console.log(`  [${name}] pageerror>`, e.message));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto(`${BASE}/index.html`);
  await page.waitForSelector('#nt-url', { timeout: 15000 });
  await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 15000 });
  for (let i = 0; i < 60; i++) { if (logs.some(l => /camera: (error|stream|getUserMedia)/.test(l))) break; await sleep(100); }
  await sleep(250);
  return { ctx, page, logs };
}

const state = (page) => page.evaluate(() => {
  const q = s => document.querySelector(s);
  const vis = e => !!e && e.offsetParent !== null && getComputedStyle(e).display !== 'none';
  return {
    screen: q('#screen') ? Array.from(q('#screen').children).map(c => c.tagName + '#' + c.id) : null,
    hasLogin: !!q('#nt-url') && !!q('#nt-go'),
    hasAdd: !!q('#ml-add') && !!q('#nt-url') && !!q('#nt-add-go'),
    hasLists: !!q('#lists'),
    topbar: !!q('#topbar') && !q('#topbar').hidden,
    tab: q('#nt-tabs') ? q('#nt-tabs').getAttribute('data-tab') : null,
    tabM3u: q('#nt-tab-m3u') ? q('#nt-tab-m3u').className : null,
    tabX: q('#nt-tab-xtream') ? q('#nt-tab-xtream').className : null,
    urlVis: vis(q('#nt-url')), xhostVis: vis(q('#nt-x-host')), xuserVis: vis(q('#nt-x-user')), xpassVis: vis(q('#nt-x-pass')),
    active: document.activeElement ? document.activeElement.id : '',
    goBusy: q('#nt-go') ? q('#nt-go').classList.contains('busy') : null,
    addBusy: q('#nt-add-go') ? q('#nt-add-go').classList.contains('busy') : null,
    status: (q('#nt-status') || {}).textContent || '',
    statusLabel: (q('#nt-status-label') || {}).textContent || '',
    statusCls: (q('#code-status') || {}).className || '',
    msg: (q('#lg-msg') || {}).textContent || '',
    msgCls: (q('#lg-msg') || {}).className || '',
    crumb: (q('.lv-crumb') || {}).innerText || null,
    rows: Array.from(document.querySelectorAll('#lists .ml-row')).map(r => ({
      id: r.getAttribute('data-id'), on: r.classList.contains('on'),
      title: (r.querySelector('.ml-t b') || {}).textContent, sub: (r.querySelector('.ml-t small') || {}).textContent,
      tag: (r.querySelector('.ml-tag') || {}).textContent || null,
    })),
    foot: Array.from(document.querySelectorAll('#lists .ml-foot .btn')).map(b => b.getAttribute('data-act') + ':' + b.textContent.trim()),
    footCount: (() => { const e = document.querySelector('#lists .ml-foot .muted'); return e ? e.textContent.trim() : null; })(),
    toast: (q('#toast') || {}).textContent || '',
    dialogVisible: !!q('#dialog') && !q('#dialog').hidden,
    dialogText: q('#dialog') && !q('#dialog').hidden ? q('#dialog').innerText.slice(0, 300) : '',
    screenText: q('#screen') ? q('#screen').innerText.slice(0, 700) : '',
    menu: q('#menu') ? q('#menu').innerText.replace(/\s+/g, ' ').trim() : '',
    store: (() => { try { return localStorage.getItem('ntmax.lists.v2') || ''; } catch (e) { return ''; } })(),
  };
});

async function reachHome(page, logs) {
  await waitLog(logs, /list ready id=/, 12000);
  for (let round = 0; round < 6; round++) {
    const home = await page.evaluate(() => !document.querySelector('#nt-go') && !document.querySelector('#ml-add') && !!document.querySelector('#topbar') && !document.querySelector('#topbar').hidden);
    if (home) return true;
    let clicked = false;
    for (const sel of ['[data-act="pf-default"]', '[data-act="pf-pick"]', '#pf-go', '[data-act="welcome-go"]', '[data-pact="pf-default"]', '.pf-row', '[data-pact="pf-pick"]']) {
      const el = await page.$(sel);
      if (el && await el.isVisible()) { console.log('  click', sel); await el.click(); await page.waitForTimeout(1500); clicked = true; break; }
    }
    if (!clicked) await page.waitForTimeout(500);
  }
  return page.evaluate(() => !!document.querySelector('#topbar') && !document.querySelector('#topbar').hidden);
}

// ============================================================
// PAGINA 1 — login Xtream + Minhas listas (adicionar/atualizar/trocar/remover)
// ============================================================
console.log('\n== PAGINA 1: Xtream ==');
const p1 = await openPage('xtream');
const page = p1.page;
const shot1 = async (name) => { await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const clickJs1 = async (sel) => { const r = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); console.log('  clickJs', sel, r); return r; };

let s = await state(page);
ok(s.hasLogin && s.tab === 'm3u' && /active/.test(s.tabM3u) && !/active/.test(s.tabX), 'login abre na aba Link M3U com a aba Xtream disponivel');
ok(s.urlVis && !s.xhostVis && !s.xuserVis && !s.xpassVis, 'aba M3U mostra so o campo de link; campos Xtream ocultos');
ok(/use o Xtream/.test(s.screenText), 'texto de ajuda do login menciona o Xtream');
await shot1('xt-01-login-m3u');

await page.click('#nt-tab-xtream');
await sleep(300);
s = await state(page);
ok(s.tab === 'xtream' && /active/.test(s.tabX) && !/active/.test(s.tabM3u), 'clicar em Xtream ativa a aba');
ok(s.xhostVis && s.xuserVis && s.xpassVis && !s.urlVis, 'aba Xtream mostra servidor/usuario/senha e esconde o link M3U');
ok(s.active === 'nt-x-host', 'foco vai para o campo Servidor Xtream');
await shot1('xt-02-login-xtream');

// validacoes
await clickJs1('#nt-go'); await sleep(200);
s = await state(page);
ok(/Digite o servidor Xtream/.test(s.status) && /err/.test(s.statusCls) && s.statusLabel === 'Atenção' && s.active === 'nt-x-host' && s.goBusy === false, 'servidor vazio: mensagem, foco no campo e botao livre');

await page.fill('#nt-x-host', 'ftp://x');
await clickJs1('#nt-go'); await sleep(200);
s = await state(page);
ok(/Endereco do servidor Xtream invalido/.test(s.status) && /err/.test(s.statusCls) && s.active === 'nt-x-host', 'servidor invalido (ftp://) mostra erro');

await page.fill('#nt-x-host', BASE + '/xt');
await clickJs1('#nt-go'); await sleep(200);
s = await state(page);
ok(/Digite o usuario do Xtream/.test(s.status) && s.active === 'nt-x-user', 'usuario vazio: mensagem e foco no usuario');

await page.fill('#nt-x-user', XT_USER);
await clickJs1('#nt-go'); await sleep(200);
s = await state(page);
ok(/Digite a senha do Xtream/.test(s.status) && s.active === 'nt-x-pass', 'senha vazia: mensagem e foco na senha');

// senha errada -> erro do servidor Xtream
await page.fill('#nt-x-pass', 'senha_errada');
await clickJs1('#nt-go');
await waitLog(p1.logs, /xtream fail/, 8000);
await sleep(200);
s = await state(page);
ok(/Usuario ou senha Xtream incorretos/.test(s.status) && /err/.test(s.statusCls) && s.statusLabel === 'Atenção' && s.goBusy === false, 'senha errada: erro Xtream, "Atenção" e botao livre');
ok(s.hasLogin, 'continua na tela de entrada depois do erro');

// servidor que nao e Xtream (devolve HTML)
const failsBefore = p1.logs.filter(l => /xtream fail/.test(l)).length;
await page.fill('#nt-x-host', BASE + '/html');
await page.fill('#nt-x-pass', XT_PASS);
await clickJs1('#nt-go');
for (let i = 0; i < 60; i++) { if (p1.logs.filter(l => /xtream fail/.test(l)).length > failsBefore) break; await sleep(100); }
await sleep(200);
s = await state(page);
ok(/O servidor nao respondeu como Xtream/.test(s.status) && /err/.test(s.statusCls), 'servidor com HTML: avisa que nao respondeu como Xtream');

// servidor 404
await page.fill('#nt-x-host', BASE + '/nope');
await clickJs1('#nt-go');
await waitLog(p1.logs, /servidor Xtream respondeu com erro 404/, 8000);
await sleep(200);
s = await state(page);
ok(/O servidor Xtream respondeu com erro 404\./.test(s.status), 'servidor Xtream com 404: mostra o codigo do erro');

// login correto (com amostragem do status/busy durante o carregamento)
const logsBeforeOk = p1.logs.length;
await page.fill('#nt-x-host', BASE + '/xt');
await page.fill('#nt-x-user', XT_USER);
await page.fill('#nt-x-pass', XT_PASS);
await clickJs1('#nt-go');
const seenStatus = [];
let sawBusy = false;
{
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    const st = await page.evaluate(() => ({
      status: (document.getElementById('nt-status') || {}).textContent || '',
      busy: !!(document.getElementById('nt-go') && document.getElementById('nt-go').classList.contains('busy')),
      login: !!document.getElementById('nt-go'),
    }));
    if (st.busy) sawBusy = true;
    if (st.status && seenStatus[seenStatus.length - 1] !== st.status) seenStatus.push(st.status);
    if (p1.logs.slice(logsBeforeOk).some(l => /list ready id=/.test(l))) break;
    if (!st.login) break;
    await sleep(50);
  }
}
console.log('  status vistos:', JSON.stringify(seenStatus.slice(0, 14)));
const readyOk = await waitLog(p1.logs, /list ready id=/, 12000);
ok(readyOk && p1.logs.some(l => /list ready id=\S+ existed=false count=5 persisted=true/.test(l)), 'login Xtream conclui: list ready count=5 persisted=true');
ok(sawBusy, 'botao Carregar lista fica ocupado durante a busca');
ok(seenStatus.some(t => /^(Conectando ao Xtream…|Buscando (canais|filmes|séries)….*|Salvando lista…)$/.test(t)), 'status mostra o progresso do Xtream durante o carregamento');
ok(p1.logs.slice(logsBeforeOk).some(l => /fetch start http:\/\/127\.0\.0\.1:\d+\/xt\/player_api\.php\?username=\*\*\*&password=\*\*\*/.test(l)), 'log fetch start com usuario/senha mascarados');
ok(p1.logs.some(l => /xtream done items=5 ms=/.test(l)), 'log xtream done items=5');
ok(p1.logs.some(l => /list added id=\S+ existed=false bytes=0 persisted=true/.test(l)), 'log list added persisted=true');
ok(p1.logs.some(l => /devcat source xtream host=127\.0\.0\.1/.test(l)), 'DevCat recebeu a fonte Xtream');

const homeOk = await reachHome(page, p1.logs);
s = await state(page);
await page.waitForTimeout(600);
s = await state(page);
await shot1('xt-03-home');
console.log('  home:', JSON.stringify({ topbar: s.topbar, menu: s.menu, screenText: s.screenText.slice(0, 220) }));
ok(homeOk && s.topbar, 'depois do login Xtream o app entra na tela inicial (topbar visivel)');
ok(p1.logs.some(l => /catalog built channels=2 movies=2 series=1/.test(l)), 'catalogo Xtream montado: 2 canais, 2 filmes, 1 serie');

const st1 = JSON.parse(s.store || '{"lists":[]}');
const rec1 = st1.lists[0] || {};
ok(st1.lists.length === 1 && rec1.kind === 'xtream' && rec1.base === BASE + '/xt' && rec1.user === XT_USER && rec1.pass === XT_PASS && rec1.native === false && rec1.items === 5 && rec1.source === 'xtream' && rec1.raw === undefined && rec1.url === undefined, 'storage guarda a lista Xtream (base/usuario/senha/items=5, sem raw/url)');
ok(rec1.title === '127.0.0.1 · Xtream' && rec1.counts && rec1.counts.channels === 2 && rec1.counts.movies === 2 && rec1.counts.series === 1, 'registro Xtream com titulo e contagens corretas');
const ntLogs1 = p1.logs.filter(l => l.startsWith('[NTMax]'));
ok(!ntLogs1.some(l => l.indexOf(XT_PASS) >= 0) && !ntLogs1.some(l => l.indexOf(XT_USER) >= 0), 'nenhum log [NTMax] expoe usuario ou senha do Xtream');

// navegacao pelo menu: Canais / Filmes / Series
async function clickMenu(reSrc) {
  const r = await page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const items = Array.from(document.querySelectorAll('#menu .menu-item'));
    const it = items.find(e => re.test(e.textContent || ''));
    if (!it) return { ok: false, items: items.map(e => e.textContent.trim()) };
    it.click();
    return { ok: true, text: it.textContent.trim() };
  }, reSrc);
  console.log('  clickMenu', reSrc, JSON.stringify(r));
  return r;
}
let cm = await clickMenu('Ao vivo');
if (cm.ok) {
  await page.waitForTimeout(1300);
  s = await state(page);
  console.log('  canais:', JSON.stringify(s.screenText.slice(0, 260)));
  await shot1('xt-04-canais');
  ok(/Canal X/.test(s.screenText) && /Canal Sem Cat/.test(s.screenText), 'menu Ao vivo lista os 2 canais do Xtream');
} else { ok(false, 'menu Ao vivo encontrado: ' + JSON.stringify(cm)); }
cm = await clickMenu('Filmes');
if (cm.ok) {
  await page.waitForTimeout(1300);
  s = await state(page);
  console.log('  filmes:', JSON.stringify(s.screenText.slice(0, 260)));
  await shot1('xt-05-filmes');
  ok(/Filme Teste/.test(s.screenText) && /Outro Filme/.test(s.screenText), 'menu Filmes lista os 2 filmes do Xtream');
} else { ok(false, 'menu Filmes encontrado: ' + JSON.stringify(cm)); }
cm = await clickMenu('Séries');
if (cm.ok) {
  await page.waitForTimeout(1300);
  s = await state(page);
  console.log('  series:', JSON.stringify(s.screenText.slice(0, 260)));
  await shot1('xt-06-series');
  ok(/Serie Teste/.test(s.screenText), 'menu Séries lista a serie do Xtream');
} else { ok(false, 'menu Séries encontrado: ' + JSON.stringify(cm)); }

// Conta -> Minhas listas
await clickJs1('#tb-right [data-to="account"]'); await page.waitForTimeout(1400);
await clickJs1('#acc [data-act="lists"]'); await page.waitForTimeout(1400);
s = await state(page);
await shot1('xt-07-minhas-listas');
console.log('  minhas listas:', JSON.stringify({ rows: s.rows, foot: s.foot, footCount: s.footCount }));
ok(s.hasLists && s.rows.length === 1 && s.rows[0].on === true && s.rows[0].tag === 'Em uso', 'Minhas listas mostra a lista Xtream em uso');
ok(s.rows[0] && s.rows[0].title === '127.0.0.1 · Xtream', 'lista Xtream com titulo do servidor');
ok(s.footCount === '1 de 5 listas', 'rodape "1 de 5 listas"');

// Adicionar lista (aba Xtream)
await clickJs1('#lists [data-act="ml-add"]'); await page.waitForTimeout(1200);
s = await state(page);
ok(s.hasAdd && s.tab === 'm3u' && s.urlVis && !s.xhostVis, 'Adicionar lista abre na aba Link M3U');
ok(/use os dados do Xtream/.test(s.screenText), 'texto da tela Adicionar lista menciona o Xtream');
await shot1('xt-08-add-m3u');
await page.click('#nt-tab-xtream'); await sleep(300);
s = await state(page);
ok(s.tab === 'xtream' && s.xhostVis && s.xuserVis && s.xpassVis && !s.urlVis && s.active === 'nt-x-host', 'aba Xtream funciona na tela Adicionar lista (foco no servidor)');
await shot1('xt-09-add-xtream');
await clickJs1('#nt-add-go'); await sleep(250);
s = await state(page);
ok(/Digite o servidor Xtream/.test(s.msg) && /err/.test(s.msgCls) && s.addBusy === false, 'adicionar: servidor vazio mostra mensagem no formulario');
await page.fill('#nt-x-host', BASE + '/xt');
await page.fill('#nt-x-user', XT_USER2);
await page.fill('#nt-x-pass', XT_PASS);
await clickJs1('#nt-add-go');
const addOk = await waitLog(p1.logs, /add ready id=\S+ existed=false count=5 persisted=true/, 12000);
await page.waitForTimeout(1300);
s = await state(page);
await shot1('xt-10-apos-adicionar');
console.log('  apos adicionar:', JSON.stringify({ hasLists: s.hasLists, rows: s.rows, toast: s.toast, footCount: s.footCount }));
ok(addOk && s.hasLists && s.rows.length === 2, 'segunda lista Xtream adicionada: volta para Minhas listas com 2 listas');
ok(s.rows[1] && s.rows[1].on === true && s.rows[1].tag === 'Em uso' && /Lista adicionada e em uso/.test(s.toast), 'lista nova Xtream fica em uso com toast original');
ok(s.footCount === '2 de 5 listas', 'rodape "2 de 5 listas"');

// Atualizar lista em uso (Xtream busca de novo no servidor)
const logsBeforeRefresh = p1.logs.length;
await clickJs1('#lists [data-act="list-refresh"]');
const refOk = await waitLog(p1.logs, /refresh ok items=5/, 12000);
await page.waitForTimeout(900);
s = await state(page);
await shot1('xt-11-atualizar');
console.log('  apos atualizar:', JSON.stringify({ toast: s.toast, refresh: refOk }));
ok(refOk && p1.logs.slice(logsBeforeRefresh).some(l => /xtream done items=5/.test(l)), 'Atualizar lista em uso (Xtream) busca de novo no servidor');
ok(/Lista atualizada/.test(s.toast), 'toast original "Lista atualizada..."');

// Trocar para a primeira lista Xtream
const idA = s.rows[0].id, idB = s.rows[1].id;
await clickJs1('#lists .ml-row[data-id="' + idA + '"]'); await page.waitForTimeout(700);
s = await state(page);
ok(s.dialogVisible && /Usar esta lista/.test(s.dialogText), 'dialogo original para trocar de lista Xtream');
const builtBefore = p1.logs.filter(l => /catalog built channels=2 movies=2 series=1/.test(l)).length;
await clickJs1('#dialog [data-act="acc-list"]'); await page.waitForTimeout(2600);
s = await state(page);
await shot1('xt-12-troca');
console.log('  apos trocar:', JSON.stringify({ rows: s.rows, toast: s.toast }));
ok(s.rows[0] && s.rows[0].on === true && s.rows[1] && s.rows[1].on === false && /Lista trocada/.test(s.toast), 'troca para a primeira lista Xtream (toast original)');
ok(p1.logs.filter(l => /catalog built channels=2 movies=2 series=1/.test(l)).length > builtBefore, 'catalogo Xtream da primeira lista e remontado na troca');

// Remover a lista inativa
await clickJs1('#lists .ml-row[data-id="' + idB + '"]'); await page.waitForTimeout(700);
await clickJs1('#dialog [data-act="ml-out"]'); await page.waitForTimeout(700);
await clickJs1('#dialog [data-act="ml-out-ok"]'); await page.waitForTimeout(2200);
s = await state(page);
await shot1('xt-13-apos-remover');
console.log('  apos remover inativa:', JSON.stringify({ rows: s.rows, toast: s.toast, footCount: s.footCount }));
ok(s.rows.length === 1 && s.rows[0].on === true && /Lista removida/.test(s.toast) && s.footCount === '1 de 5 listas', 'remove a lista Xtream inativa e sobra 1 em uso');

// Remover a ultima -> volta para a tela de entrada
await clickJs1('#lists .ml-row[data-id="' + idA + '"]'); await page.waitForTimeout(700);
await clickJs1('#dialog [data-act="ml-out"]'); await page.waitForTimeout(700);
s = await state(page);
ok(/É a única lista/.test(s.dialogText), 'dialogo da ultima lista avisa que volta para a tela de entrar');
await clickJs1('#dialog [data-act="ml-out-ok"]'); await page.waitForTimeout(1800);
s = await state(page);
await shot1('xt-14-volta-login');
console.log('  apos sair da ultima:', JSON.stringify({ hasLogin: s.hasLogin, tab: s.tab, urlVis: s.urlVis, xhostVis: s.xhostVis, toast: s.toast }));
ok(s.hasLogin && s.tab === 'm3u' && s.urlVis && !s.xhostVis && /Você saiu da lista/.test(s.toast), 'sem listas, volta para o login na aba M3U (campos Xtream escondidos)');
ok(!(JSON.parse(s.store || '{"lists":[]}').lists || []).length, 'storage sem listas depois de remover todas');
await p1.ctx.close();

// ============================================================
// PAGINA 2 — M3U com download lento: progresso visivel e conclusao
// ============================================================
console.log('\n== PAGINA 2: M3U com progresso ==');
const p2 = await openPage('m3u');
await p2.page.fill('#nt-url', BASE + '/slow/lista.m3u');
await p2.page.click('#nt-go');
const seen2 = [];
let busy2 = false;
{
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const st = await p2.page.evaluate(() => ({
      status: (document.getElementById('nt-status') || {}).textContent || '',
      busy: !!(document.getElementById('nt-go') && document.getElementById('nt-go').classList.contains('busy')),
      login: !!document.getElementById('nt-go'),
    }));
    if (st.busy) busy2 = true;
    if (st.status && seen2[seen2.length - 1] !== st.status) seen2.push(st.status);
    if (p2.logs.some(l => /list ready id=/.test(l))) break;
    if (!st.login) break;
    await sleep(50);
  }
}
console.log('  status vistos:', JSON.stringify(seen2.slice(0, 14)));
ok(seen2.some(t => /^Baixando a lista… .+ de .+ \(\d+%\)$/.test(t)), 'download M3U mostra "Baixando a lista… X de Y (Z%)" no status');
ok(seen2.some(t => /Buscando e lendo a lista/.test(t)), 'status inicial "Buscando e lendo a lista…" aparece');
ok(busy2, 'botao fica ocupado durante o download M3U');
ok(p2.logs.some(l => /fetch progress loaded=\d+ total=\d+/.test(l)), 'log fetch progress loaded/total');
ok(p2.logs.some(l => /fetch done status=200 bytes=\d+ ms=/.test(l)), 'log fetch done status=200');
ok(await waitLog(p2.logs, /list ready id=\S+ existed=false count=8/, 8000), 'lista M3U lenta conclui com count=8');
const home2 = await reachHome(p2.page, p2.logs);
ok(home2, 'lista M3U carregada abre a tela inicial');
ok(p2.logs.some(l => /catalog built channels=3 movies=2 series=1/.test(l)), 'catalogo M3U montado: 3 canais, 2 filmes, 1 serie');
await p2.page.screenshot({ path: path.join(OUT, 'xt-15-home-m3u.png') });
await p2.ctx.close();

// ============================================================
// PAGINA 3 — erros de rede/HTTP no M3U
// ============================================================
console.log('\n== PAGINA 3: erros M3U ==');
const p3 = await openPage('erros');
await p3.page.fill('#nt-url', BASE + '/bad/lista.m3u');
await p3.page.click('#nt-go');
await waitLog(p3.logs, /fetch done status=404/, 8000);
await p3.page.waitForTimeout(300);
s = await state(p3.page);
await p3.page.screenshot({ path: path.join(OUT, 'xt-16-erro-404.png') });
ok(/O servidor respondeu HTTP 404 ao buscar a lista\./.test(s.status) && /err/.test(s.statusCls) && s.statusLabel === 'Atenção' && s.goBusy === false, 'M3U com HTTP 404 mostra erro claro e libera o botao');

await p3.page.fill('#nt-url', 'http://127.0.0.1:1/lista.m3u');
await p3.page.click('#nt-go');
await waitLog(p3.logs, /fetch error ms=/, 8000);
await p3.page.waitForTimeout(300);
s = await state(p3.page);
ok(/Falha de rede: nao consegui acessar o link/.test(s.status) && /err/.test(s.statusCls) && s.goBusy === false, 'link inacessivel mostra "Falha de rede" e libera o botao');
await p3.ctx.close();

fs.writeFileSync(path.join(OUT, 'console-p1.log'), p1.logs.join('\n'));
fs.writeFileSync(path.join(OUT, 'console-p2.log'), p2.logs.join('\n'));
fs.writeFileSync(path.join(OUT, 'console-p3.log'), p3.logs.join('\n'));
await browser.close();
server.close();
console.log(fails ? `\n${fails} FALHAS` : '\nTODOS OS PASSOS PASSARAM', OUT);
process.exit(fails ? 1 : 0);
