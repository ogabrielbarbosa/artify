# artify de desktop

App de Mac (Electron) com a conta do artify e quatro áreas na barra lateral:

- **Meus conteúdos** (⌘1): a pipeline da sua company, em colunas (Ideia, Roteiro, Pronto para gravar,
  Publicado), com busca e filtros. O card abre o roteiro e tem **Gerar narração** (manda o texto para a
  Voz) e **Criar vídeo** (projeto novo no Editor, com `artify-card.json` ligando ao card).
- **Editor de vídeo** (⌘2): o estúdio do HyperFrames (abaixo).
- **Voz** (⌘3): gerar narração, biblioteca de vozes, **clonar a sua voz** (grava no app ou envia arquivo)
  e **criar voz por descrição**. Histórico em `~/Library/Application Support/artify-desktop/Voz`.
- **Canva** (⌘4): o editor de carrossel (spec `docs/superpowers/specs/2026-11-30-canva-carrossel-design.md`).
  Páginas lado a lado num fundo com zoom (pinça, ⌘+/⌘−, ⌘0) e arraste (espaço ou dois dedos); texto,
  imagem, forma e fundo (cor ou foto com escurecer); mover, redimensionar, girar, guias de alinhamento,
  ⌘Z/⇧⌘Z, ⌘C/⌘V/⌘D, setas; estilos prontos (Twitter, Editorial, Bold, Minimal) e "Salvar como estilo";
  proporção (Instagram 1:1 e 4:5; documento do LinkedIn também 3:4 e 9:16). O doc fica em
  `pipeline_card.canvas` e é o mesmo do servidor (`packages/render/src/canvas.ts`, importado pelo alias
  `@canvas` do Vite). Escrita pela api (`PATCH /v1/pipeline/:id/canvas` com operações, `x-client: desktop`),
  com fila otimista e rebase (`renderer/src/canva/sync.mjs`); o assistente escreve pelo MCP e o app vê ao vivo
  (Realtime da `card_activity`, `src/canva.js`). Com o carrossel aberto, as imagens saem sozinhas ~3 s depois
  da última mudança: janela escondida no modo `#render` + `capturePage` (`src/export.js`), JPEG 92 de
  1080 px (PDF no LinkedIn), gravadas como mídia do card; publicar exige a exportação do doc atual
  (`canvas_not_exported`). Também "Salvar no Mac". Testes: `npm test` (api, sincronia e desfazer).
  Demonstração: `ARTIFY_DEMO=1` (com `ARTIFY_DEMO_LIVE=1`, um "Claude" escreve o card c11 ao vivo; precisa do
  `pnpm --filter @repo/render build`); `ARTIFY_EXPORT_DUMP=/pasta` grava o que a exportação gerou.

**Conta:** login com e-mail e senha (o mesmo do site) contra o Supabase de produção
(`src/config.json`: URL, anon key pública, API e site). A sessão fica cifrada pelo Keychain
(`safeStorage`, `sessao.bin`). Leitura direto do PostgREST com o JWT, sempre filtrando pela company do
`GET /v1/me` (como o site). `ARTIFY_DEMO=1` troca a conta por dados de exemplo (`src/demo.js`), só para
conferir as telas.

**Interface:** React 19 + Tailwind 4 em `renderer/` (os tokens de `apps/web/src/app/globals.css`),
compilada com Vite em `src/ui` (`npm run ui`; `npm start` compila e abre). Processo principal em `src/`.


App de desktop (Electron, macOS) que mostra o **estúdio do HyperFrames** com a identidade do artify.
A edição continua sendo feita pelo Claude com a skill `editor-video` (EDIT IA PRO, em
`~/.claude/skills/editor-video`); o app é a tela onde a pessoa vê e mexe na edição.

- **Acha sozinho** os estúdios no ar (portas 3002–3101, pelo `/__hyperframes_config` de cada um). Quando o
  Claude roda `python3 build.py estudio --sem-abrir`, o projeto aparece no app em até 3 s.
- **Abrir projeto** (⌘O): pasta do editor-video (`build.py estudio --sem-abrir`) ou qualquer projeto
  HyperFrames (`hyperframes@<versão do package.json> preview --background --no-open`).
- **Novo projeto** (⌘N): projeto HyperFrames em branco, vertical 1080×1920 (`hyperframes init --example blank
  --resolution portrait`), criado como **rascunho** em `~/Library/Application Support/artify-desktop/Rascunhos/`.
  **Salvar** (⌘S) pede nome e lugar (padrão `~/Movies`), fecha o estúdio, move a pasta e reabre. Fechar um
  rascunho pergunta: Salvar, Fechar sem salvar (fica em Rascunhos) ou Apagar.
- **Fechar estúdio**: `build.py estudio --parar` ou `hyperframes preview --stop` na pasta (nunca `--kill-all`).
- **Marca:** `src/brand.js` injeta no estúdio as cores de `apps/web/src/app/globals.css`, Outfit/Roboto,
  tema escuro fixo, troca "HyperFrames" por "artify" e esconde a propaganda do app deles. O vídeo (iframe da
  composição) não é tocado. Atualizou o HyperFrames e algo voltou ao visual antigo: confira os nomes das
  variáveis no CSS do estúdio (`node_modules/hyperframes/dist/studio/assets/*.css` no cache do npx).

Fica **fora do workspace do pnpm** (`!apps/video-editing` no `pnpm-workspace.yaml`), com `npm` e lockfile
próprios: o Electron não entra no build da Vercel nem nos Dockerfiles da VPS.

```bash
cd apps/video-editing
npm install
npm start                 # roda sem empacotar
npm run dev               # dev: interface pelo Vite (porta 5199) com recarga na hora; mudou src/*.js → o app reinicia
npm run icon              # refaz build/icon.icns a partir do glifo do logo
npm run build             # dist/mac-arm64/artify.app (sem assinatura da Apple)
codesign --force --deep -s - "dist/mac-arm64/artify.app"   # assinatura local (ad-hoc)
npm run install-app       # copia para /Applications
ARTIFY_SNAPSHOT=/tmp/x.png npm start   # captura a janela depois de 9 s e fecha (conferir visual)
```

## Voz com IA (VoiceStudio por baixo)

Botão **Voz** na barra de cima (ou ⌘J): escreve o texto, escolhe a voz, gera, ouve e "Colocar no
vídeo" (grava `assets/voz/*.wav` no projeto e um `<audio id="narracao">` no `index.html`).

- **Motor:** o backend do [VoiceStudio](https://github.com/debpalash/voicestudio) (AGPL-3.0, não
  entra neste repo) em `127.0.0.1:3900`. O app usa um que já esteja no ar ou sobe o da venv em
  `~/Library/Application Support/VoiceStudio/runtime/project` e o derruba ao sair. Log:
  `~/Library/Logs/artify/voz-motor.log`. Código: `src/voice.js`.
- **Modelos:** Kokoro (Apache-2.0) pelo `mlx-audio` nas vozes prontas (`pf_dora`, `pm_alex`, `pm_santa`);
  VoxCPM2 (Apache-2.0, sidecar instalado pela própria tela, ~5 GB) nas suas vozes (perfis do VoiceStudio)
  e no criar por descrição (`description`). O OmniVoice (padrão do VoiceStudio) é não comercial e não é usado.
  "Claude" vira "Clôd" só no áudio (`PRONUNCIATION` em `src/voice.js`).
- **"Mais vozes e clonar a sua voz"** abre o app do VoiceStudio, que se liga ao mesmo motor.
- **Pela linha de comando** (o Claude usa): `node scripts/voz.mjs --texto "..." --voz pm_alex
  --projeto <pasta>` (ou `--saida fala.wav`, `--velocidade 1.05`, `--inicio 3.2`, `--vozes`).

Instalar numa máquina nova (Apple Silicon, ~4 GB):

```bash
brew tap debpalash/tap && brew trust --cask debpalash/tap/voicestudio && brew install --cask debpalash/tap/voicestudio
R=/Applications/VoiceStudio.app/Contents/Resources; P="$HOME/Library/Application Support/VoiceStudio/runtime/project"
mkdir -p "$P" && for s in backend config omnivoice pyproject.toml uv.lock README.md LICENSE; do cp -R "$R/$s" "$P/"; done
cd "$P" && UV_PROJECT_ENVIRONMENT="$P/.venv" "$R/tools/uv" sync --frozen --no-dev --managed-python --python 3.11
```

## Recorte de fundo (helper nativo)

`native/cutout/main.swift` é um helper em Swift (Vision, macOS 14+): `cutout <entrada> <saida.png>` recorta o(s)
sujeito(s) e grava PNG com transparência (lado maior até 1600). Saídas: 0 ok, 2 nada encontrado, 3 macOS antigo,
1 erro. `npm run cutout` (precisa do Xcode command line tools, `swiftc`) compila para `build/bin/cutout` (o `npm run dev` compila se faltar e o `npm run build` leva
o binário em `extraResources`). `src/cutout.js` chama o helper com os bytes da imagem.
