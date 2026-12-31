// Repro local (Chromium) das telas originais "Conta", "Minhas listas" e "Adicionar lista"
// usando os assets exatos do APK e as listas sinteticas de ../testdata.
// Uso: node repro-listas.mjs [saida-dir]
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
const OUT = path.resolve(process.argv[2] || path.join(here, '../screens_v2/local-listas'));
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

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }

const state = () => page.evaluate(() => {
  const q = s => document.querySelector(s);
  const rows = Array.from(document.querySelectorAll('#lists .ml-row')).map(r => ({
    id: r.getAttribute('data-id'),
    on: r.classList.contains('on'),
    n: (r.querySelector('.ml-n') || {}).textContent,
    title: (r.querySelector('.ml-t b') || {}).textContent,
    sub: (r.querySelector('.ml-t small') || {}).textContent,
    tag: (r.querySelector('.ml-tag') || {}).textContent || null,
  }));
  return {
    screen: q('#screen') ? Array.from(q('#screen').children).map(c => c.tagName + '#' + c.id) : null,
    hasLogin: !!q('#nt-url') && !!q('#nt-go'),
    hasLists: !!q('#lists'),
    hasAdd: !!q('#ml-add') && !!q('#nt-url') && !!q('#nt-add-go'),
    crumb: (q('.lv-crumb') || {}).innerText || null,
    rows,
    foot: Array.from(document.querySelectorAll('#lists .ml-foot .btn')).map(b => b.getAttribute('data-act') + ':' + b.textContent.trim()),
    footCount: (() => { const e = document.querySelector('#lists .ml-foot .muted'); return e ? e.textContent.trim() : null; })(),
    toast: (q('#toast') || {}).textContent || '',
    msg: (q('#lg-msg') || {}).textContent || '',
    dialogVisible: !!q('#dialog') && !q('#dialog').hidden,
    dialogText: q('#dialog') && !q('#dialog').hidden ? q('#dialog').innerText.slice(0, 300) : '',
    screenText: q('#screen') ? q('#screen').innerText.slice(0, 400) : '',
    hash: location.hash,
  };
});
const shot = async (name) => { await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const clickJs = async (sel) => { const r = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); console.log('  clickJs', sel, r); return r; };

await page.goto(`http://127.0.0.1:${PORT}/index.html`);
await page.waitForSelector('#nt-url', { timeout: 15000 });
await page.waitForSelector('#nt-splash', { state: 'detached', timeout: 15000 });
await page.waitForTimeout(400);
await page.fill('#nt-url', `http://127.0.0.1:${PORT}/td/lista.m3u`);
await page.click('#nt-go');
await page.waitForTimeout(2500);

for (const sel of ['[data-act="pf-default"]', '[data-act="pf-pick"]', '#pf-go', '[data-act="welcome-go"]', '[data-pact="pf-default"]', '.pf-row', '[data-pact="pf-pick"]']) {
  const el = await page.$(sel);
  if (el) { console.log('welcome click', sel); await el.click(); await page.waitForTimeout(2000); break; }
}
let s = await state();
console.log('apos welcome:', JSON.stringify(s).slice(0, 400));

// Conta -> Minhas listas
await clickJs('#tb-right [data-to="account"]');
await page.waitForTimeout(1500);
s = await state();
console.log('conta:', JSON.stringify({ screen: s.screen, screenText: s.screenText.slice(0, 200) }));
await shot('07-conta');
const accHasLists = await page.evaluate(() => !!document.querySelector('#acc [data-act="lists"]'));
ok(accHasLists, 'tela Conta original tem opcao "Minhas listas"');
await clickJs('#acc [data-act="lists"]');
await page.waitForTimeout(1500);
s = await state();
await shot('08-minhas-listas');
console.log('minhas listas:', JSON.stringify({ screen: s.screen, crumb: s.crumb, rows: s.rows, foot: s.foot, footCount: s.footCount }));
ok(s.hasLists && s.rows.length === 1, 'Minhas listas (tela original) mostra 1 lista');
ok(s.rows[0] && s.rows[0].on === true && s.rows[0].tag === 'Em uso', 'lista unica marcada "Em uso"');
ok(s.foot.includes('ml-add:＋ Adicionar lista') && s.foot.includes('list-refresh:⟳ Atualizar lista em uso'), 'botoes originais Adicionar/Atualizar presentes');
ok(s.footCount === '1 de 5 listas', 'rodape "1 de 5 listas"');
ok(s.crumb && /Conta/.test(s.crumb) && /Minhas listas/.test(s.crumb), 'cabecalho Conta · Minhas listas');

// Adicionar lista (tela nossa com classes originais)
await clickJs('#lists [data-act="ml-add"]');
await page.waitForTimeout(1200);
s = await state();
await shot('09-adicionar-lista');
console.log('adicionar lista:', JSON.stringify({ screen: s.screen, hasAdd: s.hasAdd, crumb: s.crumb, screenText: s.screenText.slice(0, 220) }));
ok(s.hasAdd, 'tela "Adicionar lista" abre com campo de link e botao');
ok(s.screenText.includes('Adicionar lista') && /Conta/.test(s.crumb || ''), 'titulo/cabecalho iguais ao original');

// erro: link vazio
await clickJs('#nt-add-go');
await page.waitForTimeout(400);
s = await state();
ok(/Cole o link/.test(s.msg), 'link vazio mostra mensagem');

// adiciona lista2 (sintetica)
await page.fill('#nt-url', `http://127.0.0.1:${PORT}/td/lista2.m3u`);
await clickJs('#nt-add-go');
await page.waitForTimeout(3000);
s = await state();
await shot('10-apos-adicionar');
console.log('apos adicionar:', JSON.stringify({ screen: s.screen, rows: s.rows, footCount: s.footCount, toast: s.toast }));
ok(s.hasLists && s.rows.length === 2, 'voltou para Minhas listas com 2 listas');
ok(s.rows[1] && s.rows[1].on === true && s.rows[1].tag === 'Em uso', 'lista nova fica em uso');
ok(/Lista adicionada e em uso/.test(s.toast), 'toast original "Lista adicionada e em uso."');
ok(s.footCount === '2 de 5 listas', 'rodape "2 de 5 listas"');

// Atualizar lista em uso (baixa de novo do link)
await clickJs('#lists [data-act="list-refresh"]');
await page.waitForTimeout(2500);
s = await state();
await shot('11-atualizar-lista');
console.log('apos atualizar:', JSON.stringify({ toast: s.toast, rows: s.rows }));
ok(/Lista atualizada: 2 canais/.test(s.toast), 'toast original de lista atualizada com contagem');

// trocar lista: toca na 1a lista -> dialogo -> Usar esta lista
const idA = s.rows[0].id, idB = s.rows[1].id;
await clickJs('#lists .ml-row[data-id="' + idA + '"]');
await page.waitForTimeout(700);
s = await state();
await shot('12-dialogo-lista');
console.log('dialogo lista:', JSON.stringify({ dialogVisible: s.dialogVisible, dialogText: s.dialogText }));
ok(s.dialogVisible && /Usar esta lista/.test(s.dialogText) && /Sair desta lista/.test(s.dialogText), 'dialogo original da lista aberto');
await clickJs('#dialog [data-act="acc-list"]');
await page.waitForTimeout(2500);
s = await state();
await shot('13-troca-lista');
console.log('apos trocar:', JSON.stringify({ rows: s.rows, toast: s.toast }));
ok(s.rows[0] && s.rows[0].on === true && s.rows[1] && s.rows[1].on === false, 'lista 1 passa a ficar "Em uso"');
ok(/Lista trocada/.test(s.toast), 'toast original "Lista trocada."');

// remover a lista 2 (nao ativa)
await clickJs('#lists .ml-row[data-id="' + idB + '"]');
await page.waitForTimeout(600);
await clickJs('#dialog [data-act="ml-out"]');
await page.waitForTimeout(600);
s = await state();
ok(/Sair desta lista\?/.test(s.dialogText), 'confirmacao original "Sair desta lista?"');
await clickJs('#dialog [data-act="ml-out-ok"]');
await page.waitForTimeout(2000);
s = await state();
await shot('14-apos-remover');
console.log('apos remover:', JSON.stringify({ rows: s.rows, toast: s.toast, footCount: s.footCount }));
ok(s.rows.length === 1 && s.rows[0].on === true, 'sobra 1 lista em uso');
ok(/Lista removida/.test(s.toast), 'toast original "Lista removida."');
ok(s.footCount === '1 de 5 listas', 'rodape "1 de 5 listas"');

// remover a ultima -> volta para a tela de entrada
await clickJs('#lists .ml-row[data-id="' + idA + '"]');
await page.waitForTimeout(600);
await clickJs('#dialog [data-act="ml-out"]');
await page.waitForTimeout(600);
s = await state();
console.log('dialogo ultima:', JSON.stringify({ dialogText: s.dialogText }));
ok(/É a única lista/.test(s.dialogText), 'dialogo da ultima lista avisa que vai para a tela de entrar');
await clickJs('#dialog [data-act="ml-out-ok"]');
await page.waitForTimeout(1500);
s = await state();
await shot('15-volta-login');
console.log('apos sair da ultima:', JSON.stringify({ hasLogin: s.hasLogin, toast: s.toast }));
ok(s.hasLogin, 'sem listas, volta para a tela de entrada NTMax');
ok(/Você saiu da lista/.test(s.toast), 'toast original "Você saiu da lista. Entre com outra."');

fs.writeFileSync(path.join(OUT, 'console.log'), logs.join('\n'));
await browser.close();
server.close();
console.log(fails ? `\n${fails} FALHAS` : '\nTODOS OS PASSOS PASSARAM', OUT);
process.exit(fails ? 1 : 0);
