# Funcionalidades — NTMax (aplicativo alvo 0.7.3 + lista M3U por QR)

Legenda de prioridade: **P0** = sem isso não serve; **P1** = importante; **P2** = complemento.
Estado de paridade em `05-verification/RELATORIO-PARIDADE.md`.

## P0

### F1. Tela de entrada (login NTMax)
- **Entrada:** tela `login` original substituída por `ntmax.js` usando as classes originais
  (`lg-*`, `qr-frame`, etc.).
- **Fluxo:** câmera aponta para QR (jsQR) **ou** campo "Link da lista M3U" + botão "Carregar lista".
  Também aceita colar texto M3U (via teclado do Android / bridge de teclas).
- **Estados:** aguardando leitura; câmera pedindo permissão; câmera negada/ausente
  (`.nt-nocam`, permite link manual); buscando ("Buscando e lendo a lista…" + segundos);
  sucesso (segue para o app); erro.
- **Validações/erros:** nada para carregar; texto que não é link nem lista; página HTML em vez
  de lista; `.m3u8` de canal HLS; HTTP ≠ 2xx; falha de rede; tempo esgotado (180 s).
- **Aceite:** com o link `lista.m3u` sintética, carrega em < 2 s e abre a tela de boas-vindas.

### F2. Leitura de QR Code
- QR com texto `#EXTM3U…` ou base64 de M3U → lista.
- QR com URL http(s) → baixa a lista do link.
- Permissão `CAMERA` declarada; `NtChrome.onPermissionRequest` libera só `RESOURCE_VIDEO_CAPTURE`;
  `ensureCamera()` pede a permissão ao abrir.
- **Aceite:** em aparelho com câmera, apontar para o QR carrega a lista; sem câmera, a tela
  não trava e mostra o aviso.

### F3. Minhas listas (adicionar/trocar/atualizar/remover)
- Tela **"Minhas listas"**: é a tela **original** `Screens.listsScreen` (não substituída), aberta
  em Conta → "Minhas listas"; carrega os dados de `API.me()` e usa os diálogos, tags e toasts
  originais do app. Cada linha mostra número, título, subtítulo e "Em uso"/"OK para usar";
  rodapé com "＋ Adicionar lista", "⟳ Atualizar lista em uso" e "N de 5 listas".
- Tela **"Adicionar lista"**: `Screens.listAddScreen` original (que pedia provedor/usuário/senha)
  foi substituída por um formulário de link M3U com as mesmas classes/estilo
  (`#ml-add`, `.lv-top`, `.act-login`, `.lg-field`, `#nt-url`, `#nt-add-go`). Ao adicionar com
  sucesso, chama `App.listAdded`: volta para "Minhas listas", marca a nova como "Em uso" e mostra
  o toast original "Lista adicionada e em uso.".
- Ações: **Adicionar lista**; escolher uma linha → diálogo original com "Usar esta lista"
  (troca a lista ativa, toast "Lista trocada.") e "Sair desta lista" (remove; se for a última,
  avisa e volta para a tela de entrada com "Você saiu da lista. Entre com outra.");
  **Atualizar lista em uso** (`API.listRefresh()`; toast "Lista atualizada: N canais, M filmes e
  K séries.").
- Limite: 5 listas (`me().max_lists`), igual ao original.
- Dedupe: mesma URL (ignorando barra final) ou mesma lista do QR não duplica.
- Armazenamento: `ntmax.lists.v2`. Lista grande que não cabe no localStorage fica inteira na
  memória (sem corte); se veio de link, guarda só o link e **baixa de novo ao abrir o app**.
- Diferença conhecida: no original o subtítulo da linha mostra "Usuário X · Provedor Y · host";
  no NTMax a lista local não tem usuário/provedor, então aparece só o host (vazio para lista só
  de QR).
- **Aceite:** adicionar `lista2.m3u` → aparece como 2ª lista "Em uso" com o toast original;
  trocar para a 1ª remarca "Em uso" e recarrega o catálogo; atualizar mostra a contagem; remover
  volta para a outra; remover a última volta para a tela de entrada. *(verificado no repro local
  `tests/repro-listas.mjs`)*

### F4. Catálogo local (canais, filmes, séries)
- `parseM3U` + `buildCatalog` geram:
  - **Canais ao vivo**: itens com group-title de canais ou URL `.ts` fora de grupo de filmes/séries.
  - **Filmes**: grupo de filmes ou URL `.mp4/.mkv/...`; título limpo (remove ano/`[1080p]`/`[Dublado]`), ano separado.
  - **Séries**: detecta `S01E01`, `1x05`, `T01 Ep. 03`, `Episódio 04`; agrupa por título,
    ordena temporadas e episódios, id único mesmo com episódios repetidos.
- **Aceite:** lista sintética de 8 itens → 3 canais, 2 filmes, 1 série com 3 episódios em 2 temporadas.

### F5. Telas originais do aplicativo alvo preservadas
- Início, Ao vivo, Filmes, Séries, Futebol, busca, detalhe de filme/série, Configurações
  (assinatura/lista/perfil/segurança/player/tela/informações), "Quem está assistindo?",
  "Minhas listas", "Modo da tela", "Player e buffer" — **código original**, só alimentado pela
  `window.API` local e com a marca NTMax (`Screens.applyBrand`, logos/ícones próprios).
- **Aceite:** telas abrem com dados da lista local e mantêm layout/classes originais.

### F6. Abertura própria ao iniciar (splash) + tema nativo
- **Pedido do usuário:** "Criar uma abertura ao iniciar o aplicativo moderno e elegante." (não
  existe no aplicativo alvo).
- **Gatilho:** todo carregamento do `index.html` (1º acesso e retorno com lista salva).
- **Visual:** overlay `#nt-splash` em tela cheia (`z-index` alto, `pointer-events:none`): fundo
  `#070709` com luzes vermelhas suaves, logo NTMax com brilho pulsante e varredura de luz,
  frase "Canais · Filmes · Séries · Ao vivo" e barra animada.
- **Estados/transição:** aparece imediatamente; por baixo a tela real é montada (login ou
  Início); só começa a sair (classe `nts-out`, transição ~0,6 s) depois de pelo menos 2 s e
  quando a primeira tela real está pronta; então é removida do HTML. Guarda de segurança: sai em
  no máximo 15 s mesmo que algo trave.
- **Tema nativo (Android 12+):** `@style/NTMaxTheme` — janela `#070709`, splash do sistema com o
  ícone do app, animação de 420 ms; cobre o intervalo entre tocar no ícone e o WebView aparecer.
- **Aceite:** splash cobre a tela ao abrir, logo carrega, animações ativas, sai sozinha em
  ~2,3–2,7 s (mínimo 2 s + transição) tanto no login quanto no retorno com token, nunca fica
  presa e não bloqueia cliques. *(verificado em `tests/repro-splash.mjs` (26 PASS) e visto no
  emulador x86_64; não observado em TV real)*

### F8. QR na TV — envio do link pelo celular (TV sem câmera)
- **Pedido do usuário:** "o qr code nao esta disponivel na tv" → opção escolhida: "QR na TV,
  envio pelo celular"; mesma rede Wi-Fi da TV: "Sim".
- **Gatilho:** na tela de entrada, quando a câmera falha (`getUserMedia` rejeita, ex.:
  `NotFoundError`), `enterTvMode()` entra no modo TV em vez de só mostrar o aviso.
- **Tela:** a caixa da câmera vira um **QR Code** (gerado com o `qrcode.js` que já vinha no
  aplicativo alvo; `qrImage(url, 280)` → imagem `data:` URL em `#nt-tvqr-img`), com o rótulo
  "Enviar pelo celular", título "Leia o QR com o celular", a URL em texto (`#nt-tvurl`) e 3 passos:
  1. "Abra a câmera ou o navegador do celular e leia o QR"; 2. "Cole o link da sua lista M3U na
  página que abrir"; 3. "A lista carrega e o app abre".
- **Ponte (`NtLinkBridge`, Java, nome `NtLink` no WebView):** `start()` abre um `ServerSocket`
  em porta aleatória e devolve `{ok:true, url:'http://<ip-da-TV>:<porta>/<token>'}` (token de
  32 hex via `SecureRandom`); `stop()` desliga. Nada sai para a internet.
- **Página do celular:** `GET /<token>` (query ignorada) → HTML "Enviar lista para a TV" com
  `textarea name="link"`, botão "Enviar para a TV" e a dica "Use o navegador do celular no mesmo
  Wi-Fi da TV."; `POST /<token>` com campo `link` → entrega ao WebView
  (`window.__ntLink(texto)`) e responde "Link enviado! / A TV recebeu o link e esta carregando a
  lista. Pode fechar esta pagina.".
- **Estados/erros:** link vazio/só espaços → 400 "Cole o link da lista M3U antes de enviar.";
  caminho/token errado → 404 "Endereco expirado. Leia o QR Code de novo na TV."; método diferente
  de GET/POST → 405; corpo > 512 KB → 413. Cabeçalhos `Content-Type: text/html; charset=utf-8`,
  `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
- **Ao receber o link:** `onPhoneLink` registra `tv: link from phone len=N`, mostra "Link
  recebido do celular! Carregando a lista…", roda o mesmo `handleInput` do campo manual
  (`input len=N kind=url` → `fetch start` → `fetch done status=200` → `list added` → `list
  ready … persisted=true` → `finishLogin`), e `stopTvLink()` faz `NtLink.stop()` e registra
  `tv: link mode off` — a página do celular deixa de existir depois que a lista carrega.
- **Fallbacks:** sem ponte (`NtLink` ausente ou `ok:false`) → `tv: bridge unavailable` e volta ao
  aviso de câmera indisponível com o campo manual; link recebido fora da tela de entrada →
  ignorado e ponte desligada. Logs só registram porta e tamanho, nunca token nem link.
- **Aceite:** numa TV sem câmera, ler o QR (ou digitar a URL) no celular na mesma rede, colar o
  link M3U e enviar → a TV carrega a lista, sai da tela de entrada e a ponte fecha.
  *(verificado em `tests/repro-tv.mjs` (38 PASS, Chromium + ponte falsa) e no emulador sem câmera
  `NT_NoCam` com o APK real — `tests/e2e-tv-link.mjs`; **não verificado** em TV ARM real com
  celular real na mesma rede Wi-Fi)*

## P1

- **Atualizar lista em uso** (`listRefresh`): rebaixa do link e reconstrói o catálogo; erro HTTP
  propaga a mensagem.
- **Perfis locais**: "Quem está assistindo?" com perfil Principal e criação de perfis (o
  adaptador diz que perfis ficam salvos no aparelho).
- **Favoritos / Continuar assistindo / Buscas**: ficam no `Store` original do WebView.
- **Player**: libVLC nativo (x86_64, arm64-v8a, armeabi-v7a) + opções originais de player/buffer/zoom.

## P2 / neutro (mantido vazio de propósito)

- EPG, Futebol, Trending, Brand: adaptador devolve vazio/neutro (a lista M3U não traz esses dados).
- Login por código de TV / conta RQB: não existe no NTMax (vira `{token:'m3u'}` local).
- Gerenciamento/assinatura no painel do provedor: não aplicável.

## O que o produto NÃO faz

- Não vende, não hospeda e não fornece listas/canais (o termo de uso original é mantido).
- Não faz login em conta RQB nem acessa o backend do aplicativo alvo.
- Não lê EPG nem dados de futebol.
- Instala em Android 6.0 ou mais novo (minSdk 23, build de 2026-12-29 20:40; o build das 19:52
  exigia Android 12L/API 32 e foi recusado na TV).
- Em TV/celular ARM: as libs do player (VLC 3.7.1 oficiais para `arm64-v8a` e `armeabi-v7a`) estão
  no APK desde 2026-12-29, mas instalação e player em TV real ainda não foram confirmados (o
  erro "Ocorreu um problema ao analisar o pacote." apareceu no build só x86_64 e de novo com o
  build das 19:52, minSdk 32; o das 20:10 baixou o minSdk para 23 e assina em v1+v2+v3; o das
  20:40 mantém isso e acrescenta o QR na TV).
- Numa TV **sem câmera**, não lê QR pela câmera: mostra o QR com a URL da página local e espera
  o celular enviar o link pela mesma rede Wi-Fi (o campo de link manual continua disponível).
  Não há servidor externo, conta na nuvem nem envio pela internet.
- Lista vinda **apenas** do QR que não cabe no armazenamento não sobrevive a fechar o app
  (só listas com link são rebaixadas na reabertura).
