// Repro local (Chromium) do cartao "Solicitar lista pelo WhatsApp" na tela Configuracoes,
// usando os assets exatos do APK e a lista sintetica de ../testdata.
// Uso: node repro-whatsapp.mjs [saida-dir]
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
const args = process.argv.slice(2);
const OUT = path.resolve(args.find(a => !a.startsWith('--')) || path.join(here, '../screens_v2/local-whatsapp'));
fs.mkdirSync(OUT, { recursive: true });

const WA_URL = 'https://wa.me/5542998040495?text=Quero%20solicitar%20minha%20lista%20do%20NTMax';
const WA_NUM = '(42) 99804-0495';

// geometria original medida no 0.7.3i (tela 1920x1080; o resto e escala uniforme do palco)
const BASE = { accMain: { x: 96, y: 262, w: 1728, h: 778 }, accSum: { x: 96, y: 262, w: 560, h: 487 }, accOpts: { x: 704, y: 262, w: 1120 } };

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

let fails = 0, passes = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (cond) passes++; else fails++; }

async function openAccount(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); logs.push(m.type() + ': ' + t); });
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.waitForSelector('#nt-url', { timeout: 15000 });
  await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(400);
  await page.fill('#nt-url', `http://127.0.0.1:${PORT}/td/lista.m3u`);
  await page.click('#nt-go');
  await page.waitForTimeout(2500);
  for (const sel of ['[data-act="pf-default"]', '[data-act="pf-pick"]', '#pf-go', '[data-act="welcome-go"]', '[data-pact="pf-default"]', '.pf-row', '[data-pact="pf-pick"]']) {
    const el = await page.$(sel);
    if (el) { await el.click(); await page.waitForTimeout(2000); break; }
  }
  await page.evaluate(() => { const b = document.querySelector('#tb-right [data-to="account"]'); if (b) b.click(); });
  await page.waitForTimeout(1500);
  return { ctx, page, logs };
}

const snap = (page) => page.evaluate(() => {
  const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1), right: +r.right.toFixed(1) }; };
  const q = s => document.querySelector(s);
  const qa = s => Array.from(document.querySelectorAll(s));
  const main = q('.acc-main.acc2');
  const left = main ? main.querySelector(':scope > .nt-acc-left') : null;
  const wa = main ? main.querySelector('.nt-wa') : null;
  const img = wa ? wa.querySelector('.nt-wa-qr img') : null;
  const sum = main ? main.querySelector('.acc-sum') : null;
  const opts = q('.acc-opts');
  const clean = t => (t || '').replace(/\s+/g, ' ').trim();
  let qrText = null, qrErr = null;
  try {
    if (img && img.complete && img.naturalWidth > 0 && typeof window.jsQR === 'function') {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height);
      const r = window.jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' });
      qrText = r ? r.data : null;
    }
  } catch (e) { qrErr = String((e && e.message) || e); }
  return {
    viewport: [window.innerWidth, window.innerHeight],
    stage: box(q('#stage')),
    accMain: box(q('.acc-main.acc2')),
    accSum: box(sum),
    accOpts: box(opts),
    accOptsClass: opts ? opts.className : null,
    optsCount: qa('.acc-opts .acc-opt').length,
    groups: qa('.acc-opts .acc-g').map(g => ({ h: clean((g.querySelector('.acc-gh') || {}).textContent), n: g.querySelectorAll('.acc-opt').length })),
    counts: {
      left: main ? main.querySelectorAll(':scope > .nt-acc-left').length : 0,
      wa: qa('.nt-wa').length,
      sum: qa('.acc-sum').length,
      img: qa('.nt-wa-qr img').length,
    },
    leftOrder: left ? Array.from(left.children).map(c => c.className) : [],
    sumInLeft: !!(left && left.querySelector(':scope > .acc-sum')),
    waInLeft: !!(left && left.querySelector(':scope > .nt-wa')),
    waTag: wa ? wa.tagName : null,
    wa: box(wa),
    waBoxQr: wa ? box(wa.querySelector('.nt-wa-qr')) : null,
    waImg: img ? { complete: img.complete, nw: img.naturalWidth, nh: img.naturalHeight, srcHead: (img.src || '').slice(0, 22), alt: img.alt } : null,
    qrText, qrErr,
    text: wa ? { eyebrow: clean((wa.querySelector('.nt-wa-eyebrow') || {}).textContent), title: clean((wa.querySelector('.nt-wa-title') || {}).textContent), sub: clean((wa.querySelector('.nt-wa-sub') || {}).textContent), num: clean((wa.querySelector('.nt-wa-num') || {}).textContent), all: clean(wa.textContent) } : null,
    attrs: wa ? { href: wa.getAttribute('href'), target: wa.getAttribute('target'), rel: wa.getAttribute('rel'), aria: wa.getAttribute('aria-label') } : null,
    sumText: clean(sum ? sum.textContent : '').slice(0, 80),
    optsText: clean(opts ? opts.textContent : '').slice(0, 120),
    bodyScrollH: document.documentElement.scrollHeight,
  };
});

const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

for (const [viewport, label] of [[{ width: 1920, height: 1080 }, 'tv-1920'], [{ width: 1600, height: 900 }, 'web-1600']]) {
  const { ctx, page, logs } = await openAccount(viewport, label);
  const s = 1920 / viewport.width;
  console.log(`=== ${label} (escala 1/${s.toFixed(4)}) ===`);
  const m = await snap(page);
  console.log('  accMain', JSON.stringify(m.accMain), 'accSum', JSON.stringify(m.accSum), 'accOpts', JSON.stringify(m.accOpts), 'wa', JSON.stringify(m.wa));
  console.log('  grupos', JSON.stringify(m.groups), 'opts', m.optsCount, 'class', m.accOptsClass);
  console.log('  QR', JSON.stringify(m.qrText), 'texto', JSON.stringify(m.text && m.text.title), JSON.stringify(m.text && m.text.num));

  ok(!!m.accMain && !!m.accOpts && !!m.accSum, label + ': tela Configuracoes renderizada (acc-main/acc-sum/acc-opts)');
  ok(m.counts.left === 1 && m.counts.wa === 1 && m.counts.sum === 1 && m.counts.img === 1, label + ': 1 coluna esquerda, 1 cartao, 1 assinatura, 1 QR no DOM');
  ok(m.sumInLeft && m.waInLeft && m.leftOrder.length === 2 && /acc-sum/.test(m.leftOrder[0]) && /nt-wa/.test(m.leftOrder[1]), label + ': coluna esquerda = [assinatura, cartao WhatsApp] (cartao embaixo da assinatura)');

  // layout original preservado
  ok(near(m.accMain.x, BASE.accMain.x / s) && near(m.accMain.y, BASE.accMain.y / s) && near(m.accMain.w, BASE.accMain.w / s) && near(m.accMain.h, BASE.accMain.h / s), label + ': acc-main igual ao original (96/262/1728/778 escalado)');
  ok(near(m.accSum.x, BASE.accSum.x / s) && near(m.accSum.y, BASE.accSum.y / s) && near(m.accSum.w, BASE.accSum.w / s) && near(m.accSum.h, BASE.accSum.h / s), label + ': cartao da assinatura igual ao original (560x487 escalado, sem encolher)');
  ok(near(m.accOpts.x, BASE.accOpts.x / s) && near(m.accOpts.w, BASE.accOpts.w / s) && near(m.accOpts.y, BASE.accOpts.y / s), label + ': coluna de opcoes igual ao original (x 704, w 1120 escalados)');
  ok(m.groups.length === 4 && m.groups.map(g => g.h).join('|') === 'Lista|Perfil|Segurança e reprodução|App', label + ': grupos de opcoes intactos (' + m.groups.map(g => g.h + ':' + g.n).join(', ') + ')');
  ok(m.optsCount === 8, label + ': 8 botoes de opcao (contagem original) = ' + m.optsCount);
  ok(/Assinatura/.test(m.sumText), label + ': assinatura continua com conteudo (' + m.sumText.slice(0, 40) + '…)');

  // cartao
  ok(m.waTag === 'A', label + ': cartao e um link <a>');
  ok(m.wa && m.accSum && near(m.wa.x, m.accSum.x, 1) && near(m.wa.w, m.accSum.w, 1), label + ': cartao alinhado a coluna esquerda (mesma largura da assinatura ' + (m.wa && m.wa.w) + 'px)');
  ok(m.wa && m.accSum && m.wa.y >= m.accSum.bottom + 8, label + ': cartao abaixo da assinatura com folga (' + (m.wa && +(m.wa.y - m.accSum.bottom).toFixed(1)) + 'px)');
  ok(m.wa && m.accMain && m.wa.bottom <= m.accMain.bottom, label + ': cartao cabe dentro do acc-main (' + (m.wa && m.wa.bottom) + ' <= ' + (m.accMain && m.accMain.bottom) + ')');
  ok(m.wa && m.accOpts && m.wa.right <= m.accOpts.x, label + ': cartao nao invade a coluna de opcoes (' + (m.wa && m.wa.right) + ' <= ' + (m.accOpts && m.accOpts.x) + ')');
  ok(m.wa && m.wa.h >= 200 / s && m.wa.h <= 260 / s, label + ': altura do cartao ~236px (' + (m.wa && m.wa.h) + ')');
  ok(m.waBoxQr && m.wa && m.waBoxQr.x > m.wa.x && m.waBoxQr.right < m.wa.right && m.waBoxQr.w >= 190 / s, label + ': quadrado branco do QR dentro do cartao (' + (m.waBoxQr && m.waBoxQr.w) + 'px)');
  ok(m.bodyScrollH === viewport.height, label + ': pagina sem rolagem (scrollHeight ' + m.bodyScrollH + ' = ' + viewport.height + ')');

  // conteudo e atributos
  ok(m.text && m.text.eyebrow === 'Pedir uma lista', label + ': rotulo "Pedir uma lista"');
  ok(m.text && m.text.title === 'Solicitar lista pelo WhatsApp', label + ': titulo "Solicitar lista pelo WhatsApp"');
  ok(m.text && /QR Code/.test(m.text.sub), label + ': instrucao curta do QR (' + (m.text && m.text.sub) + ')');
  ok(m.text && m.text.num === WA_NUM, label + ': numero visivel ' + WA_NUM);
  ok(m.attrs && m.attrs.href === WA_URL, label + ': href = ' + WA_URL);
  ok(m.attrs && m.attrs.target === '_blank' && /noopener/.test(m.attrs.rel || ''), label + ': target=_blank rel=noopener');
  ok(m.attrs && /99804-0495/.test(m.attrs.aria || ''), label + ': aria-label com o numero');

  // QR
  ok(m.waImg && m.waImg.complete && m.waImg.nw > 0 && m.waImg.srcHead === 'data:image/gif;base64,', label + ': imagem do QR carregada (data URL GIF, ' + (m.waImg && m.waImg.nw) + 'x' + (m.waImg && m.waImg.nh) + ')');
  ok(m.waImg && m.waImg.alt && /QR Code/.test(m.waImg.alt), label + ': alt do QR presente');
  ok(m.qrText === WA_URL, label + ': jsQR decodifica o QR = ' + WA_URL + (m.qrErr ? ' [erro: ' + m.qrErr + ']' : ''));

  await page.screenshot({ path: path.join(OUT, 'whatsapp-' + label + '.png') });
  fs.writeFileSync(path.join(OUT, 'console-' + label + '.log'), logs.join('\n'));

  // re-render da tela (o app chama Screens.accountScreen de novo ao atualizar os dados da conta)
  await page.evaluate(() => { window.Screens.accountScreen(undefined, { focus: null }); });
  await page.waitForTimeout(400);
  const r = await snap(page);
  ok(r.counts.left === 1 && r.counts.wa === 1 && r.counts.sum === 1 && r.counts.img === 1 && r.sumInLeft && r.waInLeft, label + ': apos re-render continua 1 cartao na coluna esquerda');
  ok(r.wa && r.accMain && r.wa.bottom <= r.accMain.bottom && r.wa.y >= r.accSum.bottom + 8, label + ': apos re-render layout do cartao mantido');
  ok(r.qrText === WA_URL, label + ': apos re-render QR continua legivel');

  // modo TV (ponte NtLink presente): clique no cartao nao pode sair do app
  await page.evaluate(() => { window.NtLink = { stub: true }; window.Screens.accountScreen(undefined, { focus: null }); });
  await page.waitForTimeout(400);
  const before = page.url();
  const pagesBefore = ctx.pages().length;
  await page.click('.nt-wa');
  await page.waitForTimeout(700);
  ok(ctx.pages().length === pagesBefore && page.url() === before && /index\.html/.test(page.url()), label + ': no app da TV (NtLink) clicar no cartao nao abre WhatsApp nem sai do app');
  await page.evaluate(() => { delete window.NtLink; });

  ok(!logs.some(l => /\[NTMax\] wa:/.test(l)), label + ': nenhum erro "wa:" no console');
  ok(logs.some(l => /\[NTMax\] adapter ready/.test(l)), label + ': adaptador carregado no console');

  await ctx.close();
}

await browser.close();
server.close();
console.log(fails ? `\n${fails} FALHAS / ${passes} PASS` : `\nTODOS OS PASSOS PASSARAM (${passes} PASS / 0 FAIL)`);
console.log(OUT);
process.exit(fails ? 1 : 0);
