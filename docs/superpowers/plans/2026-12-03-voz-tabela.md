# Tela Voz em tabela — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** trocar as 4 abas da tela Voz por tabela de vozes → página da voz (novo áudio + áudios dela) → "Nova voz" (clonar em passos).

**Architecture:** só o renderer muda: `apps/video-editing/renderer/src/sections/Voice.jsx` reescrito. IPC (`window.artify.voice*`) intacto.

**Tech Stack:** React 19, Tailwind, lucide-react, componentes de `components/ui.jsx`, `Player`.

**Spec:** `docs/superpowers/specs/2026-12-03-voz-tabela-design.md`

## Global Constraints

- Sem "Criar por descrição" na tela. Vozes `origin === 'design'` aparecem como "Voz criada".
- Textos em português do Brasil, mesmo tom do app.
- `voice:prefill` / `voice:target` / ⌘J abrem a página da última voz usada (`localStorage['artify:voice']`).

## Review Focus

- Motor ainda ligando ou com erro: a tabela mostra estado, não quebra.
- Voz sua com motor de clonagem não instalado: ▶ funciona (áudio de referência), gerar pede instalar.
- Voz apagada enquanto aberta: volta para a tabela.
- Histórico antigo sem `voice` (itens de "criar por descrição"): não aparece em nenhuma voz, sem erro.
- Gravação < 5 s: botão de criar desabilitado com aviso.

---

### Task 1: Reescrever `Voice.jsx`

**Files:** Modify: `apps/video-editing/renderer/src/sections/Voice.jsx`

**Interfaces:** componentes internos `VoiceTable({ voices, history, onOpen, onNew })`, `VoiceDetail({ voice, ... })`,
`CloneDialog({ open, onClose, onDone(id) })`, `PreviewButton({ v, size })` (▶ sobre o avatar, cache de áudio por id
compartilhado via `usePreview()` no componente raiz).

- [ ] Estado raiz: `view` = `null` (tabela) ou id da voz; `cloneOpen`.
- [ ] Tabela: colunas avatar+▶, nome, tipo, nº de áudios (`history.filter(h => h.voice === v.id).length`), seta; suas vozes primeiro.
- [ ] Página da voz: Novo áudio (textarea, velocidade, Gerar ⌘↵, resultado com Player), lista de áudios com as ações de `HistoryRow` e "Colocar no vídeo".
- [ ] CloneDialog em passos (motor → nome → gravar/enviar → confirmar), reaproveitando a lógica de gravação atual.
- [ ] Build: `cd apps/video-editing && npm run ui` → sai sem erro.
- [ ] Olhar no app (`npm run dev`) a tabela, a página e o diálogo.
- [ ] Commit.
