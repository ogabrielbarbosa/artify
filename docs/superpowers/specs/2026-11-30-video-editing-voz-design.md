# Voz com IA no app artify (VoiceStudio por baixo)

Data: 2026-11-30 · Branch `video-editing` · App `apps/video-editing`

## Por quê

O Gabriel quer gerar a narração dos vídeos dentro do mesmo app em que vê a edição (o artify de
desktop), com os modelos open source do [VoiceStudio](https://github.com/debpalash/voicestudio), sem
depender de serviço pago. O EDIT IA PRO só edita voz gravada; não gera voz.

## Decisões (aprovadas na conversa)

- **Caminho A:** o motor do VoiceStudio roda escondido; a tela é do artify. O código do VoiceStudio
  **não** entra no repo (AGPL-3.0: misturar obrigaria o app inteiro a ser AGPL se um dia for
  distribuído; e são 158 MB em Python que quebrariam a cada atualização dele).
- **Uso comercial:** sim. O modelo padrão do VoiceStudio (OmniVoice) é CC-BY-NC e fica de fora. O
  padrão é o **Kokoro** (Apache-2.0, `mlx-audio` no Apple Silicon), com as vozes brasileiras
  `pf_dora` (feminina), `pm_alex` e `pm_santa` (masculinas).

## Como funciona

- **Instalação** (uma vez, feita pelo Claude): `brew install --cask debpalash/tap/voicestudio` e o
  runtime Python na pasta padrão do próprio VoiceStudio
  (`~/Library/Application Support/VoiceStudio/runtime/project`, `uv sync --frozen`), a mesma que o
  app dele reaproveita.
- **Motor:** `src/voice.js` (processo principal) acha o backend em `127.0.0.1:3900` (`/health`); se
  não houver, sobe `.venv/bin/python -m uvicorn main:app --app-dir backend` com a venv do runtime e
  derruba ao sair, só o que ele mesmo subiu. Escolhe o Kokoro por `POST /engines/select`.
- **Gerar:** API compatível com a da OpenAI (`POST /v1/audio/speech`, `model: mlx-audio`,
  `language: pt`, `response_format: wav`). A versão 0.5.7 do VoiceStudio não tem a rota compatível com
  a ElevenLabs que a documentação do `main` descreve. Primeira fala ~75 s (baixa o modelo); depois ~2 s.
  O nome "Claude" sai "Cláudio": escreva "Clôd" no texto.
- **Colocar no vídeo:** grava `assets/voz/narracao-<data>.wav` no
  projeto aberto e põe um `<audio id="narracao" class="clip">` no `index.html` (substitui a narração
  anterior; aumenta a duração do vídeo se a voz for mais longa).
- **Tela:** botão **Voz** na barra de cima abre um painel à direita: texto, voz, velocidade, Gerar,
  ouvir, "Colocar no vídeo". **Modelos de voz** abre o app do VoiceStudio para baixar modelos e
  clonar voz (ele se liga ao mesmo motor).
- **Claude:** `scripts/voz.mjs` faz o mesmo pela linha de comando, para a narração pedida em conversa.

## Fora do escopo

Clonagem de voz dentro da tela do artify (fica no app do VoiceStudio), dublagem, Windows/Intel.
