// Repro local (Chromium) das telas originais usando os assets exatos do APK.
// Uso: node repro-live.mjs [saida-dir]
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
const OUT = path.resolve(process.argv[2] || path.join(here, '../screens_v2/local'));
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
// bloqueia fontes externas (offline) para nao depender da rede
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());

const dump = async (label) => {
  const info = await page.evaluate(() => {
    const tb = document.getElementById('topbar');
    const cs = tb ? getComputedStyle(tb) : null;
    const live = document.getElementById('live');
    const vod = document.getElementById('vod');
    const scr = document.getElementById('screen');
    return {
      hash: location.hash,
      topbarClass: tb ? tb.className : null,
      topbarHidden: tb ? tb.hidden : null,
      topbarCS: cs ? { display: cs.display, opacity: cs.opacity, transform: cs.transform, height: cs.height, visibility: cs.visibility, position: cs.position } : null,
      screenKids: scr ? Array.from(scr.children).map(c => c.tagName + '#' + c.id + '.' + c.className) : null,
      liveClass: live ? live.className : null,
      vodClass: vod ? vod.className : null,
      active: document.activeElement ? (document.activeElement.tagName + '#' + document.activeElement.id + '.' + document.activeElement.className + ' inTopbar=' + !!document.activeElement.closest('#topbar')) : null,
      lvTopCS: (() => { const e = document.querySelector('.lv-top'); if (!e) return null; const c = getComputedStyle(e); return { display: c.display, top: c.top }; })(),
      fsBrand: (() => { const e = document.querySelector('.lv-fs-brand'); if (!e) return null; const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return { display: c.display, left: c.left, top: c.top, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }; })(),
      toast: (document.getElementById('toast') || {}).textContent,
      text: (scr ? scr.innerText : '').slice(0, 300),
    };
  });
  console.log('== ' + label + ' ==');
  console.log(JSON.stringify(info, null, 1));
  await page.screenshot({ path: path.join(OUT, label + '.png') });
  return info;
};

await page.goto(`http://127.0.0.1:${PORT}/index.html`);
await page.waitForSelector('#nt-url', { timeout: 15000 });
await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 15000 });
await page.waitForTimeout(500);
await dump('01-login');

await page.fill('#nt-url', `http://127.0.0.1:${PORT}/td/lista.m3u`);
await page.click('#nt-go');
await page.waitForTimeout(2500);
await dump('02-after-login');

// tenta seguir o fluxo: perfil Principal -> home
for (const sel of ['[data-act="pf-default"]', '[data-act="pf-pick"]', '#pf-go', '[data-act="welcome-go"]', '[data-pact="pf-default"]', '.pf-row', '[data-pact="pf-pick"]']) {
  const el = await page.$(sel);
  if (el) { console.log('achou', sel, '-> clicando'); await el.click(); await page.waitForTimeout(2000); break; }
}
let d = await dump('03-home-try');

// clica no menu "Ao vivo" se o topbar estiver visivel
const liveBtn = await page.$('#menu [data-to="live"]');
if (liveBtn) { await liveBtn.click(); await page.waitForTimeout(2500); }
d = await dump('04-live');

// navega com teclado para ver o efeito do peek
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(600);
await dump('05-live-after-up');
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(600);
await dump('06-live-after-down');

fs.writeFileSync(path.join(OUT, 'console.log'), logs.join('\n'));
await browser.close();
server.close();
console.log('OK', OUT);
