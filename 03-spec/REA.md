# REA — arquitetura do aplicativo alvo 0.7.3 e do NTMax

Fontes: `01-evidence/apk-alvo/*`, `02-rea/apktool-base/`, `02-rea/jadx-base/` e as versões
desobfuscadas em `04-build/rework/deobf/` (`app.pretty.js`, `screens.pretty.js`).
Separado em **observado**, **inferido** e **não verificado**.

## 1. Estrutura do APK original (observado)

- Pacote `br.com.comboflix.tv`, label original do alvo, versionCode 703 / versionName 0.7.3,
  minSdk 32, targetSdk 36. Activity única `br.com.comboflix.tv.MainActivity` (LAUNCHER e
  LEANBACK_LAUNCHER, `sensorLandscape`, PiP, `usesCleartextTraffic=true`).
- Permissões originais: INTERNET, ACCESS_NETWORK_STATE, WAKE_LOCK, CHECK_LICENSE (sem CAMERA).
- `classes.dex` (7,59 MB) com o app em Kotlin/Java; proteção Google Play **PairIP**
  (`com.pairip.application.Application` + `LicenseActivity`), removida no rebuild.
- Split `config.x86_64` com `libvlc.so`, `libvlcjni.so`, `libc++_shared.so` (player nativo VLC).
- `assets/www/` — a interface é uma **WebView** com HTML/CSS/JS próprios:
  `index.html`, `config.xml`, `css/pwa.css`, `js/{config,creds,device,api,listcache,devcat,demo-data,screens,app,mobile,player,web,pwa,tvlista,compat}.js`, imagens e fontes.

## 2. Boot e estado (observado em `app.pretty.js`)

1. `window load` → `App.init` → `ci()`.
2. Termo de uso: `API.termsGet()` / `API.terms()` (auto-aceito se a versão já foi aceita).
3. Decisão `c3()`: se `Store.get('token')` existe → `App.signedIn(token)`; senão →
   `Screens.login()`.
4. `App.signedIn` (`bz`, linha ~1911): para polling, salva token, `Screens.applyBrand()`, carrega
   `me`, `profiles`, `lists`, `brand`, `trending`; define `pl` = primeira lista; renderiza a home.
5. Teclado: `keydown` global (`c5`) chama o bridge Android quando a tela é de login (`cb`) e
   `Screens.liveSync()` nas demais.
6. `#topbar.fs` fica oculta e aparece em "peek" quando o foco entra nela pelo D-pad
   (`app.css:1699-1700`, `app.pretty.js:2416`) — comportamento original, não é defeito.

## 3. Camada de dados do original (observado)

- `window.API` (em `api.js`) concentra chamadas ao backend: `login`, `requestCode/checkCode`,
  `tvStatus/tvLogin`, `termsGet/terms`, `me`, `listAdd`, `listRefresh`, `listRemove`,
  `profiles/profileSave/profileDelete/profileUse/profilePing/profileRelease`, `brand`,
  `trending`, `channels`, `movies`, `series`, `episodes`, `info`, `infoExtra`, `person`,
  `epg/epgDay`, `football`, `liveTicket`, `logout`.
- Persistência local via `Store` (localStorage): `token`, `pl` (lista ativa), perfis,
  favoritos, histórico etc.
- `Screens` (em `screens.js`) desenha as telas: login, termo, perfis ("Quem está assistindo?"),
  Início, Ao vivo, Filmes, Séries, Futebol, detalhe de filme/série, Configurações, "Minhas
  listas", "Modo da tela", "Player e buffer", etc.
- **Fluxo de listas** (observado em `app.pretty.js`): Conta → "Minhas listas" (`h('lists')` →
  `bh()` → `Screens.listsScreen(bb)` + `API.me()`). Em "Minhas listas": "＋ Adicionar lista"
  → `h('list-add')` → `Screens.listAddScreen()`; "⟳ Atualizar lista em uso" → `API.listRefresh()`
  e toast "Lista atualizada: N canais, M filmes e K séries."; tocar numa linha (`ml-pick`) →
  diálogo com "Usar esta lista" (`acc-list` → `Store.set('pl', id)` + `Screens.loadAll()` + toast
  "Lista trocada.") e "Sair desta lista" (`ml-out` → confirma → `API.listRemove(id)`; se for a
  última, `Store.del('token')` + volta para `Screens.login()` com o toast "Você saiu da lista.
  Entre com outra."). `App.listAdded(res)` (usado após adicionar) volta uma tela (`i()`), aplica
  `Store.set('pl', res.id)` + `Screens.loadAll()` e mostra "Lista adicionada e em uso.".

## 4. O que o NTMax mudou (observado no build)

| Camada | aplicativo alvo | NTMax |
|---|---|---|
| Manifest | package `br.com.comboflix.tv`, PairIP, sem CAMERA | package `com.ntmax.tv`, sem PairIP, + `CAMERA` e `uses-feature camera` (não obrigatória); `android:theme="@style/NTMaxTheme"` (tema novo: fundo `#070709` + splash do sistema Android 12+ com o ícone do app); `uses-sdk` explícito com `minSdkVersion 23` / `targetSdkVersion 36` (original: minSdk 32) |
| Activity | `MainActivity` com `WebChromeClient` padrão | `MainActivity` instancia `br.com.comboflix.tv.NtChrome` e registra `br.com.comboflix.tv.NtLinkBridge` no WebView com o nome `NtLink` (ambos no `classes2.dex`); pede permissão de câmera no onCreate |
| `NtChrome` (Java, `04-build/native/src`) | — | filtra logs `[NTMax]` (espelha o console do WebView na tag `NTMax`), libera apenas `RESOURCE_VIDEO_CAPTURE` em `onPermissionRequest`, pede `CAMERA` em runtime |
| `NtLinkBridge` (Java, `04-build/native/src`) — novo | — | ponte `NtLink` do modo TV: `start()` abre um `ServerSocket` em porta aleatória e devolve `{ok, url:'http://<ip>:<porta>/<token>'}` (token de 32 hex via `SecureRandom`); `GET /<token>` serve a página "Enviar lista para a TV" (form POST com campo `link`, dica do mesmo Wi-Fi); `POST /<token>` entrega o link ao WebView por `evaluateJavascript("window.__ntLink(...)")` e responde "Link enviado!"; `stop()` desliga. Erros: 404 (token errado → "Endereco expirado"), 400 (vazio), 405 (método), 413 (>512 KB). Cabeçalhos `text/html; charset=utf-8`, `no-store`, `nosniff`; logs só com porta e tamanho do link |
| Web | `index.html`, JS do app | + `css/ntmax.css`, `js/ntmax.js`, `js/vendor/jsQR.js` (+ licença), logo NTMax; marcação da abertura (`#nt-splash`) no `index.html`; carrega `js/vendor/qrcode.js` (já vinha no aplicativo alvo, sem alteração) para desenhar o QR na tela da TV |
| Telas | todas | `Screens.login` e `Screens.listAddScreen` ("Adicionar lista") substituídas; **o resto das telas é o código original**, inclusive `Screens.listsScreen` ("Minhas listas"), os diálogos e os toasts de lista |
| Dados | `window.API` → backend RQB | `window.API` substituída por adaptador local (lê a lista M3U no aparelho) |
| Marca | marca original do alvo | textos de marca trocados para "NTMax" nos JS/HTML/strings/XML; logos e ícones próprios |
| Nativo | só `classes.dex` + libs x86_64 | + `classes2.dex` (NtChrome + NtLinkBridge, 16.720 bytes) + libs libVLC `x86_64` (do split original) + `arm64-v8a` e `armeabi-v7a` (VLC 3.7.1 oficial, VideoLAN) |

## 5. Adaptador local (`04-build/apktool/assets/www/js/ntmax.js`, observado)

- **Abertura (splash)**: o `index.html` traz o overlay `#nt-splash` (logo NTMax, frase, barra e
  luzes); o controlador em `ntmax.js` espera a primeira tela real ficar pronta, segura no mínimo
  2 s (~0,6 s de transição de saída, guarda de 15 s), adiciona `nts-out` e remove o nó; registra
  `[NTMax] splash off` no console. No Android 12+ o tema `NTMaxTheme` (`res/values/styles.xml`)
  usa o fundo `#070709` + ícone do app como splash do sistema antes do WebView aparecer.
- **Entrada**: `Screens.login` com câmera (jsQR a cada ~250 ms) + campo de link; aceita texto M3U
  cru, base64 de M3U, ou URL http(s). `handleInput` decide entre QR (texto/base64) e link.
- **Download**: `fetchText` via XMLHttpRequest com timeout de **180 s**; erros distintos para
  HTTP ≠ 2xx, falha de rede, timeout (mensagem com os segundos), HTML (página, não lista) e
  `.m3u8` de canal (HLS, não lista). Enquanto busca, mostra tempo decorrido ("Buscando e lendo a
  lista… 12s") nas telas de login e de adicionar lista.
- **Catálogo**: `parseM3U` (EXTINF, group-title, tvg-logo, EXTGRP, EXTVLCOPT ignorado) →
  `buildCatalog`: canais ao vivo, filmes (título limpo, ano) e séries (detecta
  `S01E01`, `1x05`, `T01 Ep. 03`, `Episódio 04`, agrupa temporadas/episódios).
- **Armazenamento**: localStorage `ntmax.lists.v2` = `{v:2, lists:[{id,title,host,url,raw,source,updatedAt}]}`.
  - Se a lista inteira couber, salva completa.
  - Se estourar a cota (`QuotaExceededError`), a lista fica **inteira em memória** (`memOnly`,
    sem corte) e, se veio de link, grava só o link (`metaOnly:true`, sem `raw`).
  - Ao reabrir o app, `hydrateMissing()` baixa de novo as listas `metaOnly` em sequência,
    restaura a lista completa e chama `App.signedIn(token, true)` para recarregar a UI. Se falhar,
    o link continua guardado para tentar de novo.
  - Lista vinda só do QR (sem link) que estoura a cota fica apenas em memória naquela sessão
    (não há como baixar de novo).
- **API**: `window.API` responde `me` (listas locais, `max_lists:5`), `listRefresh` (rebaixa do
  link), `listRemove`, `channels/movies/series/episodes`, `termsGet`; perfis são tratados como
  locais (rejeição 404 com mensagem própria); `brand/trending/epg/football` neutros.
- **Nomes na tela**: título de lista vinda do QR = "Lista do QR"; vinda de link =
  `host · arquivo.m3u`.
- **Minhas listas**: a tela, os diálogos e os toasts são os originais (`Screens.listsScreen`);
  o adaptador fornece `me().lists` com `{id,title,host,status:'active',expires_at:null}`. Por
  isso o subtítulo da linha mostra só o host — a lista local não tem `user`/`provider` como as
  listas do backend RQB ("Usuário 628865 · Provedor spr1 · host").
- **Adicionar lista**: `Screens.listAddScreen` sobrescrita em `ntmax.js` monta `#ml-add` com as
  classes originais e, ao concluir, chama `App.listAdded({id, lists, existed})` — o mesmo
  contrato que o `API.listAdd` original usava.
- **Modo TV (QR na TV, envio pelo celular)**: quando o `getUserMedia` falha (ex.: `NotFoundError`
  numa TV sem câmera), `enterTvMode()` chama `NtLink.start()` pelo bridge, troca a caixa da câmera
  pelo QR gerado com `qrcode.js` (`qrImage(url, 280)` → `data:` URL em `#nt-tvqr-img`), mostra a URL
  em `#nt-tvurl` e os 3 passos; registra `tv: qr ready port=N`. O link que chega do celular entra
  por `window.__ntLink(texto)` → `onPhoneLink`: registra `tv: link from phone len=N`, roda o mesmo
  `handleInput` do campo manual; ao concluir (`finishLogin`) chama `stopTvLink()`, que faz
  `NtLink.stop()` e registra `tv: link mode off`. Sem o bridge (`ok:false`/
  indisponível) ou sem Wi-Fi, cai no aviso de câmera indisponível com o campo manual.

## 6. Inferido

- O app original usa o mesmo WebView em celular e TV (`mobile.js`, `tvlista.js`, "Modo da tela").
- Favoritos, "Continuar assistindo" e buscas ficam no `Store` local do WebView (separados por
  lista, conforme o texto da tela "Minhas listas").
- O player usa o bridge Android (`MainActivity$AppBridge`/`NativePlayer`/`VlcBackend`) e o
  libVLC; os modos "Player", "Buffer", "Zoom ao vivo" e "Tempo de abertura" afetam esse bridge.

## 7. Não verificado

- Endpoints e formato do backend RQB (não foi feita engenharia de rede do servidor).
- Funcionamento do player nativo com streams reais no build atual (o APK de 2026-12-29 foi
  aberto no emulador x86_64 em 2026-12-29: instala, mostra a abertura, o login e a câmera; o
  player com stream real não foi exercitado; ver `05-verification/RELATORIO-PARIDADE.md`).
- Comportamento em TV/celular ARM: o APK leva `arm64-v8a` e `armeabi-v7a` oficiais do VLC 3.7.1
  (LibVLC 3.0.23; os 121 métodos JNI são os mesmos do x86_64), mas instalação e player em TV real
  não foram testados (a TV recusou com "Ocorreu um problema ao analisar o pacote." o build só
  x86_64 de 2026-12-28 e depois o build das 19:52, ainda com minSdk 32 = Android 12L; o build das
  20:10 tem minSdk 23 e assinatura v1+v2+v3; o build atual das 20:40 mantém isso e acrescenta o
  QR na TV).
- Leitura real de QR pela câmera (aparelho com câmera apontada para um QR): não observada. O que
  foi verificado: o QR gerado pelo modo TV é decodificado pelo jsQR em Chromium (`repro-tv.mjs`, 38
  PASS) e, no emulador sem câmera `NT_NoCam`, o APK real entra no modo TV, abre a ponte e recebe o
  link por HTTP (`e2e-tv-link.mjs`). **Não verificado:** TV ARM real com celular real na mesma
  rede Wi-Fi (o caso do usuário) e o player em ARM.
