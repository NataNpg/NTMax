# NTMax 0.7.3 — entrega

NTMax é o clone do aplicativo alvo (0.7.3) com a marca trocada, uma **abertura própria** ao iniciar e
com a lista IPTV vindo de um **link M3U** (colado ou lido de um QR Code pela câmera) **ou de uma
conta Xtream** (servidor, usuário e senha). Numa TV **sem câmera** (o caso de quase toda TV), a
tela de entrada mostra um **QR Code com o endereço de uma página local do próprio app**: o
celular lê o QR, abre a página na rede Wi-Fi de casa, cola o link da lista **ou preenche os
dados do Xtream** e toca em **"Enviar para a TV"** — a TV recebe o link ou os dados, baixa a
lista e abre o app. Tudo acontece entre a TV e o celular no mesmo Wi-Fi, sem servidor externo. O
download e a leitura da lista (M3U ou Xtream) são feitos **em streaming** por uma ponte nativa
própria (`NtIngestBridge`): a lista é separada em arquivos no aparelho e **nunca é cortada**.
Todas as telas do aplicativo alvo continuam as originais; só a tela de entrada e o formulário "Adicionar
lista" foram refeitos no mesmo estilo, e a camada de dados (`window.API`) passou a ler a lista no
próprio aparelho.

## O que está pronto

| Item | Caminho |
|---|---|
| APK assinado (**150.671.911 bytes**, build de 2026-12-31 00:13, minSdk 23 = Android 6.0+; inclui o envio do link pelo celular, **Xtream** e **download nativo em streaming**) | `04-build/out/NTMax-0.7.3.apk` |
| SHA-256 do APK | `dc6bfcf2809c8c7121c195cd74c99b40b4edbbe5d96ff29554c46ba0708db107` |
| Relatório de paridade (o que foi testado e o que não) | `05-verification/RELATORIO-PARIDADE.md` |
| Origem do código/assets | `06-delivery/PROVENANCE.md` |
| Spec e plano | `03-spec/REA.md`, `03-spec/FEATURES.md`, `03-spec/CLONE-PLAN.md` |
| Evidências | `01-evidence/EVIDENCE-INDEX.md` |

Pacote `com.ntmax.tv`, versionCode 703, versionName 0.7.3, nome na tela **NTMax**. Como o pacote
é diferente do aplicativo alvo (`br.com.comboflix.tv`), ele convive com o original no aparelho; não
substitui o app antigo. Roda em **Android 6.0 ou mais novo** (minSdk 23; o build das 19:52 exigia
Android 12L/API 32) e leva as libs do player
para **TV/celular ARM** (`arm64-v8a`, `armeabi-v7a`) e para **emulador x86_64** (MuMu).

## Instalar no MuMu Player

1. Abra o MuMu Player e espere ele terminar de carregar.
2. No Git Bash, conecte o adb:

   ```bash
   ADB="C:/Users/djnat/AppData/Local/Android/Sdk/platform-tools/adb.exe"
   "$ADB" connect 127.0.0.1:16384
   "$ADB" devices          # deve aparecer 127.0.0.1:16384  device
   ```

3. Instale o APK (caminho absoluto):

   ```bash
   "$ADB" -s 127.0.0.1:16384 install -r "C:/Users/djnat/Documents/Qoder/2026-12-27/55f66d27/clones/ntmax/04-build/out/NTMax-0.7.3.apk"
   ```

4. Abra o **NTMax** no MuMu.

> **Atenção:** se já houver um NTMax instalado no MuMu, o `install -r` atualiza o app e
> **apaga a lista que estava só na memória** (o build anterior não conseguia guardar listas
> grandes). Depois de instalar, é só carregar o link de novo: o build novo guarda o link e, se a
> lista for grande demais para o armazenamento, ele baixa a lista sozinho toda vez que o app
> abre. Se preferir começar limpo: `"$ADB" -s 127.0.0.1:16384 uninstall com.ntmax.tv` antes de
> instalar (o NTMax antigo sai).

## Instalar na TV (Android 6.0 ou mais novo)

1. Envie o arquivo `04-build/out/NTMax-0.7.3.apk` para a TV (app de envio de arquivos, pendrive
   ou pasta de rede). Ele tem **150.671.911 bytes** e SHA-256 `dc6bfcf2…db107` (build de
   2026-12-31 00:13): confira o tamanho do arquivo que chegou na TV — se for diferente, a
   transferência cortou o arquivo e é preciso enviar de novo.
2. Na TV, abra o arquivo pelo gerenciador de arquivos. Na primeira vez o Android pede para
   liberar "instalar apps desconhecidos" para esse gerenciador: permita.
3. Aceite a instalação e abra o **NTMax**.

Se a TV mostrar "Ocorreu um problema ao analisar o pacote.", confira nesta ordem: (a) o arquivo
na TV tem exatamente 150.671.911 bytes; (b) é o build de 2026-12-31 00:13 (minSdk 23, SHA-256
`dc6bfcf2…db107`) — os builds antigos davam esse erro: o de 2026-12-28 (67 MB) só tinha libs
para emulador x86_64 e o das 19:52 exigia Android 12L (API 32) e só tinha assinatura v3; os
demais builds (20:10, 20:40) ficam no histórico; (c) a TV é Android 6.0 ou mais novo; (d) o
Android da TV permite instalar APK de fora da loja para o gerenciador de arquivos usado.

Se ainda assim der erro, mande: marca/modelo da TV, a versão exata do Android que aparece em
Configurações → Sobre e o tamanho em bytes que aparece para o arquivo na TV.

## Como usar

0. **Abertura:** ao abrir o app aparece por ~2 s uma abertura própria (logo NTMax, "Canais ·
   Filmes · Séries · Ao vivo", luzes vermelhas e barra animada) por cima da tela que já está
   carregando; ela sai sozinha. No Android 12+ o sistema mostra antes uma tela de abertura escura
   com o ícone do app (tema nativo).
1. **Permissão de câmera:** na primeira abertura o Android pergunta. "Permitir" libera o QR;
   "Negar" não trava — dá para colar o link.
2. **Tela de entrada (NTMax):** há duas abas: **"Link M3U"** e **"Xtream"**.
   - **Link M3U (celular/tablet com câmera):** aponte a câmera para um **QR Code** que contenha
     o link da lista M3U (ou o próprio texto `#EXTM3U…`, ou base64 de M3U). A leitura é
     contínua, a cada ~0,25 s.
   - **Link M3U (qualquer aparelho):** cole o endereço no campo **"Link da lista M3U"** e toque
     em **"Carregar lista"** (ou aperte OK no controle). Também funciona colar no campo um
     endereço `.php?username=…&password=…` (ex.: `player_api.php` ou `get.php`) ou um link de
     canal `…/live/usuario/senha/id.ext`: o app reconhece e trata como **Xtream**.
   - **Xtream:** toque na aba **"Xtream"** e preencha **Servidor Xtream** (com `http://` e a
     porta, ex.: `http://servidor.com:8080`), **Usuario Xtream** e **Senha Xtream**; toque em
     **"Carregar lista"**. Se faltar algum campo, o app avisa ("Digite o servidor Xtream (ex.:
     http://servidor.com:8080).", "Digite o usuario do Xtream.", "Digite a senha do Xtream.").
   - **TV sem câmera:** a tela troca sozinha para o **QR de envio pelo celular** (veja abaixo).
   - Enquanto baixa aparece o progresso ("Buscando e lendo a lista… Ns" e o andamento do
     download nativo em streaming). Para M3U o limite continua **180 s**.

### TV sem câmera: o celular envia o link ou o Xtream

1. Na TV, a tela de entrada mostra um **QR Code**, o endereço abaixo dele e os 3 passos:
   "Enviar pelo celular / Leia o QR com o celular".
2. No celular (no **mesmo Wi-Fi** da TV), abra a **câmera** ou o **navegador** e leia o QR. Ele
   abre uma página simples servida pela própria TV — a TV e o celular conversam direto pela
   rede de casa, **sem servidor externo e sem internet**.
3. Na página **"Enviar lista para a TV"**, cole o link da sua lista M3U (no app da sua lista,
   copie o endereço M3U) **ou** use o bloco **"ou use o Xtream"**: preencha **Servidor Xtream**,
   **Usuario Xtream** e **Senha Xtream** (a página lembra: no Xtream, use o endereço do
   servidor com `http://` e a porta, se houver, mais o usuário e a senha da sua lista) e toque
   em **"Enviar para a TV"**.
4. A página responde **"Link enviado!"**; a TV recebe o link **ou os dados do Xtream**, baixa a
   lista e abre o app. O QR e a página saem do ar sozinhos depois que a lista carrega. Se os
   dados do Xtream estiverem incompletos, a página responde 400 "Preencha servidor, usuario e
   senha do Xtream antes de enviar." e a TV continua no modo QR; se a conexão falhar, a TV mostra
   a mensagem de erro (veja a tabela abaixo) e **continua no modo QR**, com a página ainda no ar,
   para você corrigir e enviar de novo pelo celular (ou usar o campo ao lado).

### Xtream: o que cada mensagem quer dizer

As mensagens que aparecem na TV (no modo QR elas terminam com "Envie de novo pelo celular ou use
o campo ao lado.") e o que fazer em cada uma:

| Mensagem na TV | O que quer dizer / o que fazer |
|---|---|
| `Nao achei o servidor Xtream (<host>). Confira o endereco (ex.: http://servidor.com:8080) e se a TV esta com internet.` | O endereço do servidor não foi encontrado (nome errado ou TV sem internet). |
| `O servidor Xtream (<host>) recusou a conexao. Confira o endereco e a porta.` | O servidor respondeu recusando: porta errada ou servidor fora do ar. |
| `O servidor Xtream (<host>) nao aceitou a conexao segura. Confira se o endereco esta certo (http:// ou https://).` | Problema de `https`/certificado. |
| `Nao consegui conectar ao servidor Xtream. Verifique a internet e o endereco.` | Falha de rede genérica (as três acima cobrem os casos mais comuns). |
| `O servidor Xtream demorou para responder. Tente de novo.` | Tempo esgotado (conexão 20 s / leitura 60 s por pedido). |
| `Usuario ou senha Xtream incorretos. Confira e tente de novo.` | Usuário ou senha errados. |
| `Sua conta Xtream nao esta ativa (expirada, bloqueada ou desativada).` | A conta foi recusada como inativa. |
| `O servidor nao respondeu como Xtream. Confira o endereco, usuario e senha.` | O endereço respondeu, mas não como um painel Xtream. |
| `Nenhum canal, filme ou serie encontrado nessa conta Xtream. Confira usuario, senha e servidor.` | Login aceito, mas a conta retornou vazia. |
| `O servidor Xtream respondeu com erro <código>.` | O servidor devolveu um erro HTTP. |

O app já tenta sozinho: em `https`, se o certificado não for aceito, ele **repete aceitando o
certificado do servidor** (log `ingest retry why=tls`); e, se o endereço não responder, tenta o
outro esquema (**`http`↔`https` na mesma porta**, log `why=scheme-https`/`why=scheme-http`). Em
qualquer erro o app **não salva a lista** e continua na tela de entrada (no modo QR, a página do
celular segue no ar para um novo envio).

Detalhes: o endereço do QR tem um código aleatório de 32 caracteres (só quem leu o QR consegue
enviar); o QR é refeito a cada abertura da tela de entrada; se a TV não estiver em nenhuma
rede Wi-Fi, ela cai no aviso antigo com o campo manual. Se a página disser "Endereco expirado",
leia o QR de novo na TV (o app foi reaberto).

3. **"Quem está assistindo?"**: toque em "Usar o perfil Principal".
4. **Início**: canais ao vivo, filmes e séries vêm da sua lista. As telas são as originais.
5. **Minhas listas**: engrenagem (Conta) → "Minhas listas". Dá para ter até **5 listas**:
   - **＋ Adicionar lista** → aba **"Link M3U"** (campo "Link da lista M3U") **ou** aba
     **"Xtream"** (Servidor Xtream / Usuario Xtream / Senha Xtream) → **Adicionar** (volta e
     mostra "Lista adicionada e em uso.").
   - Tocar numa lista → **"Usar esta lista"** (troca, toast "Lista trocada.") ou **"Sair desta
     lista"** (remove; se for a única, o app volta para a tela de entrada).
   - **⟳ Atualizar lista em uso** → baixa de novo e mostra "Lista atualizada: N canais, M filmes
     e K séries.". Numa lista Xtream, atualizar fala de novo com o servidor.
6. **Lista grande:** a lista nunca é cortada. O download e a separação são feitos em streaming
   pela ponte nativa: a lista vira arquivos no aparelho (`channels.jsonl`, `movies.jsonl`,
   `series.jsonl` + `meta.json`), gravados de uma vez só (se o download falhar no meio, a lista
   anterior continua intacta) — o texto inteiro da lista não precisa caber no WebView. Lista
   vinda de link M3U ou Xtream fica guardada no aparelho e reabre sem baixar de novo; se os
   arquivos não estiverem prontos, o app baixa de novo sozinho ao abrir (precisa de internet).
   Verificado no emulador com uma lista M3U sintética de **290.366 itens**: persistiu e reabriu
   sem crash (build 0.7.3h; no 0.7.3i ainda pendente, veja "Limites conhecidos").

## Limites conhecidos (leia antes de reclamar)

- **TV/celular ARM e TV real + celular real no mesmo Wi-Fi ainda não foram testados.** O APK
  leva as libs do player VLC oficiais 3.7.1 para `arm64-v8a` e `armeabi-v7a` (além do `x86_64` do
  MuMu) e passou nas conferências internas (arquitetura, símbolos JNI, alinhamento, assinatura);
  o build atual (2026-12-31 00:13, minSdk 23, v1+v2+v3) foi instalado/aberto em emuladores
  x86_64 API 37 (com câmera e sem câmera) e, num emulador Android TV 6.0 x86, passou o parse e a
  assinatura v1 (parou só por não haver libs x86). A TV do usuário instalou o build das 20:10 e
  mostrou a tela de entrada (relato); depois, pela foto enviada (com a mensagem de erro de
  conexão do Xtream), está com o build **0.7.3h** (o primeiro com Xtream); o build atual
  **0.7.3i** ainda não foi instalado nela. Se a TV recusar o arquivo, veja "Instalar na TV".
- **Teste no aparelho:** o APK atual (2026-12-31 00:13, 150.671.911 bytes, `dc6bfcf2…db107`)
  rodou de ponta a ponta num emulador Android 17 x86_64 **sem câmera** (`NT_NoCam`, 2 GB, lento):
  instalou, entrou no modo TV, abriu as pontes Java, mostrou o QR, a página local respondeu,
  recebeu um link sintético pelo POST (a ponte nativa baixou a lista em streaming, 8 itens, e
  a lista foi salva); depois reiniciou do zero e repetiu com **Xtream** pelo celular: senha
  errada → "Usuario ou senha Xtream incorretos." (continua no login); servidor inexistente →
  "Nao achei o servidor Xtream (naoexiste.invalid). …"; porta fechada → "O servidor Xtream
  (127.0.0.1) recusou a conexao. Confira o endereco e a porta."; dados certos → 5 itens salvos
  (2 canais, 2 filmes, 1 série) e o app abriu; e por **HTTPS autoassinado** → `ingest retry
  why=tls` e a lista foi salva. Total: **103 PASS / 0 FAIL** (início 03:22:21, fim 03:35:11 no
  relógio do emulador; `05-verification/emulator-nocam-output.txt`; capturas em
  `05-verification/emulator-nocam-shots/`: `01-login-sem-camera.png`, `02-depois-do-link.png`,
  `03-login-tv-xtream.png`, `03b-xtream-senha-errada.png`, `03c-xtream-servidor-inexistente.png`,
  `03d-xtream-porta-fechada.png`, `04-home-xtream.png`, `05-login-tv-https.png`,
  `06-home-xtream-https.png`). O build das 20:10 abriu com a câmera num emulador igual
  (`emulator-x86_64-min23-output.txt`; o das 19:52 também: `emulator-install-output.txt`). Não
  foi reinstalado no MuMu. Também foi verificado: build assinado (`apksigner verify` OK),
  conteúdo do APK, e o mesmo `ntmax.js`/`index.html`/`ntmax.css` rodando em Chromium com dados
  sintéticos (83 testes unitários + 59 do Xtream + 38 do QR na TV com ponte falsa + 24 do fluxo
  de listas + 26 da abertura + 58 do repro Xtream + repro live OK; capturas em
  `05-verification/screens_v2/local*/`).
- **Xtream com o servidor real do usuário não foi verificado** (sem acesso ao provedor). O que
  foi testado usa um servidor Xtream **sintético** local: `test-ntmax-xtream.mjs` (59 PASS),
  `repro-xtream.mjs` (58 PASS) e o E2E no emulador (senha errada, servidor inexistente, porta
  fechada, dados certos e HTTPS autoassinado). O erro que apareceu na TV do usuário no build
  0.7.3h (mensagem genérica "Nao consegui conectar ao servidor Xtream…") foi coberto em teste
  quanto ao mecanismo (exceção de rede → mensagem); com o servidor real, a mensagem exata só dá
  para confirmar instalando o 0.7.3i na TV e olhando o que aparece na tela (e, se quiser, o
  logcat com a tag `NTMax`).
- **Lista grande no build 0.7.3i: pendente.** A última rodada válida do `e2e-lista-grande.mjs`
  foi em 2026-12-30 com o build 0.7.3h — **19 PASS / 0 FAIL** (lista M3U sintética de ~74 MB,
  290.366 itens: 202.366 canais, 58.000 filmes e 3.000 séries; catálogo montado e reabertura OK;
  capturas em `05-verification/emulator-lista-grande-shots/`). A tentativa de reexecutar no
  0.7.3i (2026-12-31) parou em `== instalacao ==` e sobrescreveu o arquivo de saída
  (`emulator-lista-grande-output.txt` hoje só tem o cabeçalho e a instalação); a rodada válida
  precisa ser repetida no 0.7.3i.
- **Limites do teste do QR na TV (emulador):** no emulador o screencap saiu em retrato
  (1080×2400) com o app em paisagem, então o QR não pôde ser decodificado pelo jsQR na captura
  (a decodificação do QR pelo jsQR foi verificada no Chromium, `repro-tv`); a URL foi lida do
  texto da tela via `uiautomator dump`. Para testar a página e o envio, o teste usou `adb forward`
  e `adb reverse` com um link sintético `http://127.0.0.1:<porta>/lista.m3u` (não houve celular
  real nem Wi-Fi de casa).
- **QR na TV em aparelho real:** **não verificado** em TV ARM real + celular real na mesma rede
  Wi-Fi de casa. No emulador de 2 GB a página do WebView recarregou sozinha uma vez ~30 s depois
  de abrir (mesmo processo do app, sem gatilho encontrado no código) e o app refez o QR com outro
  endereço; o QR antigo passa a responder "Endereco expirado" — basta ler o QR novo na TV.
- **App aberto antes do Wi-Fi:** se a TV abrir o app antes de o Wi-Fi conectar, a ponte responde
  `sem_rede`, o modo TV desiste na hora e volta para o campo manual (não tenta de novo sozinho).
  Feche e reabra o app depois que o Wi-Fi estiver conectado.
- **Leitura de QR por câmera real** não foi observada (sem câmera no Chromium; o MuMu precisa de
  webcam configurada). A lógica de texto/base64/URL foi testada.
- **Player com stream real** não foi testado no build atual.
- **Telas não abertas no teste local:** Filmes, Séries, Futebol, busca, detalhe, "Modo da tela",
  "Player e buffer", "Gerenciar perfis", favoritos e histórico — são código original do aplicativo alvo.
- **Sem EPG/Futebol/Trending**: a lista M3U não traz esses dados; essas telas ficam vazias de
  propósito.
- **Perfis**: o perfil Principal funciona; criar/editar perfil não foi verificado.
- O subtítulo de cada lista em "Minhas listas" mostra só o host (a lista local não tem
  usuário/provedor do backend do aplicativo alvo).

Detalhes completos por funcionalidade: `05-verification/RELATORIO-PARIDADE.md`.

## Recompilar

Requisitos: JDK 21 Adoptium, apktool 3.0.3 em `E:/AI-Tools/Android/apktool/apktool.jar`,
Android build-tools 36.0.0, Python 3.

```bash
bash 04-build/build_apk.sh
```

O script roda `apktool b` → `pack_apk.py` (acrescenta `classes2.dex` com as três pontes
Java — `NtChrome` + `NtLinkBridge` + `NtIngestBridge` — e as libs do VLC: `x86_64` do split
original + `arm64-v8a` e `armeabi-v7a` oficiais do VLC 3.7.1 extraídas em
`02-rea/vlc-oficial-extraido/`) → `zipalign` → `apksigner` → `apksigner verify`. A saída é
`04-build/out/NTMax-0.7.3.apk`.

A chave usada é `04-build/signing/ntmax.keystore` (alias `ntmax`), **chave de desenvolvimento
local**: a senha está visível no script de propósito e não deve ser usada para publicar nem
reutilizada em outro app.

Se mexer no Java (`04-build/native/src/br/com/comboflix/tv/NtChrome.java`,
`NtLinkBridge.java` ou `NtIngestBridge.java`), recompile antes (os três juntos; as pontes geram
também classes internas — `NtLinkBridge$1…$4.class`, `NtIngestBridge$1…$9.class` e
`NtIngestBridge$Job.class`, `$Cat.class`, `$JsonlWriter.class` etc. — por isso o `d8` recebe
`*.class`; no Git Bash chame o `d8.bat` direto, sem `cmd /c`):

```bash
JAVAC="C:/Program Files/Eclipse Adoptium/jdk-21.0.13.10002-hotspot/bin/javac.exe"
ANDROID_JAR="C:/Users/djnat/AppData/Local/Android/Sdk/platforms/android-36/android.jar"
"$JAVAC" -source 11 -target 11 -classpath "$ANDROID_JAR" -d 04-build/native/classes \
  -encoding UTF-8 04-build/native/src/br/com/comboflix/tv/NtChrome.java \
  04-build/native/src/br/com/comboflix/tv/NtLinkBridge.java \
  04-build/native/src/br/com/comboflix/tv/NtIngestBridge.java
"C:/Users/djnat/AppData/Local/Android/Sdk/build-tools/36.0.0/d8.bat" --min-api 23 --output 04-build/native/dex 04-build/native/classes/br/com/comboflix/tv/*.class
```

O `d8` grava `04-build/native/dex/classes.dex`, que o `pack_apk.py` guarda no APK como
`classes2.dex`. `MainActivity.smali` registra as pontes no WebView como `NtLink` e
`NtIngest`.

Se mexer no JS/CSS (`04-build/apktool/assets/www/`), só rode `bash 04-build/build_apk.sh`
(lembre de subir o `?v=` do `index.html` para o WebView não usar cache antigo).

## Testes

```bash
node 05-verification/tests/test-ntmax-parse.mjs    # unitário em sandbox vm: 83 PASS / 0 FAIL
node 05-verification/tests/test-ntmax-xtream.mjs   # unitário em sandbox vm: Xtream (XHR falso, player_api.php): 59 PASS / 0 FAIL
node 05-verification/tests/repro-splash.mjs        # Chromium: abertura (splash) -> login e retorno com lista: 26 PASS
node 05-verification/tests/repro-live.mjs          # Chromium: entrada -> boas-vindas -> Início -> Ao vivo (OK)
node 05-verification/tests/repro-listas.mjs        # Chromium: Conta -> Minhas listas -> adicionar/atualizar/trocar/remover/sair: 24 PASS
node 05-verification/tests/repro-tv.mjs            # Chromium com ponte NtLink falsa: QR na TV -> celular envia o link: 38 PASS
node 05-verification/tests/repro-xtream.mjs        # Chromium com servidor Xtream falso: Xtream e progresso do download M3U: 58 PASS
node 05-verification/tests/e2e-tv-link.mjs         # emulador x86_64 sem câmera (AVD NT_NoCam, porta 5560): APK real de ponta a ponta: 103 PASS / 0 FAIL
node 05-verification/tests/e2e-lista-grande.mjs    # idem: lista M3U sintética de 290.366 itens (~74 MB): 19 PASS / 0 FAIL na rodada válida de 2026-12-30 (build 0.7.3h) — ver abaixo
```

Todos os números acima foram reconferidos em 2026-12-31, exceto `e2e-lista-grande.mjs`: a
última rodada válida dele foi em **2026-12-30 com o build 0.7.3h** (a tentativa de reexecutar
no 0.7.3i parou em `== instalacao ==` e sobrescreveu `emulator-lista-grande-output.txt`, que
hoje só tem o cabeçalho e a instalação). A rodada válida no 0.7.3i ainda precisa ser repetida.

Os repros em Chromium usam caminhos fixos do Chromium/Playwright desta máquina
(`C:/Users/djnat/.9router/runtime/node_modules/playwright-core` e
`C:/Users/djnat/AppData/Local/ms-playwright/chromium-1254/...`) e servem `04-build/apktool/assets/www`
junto com `05-verification/testdata/` (listas M3U sintéticas, certificado HTTPS **de teste**
`xtream-selfsigned.crt`/`.key`, CN `ntmax-teste-local`, só para o servidor Xtream falso local).
Nenhuma lista real é usada. Os testes de Xtream usam um servidor Xtream **sintético**
(`player_api.php` falso, em `127.0.0.1`) com dados inventados (`painel.exemplo.com:8080`,
`usuario_teste`, `senha_teste`).

O `e2e-tv-link.mjs` sobe o emulador na porta 5560 (o MuMu em `emulator-5554` não é tocado),
espera o emulador ter rede, instala o APK, faz `pm clear`, abre o app, lê a URL do QR mostrado
na tela (jsQR no screenshot; se o retrato do emulador cortar o QR, lê o texto da tela via
`uiautomator dump`), testa a página HTTP da ponte com `adb forward`, envia um link sintético
(`http://127.0.0.1:<porta>/lista.m3u`, servido no PC e levado à TV por `adb reverse`) e confere
o logcat. Depois recomeça do zero e roda as rodadas de Xtream pelo celular: **senha errada**
(`Usuario ou senha Xtream incorretos.`, continua no login, nada salvo), **servidor que não
existe** (`naoexiste.invalid` → `Nao achei o servidor Xtream (naoexiste.invalid)…`),
**porta fechada** (`127.0.0.1` → `O servidor Xtream (127.0.0.1) recusou a conexao…`), **dados
certos** (5 itens: 2 canais, 2 filmes, 1 série; `list ready` + `catalog built` + app abre) e
**HTTPS autoassinado** (7× `ingest retry why=tls`, o servidor sintético recebe as 7 consultas
`player_api.php` — 1 login + 6 listas — e a lista é salva). A saída fica em
`05-verification/emulator-nocam-output.txt` e as capturas em
`05-verification/emulator-nocam-shots/` (`01…06`). Ele demora **~13 min** no total.

O `e2e-lista-grande.mjs` gera na hora a lista M3U sintética de 290.366 itens, serve pelo PC
(`adb reverse`) e repetiu a instalação/abertura do APK no mesmo emulador; na rodada válida
(2026-12-30, build 0.7.3h) foram **19 PASS / 0 FAIL**, com catálogo montado e reabertura sem
crash (`05-verification/emulator-lista-grande-shots/`: `01-login-qr.png`,
`02-durante-download.png`, `03-depois.png`, `04-reaberto.png`).

## Mapa das pastas

```
00-intake/        perguntas e respostas iniciais (INTAKE.md)
01-evidence/      APKs do alvo, capturas do aplicativo alvo, índice de evidências
02-rea/           apktool-base, apktool-split-x86_64, jadx-base (alvo decodificado),
                  vlc-oficial/3.7.1 (APKs oficiais do VLC p/ ARM) e vlc-oficial-extraido/
03-spec/          REA.md (arquitetura), FEATURES.md (funcionalidades), CLONE-PLAN.md (plano)
04-build/
  apktool/        projeto apktool do NTMax (é o que vira APK)
  native/         NtChrome.java + NtLinkBridge.java + NtIngestBridge.java + classes + classes.dex (classes2.dex do APK)
  assets/         arte NTMax original (make_assets.py gera logos/ícones)
  vendor-src/     pacote npm jsqr 1.4.0 (origem do jsQR.js)
  signing/        ntmax.keystore (dev)
  rework/         scripts de desminificação e cópias "pretty" dos JS do alvo (estudo)
  out/            APKs intermediários e NTMax-0.7.3.apk
05-verification/  testes, testdata/ (M3U sintéticas, servidor Xtream sintético, cert https de teste),
                  capturas, emulator-shots/, emulator-nocam-shots/, emulator-lista-grande-shots/,
                  relatório de paridade
06-delivery/      este README e PROVENANCE.md
```

## Créditos e licença

- Código e assets do aplicativo alvo (0.7.3): usados como base pelo NTMax por declaração do usuário ("Tenho permissão — usar o APK como base"). Detalhes em `06-delivery/PROVENANCE.md`.
- `jsQR` (leitor de QR): Apache-2.0, licença em `assets/www/js/vendor/jsQR.LICENSE.txt`.
- `qrcode.js` (gerador de QR que desenha o QR na tela da TV sem câmera): já vinha dentro do aplicativo alvo, sem alteração — Copyright (c) 2009 Kazuhiko Arase, MIT
  (`assets/www/js/vendor/qrcode.js`).
- Libs nativas ARM do player: **VLC for Android 3.7.1** oficial (VideoLAN,
  `https://get.videolan.org/vlc-android/3.7.1/`): `libvlc.so` e `libvlcjni.so` (LibVLC 3.0.23,
  LGPL-2.1+/GPL-2.0+ do VLC) e `libc++_shared.so` (libc++ do Android NDK, Apache-2.0 com
  exceção LLVM). A pasta `02-rea/vlc-oficial/3.7.1/` guarda os APKs originais e os `.sha256`.
- Demais bibliotecas de terceiros que já vinham no aplicativo alvo (hls.js, mpegts.js, tweetnacl,
  qrcode.js): licenças originais mantidas em `assets/www/js/vendor/*LICENSE*`.
- A skill `clonar-programa` é de uso pessoal/educacional, não comercial, no nome de
  **Dark Sem Filtro**; o NTMax foi produzido com ela e o crédito deve ser mantido nas cópias.
