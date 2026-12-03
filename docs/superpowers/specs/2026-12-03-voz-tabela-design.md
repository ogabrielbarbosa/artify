# Tela Voz em tabela (app de desktop)

**Por quê:** a tela Voz (`apps/video-editing/renderer/src/sections/Voice.jsx`) tinha 4 abas (Gerar, Minhas vozes,
Clonar voz, Criar por descrição) e um textarea enorme logo de cara. O Gabriel achou bagunçada: quer uma tela só,
centrada nas vozes, com cara de app bem feito.

## Como fica

- **Tela Voz = tabela de vozes**, sem abas. Colunas: avatar com ▶ (prévia ali mesmo; prontas geram uma frase curta
  efêmera, as suas tocam o áudio de referência), nome, tipo (Feminina / Masculina / Masculina, grave / Voz clonada /
  Voz criada), número de áudios gerados com ela, seta. Clicar na linha abre a voz. Botão **+ Nova voz** no cabeçalho.
- **Página da voz:** voltar, avatar com ▶, nome, tipo; **Novo áudio** (texto, velocidade, Gerar ⌘↵) e a **lista
  dos áudios dessa voz** (filtra o histórico por `voice`): ouvir, colocar no vídeo (projeto + início), salvar .wav,
  apagar, reusar o texto. Voz sua: apagar a voz.
- **Nova voz → Clonar minha voz**, numa janela em passos: (0) instalar o motor VoxCPM2 se faltar, (1) nome,
  (2) gravar lendo o texto ou enviar arquivo, ouvir e refazer, (3) confirmar autorização e criar. No fim abre a
  página da voz nova.
- **Sem "Criar por descrição"** (nem botão nem fluxo). Vozes já criadas assim continuam na tabela como "Voz criada".
- ⌘J / "Narração" do card (`voice:prefill`) e o botão Voz do editor (`voice:target`) abrem a página da última voz
  usada, com o texto preenchido / o projeto escolhido.

## Abordagens

1. **Refazer só o renderer (escolhida):** o backend já tem tudo (listar vozes, gerar, histórico com `voice`,
   clonar, apagar). Mudança só em `Voice.jsx`.
2. Guardar áudios por voz no main process: desnecessário, o histórico já identifica a voz.

## Fora

Backend e IPC não mudam (o `voice:design:save` fica sem uso na tela). Sem testes de UI no app (não há harness de
renderer); verificação pelo build do Vite e olhando no app.
