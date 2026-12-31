import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../../04-build/apktool/assets/www/js/ntmax.js', import.meta.url), 'utf8');

function makeEnv(opts = {}) {
  const ls = opts.ls || {};
  const st = {};
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    navigator: {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: {
      getItem: k => (k in ls ? ls[k] : null),
      setItem: (k, v) => {
        if (opts.quota && String(v).length > opts.quota) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
        ls[k] = String(v);
      },
      removeItem: k => { delete ls[k]; },
    },
    Store: {
      get: (k, d) => (k in st ? st[k] : d),
      set: (k, v) => { st[k] = v; },
      del: k => { delete st[k]; },
    },
    Screens: { termsVersion: '1' },
    App: { setMenu() {}, tick() {}, signedIn() { sandbox.__signedIn = (sandbox.__signedIn || 0) + 1; }, listAdded() {} },
    Nav: { reset() {}, first() {}, current: () => opts.navCurrent || null },
    CONFIG: { APP_VERSION: '0.7.3' },
  };
  sandbox.document = { readyState: 'loading', addEventListener() {}, getElementById: () => null };
  sandbox.addEventListener = () => {};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { sandbox, NT: sandbox.NTMax, ls, st };
}

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }

const sample = '\uFEFF#EXTM3U url-tvg="x"\r\n' +
  '#EXTINF:-1 tvg-id="c1" tvg-logo="http://l/1.png" group-title="Esportes",Canal Um HD\r\nhttp://s/1\r\n' +
  '#EXTINF:-1,Tela Dois\n#EXTVLCOPT:http-user-agent=x\nhttp://s/2.m3u8\n' +
  '#EXTGRP:Filmes\n#EXTINF:0 group-title="",\nhttp://s/3\n' +
  '#EXTINF:-1 group-title="Filmes",Ação Total\nhttp://s/acao\n';

// ---------- parser ----------
const env = makeEnv();
const NT = env.NT;
const ch = NT.parseM3U(sample);
ok(Array.isArray(ch) && ch.length === 4, 'parses 4 entries');
ok(ch[0].name === 'Canal Um HD' && ch[0].group === 'Esportes' && ch[0].logo === 'http://l/1.png' && ch[0].url === 'http://s/1', 'entry 0 fields');
ok(ch[1].name === 'Tela Dois' && ch[1].group === 'Sem grupo' && ch[1].url === 'http://s/2.m3u8', 'entry 1 (EXTVLCOPT skipped)');
ok(ch[2].name === '3' && ch[2].group === 'Filmes', 'entry 2 fallback name + EXTGRP');
ok(ch[3].name === 'Ação Total' && ch[3].group === 'Filmes', 'entry 3 accented name');
ok(NT.parseM3U('hello world') === null, 'rejects non-m3u');
ok(NT.parseM3U('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts\n')?.hlsStream === true, 'detects hls media playlist');
ok(NT.normalizeUrl('servidor.com/lista.m3u') === 'http://servidor.com/lista.m3u', 'normalizeUrl adds http');
ok(NT.normalizeUrl('http://x/y') === 'http://x/y' && NT.normalizeUrl('not a url') === '', 'normalizeUrl keeps http / rejects garbage');

// ---------- handleInput (raw, url, base64, erros) ----------
let r;
NT.handleInput(sample, x => { r = x; });
ok(r && r.ok && r.count === 4 && r.source === 'qr' && r.raw.startsWith('#EXTM3U'), 'handleInput raw m3u -> list');
NT.handleInput('', x => { r = x; });
ok(r && !r.ok && /Nada para carregar/.test(r.msg), 'handleInput empty -> msg');
NT.handleInput('qualquer coisa que nao e link', x => { r = x; });
ok(r && !r.ok && /nao e um link nem uma lista/.test(r.msg), 'handleInput garbage -> msg');

const b64 = Buffer.from(sample, 'utf8').toString('base64');
NT.handleInput(b64, x => { r = x; });
ok(r && r.ok && r.count === 4, 'handleInput base64 m3u -> list');

// URL via XHR falso
function makeFakeXHR(sandbox) {
  return class FakeXHR {
    open(m, u) { this.method = m; this.url = u; }
    setRequestHeader() {}
    send() {
      const cfg = sandbox.__xhr || {};
      this.status = cfg.status ?? 200;
      this.responseText = cfg.body ?? '';
      if (cfg.error) { this.onerror(); return; }
      if (cfg.timeout) { this.ontimeout(); return; }
      this.onload();
    }
  };
}
env.sandbox.XMLHttpRequest = makeFakeXHR(env.sandbox);
env.sandbox.__xhr = { status: 200, body: sample };
const p1 = new Promise(res => NT.handleInput('http://meuservidor.com/lista.m3u', res));
r = await p1;
ok(r.ok && r.source === 'url' && r.url === 'http://meuservidor.com/lista.m3u' && r.count === 4 && r.title === 'meuservidor.com · lista.m3u', 'handleInput url -> list com titulo do host/arquivo');
r = await new Promise(res => NT.handleInput('http://x.com/a', res));
env.sandbox.__xhr = { status: 200, body: '<html><body>oi</body></html>' };
r = await new Promise(res => NT.handleInput('http://x.com/a', res));
ok(!r.ok && /pagina/.test(r.msg), 'url html -> erro de pagina');
env.sandbox.__xhr = { status: 200, body: '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg.ts\n' };
r = await new Promise(res => NT.handleInput('http://x.com/canal.m3u8', res));
ok(!r.ok && /canal \(\.m3u8\)/.test(r.msg), 'url hls stream -> erro de canal');
env.sandbox.__xhr = { status: 404, body: '' };
r = await new Promise(res => NT.handleInput('http://x.com/a', res));
ok(!r.ok && /HTTP 404/.test(r.msg), 'url 404 -> erro HTTP');
env.sandbox.__xhr = { status: 0, error: true };
r = await new Promise(res => NT.handleInput('http://x.com/a', res));
ok(!r.ok && /Falha de rede/.test(r.msg), 'url network -> erro de rede');
env.sandbox.__xhr = { timeout: true };
r = await new Promise(res => NT.handleInput('http://x.com/a', res));
ok(!r.ok && /Tempo esgotado \(180s\)/.test(r.msg), 'url timeout -> erro de tempo (180s)');

// ---------- catalogo: live / filmes / series ----------
const rich = '#EXTM3U\n' +
  '#EXTINF:-1 group-title="CANAIS | Filmes",Telecine Premium HD\nhttp://s/live/u/p/1.ts\n' +
  '#EXTINF:-1 group-title="CANAIS | Esportes",SporTV 2\nhttp://s/live/u/p/2.ts\n' +
  '#EXTINF:-1 group-title="Filmes | Ação",Vingadores (2012) [1080p]\nhttp://s/movie/u/p/55.mp4\n' +
  '#EXTINF:-1 group-title="Filmes | Drama",O Poderoso Chefão [Dublado]\nhttp://s/vod/chefao.mkv\n' +
  '#EXTINF:-1 group-title="Séries | Drama",Breaking Bad S01E01 - Pilot\nhttp://s/series/u/p/10.mkv\n' +
  '#EXTINF:-1 group-title="Séries | Drama",Breaking Bad S01E02 - Cat\'s in the Bag\nhttp://s/series/u/p/11.mkv\n' +
  '#EXTINF:-1 group-title="Séries | Drama",Breaking Bad S02E01 - Seven Thirty-Seven\nhttp://s/series/u/p/12.mkv\n' +
  '#EXTINF:-1,Dexter T01 Ep. 03\nhttp://s/vod/dexter3.mp4\n' +
  '#EXTINF:-1,Death Note 1x05\nhttp://s/vod/dn5.mp4\n' +
  '#EXTINF:-1 group-title="Séries",Twin Peaks Episódio 04\nhttp://s/vod/tp4.mp4\n';
const cat = NT.buildCatalog(rich);
ok(cat.channels.length === 2, '2 canais ao vivo (grupo "CANAIS | Filmes" com .ts fica ao vivo)');
ok(cat.channels[0].name === 'Telecine Premium HD' && cat.channels[0].genre === 'CANAIS | Filmes' && cat.channels[0].gi === 0 && cat.channels[0].number === 1, 'canal campos');
ok(cat.channels[1].gi === 1 && cat.channels[1].number === 2, 'canal grupo/numero');
ok(cat.movies.length === 2, '2 filmes');
ok(cat.movies[0].title === 'Vingadores' && cat.movies[0].year === 2012 && cat.movies[0].stream === 'http://s/movie/u/p/55.mp4' && cat.movies[0].type === 'movie', 'filme titulo limpo + ano');
ok(cat.movies[1].title === 'O Poderoso Chefão' && cat.movies[1].year === 0, 'filme [Dublado] limpo');
ok(cat.series.length === 4, '4 series: Breaking Bad + Dexter + Death Note + Twin Peaks');
const bb = cat.series.find(s => s.title === 'Breaking Bad');
ok(!!bb, 'serie Breaking Bad agrupada');
ok(bb && bb.episodes.length === 3 && bb.seasons === 2, 'Breaking Bad: 3 episodios em 2 temporadas');
ok(bb && bb.episodes[0].number === 1 && bb.episodes[0].title === 'Pilot' && bb.episodes[0].season === 1 && bb.episodes[0].seriesId === bb.id && bb.episodes[0].id === bb.id + 'e1-1', 'ep 1 campos');
ok(bb && bb.episodes[2].number === 1 && bb.episodes[2].season === 2, 'ep ordenado por temporada');
ok(bb && bb.type === 'series' && bb.poster === '' && bb.plot === '' && bb.rating === '', 'serie campos base');
const dex = cat.series.find(s => /Dexter/i.test(s.title));
ok(!!dex && dex.episodes[0].season === 1 && dex.episodes[0].number === 3, 'T01 Ep. 03 -> T1 E3');
const dn = cat.series.find(s => /Death Note/i.test(s.title));
ok(!!dn && dn.episodes[0].season === 1 && dn.episodes[0].number === 5, '1x05 -> T1 E5');
const tp = cat.series.find(s => /Twin Peaks/i.test(s.title));
ok(!!tp && tp.episodes[0].number === 4 && tp.episodes[0].season === 1, 'Episódio 04 -> T1 E4');

// duplicados de episodio: mesmo numero, ids unicos
const dup = NT.buildCatalog('#EXTM3U\n#EXTINF:-1 group-title="Séries",Show S01E01\nhttp://s/a.mp4\n#EXTINF:-1 group-title="Séries",Show S01E01\nhttp://s/b.mp4\n');
ok(dup.series.length === 1 && dup.series[0].episodes.length === 2 && dup.series[0].episodes[0].id !== dup.series[0].episodes[1].id && dup.series[0].episodes[1].number === 1, 'episodios duplicados: ids unicos');
ok(NT.matchEpisode('nada aqui') === null && NT.matchEpisode('Serie S1 E2')?.number === 2 && NT.matchEpisode('Serie s01e10')?.season === 1, 'matchEpisode casos');
ok(NT.cleanTitle('Filme (2020) [4K] Dublado') === 'Filme', 'cleanTitle');

// ---------- listas: adicionar, dedupe, atualizar, remover ----------
let add = NT.addListFromRaw(sample, { source: 'qr' });
ok(add.list && !add.existed && add.persisted, 'add raw list');
const id1 = add.list.id;
ok(NT.getLists().length === 1 && NT.getLists()[0].raw === sample.trim(), 'lista salva no localStorage');
add = NT.addListFromRaw(sample, { source: 'qr' });
ok(add.existed && NT.getLists().length === 1 && add.list.id === id1, 'mesmo conteudo qr -> dedupe');
add = NT.addListFromRaw(sample, { source: 'url', url: 'http://meuservidor.com/lista.m3u' });
ok(!add.existed && NT.getLists().length === 2 && add.list.host === 'meuservidor.com', 'url nova lista');
add = NT.addListFromRaw(sample, { source: 'url', url: 'http://meuservidor.com/lista.m3u/' });
ok(add.existed && NT.getLists().length === 2, 'url com barra final -> dedupe');
const id2 = add.list.id;
ok(NT.hostOf('http://meuservidor.com:8080/x.m3u') === 'meuservidor.com' && NT.titleOfUrl('http://meuservidor.com:8080/a/b.m3u') === 'meuservidor.com · b.m3u', 'hostOf/titleOfUrl');

// me / metas
const me = await env.sandbox.API.me();
ok(me.mode === 'list' && me.lists.length === 2 && me.lists[0].status === 'active' && me.lists[0].expires_at === null && me.max_lists === 5, 'me() com listas');
ok(me.lists[0].title === 'Lista do QR' && me.lists[1].title === 'meuservidor.com · lista.m3u', 'titulos das listas');

// canal/filmes/series via API com lista ativa
env.st.StoreSet = true;
env.sandbox.Store.set('pl', id1);
const chs = await env.sandbox.API.channels();
ok(Array.isArray(chs) && chs.length === 2, 'API.channels da lista do QR = 2 canais (grupo Filmes com /s/3 e /s/acao vira filme)');
ok((await env.sandbox.API.movies()).length === 2 && (await env.sandbox.API.series()).length === 0, 'API.movies=2 (grupo Filmes) e series=0');
let terms = await env.sandbox.API.termsGet();
ok(terms.version === '1', 'termsGet version = termsVersion');
ok((await env.sandbox.API.brand()).logo === null && (await env.sandbox.API.trending()).length === 0, 'brand/trending neutros');
ok((await env.sandbox.API.epg('u', [])).ok === undefined && Array.isArray(await env.sandbox.API.epgDay('u', 1, 0, 1)), 'epg/epgDay neutros');
let perr = null;
try { await env.sandbox.API.profiles(); } catch (e) { perr = e; }
ok(perr && perr.status === 404, 'API.profiles rejeita (perfis locais)');
let serr = null;
try { await env.sandbox.API.episodes('nao-existe'); } catch (e) { serr = e; }
ok(serr && /não encontrada/.test(serr.message), 'API.episodes id invalido rejeita');

// lista rica via URL
env.sandbox.__xhr = { status: 200, body: rich };
const addR = NT.addListFromRaw(rich, { source: 'url', url: 'http://rico.tv/lista.m3u' });
env.sandbox.Store.set('pl', addR.list.id);
const catApi = await env.sandbox.API.channels();
ok(catApi.length === 2 && (await env.sandbox.API.movies()).length === 2 && (await env.sandbox.API.series()).length === 4, 'API le do catalogo da lista ativa');
const eps = await env.sandbox.API.episodes(bb.id);
ok(eps.length === 3 && eps[0].id === bb.id + 'e1-1', 'API.episodes da serie');

// refresh atualiza a lista ativa
env.sandbox.__xhr = { status: 200, body: rich + '#EXTINF:-1 group-title="CANAIS",Canal Novo\nhttp://s/live/3.ts\n' };
let rf = await env.sandbox.API.listRefresh();
ok(rf.ok === true && (await env.sandbox.API.channels()).length === 3, 'listRefresh busca de novo e atualiza catalogo');
env.sandbox.__xhr = { status: 500, body: '' };
let rfe = null;
try { await env.sandbox.API.listRefresh(); } catch (e) { rfe = e; }
ok(rfe && /HTTP 500/.test(rfe.message), 'listRefresh erro HTTP propaga');

// remove
let rm = await env.sandbox.API.listRemove(addR.list.id);
ok(rm.ok && rm.lists.length === 2 && !rm.signed_out, 'listRemove com outras listas -> ok');
rm = await env.sandbox.API.listRemove(id1);
rm = await env.sandbox.API.listRemove(id2);
ok(rm.signed_out === true && rm.lists.length === 0, 'listRemove da ultima -> signed_out');

// ---------- overflow de quota: sem truncar lista ----------
const bigEnv = makeEnv({ quota: 200000 });
const big = '#EXTM3U\n' + Array.from({ length: 3000 }, (_, i) => `#EXTINF:-1 group-title="G${i % 6}",Canal ${i}\nhttp://s/live/${i}.ts`).join('\n') + '\n';
const b1 = bigEnv.NT.addListFromRaw(big, { source: 'qr' });
ok(b1.list && b1.list.raw.length === big.trim().length, 'lista grande inteira em memoria');
const b2 = bigEnv.NT.addListFromRaw(sample, { source: 'qr' });
const allBig = bigEnv.NT.getLists();
ok(allBig.length === 2, 'as duas listas continuam disponiveis (1 em disco, 1 em memoria)');
ok(allBig.some(l => l.raw === big.trim()) && allBig.some(l => l.raw === sample.trim()), 'conteudo integral preservado (sem corte)');
const bcat = bigEnv.NT.buildCatalog(bigEnv.NT.currentList() ? bigEnv.NT.getLists().find(l => l.raw === big.trim()).raw : '');
ok(bcat.channels.length === 3000, 'catalogo com 3000 canais completo');

// ---------- lista de link maior que o armazenamento: guarda so o link e baixa de novo ao reabrir ----------
const shared = {};
const bigUrlEnv = makeEnv({ quota: 100000, ls: shared });
const bigUrl = bigUrlEnv.NT.addListFromRaw(big, { source: 'url', url: 'http://grande.tv/lista.m3u' });
ok(bigUrl.list && bigUrl.persisted === false && bigUrl.list.raw.length === big.trim().length, 'lista grande por link: inteira em memoria (sem corte)');
const disk1 = JSON.parse(shared['ntmax.lists.v2']);
ok(disk1.lists.length === 1 && disk1.lists[0].metaOnly === true && disk1.lists[0].url === 'http://grande.tv/lista.m3u' && disk1.lists[0].raw === undefined, 'armazenamento guarda so o link (metaOnly), sem o texto da lista');
ok(bigUrlEnv.NT._memOnly().length === 1 && bigUrlEnv.NT.getLists()[0].raw === big.trim(), 'sessao atual enxerga a lista inteira da memoria (sem duplicar)');
// "reabre o app": novo ambiente lendo o mesmo armazenamento
const reopened = makeEnv({ quota: 100000, ls: shared });
await new Promise(r => setImmediate(r));
ok(reopened.NT._pendingHydrate().length === 1, 'ao reabrir, a lista que so tinha link fica pendente de baixar');
ok(reopened.NT.getLists().length === 1 && typeof reopened.NT.getLists()[0].raw !== 'string' && reopened.NT.getLists()[0].url === 'http://grande.tv/lista.m3u', 'ao reabrir, a lista aparece (so com o link) antes de baixar');
reopened.sandbox.XMLHttpRequest = makeFakeXHR(reopened.sandbox);
reopened.sandbox.Store.set('token', 'm3u-test');
reopened.sandbox.__xhr = { status: 200, body: big };
const hyd = await reopened.NT._hydrateMissing();
ok(hyd === true && reopened.NT.getLists().length === 1 && reopened.NT.getLists()[0].raw === big.trim(), 'hidratacao baixa o link e restaura a lista inteira');
ok(reopened.NT._pendingHydrate().length === 0 && reopened.NT.getLists()[0].metaOnly === undefined, 'depois de hidratar nao sobra pendencia nem metaOnly');
ok(reopened.sandbox.__signedIn === 1, 'depois de hidratar, avisa o app para recarregar');
const hyd2 = await reopened.NT._hydrateMissing();
ok(hyd2 === false && reopened.sandbox.__signedIn === 1, 'sem pendencias, hidratacao nao faz nada');
// falha ao baixar nao apaga a lista; tenta de novo na proxima vez
reopened.NT.removeListFrom(reopened.NT.currentList().id);
const shared2 = {};
const failEnv = makeEnv({ quota: 100000, ls: shared2 });
failEnv.NT.addListFromRaw(big, { source: 'url', url: 'http://grande.tv/lista.m3u' });
const reopened2 = makeEnv({ quota: 100000, ls: shared2 });
await new Promise(r => setImmediate(r));
reopened2.sandbox.XMLHttpRequest = makeFakeXHR(reopened2.sandbox);
reopened2.sandbox.Store.set('token', 'm3u-test');
reopened2.sandbox.__xhr = { status: 0, error: true };
const hyd3 = await reopened2.NT._hydrateMissing();
ok(hyd3 === false && reopened2.NT._pendingHydrate().length === 1 && reopened2.sandbox.__signedIn === undefined, 'falha de rede na hidratacao mantem o link guardado para tentar de novo');
reopened2.sandbox.__xhr = { status: 200, body: big };
const hyd4 = await reopened2.NT._hydrateMissing();
ok(hyd4 === true && reopened2.NT.getLists()[0].raw === big.trim(), 'nova tentativa de hidratacao funciona');

// ---------- intencao pendente: sobrevive a recarga da pagina e retoma no boot ----------
{
  const lsP = {};
  const e1 = makeEnv({ ls: lsP });
  ok(e1.NT._readPendingIntent() === null, 'sem intencao pendente no comeco');
  const n1 = e1.NT._setPendingIntent({ kind: 'm3u', id: 'a', url: 'http://x/a.m3u' });
  const n2 = e1.NT._setPendingIntent({ kind: 'm3u', id: 'b', url: 'http://x/b.m3u' });
  ok(!!n1 && !!n2 && n1 !== n2, 'cada intencao gera um nonce proprio');
  e1.NT._clearPendingIntent(n1);
  ok(e1.NT._readPendingIntent() && e1.NT._readPendingIntent().id === 'b', 'clear com nonce antigo nao apaga a intencao mais nova');
  e1.NT._clearPendingIntent(n2);
  ok(e1.NT._readPendingIntent() === null, 'clear com o nonce atual apaga');
  e1.NT._setPendingIntent({ kind: 'xtream', id: 'c', base: 'http://s', user: 'u' });
  ok(e1.NT._readPendingIntent() === null, 'intencao xtream sem senha e ignorada');
  e1.NT._setPendingIntent({ kind: 'm3u', id: 'lPend1', url: 'http://grande.tv/lista.m3u' });

  // "recarrega a pagina": novo ambiente com o mesmo armazenamento e a ponte nativa
  const starts = [];
  const e2 = makeEnv({ ls: lsP });
  ok(e2.NT._readPendingIntent() && e2.NT._readPendingIntent().id === 'lPend1', 'recarga: intencao continua guardada fora da lista');
  ok(e2.NT.getLists().length === 0, 'recarga: nada foi salvo como lista ainda');
  e2.sandbox.NtIngest = {
    start: (k, id, a) => { starts.push([k, id, a]); return JSON.stringify({ ok: true, job: 'job1', attached: true }); },
    has: () => '0', remove: () => {}, readChunk: () => '', cancel: () => {},
  };
  const pr = e2.NT._resumePending();
  await new Promise(r => setImmediate(r));
  ok(starts.length === 1 && starts[0][0] === 'm3u' && starts[0][1] === 'lPend1' && starts[0][2] === 'http://grande.tv/lista.m3u', 'retomada reabre o mesmo download (attach)');
  e2.sandbox.__ntIngestDone({ job: 'job1', ok: true, items: 4, bytes: 123, counts: { channels: 2, movies: 1, series: 1 }, ms: 50 });
  const resumed = await pr;
  ok(resumed === true && e2.NT.getLists().length === 1 && e2.NT.getLists()[0].id === 'lPend1', 'download retomado termina e salva a lista');
  ok(e2.NT._readPendingIntent() === null, 'depois de terminar, a intencao pendente e apagada');
}

console.log(fails ? `\n${fails} FALHAS` : '\nTODOS OS TESTES PASSARAM');
process.exit(fails ? 1 : 0);
