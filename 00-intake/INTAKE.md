# Intake — NTMax

- **Alvo:** **MaxPro** (RQB APPS) — app do link Play Store enviado pelo usuário:
  https://play.google.com/store/search?q=MAX%20PRO%20player&c=apps&hl=pt → 1º resultado "MaxPro" (RQB APPS)
  https://play.google.com/store/apps/details?id=br.com.comboflix.tv&hl=pt
- **Data:** 2026-12-27
- **Pasta:** `C:/Users/djnat/Documents/Qoder/2026-12-27/55f66d27/clones/ntmax`
- **Plataforma:** Android (APK) — método da skill `clonar-programa` adaptado; `new-clone.mjs` recusa APK/IPA
- **Formato:** App nativo (Kotlin/Java, `classes.dex` único) + **WebView** com UI web em `assets/www/` + player nativo **libVLC** (`libvlc.so`, `libvlcjni.so` no split x86_64). Wrapper de proteção Google **PairIP** (`com.pairip.application.Application`).
- **Como vou capturar:** APK puxado do **MuMu Player** (onde o app está instalado) via adb; apktool + jadx + emulador MuMu para captura de UI
- **Idioma/região:** Português (Brasil) — label "Max Pro"
- **Conta usada:** nenhuma (APK extraído do emulador local do usuário)
- **Última atualização:** 2026-12-31 (Xtream por servidor/usuário/senha + download e leitura nativa da lista em streaming `NtIngestBridge` + correção do erro de conexão Xtream 0.7.3i: mensagens específicas, retry TLS e troca http↔https; build final 2026-12-31 00:13; E2E no emulador sem câmera 103 PASS / 0 FAIL em 2026-12-31 03:22–03:35)

## Congelar o alvo

- Origem: instalado no **MuMu Player** (adb `127.0.0.1:16384`, device `SM_P615N`), instalado em 2026-12-27 21:55:26 via `com.android.vending` (Play Store)
- Pacote: `br.com.comboflix.tv` — label `Max Pro` — versionCode `703` — versionName `0.7.3`
- Launcher: `br.com.comboflix.tv.MainActivity` (LAUNCHER + LEANBACK_LAUNCHER; tela em pé, resizeable, suporta PiP)
- minSdk 32 / targetSdk 36 / compileSdk 36; ABI instalada no MuMu: x86_64
- Permissões: INTERNET, ACCESS_NETWORK_STATE, WAKE_LOCK, com.android.vending.CHECK_LICENSE (sem CAMERA)
- Proteção: `com.pairip.application.Application` + `com.pairip.licensecheck.LicenseActivity`
- Splits puxados para `01-evidence/apk-maxpro/`:
  - `br.com.comboflix.tv-0.7.3-base.apk` — 8.813.857 bytes — SHA-256 `17d1be21e7d41b964645520479fa2b19b6b99f189b922822332ae6fde0ad54be`
  - `br.com.comboflix.tv-0.7.3-split_config.hdpi.apk` — 65.824 bytes — SHA-256 `b11741944b1d3494ae8e48119e61cd1830bb9dc1f0e666e7e3de9717297e8774`
  - `br.com.comboflix.tv-0.7.3-split_config.x86_64.apk` — 58.163.558 bytes — SHA-256 `d33216dc5e0090b50c630895aaff21771c89c3019cc1ff208e9574b614355308`
- Sistema operacional e arquitetura: Android 12+ (minSdk 32); captura em Windows_x64 com MuMu Player (x86_64)
- Nota: evidência anterior do `MaxTv.apk` local foi **descartada** pelo usuário e movida para `99-descartado-maxTv-local/`.

## Relação com o alvo (opcional)

- Resposta do usuário: **"Tenho permissão — usar o APK como base"**
- Modo: **posso copiar** (rebrand via apktool/smali + edição de assets/www, origem registrada em `06-delivery/PROVENANCE.md`)
- Observações: usuário mantém projetos próprios NTPlay/NTV/NTFlix; o rebrand segue o mesmo fluxo do NTFlix (apktool + smali + dex custom + assinatura própria).

## Escopo

### P0 (sem isso não serve)

1. Clonar/rebrandear o Max Pro como **NTMax** (nome, package/label, ícone, logo novo).
2. Logo novo: arte do print (cidade neon + símbolo de play) **em vermelho**, com texto **NTMax**.
3. Abrir lista IPTV **M3U via QR Code**: o app abre leitor de QR (câmera) e importa a lista M3U contida no QR ("App lê o QR").
4. Manter todas as telas/fluxos do Max Pro ("clona tudo"). Pedido posterior: **"Mas eu quero que fique igual ao MaxPro"** — só `Screens.login`, `Screens.listAddScreen` e `window.API` são sobrescritos; as outras telas ficam as originais.
5. **Pedido posterior (2026-12-28):** "Criar uma abertura ao iniciar o aplicativo moderno e elegante." — splash próprio (`#nt-splash`) + tema nativo Android 12+ (`NTMaxTheme`).
6. **Pedido posterior (2026-12-29):** instalar o APK numa **TV** ("Na tv esta dando erro ao intalar o apk") — corrigido com libs oficiais do VLC 3.7.1 para ARM (ver "Incidente da TV" abaixo).
7. **Pedido posterior (2026-12-29):** a tela de entrada abriu na TV, mas o usuário relatou **"o qr code nao esta disponivel na tv"** (TV não tem câmera). Opção escolhida pelo usuário: **"QR na TV, envio pelo celular"**, mesma rede Wi-Fi = **"Sim"** — a TV mostra um QR com a URL de uma página local do próprio app; o celular lê o QR, abre a página, cola o link M3U e envia; a TV recebe o link e carrega a lista. Sem servidor externo (ver "QR na TV" abaixo).
8. **Pedido posterior (2026-12-30):** lista presa em "Buscando e lendo a lista…" (192 s na TV) + **"ajustar e add a lista via xtream"** — aba **Xtream** (servidor, usuário e senha) na entrada, em "Adicionar lista" e na página do celular + download/leitura nativa em streaming (`NtIngestBridge`, arquivos `*.jsonl` + `meta.json`) — ver "Lista demorando e Xtream" abaixo.
9. **Pedido posterior (2026-12-31):** a TV continuou com erro de conexão Xtream ("Continua o erro verificar e ajustar") — correção 0.7.3i: mensagens específicas com o host, nova tentativa HTTPS/TLS sem validação de certificado e troca `http↔https` na mesma porta — ver "Erro de conexão Xtream na TV" abaixo.

### P1

- A definir após o inventário de funcionalidades (Fase 4).

### P2

- A definir após o inventário de funcionalidades (Fase 4).

### Fora do escopo

- Instalador Windows `Max Pro Installer.exe` (stub da Microsoft Store, não é o player).
- APK local `MaxTv.apk` (`com.shadeed.maxprotv`) — descartado pelo usuário.

## Incidente da TV (2026-12-29)

- Relato: foto da TV com o diálogo **"Ocorreu um problema ao analisar o pacote."** + "Na tv esta dando erro ao intalar o apk."
- Respostas do usuário: TV = **"Android 12 ou mais novo"**; transferência = **"Enviar arquivos por app/rede"**.
- Causa: o APK de 2026-12-28 (67.334.255 bytes) só tinha libs nativas **x86_64** (arquitetura do MuMu); TVs usam **ARM** → o Android recusa o pacote ao analisar as libs nativas.
- Correção: baixadas de `https://get.videolan.org/vlc-android/3.7.1/` (VideoLAN, oficial) as libs de `arm64-v8a` e `armeabi-v7a` do VLC for Android 3.7.1 (LibVLC 3.0.23), SHA-256 conferido; extraídas para `02-rea/vlc-oficial-extraido/` e empacotadas junto com as x86_64 → `04-build/out/NTMax-0.7.3.apk` (**150.589.991 bytes**, SHA-256 `3dd99d617c992d3be8bb85d5da8aa5c341ddef6a13e75a8523bd861ce475b529`, 2026-12-29 19:52, `native-code: arm64-v8a, armeabi-v7a, x86_64`, `zipalign -c -p 4` OK).
- Verificado: `adb install -r` + 3 aberturas num emulador **x86_64** Android 17 (API 37) `NTG_Test` — instala, abre (abertura → login → câmera `stream ok`), sem crash. **Não verificado em TV ARM real** (sem aparelho disponível).
- **2º relato (mesmo dia):** "Mesmo erro do print que foi mandando" — a TV recusou também o build das 19:52. Causa provável: `minSdkVersion 32` = Android 12L (API 32); a TV está em Android 12.0 (API 31) ou anterior, e o build só tinha assinatura v3.
- **2ª correção:** `apktool.yml` + `<uses-sdk>` no `AndroidManifest.xml` com `minSdkVersion 23` (Android 6.0+) e reassinatura em **v1+v2+v3** → `04-build/out/NTMax-0.7.3.apk` (**150.589.991 bytes**, SHA-256 `d49324086d9c0af6428c9ed6af56cbc6cb1cf8fc5270f0c57c319ffced1b06d0`, 2026-12-29 20:10, `zipalign -c -p 4` OK).
- **Verificado no build das 20:10:** emulador x86_64 Android 17 (API 37) — instala (`Success`, `minSdk=23`) e abre (abertura → login → câmera `stream ok`), sem crash (`05-verification/emulator-x86_64-min23-output.txt`); emulador Android TV 6.0 (API 23, x86) — passou o parse e a assinatura v1, parando só em `INSTALL_FAILED_NO_MATCHING_ABIS` porque o emulador é x86 e o APK não tem libs x86 (`05-verification/emulator-tv23-output.txt`). **Ainda não verificado em TV ARM real.**
- Detalhes: `05-verification/RELATORIO-PARIDADE.md` (F7 e pendência 6), `05-verification/emulator-install-output.txt`, `05-verification/emulator-x86_64-min23-output.txt`, `05-verification/emulator-tv23-output.txt`, `06-delivery/PROVENANCE.md`.

## QR na TV (2026-12-29)

- Relato: o usuário instalou o build das 20:10 na TV, a tela de login apareceu ("Versão 0.7.3",
  aviso "Câmera indisponível: nenhuma camera encontrada…") e ele disse: **"o qr code nao esta
  disponivel na tv"**.
- Pergunta feita: "Como você quer carregar a lista M3U na TV?" → resposta **"QR na TV, envio pelo
  celular"**; mesma rede Wi-Fi da TV: **"Sim"**.
- Solução (própria): quando a tela de entrada não acha câmera (`getUserMedia` falha, ex.:
  `NotFoundError`), o app entra no **modo TV**: mostra um **QR Code** (gerado com o `qrcode.js`
  que já vinha no MaxPro, sem alteração) com a URL `http://<ip-da-TV>:<porta>/<token>` e o texto
  "Enviar pelo celular / Leia o QR com o celular". Quem serve essa página é a classe Java própria
  `NtLinkBridge` (registrada no WebView como `NtLink`), dentro do próprio app: `ServerSocket` em
  porta aleatória, token de 32 hex gerado por `SecureRandom`, só aceita `GET/POST` em `/<token>`;
  `POST` com o campo `link` (até 512 KB) entrega o texto ao WebView por
  `window.__ntLink(texto)`. O `POST` com o link responde "Link enviado!" e a TV baixa a lista,
  sai da tela de entrada e **fecha a ponte**. Erros: 404 (token errado → "Endereco expirado"),
  400 (sem link → "Cole o link da lista M3U antes de enviar."), 405 (método), 413 (texto grande).
  Tudo entre TV e celular no mesmo Wi-Fi, **sem servidor externo**. Logs só registram porta e
  tamanho do link, nunca o token nem o link.
- Arquivos alterados: `04-build/native/src/br/com/comboflix/tv/NtLinkBridge.java` (novo),
  `MainActivity.smali` (registra `NtLink`), `assets/www/js/ntmax.js` (modo TV: `enterTvMode`,
  `onPhoneLink`, QR), `assets/www/css/ntmax.css`, `assets/www/index.html` (carrega
  `vendor/qrcode.js`, `?v=0.7.3c`).
- Build desta etapa (2026-12-29 20:40): `04-build/out/NTMax-0.7.3.apk` — 150.606.375 bytes,
  SHA-256 `568476373c9d2d06f1e80726d6ae20dbb8856c2c240a82fc051675529e30ca36`, 65 entradas,
  minSdk 23, `classes2.dex` 16.720 bytes (`8a7a6195…ebef`), `ntmax.js` 50.509 bytes
  (`1cf4c171…fae7`), `ntmax.css` 9.710 bytes (`7b011899…6c19`), `index.html` 3.991 bytes
  (`ea2f991b…a5ba`). `apksigner verify` OK (v1+v2+v3). **Superado pelo build atual (0.7.3i,
  2026-12-31 00:13 — ver "Erro de conexão Xtream na TV").**
- Verificado no build das 20:40: (1) Chromium com assets reais do APK + ponte falsa —
  `05-verification/tests/repro-tv.mjs`, 38 PASS / 0 FAIL (repetido em 2026-12-31 00:18 com os
  assets do 0.7.3i: 38 PASS / 0 FAIL; casos A–D: sem câmera + ponte ok com o QR decodificado
  pelo jsQR; `NotFoundError`; sem ponte; ponte com `ok:false`); (2) emulador x86_64 Android 17
  **sem câmera** (`NT_NoCam`, porta 5560) com o APK real — `05-verification/tests/e2e-tv-link.mjs`,
  **35 PASS / 0 FAIL** em 2026-12-29 21:32–21:35 ("TODOS OS PASSOS PASSARAM"): instala,
  `NotFoundError` → modo TV → ponte Java na porta 33515 → QR/URL lidos da tela (`uiautomator
  dump`; o screenshot do emulador sai em retrato e corta o QR) → contrato da página via
  `adb forward` (200/404/400/405, HTML estático, pedidos inválidos não entregam nada) → POST do
  link sintético `http://127.0.0.1:57192/lista.m3u` (via `adb reverse`) → "Link enviado!" →
  `fetch done status=200 bytes=903` → `list ready count=8 persisted=true` → `link bridge off` →
  `tv: link mode off` 1× → `catalog built channels=3 movies=2 series=1`, sem crash, token fora
  do log. Em 2026-12-31 03:22:21–03:35:11 o mesmo E2E foi repetido com o **build 0.7.3i**:
  **103 PASS / 0 FAIL** (inclui as rodadas de Xtream e HTTPS — ver "Erro de conexão Xtream na
  TV"). Detalhes: `05-verification/emulator-nocam-output.txt` e
  `05-verification/emulator-nocam-shots/` (`01-login-sem-camera.png` = abertura;
  `02-depois-do-link.png` = tela "Crie o seu perfil" depois de a lista carregar).
  Observado no emulador de 2 GB: a página do WebView recarregou sozinha 1× antes do login
  (mesmo processo, porta 42459 → 33515) e o app refez o QR; o QR antigo responde "Endereco
  expirado".
- **Não verificado:** TV ARM real + celular real na mesma rede Wi-Fi de casa (sem aparelho
  disponível); câmera real lendo o QR de uma TV (no emulador a URL foi lida do texto da tela; a
  decodificação do QR pelo jsQR foi verificada no Chromium, `repro-tv`); o build 0.7.3i ainda não
  foi instalado na TV (pela foto de 2026-12-31 ela está no 0.7.3h ou intermediário); o E2E da
  lista grande no 0.7.3i está pendente (a rodada válida de 19 PASS / 0 FAIL foi em 2026-12-30 com
  o 0.7.3h e a saída foi sobrescrita pela tentativa interrompida de 2026-12-31). Se o app abrir
  antes de o Wi-Fi conectar, a ponte devolve `sem_rede` e o modo TV cai no campo manual (sem nova
  tentativa — reabra o app).

## Lista demorando e Xtream (2026-12-30)

- Relato: a TV ficou presa em **"Buscando e lendo a lista…"** (192 s) e o usuário pediu:
  **"ajustar e add a lista via xtream"**.
- Solução (própria): nova classe Java **`NtIngestBridge`** (registrada no WebView como
  `NtIngest`), em `04-build/native/src/br/com/comboflix/tv/NtIngestBridge.java`: a lista M3U ou
  Xtream é baixada e separada **em streaming** pela ponte em `channels.jsonl`, `movies.jsonl`,
  `series.jsonl` + `meta.json` (escrita atômica; falha mantém a lista anterior), sem mandar o
  texto inteiro para o WebView. Xtream: campos **Servidor Xtream**, **Usuario Xtream**, **Senha
  Xtream** na tela de entrada (aba Xtream), em "Adicionar lista" e na página do celular do modo TV
  (bloco "ou use o Xtream"); consulta `player_api.php` (1 login + 6 listas: categorias/streams
  de live, VOD e séries), timeout de 20 s para conectar e 60 s para ler. Link Xtream colado
  (`.php?username=…&password=…` ou `…/(live|movie|series)/usuario/senha/id.ext`) é reconhecido
  como Xtream. Build **0.7.3h** (`?v=0.7.3h`).
- Verificado (dados sintéticos em `127.0.0.1`): `test-ntmax-parse.mjs` 83 PASS / 0 FAIL;
  `test-ntmax-xtream.mjs` 59 PASS / 0 FAIL; `repro-xtream.mjs` 58 PASS / 0 FAIL; E2E da **lista
  grande** sintética (290.366 itens, ~74 MB) no emulador `NT_NoCam`: **19 PASS / 0 FAIL** em
  2026-12-30 com o 0.7.3h (`emulator-lista-grande-shots/`); e no emulador a ingestão nativa foi
  confirmada com o link M3U (8 itens) e com o Xtream sintético (5 itens).
- **Não verificado:** o servidor Xtream real do usuário (sem acesso ao provedor); a rodada da
  lista grande no build 0.7.3i (a tentativa de 2026-12-31 parou em `== instalacao ==` e
  sobrescreveu `emulator-lista-grande-output.txt`; repetir no `emulator-5560`).
- Detalhes: `05-verification/RELATORIO-PARIDADE.md` (F9, F10), `06-delivery/README.md`
  (tabela "Xtream: o que cada mensagem quer dizer").

## Erro de conexão Xtream na TV (2026-12-31)

- Relato: foto da TV no modo QR na TV com **"LISTA Atenção — Nao consegui conectar ao servidor
  Xtream. Verifique a internet e o endereco. Envie de novo pelo celular ou use o campo ao lado."**
  e a mensagem do usuário: **"Continua o erro verificar e ajustar"**. (O IP/token que aparecem
  na foto não foram copiados para lugar nenhum.)
- Causa no build anterior (0.7.3h): todas as exceções de rede do Xtream viravam a mesma mensagem
  genérica; não havia nova tentativa em HTTPS/TLS sem validação de certificado nem troca de
  esquema quando o endereço vinha sem `http://`/`https://` ou com o esquema errado.
- Correção (**0.7.3i**, `?v=0.7.3i`): mensagens específicas por tipo de falha com o **host**
  (servidor não encontrado/DNS, conexão recusada, timeout, senha/usuário incorretos, HTTP com o
  código, TLS etc. — tabela no `06-delivery/README.md`); em HTTPS/TLS, nova tentativa aceitando
  certificado autoassinado (`ingest retry why=tls`); se ainda falhar, tenta o outro esquema na
  mesma porta (`why=scheme-https` / `why=scheme-http`, porta explícita preservada).
- Build final (atual): `04-build/out/NTMax-0.7.3.apk` — **150.671.911 bytes**, SHA-256
  `dc6bfcf2809c8c7121c195cd74c99b40b4edbbe5d96ff29554c46ba0708db107`, 2026-12-31 00:13, 65
  entradas, minSdk 23, `classes.dex` 7.590.404 (`36720f41…`), `classes2.dex` 75.048
  (`06e82539…`, três pontes: `NtChrome`, `NtLinkBridge`, `NtIngestBridge`), `ntmax.js` 89.676
  (`04300a62…`), `ntmax.css` 11.134 (`e34b5c20…`), `index.html` 3.991 (`3c6047c9…`).
  `apksigner verify` OK (v1+v2+v3).
- Verificado (dados sintéticos): E2E `e2e-tv-link.mjs` no emulador `NT_NoCam` (x86_64, API 37,
  sem câmera, porta 5560) com o APK 0.7.3i: **103 PASS / 0 FAIL** (2026-12-31 03:22:21–03:35:11
  no relógio do emulador) — link M3U pelo celular (8 itens); Xtream pelo celular: senha errada →
  "Usuario ou senha Xtream incorretos."; servidor inexistente `naoexiste.invalid` →
  `ingest err ex=UnknownHostException host=naoexiste.invalid`, `ingest retry why=scheme-https`,
  mensagem com o host; porta fechada `127.0.0.1` → `ex=ConnectException`, "recusou a conexao";
  dados certos → 5 itens salvos; HTTPS autoassinado → 7× `ingest retry why=tls` e 7 consultas
  `player_api.php` (1 login + 6 listas). Testes locais reexecutados em 2026-12-31 00:17–00:21
  com o 0.7.3i: unitário 83/0, unitário Xtream 59/0, repro Xtream 58/0, repro TV 38/0, repro
  listas 24/0, repro abertura 26/0, repro ao vivo OK.
- **Não verificado:** o servidor Xtream real do usuário (todos os testes usam servidor sintético
  em `127.0.0.1`; a mensagem exata do provedor real só dá para confirmar instalando o 0.7.3i na
  TV); o 0.7.3i ainda não foi instalado na TV (pela foto, ela está no 0.7.3h ou intermediário);
  a lista grande no 0.7.3i (pendente repetir no `emulator-5560`).
- Detalhes: `05-verification/RELATORIO-PARIDADE.md` (F8, F9, F10, pendências 9–11),
  `05-verification/emulator-nocam-output.txt`, `05-verification/emulator-nocam-shots/` (`03` a
  `06`), `05-verification/screens_v2/local-xtream/`.

## Restrições

- Prazo: não informado
- Stack desejada: APK Android baseado no MaxPro 0.7.3 (apktool/smali + WebView assets) + leitor de QR (câmera)
- Dados que não podem ser usados: dados reais de clientes; listas/credenciais de terceiros nas evidências. **Regra reforçada (2026-12-30/31):** o link real da lista do usuário, credenciais reais de Xtream (servidor/usuário/senha), o IP da TV e o token/URL do QR da TV **nunca** entram em evidência, log, screenshot ou documentação; o log do app mascara `password`/`username`/`token` e só mostra o host; todos os testes usam dados sintéticos (`05-verification/testdata/`, servidor Xtream sintético em `127.0.0.1`, certificado de teste `xtream-selfsigned.{crt,key}`).

## Ferramentas

- REA: instalado (7.2.0)
- Skill `reverse-engineer-anything`: instalada
- Playwright: não instalado (não necessário para APK)
- apktool 3.0.3: `E:/AI-Tools/Android/apktool/apktool.jar`
- jadx 1.5.6: `E:/jadx-1.5.6/bin/jadx.bat`
- Android SDK: build-tools 33–36, platform-tools, emulador; MuMu Player em `127.0.0.1:16384` (com MaxPro 0.7.3 instalado); AVDs: Medium_Phone_API_37.0, NT_TV22, NT_TV23, NTG_Test (com câmera falsa), **NT_NoCam** (criado em 2026-12-29: Android 17/API 37 x86_64, `hw.camera.back=none`, `hw.camera.front=none`, para testar TV sem câmera; sobe em `-port 5560`, serial `emulator-5560`)
- Testes de Xtream/HTTPS: servidor Xtream sintético local em `127.0.0.1` (nos próprios testes `test-ntmax-xtream.mjs` e `repro-xtream.mjs`); certificado autoassinado só de teste `05-verification/testdata/xtream-selfsigned.{crt,key}` (openssl, CN `ntmax-teste-local`, válido até 2036-12-28); Playwright/Chromium em `C:/Users/djnat/.9router/runtime/node_modules/playwright-core`

## Definição de pronto

- P0 completo sem o alvo aberto
- Testes dos fluxos P0 (incluindo QR M3U) com dados próprios
- Relatório de paridade entregue
