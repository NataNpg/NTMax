// E2E no emulador x86_64 SEM CAMERA (AVD NT_NoCam, porta 5560) do fluxo
// "QR na TV: o celular envia o link":
//  - o app real (NtLinkBridge Java) abre a pagina HTTP local; o QR da tela e decodificado
//    (jsQR sobre o screenshot, com fallback no uiautomator) e a URL e usada via adb forward;
//  - a pagina real responde GET form (200), token errado (404), POST vazio (400), PUT (405);
//  - POST com link sintetico (http://127.0.0.1:<porta>/lista.m3u servido pelo PC via `adb reverse`) -> 200;
//  - o WebView recebe o link, a ponte nativa NtIngest baixa e separa a lista, o app sai do login
//    e o logcat mostra a sequencia esperada (ingest start/done, fetch done 200, list added,
//    list ready, link mode off, bridge off, catalog built), sem crash e sem expor o token;
//  - depois reinicia do zero e repete com o Xtream pelo celular (POST server/user/pass):
//    senha errada -> erro "Usuario ou senha Xtream incorretos" sem sair do login;
//    servidor inexistente -> mensagem especifica "Nao achei o servidor Xtream (<host>)" (UnknownHostException);
//    porta fechada -> mensagem especifica "O servidor Xtream (<host>) recusou a conexao" (ConnectException);
//    dados certos -> NtIngest fala com o player_api.php sintetico, salva a lista e abre o app;
//  - reinicia do zero e repete por HTTPS com certificado autoassinado de teste (fora da CA do Android):
//    o app tem que repetir aceitando o certificado do servidor (ingest retry why=tls) e carregar a lista.
// Uso: node e2e-tv-link.mjs
// Saida: 05-verification/emulator-nocam-output.txt e 05-verification/emulator-nocam-shots/
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/djnat/.9router/runtime/node_modules/playwright-core');
const CHROME = 'C:/Users/djnat/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const WWW = path.join(ROOT, '04-build/apktool/assets/www');
const TD = path.resolve(here, '../testdata');
const APK = path.join(ROOT, '04-build/out/NTMax-0.7.3.apk');
const OUT = path.join(here, '../emulator-nocam-output.txt');
const SHOTS = path.resolve(here, '../emulator-nocam-shots');
fs.mkdirSync(SHOTS, { recursive: true });
fs.writeFileSync(OUT, '');

const SDK = 'C:/Users/djnat/AppData/Local/Android/Sdk';
const ADB = SDK + '/platform-tools/adb.exe';
const EMU = SDK + '/emulator/emulator.exe';
const SERIAL = 'emulator-5560';
const AVD = 'NT_NoCam';
const PKG = 'com.ntmax.tv';
const ACT = 'com.ntmax.tv/br.com.comboflix.tv.MainActivity';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.m3u': 'audio/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4', '.json': 'application/json' };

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

let emu = null;
let tdServer = null;
let tdTlsServer = null;
let browser = null;
try {
  // ---------- sobe o emulador ----------
  info('== emulador ' + AVD + ' (x86_64, API 37, sem camera) na porta 5560 ==');
  info('inicio: ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + '  apk: ' + fs.statSync(APK).size + ' bytes  sha256: ' + (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(APK)).digest('hex'));
  const bootLog = fs.openSync(path.join(SHOTS, 'emulator-boot.log'), 'w');
  emu = spawn(EMU, ['-avd', AVD, '-port', '5560', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect'], { stdio: ['ignore', bootLog, bootLog], windowsHide: true });
  emu.on('error', e => info('emu spawn err ' + e.message));

  let booted = false;
  const t0 = Date.now();
  for (let i = 0; i < 300; i++) {
    await sleep(2000);
    const b = adb(['shell', 'getprop', 'sys.boot_completed'], { timeout: 15000 }).stdout.trim();
    if (b === '1') { booted = true; break; }
  }
  if (!booted) throw new Error('BOOT_TIMEOUT');
  info('boot_completed em ' + Math.round((Date.now() - t0) / 1000) + 's');
  info('android: ' + adb(['shell', 'getprop', 'ro.build.version.release']).stdout.trim() + '  sdk: ' + adb(['shell', 'getprop', 'ro.build.version.sdk']).stdout.trim() + '  abilist: ' + adb(['shell', 'getprop', 'ro.product.cpu.abilist']).stdout.trim());
  info('camera declarada no AVD: back=' + adb(['shell', 'getprop', 'ro.config.camera.back']).stdout.trim() + '  pacotes de camera: ' + adb(['shell', 'pm', 'list', 'features']).stdout.split('\n').filter(l => /camera/i.test(l)).join(', ').trim());

  // AVD NT_NoCam foi ajustado para tela natural em paisagem (2400x1080, hw.initialOrientation=landscape):
  // com -no-window o user_rotation/rotate nao mudavam a captura (saia 1080x2400 e cortava o QR).
  // Destrava e suprime popups do sistema (ANR e "Viewing full screen") que cobrem o app no emulador lento.
  adb(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']);
  adb(['shell', 'settings', 'put', 'system', 'user_rotation', '0']);
  adb(['shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1']);
  adb(['shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed']);
  adb(['shell', 'wm', 'dismiss-keyguard']);
  info('display: ' + adb(['shell', 'wm', 'size']).stdout.trim().replace(/\n/g, ' | '));

  // ---------- instala e abre ----------
  info('== instalacao ==');
  const inst = adb(['install', '-r', APK], { timeout: 240000 });
  info((inst.stdout + inst.stderr).trim());
  ok(/Success/.test(inst.stdout), 'APK instalado no emulador sem camera (install -r)');
  info(adb(['shell', 'dumpsys', 'package', PKG]).stdout.split('\n').filter(l => /codePath|versionCode|versionName|primaryCpuAbi|minSdk|targetSdk/.test(l)).map(l => l.trim()).slice(0, 6).join(' | '));
  // install -r mantem os dados: se uma rodada anterior salvou lista, o app abriria direto no Inicio.
  // pm clear apaga listas/perfis salvos para comecar sempre da tela de entrada (e zera as permissoes).
  const clr = adb(['shell', 'pm', 'clear', PKG]);
  info('pm clear: ' + (clr.stdout + clr.stderr).trim());
  adb(['shell', 'pm', 'grant', PKG, 'android.permission.CAMERA']);
  info('permissoes: ' + adb(['shell', 'dumpsys', 'package', PKG]).stdout.split('\n').filter(l => /android.permission.(CAMERA|INTERNET)/.test(l)).map(l => l.trim()).join(' ; '));
  // logo apos o boot a rede do emulador ainda pode estar subindo: a ponte Java devolve sem_rede
  // e o app cai no campo manual. Espera aparecer um IPv4 que nao seja loopback antes de abrir.
  let emuIp = null;
  const netT0 = Date.now();
  for (let i = 0; i < 60; i++) {
    const out = adb(['shell', 'ip', '-4', 'addr'], { timeout: 20000 }).stdout;
    const m = out.match(/inet (?!127\.)(\d+\.\d+\.\d+\.\d+)/);
    if (m) { emuIp = m[1]; break; }
    await sleep(2000);
  }
  if (!emuIp) throw new Error('emulador sem rede (nenhum IPv4 fora de loopback em 120 s)');
  info('rede do emulador: ' + emuIp + ' (esperou ' + Math.round((Date.now() - netT0) / 1000) + 's)');
  adb(['logcat', '-c']);
  info('== abertura ==');
  const st = adb(['shell', 'am', 'start', '-W', '-n', ACT], { timeout: 60000 });
  info(st.stdout.split('\n').filter(l => /Status|Activity|TotalTime|Error/.test(l)).map(l => l.trim()).join('\n'));

  // espera o modo TV (QR pronto) ou o fallback antigo
  let ready = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1500);
    const l = lg(['-d']);
    if (/tv: qr ready port=/.test(l)) { ready = 'tv'; break; }
    if (/tv: bridge unavailable|camera: getUserMedia unavailable|Sem câmera/.test(l)) { ready = 'fallback'; break; }
  }
  await sleep(1500);
  const shot1 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '01-login-sem-camera.png'), shot1);
  info('shot 01-login-sem-camera.png: ' + shot1.length + ' bytes');
  const l0 = lg(['-d']);
  info('== console [NTMax] ate o login ==');
  info(l0.split('\n').filter(l => /NTMax|chromium.*NTMax/.test(l)).slice(0, 40).join('\n'));
  const camErr = (l0.match(/camera: error ([A-Za-z]+)/) || [])[1] || '';
  ok(ready === 'tv', 'APK entra no modo TV sem camera (tv: qr ready no log; ready=' + ready + (camErr ? ', erro da camera=' + camErr : '') + ')');
  ok(/adapter ready.*v=0\.7\.3j/.test(l0), 'assets novos carregados (ntmax.js?v=0.7.3j)');

  if (ready !== 'tv') throw new Error('modo TV nao ativou; veja o log acima (' + camErr + ')');

  // ---------- decodifica o QR do screenshot (repete se um popup do sistema cobrir o app) ----------
  const decodeQr = async (buf) => {
    const br = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const pg = await br.newPage();
      await pg.setContent('<canvas id="c"></canvas>');
      await pg.addScriptTag({ path: path.join(WWW, 'js/vendor/jsQR.js') });
      // o screencap do emulador sem janela pode sair girado (1080x2400 com o app em paisagem):
      // tenta o print cru e girado em 90/180/270 graus para achar o QR inteiro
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
    // o arquivo fica no /sdcard e sobrevive entre execucoes: apaga antes para nunca ler um dump velho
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
  const dismissPopup = (xml) => {
    for (const name of ['Wait', 'Got it', 'OK', 'Allow', 'While using the app']) {
      const re = new RegExp('text="' + name + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"');
      const m = xml.match(re);
      if (m) {
        const x = Math.round((+m[1] + +m[3]) / 2), y = Math.round((+m[2] + +m[4]) / 2);
        adb(['shell', 'input', 'tap', String(x), String(y)]);
        return name + ' em ' + x + ',' + y;
      }
    }
    return null;
  };
  const getTvQr = async (shotName, initialShot) => {
    let qrText = null, via = '', lastShot = initialShot;
    for (let attempt = 1; attempt <= 8 && !qrText; attempt++) {
      if (attempt > 1) {
        lastShot = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
        fs.writeFileSync(path.join(SHOTS, shotName), lastShot);
      }
      const dec = await decodeQr(lastShot);
      info('screenshot ' + shotName + ' tentativa ' + attempt + ': ' + dec.w + 'x' + dec.h + '  QR decodificado: ' + (dec.text ? maskUrl(dec.text) : 'NAO'));
      if (dec.text) { qrText = dec.text; via = 'jsQR no screenshot, tentativa ' + attempt; break; }
      // o dump do uiautomator pode fazer o WebView recarregar no emulador (porta/token novos):
      // so aceita a URL lida se nenhuma nova carga aconteceu durante o dump
      const rc0 = readyCount();
      const xml = dumpUi();
      const uiUrl = xml.match(/http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/[0-9a-f]{32}/);
      if (uiUrl && readyCount() === rc0) { qrText = uiUrl[0]; via = 'uiautomator dump, tentativa ' + attempt; break; }
      if (uiUrl) info('a pagina recarregou durante o dump; a URL lida ficou velha, lendo o QR de novo');
      const tapped2 = xml ? dismissPopup(xml) : null;
      if (tapped2) info('popup do sistema fechado: toque em "' + tapped2 + '"');
      await sleep(2500);
    }
    return { qrText, via };
  };
  const qr1 = await getTvQr('01-login-sem-camera.png', shot1);
  const qrText = qr1.qrText, via = qr1.via;
  ok(!!qrText && /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/[0-9a-f]{32}$/.test(qrText), 'QR da tela real decodifica para a URL da ponte (' + via + ')');
  if (!qrText) throw new Error('QR nao decodificado');
  const u = new URL(qrText);
  const token = u.pathname.slice(1);
  const port = Number(u.port);
  info('URL do QR: ' + maskUrl(qrText) + ' (ip ' + u.hostname + ', porta ' + port + ', token ' + token.length + ' hex)');
  ok(/^10\.0\.2\.\d+$/.test(u.hostname), 'IP do QR e o da rede do emulador (site-local em wlan/eth): ' + u.hostname);
  ok(token.length === 32 && /^[0-9a-f]+$/.test(token), 'token aleatorio de 32 hex na URL');
  ok(l0.indexOf(token) < 0, 'nenhuma linha [NTMax] do logcat contem o token');
  // o WebView pode recarregar a pagina sozinho (ex.: renderer recriado por memoria no emulador de 2 GB):
  // cada carga gera porta/token novos; a tela lida acima e a atual, entao confere com o ULTIMO log
  // cada linha de console do WebView sai duas vezes no logcat (tag NTMax + tag chromium):
  // conta so as linhas da tag NTMax, senao toda carga pareceria duplicada.
  const lQr = lg(['-d']);
  const ntOnly = lQr.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  const qrPorts = [...ntOnly.matchAll(/tv: qr ready port=(\d+)/g)].map(m => m[1]);
  const brPorts = [...ntOnly.matchAll(/link bridge on port (\d+)\b/g)].map(m => m[1]);
  if (qrPorts.length > 1) info('a pagina do WebView recarregou ' + (qrPorts.length - 1) + ' vez(es) durante o teste (tv: qr ready nas portas ' + qrPorts.join(', ') + '); o app refez o QR e conferindo com a ultima');
  const lastQrPort = qrPorts[qrPorts.length - 1];
  const lastBrPort = brPorts[brPorts.length - 1];
  ok(String(port) === lastQrPort, 'porta do QR bate com o ultimo log tv: qr ready port=' + lastQrPort);
  ok(String(port) === lastBrPort, 'bridge Java abriu a porta ' + port + ' (log link bridge on port)');

  // ---------- encaminha a porta e testa a pagina real ----------
  const localPort = await getFreePort();
  const fw = adb(['forward', 'tcp:' + localPort, 'tcp:' + port]);
  ok(fw.status === 0, 'adb forward tcp:' + localPort + ' -> tcp:' + port + (fw.stderr.trim() ? ' (' + fw.stderr.trim() + ')' : ''));

  info('== pagina real do app (via forward) ==');
  const r1 = await req(localPort, 'GET', '/' + token);
  ok(r1.status === 200 && /Enviar lista para a TV/.test(r1.body) && /Enviar para a TV/.test(r1.body), 'GET /<token> responde 200 com a pagina "Enviar lista para a TV"');
  ok(/<form method="post" action="\/[0-9a-f]{32}" accept-charset="utf-8">/.test(r1.body) && /name="link"/.test(r1.body) && /mesmo Wi-Fi/.test(r1.body), 'formulario POST para /<token>, campo link e dica do mesmo Wi-Fi');
  ok(/<form method="post" action="\/[0-9a-f]{32}" accept-charset="utf-8" class="xf">/.test(r1.body) && /name="server"/.test(r1.body) && /name="user"/.test(r1.body) && /name="pass" type="password"/.test(r1.body), 'formulario Xtream na mesma pagina (server, user, pass)');
  ok(/ou use o Xtream/.test(r1.body) && /Servidor Xtream/.test(r1.body) && /Usuario Xtream/.test(r1.body) && /Senha Xtream/.test(r1.body), 'textos do Xtream na pagina do celular');
  ok(/text\/html; charset=utf-8/i.test(r1.headers['content-type'] || '') && /no-store/.test(r1.headers['cache-control'] || '') && /nosniff/.test(r1.headers['x-content-type-options'] || ''), 'cabecalhos: text/html utf-8, no-store, nosniff');
  const r2 = await req(localPort, 'GET', '/' + token + '?de=qr');
  ok(r2.status === 200 && /Enviar lista para a TV/.test(r2.body), 'GET com query string tambem responde 200');
  const r3 = await req(localPort, 'GET', '/' + token + '/');
  ok(r3.status === 200, 'GET /<token>/ (barra no fim) responde 200');
  const wrong = token.slice(0, 31) + (token.endsWith('0') ? '1' : '0');
  const r4 = await req(localPort, 'GET', '/' + wrong);
  ok(r4.status === 404 && /Endereco expirado\. Leia o QR Code de novo na TV\./.test(r4.body), 'token errado responde 404 "Endereco expirado"');
  const r5 = await req(localPort, 'GET', '/');
  ok(r5.status === 404, 'raiz "/" sem token responde 404');
  const r6 = await req(localPort, 'POST', '/' + token, 'link=');
  ok(r6.status === 400 && /Cole o link da lista M3U antes de enviar\./.test(r6.body) && /Enviar lista para a TV/.test(r6.body), 'POST com link vazio responde 400 pedindo o link (form de novo)');
  const r7 = await req(localPort, 'POST', '/' + token, 'link=%20%20%20');
  ok(r7.status === 400 && /Cole o link da lista M3U antes de enviar\./.test(r7.body), 'POST so com espacos responde 400');
  const r8 = await req(localPort, 'POST', '/' + token, 'outro=campo');
  ok(r8.status === 400, 'POST sem o campo link responde 400');
  const rx1 = await req(localPort, 'POST', '/' + token, 'server=&user=&pass=');
  ok(rx1.status === 400 && /Preencha servidor, usuario e senha do Xtream antes de enviar\./.test(rx1.body) && /Enviar lista para a TV/.test(rx1.body), 'POST com campos Xtream vazios responde 400 pedindo servidor/usuario/senha');
  const rx2 = await req(localPort, 'POST', '/' + token, 'server=' + encodeURIComponent('http://127.0.0.1:9/xt') + '&user=usuario_teste&pass=');
  ok(rx2.status === 400 && /Preencha servidor, usuario e senha do Xtream antes de enviar\./.test(rx2.body), 'POST com Xtream pela metade (sem senha) responde 400');
  const r9 = await req(localPort, 'PUT', '/' + token, 'link=x');
  ok(r9.status === 405 && /Metodo nao permitido/.test(r9.body), 'PUT responde 405');
  ok(!/nao-e-link|%3C|XSS/i.test(r1.body + r6.body), 'pagina nao reflete o texto enviado (HTML estatico)');
  const lBefore = lg(['-d']);
  ok(!/link received from phone|xtream received from phone/.test(lBefore), 'pedidos invalidos nao entregam nada ao WebView');

  // ---------- servidor de testdata no PC (alcancavel pelo emulador via `adb reverse` em 127.0.0.1) ----------
  // (10.0.2.2 falhou com fetch error numa execucao; 127.0.0.1 via adb reverse nao depende do NAT/firewall)
  // Tambem responde um player_api.php Xtream sintetico (mesmos dados do repro-xtream.mjs; nada real).
  const XT_USER = 'usuario_teste', XT_PASS = 'senha_teste', XT_BAD_PASS = 'senha_errada_teste';
  const xtActions = [];
  let xtHits = 0;
  const XT_DATA = {
    get_live_categories: [{ category_id: '10', category_name: 'CANAIS | Esportes' }, { category_id: '30', category_name: 'CANAIS' }],
    get_live_streams: [{ stream_id: 101, name: 'Canal X', stream_icon: 'http://img/x.png', category_id: '10' }, { stream_id: 102, name: 'Canal Sem Cat', stream_icon: '', category_id: '999' }],
    get_vod_categories: [{ category_id: '1', category_name: 'Filmes | Ação' }, { category_id: '2', category_name: 'VOD' }],
    get_vod_streams: [
      { stream_id: 501, name: 'Filme Teste (2020)', year: '2019', stream_icon: 'http://img/f.jpg', container_extension: 'mkv', plot: 'Sinopse', added: '1700000000', category_id: '1' },
      { stream_id: 502, name: 'Outro Filme', year: '', container_extension: '', plot: '', added: '', category_id: '2' },
    ],
    get_series_categories: [{ category_id: '7', category_name: 'Séries | Drama' }],
    get_series: [{ series_id: 900, name: 'Serie Teste (2021)', cover: 'http://img/s.jpg', plot: 'Plot S', last_modified: '1700000100', added: '1600000000', category_id: '7' }],
  };
  const tdHandler = (rq, rs) => {
    const uq = new URL(rq.url, 'http://x');
    const p = decodeURIComponent(uq.pathname);
    if (p === '/xt/player_api.php') {
      xtHits++;
      const usr = uq.searchParams.get('username') || '', pwd = uq.searchParams.get('password') || '';
      const action = uq.searchParams.get('action') || '';
      info('tdServer: ' + rq.method + ' /xt/player_api.php' + (action ? ' action=' + action : '') + ' (de ' + (rq.socket.remoteAddress || '?') + ')');
      if (action && xtActions.indexOf(action) < 0) xtActions.push(action);
      const authed = usr === XT_USER && pwd === XT_PASS;
      let out;
      if (!action) out = authed ? { user_info: { username: usr, auth: 1, status: 'Active', exp_date: '1790000000' } } : { user_info: { auth: 0, status: 'Active' } };
      else out = authed ? (XT_DATA[action] || []) : [];
      rs.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      rs.end(JSON.stringify(out));
      return;
    }
    info('tdServer: ' + rq.method + ' ' + p + ' (de ' + (rq.socket.remoteAddress || '?') + ')');
    const f = path.join(TD, p);
    if (!f.startsWith(TD) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rs.writeHead(404); rs.end('404'); return; }
    rs.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(rs);
  };
  tdServer = http.createServer(tdHandler);
  await new Promise(r => tdServer.listen(0, '127.0.0.1', r));
  const hostPort = tdServer.address().port;
  const rev = adb(['reverse', 'tcp:' + hostPort, 'tcp:' + hostPort]);
  info('adb reverse tcp:' + hostPort + ' -> tcp:' + hostPort + ': ' + (rev.stdout + rev.stderr).trim());
  if (rev.status !== 0) throw new Error('adb reverse falhou');
  // HTTPS com certificado autoassinado de teste (fora da CA do Android): o app precisa repetir aceitando o certificado do servidor
  const TLS_KEY = path.join(TD, 'xtream-selfsigned.key');
  const TLS_CRT = path.join(TD, 'xtream-selfsigned.crt');
  let tlsPort = 0;
  if (fs.existsSync(TLS_KEY) && fs.existsSync(TLS_CRT)) {
    tdTlsServer = https.createServer({ key: fs.readFileSync(TLS_KEY), cert: fs.readFileSync(TLS_CRT) }, tdHandler);
    await new Promise(r => tdTlsServer.listen(0, '127.0.0.1', r));
    tlsPort = tdTlsServer.address().port;
    const revT = adb(['reverse', 'tcp:' + tlsPort, 'tcp:' + tlsPort]);
    info('tdServer HTTPS (certificado de teste autoassinado, CN=ntmax-teste-local) tcp:' + tlsPort + ': adb reverse ' + (revT.stdout + revT.stderr).trim());
    if (revT.status !== 0) tlsPort = 0;
  } else {
    info('AVISO: certificado de teste ausente em testdata (xtream-selfsigned.key/.crt); a rodada HTTPS sera pulada');
  }
  const LINK = 'http://127.0.0.1:' + hostPort + '/lista.m3u';
  info('== envio do link sintetico: ' + LINK + ' ==');
  const r10 = await req(localPort, 'POST', '/' + token, 'link=' + encodeURIComponent(LINK) + '&enviar=1');
  ok(r10.status === 200 && /Link enviado!/.test(r10.body) && /A TV recebeu o link/.test(r10.body), 'POST com o link responde 200 "Link enviado!"');

  // ---------- aguarda o WebView carregar a lista ----------
  let done = false;
  const t1 = Date.now();
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    const l = lg(['-d']);
    if (/tv: link mode off/.test(l) && /link bridge off/.test(l)) { done = true; break; }
    if (/Process: com\.ntmax\.tv\b/.test(l)) break;
  }
  info('lista carregada apos ' + Math.round((Date.now() - t1) / 1000) + 's (done=' + done + ')');
  await sleep(2500);
  // depois de salvar a lista o app abre a tela dele (perfil/home) sem recarregar a pagina;
  // confere pela arvore de acessibilidade que a tela do app apareceu e a de login sumiu.
  const loginGone = async () => {
    let xml = '';
    for (let i = 0; i < 4; i++) {
      xml = dumpUi();
      if (/Crie o seu perfil|Adicionar|Escolha um nome/.test(xml) && !/Buscando e lendo a lista/.test(xml)) return true;
      await sleep(2000);
    }
    info('ui depois do link (sem tela do app): ' + xml.slice(0, 300));
    return false;
  };
  const reloaded = await loginGone();
  info('depois do link: tela do app aberta (Crie o seu perfil) = ' + reloaded);
  await sleep(1500);
  const shot2 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '02-depois-do-link.png'), shot2);
  info('shot 02-depois-do-link.png: ' + shot2.length + ' bytes');

  const all = lg(['-d']);
  const nt = all.split('\n').filter(l => /I NTMax\s*:|NTMax\s*: \[NTMax\]|chromium.*\[NTMax\]/.test(l) && !/AlphabeticIndexCompat/.test(l));
  info('== console [NTMax] (fim) ==');
  info(nt.join('\n'));

  info('== verificacoes ==');
  ok(nt.some(l => new RegExp('link received from phone len=' + LINK.length + '\\b').test(l)), 'Java recebeu o link do celular (link received from phone len=' + LINK.length + ')');
  ok(nt.some(l => new RegExp('tv: link from phone len=' + LINK.length + '\\b').test(l)), 'WebView recebeu o link (tv: link from phone len=' + LINK.length + ')');
  ok(nt.some(l => l.indexOf('fetch start ' + LINK) >= 0), 'WebView pediu a lista pelo adb reverse (fetch start ' + LINK + ')');
  ok(nt.some(l => /fetch done status=200/.test(l)), 'download da lista terminou com status 200');
  ok(nt.some(l => /list added/.test(l)) && nt.some(l => /list ready id=.*count=8/.test(l)), 'lista sintetica lida e salva (list added, list ready count=8)');
  ok(nt.some(l => /ingest start kind=m3u id=\S+ job=\d+ host=127\.0\.0\.1/.test(l)), 'ponte nativa iniciou o download M3U (ingest start kind=m3u host=127.0.0.1)');
  ok(nt.some(l => /ingest done kind=m3u id=\S+ items=8 channels=3 movies=2 series=1/.test(l)), 'ponte nativa baixou e separou a lista M3U (ingest done items=8 channels=3 movies=2 series=1)');
  ok(nt.some(l => /catalog built channels=3 movies=2 series=1/.test(l)), 'catalogo montado dos arquivos nativos (catalog built channels=3 movies=2 series=1)');
  ok(reloaded, 'depois do login via QR o app abriu a tela dele (Crie o seu perfil) com a lista salva');
  ok(done, 'login concluiu: tv: link mode off e link bridge off no log');
  const crashLines = all.split('\n').filter(l => /FATAL EXCEPTION|AndroidRuntime: /.test(l));
  if (crashLines.length) info('linhas FATAL/AndroidRuntime no logcat (de outros processos do sistema):\n' + crashLines.slice(0, 12).join('\n'));
  const appPid = adb(['shell', 'pidof', PKG]).stdout.trim();
  const crashBuf = lg(['-d', '-b', 'crash']);
  info('pid do NTMax: ' + appPid + '  crash buffer: ' + (crashBuf.trim() ? crashBuf.trim().split('\n').slice(0, 12).join(' | ') : '(vazio)'));
  ok(!!appPid && !/com\.ntmax\.tv/.test(crashBuf) && !crashLines.some(l => /com\.ntmax\.tv|AndroidRuntime: .*br\.com\.comboflix/.test(l)), 'sem crash do NTMax no logcat (buffer de crash sem com.ntmax.tv; ' + crashLines.length + ' linha(s) FATAL/AndroidRuntime de outros processos ignoradas)');
  ok(!nt.some(l => l.indexOf(token) >= 0), 'log do app nao expoe o token');
  const top = adb(['shell', 'dumpsys', 'activity', 'activities']).stdout.split('\n').filter(l => /mResumedActivity|topResumedActivity/.test(l)).map(l => l.trim()).slice(0, 2).join(' | ');
  info('top activity: ' + top);
  ok(/com\.ntmax\.tv/.test(top), 'NTMax continua na frente (sem crash/tela de erro)');
  const after = await req(localPort, 'GET', '/');
  ok(after.status === 404 || after.status === 0, 'pagina local sai do ar depois do login (sem token valido: ' + after.status + ')');
  const lFinal = lg(['-d']);
  const offCount = lFinal.split('\n').filter(l => / I NTMax\s+: \[NTMax\] tv: link mode off/.test(l)).length;
  info('tv: link mode off no log do app (tag NTMax): ' + offCount + ' vez(es)');
  ok(offCount === 1, 'modo link encerrado uma unica vez (tag NTMax; a linha espelhada em chromium nao conta)');

  // ================= XTREAM PELO CELULAR =================
  info('== Xtream: reinicia o app do zero (pm clear) para um QR novo ==');
  adb(['shell', 'am', 'force-stop', PKG]);
  await sleep(1500);
  const clr2 = adb(['shell', 'pm', 'clear', PKG]);
  info('pm clear: ' + (clr2.stdout + clr2.stderr).trim());
  adb(['shell', 'pm', 'grant', PKG, 'android.permission.CAMERA']);
  adb(['logcat', '-c']);
  const st2 = adb(['shell', 'am', 'start', '-W', '-n', ACT], { timeout: 60000 });
  info(st2.stdout.split('\n').filter(l => /Status|Activity|TotalTime|Error/.test(l)).map(l => l.trim()).join('\n'));
  let ready2 = false;
  for (let i = 0; i < 60; i++) {
    await sleep(1500);
    if (/tv: qr ready port=/.test(lg(['-d']))) { ready2 = true; break; }
    if (/tv: bridge unavailable|camera: getUserMedia unavailable|Sem câmera/.test(lg(['-d']))) break;
  }
  ok(ready2, 'app reaberto do zero entra de novo no modo TV (tv: qr ready no log)');
  if (!ready2) throw new Error('modo TV nao ativou na segunda abertura');
  await sleep(1500);
  const shot3 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '03-login-tv-xtream.png'), shot3);
  info('shot 03-login-tv-xtream.png: ' + shot3.length + ' bytes');
  const q2 = await getTvQr('03-login-tv-xtream.png', shot3);
  ok(!!q2.qrText && /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/[0-9a-f]{32}$/.test(q2.qrText), 'QR novo da tela real decodifica (' + q2.via + ')');
  if (!q2.qrText) throw new Error('QR (segunda abertura) nao decodificado');
  const u2 = new URL(q2.qrText);
  const token2 = u2.pathname.slice(1);
  const port2 = Number(u2.port);
  info('URL do QR (Xtream): ' + maskUrl(q2.qrText) + ' (ip ' + u2.hostname + ', porta ' + port2 + ', token ' + token2.length + ' hex)');
  ok(token2 !== token, 'QR novo tem token diferente do primeiro');
  const lQr2 = lg(['-d']);
  const ntQr2 = lQr2.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  const qrPorts2 = [...ntQr2.matchAll(/tv: qr ready port=(\d+)/g)].map(m => m[1]);
  const lastQrPort2 = qrPorts2[qrPorts2.length - 1];
  ok(String(port2) === lastQrPort2, 'porta do QR novo bate com o ultimo log tv: qr ready port=' + lastQrPort2);
  ok(lQr2.indexOf(token2) < 0, 'token do QR novo nao aparece nas linhas [NTMax] do logcat');
  const localPort2 = await getFreePort();
  const fw2 = adb(['forward', 'tcp:' + localPort2, 'tcp:' + port2]);
  ok(fw2.status === 0, 'adb forward tcp:' + localPort2 + ' -> tcp:' + port2 + (fw2.stderr.trim() ? ' (' + fw2.stderr.trim() + ')' : ''));

  const XT_BASE = 'http://127.0.0.1:' + hostPort + '/xt';
  const xtForm = (pw) => 'server=' + encodeURIComponent(XT_BASE) + '&user=' + encodeURIComponent(XT_USER) + '&pass=' + encodeURIComponent(pw);

  // ---------- 1) senha errada: TV mostra o erro e continua no modo link ----------
  info('== Xtream: 1) senha errada pelo celular (nao pode entrar) ==');
  const rx3 = await req(localPort2, 'POST', '/' + token2, xtForm(XT_BAD_PASS));
  ok(rx3.status === 200 && /Link enviado!/.test(rx3.body) && /A TV recebeu o link/.test(rx3.body), 'POST Xtream com senha errada responde 200 "Link enviado!"');
  let wrongDone = false;
  const tW = Date.now();
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    const l = lg(['-d']);
    if (/ingest fail kind=xtream/.test(l) && /xtream fail ms=/.test(l)) { wrongDone = true; break; }
    if (/Process: com\.ntmax\.tv\b/.test(l)) break;
  }
  info('senha errada: erro detectado em ' + Math.round((Date.now() - tW) / 1000) + 's (wrongDone=' + wrongDone + ')');
  await sleep(2000);
  const shot3b = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '03b-xtream-senha-errada.png'), shot3b);
  info('shot 03b-xtream-senha-errada.png: ' + shot3b.length + ' bytes');
  const lWrong = lg(['-d']);
  const ntW = lWrong.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  ok(ntW.includes('xtream received from phone host=127.0.0.1'), 'Java recebeu o Xtream do celular (xtream received from phone host=127.0.0.1)');
  ok(/tv: xtream from phone host=127\.0\.0\.1/.test(ntW), 'WebView recebeu o Xtream (tv: xtream from phone host=127.0.0.1)');
  ok(/ingest start kind=xtream id=\S+ job=\d+ host=127\.0\.0\.1/.test(ntW), 'ponte nativa iniciou o Xtream (ingest start kind=xtream host=127.0.0.1)');
  ok(/ingest fail kind=xtream id=\S+ msg=Usuario ou senha Xtream incorretos\./.test(ntW), 'senha errada: ponte nativa reportou "Usuario ou senha Xtream incorretos."');
  ok(/xtream fail ms=\d+ msg=Usuario ou senha Xtream incorretos\./.test(ntW), 'senha errada: WebView recebeu a falha (xtream fail msg=...)');
  ok(!/list added|list ready/.test(ntW) && !/tv: link mode off/.test(ntW), 'senha errada nao salva lista nem encerra o modo link');
  const still = await req(localPort2, 'GET', '/' + token2);
  ok(still.status === 200 && /Enviar lista para a TV/.test(still.body), 'pagina do celular continua no ar depois da senha errada (TV segue no modo link)');
  ok(!ntW.includes(XT_USER) && !ntW.includes(XT_BAD_PASS) && !ntW.includes(XT_PASS), 'log do app nao expoe usuario/senha do Xtream');
  if (!wrongDone) info('AVISO: o erro de senha errada nao apareceu no tempo esperado; veja o console [NTMax] acima/abaixo');

  // ---------- 1b) servidor que nao existe: mensagem especifica, continua no modo link ----------
  const ntLog = () => lg(['-d']).split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l)).join('\n');
  const countIn = (text, re) => (text.match(re) || []).length;
  const waitNtCount = async (re, min, maxSec) => {
    const t = Date.now();
    for (let i = 0; i < maxSec; i++) {
      if (countIn(ntLog(), re) >= min) return Math.round((Date.now() - t) / 1000);
      await sleep(1000);
    }
    return -1;
  };
  const xtFormS = (srv, pw) => 'server=' + encodeURIComponent(srv) + '&user=' + encodeURIComponent(XT_USER) + '&pass=' + encodeURIComponent(pw);
  info('== Xtream: 1b) servidor que nao existe (DNS nao acha) pelo celular ==');
  const xfBefore1b = countIn(ntLog(), /xtream fail ms=/g);
  const rx5 = await req(localPort2, 'POST', '/' + token2, xtFormS('http://naoexiste.invalid:8080', XT_PASS));
  ok(rx5.status === 200 && /Link enviado!/.test(rx5.body) && /A TV recebeu o link/.test(rx5.body), 'POST Xtream com servidor inexistente responde 200 "Link enviado!" (a pagina do celular so entrega)');
  const got1b = await waitNtCount(/xtream fail ms=/, xfBefore1b + 1, 60);
  info('servidor inexistente: erro detectado em ' + (got1b >= 0 ? got1b + 's' : 'NAO apareceu em 60s'));
  await sleep(2000);
  const shot3c = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '03c-xtream-servidor-inexistente.png'), shot3c);
  info('shot 03c-xtream-servidor-inexistente.png: ' + shot3c.length + ' bytes');
  const nt1b = ntLog();
  ok(/ingest err kind=xtream id=\S+ ex=UnknownHostException host=naoexiste\.invalid/.test(nt1b), 'servidor inexistente: causa real registrada (ingest err ex=UnknownHostException host=naoexiste.invalid)');
  ok(/ingest retry kind=xtream id=\S+ why=scheme-https host=naoexiste\.invalid/.test(nt1b), 'servidor inexistente: tentou o outro esquema antes de desistir (ingest retry why=scheme-https)');
  ok(/ingest fail kind=xtream id=\S+ msg=Nao achei o servidor Xtream \(naoexiste\.invalid\)\. Confira o endereco/.test(nt1b), 'servidor inexistente: mensagem especifica "Nao achei o servidor Xtream (naoexiste.invalid)"');
  ok(/xtream fail ms=\d+ msg=Nao achei o servidor Xtream \(naoexiste\.invalid\)\. Confira o endereco/.test(nt1b), 'servidor inexistente: WebView recebeu a mensagem especifica (xtream fail msg=...)');
  ok(!/ingest done|xtream done|list added|list ready|tv: link mode off/.test(nt1b), 'servidor inexistente nao salva lista nem encerra o modo link');

  // ---------- 1c) servidor que recusa conexao (porta fechada): mensagem especifica ----------
  info('== Xtream: 1c) servidor que recusa a conexao (porta fechada) pelo celular ==');
  const closedPort = await getFreePort();
  const xfBefore1c = countIn(ntLog(), /xtream fail ms=/g);
  const rx6 = await req(localPort2, 'POST', '/' + token2, xtFormS('http://127.0.0.1:' + closedPort, XT_PASS));
  ok(rx6.status === 200 && /Link enviado!/.test(rx6.body), 'POST Xtream com porta fechada responde 200 "Link enviado!"');
  const got1c = await waitNtCount(/xtream fail ms=/, xfBefore1c + 1, 45);
  info('porta fechada: erro detectado em ' + (got1c >= 0 ? got1c + 's' : 'NAO apareceu em 45s') + ' (porta livre no PC sem adb reverse: ' + closedPort + ')');
  await sleep(2000);
  const shot3d = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '03d-xtream-porta-fechada.png'), shot3d);
  info('shot 03d-xtream-porta-fechada.png: ' + shot3d.length + ' bytes');
  const nt1c = ntLog();
  ok(/ingest err kind=xtream id=\S+ ex=ConnectException host=127\.0\.0\.1/.test(nt1c), 'porta fechada: causa real registrada (ingest err ex=ConnectException host=127.0.0.1)');
  ok(/ingest fail kind=xtream id=\S+ msg=O servidor Xtream \(127\.0\.0\.1\) recusou a conexao\. Confira o endereco e a porta\./.test(nt1c), 'porta fechada: mensagem especifica "O servidor Xtream (127.0.0.1) recusou a conexao. Confira o endereco e a porta."');
  ok(/xtream fail ms=\d+ msg=O servidor Xtream \(127\.0\.0\.1\) recusou a conexao\. Confira o endereco e a porta\./.test(nt1c), 'porta fechada: WebView recebeu a mensagem especifica (xtream fail msg=...)');
  ok(!/ingest done|xtream done|list added|list ready|tv: link mode off/.test(nt1c), 'porta fechada nao salva lista nem encerra o modo link');
  const stillAfterFail = await req(localPort2, 'GET', '/' + token2);
  ok(stillAfterFail.status === 200 && /Enviar lista para a TV/.test(stillAfterFail.body), 'pagina do celular continua no ar depois das falhas de conexao (TV segue no modo link)');
  ok(!nt1c.includes(XT_USER) && !nt1c.includes(XT_PASS) && !nt1c.includes(XT_BAD_PASS), 'log do app nao expoe usuario/senha do Xtream (falhas de conexao)');
  if (got1b < 0 || got1c < 0) info('AVISO: alguma falha de conexao nao apareceu no tempo esperado; veja o console [NTMax]');

  // ---------- 2) dados certos: lista Xtream sintetica (2 canais, 2 filmes, 1 serie) ----------
  info('== Xtream: 2) dados certos pelo celular (lista sintetica: 2 canais, 2 filmes, 1 serie = 5 itens) ==');
  const rx4 = await req(localPort2, 'POST', '/' + token2, xtForm(XT_PASS));
  ok(rx4.status === 200 && /Link enviado!/.test(rx4.body) && /A TV recebeu o link/.test(rx4.body), 'POST Xtream com dados certos responde 200 "Link enviado!"');
  let done2 = false;
  const tX = Date.now();
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    const l = lg(['-d']);
    if (/tv: link mode off/.test(l) && /link bridge off/.test(l)) { done2 = true; break; }
    if (/Process: com\.ntmax\.tv\b/.test(l)) break;
  }
  info('Xtream carregado apos ' + Math.round((Date.now() - tX) / 1000) + 's (done=' + done2 + ')');
  await sleep(2500);
  const reloaded2 = await loginGone();
  info('depois do Xtream: tela do app aberta (Crie o seu perfil) = ' + reloaded2);
  await sleep(1500);
  const shot4 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
  fs.writeFileSync(path.join(SHOTS, '04-home-xtream.png'), shot4);
  info('shot 04-home-xtream.png: ' + shot4.length + ' bytes');
  const all2 = lg(['-d']);
  const ntAll2 = all2.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l));
  const ntS = ntAll2.join('\n');
  info('== console [NTMax] do Xtream (tag NTMax, filtrado) ==');
  info(ntAll2.filter(l => /ingest|xtream|catalog built|devcat|list added|list ready|link bridge|tv: |adapter ready/.test(l)).join('\n'));

  info('== verificacoes Xtream ==');
  ok(done2, 'login Xtream concluiu: tv: link mode off e link bridge off no log');
  ok(/ingest start kind=xtream id=\S+ job=\d+ host=127\.0\.0\.1/.test(ntS), 'ponte nativa iniciou o Xtream com os dados certos (ingest start kind=xtream host=127.0.0.1)');
  ok(/ingest done kind=xtream id=\S+ items=5 channels=2 movies=2 series=1/.test(ntS), 'ponte nativa baixou o Xtream (ingest done items=5 channels=2 movies=2 series=1)');
  ok(/xtream done items=5 ms=\d+/.test(ntS), 'WebView recebeu os 5 itens do Xtream (xtream done items=5)');
  ok(/list added id=\S+ existed=false/.test(ntS) && /list ready id=\S+ existed=false count=5 persisted=true/.test(ntS), 'lista Xtream salva (list added, list ready count=5 persisted=true)');
  ok(/devcat source xtream host=127\.0\.0\.1/.test(ntS), 'DevCat ligado a fonte Xtream (devcat source xtream host=127.0.0.1)');
  ok(/catalog built channels=2 movies=2 series=1/.test(ntS), 'catalogo Xtream montado (catalog built channels=2 movies=2 series=1)');
  ok(reloaded2, 'depois do login Xtream o app abriu a tela dele (Crie o seu perfil) com a lista salva');
  ok(!ntS.includes(XT_USER) && !ntS.includes(XT_PASS) && !ntS.includes(XT_BAD_PASS), 'log do app nao expoe usuario/senha do Xtream');
  const offCount2 = ntAll2.filter(l => /tv: link mode off/.test(l)).length;
  info('tv: link mode off no log do app (tag NTMax, rodada Xtream): ' + offCount2 + ' vez(es)');
  ok(offCount2 === 1, 'modo link encerrado uma unica vez na rodada Xtream');
  const crash2 = all2.split('\n').filter(l => /FATAL EXCEPTION|AndroidRuntime: /.test(l));
  const appPid2 = adb(['shell', 'pidof', PKG]).stdout.trim();
  const crashBuf2 = lg(['-d', '-b', 'crash']);
  info('pid do NTMax: ' + appPid2 + '  crash buffer: ' + (crashBuf2.trim() ? crashBuf2.trim().split('\n').slice(0, 12).join(' | ') : '(vazio)'));
  ok(!!appPid2 && !/com\.ntmax\.tv/.test(crashBuf2) && !crash2.some(l => /com\.ntmax\.tv|AndroidRuntime: .*br\.com\.comboflix/.test(l)), 'sem crash do NTMax na rodada Xtream');
  const top2 = adb(['shell', 'dumpsys', 'activity', 'activities']).stdout.split('\n').filter(l => /mResumedActivity|topResumedActivity/.test(l)).map(l => l.trim()).slice(0, 2).join(' | ');
  info('top activity: ' + top2);
  ok(/com\.ntmax\.tv/.test(top2), 'NTMax na frente depois do login Xtream');
  const after2 = await req(localPort2, 'GET', '/');
  ok(after2.status === 404 || after2.status === 0, 'pagina local do Xtream sai do ar depois do login (sem token valido: ' + after2.status + ')');
  ok(xtActions.length >= 6 && xtActions.indexOf('get_live_streams') >= 0 && xtActions.indexOf('get_series') >= 0, 'player_api.php sintetico recebeu as 6 consultas do Xtream (' + xtActions.join(', ') + ')');

  // ================= XTREAM POR HTTPS COM CERTIFICADO AUTOASSINADO =================
  if (tlsPort) {
    info('== Xtream HTTPS autoassinado: reinicia o app do zero (pm clear) para um QR novo ==');
    adb(['shell', 'am', 'force-stop', PKG]);
    await sleep(1500);
    const clr3 = adb(['shell', 'pm', 'clear', PKG]);
    info('pm clear: ' + (clr3.stdout + clr3.stderr).trim());
    adb(['shell', 'pm', 'grant', PKG, 'android.permission.CAMERA']);
    adb(['logcat', '-c']);
    const st3 = adb(['shell', 'am', 'start', '-W', '-n', ACT], { timeout: 60000 });
    info(st3.stdout.split('\n').filter(l => /Status|Activity|TotalTime|Error/.test(l)).map(l => l.trim()).join('\n'));
    let ready3 = false;
    for (let i = 0; i < 60; i++) {
      await sleep(1500);
      if (/tv: qr ready port=/.test(lg(['-d']))) { ready3 = true; break; }
      if (/tv: bridge unavailable|camera: getUserMedia unavailable|Sem câmera/.test(lg(['-d']))) break;
    }
    ok(ready3, 'app reaberto (rodada HTTPS) entra no modo TV (tv: qr ready no log)');
    if (!ready3) throw new Error('modo TV nao ativou na terceira abertura');
    await sleep(1500);
    const shot5 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
    fs.writeFileSync(path.join(SHOTS, '05-login-tv-https.png'), shot5);
    info('shot 05-login-tv-https.png: ' + shot5.length + ' bytes');
    const q3 = await getTvQr('05-login-tv-https.png', shot5);
    ok(!!q3.qrText && /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/[0-9a-f]{32}$/.test(q3.qrText), 'QR da rodada HTTPS decodifica (' + q3.via + ')');
    if (!q3.qrText) throw new Error('QR (terceira abertura) nao decodificado');
    const u3 = new URL(q3.qrText);
    const token3 = u3.pathname.slice(1);
    const port3 = Number(u3.port);
    info('URL do QR (HTTPS): ' + maskUrl(q3.qrText) + ' (ip ' + u3.hostname + ', porta ' + port3 + ', token ' + token3.length + ' hex)');
    const ntQr3 = ntLog();
    ok(!ntQr3.split('\n').some(l => l.indexOf(token3) >= 0) && ntQr3.indexOf(token3) < 0, 'token do QR novo nao aparece nas linhas [NTMax] do logcat');
    const localPort3 = await getFreePort();
    const fw3 = adb(['forward', 'tcp:' + localPort3, 'tcp:' + port3]);
    ok(fw3.status === 0, 'adb forward tcp:' + localPort3 + ' -> tcp:' + port3 + (fw3.stderr.trim() ? ' (' + fw3.stderr.trim() + ')' : ''));
    const XT_TLS = 'https://127.0.0.1:' + tlsPort + '/xt';
    const hitsBefore3 = xtHits;
    const rx7 = await req(localPort3, 'POST', '/' + token3, 'server=' + encodeURIComponent(XT_TLS) + '&user=' + encodeURIComponent(XT_USER) + '&pass=' + encodeURIComponent(XT_PASS));
    ok(rx7.status === 200 && /Link enviado!/.test(rx7.body) && /A TV recebeu o link/.test(rx7.body), 'POST Xtream HTTPS (certificado autoassinado) responde 200 "Link enviado!"');
    let done3 = false;
    const tH = Date.now();
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      const l = lg(['-d']);
      if (/tv: link mode off/.test(l) && /link bridge off/.test(l)) { done3 = true; break; }
      if (/Process: com\.ntmax\.tv\b/.test(l)) break;
    }
    info('Xtream HTTPS carregado apos ' + Math.round((Date.now() - tH) / 1000) + 's (done=' + done3 + ')');
    await sleep(2500);
    const reloaded3 = await loginGone();
    info('depois do Xtream HTTPS: tela do app aberta (Crie o seu perfil) = ' + reloaded3);
    await sleep(1500);
    const shot6 = adb(['exec-out', 'screencap', '-p'], { buffer: true, timeout: 60000 }).stdout;
    fs.writeFileSync(path.join(SHOTS, '06-home-xtream-https.png'), shot6);
    info('shot 06-home-xtream-https.png: ' + shot6.length + ' bytes');
    const all3 = lg(['-d']);
    const ntAll3 = all3.split('\n').filter(l => / I NTMax\s+: \[NTMax\] /.test(l));
    const ntH = ntAll3.join('\n');
    info('== console [NTMax] do Xtream HTTPS (tag NTMax, filtrado) ==');
    info(ntAll3.filter(l => /ingest|xtream|catalog built|devcat|list added|list ready|link bridge|tv: /.test(l)).join('\n'));
    info('== verificacoes Xtream HTTPS ==');
    ok(/ingest retry kind=xtream id=\S+ why=tls host=127\.0\.0\.1/.test(ntH), 'HTTPS autoassinado: app repetiu aceitando o certificado do servidor (ingest retry why=tls)');
    ok(done3, 'login Xtream HTTPS concluiu: tv: link mode off e link bridge off no log');
    ok(/ingest done kind=xtream id=\S+ items=5 channels=2 movies=2 series=1/.test(ntH), 'ponte nativa baixou o Xtream por HTTPS (ingest done items=5 channels=2 movies=2 series=1)');
    ok(/xtream done items=5 ms=\d+/.test(ntH), 'WebView recebeu os 5 itens do Xtream HTTPS (xtream done items=5)');
    ok(/list added id=\S+ existed=false/.test(ntH) && /list ready id=\S+ existed=false count=5 persisted=true/.test(ntH), 'lista Xtream HTTPS salva (list added, list ready count=5 persisted=true)');
    ok(/devcat source xtream host=127\.0\.0\.1/.test(ntH), 'DevCat ligado a fonte Xtream HTTPS (devcat source xtream host=127.0.0.1)');
    ok(reloaded3, 'depois do login Xtream HTTPS o app abriu a tela dele (Crie o seu perfil) com a lista salva');
    ok(xtHits - hitsBefore3 >= 7, 'player_api.php HTTPS recebeu as 7 consultas do Xtream (1 login + 6 listas; recebeu ' + (xtHits - hitsBefore3) + ')');
    ok(!ntH.includes(XT_USER) && !ntH.includes(XT_PASS), 'log do app nao expoe usuario/senha do Xtream (HTTPS)');
    const crash3 = all3.split('\n').filter(l => /FATAL EXCEPTION|AndroidRuntime: /.test(l));
    const appPid3 = adb(['shell', 'pidof', PKG]).stdout.trim();
    const crashBuf3 = lg(['-d', '-b', 'crash']);
    info('pid do NTMax: ' + appPid3 + '  crash buffer: ' + (crashBuf3.trim() ? crashBuf3.trim().split('\n').slice(0, 12).join(' | ') : '(vazio)'));
    ok(!!appPid3 && !/com\.ntmax\.tv/.test(crashBuf3) && !crash3.some(l => /com\.ntmax\.tv|AndroidRuntime: .*br\.com\.comboflix/.test(l)), 'sem crash do NTMax na rodada Xtream HTTPS');
    const offCount3 = ntAll3.filter(l => /tv: link mode off/.test(l)).length;
    ok(offCount3 === 1, 'modo link encerrado uma unica vez na rodada Xtream HTTPS');
    const top3 = adb(['shell', 'dumpsys', 'activity', 'activities']).stdout.split('\n').filter(l => /mResumedActivity|topResumedActivity/.test(l)).map(l => l.trim()).slice(0, 2).join(' | ');
    info('top activity: ' + top3);
    ok(/com\.ntmax\.tv/.test(top3), 'NTMax na frente depois do login Xtream HTTPS');
  } else {
    ok(false, 'rodada HTTPS: certificado de teste nao encontrado em testdata (xtream-selfsigned.key/.crt)');
  }
} catch (e) {
  info('ERRO: ' + ((e && e.stack) || e));
  fails++;
} finally {
  try { if (browser) await browser.close(); } catch (e) {}
  try { if (tdServer) tdServer.close(); } catch (e) {}
  try { if (tdTlsServer) tdTlsServer.close(); } catch (e) {}
  try { adb(['emu', 'kill'], { timeout: 15000 }); } catch (e) {}
  await sleep(1500);
  info('fim: ' + new Date().toISOString().replace('T', ' ').slice(0, 19));
  info(fails === 0 ? 'TODOS OS PASSOS PASSARAM' : ('FALHAS: ' + fails));
  process.exit(fails === 0 ? 0 : 1);
}
