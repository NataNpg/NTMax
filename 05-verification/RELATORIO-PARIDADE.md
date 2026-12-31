# Relatório de paridade — NTMax × aplicativo alvo 0.7.3

- **Alvo:** aplicativo alvo 0.7.3 (`br.com.comboflix.tv`, versionCode 703) — split base SHA-256
  `17d1be21…54be`, split x86_64 `d33216dc…5308` (puxados do MuMu do usuário em 2026-12-27).
- **Clone:** NTMax 0.7.3 (`com.ntmax.tv`, versionCode 703) — `04-build/out/NTMax-0.7.3.apk`,
  150.671.911 bytes, SHA-256 `dc6bfcf2809c8c7121c195cd74c99b40b4edbbe5d96ff29554c46ba0708db107`,
  compilado em 2026-12-31 00:13 (abertura própria + tema nativo + libs VLC para `arm64-v8a`,
  `armeabi-v7a` e `x86_64` + **QR na TV com envio do link pelo celular** + **Xtream (servidor,
  usuário e senha)** + **download/leitura nativa em streaming da lista (`NtIngestBridge`)** +
  **mensagens específicas de erro de conexão Xtream, retry TLS e troca http↔https — 0.7.3i**;
  minSdk 23 = Android 6.0+, assinatura v1+v2+v3).
- **Regra deste relatório:** só conta como verificado o que foi executado e observado. Código
  parecido ou "deve funcionar" não entra como igual.
- Legenda: **igual** · **parcial** · **ausente** · **não testado**.

## Resumo por funcionalidade

| # | Funcionalidade | Estado | O que foi verificado | Evidência |
|---|---|---|---|---|
| F1 | Tela de entrada NTMax (login) — link M3U, câmera ou Xtream | **parcial** | Layout e fluxo com link M3U sintética: login → boas-vindas → Início. Aba **Xtream** (campos Servidor/Usuario/Senha Xtream, validação, mensagens de erro por tipo de falha, botão ocupado durante a busca, progresso) testada em Chromium e no emulador. Permissão de câmera pedida no 1º build no MuMu. Leitura de QR por câmera real **não testada** (MuMu sem câmera; Chromium sem câmera). | `screens_v2/local/01-login.png`, `02-after-login.png`, `03-home-try.png`; `screens_v2/local-xtream/`; `emulator-nocam-shots/03-login-tv-xtream.png` … `04-home-xtream.png`, `05-login-tv-https.png`, `06-home-xtream-https.png`; `screens/01-permissao-camera.png` (1º build); testes unitários de `handleInput` e `collectInput` |
| F2 | QR Code / campos de link (texto M3U, base64, URL; `.php?username=…` vira Xtream) | **parcial** | `handleInput` aceita M3U cru, base64 e URL http(s), rejeita vazio/lixo/HTML/HLS/HTTP≠2xx/rede/timeout 180 s. Pela leitura de `detectXtream`, um link colado é reconhecido como Xtream quando é `http(s)://…php?…username=…&password=…` (ex.: `player_api.php`/`get.php`) ou `…/(live|movie|series)/usuario/senha/id.ext`. A decodificação de imagem (jsQR) não foi exercitada com uma câmera real. | `tests/test-ntmax-parse.mjs` (83 PASS / 0 FAIL); `unit-test-output.txt`; `tests/test-ntmax-xtream.mjs` (59 PASS / 0 FAIL); `unit-xtream-output.txt` |
| F3 | "Minhas listas" (tela original) | **igual** (1 diferença visual) | Tela `Screens.listsScreen` original, aberta em Conta → Minhas listas: linha com número/título, "Em uso", rodapé "N de 5 listas", botões "＋ Adicionar lista" e "⟳ Atualizar lista em uso". Fluxos: adicionar, atualizar, trocar, remover, sair da última lista → volta ao login, com os toasts originais. Diferença: o subtítulo mostra só o host (a lista local não tem usuário/provedor). | `tests/repro-listas.mjs` (24 PASS / 0 FAIL); `screens_v2/local-listas/07-conta.png` … `15-volta-login.png`; `repro-listas-output.txt` |
| F3a | "Adicionar lista" (tela substituída) | **igual** ao estilo original | `Screens.listAddScreen` sobrescrita com as mesmas classes/estilo (`#ml-add`, `.lv-top`, `.act-login`, `.lg-field`, botão `.btn.primary.lg-go`): "NOVA LISTA / Adicionar lista", abas "Link M3U" e "Xtream", botão "Adicionar". Conteúdo mudou de propósito (link M3U ou servidor/usuário/senha do Xtream em vez de provedor/usuário/senha). Ao concluir, chama `App.listAdded` e volta para "Minhas listas" com a nova lista "Em uso". Fluxo da aba Link M3U: `repro-listas` (24 PASS, 2026-12-31); aba Xtream (abrir, foco, validação, adicionar, atualizar, trocar, remover): `repro-xtream.mjs` em Chromium. | `screens_v2/local-listas/09-adicionar-lista.png`, `10-apos-adicionar.png`; PASS 09/10 em `repro-listas-output.txt`; `repro-xtream-output.txt` (104–108, 137–139) |
| F4 | Catálogo local (canais, filmes, séries) | **parcial** | Contrato testado: M3U de 8 itens → 3 canais, 2 filmes, 1 série (3 episódios em 2 temporadas); lista rica → 2 canais, 2 filmes, 4 séries; títulos limpos, ano, `S01E01`/`1x05`/`T01 Ep. 03`/`Episódio 04`, episódios duplicados. No build atual o catálogo é montado a partir dos arquivos nativos em streaming (`channels.jsonl`/`movies.jsonl`/`series.jsonl` + `meta.json` gravados por `NtIngestBridge`): no emulador, `ingest done items=8 channels=3 movies=2 series=1` → `catalog built channels=3 movies=2 series=1` (M3U) e `items=5 channels=2 movies=2 series=1` → `catalog built channels=2 movies=2 series=1` (Xtream, também por HTTPS). No repro local M3U, Início mostrou "Lançamentos" com os 2 filmes e "Ao vivo" listou os 3 canais; no repro Xtream, os menus Ao vivo/Filmes/Séries listaram 2 canais, 2 filmes e 1 série. Abas Filmes/Séries e tela de detalhe **não foram abertas** no repro local M3U. | `unit-test-output.txt`; `unit-xtream-output.txt`; `emulator-nocam-output.txt`; `repro-xtream-output.txt`; `screens_v2/local/03-home-try.png`, `04-live.png`; `screens_v2/local-xtream/` |
| F6 | Abertura própria ao iniciar (splash) — pedido do usuário, não existe no aplicativo alvo | **igual ao pedido** (no Chromium) | Overlay `#nt-splash` no `index.html`: logo NTMax com brilho, frase "Canais · Filmes · Séries · Ao vivo", barra animada e luzes vermelhas; cobre a tela, não bloqueia toque (`pointer-events: none`), fica pelo menos **2 s** e sai com transição de ~0,6 s quando a primeira tela real fica pronta — testado no 1º acesso (login por baixo) e no retorno com lista salva (tela real por baixo, nunca o boot); nunca fica presa (guarda de 15 s). Tema nativo da janela (Android 12+): fundo `#070709` + ícone do app como splash do sistema (`@style/NTMaxTheme`). **No emulador x86_64 (API 37, 2026-12-29):** a abertura foi fotografada ~3 s após abrir (fundo escuro + luz vermelha; captura cortada na lateral porque o emulador ficou em retrato e o app é paisagem) e ~6 s depois já estava a tela de login; o console do WebView registra `[NTMax] splash off` em 3 aberturas seguidas; no emulador sem câmera `NT_NoCam` a captura `emulator-nocam-shots/01-login-sem-camera.png` também pegou a abertura (logo NTMax com brilho e barra animada, cortada à direita pelo retrato). **Não observado em TV real.** | `tests/repro-splash.mjs` (26 PASS / 0 FAIL) — `repro-splash-output.txt`; `screens_v2/local-splash/01..06*.png`; `emulator-nocam-shots/01-login-sem-camera.png`; `04-build/apktool/res/values/styles.xml`; `AndroidManifest.xml` |
| F7 | Instalação em TV Android (ARM) | **parcial** — verificado só por dentro; não instalado em TV real | APK passou a levar as libs nativas oficiais do VLC 3.7.1 para `arm64-v8a` e `armeabi-v7a`, além do `x86_64` do MuMu: SHA-256 dos APKs oficiais conferido, ELF da arquitetura certa em cada pasta, os **mesmos 121 métodos JNI** nos 3 ABIs, `native-code: 'arm64-v8a' 'armeabi-v7a' 'x86_64'`, `.so` sem compressão e alinhados em página (`zipalign -c -p 4`), assinatura v3 e zip íntegro. O erro da TV em 2026-12-29 ("Ocorreu um problema ao analisar o pacote.") foi com o build de 2026-12-28, que tinha libs só `x86_64`. **No emulador x86_64 (API 37, 2026-12-29 22:58):** `install -r` = Success, `primaryCpuAbi=x86_64`, 3 aberturas seguidas sem crash (`adapter ready` → `screen login` → `camera: stream ok`). **Não instalado em TV ARM real.** | `02-rea/vlc-oficial/3.7.1/*.apk` + `.sha256`; `02-rea/vlc-oficial-extraido/`; verificação do APK (abaixo); `emulator-install-output.txt`; `emulator-shots/` |
| F8 | QR na TV — envio do link pelo celular (pedido do usuário; não existe no aplicativo alvo) | **parcial** | Sem câmera (`NotFoundError`), a tela de entrada entra no modo TV: QR com `http://<ip>:<porta>/<token>` (token de 32 hex), "Enviar pelo celular", 3 passos e o endereço. Quem serve a página é a classe Java própria `NtLinkBridge` (`NtLink`), dentro do app: página "Enviar lista para a TV" com o campo de link M3U e o bloco "ou use o Xtream" (Servidor/Usuario/Senha Xtream); `POST /<token>` com o campo `link` ou com os 3 campos Xtream → "Link enviado!" → o WebView recebe o link (ou os dados Xtream), carrega, salva, entra no catálogo e a ponte desliga; token errado → 404 "Endereco expirado"; sem link (ou Xtream incompleto) → 400 "Preencha servidor, usuario e senha do Xtream antes de enviar."; outro método → 405; HTML estático. **Verificado:** Chromium com assets reais + ponte falsa (38 PASS / 0 FAIL, casos A–D) e emulador x86_64 API 37 **sem câmera** (`NT_NoCam`) com o APK real **0.7.3i**: **103 PASS / 0 FAIL** (2026-12-31 03:22:21–03:35:11 no relógio do emulador) — rodada 1 (link M3U): `NotFoundError` → modo TV → ponte Java → contrato da página (200/404/400/405, inclusive Xtream vazio e pela metade → 400) → POST do link sintético → `ingest start kind=m3u host=127.0.0.1` → `ingest done items=8 channels=3 movies=2 series=1` → `catalog built channels=3 movies=2 series=1` → app abre; rodada 2 (Xtream pelo celular, com `pm clear` antes): senha errada → "Usuario ou senha Xtream incorretos." (continua no login, nada salvo, página do celular no ar); servidor inexistente (`naoexiste.invalid`) → `ingest err ex=UnknownHostException host=naoexiste.invalid`, `ingest retry why=scheme-https`, "Nao achei o servidor Xtream (naoexiste.invalid)…"; porta fechada (`127.0.0.1`) → `ingest err ex=ConnectException host=127.0.0.1`, "O servidor Xtream (127.0.0.1) recusou a conexao. Confira o endereco e a porta."; dados certos → 5 itens salvos (2 canais, 2 filmes, 1 série), `devcat source xtream`, `catalog built`, app abre; rodada 3 (HTTPS autoassinado): 7× `ingest retry why=tls`, servidor sintético recebeu as 7 consultas `player_api.php` (1 login + 6 listas), 5 itens salvos; sem crash; token e usuário/senha fora do log. **Não verificado:** TV ARM real + celular real no mesmo Wi-Fi de casa; câmera real lendo o QR de uma TV. | `emulator-nocam-output.txt`; `emulator-nocam-shots/` (`01-login-sem-camera.png` … `06-home-xtream-https.png`); `repro-tv-output.txt`; `screens_v2/local-tv/`; `tests/repro-tv.mjs`, `tests/e2e-tv-link.mjs` |
| F9 | Xtream — carregar lista por servidor + usuário + senha (pedido do usuário, 2026-12-30; não existe no aplicativo alvo) | **parcial** | Aba **Xtream** na tela de entrada, em "Adicionar lista" e na página do celular (modo TV). Campos "Servidor Xtream" (`http://servidor.com:8080`), "Usuario Xtream", "Senha Xtream". Validação: `Digite o servidor Xtream (ex.: http://servidor.com:8080).`, `Endereco do servidor Xtream invalido. Use algo como http://servidor.com:8080.`, `Digite o usuario do Xtream.`, `Digite a senha do Xtream.` A ponte nativa `NtIngestBridge` consulta `player_api.php` (1 login + 6 listas: `get_live_categories`, `get_live_streams`, `get_vod_categories`, `get_vod_streams`, `get_series_categories`, `get_series`), com timeout de conexão de 20 s e leitura de 60 s. Mensagens por falha: tabela "Xtream: o que cada mensagem quer dizer" no `06-delivery/README.md`. **Verificado com servidor Xtream sintético (dados inventados, `127.0.0.1`):** `test-ntmax-xtream.mjs` 59 PASS / 0 FAIL (unitário, XHR falso, inclui integração com o DevCat original); `repro-xtream.mjs` 58 PASS / 0 FAIL (Chromium: abas, validação, login com sucesso, Minhas listas, adicionar/atualizar/trocar/remover, progresso do download M3U, erros); emulador `NT_NoCam` com o APK 0.7.3i (rodadas 2 e 3 do E2E: senha errada, servidor inexistente, porta fechada, dados certos, HTTPS autoassinado — ver F8). **Não verificado contra o servidor Xtream real do usuário** (sem acesso ao provedor): a mensagem exata que a TV mostra para o erro de conexão com o servidor real só dá para confirmar instalando o 0.7.3i na TV. | `unit-xtream-output.txt`; `repro-xtream-output.txt`; `screens_v2/local-xtream/`; `emulator-nocam-output.txt` (seções `== Xtream …`); `emulator-nocam-shots/03b…03d`, `04`, `05`, `06`; `tests/test-ntmax-xtream.mjs`, `tests/repro-xtream.mjs` |
| F10 | Download e leitura nativa da lista em streaming (`NtIngestBridge`, ponte `NtIngest`) — pedido do usuário (2026-12-30: lista presa em "Buscando e lendo a lista…") | **parcial** | A lista M3U ou Xtream é baixada e separada pela ponte Java em `channels.jsonl`, `movies.jsonl`, `series.jsonl` + `meta.json`, escrita atômica (falha mantém a lista anterior); o WebView não recebe o texto inteiro. Listas já guardadas reabrem sem baixar de novo; se os arquivos não estiverem prontos, o app baixa de novo ao abrir. **Verificado:** E2E no emulador com lista M3U sintética de **290.366 itens** (~74 MB: 202.366 canais, 58.000 filmes, 3.000 séries): **19 PASS / 0 FAIL** em 2026-12-30 com o build **0.7.3h** (catálogo montado, reabertura sem crash; `emulator-lista-grande-shots/`). No build atual (0.7.3i) o E2E do link M3U (8 itens) e do Xtream (5 itens) confirmaram `ingest start`, `ingest done` e `catalog built`. **Pendente:** a rodada da lista grande no build 0.7.3i — a tentativa de 2026-12-31 parou em `== instalacao ==` e sobrescreveu `emulator-lista-grande-output.txt` (hoje só com cabeçalho + instalação). | `emulator-lista-grande-output.txt` (saída de 2026-12-31, interrompida); `emulator-lista-grande-shots/` (rodada de 2026-12-30); `emulator-nocam-output.txt`; `unit-test-output.txt` (quota/overflow, "guarda só o link") |
| F5 | Telas originais do aplicativo alvo | **igual** no código; **parcial** na verificação | Só `Screens.login` e `Screens.listAddScreen` foram substituídas; `app.js`, `screens.js`, `mobile.js`, `tvlista.js`, `web.js`, `pwa.js`, `config.js`, `creds.js`, `device.js`, `listcache.js` só tiveram troca de strings de marca. Verificadas rodando: boas-vindas "Quem está assistindo?", Início, Ao vivo, Conta/Configurações, Minhas listas, diálogos e toasts. Não abertas no repro: Filmes, Séries, Futebol, busca, detalhe, "Modo da tela", "Player e buffer", "Gerenciar perfis". | diff `04-build/apktool` × `02-rea/apktool-base` (25 alterados / 8 novos); `screens_v2/local/*`; `screens_v2/local-listas/*` |
| P1 | Atualizar lista em uso (`listRefresh`) | **igual** | Baixa de novo do link e reconstrói o catálogo; toast original "Lista atualizada: 2 canais, 0 filmes e 0 séries."; erro HTTP 500 propaga a mensagem (teste unitário). | `unit-test-output.txt`; `repro-listas-output.txt` (`11-atualizar-lista.png`) |
| P1 | Perfis locais ("Quem está assistindo?") | **parcial** | Tela de boas-vindas com "Usar o perfil Principal" funciona e leva ao Início; criar/editar perfil não foi testado (o adaptador responde 404 com mensagem própria para salvar perfil na nuvem). | `screens_v2/local/02-after-login.png`, `03-home-try.png`; teste `API.profiles rejeita` |
| P1 | Favoritos / Continuar assistindo / Buscas | **não testado** | Ficam no `Store` original do WebView; código original preservado. | — |
| P1 | Player (libVLC + modos de player/buffer/zoom) | **não testado** no build atual | Libs libVLC presentes no APK: x86_64 (do split original) e arm64-v8a/armeabi-v7a (oficiais VLC 3.7.1). No Chromium local, o stream de teste aponta para `127.0.0.1:8099` (não servido no repro) e a tela mostrou "Este canal não abriu agora…" — erro de conexão esperado, não prova do player. | `screens_v2/local/04-live.png`; `console.log` (`ERR_CONNECTION_REFUSED`) |
| P2 | EPG, Futebol, Trending, Brand | **ausente** (de propósito) | Adaptador devolve neutro/vazio: a lista M3U não traz esses dados. | testes unitários `brand/trending neutros`, `epg/epgDay neutros` |
| P2 | Login por código de TV / conta RQB | **ausente** (de propósito) | NTMax não acessa o backend do aplicativo alvo; `login` devolve token local `{token:'m3u'}`. | `ntmax.js` (`api.login`) |
| — | Lista grande sem corte | **igual** | 3.000 canais (quota de teste 200.000): lista inteira em memória, duas listas continuam disponíveis, catálogo com 3.000 canais. Lista por link maior que o armazenamento: grava só o link (`metaOnly`), reabre baixando de novo, falha de rede mantém o link para nova tentativa, sucesso avisa `App.signedIn`. | `unit-test-output.txt` (seção "overflow de quota" / "guarda so o link") |
| — | Timeout de provedor lento | **igual** no contrato | XHR com 180 s; mensagem "Tempo esgotado (180s)"; contador "Buscando e lendo a lista… Ns" no código (login e adicionar lista). Não observado ao vivo com servidor lento real. | teste unitário `url timeout -> erro de tempo (180s)` |

## Testes executados (2026-12-28 a 31)

| Teste | Comando | Resultado |
|---|---|---|
| Build assinado (2026-12-31 00:13, **atual — 0.7.3i**: Xtream + ingest em streaming + correção de conexão Xtream) | `bash 04-build/build_apk.sh` | `apksigner verify` OK (`SIGN_OK`; esquemas v1+v2+v3, minSdk 23, targetSdk 36); APK **150.671.911 bytes**, SHA-256 `dc6bfcf2809c8c7121c195cd74c99b40b4edbbe5d96ff29554c46ba0708db107`; 65 entradas; assets internos: `ntmax.js` 89.676 (`04300a62…`), `ntmax.css` 11.134 (`e34b5c20…`), `index.html` 3.991 (`3c6047c9…`), `classes2.dex` 75.048 (`06e82539…`), `classes.dex` 7.590.404 (`36720f41…`); `classes2.dex` com as três pontes (`NtChrome`, `NtLinkBridge`, `NtIngestBridge`); substitui o build de 2026-12-29 20:40 (`56847637…0ca36`) e os intermediários 0.7.3h |
| Emulador NT_NoCam (x86_64, API 37, sem câmera, 2026-12-31 03:22:21–03:35:11) — E2E do QR na TV + Xtream + HTTPS com o APK 0.7.3i | `node 05-verification/tests/e2e-tv-link.mjs` | **103 PASS / 0 FAIL** ("TODOS OS PASSOS PASSARAM"): passo a passo em F8; capturas `emulator-nocam-shots/01-login-sem-camera.png`, `02-depois-do-link.png`, `03-login-tv-xtream.png`, `03b-xtream-senha-errada.png`, `03c-xtream-servidor-inexistente.png`, `03d-xtream-porta-fechada.png`, `04-home-xtream.png`, `05-login-tv-https.png`, `06-home-xtream-https.png` — `emulator-nocam-output.txt` |
| Unitário (sandbox `vm` do `ntmax.js`, build 0.7.3i) | `node 05-verification/tests/test-ntmax-parse.mjs` | Reexecutado em 2026-12-31 00:17: **83 PASS / 0 FAIL** — `unit-test-output.txt` |
| Unitário Xtream (sandbox `vm`, XHR falso com `player_api.php` sintético + integração com o DevCat original) | `node 05-verification/tests/test-ntmax-xtream.mjs` | Reexecutado em 2026-12-31 00:17: **59 PASS / 0 FAIL** — `unit-xtream-output.txt` |
| Repro local — Xtream e progresso do download M3U (Chromium, servidor Xtream sintético em `127.0.0.1`) | `node 05-verification/tests/repro-xtream.mjs` | Reexecutado em 2026-12-31 00:20: **58 PASS / 0 FAIL** — `repro-xtream-output.txt`, capturas e logs em `screens_v2/local-xtream/` |
| Repro local — QR na TV com ponte falsa (casos A–D, build 0.7.3i) | `node 05-verification/tests/repro-tv.mjs` | Reexecutado em 2026-12-31 00:18: **38 PASS / 0 FAIL** — `repro-tv-output.txt` |
| Repro local — Conta → Minhas listas → Adicionar/Atualizar/Trocar/Remover/Sair (build 0.7.3i) | `node 05-verification/tests/repro-listas.mjs` | Reexecutado em 2026-12-31 00:18: **24 PASS / 0 FAIL** — `repro-listas-output.txt` |
| Repro local — abertura (splash) → login e retorno com lista salva (build 0.7.3i) | `node 05-verification/tests/repro-splash.mjs` | Reexecutado em 2026-12-31 00:21: **26 PASS / 0 FAIL** — `repro-splash-output.txt` |
| Repro local — entrada → boas-vindas → Início → Ao vivo (build 0.7.3i) | `node 05-verification/tests/repro-live.mjs` | Reexecutado em 2026-12-31 00:19: termina com `OK …\screens_v2\local` (não usa contadores PASS/FAIL) — `repro-live-output.txt`, capturas em `screens_v2/local/` |
| Emulador NT_NoCam — E2E da lista grande (290.366 itens sintéticos, 2026-12-30, build 0.7.3h) | `node 05-verification/tests/e2e-lista-grande.mjs` | **19 PASS / 0 FAIL** na rodada de 2026-12-30 (catálogo montado e reabertura OK; `emulator-lista-grande-shots/`). A tentativa de reexecutar no 0.7.3i (2026-12-31 03:35, emulador) parou em `== instalacao ==` e **sobrescreveu** `emulator-lista-grande-output.txt` (hoje com 337 bytes: título, data, APK, boot e `== instalacao ==`); rodada válida no 0.7.3i pendente |
| Unitário (sandbox `vm` do `ntmax.js`) | `node 05-verification/tests/test-ntmax-parse.mjs` | **73 PASS / 0 FAIL** — `unit-test-output.txt` |
| Repro local — abertura (splash) → login e retorno com lista salva | `node 05-verification/tests/repro-splash.mjs` | Reexecutado em 2026-12-29 20:39: **26 PASS / 0 FAIL** ("TODOS OS PASSOS PASSARAM") — `repro-splash-output.txt`, 6 capturas em `screens_v2/local-splash/`; saída começa em ~2,3–2,7 s (mínimo 2 s), transição ~0,7 s; `ntmax.js`/`html`/`css` iguais aos do APK |
| Repro local — entrada → boas-vindas → Início → Ao vivo | `node 05-verification/tests/repro-live.mjs` | Reexecutado em 2026-12-28 23:01 (agora esperando a abertura sair): fluxo completo com `lista.m3u` sintética; 6 capturas em `screens_v2/local/` |
| Repro local — Conta → Minhas listas → Adicionar/Atualizar/Trocar/Remover/Sair | `node 05-verification/tests/repro-listas.mjs` | Reexecutado em 2026-12-28 23:02: **24 PASS / 0 FAIL** — `repro-listas-output.txt`, 9 capturas em `screens_v2/local-listas/` |
| Build assinado (2026-12-29 20:40, anterior — QR na TV) | `bash 04-build/build_apk.sh` | `apksigner verify` OK (`SIGN_OK`; esquemas v1+v2+v3, minSdk 23, targetSdk 36); APK **150.606.375 bytes**, SHA-256 `56847637…0ca36`; 65 entradas; assets internos: `ntmax.js` 50.509 (`1cf4c171…fae7`), `ntmax.css` 9.710 (`7b011899…6c19`), `index.html` 3.991 (`ea2f991b…a5ba`), `classes2.dex` 16.720 (`8a7a6195…ebef`), `classes.dex` `77b9a949…`; substitui o build das 20:10 (linha abaixo); substituído pelo build de 2026-12-31 00:13 (linha do topo) |
| Repro local — QR na TV com ponte falsa (casos A–D) | `node 05-verification/tests/repro-tv.mjs` | **38 PASS / 0 FAIL** ("TODOS OS PASSOS PASSARAM") — `repro-tv-output.txt`, 5 capturas em `screens_v2/local-tv/`: sem câmera + ponte ok (QR decodificado pelo jsQR = URL da ponte), `NotFoundError`, sem ponte, ponte `ok:false` |
| Emulador NT_NoCam (x86_64, API 37, sem câmera, 2026-12-29 21:32–21:35) — E2E do QR na TV com o APK real (build 20:40, anterior) | `node 05-verification/tests/e2e-tv-link.mjs` | **35 PASS / 0 FAIL** ("TODOS OS PASSOS PASSARAM"): install Success (150.606.375 bytes), `pm clear`, câmera concedida; `NotFoundError` → `tv: camera ausente, ativando envio pelo celular` → `link bridge on port 33515`; a página do WebView recarregou 1 vez antes do login (porta 42459 → 33515) e o teste leu o QR novo (`http://10.0.2.15:33515/<token>`, via `uiautomator dump`); contrato da página via `adb forward` (200 "Enviar lista para a TV"; 404 token errado e raiz; 400 vazio/espaços/sem campo; 405 PUT; HTML estático; pedidos inválidos não entregam nada); POST do link sintético `http://127.0.0.1:57192/lista.m3u` (`adb reverse`) → 200 "Link enviado!" → `link received from phone len=32` → `fetch done status=200 bytes=903 ms=413` → `list ready … count=8 persisted=true` → `link bridge off` → `tv: link mode off` (1×, tag NTMax) → `catalog built channels=3 movies=2 series=1`; sem crash; token fora do log; página local fora do ar; capturas: `01-login-sem-camera.png` = abertura (logo NTMax, cortado pelo retrato do emulador), `02-depois-do-link.png` = tela "Crie o seu perfil" depois de a lista carregar — `emulator-nocam-output.txt`, `emulator-nocam-shots/` |
| Build assinado (2026-12-29 20:10) | `bash 04-build/build_apk.sh` | `apksigner verify` OK (`SIGN_OK`; esquemas v1+v2+v3, minSdk 23, targetSdk 36); APK **150.589.991 bytes**, SHA-256 `d4932408…06d0`; `aapt2 dump badging` → `minSdkVersion:'23'`, `native-code: 'arm64-v8a' 'armeabi-v7a' 'x86_64'`; `zipalign -c -p 4` OK (9 `.so` sem compressão, alinhados em 4096 bytes); `zipfile.testzip()` = None (65 entradas); assets internos iguais ao arquivo local: `index.html` `7027e11f…`, `ntmax.js` `eabcccaf…` (46010 bytes), `ntmax.css` `125aa1a3…` (8611 bytes), `classes.dex` `f705c0a0…`, `classes2.dex` `73235d5b…`; substitui o build das 19:52 (mesmo tamanho, SHA-256 `3dd99d61…5b529`, minSdk 32, só v3) |
| Libs ARM oficiais | download de `get.videolan.org/vlc-android/3.7.1/` + inspeção com Python | 3 APKs com SHA-256 igual ao `.sha256` oficial (`arm64-v8a` = `bea9ea0c…de74`; `armeabi-v7a` = `a6a7f940…d8a0`; `x86_64` = `4646633e…c5c6`); `libvlcjni.so` dos 3 ABIs exporta os mesmos 121 símbolos `Java_*` do x86_64 do app; `DT_NEEDED` só libs do sistema/Android + `libvlc`/`libc++_shared` (sem depender de `libmla.so`) |
| Emulador NTG_Test (x86_64, API 37, google_apis, 2026-12-29 22:58–23:01) | `adb install -r` + `am start -W` + `screencap` + `logcat` | **install Success** (31 s); `dumpsys package` → `primaryCpuAbi=x86_64`, versionName 0.7.3, minSdk 32, targetSdk 36; 1ª abertura pediu permissão de câmera (concedida via adb); 3 aberturas seguidas com console `[NTMax] adapter ready` → `screen login` → `camera: requesting` → `keyboard bridge installed` → `splash off` → `camera: stream ok`; sem `FATAL EXCEPTION`; capturas em `emulator-shots/04…11*.png` (emulador lento: 2 GB RAM/SwiftShader e ficou em retrato; a captura sai cortada na lateral, mas mostra a abertura e depois o login com a prévia da câmera) — `emulator-install-output.txt` |
| Emulador NTG_Test (x86_64, API 37, google_apis, 2026-12-29 20:12–20:15, build minSdk 23) | `adb install -r` + `am start -W` + `screencap` + `logcat` | **install Success**; `dumpsys package` → `primaryCpuAbi=x86_64`, `versionCode=703 minSdk=23 targetSdk=36`; câmera concedida via `pm grant`; console `[NTMax] adapter ready` → `screen login` → `camera: requesting` → `keyboard bridge installed` → `splash off` → `camera: stream ok`; sem `FATAL EXCEPTION`; capturas `emulator-x86_64-min23-shots/01-5s.png`, `02-15s.png` — `emulator-x86_64-min23-output.txt` |
| Emulador NT_TV23 (Android TV 6.0, API 23, android-tv, x86, 2026-12-29 20:11–20:12, build minSdk 23) | `adb install -r` + `am start -W` + `logcat` | `Failure [INSTALL_FAILED_NO_MATCHING_ABIS]` — o emulador é só x86 e o APK não tem libs x86; o pacote passou do parse (minSdk 23 aceito) e da assinatura v1, falhando só na checagem de ABI; não instalou nem abriu — `emulator-tv23-output.txt`, `emulator-tv23-shots/` |
| Debug no aparelho (1º build, 2026-12-27 22:27–22:32) | `adb exec-out screencap` no MuMu | 6 capturas em `screens/` (permissão de câmera, termo, login/scan, foco manual) |

Os dados usados em todos os testes são **sintéticos** (`05-verification/testdata/`): 8 itens em
`lista.m3u` (3 canais, 2 filmes, 1 série com 3 episódios), 2 canais em `lista2.m3u`, página HTML
de erro, HLS `.m3u8`, MPEG-TS e MP4. Para os testes de Xtream e de HTTPS é usado um servidor
Xtream sintético local em `127.0.0.1` (respostas `player_api.php` inventadas; credenciais de
teste `usuario_teste` / `senha_teste`, e `usuario_teste2` na segunda lista) e um certificado
autoassinado só para teste local, `xtream-selfsigned.crt` / `xtream-selfsigned.key` (CN
`ntmax-teste-local`, SAN `localhost` e `127.0.0.1`, válido até 28/12/2036, gerado com openssl).
Nenhuma lista real do usuário, nenhum link real, nenhuma credencial real de Xtream e nenhum
IP/token real do QR da TV foi usado em teste, log ou documentação.

## Não testado / pendências

1. **Build atual (0.7.3i, 2026-12-31 00:13): aberto só em emulador x86_64 (API 37), não no MuMu
   nem em TV real.** Com o 0.7.3i rodou o emulador `NT_NoCam` (sem câmera, porta 5560): E2E do
   QR na TV + Xtream + HTTPS, **103 PASS / 0 FAIL** (`emulator-nocam-output.txt`). O build das
   20:10 foi o instalado e aberto no emulador `NTG_Test` com câmera
   (`emulator-x86_64-min23-output.txt`; o das 19:52 em `emulator-install-output.txt`) e no `NT_TV23`
   (Android TV 6.0 x86), que passou do parse e da assinatura v1 e só recusou por não ter libs x86
   (`emulator-tv23-output.txt`). A TV do usuário instalou o build das 20:10 e mostrou a tela de
   entrada (relato do usuário); depois recebeu builds com Xtream: pela foto de 2026-12-31 (mensagem
   de erro de conexão Xtream, que só existe a partir do 0.7.3h) a TV está no **0.7.3h** (ou num
   intermediário com Xtream). **O 0.7.3i ainda não foi instalado nela.** O comportamento em ARM
   (TV real) segue não exercitado. O APK atual também foi verificado por dentro (conteúdo,
   assinatura, SHA-256, badging, libs por ABI) e nos repros locais com os assets do 0.7.3i
   (`ntmax.js`/`ntmax.css`/`index.html` com os SHA-256 do APK).
2. **Câmera/QR real:** sem câmera no Chromium e no MuMu; a leitura de um QR impresso/tela por
   câmera não foi observada. A lógica de texto/base64/URL foi testada.
3. **Player nativo (libVLC)** com stream real: não exercitado no build atual (nem no 1º build).
   No Chromium local o player web falhou porque o stream de teste apontava para `127.0.0.1:8099`
   (servidor não estava no ar durante o repro).
4. **Telas não abertas no repro:** Filmes, Séries, Futebol, busca, detalhe de filme/série,
   "Modo da tela", "Player e buffer", "Gerenciar perfis", favoritos, histórico.
5. **Contador de 180 s** ao vivo (provedor lento): só verificado pelo teste unitário e leitura do
   código.
6. **Instalação em TV (ARM):** houve dois relatos de **"Ocorreu um problema ao analisar o
   pacote."** na TV do usuário (arquivo enviado por app/rede). 1º) Com o build de 2026-12-28, que
   tinha libs nativas só `x86_64` (MuMu) — TVs são ARM; corrigido com as libs oficiais do VLC
   3.7.1 (`arm64-v8a`, `armeabi-v7a`) no build das 19:52. 2º) O usuário informou o mesmo erro
   com esse build; a causa provável é o **minSdk 32 = Android 12L (API 32)**: a TV está em
   Android 12.0 (API 31) ou anterior (resposta do usuário: "Android 12 ou mais novo"), e o
   pacote também só tinha assinatura v3. O build das 20:10 baixou o minSdk para **23 (Android
   6.0+)** e assina em **v1+v2+v3** (`emulator-x86_64-min23-output.txt`: instala e abre no
   emulador API 37; `emulator-tv23-output.txt`: no emulador Android TV 6.0 x86 passou o parse e a
   assinatura v1, parando só no ABI x86 ausente). **Ainda não foi instalado o build das 20:40 em
   TV real** (o das 20:10 instalou e abriu na TV do usuário, segundo ele); se o erro continuar,
   conferir: arquivo com exatamente 150.606.375 bytes e SHA-256 começando por `56847637` (não o
   das 20:10, `d4932408…`, nem os anteriores de 19:52 e 67 MB), TV Android 6+ e permissão para
   instalar APK de fora da loja. O player em ARM não foi exercitado (libvlc dos ARM é VLC 3.0.23
   oficial; a do x86_64 é 3.0.22-rc1 do split original; JNI idênticos). Nota (2026-12-31): este
   item é histórico — desde então a TV instalou builds com Xtream (ver itens 1 e 9–11); o build
   atual para instalar é o 0.7.3i (`dc6bfcf2…db107`).
7. **Assinatura:** chave própria de desenvolvimento (`CN=NTMax`); o pacote é `com.ntmax.tv`, então
   não instala "por cima" do aplicativo alvo original — são apps separados no aparelho.
8. **QR na TV em aparelhos reais:** o fluxo foi verificado só no emulador sem câmera (com
   `adb forward`/`adb reverse` e link sintético). Não foi testado em TV ARM real com celular real
   na mesma rede Wi-Fi de casa, nem com câmera real lendo o QR de uma TV. No emulador de 2 GB a
   página do WebView recarregou sozinha uma vez ~30 s depois de abrir (mesmo processo do app, sem
   gatilho no código; causa não confirmada) e o app refez o QR com outra porta/token — o QR antigo
   responde 404 "Endereco expirado"; basta ler o QR novo. Se o app abrir antes de o Wi-Fi
   conectar, `NtLinkBridge.start()` devolve `sem_rede`, o modo TV desiste e volta para o campo
   manual, sem nova tentativa automática — reabra o app com o Wi-Fi já conectado. No emulador o
   screencap sai em retrato (1080×2400) com o app em paisagem e o QR não decodificou na captura;
   a URL foi lida do texto da tela via `uiautomator dump` (a decodificação do QR pelo jsQR foi
   verificada no Chromium, `repro-tv`).
9. **Xtream com o servidor real do usuário não foi verificado.** Todos os testes de Xtream usam
   servidor sintético local (`127.0.0.1`). A TV mostrou o erro genérico "Nao consegui conectar ao
   servidor Xtream. Verifique a internet e o endereco." no 0.7.3h (foto enviada pelo usuário em
   2026-12-31). O mecanismo da correção está coberto em teste: exceções de rede viram mensagens
   específicas com o host; HTTPS/TLS é repetido sem validação de certificado (`ingest retry
   why=tls`); se ainda falhar, tenta o outro esquema na mesma porta (`why=scheme-https` /
   `why=scheme-http`, porta explícita preservada). A causa exata do lado do provedor do usuário
   não dá para reproduzir aqui; para ver a nova mensagem, instalar o 0.7.3i na TV e conferir a
   tela ou o logcat com a tag `NTMax` (o log nunca leva usuário/senha, só o host).
10. **Build 0.7.3i em TV real:** não instalado; pela foto de 2026-12-31 a TV está com o build
    0.7.3h (ou um intermediário com Xtream).
11. **Lista grande no build 0.7.3i:** o E2E `e2e-lista-grande.mjs` não tem rodada válida no
    0.7.3i (última válida em 2026-12-30, build 0.7.3h, 19 PASS / 0 FAIL; a tentativa de
    2026-12-31 parou em `== instalacao ==` e sobrescreveu o arquivo de saída). Repetir no emulador
    `NT_NoCam` (porta 5560).

## O que mudou em relação ao aplicativo alvo (intencional)

- Nome/ícone/logo: NTMax (arte do print do usuário em vermelho + "NTMax"), package `com.ntmax.tv`,
  label "NTMax", sem o wrapper de licença PairIP.
- Entrada: câmera QR (jsQR) + campo de link M3U + aba **Xtream** (servidor, usuário e senha), em
  vez de login por conta/código de TV.
- Adicionar lista: link M3U ou Xtream (servidor/usuário/senha) em vez de provedor/usuário/senha.
- Dados: `window.API` local (lista M3U no aparelho) em vez do backend RQB.
- Permissão `CAMERA` e ponte `NtChrome` (pede a permissão e libera só captura de vídeo).
- QR na TV (pedido do usuário): quando não há câmera, a tela de entrada mostra o modo TV com QR e
  endereço; classe Java própria `NtLinkBridge` (`NtLink`) — servidor HTTP local em porta
  aleatória, token de 32 hex, só `GET/POST /<token>`, entrega o link ao WebView por
  `window.__ntLink` e os dados Xtream por `window.__ntXtream`; página "Enviar lista para a TV" com
  o campo de link M3U e o bloco "ou use o Xtream"; sem servidor externo; logs só com porta e
  tamanho (nunca o token nem o link).
- Xtream (pedido do usuário, 2026-12-30; não existe no aplicativo alvo): aba na entrada, em "Adicionar
  lista" e na página do celular; link colado é reconhecido como Xtream quando é
  `http(s)://…php?…username=…&password=…` (ex.: `player_api.php`/`get.php`) ou
  `…/(live|movie|series)/usuario/senha/id.ext`; consulta `player_api.php` (1 login + 6 listas).
- Download e leitura nativa em streaming (`NtIngestBridge`, ponte `NtIngest`): a lista M3U ou
  Xtream é baixada e separada em `channels.jsonl`, `movies.jsonl`, `series.jsonl` + `meta.json`
  (escrita atômica), sem prender o WebView com o texto inteiro.
- Xtream — mensagens específicas de erro de conexão (com o host), nova tentativa HTTPS/TLS sem
  validação de certificado (`ingest retry why=tls`) e troca `http↔https` na mesma porta
  (`why=scheme-https` / `why=scheme-http`) — 0.7.3i.
- Abertura própria (splash) ao iniciar + tema nativo da janela (fundo escuro `#070709`, ícone na
  abertura do sistema Android 12+) — não existe no aplicativo alvo; pedido do usuário.
- Libs nativas: `x86_64` do split original + `arm64-v8a` e `armeabi-v7a` oficiais do VLC 3.7.1
  (VideoLAN) para rodar em TV/celular ARM.
- Compatibilidade: `minSdkVersion 23` (Android 6.0+) e assinatura v1+v2+v3 no build atual
  (2026-12-31 00:13, 0.7.3i; o das 19:52 exigia Android 12L/API 32 e só tinha v3).
