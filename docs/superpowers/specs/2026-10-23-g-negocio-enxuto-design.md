# G — Meu negócio enxuto — design

Data: 2026-10-23 · Status: desenho do agente, aguardando revisão do Gabriel
Base: [`2026-10-21-perfil-de-negocio-design.md`](2026-10-21-perfil-de-negocio-design.md) e
[`2026-10-23-b-configurar-uma-vez-design.md`](2026-10-23-b-configurar-uma-vez-design.md) (o guia de voz
fica como está).

## Pedido

> "Sobre guia de voz, está ótimo. O único problema é sobre o meu negócio: as informações estão muito
> extensas. Isso é ruim para o cliente."

**O que ele disse:** o guia de voz está bom; o "Meu negócio" pede coisa demais.
**O que assumi:** "extenso" é o volume que a pessoa tem de ler e preencher. Não há textos de ajuda
longos (os campos não têm `helper`), então o problema é de **campos** e de **passos**:

| Onde | Hoje |
|---|---|
| Onboarding | 4 passos de negócio (Negócio, Público, Voz, Momento), **20 campos**, 8 passos no total |
| Configurações → Meu negócio | 4 blocos, os mesmos **20 campos** abertos, mais o Guia de voz |

**Sucesso:** a pessoa termina o perfil em **2 telas e cerca de 11 campos**. O assistente continua
recebendo tudo o que os playbooks e a pesquisa do dia usam. Nenhum dado existente se perde, e nada
muda no banco.

## Inventário (quem lê cada campo)

Leitores: **R** = pesquisa do dia (`jobs/research/business.ts`), **S** = resumo do `get_workspace`,
**P** = playbooks que citam o campo pelo nome, **V** = contexto do guia de voz
(`jobs/handlers/voice-guide.ts`), **C** = comentários (`collect-comments.ts`, palavra-chave de DM),
**Q** = `week_quota`. Todos aparecem em `get_business_profile` (`businessProfileToText`).

| Campo | Leitores | Destino |
|---|---|---|
| `niche`* | R, S (via workspace), P (quase todos) | **Essencial** |
| `what_you_do`* | R, S | **Essencial** |
| `audience`* | R, S, P (4) | **Essencial** |
| `offers` | P (4: ideias, desenvolver, pesquisa, LinkedIn) | **Essencial** |
| `cta_kind` + `cta_detail` | S, P (reel, carrossel), C | **Essencial** (o detalhe só aparece depois de escolher o tipo) |
| `pillars` | R, P (ideias, planejar semana) | **Essencial** |
| `pains` | R, P (ideias, desenvolver) | **Essencial** |
| `tones` | S, P (5), V | **Essencial** |
| `never_do` | R, P (5), V | **Essencial** |
| `weekly_videos` | Q, P (planejar semana) | **Essencial** |
| `always_do` | P (5, junto com `never_do`), V | Mais detalhes: o guia de voz já mostra como a pessoa abre e fecha |
| `desires` | R | Mais detalhes |
| `goals` | R | Mais detalhes |
| `story` | P (LinkedIn: "história como autoridade") | Mais detalhes |
| `market` | só o texto do MCP | Mais detalhes |
| `stage` | só o texto do MCP | Mais detalhes |
| `current_situation` | só o texto do MCP | Mais detalhes |
| `publish_platforms` | só o texto do MCP | **Sai da tela** (só MCP) |
| `tools` | só o texto do MCP | **Sai da tela** (só MCP) |

`*` = obrigatório no onboarding (como hoje).

## Abordagens consideradas

1. **Enxugar a tela e deixar o resto no MCP (escolhida).** Ficam à vista os 10 campos essenciais (11
   inputs, contando o detalhe do CTA). Sete vão para "Mais detalhes (opcional)", fechado. Dois saem da
   tela. O onboarding vai de 4 passos de negócio para 2. Sem migration e sem mudança de contrato no MCP.
2. **Só os 3 obrigatórios no onboarding, e o resto pelo assistente.** É a versão mais curta, mas a
   primeira conversa no Claude ou no ChatGPT vira um interrogatório. Além disso, a pesquisa do dia roda
   às 4h sem dores nem pilares. Fica como alternativa (decisão 1).
3. **Manter os campos e pré-preencher com IA a partir da bio e dos posts.** Não reduz o que a pessoa
   lê, e o Gabriel já recusou o pré-preenchimento no spec de 2026-10-21.

## Desenho

### Onboarding: de 8 para 6 passos

`ONBOARDING_STEPS = ['Conta', 'Inspiração', 'Negócio', 'Conteúdo', 'Redes', 'Assistente']`.

| Passo | Título / subtítulo | Campos |
|---|---|---|
| 3 Negócio | "Seu negócio" / "O básico para seu assistente escrever com a sua cara." | Nicho\*, O que você faz\*, Quem é o seu público\*, Oferta, CTA principal (+ detalhe) |
| 4 Conteúdo | "Seu conteúdo" / "Pode pular: seu assistente completa com você depois." | Pilares, Dores do público, Tom, Nunca fazer, Vídeos por semana |

- O passo 3 exige os três obrigatórios. `requiredErrors('business')` passa a checar também `audience`,
  e o modo `'audience'` some. O passo 4 tem "Pular".
- **Detalhe do CTA condicional:** o input só aparece com um `cta_kind` escolhido, e o rótulo segue o
  tipo: `dm_keyword` → "Palavra-chave", `site` → "Link", `whatsapp` → "Número ou link",
  `link_bio` → "O que tem no link", `follow` → sem detalhe. Trocar de tipo não apaga o detalhe.
- **Placeholders** de uma linha nos três textareas (ex.: "Ajudo dentistas a lotar a agenda com
  Instagram"), com `rows={2}`. Isso tira a dúvida sem precisar de texto de ajuda.
- A linha sobre o guia de voz que hoje aparece no passo 5 vai para o passo 4.
- `StepBusiness` passa a aceitar `BusinessStepNumber = 3 | 4`. O mecanismo de salvar ao avançar
  (`changedFields`) continua igual.
- **Números dos passos viram constante.** `OnboardingShell.tsx` exporta
  `ONBOARDING_STEP = { conta: 1, inspiracao: 2, negocio: 3, conteudo: 4, redes: 5, assistente: 6 }`,
  e quem monta link para um passo usa a constante:
  - o `voltar` de `StepConnections`;
  - os itens do `SetupChecklist`;
  - a página.

  Assim, uma próxima mudança de F não espalha números pelo código. `LAST_STEP = 6`. Um `?passo=7|8`
  antigo, de uma aba aberta antes do deploy, é limitado ao 6 pelo `stepFrom`; o risco é aceito.

### Configurações → Meu negócio

O mesmo formulário, em dois blocos iguais aos passos ("Seu negócio" e "Seu conteúdo"), com os 11
inputs. Embaixo vem um bloco recolhível **"Mais detalhes (opcional)"** (`<details>` nativo, fechado por
padrão). O título mostra quantos campos estão preenchidos ("Mais detalhes · 2 preenchidos") e tem uma
linha: "Seu assistente também preenche estes campos na conversa." Dentro ficam:

- Mercado
- Desejos do público
- Objetivo do conteúdo
- Sempre fazer
- Fase
- Situação atual
- História e diferencial

`publish_platforms` e `tools` não aparecem. Os valores continuam no banco e no MCP, e o `changedFields`
só envia o que mudou, então salvar o formulário não apaga esses campos. O "Guia de voz" segue como
seção própria, intocada.

### Componentes (`BusinessSections.tsx`)

`BusinessStep`, `AudienceStep`, `VoiceStep` e `MomentStep` dão lugar a três componentes:

- `BusinessEssentials` (passo 3 e primeiro bloco);
- `ContentEssentials` (passo 4 e segundo bloco);
- `BusinessDetails` (o recolhível; só em Configurações).

Ficam no mesmo arquivo, com a mesma assinatura `BusinessStepProps`. `VoiceGuideSection` não muda.

### MCP e assistente (`packages/core`)

- Nenhuma mudança em `BusinessProfilePatch`, em `get_business_profile`, em `update_business_profile`
  ou no `summary`. Todos os campos continuam lidos e gravados, os escondidos inclusive.
- `_regras.md` ganha uma linha: "Se o playbook precisa de um campo do perfil que está vazio (pilares,
  dores, oferta, CTA, vídeos por semana), pergunte à pessoa e ofereça gravar com
  `update_business_profile`; os campos de 'Mais detalhes' (fase, situação, história, desejos,
  objetivo, mercado, ferramentas, onde publica) só quando ela trouxer o assunto." Depois é preciso
  regenerar o `markdown.generated.ts`.
- A pesquisa do dia (`ResearchContext.business`) não muda: `desires` e `goals` entram quando estão
  preenchidos.

### Banco

Nada. Nenhuma coluna sai, e não há migration (a faixa `202610250002xx` fica livre).

## Testes

- **web (vitest):**
  - `requiredErrors('business')` com os três obrigatórios;
  - o detalhe do CTA aparece ou some conforme o tipo, e o rótulo muda;
  - `BusinessDetails` mostra a contagem de preenchidos;
  - `changedFields` não envia `tools` nem `publish_platforms` quando eles não aparecem na tela;
  - `StepBusiness` com 2 passos (pular no 4).
- **E2E (`e2e/onboarding.spec.ts`):** o fluxo de 6 passos (público no passo 3, pular o 4), os links do
  checklist para Redes (5) e Assistente (6) e a conferência em Configurações.
- **core:** o teste de prompts passa com a linha nova de `_regras.md`.

## Arquivos

- **Só de G:**
  - `components/business/BusinessSections.tsx`
  - `components/settings/BusinessForm.tsx`
  - `components/onboarding/StepBusiness.tsx`
  - `packages/core/src/mcp/prompts/_regras.md` (+ `markdown.generated.ts`)
- **Compartilhados com F (coordenar):**
  - `app/onboarding/page.tsx`
  - `components/onboarding/OnboardingShell.tsx` (`ONBOARDING_STEPS`, `ONBOARDING_STEP`)
  - `components/onboarding/StepConnections.tsx` (link `voltar`)
  - `components/home/SetupChecklist.tsx` (links dos passos)
  - `e2e/onboarding.spec.ts`
- `configuracoes/page.tsx`: G **não** mexe. `BusinessForm` e a seção do guia continuam no mesmo lugar,
  então não há conflito com H, que tira o `CarouselStyleForm`.

## Decisões abertas para o Gabriel

1. **Onboarding com 2 passos de negócio ou com 1.** Com 2, ficam "Negócio" (obrigatórios + oferta +
   CTA) e "Conteúdo" (pulável). Com 1, a tela tem só os 3 obrigatórios e o assistente pergunta o resto.
   **Recomendo 2:** sem pilares e dores, a primeira pesquisa do dia e as primeiras ideias saem
   genéricas.
2. **`publish_platforms` e `tools` fora da tela (só MCP) ou dentro de "Mais detalhes".** **Recomendo
   fora:** ninguém lê esses campos além do texto do MCP, e são as maiores listas de chips da tela.
3. **`always_do` em "Mais detalhes".** **Recomendo sim:** o guia de voz já cobre como a pessoa abre e
   fecha, e "Nunca fazer" (que protege a marca) continua à vista.
4. **O assistente pede os campos vazios** (linha nova em `_regras.md`). **Recomendo sim:** é o que
   torna o "pode pular" verdadeiro.
5. **"Mais detalhes" sempre fechado ou aberto quando algo já está preenchido.** **Recomendo sempre
   fechado, com a contagem no título:** a tela fica curta para todo mundo.

## Decisões do Gabriel, 2026-10-23

Aprovadas todas as recomendações acima:

1. Dois passos de negócio no onboarding (Negócio obrigatório; Conteúdo pode pular).
2. `publish_platforms` e `tools` fora da tela (só MCP).
3. "Sempre fazer" em "Mais detalhes".
4. O assistente pede os campos vazios (linha em `_regras.md`).
5. "Mais detalhes" sempre fechado, com a contagem de preenchidos no título.

Coordenação com F: G entra primeiro com 6 passos (1 Conta, 2 Inspiração, 3 Negócio, 4 Conteúdo,
5 Redes, 6 Assistente) e a constante `ONBOARDING_STEP` usada em todo lugar (página, `SetupChecklist`,
`StepConnections`). Depois de F, o final é 5 passos (1 Conectar redes, 2 Inspiração, 3 Negócio,
4 Conteúdo, 5 Assistente); F só tira o passo de redes. Em `StepConnections`/`StepOwnAccount`, G só
renumera.
