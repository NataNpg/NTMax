// Repro local (Chromium) do modo "QR na TV: o celular envia o link".
// Usa os assets exatos do APK e uma ponte NtLink falsa (sem rede real) para verificar:
//  - sem camera + ponte ok: entra no modo TV, mostra QR decodificavel (jsQR) com a URL da ponte,
//    textos e URL de apoio visiveis, status ok;
//  - link invalido vindo do celular: mensagem de erro, continua no modo TV, nao para a ponte;
//  - link valido vindo do celular (lista sintetica /td/lista.m3u): carrega a lista, sai do login,
//    chama NtLink.stop() uma vez; chamada fora do login e ignorada;
//  - getUserMedia rejeitando NotFoundError tambem entra no modo TV;
//  - sem ponte (navegador comum) ou ponte com ok:false: cai no aviso antigo de camera indisponivel.
// Uso: node repro-tv.mjs [saida-dir]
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
const OUT = path.resolve(process.argv[2] || path.join(here, '../screens_v2/local-tv'));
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

const FAKE_URL = 'http://192.168.0.10:45678/0123456789abcdef0123456789abcdef';
const LISTA = `http://127.0.0.1:${PORT}/td/lista.m3u`;

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function openCase(name, init) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const logs = [];
  const errors = [];
  if (init) await ctx.addInitScript(init.fn, init.arg);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const page = await ctx.newPage();
  page.on('console', m => { const t = m.text(); logs.push(t); if (t.startsWith('[NTMax]')) console.log('  [' + name + '] ' + t); });
  page.on('pageerror', e => { errors.push(e.message); console.log('  [' + name + '] pageerror> ' + e.message); });
  return { ctx, page, logs, errors };
}

const fakeBridge = (cfg) => {
  window.__nt = { started: 0, stopped: 0, url: cfg.url, startOk: cfg.startOk };
  window.NtLink = {
    start: function () {
      window.__nt.started++;
      return JSON.stringify(window.__nt.startOk ? { ok: true, url: window.__nt.url } : { ok: false, error: 'sem_rede' });
    },
    stop: function () { window.__nt.stopped++; }
  };
};

const readState = () => {
  const q = s => document.querySelector(s);
  const act = q('#act'), cam = q('#nt-cam'), img = q('#nt-tvqr-img'), url = q('#nt-tvurl');
  const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  const shown = el => { const b = box(el); return !!b && b.w > 0 && b.h > 0 && getComputedStyle(el).display !== 'none'; };
  let qr = null;
  if (img && img.complete && img.naturalWidth > 0 && typeof window.jsQR === 'function') {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    const code = window.jsQR(d.data, c.width, c.height, { inversionAttempts: 'dontInvert' });
    qr = { w: img.naturalWidth, h: img.naturalHeight, text: code ? code.data : null };
  }
  return {
    tvmode: !!act && act.classList.contains('nt-tvmode'),
    camTv: !!cam && cam.classList.contains('nt-tv'),
    camNoCam: !!cam && cam.classList.contains('nt-nocam'),
    camBox: box(cam),
    imgBox: box(img),
    imgShown: shown(img),
    imgSrc: img ? String(img.src).slice(0, 22) : null,
    qr,
    eyebrow: (q('#nt-side-eyebrow') || {}).textContent || '',
    title: (q('#nt-side-title') || {}).textContent || '',
    steps: [1, 2, 3].map(i => (q('#nt-step-' + i) || {}).textContent || ''),
    tvurl: url ? url.textContent : null,
    tvurlShown: shown(url),
    status: (q('#code-status') || {}).textContent || '',
    statusCls: (q('#code-status') || {}).className || '',
    label: (q('#nt-status-label') || {}).textContent || '',
    camoffShown: shown(q('#nt-camoff')),
    camoffText: (q('#nt-camoff') || {}).textContent || '',
    nt: window.__nt ? { started: window.__nt.started, stopped: window.__nt.stopped } : null,
    hasNtGo: !!q('#nt-go'),
    inputVal: (q('#nt-url') || {}).value || '',
    tvState: (window.NTMax && window.NTMax.tv) ? { on: window.NTMax.tv.on } : null,
  };
};

async function bootLogin(c) {
  await c.page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await c.page.waitForSelector('#nt-url', { timeout: 15000 });
  await c.page.waitForSelector('#nt-splash', { state: 'detached', timeout: 15000 });
}

// ---------- Caso A: sem camera no navegador + ponte ok ----------
console.log('== Caso A: sem camera + NtLink ok ==');
{
  const c = await openCase('A', { fn: fakeBridge, arg: { url: FAKE_URL, startOk: true } });
  await c.page.addInitScript(() => { window.__noMedia = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); });
  await bootLogin(c);
  let entered = true;
  try { await c.page.waitForSelector('#act.nt-tvmode', { timeout: 10000 }); } catch (e) { entered = false; }
  ok(entered, 'a tela de login entra no modo TV (classe nt-tvmode) quando nao ha camera');
  await c.page.waitForTimeout(300);
  let s = await c.page.evaluate(readState);
  console.log('  estado:', JSON.stringify({ tvmode: s.tvmode, camTv: s.camTv, imgShown: s.imgShown, imgBox: s.imgBox, qr: s.qr, tvurlShown: s.tvurlShown, status: s.status.slice(0, 70), nt: s.nt }));
  ok(s.tvmode && s.camTv, 'caixa da camera vira a caixa do QR (.nt-cam.nt-tv)');
  ok(s.nt && s.nt.started === 1 && s.nt.stopped === 0, 'NtLink.start() chamado uma vez');
  ok(/^data:image\/gif;base64,/.test(s.imgSrc || ''), 'QR desenhado como imagem (data URL)');
  ok(s.imgShown && s.imgBox && s.camBox && s.imgBox.x >= s.camBox.x - 1 && s.imgBox.y >= s.camBox.y - 1 && (s.imgBox.x + s.imgBox.w) <= (s.camBox.x + s.camBox.w + 1) && (s.imgBox.y + s.imgBox.h) <= (s.camBox.y + s.camBox.h + 1), 'QR visivel e dentro da caixa branca');
  ok(s.qr && s.qr.text === FAKE_URL, 'QR decodificado pelo jsQR contem a URL da ponte (' + (s.qr ? s.qr.w + 'x' + s.qr.h : 'sem imagem') + ')');
  ok(s.eyebrow === 'Enviar pelo celular' && s.title === 'Leia o QR com o celular', 'titulo do lado direito trocado para o envio pelo celular');
  ok(s.steps[0] === 'Abra a câmera ou o navegador do celular e leia o QR' && s.steps[1] === 'Cole o link da sua lista ou os dados do Xtream na página que abrir' && s.steps[2] === 'A lista carrega e o app abre', '3 passos explicam o envio pelo celular');
  ok(s.tvurl === FAKE_URL && s.tvurlShown, 'URL de apoio visivel abaixo do QR');
  ok(s.camoffShown === false, 'aviso antigo de camera indisponivel fica escondido no modo TV');
  ok(/Leia o QR com a câmera do celular/.test(s.status) && /act-status/.test(s.statusCls) && !/err/.test(s.statusCls) && /Aguardando leitura/.test(s.label), 'status mostra a instrucao do celular (aguardando leitura, sem erro)');
  ok(c.logs.some(l => /\[NTMax\] tv: qr ready port=45678/.test(l)), 'log registra o QR pronto com a porta (sem o token)');
  ok(!c.logs.some(l => l.indexOf(FAKE_URL) >= 0), 'nenhum log expoe a URL/token do QR');
  await c.page.screenshot({ path: path.join(OUT, '01-tv-sem-camera.png') });

  // link invalido
  await c.page.evaluate(() => window.__ntLink('nao-e-link'));
  await c.page.waitForFunction(() => /err/.test((document.getElementById('code-status') || {}).className || ''), null, { timeout: 8000 }).catch(() => {});
  await c.page.waitForTimeout(200);
  s = await c.page.evaluate(readState);
  ok(/err/.test(s.statusCls) && /Envie de novo pelo celular/.test(s.status), 'link invalido do celular: mensagem de erro pedindo para enviar de novo (' + JSON.stringify(s.status.slice(0, 80)) + ')');
  ok(s.tvmode && s.nt.stopped === 0 && s.hasNtGo && s.inputVal === '', 'link invalido mantem o modo TV, a ponte aberta e nao mexe no campo');
  ok(s.imgShown && s.qr && s.qr.text === FAKE_URL, 'QR continua visivel e legivel depois do erro');

  // link vazio (so espacos) e ignorado
  await c.page.evaluate(() => window.__ntLink('    '));
  await c.page.waitForTimeout(300);
  s = await c.page.evaluate(readState);
  ok(s.tvmode && s.nt.stopped === 0 && /Envie de novo pelo celular/.test(s.status), 'link vazio e ignorado');

  // link valido
  await c.page.evaluate(u => window.__ntLink(u), LISTA);
  let left = true;
  try { await c.page.waitForFunction(() => !document.getElementById('nt-go'), null, { timeout: 20000 }); } catch (e) { left = false; }
  await c.page.waitForTimeout(1800);
  s = await c.page.evaluate(readState);
  console.log('  depois do link:', JSON.stringify({ hasNtGo: s.hasNtGo, nt: s.nt, tvState: s.tvState }));
  ok(left, 'link valido enviado pelo celular carrega a lista e sai da tela de login');
  ok(c.logs.some(l => /\[NTMax\] tv: link from phone len=\d+/.test(l)), 'log registra o link recebido do celular (so o tamanho)');
  ok(c.logs.some(l => /\[NTMax\] list ready id=/.test(l)), 'a lista sintetica foi lida e guardada (list ready)');
  ok(s.nt && s.nt.stopped === 1, 'NtLink.stop() chamado uma vez ao concluir o login');
  ok(s.tvState && s.tvState.on === false, 'estado tv.on volta para false');
  ok(c.logs.some(l => /\[NTMax\] tv: link mode off/.test(l)), 'log registra o fim do modo link');
  ok(s.nt && s.nt.started === 1, 'ponte nao foi reiniciada sozinha');
  await c.page.screenshot({ path: path.join(OUT, '02-depois-do-link.png') });

  // chamada fora da tela de login
  await c.page.evaluate(u => window.__ntLink(u), LISTA);
  await c.page.waitForTimeout(300);
  s = await c.page.evaluate(readState);
  ok(c.logs.some(l => /\[NTMax\] tv: ignored outside login/.test(l)) && s.nt.stopped === 1, 'link recebido fora da tela de login e ignorado sem reabrir a ponte');
  ok(c.errors.length === 0, 'nenhum erro de JavaScript no caso A');
  fs.writeFileSync(path.join(OUT, 'console-A.log'), c.logs.join('\n'));
  await c.ctx.close();
}

// ---------- Caso B: getUserMedia rejeita com NotFoundError ----------
console.log('== Caso B: getUserMedia NotFoundError + NtLink ok ==');
{
  const c = await openCase('B', {
    fn: (cfg) => {
      window.__nt = { started: 0, stopped: 0, url: cfg.url, startOk: true };
      window.NtLink = {
        start: function () { window.__nt.started++; return JSON.stringify({ ok: true, url: window.__nt.url }); },
        stop: function () { window.__nt.stopped++; }
      };
      Object.defineProperty(Navigator.prototype, 'mediaDevices', {
        configurable: true,
        get: function () {
          return {
            getUserMedia: function () {
              var e = new Error('Requested device not found');
              e.name = 'NotFoundError';
              return Promise.reject(e);
            }
          };
        }
      });
    },
    arg: { url: FAKE_URL }
  });
  await bootLogin(c);
  let entered = true;
  try { await c.page.waitForSelector('#act.nt-tvmode', { timeout: 10000 }); } catch (e) { entered = false; }
  await c.page.waitForTimeout(300);
  const s = await c.page.evaluate(readState);
  ok(c.logs.some(l => /\[NTMax\] camera: error NotFoundError/.test(l)), 'log mostra o erro NotFoundError da camera');
  ok(entered && s.tvmode && s.nt && s.nt.started === 1, 'NotFoundError tambem ativa o modo TV');
  ok(s.qr && s.qr.text === FAKE_URL && s.imgShown, 'QR legivel tambem nesse caminho');
  ok(s.camoffShown === false && !s.camNoCam, 'aviso antigo nao aparece');
  await c.page.screenshot({ path: path.join(OUT, '03-getusermedia-notfound.png') });
  fs.writeFileSync(path.join(OUT, 'console-B.log'), c.logs.join('\n'));
  await c.ctx.close();
}

// ---------- Caso C: sem ponte NtLink (navegador comum) ----------
console.log('== Caso C: sem ponte (window.NtLink ausente) ==');
{
  const c = await openCase('C', null);
  await bootLogin(c);
  await c.page.waitForTimeout(1500);
  const s = await c.page.evaluate(readState);
  ok(!s.tvmode && !s.camTv, 'sem ponte nao entra no modo TV');
  ok(s.camNoCam && s.camoffShown && /c[aâ]mera/i.test(s.camoffText), 'aviso antigo de camera indisponivel aparece (' + JSON.stringify(s.camoffText.slice(0, 70)) + ')');
  ok(/Sem câmera/.test(s.status) && /err/.test(s.statusCls), 'status mostra "Sem câmera" em erro');
  ok(c.logs.some(l => /\[NTMax\] tv: bridge unavailable/.test(l)), 'log registra ponte indisponivel');
  ok(c.errors.length === 0, 'nenhum erro de JavaScript no caso C');
  await c.page.screenshot({ path: path.join(OUT, '04-sem-ponte-fallback.png') });
  fs.writeFileSync(path.join(OUT, 'console-C.log'), c.logs.join('\n'));
  await c.ctx.close();
}

// ---------- Caso D: ponte existe mas start() falha (sem rede) ----------
console.log('== Caso D: NtLink.start() responde ok:false ==');
{
  const c = await openCase('D', { fn: fakeBridge, arg: { url: FAKE_URL, startOk: false } });
  await bootLogin(c);
  // com sem_rede o app tenta por ~20s (rede da TV pode demorar a subir) antes de desistir
  for (let w = 0; w < 60 && !c.logs.some(l => /tv: bridge unavailable/.test(l)); w++) await c.page.waitForTimeout(500);
  const s = await c.page.evaluate(readState);
  ok(!s.tvmode && s.nt && s.nt.started >= 1, 'start() com ok:false nao entra no modo TV');
  ok(s.camoffShown && /c[aâ]mera/i.test(s.camoffText) && /Sem câmera/.test(s.status), 'cai no aviso de camera indisponivel com link manual');
  ok(c.logs.some(l => /\[NTMax\] tv: bridge unavailable sem_rede/.test(l)), 'log registra o motivo (sem_rede)');
  await c.page.screenshot({ path: path.join(OUT, '05-ponte-sem-rede.png') });
  fs.writeFileSync(path.join(OUT, 'console-D.log'), c.logs.join('\n'));
  await c.ctx.close();
}

await browser.close();
server.close();
console.log(fails === 0 ? 'TODOS OS PASSOS PASSARAM' : ('FALHAS: ' + fails));
process.exit(fails === 0 ? 0 : 1);
