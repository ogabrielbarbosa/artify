# autor.ai — Componentes (DS / Components)

Notação: `H` altura, `px` padding horizontal ("p 0/18" = vertical 0, horizontal 18), `g` gap, `r` raio, `f` fill, `s` stroke (1px salvo indicação), `txt` texto `tamanho/peso`. Cores = tokens de `tokens.md` (sem `--`). Ícones: **lucide** (nome entre `<>`). Fonte padrão Roboto; "display" = Outfit; "mono" = Roboto Mono. Layout horizontal centralizado, salvo indicação.

## Botões (pill, r 999, txt 14/500, ícone lucide 16 à esquerda opcional, gap 8)
- **Button/Primary**: H40, p 0/18, f `primary`, texto+ícone `primary-foreground`. Ex.: `<plus>` "Novo servidor".
- **Button/Secondary**: H40, p 0/18, f `secondary`, s `input-border`, cor `secondary-foreground`. Ex.: `<copy>`.
- **Button/Outline**: H40, p 0/18, sem fill, s `border-strong`, cor `foreground`. Ex.: `<download>`.
- **Button/Ghost**: H40, p 0/18, sem fill/borda, cor `muted-foreground`. Ex.: `<x>` "Cancelar".
- **Button/Destructive**: H40, p 0/18, f `color-error`, texto/ícone #fff. Ex.: `<trash-2>` "Excluir".
- **Button/Small**: H32, p 0/14, gap 6, f `primary` (mesmo estilo do primary). Ex.: `<rocket>`. Variantes H32 também de Outline/Ghost/Secondary/Destructive nas telas (override de height).
- **Button/Icon**: 40×40 (32×32 nas telas), s `border-strong`, sem fill, ícone 18 (16) `foreground`. Ex.: `<ellipsis>`, `<x>`, `<trash-2>`.
- Estados hover/disabled/loading **não existem** no .pen: derivar (hover: +fill `accent-surface`; disabled: opacity .5 como Input/Disabled).

## Badges / status (pill H24, p 0/10, g 6, txt 12/500, dot 6×6 à esquerda)
- Neutral: f `accent-surface`, dot `muted-foreground`, txt `secondary-foreground` ("Rascunho", "Na fila").
- Success: f `color-success-muted`, dot+txt `color-success` ("Ativo", "Concluído", "Analisado", "Ativa").
- Warning: f `color-warning-muted`, `color-warning` ("Pendente", "Analisando").
- Error: f `color-error-muted`, `color-error` ("Falhou", "Não encontrada").
- Info: f `color-info-muted`, `color-info` ("Em deploy", "Em andamento").
- Brand: f `brand`, txt `brand-foreground`, sem dot ("Novo").
- Tag: H24, r `radius-xs`(6), s `border-strong`, p 0/8, txt 12/400 `muted-foreground`.
- Dentro de cards usa-se H20 e txt 11 (override).

## Outlier (pill H24, p 0/9, g 5, ícone 12, txt 12/600)
| Variante | f | cor texto/ícone | ícone |
|---|---|---|---|
| Viral | `outlier-viral` | `outlier-viral-fg` | `<flame>` "Viral · 5,2×" |
| Hit | #a8c23a33 | `outlier-viral` | `<trending-up>` "Hit · 2,8×" |
| Acima | #e4ff5714 | #c8d68f | `<arrow-up-right>` "Acima da média · 1,4×" |
| Média | `accent-surface` | `muted-foreground` | `<minus>` "Na média · 1,0×" |
| Abaixo | `muted` + s `border` | `subtle-foreground` | `<arrow-down-right>` "Abaixo da média · 0,4×" |
| SemBase | transparente + s `border-strong` | `subtle-foreground` | `<info>` "Sem base" |
Em tabela: H22. Versão grande no detalhe do post (232×44, "Viral · 5,2× a mediana"). Multiplicador formatado pt-BR ("5,2×").

## Origin (origem do item; H22, r `radius-xs`, f `card`, s `border`, p 0/7, g 5, ícone 11, txt 11/500 `muted-foreground`)
Voce `<user>` "Você" · ChatGPT `<sparkles>` · Claude `<sparkle>` · Auto `<refresh-cw>` "Automático" · API `<code>` "API".

## Format (sobre capa; H22, r 6, f `scrim`, p 0/7, g 5, ícone 12, txt 11/500 `foreground`)
Reel `<clapperboard>` · Carrossel `<gallery-horizontal-end>` · Imagem `<image>`.

## Source Badge
H22, r 6, f `color-info-muted`, p 0/7, g 5, ícone 11 `<swords>`, txt 11/500 `accent-blue`. Ex.: "Rival · @fulano". (Outras fontes na pipeline: `<message-square>` Reddit · r/x, `<lightbulb>` Ideia própria, `<user-round>` Meu post · Hit 2,6× — mesma anatomia de texto sem fill.)

## Inputs (coluna, gap 8, largura fill)
Label 14/500 `foreground` → Field (H40, f `input`, r 12, s `input-border`, p 0/12, g 8; valor 14/400) → Helper 12/400 `subtle-foreground`.
- Default (placeholder `subtle-foreground`), Focus (s `ring` + glow, valor `foreground`), Error (s `color-error`, helper `color-error`), Disabled (opacity .5, s `border`), Select (ícone leading `<globe>` 16 + `<chevron-down>`), Search (`<search>`), Textarea (H96, p 12). Ícones de campo 16 `muted-foreground`; toggle de senha `<eye>`/`<eye-off>`; validação `<circle-x>`, `<circle-alert>`, `<check>`, `<shield-check>`.
- Prefixos inline: `@` (`<at-sign>`), `r/` em mono `muted-foreground`.

## Checkbox / Radio / Switch (gap 10, label 14/400)
- Checkbox: caixa 18, r 5. Checked f `primary` + `<check>` 12 `primary-foreground`; Unchecked f `input` s `input-border`. Indeterminado (bulk): `<minus>`.
- Radio: círculo 18, r 9. Selected s `primary` 1.5 + ponto 8 `primary`; Unselected f `input` s `input-border`.
- Switch: track 36×20 r 10, knob 16. On f `primary` knob `primary-foreground` (knob à direita); Off f `accent-surface` s `border-strong` knob `muted-foreground`. Texto "Ativo"/"Pausado" ao lado.

## Segmented (período)
Container pill f `muted` s `border`, p 3, g 2. Segmento pill p 6/14, txt 13/500; ativo f `accent-surface` txt `foreground`; inativo `muted-foreground`. Itens: "7 dias · 30 dias · 90 dias · Personalizado" (último com `<calendar>` 13, p 6/12, g 6).

## Filter Chip
H32, pill, p 0/12, g 6, txt 13. Default: transparente + s `border`, label `muted-foreground`. Active: f `muted`, s `border-strong`, label `muted-foreground` + valor 13/500 `foreground` ("Todas · 4"). Ícone leading opcional 14, `<chevron-down>` 14.

## View Toggle
Container pill f `muted` s `border` p 3 g 2; botões 40×32 pill, ícone 16 (`<layout-grid>`, `<table-2>`); ativo f `accent-surface` ícone `foreground`.

## Stepper (onboarding)
Passos: dot 22 (r 11) + label 13. Atual: dot f `primary`, número mono 11/600 `primary-foreground`, label 13/500 `foreground`. Futuro: dot s `border-strong`, número `muted-foreground`, label `muted-foreground`. Concluído: dot f `outlier-viral` + `<check>` 12 `outlier-viral-fg`, label `secondary-foreground`. Conector 36×1 (`border-strong`; concluído `outlier-hit`). Gap 14.

## Kanban Column Head
H32, p 0/4, g 8: dot 8 (cor do status: Ideia `muted-foreground`, Roteiro `accent-blue`, Pronto para gravar `color-warning`, Publicado `color-success`), nome 14/500, contador pill H20 f `accent-surface` mono 11 `muted-foreground`, `<plus>` 15 à direita.

## Logo / Avatar
- Logo/autor.ai: H28, marca 26×26 r 4 f `brand` com glifo vetorial `brand-foreground` + wordmark "autor.ai" display 20/600 ls -0.4 `foreground`, g 10.
- Avatar: 32×32 redondo, gradiente de assinatura, iniciais 12/500 `primary-foreground` (variantes 24/28/48; com foto: image cover).

## Navegação
- **App Sidebar**: 240 de largura, f `background-deep`, borda direita `border`. Header (logo) p 22/20/18/20. Nav p 4/10 g 2: Dashboard `<layout-dashboard>`, Biblioteca `<library-big>`, Pipeline `<square-kanban>`, Conexões `<plug>`. Footer p 8/10 g 2: CTA "Conectar assistente" (H40, r 8, f #e4ff570f, s `brand-border`, `<sparkles>` + texto 14/500 `outlier-viral` + `<arrow-up-right>`), Configurações `<settings>`, Admin `<shield>` (Admin só superadmin). User: borda topo, p 14/18, Avatar + nome 13/500 + projeto 12 `muted-foreground` + `<chevrons-up-down>` 14.
- **Sidebar Item**: H36, r 8, p 0/10, g 10, ícone 16, label 14. Active: f `muted`, `foreground`, label 500. Default: `muted-foreground` 400. Contador opcional 12 (mono nas telas). **Sidebar Section Title**: p 16/10/6, txt mono 11 +0.8 uppercase `subtle-foreground`.
- **Tabs**: linha com borda inferior `border`, p 0/24, g 24. Tab/Active: texto 14/500 `foreground` + borda inferior 2px `foreground`, p 10/2. Tab/Inactive: 14/400 `muted-foreground`. Biblioteca: "Meus posts · Rivais · Referências · Reddit · Configurações" (sem padding horizontal de 24 na página).
- **Page Header**: H72, borda inferior `border`, p 0/32, space-between. Título display 24/500 ls -0.5; à direita slot de ações (Segmented, botões, select de conta "Minha conta / @clinicasorriso").
- **Superadmin Banner**: H40 full-width, f `brand-orange`, `<shield-alert>` 15 + "Você está vendo {Company} como admin" 13/500 + "Sair" 13/600, cor `brand-orange-foreground`, centralizado, g 10.
- **Job Indicator**: flutuante 320 (358 mobile) no canto inferior direito, f `popover`, r 12, s `border-strong`, sombra job, p 14, g 10: `<loader-circle>` 14 `brand-lime` (spinner) + título 13/500 + contagem mono 12 "12 de 50"; barra H4 r 2 f `accent-surface` com preenchimento `brand-lime`; rodapé 12 `subtle-foreground` "+1 coleta em andamento · ver em Conexões".

## Dados
- **Metric Card**: fill_container, f `card`, r 20, s `border`, p 20, g 14, coluna. Topo: label 13 `muted-foreground` + ícone 14; valor display 32/500 (lh 1.1, ls -0.8); trend: delta pill (f success-muted/error-muted, p 2/6, ícone `<arrow-up-right>`/`<arrow-down-right>` 12, txt 12/500) + caption 12 `subtle-foreground` ("vs. 30 dias anteriores").
- **Card** (editável, usado no detalhe do post): 480 (fill), f `card`, r 20, s `border`, clip. Header p 20/24 borda inferior (título 16/500 + descrição 13 `muted-foreground`); Content p 24 g 16; Actions slot p 16/24 borda superior, direita, Ghost "Cancelar" + Primary "Salvar" (modo edição inline).
- **Table/Header Cell**: H40, p 0/16, txt 12/500 `muted-foreground`. **Table/Cell**: H52 (linhas das telas H60), p 0/16, txt 14/400 `foreground`. Container tabela: f `card`, r 20 (12/`radius-md` em Admin/Conexões), s `border`; header row f `muted`; linhas com borda inferior `border`; selecionadas f `#f9ffbd0a`; números em mono 12 alinhados à direita.

## Conteúdo
- **Post Card**: 240 (272 na grade, 214 no dashboard), f `card`, r 12, s `border`, clip. Capa (H280, imagem cover; 214×~250 no dashboard) com padding 10: topo Format (esq.) + Outlier (dir.), rodapé duração (f `scrim`, r 4, p 2/6, mono 11). Corpo p 12 g 10: handle 13/500 + data 12 `subtle-foreground`; métricas g 12: `<eye>`, `<heart>`, `<message-circle>` 13 `muted-foreground` + valor 12/500 `secondary-foreground`; linha de análise: tema 12 `muted-foreground` + Badge H20 (Analisado/Analisando/Falhou). Estados vistos: provisório ("Buscando post…", spinner, "Transcrevendo áudio 2 de 4"), analisando (skeleton), falhou (`<rotate-cw>` "Tentar de novo"), sem base.
- **Pipeline Card**: 280 (252 no kanban), f `card`, r 12, s `border`, p 14, g 12. Topo: ícone de formato 26×26 (f `accent-surface`, r 6, ícone 13) + título 14/500 lh 1.35. Badges: Source + Origin. Rodapé: "atualizado há 12 min" 12 `subtle-foreground` (+ views `<eye>` 12 opcional). Estado arrastando: 258 com leve rotação/sombra; drop-zone H118 r 12 f #f9ffbd08 s #f9ffbd4d, `<arrow-down-to-line>` + "Soltar aqui" `brand-lime`.
- **Account Row**: 880 (1136 nas telas), f `card`, r 12, s `border`, p 14/16, g 16. Avatar 40 + identidade (handle 14/500 + Origin; nome 12 `muted-foreground`, 200) + seguidores (110: valor 14/500 / "seguidores" 12) + status (150: Badge + "sincronizado há 2 h") + job (flex: "Coleta inicial · Em andamento" 12 + "32 de 50" + barra H4 `brand-lime`) + Button/Icon 32 `<ellipsis>`.

## Feedback
- **Alert/{Info,Success,Warning,Error}**: f `*-muted`, r 12, s cor a 25%, p 16, g 12, ícone 18 (`<info>`, `<circle-check>`, `<triangle-alert>`, `<circle-x>`; erro de login usa `<circle-alert>`), título 14/500, descrição 13/400 `muted-foreground` lh 1.45. Pode ter ação à direita (Recarregar, Corrigir).
- **Dropdown Menu**: 240, f `popover`, r 12, s `border`, sombra raised, p 6, g 2. **Menu Item**: H34, r 8, p 0/10, g 10, ícone 14 `muted-foreground`, label 14, atalho 12 `subtle-foreground`; destrutivo em `color-error`. **Menu Divider**: linha 1 `border`, p 4/0. Título de menu: 11/500 `subtle-foreground` uppercase ("ORDENAR POR"); item atual com "✓".
- **Tooltip**: f `primary`, r 8, p 6/10, txt 12/500 `primary-foreground`.
- **Toast**: 280, f `popover`, r 12, s `border`, sombra overlay, p 12/14, g 12: `<circle-check>` 16 `color-success`, título 13/500 + descrição 12 `muted-foreground`, `<x>` 14.
- **Progress**: label 13 `muted-foreground` + valor 13/500; trilha H6 r 3 f `accent-surface`; barra gradiente `#e0eaff`→`#f9ffbd`.
- **Modal**: 440, f `popover`, r 20, s `border`, sombra overlay, clip. Header p 20/24/0: título display 20/500 ls -0.4 + descrição 14 `muted-foreground` lh 1.5 + `<x>` 16; body p 24; footer f `card`, borda topo, p 16/24, ações à direita (Outline "Cancelar" + Destructive). Overlay `#000000b3`.
- **Empty State**: fill, f radial brand 8%, r 20, s `border-strong`, p 48/32, g 16, centralizado: ícone em caixa 48 (f `card`, r 12, s `border`, ícone 20) + título display 20/500 + descrição 14 `muted-foreground` lh 1.5 centralizada + ações (Secondary + Primary).

## Padrões não-componentizados vistos nas telas
- Linha de rival/subreddit/job em listas dentro de container `card` r 12 com divisórias.
- Chips de sugestão (onboarding): H32 pill s `border-strong`, `<plus>` 13 + texto 13 `secondary-foreground`.
- Paginação: botões 32×32 r 8, ativo f `accent-surface`.
- Heatmap 8 colunas (0h–21h) × 7 dias (Seg–Dom), células 44×26 r 4–6; legenda "Menor … Maior outlier".
- Gráficos (linha/área/barras) são desenhados com paths/rects: implementar com lib de charts (cores: linha `outlier-viral`, barras pela faixa de outlier, comentários `brand-orange`, curtidas `accent-blue`).
