// Repro local (Chromium) da abertura (splash) do NTMax usando os assets exatos do APK.
// Verifica: splash aparece na hora, cobre a tela, tem as animacoes, sai sozinha quando
// a primeira tela real fica pronta (login e tambem o retorno com token salvo) e nunca
// fica presa. Uso: node repro-splash.mjs [saida-dir]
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
const OUT = path.resolve(process.argv[2] || path.join(here, '../screens_v2/local-splash'));
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.m3u': 'audio/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = decodeURIComponent(u.pathname);
  let base = WWW;
  if (p.startsWith('/td/')) { base = TD; p = p.slice(3); }
  const f = path.join(base, p === '/' ? 'index.html' : p);
  if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('404'); return;
  }
  const ext = path.extname(f).toLowerCase();
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'access-control-allow-origin': '*' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { const t = m.text(); logs.push(m.type() + ': ' + t); if (t.startsWith('[NTMax]')) console.log('  console>', t); });
page.on('pageerror', e => console.log('  pageerror>', e.message));
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());

await page.addInitScript(() => {
  window.__nts = { outAt: null, goneAt: null };
  const obs = new MutationObserver(() => {
    const s = document.getElementById('nt-splash');
    if (!s) {
      if (window.__nts.goneAt === null && (window.__nts.outAt !== null || window.__nts.seen)) window.__nts.goneAt = performance.now();
      return;
    }
    window.__nts.seen = true;
    if (s.classList.contains('nts-out') && window.__nts.outAt === null) window.__nts.outAt = performance.now();
  });
  document.addEventListener('DOMContentLoaded', () => obs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }));
});

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }
const splashTimes = () => page.evaluate(() => window.__nts);
const shot = async (name) => { await page.screenshot({ path: path.join(OUT, name + '.png') }); };

const splashInfo = () => page.evaluate(() => {
  const s = document.getElementById('nt-splash');
  const scr = document.getElementById('screen');
  if (!s) return { present: false, now: performance.now(), screenHasBoot: !!(scr && scr.querySelector('.boot')), screenKids: scr ? scr.children.length : 0, screenText: scr ? scr.innerText.slice(0, 120) : '' };
  const r = s.getBoundingClientRect();
  const cs = getComputedStyle(s);
  const logo = s.querySelector('.nts-logo');
  const lr = logo ? logo.getBoundingClientRect() : null;
  const bar = s.querySelector('.nts-bar');
  const tag = s.querySelector('.nts-tag');
  const orb = s.querySelector('.nts-orb-a');
  return {
    present: true,
    now: performance.now(),
    out: s.classList.contains('nts-out'),
    z: cs.zIndex, opacity: cs.opacity, bg: cs.backgroundColor, pe: cs.pointerEvents,
    rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    viewport: [window.innerWidth, window.innerHeight],
    logoRect: lr ? [Math.round(lr.x), Math.round(lr.y), Math.round(lr.width), Math.round(lr.height)] : null,
    logoLoaded: !!(logo && logo.complete && logo.naturalWidth > 0),
    tagText: tag ? tag.textContent : null,
    tagAnim: tag ? getComputedStyle(tag).animationName : null,
    logoAnim: logo ? getComputedStyle(logo).animationName : null,
    wrapAnim: (s.querySelector('.nts-logo-wrap') || {}) ? getComputedStyle(s.querySelector('.nts-logo-wrap')).animationName : null,
    sheenAnim: (s.querySelector('.nts-sheen') || {}) ? getComputedStyle(s.querySelector('.nts-sheen')).animationName : null,
    barAnim: (bar ? getComputedStyle(bar.querySelector('i')).animationName : null),
    orbAnim: orb ? getComputedStyle(orb).animationName : null,
    mask: (s.querySelector('.nts-sheen') || {}) ? (getComputedStyle(s.querySelector('.nts-sheen')).webkitMaskImage || getComputedStyle(s.querySelector('.nts-sheen')).maskImage || '') : '',
    screenHasBoot: !!(scr && scr.querySelector('.boot')),
    screenKids: scr ? scr.children.length : 0,
    screenText: scr ? scr.innerText.slice(0, 120) : '',
  };
});

// ---------- Fase A: primeira abertura (sem token) -> login ----------
await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'commit' });
await page.waitForSelector('#nt-splash', { timeout: 8000 });
await page.waitForFunction(() => performance.now() >= 480);
let s = await splashInfo();
await shot('01-splash-entrada');
console.log('~' + Math.round(s.now) + 'ms:', JSON.stringify({ present: s.present, opacity: s.opacity, out: s.out, logoRect: s.logoRect, logoLoaded: s.logoLoaded }));
ok(s.present === true && s.out === false, 'splash aparece ao abrir o app');
ok(s.logoLoaded === true, 'logo ntmax-logo.png carregou na abertura');
ok(s.bg === 'rgb(7, 7, 9)', 'fundo escuro da abertura (#070709): ' + s.bg);
ok(s.rect[0] === 0 && s.rect[1] === 0 && s.rect[2] === s.viewport[0] && s.rect[3] === s.viewport[1], 'splash cobre a tela inteira: ' + JSON.stringify(s.rect) + ' viewport ' + JSON.stringify(s.viewport));
ok(parseInt(s.z, 10) >= 100, 'splash fica por cima de tudo (z-index ' + s.z + ')');
ok(s.pe === 'none', 'splash nao bloqueia toque/clique (pointer-events none)');
ok(s.screenKids > 0 && s.screenHasBoot === false, 'tela de login ja foi renderizada por baixo do splash');
ok(String(s.wrapAnim).includes('ntsLogoIn'), 'animacao de entrada do logo ativa: ' + s.wrapAnim);
ok(String(s.logoAnim).includes('ntsGlow'), 'brilho pulsante do logo ativo: ' + s.logoAnim);
ok(String(s.tagAnim).includes('ntsUp'), 'animacao da frase ativa: ' + s.tagAnim);
ok(String(s.barAnim).includes('ntsBar'), 'barra de progresso animada: ' + s.barAnim);
ok(String(s.orbAnim).includes('ntsBreathe'), 'luzes de fundo animadas: ' + s.orbAnim);
ok(String(s.mask).includes('ntmax-logo.png'), 'mascara do brilho usa o logo: ' + String(s.mask).slice(0, 80));
ok(/Canais/.test(s.tagText || '') && /Ao vivo/.test(s.tagText || ''), 'frase da abertura presente: ' + s.tagText);

await page.waitForFunction(() => performance.now() >= 1250);
s = await splashInfo();
await shot('02-splash-logo');
console.log('~' + Math.round(s.now) + 'ms:', JSON.stringify({ present: s.present, out: s.out, opacity: s.opacity, logoRect: s.logoRect }));
ok(s.present === true || s.out === true, 'splash ainda em exibicao ~' + Math.round(s.now) + ' ms de pagina');

await page.waitForFunction(() => performance.now() >= 1650);
// mede antes do screenshot: o print pode demorar sob carga e o splash ja ter saido (~3 s) quando ele volta
s = await splashInfo();
await shot('03-splash-brilho');
ok(s.present === true || s.out === true, 'splash em exibicao ou iniciando a saida ~' + Math.round(s.now) + ' ms');

// espera o splash sair sozinho
await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 12000 });
const goneAt = await page.evaluate(() => performance.now());
console.log('splash removido do HTML em ~' + Math.round(goneAt) + ' ms de pagina');
const tA = await splashTimes();
console.log('tempos da abertura (ms de pagina):', JSON.stringify(tA));
ok(tA.outAt !== null && tA.outAt >= 2000, 'abertura so comeca a sair depois de pelo menos 2s (inicio da saida em ' + (tA.outAt === null ? '?' : Math.round(tA.outAt)) + ' ms)');
ok(tA.goneAt !== null && tA.goneAt - tA.outAt >= 400 && tA.goneAt - tA.outAt < 1600, 'transicao de saida suave (durou ' + (tA.outAt === null ? '?' : Math.round(tA.goneAt - tA.outAt)) + ' ms)');
ok(goneAt < 8000, 'splash nao demora para sair quando o app esta pronto (' + Math.round(goneAt) + ' ms)');
await page.waitForTimeout(350);
s = await splashInfo();
console.log('depois:', JSON.stringify({ present: s.present, screenText: s.screenText.replace(/\s+/g, ' ').slice(0, 90) }));
ok(s.present === false, 'splash sai e e removido do HTML');
ok((await page.$('#nt-url')) !== null, 'tela de login aparece depois da abertura');
await shot('04-login-revelado');

// ---------- Fase B: com token salvo (reabrir o app) -> tela real por baixo ----------
await page.fill('#nt-url', `http://127.0.0.1:${PORT}/td/lista.m3u`);
await page.click('#nt-go');
await page.waitForTimeout(2500);
for (const sel of ['[data-act="pf-default"]', '[data-act="pf-pick"]', '#pf-go', '[data-act="welcome-go"]', '[data-pact="pf-default"]', '.pf-row', '[data-pact="pf-pick"]']) {
  const el = await page.$(sel);
  if (el) { await el.click(); await page.waitForTimeout(1800); break; }
}
const tokenSaved = await page.evaluate(() => { try { return Object.keys(localStorage).some(k => /token/i.test(k)); } catch (e) { return false; } });
console.log('token salvo no navegador:', tokenSaved);

let t1 = Date.now();
await page.reload({ waitUntil: 'commit' });
await page.waitForSelector('#nt-splash', { timeout: 8000 });
await page.waitForFunction(() => performance.now() >= 600);
s = await splashInfo();
await shot('05-splash-retorno');
console.log('retorno ~' + Math.round(s.now) + 'ms:', JSON.stringify({ present: s.present, out: s.out, screenHasBoot: s.screenHasBoot, screenKids: s.screenKids, screenText: s.screenText.replace(/\s+/g, ' ').slice(0, 80) }));
ok(s.present === true, 'splash aparece tambem ao reabrir o app com lista salva');
await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 12000 });
const gone2 = await page.evaluate(() => performance.now());
await page.waitForTimeout(250);
s = await splashInfo();
console.log('retorno: splash removido em ~' + Math.round(gone2) + ' ms de pagina; screenHasBoot=' + s.screenHasBoot + ' kids=' + s.screenKids + ' texto=' + JSON.stringify(s.screenText.replace(/\s+/g, ' ').slice(0, 80)));
ok(s.present === false, 'splash sai sozinho no retorno com token salvo');
ok(s.screenKids > 0 && s.screenHasBoot === false, 'quando o splash sai, a tela real (nao o boot) ja esta na frente');
const tB = await splashTimes();
console.log('tempos do retorno (ms de pagina):', JSON.stringify(tB));
ok(tB.outAt !== null && tB.outAt >= 2000, 'no retorno a abertura tambem fica pelo menos 2s (inicio da saida em ' + (tB.outAt === null ? '?' : Math.round(tB.outAt)) + ' ms)');
ok(gone2 < 10000, 'tempo total do retorno dentro do esperado (' + Math.round(gone2) + ' ms)');
await shot('06-retorno-tela-real');

fs.writeFileSync(path.join(OUT, 'console.log'), logs.join('\n'));
await browser.close();
server.close();
console.log(fails === 0 ? 'TODOS OS PASSOS PASSARAM' : ('FALHAS: ' + fails));
process.exit(fails === 0 ? 0 : 1);
