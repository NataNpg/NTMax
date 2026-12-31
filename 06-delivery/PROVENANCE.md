# Proveniência — NTMax 0.7.3

## Alvo

- **App:** aplicativo alvo (RQB APPS), pacote `br.com.comboflix.tv`, versionName 0.7.3 / versionCode 703.
- **Origem:** APK instalado no **MuMu Player** do usuário (adb `127.0.0.1:16384`), extraído com
  `adb pull` em **2026-12-27**.
- **Splits puxados** (em `01-evidence/apk-alvo/`):

  | Arquivo | Bytes | SHA-256 |
  |---|---|---|
  | `br.com.comboflix.tv-0.7.3-base.apk` | 8.813.857 | `17d1be21e7d41b964645520479fa2b19b6b99f189b922822332ae6fde0ad54be` |
  | `br.com.comboflix.tv-0.7.3-split_config.hdpi.apk` | 65.824 | `b11741944b1d3494ae8e48119e61cd1830bb9dc1f0e666e7e3de9717297e8774` |
  | `br.com.comboflix.tv-0.7.3-split_config.x86_64.apk` | 58.163.558 | `d33216dc5e0090b50c630895aaff21771c89c3019cc1ff208e9574b614355308` |

- **Relação declarada pelo usuário** (em `00-intake/INTAKE.md`): *"Tenho permissão — usar o APK
  como base"* → modo **copiar/rebrand**. O usuário informou manter projetos próprios NTPlay/NTV/
  NTFlix e que o rebrand segue o mesmo fluxo (apktool + smali + dex custom + assinatura própria).
- A responsabilidade legal pelo uso do app derivado é de quem o usa. O aplicativo alvo original não foi
  baixado de loja por este projeto: veio do aparelho do usuário.

## O que foi copiado do aplicativo alvo

Do split base decodificado com apktool 3.0.3 (`02-rea/apktool-base/`), e do split x86_64
(`02-rea/apktool-split-x86_64/`):

- `classes.dex` original (Kotlin/Java do app, incluindo as classes `com.pairip.*`, que ficam no
  dex mas não são mais referenciadas no manifesto).
- `res/` (layouts, drawables, valores; exceto `res/xml` que só servia aos metadados de split e o
  ícone, trocado).
- `assets/www/` original (HTML, CSS, JS do app, fontes, imagens), com as alterações listadas
  abaixo.
- `lib/x86_64/libc++_shared.so`, `lib/x86_64/libvlc.so`, `lib/x86_64/libvlcjni.so`, copiadas sem
  alteração pelo `04-build/pack_apk.py` (player nativo VLC).
- O texto/estrutura dos JS do alvo também foi copiado "pretty" para `04-build/rework/deobf/` só
  para estudo (não vai para o APK).

## O que foi criado (próprio)

- **Marca NTMax:** arte do logo feita a partir do print enviado pelo usuário (cidade neon com
  símbolo de play) recolorida em vermelho, com o texto "NTMax". Arquivos-fonte em
  `04-build/assets/` (`ntmax-art.png`, `ntmax-emblem-transparent.png`, `make_assets.py`), que
  geram `icon-*.png`, `ntmax-logo*.png`, `ntmax-emblem-transparent.png` e `og-ntmax.jpg`.
  Os ícones substituem `icon.png`, `img/icon-180.png`, `res/mipmap-{xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png`.
- `04-build/apktool/assets/www/css/ntmax.css` — estilos das telas novas, do modo TV (QR) e da
  abertura (predominantemente reuso das classes originais) — 9.710 bytes, SHA-256
  `7b0118994a74641d1ca2da95cf1689d1ffaf17e5af24e05a1df900b2a3691c19`.
- `04-build/apktool/assets/www/js/ntmax.js` — adaptador M3U + telas de entrada/listas +
  abertura (splash) + modo TV (QR na tela e recebimento do link enviado pelo celular) — 50.509
  bytes, SHA-256 `1cf4c1717449b8fe49e3cb21e60a8f55d3ab3920096e3133c0ef787012d6fae7` (o mesmo
  arquivo está dentro do APK).
- Marcação da abertura (`#nt-splash`) e do modo TV acrescentada em
  `04-build/apktool/assets/www/index.html` (3.991 bytes, SHA-256
  `ea2f991b56b09aa4a666d4e1398ac6e7c9c7b3246578683fd9ffe63fdfcaa5ba`).
- `04-build/apktool/res/values/styles.xml` — tema nativo `NTMaxTheme` (fundo `#070709`, ícone do
  app na tela de abertura do sistema Android 12+), novo; 698 bytes, SHA-256
  `0a0789d324274e24c1fc238247dca85865edfdd775471b9b28ad328629655c8a`.
- `04-build/native/src/br/com/comboflix/tv/NtChrome.java` e
  `04-build/native/src/br/com/comboflix/tv/NtLinkBridge.java` (ponte do QR na TV: página HTTP
  local com token aleatório onde o celular envia o link M3U; SHA-256 do `.java`
  `1079a0ba55e4b45c661c335af5c45af07ae2fbf2ce14aecd7bac32e2c1d8a539`) → compilados juntos com
  JDK 21 + d8 (`--min-api 23`) para `04-build/native/dex/classes.dex`, empacotado como
  `classes2.dex` (16.720 bytes, SHA-256
  `8a7a6195859c15c7d45373cd8fb087786efed721161418a5d19092ac91d7ebef`).
- `04-build/signing/ntmax.keystore` (alias `ntmax`, `CN=NTMax`), **chave de desenvolvimento**;
  a senha está no `build_apk.sh` apenas para uso local e não deve ser reutilizada/publicada.
- `04-build/pack_apk.py` e `04-build/build_apk.sh` — empacotamento e assinatura.

## Bibliotecas de terceiros acrescentadas ao APK

| Biblioteca | Versão | Origem | Licença | Arquivos |
|---|---|---|---|---|
| jsQR | 1.4.0 | pacote npm `jsqr-1.4.0.tgz` guardado em `04-build/vendor-src/jsqr/` | Apache-2.0 | `assets/www/js/vendor/jsQR.js`, `jsQR.LICENSE.txt` |
| VLC for Android — libs nativas ARM (LibVLC 3.0.23) | 3.7.1 | `https://get.videolan.org/vlc-android/3.7.1/VLC-Android-3.7.1-arm64-v8a.apk` (47.990.842 bytes, SHA-256 `bea9ea0cdecfd8f461ef305d2afe5d1ac1459cfb9156acce2f615788a486de74`) e `VLC-Android-3.7.1-armeabi-v7a.apk` (47.073.346 bytes, `a6a7f940e4bd190c9a70f3f0dc97c1c402c10200af20edac7a1d452b24abd8a0`); ambos com SHA-256 igual ao `.sha256` oficial; guardados em `02-rea/vlc-oficial/3.7.1/` | VLC: GPL-2.0+; LibVLC: LGPL-2.1+; libc++ (NDK): Apache-2.0 com exceção LLVM | `lib/arm64-v8a/` e `lib/armeabi-v7a/`: `libc++_shared.so`, `libvlc.so`, `libvlcjni.so` |

As bibliotecas `hls.light.min.js`, `mpegts.min.js`, `nacl-fast.min.js` e `qrcode.js` (com suas
licenças) já vinham no aplicativo alvo e não foram alteradas. O `qrcode.js` (MIT, Copyright (c) 2009
Kazuhiko Arase) passou a ser usado pelo `ntmax.js` para desenhar o QR Code na tela da TV sem
câmera; o `jsQR` lê o QR pela câmera.

As libs ARM foram extraídas dos APKs oficiais **sem alteração** para `02-rea/vlc-oficial-extraido/`
e entram no APK pelo `pack_apk.py` (a lib `libmla.so` do VLC não é usada: nada no app a
referencia):

| Arquivo | Bytes | SHA-256 |
|---|---|---|
| `arm64-v8a/libc++_shared.so` | 1.253.544 | `cd61762848882a16c8244c964a6f396c0caa0b440588a210ce9cc4ab0e6d9f0c` |
| `arm64-v8a/libvlc.so` | 42.827.720 | `5155c767d8d28294296f358bffb890ac537df99eb9a5cc26931bbeb08b5b2ad4` |
| `arm64-v8a/libvlcjni.so` | 94.296 | `93d40e1fb2b2cefdbc1a01c3494eef11883be00cb33eaa3d29044f93742081fb` |
| `armeabi-v7a/libc++_shared.so` | 554.808 | `ceaebc3acbb86a3a4b6fa15b70e846430a6fead1fd1544a28e79f0a69aec7743` |
| `armeabi-v7a/libvlc.so` | 38.402.400 | `d7a1f4b24e12c7d3631b49940f0d5a87b34bb7deb1fdda67559fa6d9f80676eb` |
| `armeabi-v7a/libvlcjni.so` | 83.544 | `f02995f3e5b31b27f395b3e2f22053f3f31ba345ceb3cc5843c47cf718acedd9` |

## Alterações em relação ao split base (diff `02-rea/apktool-base` → `04-build/apktool`)

**25 arquivos alterados:**

| Arquivo | Alteração |
|---|---|
| `AndroidManifest.xml` | package → `com.ntmax.tv`; remove `com.pairip.application.Application`, `com.pairip.licensecheck.LicenseActivity`, `CHECK_LICENSE`, metadados de split/stamp do Play; + `CAMERA`, `uses-feature camera`/`camera.autofocus` (não obrigatórias); activity → `br.com.comboflix.tv.MainActivity`; `application android:theme="@style/NTMaxTheme"`; + `<uses-sdk android:minSdkVersion="23" android:targetSdkVersion="36"/>` (o original tinha minSdk 32) |
| `apktool.yml` | `doNotCompress` ganha `so` (libs nativas armazenadas sem compressão); `minSdkVersion` 32 → 23 |
| `smali/br/com/comboflix/tv/MainActivity.smali` | usa `NtChrome` no lugar do `WebChromeClient` padrão, chama `NtChrome.ensureCamera(...)` e registra a ponte `NtLinkBridge` no WebView com o nome `NtLink` |
| `res/values/strings.xml` | `app_name`: marca original do alvo → "NTMax" |
| `res/values/public.xml` | ids remanescentes do recurso `xml/splits0` removido |
| `assets/www/index.html`, `config.xml`, `css/pwa.css` | título/marca e inclusão de `ntmax.css`, `ntmax.js`, `vendor/jsQR.js` e `vendor/qrcode.js` (este já existia no projeto, sem alteração; passou a ser carregado para desenhar o QR na TV) |
| `assets/www/js/app.js`, `config.js`, `creds.js`, `device.js`, `listcache.js`, `mobile.js`, `pwa.js`, `screens.js`, `tvlista.js`, `web.js` | apenas troca de textos de marca (marca original do alvo → "NTMax"/"ntmax"); nenhuma lógica alterada |
| `assets/www/icon.png`, `img/icon-180.png`, `img/maxpro-logo.png`, `img/maxpro-logo-tv.png` | conteúdo substituído pelas imagens NTMax (os dois `maxpro-logo*.png` foram mantidos nesses nomes porque o HTML/JS original os referencia) |
| `res/mipmap-xhdpi/ic_launcher.png`, `res/mipmap-xxhdpi/ic_launcher.png`, `res/mipmap-xxxhdpi/ic_launcher.png` | ícone NTMax |

**9 arquivos novos:** `assets/www/css/ntmax.css`, `assets/www/js/ntmax.js`,
`assets/www/js/vendor/jsQR.js`, `assets/www/js/vendor/jsQR.LICENSE.txt`,
`assets/www/img/ntmax-emblem.png`, `assets/www/img/ntmax-logo.png`,
`assets/www/img/ntmax-logo-tv.png`, `assets/www/img/og-ntmax.jpg`, `res/values/styles.xml`.

**Removidos do projeto apktool:** `res/xml/splits0.xml` (metadado de split), `smali/com/pairip/`
(não referenciado), `assets/www/img/og-maxpro.jpg` (substituído por `og-ntmax.jpg`).

**Acrescentados no empacotamento (`pack_apk.py`, não no apktool):** `classes2.dex` e 9 libs
nativas — `lib/x86_64/` (do split original do aplicativo alvo) e `lib/arm64-v8a/`, `lib/armeabi-v7a/`
(oficiais do VLC 3.7.1): `libc++_shared.so`, `libvlc.so`, `libvlcjni.so` em cada pasta.

## Dados e privacidade

- **Nenhuma lista real** do usuário, URL de provedor, usuário/senha ou dado de conta foi
  incluído no APK, nos testes, nos logs ou nesta documentação. Os testes usam listas sintéticas
  em `05-verification/testdata/`.
- As capturas `01-evidence/screens-alvo/usuario/maxpro-01..10.png` foram enviadas pelo
  usuário e contêm dados da conta dele (usuário/provedor); ficam apenas como evidência de
  referência e não entram no app.

## Assinatura

- `out/NTMax-0.7.3.apk` — **150.606.375 bytes**, SHA-256
  `568476373c9d2d06f1e80726d6ae20dbb8856c2c240a82fc051675529e30ca36` (build de 2026-12-29 20:40,
  com libs VLC para `arm64-v8a`, `armeabi-v7a` e `x86_64`; `minSdkVersion 23` = Android 6.0+,
  `targetSdkVersion 36`; 65 entradas; inclui o envio do link pelo celular — `NtLinkBridge` no
  `classes2.dex` e o modo TV no `ntmax.js`/`ntmax.css`/`index.html`);
  certificado próprio `CN=NTMax` (SHA-256 `40b1949b…7a8d`), esquemas **v1 + v2 + v3**,
  `apksigner verify` OK.
- Substitui os builds de 2026-12-29 20:10 (150.589.991 bytes, SHA-256 `d4932408…06d0`), 19:52
  (150.589.991 bytes, SHA-256 `3dd99d61…5b529`, minSdk 32 → só v3, recusado na TV) e de
  2026-12-28 (67.334.255 bytes, SHA-256 `54ecca04…0a75`, libs só `x86_64`).
- Não é distribuível como atualização do aplicativo alvo (pacote e chave diferentes).
