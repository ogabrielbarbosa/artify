# autor.ai — Design tokens (extraídos de `untitled.pen`, DS / Foundations v1.1)

**Tema: dark-only.** Nenhuma variável tem valores por tema (`GetVariables().themes` vazio). Não há modo claro. Use `<html class="dark">` fixo / `color-scheme: dark`.

Fontes: **Outfit** (display: títulos, KPIs, multiplicadores) · **Roboto** (body/UI) · **Roboto Mono** (código, tokens, contadores, eixos de gráfico). Ícones: **lucide** (todos os nodes `icon` usam `library: "lucide"`). Instagram/GitHub também vêm do lucide (`instagram`, `github`).

## Variáveis (nome no .pen → valor)

### Superfícies
| Variável | Valor | Uso |
|---|---|---|
| --background-deep | #000000 | Sidebar, barra de ação do onboarding, top menu mobile |
| --background | #09090b | Fundo do app |
| --card | #111113 | Cards, painéis, tabelas |
| --popover | #18181b | Dropdown, modal, toast, editor lateral |
| --muted | #18181b | Fundos sutis, item ativo de sidebar, chips ativos, trilhos de segmented |
| --secondary | #18181b | Botão secundário |
| --accent-surface | #27272a | Hover/selecionado, trilhas de progresso, badge neutro |
| --input | #0a0a0a | Fundo de campos |
| --surface-subtle | #ffffff05 | Colunas do kanban |
| --scrim | #09090bcc | Overlay de modal (modal usa #000000b3 literal), chips sobre capa |

### Texto e bordas
| --foreground | #fafafa | Texto principal |
| --secondary-foreground | #f5f5f5 | Texto em secundário/valores |
| --muted-foreground | #9f9fa9 | Texto secundário |
| --subtle-foreground | #71717b | Texto terciário, placeholders, captions |
| --border | #ffffff1a | Borda padrão (1px) |
| --border-strong | #ffffff33 | Borda de ênfase (outline buttons, chips ativos) |
| --input-border | #404040 | Borda de input |
| --ring | #3b82f6 | Focus ring (stroke 1px + glow `#3b82f640` blur 8) |
| --primary | #fafafa | Botão primário, checkbox/switch ligado |
| --primary-foreground | #09090b | Texto sobre primary |

### Marca
| --brand / --outlier-viral | #e4ff57 | Lime elétrico: marca, Viral, links de destaque, linha de gráfico |
| --brand-foreground / --outlier-viral-fg | #0b0d02 | Texto sobre brand |
| --brand-muted | #e4ff571a | Fundo tinted |
| --brand-border | #e4ff5733 | Borda tinted |
| --brand-border-strong | #e4ff5766 | Borda tinted forte |
| --brand-lime | #f9ffbd | Barras de progresso de job, spinner, drop-zone |
| --brand-blue | #e0eaff | Fim do gradiente, links ("Não é você?") |
| --brand-silver | #dedede | (reservado) |
| --brand-orange | #d97757 | Reddit (ícones/subreddit), banner superadmin, comentários no gráfico |
| --brand-orange-muted | #d977571f | Fundo de tag de subreddit |
| --brand-orange-foreground | #1a0d07 | Texto sobre brand-orange |
| --accent-blue | #93b4ff | Source Badge (rival), linha "Curtidas", status Roteiro |

### Escala de outlier
--outlier-viral #e4ff57 · --outlier-hit #a8c23a · --outlier-above #5f6e2b · --outlier-average #3f3f46 · --outlier-below #27272a (com borda --border-strong) · fg do viral #0b0d02.
Valores literais usados nos badges (não são variáveis): Hit bg `#a8c23a33` / texto `#e4ff57`; Acima bg `#e4ff5714` / texto+ícone `#c8d68f`; Média bg `--accent-surface` / texto `--muted-foreground`; Abaixo bg `--muted` + borda `--border` / texto `--subtle-foreground`; Sem base transparente + borda `--border-strong` / texto `--subtle-foreground`.
Heatmap "melhor horário" (5 níveis): `--muted`+borda (vazio) → `--brand-muted` → `--brand-border` → `--brand-border-strong` → `#e4ff57b3` → `--outlier-viral`.

### Semânticas
--color-success #22c55e (muted #22c55e1f) · --color-warning #f59e0b (muted #f59e0b1f) · --color-error #ef4444 (muted #ef44441f) · --color-info #3b82f6 (muted #3b82f61f). Borda de alert: cor a 25% (`#3b82f640`, `#22c55e40`, `#f59e0b40`, `#ef444440`).

### Gradientes
- **Assinatura** (Avatar, progress bar do onboarding): linear rot. -122°, `--brand` 0 → `#f4ffb0` 0.45–0.6 → `#e0eaff` 1.
- **Progress bar (componente)**: linear -90°, `#e0eaff` → `#f9ffbd`.
- **Fundo das telas de auth**: `--background` + radial `#e4ff570d`→`#09090b00` (0.6), centro y 40–45%, size 1.1×1.2. Consentimento OAuth usa `#e0eaff0f`.
- **Empty State / banners**: radial `#e4ff5714`→transparente, centro y 0.
- **Área do gráfico de seguidores**: gradiente vertical do `--outlier-viral` com alfa → transparente.

### Raios
--radius-xs 6 · --radius-sm 8 · --radius-md 12 · --radius-lg 20 · --radius-pill 999. Literais: checkbox 5, tooltips/trilhas 2–4, avatar redondo (cornerRadius = metade), thumb 4.

### Espaçamento (escala 4)
--space-1 4 · -2 8 · -3 12 · -4 16 · -6 24 · -8 32 · -12 48. Também usados: 2, 6, 10, 14, 18, 20, 28, 36, 40 (paddings literais).

### Sombras / elevação
- Flat: card + borda 1px `--border`, sem sombra.
- Raised (dropdown, popover): `0 4px 12px #00000066`.
- Overlay (modal, toast): `0 16px 48px #00000099, 0 2px 6px #0000004d`.
- Job Indicator: `0 12px 32px #00000099`.
- Focus de input: borda `--ring` + `0 0 8px #3b82f640`.

### Tipografia (escala, tamanho/line-height · peso · letter-spacing)
| Estilo | Família | Spec | Exemplo |
|---|---|---|---|
| Display | Outfit | 48/53 · 500 · -1.2 | "Ideias que já provaram..." (landing/DS; telas usam H1/34) |
| H1 | Outfit | 36/40 · 500 · -0.9 | Títulos de onboarding; auth usa 34 |
| H2 | Outfit | 24/32 · 500 · -0.6 | Page Header (24, -0.5), cards de auth |
| H3 | Outfit | 20/28 · 500 · -0.4 | Modal, empty state, "Sua URL do MCP" |
| Section title | Outfit | 18 · 500 | Títulos de seção ("Top posts do período") |
| KPI | Outfit | 32 (1.1) · 500 · -0.8 | Metric Card; 28 no detalhe do post; 22 no mobile/painel |
| Body L | Roboto | 16/24 · 400 | |
| Body | Roboto | 14/20 · 400 | |
| Label | Roboto | 14/20 · 500 | botões, labels |
| Small | Roboto | 13 · 400/500 | filtros, linhas de lista |
| Caption | Roboto | 12/16 · 400 | helper, datas |
| Micro | Roboto | 11 · 500 | badges de origem/formato |
| Overline | Roboto Mono | 11/17 · 400 · 0.8 uppercase | "PASSO 1 DE 3", rótulos de grupo |
| Code | Roboto Mono | 13/20 · 400 | URL do MCP, prompts |
| Mono 10–12 | Roboto Mono | 10/11/12 | eixos de gráfico, contadores, durações |

Frequência real: 13/400 (283×), 12/400, 13/500, 14/500, 14/400, 11, 15/500 (títulos de painel), 16/500.

### Layout global
Canvas desktop 1440 px. Sidebar 240 (fill `--background-deep`, borda direita). Main 1200 (header 72 + conteúdo). Padding horizontal do conteúdo 32 (40 em páginas de formulário); largura útil 1136. Mobile 390 (top menu 56, padding 16).

## Bloco Tailwind v4 (`@theme`)

```css
@import "tailwindcss";

@theme {
  /* surfaces */
  --color-bg-deep: #000000;
  --color-bg: #09090b;
  --color-surface: #111113;          /* card */
  --color-popover: #18181b;
  --color-muted: #18181b;
  --color-secondary: #18181b;
  --color-accent-surface: #27272a;
  --color-input: #0a0a0a;
  --color-surface-subtle: #ffffff05;
  --color-scrim: #09090bcc;

  /* text + borders */
  --color-text-primary: #fafafa;
  --color-text-secondary-fg: #f5f5f5;
  --color-text-secondary: #9f9fa9;   /* muted-foreground */
  --color-text-tertiary: #71717b;    /* subtle-foreground */
  --color-border: #ffffff1a;
  --color-border-strong: #ffffff33;
  --color-input-border: #404040;
  --color-ring: #3b82f6;
  --color-primary: #fafafa;
  --color-primary-foreground: #09090b;

  /* brand */
  --color-brand: #e4ff57;
  --color-brand-foreground: #0b0d02;
  --color-brand-muted: #e4ff571a;
  --color-brand-border: #e4ff5733;
  --color-brand-border-strong: #e4ff5766;
  --color-brand-lime: #f9ffbd;
  --color-brand-blue: #e0eaff;
  --color-brand-silver: #dedede;
  --color-brand-orange: #d97757;
  --color-brand-orange-muted: #d977571f;
  --color-brand-orange-foreground: #1a0d07;
  --color-accent-blue: #93b4ff;

  /* outlier scale */
  --color-outlier-viral: #e4ff57;
  --color-outlier-viral-fg: #0b0d02;
  --color-outlier-hit: #a8c23a;
  --color-outlier-above: #5f6e2b;
  --color-outlier-average: #3f3f46;
  --color-outlier-below: #27272a;

  /* semantic */
  --color-success: #22c55e;  --color-success-muted: #22c55e1f;
  --color-warning: #f59e0b;  --color-warning-muted: #f59e0b1f;
  --color-error:   #ef4444;  --color-error-muted:   #ef44441f;
  --color-info:    #3b82f6;  --color-info-muted:    #3b82f61f;

  /* fonts (carregar Outfit, Roboto, Roboto Mono via next/font) */
  --font-display: "Outfit", ui-sans-serif, system-ui, sans-serif;
  --font-sans: "Roboto", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Roboto Mono", ui-monospace, SFMono-Regular, monospace;

  /* radii */
  --radius-xs: 6px;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 20px;
  --radius-pill: 999px;

  /* spacing base (escala de 4); utilitários p-1..p-12 já cobrem os valores */
  --spacing: 4px;

  /* shadows */
  --shadow-raised: 0 4px 12px #00000066;
  --shadow-overlay: 0 16px 48px #00000099, 0 2px 6px #0000004d;
  --shadow-job: 0 12px 32px #00000099;
  --shadow-focus: 0 0 8px #3b82f640;

  /* type scale */
  --text-display: 48px;  --text-display--line-height: 53px;  --text-display--letter-spacing: -1.2px;
  --text-h1: 36px;       --text-h1--line-height: 40px;       --text-h1--letter-spacing: -0.9px;
  --text-h2: 24px;       --text-h2--line-height: 32px;       --text-h2--letter-spacing: -0.6px;
  --text-h3: 20px;       --text-h3--line-height: 28px;       --text-h3--letter-spacing: -0.4px;
  --text-section: 18px;  --text-section--line-height: 24px;
  --text-kpi: 32px;      --text-kpi--line-height: 35px;      --text-kpi--letter-spacing: -0.8px;
  --text-body-lg: 16px;  --text-body-lg--line-height: 24px;
  --text-body: 14px;     --text-body--line-height: 20px;
  --text-sm: 13px;       --text-sm--line-height: 18px;
  --text-caption: 12px;  --text-caption--line-height: 16px;
  --text-micro: 11px;    --text-micro--line-height: 14px;
  --text-overline: 11px; --text-overline--line-height: 17px; --text-overline--letter-spacing: 0.8px;
}

:root { color-scheme: dark; }
body { background: var(--color-bg); color: var(--color-text-primary); font-family: var(--font-sans); }
```

Observações: (1) `--color-text-secondary` aponta para muted-foreground; o `secondary-foreground` (#f5f5f5) fica em `--color-text-secondary-fg`. (2) os line-heights 13px/18 e 11px/14 são aproximações (o .pen não fixa line-height nesses tamanhos). (3) fundo de auth: use `radial-gradient(ellipse 110% 120% at 50% 42%, #e4ff570d, #09090b00 60%)` sobre `--color-bg`.
