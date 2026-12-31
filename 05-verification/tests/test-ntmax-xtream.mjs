// Testes unitarios (sandbox vm) do suporte Xtream no ntmax.js + integracao com o DevCat original.
// Usa um XHR falso com respostas sinteticas do player_api.php (nenhuma rede, nenhuma lista real).
import fs from 'node:fs';
import vm from 'node:vm';

const here = new URL('.', import.meta.url);
const read = p => fs.readFileSync(new URL('../../04-build/apktool/assets/www/js/' + p, here), 'utf8');
const codeNt = read('ntmax.js'), codeCreds = read('creds.js'), codeDev = read('devcat.js');

const BASE = 'http://painel.exemplo.com:8080';
const USER = 'usuario_teste', PASS = 'senha_teste';
const Q = BASE + '/player_api.php?username=' + USER + '&password=' + PASS + '&action=';

function xtData(opts = {}) {
  const auth = opts.auth || { user_info: { username: USER, password: PASS, auth: 1, status: 'Active', exp_date: '1790000000' } };
  const data = {
    [BASE + '/player_api.php?username=' + USER + '&password=' + PASS]: auth,
    [Q + 'get_live_categories']: [{ category_id: '10', category_name: 'CANAIS | Esportes' }, { category_id: '20', category_name: 'Filmes | Ação' }, { category_id: '30', category_name: 'CANAIS' }],
    [Q + 'get_live_streams']: [{ stream_id: 101, name: 'Canal X', stream_icon: 'http://img/x.png', category_id: '10' }, { stream_id: 102, name: 'Canal Sem Cat', stream_icon: '', category_id: '999' }],
    [Q + 'get_vod_categories']: [{ category_id: '1', category_name: 'Filmes | Ação' }, { category_id: '2', category_name: 'VOD' }],
    [Q + 'get_vod_streams']: [
      { stream_id: 501, name: 'Filme Teste (2020)', year: '2019', stream_icon: 'http://img/f.jpg', container_extension: 'mkv', plot: 'Sinopse', added: '1700000000', category_id: '1' },
      { stream_id: 502, name: 'Outro Filme', year: '', container_extension: '', plot: '', added: '', category_id: '2' },
    ],
    [Q + 'get_series_categories']: [{ category_id: '7', category_name: 'Séries | Drama' }],
    [Q + 'get_series']: [{ series_id: 900, name: 'Serie Teste (2021)', cover: 'http://img/s.jpg', plot: 'Plot S', last_modified: '1700000100', added: '1600000000', category_id: '7' }],
    [Q + 'get_series_info&series_id=900']: {
      episodes: {
        1: [{ id: '9001', episode_num: 1, title: 'Piloto', season: 1, container_extension: 'mkv' }, { id: '9002', episode_num: 2, title: 'Segundo', season: 1, container_extension: 'mp4' }],
        2: [{ id: '9003', episode_num: 1, title: 'Volta', season: 2, container_extension: 'mkv' }],
      },
      info: { plot: 'Sinopse da serie', movie_image: 'http://img/s2.jpg' },
    },
    [Q + 'get_vod_info&vod_id=501']: { info: { plot: 'Detalhe do filme', movie_image: 'http://img/f2.jpg', duration_secs: '5400' }, episodes: [] },
  };
  for (const k of Object.keys(opts.override || {})) data[k] = opts.override[k];
  return data;
}

function makeEnv(opts = {}) {
  const ls = opts.ls || {};
  const st = {};
  let data = xtData(opts);
  const logs = [];
  const sandbox = {
    console: { log: (...a) => { logs.push(a.join(' ')); }, warn() {}, error() {} },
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
    Store: { get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; }, del: k => { delete st[k]; } },
    Screens: { termsVersion: '1' },
    App: { setMenu() {}, tick() {}, signedIn() { sandbox.__signedIn = (sandbox.__signedIn || 0) + 1; }, listAdded() {} },
    Nav: { reset() {}, first() {}, current: () => null },
    CONFIG: { APP_VERSION: '0.7.3' },
  };
  sandbox.document = { readyState: 'loading', addEventListener() {}, getElementById: () => null };
  sandbox.addEventListener = () => {};
  sandbox.window = sandbox;
  sandbox.XMLHttpRequest = class FakeXHR {
    open(m, u) { this.method = m; this.url = u; }
    setRequestHeader() {}
    send() {
      if (opts.netFail && opts.netFail(this.url)) { this.status = 0; this.responseText = ''; this.onerror(); return; }
      if (opts.timeout && opts.timeout(this.url)) { this.status = 0; this.responseText = ''; this.ontimeout(); return; }
      if (opts.http500 && opts.http500(this.url)) { this.status = 500; this.responseText = ''; this.onload(); return; }
      if (!(this.url in data)) { this.status = 404; this.responseText = '404'; this.onload(); return; }
      const v = data[this.url];
      this.status = 200;
      this.responseText = typeof v === 'string' ? v : JSON.stringify(v);
      this.onload();
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(codeCreds, sandbox);
  vm.runInContext(codeDev, sandbox);
  vm.runInContext(codeNt, sandbox);
  return { sandbox, NT: sandbox.NTMax, ls, st, logs, setData: d => { data = d; }, getData: () => data };
}
const tick = () => new Promise(r => setTimeout(r, 0));

let fails = 0;
function ok(cond, label) { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) fails++; }
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
const loadXt = (nt, input) => new Promise(res => nt.runLoad(input, null, res));

// ---------- detectXtream / normXtreamBase ----------
const nt0 = makeEnv().NT;
ok(eq(nt0.detectXtream(BASE + '/player_api.php?username=' + USER + '&password=' + PASS), { base: BASE, user: USER, pass: PASS }), 'detectXtream: player_api.php?username=&password=');
ok(eq(nt0.detectXtream(BASE + '/get.php?username=' + USER + '&password=' + PASS + '&type=m3u_plus&output=ts'), { base: BASE, user: USER, pass: PASS }), 'detectXtream: get.php (link m3u_plus do Xtream)');
ok(eq(nt0.detectXtream(BASE + '/live/usuario%40teste/senha%2F1/105.ts'), { base: BASE, user: 'usuario@teste', pass: 'senha/1' }), 'detectXtream: link /live/user/pass/id.ts decodificado');
ok(eq(nt0.detectXtream(BASE + '/movie/' + USER + '/' + PASS + '/55.mp4?x=1'), { base: BASE, user: USER, pass: PASS }), 'detectXtream: link /movie/user/pass/id.mp4');
ok(eq(nt0.detectXtream(BASE + '/series/' + USER + '/' + PASS + '/900.mkv'), { base: BASE, user: USER, pass: PASS }), 'detectXtream: link /series/user/pass/id.mkv');
ok(nt0.detectXtream('http://meuservidor.com/lista.m3u') === null, 'detectXtream: link M3U comum nao e Xtream');
ok(nt0.detectXtream('http://meuservidor.com/lista.m3u?username=a') === null, 'detectXtream: .m3u com query parcial nao e Xtream');
ok(nt0.normXtreamBase('painel.exemplo.com:8080/') === 'http://painel.exemplo.com:8080', 'normXtreamBase: adiciona http e tira barra final');
ok(nt0.normXtreamBase('HTTPS://Painel.Exemplo.com/player_api.php?x=1') === 'https://Painel.Exemplo.com', 'normXtreamBase: mantem https e caminho, tira player_api.php/query');
ok(nt0.normXtreamBase(BASE + '/get.php/') === BASE, 'normXtreamBase: tira get.php');
ok(nt0.normXtreamBase(BASE + '/xmltv.php') === BASE, 'normXtreamBase: tira xmltv.php');
ok(nt0.normXtreamBase('http://localhost:8080/') === 'http://localhost:8080', 'normXtreamBase: localhost permitido');
ok(nt0.normXtreamBase('ftp://painel.exemplo.com') === '' && nt0.normXtreamBase('sem host') === '' && nt0.normXtreamBase('http://a b c') === '', 'normXtreamBase: rejeita protocolo/host invalido');

// ---------- login Xtream pelo link (get.php) -> catalogo + DevCat ----------
const env = makeEnv();
const NT = env.NT;
let logs = [];
const origLog = env.sandbox.console.log;
env.sandbox.console.log = (...a) => { logs.push(a.join(' ')); origLog(...a); };
const r1 = await loadXt(NT, BASE + '/get.php?username=' + USER + '&password=' + PASS + '&type=m3u_plus');
ok(r1.ok && r1.prepared && r1.source === 'xtream' && r1.count === 5 && r1.list.title === 'painel.exemplo.com · Xtream', 'runLoad(get.php) vira lista Xtream (2 canais + 2 filmes + 1 serie = 5)');
const lists = NT.getLists();
ok(lists.length === 1 && lists[0].kind === 'xtream' && lists[0].base === BASE && lists[0].user === USER && lists[0].pass === PASS && lists[0].host === 'painel.exemplo.com', 'lista Xtream salva com base/usuario/senha/host');
ok(lists[0].native === false && lists[0].source === 'xtream' && lists[0].raw === undefined && lists[0].url === undefined, 'registro Xtream nao guarda raw nem url');
ok(lists[0].counts && lists[0].counts.channels === 2 && lists[0].counts.movies === 2 && lists[0].counts.series === 1, 'counts channels=2 movies=2 series=1');
ok(NT.metaOf(lists[0]).title === 'painel.exemplo.com · Xtream' && NT.buildMe().mode === 'list', 'metaOf/buildMe usam o titulo Xtream');

const cat = await new Promise(res => NT.api.channels().then(ch => NT.api.movies().then(mv => NT.api.series().then(sr => res({ ch, mv, sr })))));
ok(cat.ch.length === 2 && cat.ch[0].id === 'c101' && cat.ch[0].type === 'live' && cat.ch[0].number === 101 && cat.ch[0].name === 'Canal X' && cat.ch[0].genre === 'Esportes' && cat.ch[0].gi === 0 && cat.ch[0].poster === 'http://img/x.png', 'canal 101 mapeado como o DevCat (numero 101, categoria sem prefixo)');
ok(cat.ch[0].stream === BASE + '/live/' + USER + '/' + PASS + '/101.ts' && cat.ch[0].now === '' && cat.ch[0].next === '' && cat.ch[0].progress === 0, 'stream do canal e campos now/next/progress');
ok(cat.ch[1].id === 'c102' && cat.ch[1].number === 102 && cat.ch[1].genre === 'Outros' && cat.ch[1].gi === 100000, 'canal sem categoria vira Outros / gi 100000');
ok(cat.mv.length === 2 && cat.mv[0].id === 'm501' && cat.mv[0].type === 'movie' && cat.mv[0].title === 'Filme Teste' && cat.mv[0].year === 2020 && cat.mv[0].genre === 'Ação' && cat.mv[0].gi === 0, 'filme 501: ano do nome vence, titulo limpo, categoria sem prefixo');
ok(cat.mv[0].stream === BASE + '/movie/' + USER + '/' + PASS + '/501.mkv' && cat.mv[0].plot === 'Sinopse' && cat.mv[0].added === 1700000000 && cat.mv[0].poster === 'http://img/f.jpg', 'filme 501: stream/plot/added/poster');
ok(cat.mv[1].title === 'Outro Filme' && cat.mv[1].year === null && cat.mv[1].genre === 'VOD' && cat.mv[1].gi === 1 && cat.mv[1].stream === BASE + '/movie/' + USER + '/' + PASS + '/502.mp4' && cat.mv[1].added === 0, 'filme 502: sem ano, extensao padrao mp4, added 0');
ok(cat.sr.length === 1 && cat.sr[0].id === 's900' && cat.sr[0].type === 'series' && cat.sr[0].title === 'Serie Teste' && cat.sr[0].name === 'Serie Teste (2021)' && cat.sr[0].year === 2021 && cat.sr[0].genre === 'Drama' && cat.sr[0].gi === 0, 'serie 900 mapeada (id s900, nome/titulo/ano/categoria)');
ok(cat.sr[0].poster === 'http://img/s.jpg' && cat.sr[0].plot === 'Plot S' && cat.sr[0].added === 1700000100 && cat.sr[0].episodes.length === 0 && cat.sr[0].seasons === 0, 'serie 900: poster/plot/added e episodios vazios (carrega depois)');
ok(cat.sr[0]._xt && cat.sr[0]._xt.api === Q && cat.sr[0]._xt.base === BASE && cat.sr[0]._xt.user === USER && cat.sr[0]._xt.pass === PASS && cat.sr[0]._xt.id === '900', '_xt completo {api, base, user, pass, id}');
ok(!logs.some(l => l.indexOf(PASS) >= 0) && !logs.some(l => l.indexOf(USER) >= 0), 'logs nao expoem usuario/senha Xtream');
ok(logs.some(l => /catalog built channels=2 movies=2 series=1/.test(l)), 'log catalog built channels=2 movies=2 series=1');
ok(logs.some(l => /devcat source xtream host=painel\.exemplo\.com/.test(l)), 'log devcat source xtream host');

// ---------- DevCat: fontes + episodios + info ----------
ok(env.sandbox.DevCat.used() === true, 'DevCat.used() true depois de montar o catalogo Xtream');
const sources = env.sandbox.DevCat.sources();
ok(sources.length === 1 && sources[0].api === Q && sources[0].base === BASE && sources[0].user === USER && sources[0].pass === PASS, 'DevCat.restore recebeu a fonte com api/base/user/pass');
ok(env.sandbox.DevCat.srcOf(cat.mv[0].stream) && env.sandbox.DevCat.srcOf(cat.mv[0].stream).base === BASE, 'DevCat.srcOf reconhece o stream do filme');

const srItem = cat.sr[0];
const eps = await new Promise((res, rej) => env.sandbox.DevCat.episodes(srItem).then(res, rej));
ok(eps.episodes.length === 3 && eps.seasons === 2, 'DevCat.episodes carrega 3 episodios / 2 temporadas');
ok(eq(eps.episodes.map(e => [e.id, e.title, e.season, e.number]), [['e9001', 'Episódio 1', 1, 1], ['e9002', 'Episódio 2', 1, 2], ['e9003', 'Episódio 1', 2, 1]]), 'episodios ordenados por temporada/numero e titulo Episódio N');
const cu = u => env.sandbox.Creds.url(u);
ok(cu(eps.episodes[0].stream) === BASE + '/series/' + USER + '/' + PASS + '/9001.mkv' && cu(eps.episodes[1].stream) === BASE + '/series/' + USER + '/' + PASS + '/9002.mp4' && cu(eps.episodes[2].stream) === BASE + '/series/' + USER + '/' + PASS + '/9003.mkv' && eps.episodes[0].seriesId === 's900', 'stream dos episodios com usuario/senha/extensao (Creds.url restaura o que Creds.all selou)');
ok(eps.plot === 'Plot S' && eps._xi && eps._xi.info && eps._xi.info.plot === 'Sinopse da serie' && eps._xi.episodes.length === 3 && eps._xi.episodes[0].id === '9001' && eps._xi.episodes[0].title === 'Piloto', '_xi.info/_xi.episodes preenchidos e plot da serie preservado (nao sobrescreve plot existente)');
const infoS = await new Promise(res => NT.api.info('series', '', '', '', srItem).then(res, () => res({ __rej: true })));
ok(infoS && !infoS.__rej && infoS.info && infoS.info.plot === 'Sinopse da serie' && infoS.episodes.length === 3, 'API.info(series, item) usa DevCat.info e devolve info + episodios');
const infoM = await new Promise(res => NT.api.info('movie', '', '', '', cat.mv[0]).then(res, () => res({ __rej: true })));
ok(infoM && !infoM.__rej && infoM.info && infoM.info.plot === 'Detalhe do filme' && infoM.info.duration_secs === '5400' && Array.isArray(infoM.episodes), 'API.info(movie, item) usa DevCat.info (get_vod_info)');

// ---------- refresh / remover ----------
const before = NT.getLists()[0].updatedAt;
await new Promise(r => setTimeout(r, 15));
const rf = await NT.api.listRefresh();
ok(rf.ok === true && NT.getLists()[0].updatedAt > before, 'API.listRefresh no Xtream busca de novo e atualiza a lista');
const meBefore = await NT.api.me();
ok(meBefore.lists.length === 1 && NT.getLists()[0].kind === 'xtream', 'API.me mantem a lista Xtream');
const rm = await NT.api.listRemove(NT.getLists()[0].id);
ok(rm.signed_out === true && env.sandbox.DevCat.used() === false, 'remover a ultima lista Xtream faz signed_out e limpa o DevCat');

// ---------- erros de login/servidor ----------
async function errOf(opts, input) {
  const e = makeEnv(opts);
  const r = await new Promise(res => e.NT.runLoad(input || BASE + '/get.php?username=' + USER + '&password=' + PASS, null, res));
  return { r, e };
}
let er = await errOf({ auth: { user_info: { auth: 0, status: 'Active' } } });
ok(!er.r.ok && /Usuario ou senha Xtream incorretos/.test(er.r.msg), 'auth 0 -> usuario/senha incorretos');
er = await errOf({ auth: { user_info: { auth: 1, status: 'Expired' } } });
ok(!er.r.ok && /nao esta ativa/.test(er.r.msg), 'status Expired -> conta inativa');
er = await errOf({ auth: { user_info: { auth: 1, status: 'Banned' } } });
ok(!er.r.ok && /nao esta ativa/.test(er.r.msg), 'status Banned -> conta inativa');
er = await errOf({ auth: { user_info: [] } });
ok(!er.r.ok && /incorretos/.test(er.r.msg), 'user_info [] -> credenciais incorretas');
er = await errOf({ auth: { foo: 1 } });
ok(!er.r.ok && /nao respondeu como Xtream/.test(er.r.msg), 'json sem user_info -> nao e Xtream');
er = await errOf({ auth: '<html>oi</html>' });
ok(!er.r.ok && /nao respondeu como Xtream/.test(er.r.msg), 'html no login -> nao e Xtream');
er = await errOf({ http500: u => u.indexOf('player_api.php') >= 0 && u.indexOf('action=') < 0 });
ok(!er.r.ok && /respondeu com erro 500/.test(er.r.msg), 'HTTP 500 no login -> erro 500');
er = await errOf({ netFail: () => true });
ok(!er.r.ok && /Nao consegui conectar ao servidor Xtream/.test(er.r.msg), 'falha de rede -> mensagem de conexao');
er = await errOf({ timeout: () => true });
ok(!er.r.ok && /demorou para responder/.test(er.r.msg), 'timeout -> servidor demorou');
const emptyData = xtData();
for (const k of Object.keys(emptyData)) if (/get_(live|vod|series)(_streams)?$/.test(k)) emptyData[k] = [];
const envE = makeEnv();
envE.setData(emptyData);
const re = await new Promise(res => envE.NT.runLoad(BASE + '/get.php?username=' + USER + '&password=' + PASS, null, res));
ok(!re.ok && /Nenhum canal, filme ou serie/.test(re.msg), 'conta vazia -> nenhum item encontrado');
ok(envE.logs.some(l => /input len=\d+ kind=xtream/.test(l)), 'log registra input kind=xtream');

// ---------- metaOnly (localStorage cheio) preserva credenciais para baixar de novo ----------
const envFree = makeEnv();
const rf0 = await new Promise(res => envFree.NT.runLoad(BASE + '/get.php?username=' + USER + '&password=' + PASS, null, res));
const l0 = envFree.NT.getLists()[0];
const fullLen = envFree.ls['ntmax.lists.v2'].length;
const metaRec = { id: l0.id, title: l0.title, host: l0.host, base: l0.base, user: l0.user, pass: l0.pass, kind: 'xtream', source: 'xtream', updatedAt: l0.updatedAt, metaOnly: true };
const metaLen = JSON.stringify({ v: 2, lists: [metaRec] }).length;
const quota = Math.floor((fullLen + metaLen) / 2);
ok(rf0.ok && rf0.persisted === true && fullLen > metaLen && metaLen < quota && quota < fullLen, 'calibracao do teste de quota: registro completo (' + fullLen + ') > quota (' + quota + ') > metaOnly (' + metaLen + ')');
const envQ = makeEnv({ quota });
const rq = await new Promise(res => envQ.NT.runLoad(BASE + '/get.php?username=' + USER + '&password=' + PASS, null, res));
ok(rq.ok && rq.persisted === false, 'quota pequena: lista Xtream fica so na memoria (persisted=false)');
const rawStore = JSON.parse(envQ.ls['ntmax.lists.v2']);
ok(rawStore.lists.length === 1 && rawStore.lists[0].metaOnly === true && rawStore.lists[0].kind === 'xtream' && rawStore.lists[0].base === BASE && rawStore.lists[0].user === USER && rawStore.lists[0].pass === PASS, 'sobra no storage o metaOnly do Xtream (base/user/pass)');
const envR = makeEnv({ ls: { 'ntmax.lists.v2': envQ.ls['ntmax.lists.v2'] } });
ok(envR.NT._pendingHydrate().length === 1 && envR.NT._pendingHydrate()[0].kind === 'xtream', 'ao reabrir, a lista Xtream metaOnly entra na hidratacao');
ok(envR.NT.buildMe().lists.length === 1 && envR.NT.buildMe().lists[0].title === 'painel.exemplo.com · Xtream', 'buildMe mostra a lista Xtream pendente');

// ---------- lista M3U comum nao e afetada pelo detectXtream ----------
const envM = makeEnv();
const rm3u = await new Promise(res => envM.NT.handleInput('http://meuservidor.com/lista.m3u', res));
ok(!rm3u.ok && /HTTP 404/.test(rm3u.msg) && envM.logs.some(l => /input len=\d+ kind=url/.test(l)), 'lista M3U comum continua no caminho M3U (404 do XHR falso)');

console.log(fails === 0 ? '\nTODOS OS TESTES PASSARAM' : ('\nFALHAS: ' + fails));
process.exit(fails === 0 ? 0 : 1);
