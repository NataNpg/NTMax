// E2E da LISTA GRANDE (sintetica, nada real) no emulador x86_64 SEM CAMERA (AVD NT_NoCam, porta 5560).
// Objetivo: medir o que acontece com uma lista M3U do tamanho da do usuario (~74 MB, ~290 mil itens)
// enviada pelo celular via QR, agora que o download/separacao e feito em streaming pela ponte nativa:
//  - tempo do download/parse nativo (ingest start -> ingest done), memoria do app em cada fase;
//  - tempo ate o app montar o catalogo (catalog built) e abrir a tela dele;
//  - se ha crash/OOM/ANR;
//  - o que acontece ao fechar e reabrir o app com a lista salva.
// A lista e GERADA na hora pelo servidor HTTP do PC (nao fica guardada no disco) e chega ao emulador
// por `adb reverse` em 127.0.0.1.
// Uso: node e2e-lista-grande.mjs
// Saida: 05-verification/emulator-lista-grande-output.txt e 05-verification/emulator-lista-grande-shots/
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/djnat/.9router/runtime/node_modules/playwright-core');
const CHROME = 'C:/Users/djnat/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const WWW = path.join(ROOT, '04-build/apktool/assets/www');
const APK = path.join(ROOT, '04-build/out/NTMax-0.7.3.apk');
const OUT = path.join(here, '../emulator-lista-grande-output.txt');
const SHOTS = path.resolve(here, '../emulator-lista-grande-shots');
fs.mkdirSync(SHOTS, { recursive: true });
fs.writeFileSync(OUT, '');

const SDK = 'C:/Users/djnat/AppData/Local/Android/Sdk';
const ADB = SDK + '/platform-tools/adb.exe';
const EMU = SDK + '/emulator/emulator.exe';
const SERIAL = 'emulator-5560';
const AVD = 'NT_NoCam';
const PKG = 'com.ntmax.tv';
const ACT = 'com.ntmax.tv/br.com.comboflix.tv.MainActivity';

// tamanho da lista sintetica (mesma ordem de grandeza da lista real: ~290 mil itens, ~74 MB)
const N_LIVE = 202366, N_MOV = 58000, N_SER = 3000, EPS_PER_SER = 10;
const TOTAL_ITEMS = N_LIVE + N_MOV + N_SER * EPS_PER_SER;

let fails = 0;
function ok(cond, label) {
  console.log((cond ? 'PASS ' : 'FAIL ') + label);
  fs.appendFileSync(OUT, (cond ? 'PASS ' : 'FAIL ') + label + '\n');
  if (!cond) fails++;
}
function info(line) {
  console.log(line);
  fs.appendFileSync(OUT, line + '\n');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function adb(args, opts = {}) {
  const r = spawnSync(ADB, ['-s', SERIAL, ...args], { encoding: opts.buffer ? 'buffer' : 'utf8', timeout: opts.timeout || 60000, maxBuffer: 128 * 1024 * 1024 });
  if (opts.buffer) return r;
  return { status: r.status, stdout: String(r.stdout || '').replace(/\r\n/g, '\n'), stderr: String(r.stderr || '').replace(/\r\n/g, '\n') };
}
const lg = (args, t = 60000) => adb(['logcat', ...args], { timeout: t }).stdout;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function req(port, method, urlPath, body, timeout = 15000) {
  return new Promise((resolve) => {
    const headers = {};
    let data = null;
    if (body != null) { data = Buffer.from(body, 'utf8'); headers['Content-Type'] = 'application/x-www-form-urlencoded'; headers['Content-Length'] = data.length; }
    const r = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers, timeout }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('timeout', () => { r.destroy(new Error('timeout')); });
    r.on('error', (e) => resolve({ status: 0, error: e.message, headers: {}, body: '' }));
    if (data) r.write(data);
    r.end();
  });
}

const maskUrl = (u) => { try { const x = new URL(u); return x.protocol + '//' + x.host + '/<token:' + (x.pathname.length - 1) + '>'; } catch (e) { return '<url invalida>'; } };

function pssKb() {
  const out = adb(['shell', 'dumpsys', 'meminfo', PKG], { timeout: 30000 }).stdout;
  const m = out.match(/TOTAL PSS:\s*(\d+)/) || out.match(/TOTAL\s+(\d+)/);
  return m ? Number(m[1]) : null;
}
const CRASH_RE = /FATAL EXCEPTION|OutOfMemoryError|ANR in com\.ntmax\.tv|lowmemorykiller: Kill|Kill 'com\.ntmax\.tv'|Process com\.ntmax\.tv .* has died/;
const KILL_RE = /lowmemorykiller|lmkd.*[Kk]ill|Kill '|Renderer process crashed|onRenderProcessGone|chromium.*(crash|died)|sandboxed_process.*(died|kill)|kill.*com\.ntmax\.tv/;
const mb = kb => (kb == null ? '?' : (kb / 1024).toFixed(0) + ' MB');

// gera a lista em pedacos (sem guardar 74 MB em memoria no PC)
function makeM3u(port) {
  const host = 'http://127.0.0.1:' + port;
  const pad = (n, w) => String(n).padStart(w, '0');
  let i = 0, kind = 0; // 0=live, 1=movies, 2=series
  let ser = 1, ep = 1;
  let buf = '#EXTM3U\n';
  let entries = 0;
  return {
    next(maxBytes) {
      while (buf.length < maxBytes) {
        if (kind === 0) {
          i++;
          buf += '#EXTINF:-1 tvg-id="canal' + i + '" tvg-name="Canal ' + i + '" tvg-logo="http://img.exemplo.com/logos/' + i + '.png" group-title="CANAIS | ESPORTES ' + (i % 40) + '",Canal ' + i + ' HD\n' + host + '/live/usuario_teste/senha_teste/' + i + '.ts\n';
          entries++;
          if (i >= N_LIVE) { kind = 1; i = 0; }
        } else if (kind === 1) {
          i++;
          buf += '#EXTINF:-1 tvg-id="filme' + i + '" tvg-name="Filme ' + i + '" tvg-logo="http://img.exemplo.com/capas/' + i + '.jpg" group-title="FILMES | ACAO ' + (i % 30) + '",Filme Teste ' + i + ' (' + (1990 + (i % 35)) + ')\n' + host + '/movie/usuario_teste/senha_teste/' + i + '.mp4\n';
          entries++;
          if (i >= N_MOV) { kind = 2; i = 0; }
        } else if (kind === 2) {
          if (ser > N_SER) { kind = 3; break; }
          const season = Math.floor((ep - 1) / 10) + 1, num = ((ep - 1) % 10) + 1;
          buf += '#EXTINF:-1 tvg-id="serie' + ser + '" tvg-logo="http://img.exemplo.com/series/' + ser + '.jpg" group-title="SERIES | DRAMA ' + (ser % 20) + '",Serie Teste ' + ser + ' S' + pad(season, 2) + 'E' + pad(num, 2) + '\n' + host + '/series/usuario_teste/senha_teste/' + ser + pad(ep, 2) + '.mkv\n';
          entries++;
          ep++;
          if (ep > EPS_PER_SER) { ep = 1; ser++; }
        } else break;
      }
      const out = buf; buf = '';
      return { out, entries, done: kind === 3 && buf.length === 0 };
    },
  };
}

let emu = null;
let srv = null;
try {
  info('== lista grande sintetica: ' + TOTAL_ITEMS + ' itens (' + N_LIVE + ' canais + ' + N_MOV + ' filmes + ' + (N_SER * EPS_PER_SER) + ' episodios de ' + N_SER + ' series) ==');
  info('inicio: ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + '  apk: ' + fs.statSync(APK).size + ' bytes  sha256: ' + crypto.createHash('sha256').update(fs.readFileSync(APK)).digest('hex'));

  info('== emulador ' + AVD + ' (x86_64, API 37, sem camera) na porta 5560 ==');
  const bootLog = fs.openSync(path.join(SHOTS, 'emulator-boot.log'), 'w');
  emu = spawn(EMU, ['-avd', AVD, '-port', '5560', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect'], { stdio: ['ignore', bootLog, bootLog], windowsHide: true });
  emu.on('error', e => info('emu spawn err ' + e.message));
  let booted = false;
  const t0 = Date.now();
  for (let i = 0; i < 300; i++) {
    await sleep(2000);
    if (adb(['shell', 'getprop', 'sys.boot_completed'], { timeout: 15000 }).stdout.trim() === '1') { booted = true; break; }
  }
  if (!booted) throw new Error('BOOT_TIMEOUT');
  info('boot_completed em ' + Math.round((Date.now() - t0) / 1000) + 's');
  adb(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']);
  adb(['shell', 'settings', 'put', 'system', 'user_rotation', '0']);
  adb(['shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1']);
  adb(['shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed']);
  adb(['shell', 'wm', 'dismiss-keyguard']);

  info('== instalacao ==');
  const inst = adb(['install', '-r', APK], { timeout: 240000 });
  info((inst.stdout + inst.stderr).trim());
  ok(/Success/.test(inst.stdout), 'APK instalado no emulador sem camera');
  adb(['shell', 'pm', 'clear', PKG]);
  adb(['shell', 'pm', 'grant', PKG, 'android.permission.CAMERA']);
  let emuIp = null;
  for (let i = 0; i < 60; i++) {
    const m = adb(['shell', 'ip', '-4', 'addr'], { timeout: 20000 }).stdout.match(/inet (?!127\.)(\d+\.\d+\.\d+\.\d+)/);
    if (m) { emuIp = m[1]; break; }
    await sleep(2000);
  }
  if (!emuIp) throw new Error('emulador sem rede');
  info('rede do emulador: ' + emuIp);

  adb(['logcat', '-c']);
  const st = adb(['shell', 'am', 'start', '-W', '-n', ACT], { timeout: 60000 });
  info(st.stdout.split('\n').filter(l => /Status|Activity|TotalTime|Error/.test(l)).map(l => l.trim()).join('\n'));
  let ready = false;
  for (let i = 0; i < 80; i++) {
    await sleep(1500);
    if (/tv: qr ready port=/.test(lg(['-d']))) { ready = true; break; }
  }
  ok(ready, 'modo TV sem camera ativou e mostrou o QR');
  if (!ready) throw new Error('modo TV nao ativou');
  await sleep(1500);
  const shot1 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '01-login-qr.png'), shot1);

  const decodeQr = async (buf) => {
    const br = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const pg = await br.newPage();
      await pg.setContent('<canvas id="c"></canvas>');
      await pg.addScriptTag({ path: path.join(WWW, 'js/vendor/jsQR.js') });
      // o screencap do emulador sem janela pode sair girado: tenta o print cru e girado em 90/180/270
      return await pg.evaluate(async (b64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const c = document.getElementById('c');
        const tryRot = (rot) => {
          const swap = rot % 180 !== 0;
          c.width = swap ? img.naturalHeight : img.naturalWidth;
          c.height = swap ? img.naturalWidth : img.naturalHeight;
          const g = c.getContext('2d');
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, c.width, c.height);
          g.translate(c.width / 2, c.height / 2);
          g.rotate(rot * Math.PI / 180);
          g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
          g.setTransform(1, 0, 0, 1, 0, 0);
          const d = g.getImageData(0, 0, c.width, c.height);
          const code = window.jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
          return code ? { w: c.width, h: c.height, rot, text: code.data } : null;
        };
        for (const rot of [0, 90, 270, 180]) {
          const r = tryRot(rot);
          if (r) return r;
        }
        return { w: img.naturalWidth, h: img.naturalHeight, rot: 0, text: null };
      }, buf.toString('base64'));
    } finally { await br.close(); }
  };
  const dumpUi = () => {
    // o arquivo no /sdcard sobrevive entre execucoes: apaga antes para nunca ler um dump velho
    adb(['shell', 'rm', '-f', '/sdcard/ui.xml']);
    const d = adb(['shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], { timeout: 40000 });
    if (d.status !== 0 || !/dumped to/i.test(d.stdout + d.stderr)) return '';
    const xml = adb(['exec-out', 'cat', '/sdcard/ui.xml']).stdout;
    return /<hierarchy/.test(xml) ? xml : '';
  };
  const readyCount = () => {
    const nt = lg(['-d']).split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
    return (nt.match(/tv: qr ready port=/g) || []).length;
  };
  let qrText = null;
  for (let attempt = 1; attempt <= 6 && !qrText; attempt++) {
    let shot = shot1;
    if (attempt > 1) { shot = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout; await sleep(2000); }
    const dec = await decodeQr(shot);
    if (dec.text) { qrText = dec.text; info('QR decodificado (jsQR, tentativa ' + attempt + ')'); break; }
    // o dump do uiautomator pode fazer o WebView recarregar (porta/token novos): so aceita se nada recarregou
    const rc0 = readyCount();
    const uiUrl = dumpUi().match(/http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/[0-9a-f]{32}/);
    if (uiUrl && readyCount() === rc0) { qrText = uiUrl[0]; info('QR lido pelo uiautomator (tentativa ' + attempt + ')'); break; }
    if (uiUrl) info('a pagina recarregou durante o dump; a URL lida ficou velha, lendo o QR de novo');
    await sleep(2500);
  }
  ok(!!qrText && /^http:\/\/10\.0\.2\.\d+:\d+\/[0-9a-f]{32}$/.test(qrText), 'QR da TV decodifica para a URL da ponte local');
  if (!qrText) throw new Error('QR nao decodificado');
  const u = new URL(qrText);
  const token = u.pathname.slice(1);
  const port = Number(u.port);
  const localPort = await getFreePort();
  adb(['forward', 'tcp:' + localPort, 'tcp:' + port]);
  info('bridge local: porta ' + port + ' encaminhada para ' + localPort);

  // servidor da lista sintetica (gerada em streaming)
  // cada GET tem o proprio gerador e os proprios contadores (dois downloads simultaneos nao se misturam)
  let genDone = false, genEntries = 0, genBytes = 0, genSec = 0, srvGets = 0;
  srv = http.createServer((rq, rs) => {
    if (!rq.url.startsWith('/grande.m3u')) { rs.writeHead(404); rs.end('404'); return; }
    srvGets++;
    const myId = srvGets;
    const myGen = makeM3u(srv.address().port);
    let myEntries = 0, myBytes = 0, myDone = false;
    const tReq = Date.now();
    info('srv: GET #' + myId + ' /grande.m3u de ' + (rq.socket.remoteAddress || '?') + ' (gerando em streaming)');
    rs.writeHead(200, { 'content-type': 'audio/x-mpegurl; charset=utf-8', 'cache-control': 'no-store' });
    const pump = () => {
      if (myDone) return;
      let okWrite = true;
      while (okWrite && !myDone) {
        const chunk = myGen.next(65536);
        myEntries = chunk.entries; myBytes += Buffer.byteLength(chunk.out);
        okWrite = rs.write(chunk.out);
        if (chunk.done) myDone = true;
      }
      if (myDone) {
        rs.end();
        const sec = Math.max(1, Math.round((Date.now() - tReq) / 1000));
        info('srv: GET #' + myId + ' enviada (' + myEntries + ' itens, ' + (myBytes / 1048576).toFixed(1) + ' MB em ' + sec + 's)');
        if (myEntries >= TOTAL_ITEMS && !genDone) { genDone = true; genEntries = myEntries; genBytes = myBytes; genSec = sec; }
        return;
      }
      if (!okWrite) rs.once('drain', pump);
    };
    pump();
    rq.on('close', () => { if (!myDone) { myDone = true; info('srv: GET #' + myId + ' conexao fechada antes do fim (' + myEntries + ' itens, ' + (myBytes / 1048576).toFixed(1) + ' MB)'); } });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const hostPort = srv.address().port;
  const rev = adb(['reverse', 'tcp:' + hostPort, 'tcp:' + hostPort]);
  if (rev.status !== 0) throw new Error('adb reverse falhou: ' + rev.stdout + rev.stderr);
  const LINK = 'http://127.0.0.1:' + hostPort + '/grande.m3u';
  info('link sintetico: ' + LINK);

  const pssBefore = pssKb();
  info('memoria do app antes do envio: ' + mb(pssBefore));
  const tPost = Date.now();
  const rp = await req(localPort, 'POST', '/' + token, 'link=' + encodeURIComponent(LINK));
  ok(rp.status === 200 && /Link enviado!/.test(rp.body), 'POST do link grande na pagina do celular responde 200 "Link enviado!"');
  info('POST enviado; aguardando...');

  const seen = {};
  let finalLine = '', catalogLine = '', crash = '', appScreen = false, shotDuring = false;
  const timeline = [];
  for (let i = 0; i < 150; i++) {
    await sleep(2000);
    const l = lg(['-d']);
    if (!seen.start && /ingest start kind=m3u/.test(l)) { seen.start = true; timeline.push('ingest start +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's'); info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's ingest start'); }
    if (!shotDuring && seen.start && !seen.done) {
      const sec = (Date.now() - tPost) / 1000;
      if (sec > 8) {
        shotDuring = true;
        const ss = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
        fs.writeFileSync(path.join(SHOTS, '02-durante-download.png'), ss);
        info('  +' + sec.toFixed(1) + 's memoria durante o download: ' + mb(pssKb()) + '  (screenshot 02-durante-download.png)');
      }
    }
    const md = l.match(/ingest done kind=m3u id=\S+ items=(\d+) channels=(\d+) movies=(\d+) series=(\d+) bytes=(\d+) ms=(\d+)/);
    if (md && !seen.done) {
      seen.done = true;
      seen.items = +md[1]; seen.channels = +md[2]; seen.movies = +md[3]; seen.series = +md[4]; seen.bytes = +md[5]; seen.ms = +md[6];
      timeline.push('ingest done +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's (ms=' + seen.ms + ')');
      info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's ingest done items=' + seen.items + ' channels=' + seen.channels + ' movies=' + seen.movies + ' series=' + seen.series + ' bytes=' + seen.bytes + ' ms=' + seen.ms);
      info('  memoria logo depois do ingest done: ' + mb(pssKb()));
    }
    const cf = l.match(/ingest fail kind=m3u id=\S+ msg=(.+)/);
    if (cf && !seen.fail) { seen.fail = true; info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's ingest FAIL: ' + cf[1]); }
    if (CRASH_RE.test(l)) { crash = l.split('\n').filter(x => CRASH_RE.test(x)).slice(0, 6).join(' | '); }
    if (!seen.killInfo) {
      const kl = l.split('\n').filter(x => KILL_RE.test(x) && !/lmkd data connection|Properties reinit|lmkd.*init|lowmemorykiller: (Wakeup counter|Using psi|lmkd updated)/i.test(x));
      if (kl.length) { seen.killInfo = true; info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's kill/renderer: ' + kl.slice(0, 6).join(' | ').slice(0, 700)); }
    }
    if (!seen.catalog) {
      const cm = l.match(/catalog built channels=(\d+) movies=(\d+) series=(\d+)/);
      if (cm) {
        seen.catalog = true; catalogLine = cm[0];
        timeline.push('catalog built +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's');
        info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's ' + cm[0] + '  memoria: ' + mb(pssKb()));
      }
    }
    if (seen.catalog && !appScreen && i % 3 === 0) {
      const xml = dumpUi();
      if (/Crie o seu perfil|Adicionar|Escolha um nome/.test(xml) && !/Buscando e lendo a lista/.test(xml)) {
        appScreen = true;
        timeline.push('tela do app +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's');
        info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's tela do app apareceu (Crie o seu perfil)');
      }
    }
    if (crash) { info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's CRASH/OOM/ANR: ' + crash); break; }
    if (seen.done && seen.catalog && appScreen) break;
    if (seen.fail) break;
    if (i === 20 && !seen.done) info('  +' + ((Date.now() - tPost) / 1000).toFixed(1) + 's ainda rodando... memoria: ' + mb(pssKb()));
  }
  await sleep(2000);
  const shot3 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '03-depois.png'), shot3);
  const all = lg(['-d']);
  const nt = all.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  info('== linhas [NTMax] relevantes ==');
  info(nt.split('\n').filter(l => /ingest |fetch |list added|list ready|list ready|catalog built|catalog read|catalog line|catalog read err|store |storage full|tv: /i.test(l)).slice(-30).join('\n'));
  const crashBuf = lg(['-d', '-b', 'crash']);
  const pid = adb(['shell', 'pidof', PKG]).stdout.trim();
  const top = adb(['shell', 'dumpsys', 'activity', 'activities']).stdout.split('\n').filter(l => /mResumedActivity|topResumedActivity/.test(l)).map(l => l.trim()).slice(0, 1).join(' | ');
  info('timeline: ' + timeline.join(' ; '));
  info('pid: ' + pid + '  top: ' + top);
  info('crash buffer: ' + (crashBuf.trim() ? crashBuf.trim().split('\n').slice(0, 10).join(' | ') : '(vazio)'));
  info('memoria final (com app na tela): ' + mb(pssKb()));

  ok(seen.start === true, 'ponte nativa comecou o download (ingest start kind=m3u)');
  ok(srvGets === 1, 'um unico download no servidor, sem job duplicado (GETs=' + srvGets + ')');
  ok(genDone === true && genEntries === TOTAL_ITEMS, 'servidor entregou a lista inteira (' + genEntries + ' de ' + TOTAL_ITEMS + ' itens, ' + (genBytes / 1048576).toFixed(1) + ' MB em ' + genSec + 's)');
  ok(seen.done === true && seen.items === TOTAL_ITEMS, 'ingest done com a lista completa: items=' + (seen.items || '?') + ' (esperado ' + TOTAL_ITEMS + ')');
  ok(seen.channels === N_LIVE && seen.movies === N_MOV && seen.series === N_SER, 'contagens: channels=' + (seen.channels || '?') + ' movies=' + (seen.movies || '?') + ' series=' + (seen.series || '?') + ' (esperado ' + N_LIVE + '/' + N_MOV + '/' + N_SER + ')');
  // o watchdog e de 75s SEM progresso; o tempo total depende da velocidade do servidor/emulador,
  // entao o criterio justo e: terminou logo depois que o servidor enviou o ultimo byte.
  ok(seen.done && genSec > 0 && seen.ms <= genSec * 1000 + 20000, 'download+separacao nativo terminou em ' + (seen.ms != null ? (seen.ms / 1000).toFixed(1) + 's' : '?') + ' (servidor levou ' + genSec + 's para enviar; limite: envio + 20s)');
  ok(seen.done && !/ingest watchdog/.test(nt), 'sem disparo do watchdog de 75s sem progresso');
  ok(seen.catalog === true && catalogLine === ('catalog built channels=' + N_LIVE + ' movies=' + N_MOV + ' series=' + N_SER), 'catalogo montado no WebView: ' + (catalogLine || 'nao aconteceu'));
  ok(appScreen === true, 'tela do app abriu com a lista salva (Crie o seu perfil)');
  ok(!crash && !!pid && !/com\.ntmax\.tv/.test(crashBuf), 'sem crash/OOM/ANR do NTMax' + (crash ? ' (' + crash + ')' : ''));
  ok(!nt.includes(token), 'log do app nao expoe o token');

  // ---------- reabrir o app com a lista salva ----------
  info('== reabrir o app (force-stop + am start) com a lista salva ==');
  adb(['shell', 'am', 'force-stop', PKG]);
  await sleep(2000);
  adb(['logcat', '-c']);
  const tR = Date.now();
  const stR = adb(['shell', 'am', 'start', '-W', '-n', ACT], { timeout: 60000 });
  info(stR.stdout.split('\n').filter(l => /Status|Activity|TotalTime|Error/.test(l)).map(l => l.trim()).join('\n'));
  let reCatalog = '', reCrash = '', reScreen = false, reTvQr = false;
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    const l = lg(['-d']);
    if (!reCatalog) { const cm = l.match(/catalog built channels=(\d+) movies=(\d+) series=(\d+)/); if (cm) { reCatalog = cm[0]; info('  +' + ((Date.now() - tR) / 1000).toFixed(1) + 's ' + reCatalog + '  memoria: ' + mb(pssKb())); } }
    if (/tv: qr ready port=/.test(l)) reTvQr = true;
    if (CRASH_RE.test(l)) { reCrash = l.split('\n').filter(x => CRASH_RE.test(x)).slice(0, 4).join(' | '); break; }
    if (i === 1 || i % 3 === 0) {
      const xml = dumpUi();
      if (/Crie o seu perfil|Adicionar|Escolha um nome/.test(xml) && !/Buscando e lendo a lista|Entrar|Enviar lista/.test(xml)) reScreen = true;
      if (reScreen && reCatalog) break;
    }
  }
  const shot4 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '04-reaberto.png'), shot4);
  const allR = lg(['-d']);
  const ntR = allR.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  info('linhas [NTMax] apos reabrir: ' + ntR.split('\n').slice(-14).join('\n'));
  const pidR = adb(['shell', 'pidof', PKG]).stdout.trim();
  info('reaberto: pid=' + pidR + '  tvQr=' + reTvQr + '  tela do app=' + reScreen + '  catalog=' + (reCatalog || 'nao') + '  +' + ((Date.now() - tR) / 1000).toFixed(1) + 's  memoria=' + mb(pssKb()));
  ok(!reTvQr, 'ao reabrir com a lista salva nao voltou para a tela de QR/login');
  ok(reScreen === true, 'ao reabrir caiu direto na tela do app com a lista salva');
  ok(!!reCatalog && reCatalog === ('catalog built channels=' + N_LIVE + ' movies=' + N_MOV + ' series=' + N_SER), 'ao reabrir montou o catalogo completo de novo (' + (reCatalog || 'nao') + ')');
  ok(!reCrash && !!pidR && !/com\.ntmax\.tv/.test(lg(['-d', '-b', 'crash'])), 'sem crash/OOM/ANR ao reabrir' + (reCrash ? ' (' + reCrash + ')' : ''));
} catch (e) {
  info('ERRO: ' + (e && e.stack || e));
  fails++;
} finally {
  try { if (srv) srv.close(); } catch (e) {}
  try { if (emu) { adb(['emu', 'kill'], { timeout: 20000 }); await sleep(3000); if (!emu.killed) emu.kill(); } } catch (e) {}
  info(fails === 0 ? '\nTODOS OS PASSOS PASSARAM' : '\nFALHAS: ' + fails);
  process.exitCode = fails === 0 ? 0 : 1;
}
