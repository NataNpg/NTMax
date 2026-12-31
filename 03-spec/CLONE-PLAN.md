# Plano do clone — NTMax

## Stack

- **Base:** APK do aplicativo alvo 0.7.3 (permissão do usuário: "usar o APK como base"), decodificado com
  apktool 3.0.3 e remontado.
- **Android:** manifesto/apktool.yml ajustados (package `com.ntmax.tv`, label "NTMax", sem
  PairIP, + CAMERA, `uses-sdk minSdkVersion 23` / `targetSdkVersion 36` — o aplicativo alvo tem minSdk 32;
  assinatura v1+v2+v3); `MainActivity.smali` passa a usar `NtChrome` e registra a ponte
  `NtLinkBridge` no WebView como `NtLink`; `classes2.dex` novo (16.720 bytes) compilado de
  `04-build/native/src/br/com/comboflix/tv/NtChrome.java` + `NtLinkBridge.java`.
- **Nativo:** libs x86_64 do split original do aplicativo alvo (libVLC 3.0.22-rc1) + libs oficiais do
  VLC for Android 3.7.1 (LibVLC 3.0.23, VideoLAN) para **arm64-v8a** e **armeabi-v7a** em
  `02-rea/vlc-oficial-extraido/` (libc++_shared, libvlc, libvlcjni), copiadas por
  `pack_apk.py`; 121 símbolos JNI `Java_*` iguais nas 3 ABIs.
- **Web:** `assets/www/js/ntmax.js` (adaptador M3U + telas de entrada/listas + abertura/splash +
  modo TV com QR e recebimento do link do celular), `css/ntmax.css`, `js/vendor/jsQR.js`
  (biblioteca livre, licença em `jsQR.LICENSE.txt`), `js/vendor/qrcode.js` (já vinha no aplicativo alvo,
  sem alteração; passou a ser usado para desenhar o QR na TV), `index.html` com o bloco
  `#nt-splash` da abertura, assets de marca NTMax.
- **Tema nativo:** `res/values/styles.xml` (`NTMaxTheme`, fundo `#070709` + splash do Android 12+
  com o ícone do app), aplicado no `<application>` do manifesto.
- **Build:** `bash 04-build/build_apk.sh` (apktool b → pack_apk.py → zipalign → apksigner com
  `signing/ntmax.keystore` alias `ntmax`). Saída: `out/NTMax-0.7.3.apk`.
- **Verificação:** `tests/test-ntmax-parse.mjs` (Node `vm`, 73 verificações),
  `tests/repro-live.mjs`, `tests/repro-splash.mjs` (26 verificações), `tests/repro-listas.mjs`
  (24 verificações) e `tests/repro-tv.mjs` (38 verificações; QR na TV com ponte `NtLink` falsa)
  em Chromium/Playwright local com `testdata/` sintético; capturas no MuMu via adb (1º build) e
  no emulador x86_64 `NTG_Test` (Android 17/API 37: instala, abre, abertura sai, login + câmera
  `stream ok`, sem crash; capturas cortadas na lateral porque o emulador ficou em retrato);
  `tests/e2e-tv-link.mjs` no emulador x86_64 **sem câmera** `NT_NoCam` (Android 17/API 37, porta
  5560): APK real entra no modo TV, abre a ponte Java na porta sorteada, mostra QR + URL, recebe
  o link sintético pelo POST da página local, baixa a lista e desliga a ponte — ver
  `05-verification/emulator-nocam-output.txt` e `emulator-nocam-shots/`.

## Mapa "componente do alvo → componente nosso"

| aplicativo alvo 0.7.3 | NTMax |
|---|---|
| `br.com.comboflix.tv.MainActivity` (WebChromeClient padrão) | mesmo smali + `new NtChrome()` + `NtChrome.ensureCamera()` + `addJavascriptInterface(NtLinkBridge, "NtLink")` |
| — (TV sem câmera: "o qr code nao esta disponivel na tv") | `NtLinkBridge.java` (ponte HTTP local com token) + modo TV em `ntmax.js` (`enterTvMode`, `qrImage`, `onPhoneLink`, `stopTvLink`) + estilos em `ntmax.css` |
| `com.pairip.*` | removido do manifesto (não é usado) |
| `assets/www/js/app.js`, `screens.js`, `mobile.js`… | mesmos arquivos, só texto de marca trocado (marca original do alvo → NTMax/ntmax) |
| `assets/www/js/api.js` | mantido no disco, mas `window.API` é sobrescrita por `ntmax.js` |
| `Screens.login` (original: conta/código TV) | reescrita em `ntmax.js`: câmera QR + campo de link |
| `Screens.listAddScreen` (original: provedor/usuário/senha) | reescrita em `ntmax.js`: "Adicionar lista" com campo de link M3U, mesmas classes/estilo (`#ml-add`, `#nt-url`, `#nt-add-go`) |
| `Screens.listsScreen` ("Minhas listas"), diálogos e toasts de lista | **original sem alteração**, alimentado por `API.me()`, `API.listRefresh()` e `API.listRemove()` |
| `img/maxpro-logo*.png`, ícones, `og` | `img/ntmax-logo*.png`, `ntmax-emblem.png`, `og-ntmax.jpg` (arte do print em vermelho), mipmaps próprios |
| Backend RQB | catálogo local M3U em `localStorage` + memória |
| — (novo pedido: abertura moderna ao iniciar) | `#nt-splash` em `index.html` + controlador em `ntmax.js` + `NTMaxTheme` em `res/values/styles.xml` (tema nativo Android 12+) |
| — | `js/vendor/jsQR.js`, `css/ntmax.css`, `js/ntmax.js` (novos) |

## Marcos

- **M0 — esqueleto:** APK remontado e assinado, instalado no MuMu; login novo + adaptador
  carregando lista por link. *(feito)*
- **M1 — P0 completo:** QR (jsQR) + campo de link + armazenamento de listas + catálogo
  canais/filmes/séries + telas originais alimentadas pela API local; "Minhas listas" é a tela
  original e "Adicionar lista" segue as classes originais. *(feito; leitura de QR por câmera
  real não testada; fluxo de listas verificado no repro local `tests/repro-listas.mjs`, 24
  verificações)*
- **M2 — contratos e erros:** mensagens de erro (HTML, HLS, HTTP, rede, timeout), refresh,
  remoção, dedupe, lista grande sem corte (memória + link rebaixado ao reabrir), timeout 180 s
  com contador. *(feito; 73 testes)*
- **M3 — polimento:** marca NTMax aplicada (logo no topo, título, package, ícone),
  verificação visual contra as 10 telas do usuário; abertura própria (overlay escuro com logo
  vermelho, frase "Canais · Filmes · Séries · Ao vivo" e barra, mín. 2 s, saída ~0,6 s) +
  tema nativo `NTMaxTheme`; libs ARM para TV; QR na TV com envio do link pelo celular
  (`NtLinkBridge` + modo TV). *(feito no repro local, no emulador x86_64 com o APK de 2026-12-29
  e no emulador sem câmera `NT_NoCam`; pendente reinstalar e conferir no MuMu e testar
  instalação/execução — e o QR com celular real — numa TV ARM real)*

## Riscos e decisões

- **Cota do localStorage (~5 MB):** listas M3U grandes (dezenas de MB) não cabem. Decisão:
  nunca cortar a lista; sessão usa memória; listas com link são rebaixadas ao reabrir.
- **Timeout de provedores lentos:** aumentado para 180 s com contador na tela.
- **Sem câmera na TV:** (relato do usuário "o qr code nao esta disponivel na tv") em vez de só
  mostrar o aviso, o app entra no modo TV: mostra um QR com a URL de uma página local servida
  pelo próprio app (`NtLinkBridge`, token aleatório, só na mesma rede Wi-Fi) onde o celular cola
  e envia o link M3U; a TV carrega a lista e a ponte fecha. Sem servidor externo. Testado no
  Chromium com ponte falsa (`repro-tv.mjs`, 38 PASS) e no emulador sem câmera `NT_NoCam` com o
  APK real (`e2e-tv-link.mjs`); não testado com TV ARM real + celular real na mesma rede.
- **ABI:** o 1º APK (2026-12-27/28) tinha só x86_64 (MuMu) e por isso a TV ARM recusou com
  "Ocorreu um problema ao analisar o pacote.". Em 2026-12-29 entraram as libs oficiais do VLC
  3.7.1 para arm64-v8a e armeabi-v7a (`native-code: arm64-v8a, armeabi-v7a, x86_64`); a
  instalação/execução numa TV ARM real ainda não foi testada. O `libvlc.so` ARM é 3.0.23
  (oficial) e o x86_64 continua o 3.0.22-rc1 do split original.
- **TV:** precisa de Android 6.0+ (minSdk 23 no build das 20:10; o das 19:52 tinha minSdk 32 =
  Android 12L e a TV recusou com "Ocorreu um problema ao analisar o pacote.") e de permitir
  "instalar apps desconhecidos"; o APK final (2026-12-29 20:40) tem 150.606.375 bytes, SHA-256
  `568476373c9d2d06f1e80726d6ae20dbb8856c2c240a82fc051675529e30ca36` (conferir o tamanho após a
  transferência; o build anterior das 20:10 tinha 150.589.991 bytes, `d4932408…06d0`).
- **Reinstalar apaga a sessão atual:** a lista real que estava só na memória do WebView se perde
  ao reinstalar; o build novo passa a guardar o link para baixar de novo sozinho.
- **Dados do usuário:** nenhuma lista/URL real vai para evidência, log ou documentação.
