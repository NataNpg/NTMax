# NTMax

App de TV **NTMax 0.7.3** (pacote `com.ntmax.tv`) — clone/rebrand do aplicativo alvo (0.7.3) com
abertura própria, logo vermelho e a lista IPTV vindo de **link M3U** (colado ou QR Code) ou de
uma **conta Xtream** (servidor, usuário e senha).

## Baixar e instalar

O APK assinado fica na página de Releases:
**[NTMax 0.7.3 — build 0.7.3j](https://github.com/NataNpg/NTMax/releases/tag/v0.7.3)**
(arquivo `NTMax-0.7.3.apk`).

| | |
|---|---|
| Pacote | `com.ntmax.tv` (convive com o aplicativo alvo original) |
| Versão | 0.7.3 (versionCode 703) |
| Tamanho | 150.671.911 bytes |
| SHA-256 | `a0d9c6970edbbc7525c4efccbc59f7836a9f0c9e26ecde005732979d4d422b29` |
| Android | 6.0+ (minSdk 23, targetSdk 36) |
| ABIs | `arm64-v8a` e `armeabi-v7a` (TV/celular ARM) e `x86_64` (emulador) |

Envie o APK para a TV, abra pelo gerenciador de arquivos e permita instalar apps desconhecidos
para ele. Confira o tamanho do arquivo na TV antes de instalar; se for diferente, a
transferência cortou o arquivo.

## O que tem no build 0.7.3j

- Rebrand do aplicativo alvo: nome **NTMax**, pacote `com.ntmax.tv`, ícone/logo vermelho, splash
  próprio e tema nativo.
- Lista IPTV por **link M3U** (colando ou lendo o QR Code pela câmera) ou por **Xtream**
  (servidor, usuário e senha), com adição, atualização, troca e remoção de listas em
  "Minhas listas".
- **TV sem câmera:** a tela de entrada mostra um **QR Code**; o celular, na mesma rede Wi-Fi,
  abre a página servida pela própria TV e envia o link ou os dados do Xtream.
- Download e leitura da lista **em streaming** pela ponte nativa `NtIngestBridge` (a lista não
  é cortada).
- Mensagens de erro específicas do Xtream, nova tentativa HTTPS aceitando o certificado do
  servidor e troca `http` ↔ `https`.
- **Novo neste build:** cartão **"Solicitar lista pelo WhatsApp"** com QR Code na tela
  **Configurações** — (42) 99804-0495.

Passo a passo de uso, mensagens de erro e limites conhecidos: [06-delivery/README.md](06-delivery/README.md)
(esse documento descreve o build 0.7.3i, imediatamente anterior; o cartão do WhatsApp entrou no
0.7.3j).

## Estrutura do repositório

| Pasta | Conteúdo |
|---|---|
| `00-intake/` | Pedido, escopo e histórico ([INTAKE.md](00-intake/INTAKE.md)) |
| `01-evidence/EVIDENCE-INDEX.md` | Índice das evidências coletadas (os arquivos de evidência ficam fora do repo) |
| `03-spec/` | Engenharia reversa, funcionalidades e plano ([REA.md](03-spec/REA.md), [FEATURES.md](03-spec/FEATURES.md), [CLONE-PLAN.md](03-spec/CLONE-PLAN.md)) |
| `04-build/` | Código próprio: `native/src` (pontes Java), `apktool/assets/www/{index.html,css/ntmax.css,js/ntmax.js}`, `assets/` (arte da marca), `vendor-src/` (jsQR), `build_apk.sh`, `pack_apk.py` |
| `05-verification/` | Relatório de paridade, testes (`tests/`), dados sintéticos (`testdata/`) e capturas |
| `06-delivery/` | [README de entrega](06-delivery/README.md) e [PROVENANCE.md](06-delivery/PROVENANCE.md) (o que veio do aplicativo alvo e o que é próprio) |

**Não está no repositório:** o APK base do aplicativo alvo, os splits, o projeto apktool decodificado da
base original (`smali/`, `res/` original, `assets/www` original), as libs oficiais do VLC
usadas para montar o APK e a chave de assinatura local (`04-build/signing/`). O APK em si está
nas Releases.

Para recompilar (o que fizer localmente precisa do projeto apktool completo com a base
original): `NTMAX_KS_PASS=<senha do keystore> bash 04-build/build_apk.sh`. A senha do
keystore não está no repositório.

## Testes

Os testes de `05-verification/tests/` rodam em Node 26 + Chromium (Playwright) com dados
sintéticos; os caminhos do Chromium/Playwright estão fixos no topo de cada script (ajuste ao seu
ambiente). Saídas em `05-verification/*.txt`.

## Créditos e licenças

- LibVLC/VLC for Android 3.7.1 (VideoLAN) — GPL-2.0+ / LGPL-2.1+; `libc++_shared` — Apache-2.0
  com exceção LLVM.
- jsQR 1.4.0 — Apache-2.0; qrcode.js — MIT (Kazuhiko Arase); hls.js e mpegts.js — Apache-2.0;
  tweetnacl — Unlicense (já vinham no aplicativo alvo).
- Detalhes em [06-delivery/PROVENANCE.md](06-delivery/PROVENANCE.md).
