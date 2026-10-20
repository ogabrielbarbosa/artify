# Playbooks do MCP (ideator e scripter) — design

Data: 2026-10-20. Base: `docs/superpowers/specs/2026-10-14-mcp-design.md`.
Referência: `gabriel-ai/workspace/systems/content-engine/skills/content-ideator.md`
e `content-scripter.md`.

## Problema

O método de ideias e roteiro do autor.ai vive nos **prompts** do MCP
(`packages/core/src/mcp/prompts/*.md`). Prompt é acionado pela pessoa (menu `/`
no Claude.ai) e não existe no ChatGPT. Se a pessoa só escreve "me dá ideias de
reel", o modelo vê duas frases de `instructions` e as tools, sem o método.

Além disso, comparado às skills de origem:

- Não há fluxo de **desenvolver uma ideia que já está na pipeline**
  (pesquisa + 1 tema → N variações, cada uma um card).
- O card não guarda **pesquisa** nem de onde veio uma variação; o ângulo
  proposto pelo `gerar_ideias` se perde ao criar o card.
- O roteiro propõe 4 hooks só da origem do card, não usa os outliers da
  biblioteca e não cria um card por hook escolhido.

## Objetivo

O modelo da pessoa (ChatGPT ou Claude) segue o método sozinho, sem a pessoa
saber que prompts existem, e o método fica no nível das skills de origem,
adaptado ao autor.ai. O backend continua sem pesquisar na web: a pesquisa é do
assistente da pessoa (busca na web dele, quando tiver).

Fora de escopo: chamadas novas a Gemini/Apify, gerar texto no backend, mudar
o fluxo do LinkedIn (`escrever_post_linkedin`) além de ler a pesquisa.

## 1. Tool `get_playbook`

"Playbook" é o nome, para o modelo, de um prompt do MCP. Não há texto novo
duplicado: a tool renderiza o mesmo `PromptDef` de `PROMPTS`.

- **Entrada:** `name` (enum com os nomes de `PROMPTS`) e `args`
  (`Record<string, string>`, opcional; os mesmos argumentos do prompt).
- **Saída:** `structuredContent` `{ name, title, text }`; o texto da resposta é
  o próprio `text` (o markdown renderizado).
- **Erros:** argumento inválido → `invalid_args` com a mensagem do `parse`
  (`PromptArgumentError`). Argumento obrigatório ausente (hoje só `card_id`) →
  `missing_argument`, orientação "chame `list_pipeline`, pergunte à pessoa qual
  card e chame de novo com `args.card_id`".
- `readOnlyHint`, `idempotentHint`; não toca no banco, mas passa pelo
  `runTool` como as outras (auditoria, company não exigida).
- **Descrição da tool** lista cada playbook com "quando usar" (uma linha cada),
  gerada de um campo novo `whenToUse` em `definePrompt`. É o canal que o
  ChatGPT sempre lê.

**Descoberta**, em três lugares, todos a partir de `PROMPTS[].whenToUse`:

1. `instructions` do servidor (`apps/mcp/src/app.ts`): "antes de gerar ideias,
   roteiros ou análises, chame `get_playbook` e siga o passo a passo" + a lista.
2. A descrição de `get_playbook` (acima).
3. `get_workspace` devolve `playbooks: [{ name, title, when_to_use }]` e o
   resumo em texto ganha uma linha com os nomes. Todo playbook começa por
   `get_workspace`, então o modelo topa com a lista mesmo sem ler instruções.

Os prompts `/` continuam como estão (atalho no Claude.ai).

## 2. Pesquisa e origem no card

Migration nova:

```sql
alter table public.pipeline_card
  add column research text not null default '',
  add column parent_card_id uuid,
  add foreign key (company_id, parent_card_id)
    references public.pipeline_card (company_id, id) on delete set null (parent_card_id),
  add constraint pipeline_card_parent_not_self check (parent_card_id <> id);
create index pipeline_card_parent_card_id_idx on public.pipeline_card (parent_card_id);
grant update (research, parent_card_id) on public.pipeline_card to app_user;
```

Drizzle (`packages/db/src/schema/domain.ts`) espelha; tipos do web regenerados.

- `research`: markdown livre (fatos, o que todo mundo está dizendo, o que
  ninguém percebeu, dá para mostrar?, fontes). Limite de 50 000 caracteres
  (`invalid_body` acima disso).
- `parent_card_id`: o card do qual esta variação saiu. Mesma company garantida
  pela FK composta; apagar o pai só zera o campo.

**Core (`actions/pipeline.ts`):**

- `NewPipelineCard` ganha `research?: string` e `parentCardId?: string`
  (`parentCardId` inexistente ou de outra company → `not_found` com detalhe
  `parent_card_id`). `adaptPipelineCard` copia `research` para o irmão.
- `updatePipelineCard` ganha `research?: string` (substitui; é o que o web usa)
  e `appendResearch?: string` (o core junta: vazio → o texto; senão
  `atual + "\n\n---\n\n" + novo`). Os dois juntos → `invalid_body`.

**API (`apps/api/src/routes/pipeline.ts`):** `CreateBody` aceita `research` e
`parentCardId`; `UpdateBody` aceita `research`.

**MCP (`tools/pipeline.ts`):**

- `create_pipeline_card(s)` aceitam `research` e `parent_card_id`.
- `update_pipeline_card` aceita `append_research` (não `research`: o modelo
  nunca reescreve a pesquisa inteira, então nada se perde por truncar).
- `get_pipeline_card` devolve `research`, `parent_card_id` e
  `children: [{ id, title, status }]` (variações). `list_pipeline` devolve
  `parent_card_id` e `has_research`.

**Web:** o `CardEditor` ganha a seção "Pesquisa" (textarea, salva pelo
`PATCH` com `research`, junto do resto do card) e, quando há `parent_card_id`,
a linha "Variação de: <título>" que abre o card pai; o card pai mostra
"N variações". Leitura pelo PostgREST como hoje.

## 3. Playbook novo: `desenvolver_ideia` (ideator)

Argumentos: `card_id` (opcional), `variacoes` (3 a 5, padrão 5), `plataforma`.

Roteiro (markdown em `prompts/desenvolver_ideia.md`, com `{{regras}}` e
`{{rede}}`):

1. `get_workspace`.
2. Sem `card_id`: `list_pipeline` com `status` `idea` (e a rede); mostra em
   lista numerada (título, origem, data, se já tem pesquisa) e **espera** a
   pessoa escolher uma ou mais.
3. Para cada ideia escolhida: `get_pipeline_card` (e `get_post` da origem, se
   houver). **Pesquisa:** se o assistente tiver busca na web, 2 a 3 buscas
   (o que aconteceu, explicações, controvérsia) e 1 a 2 sobre o que outros
   criadores dizem; sem busca, diga isso e use só a biblioteca
   (`search_posts` pelo tema, `top_outliers` de `own` e `rival`). Nunca invente
   fato, número ou nome. Monte o brief: fatos-chave (com fonte), o que todo
   mundo vai dizer, o detalhe que ninguém destaca, controvérsia, dá para mostrar.
4. Gere `{{variacoes}}` variações, cada uma com um enquadramento diferente
   (lista, foco único, contrária, vitrine, tutorial, comparação, emocional);
   pelo menos uma contrária e uma tutorial; mostrar vence opinar. Para cada:
   título, enquadramento, formato da rede, duração ou tamanho alvo e uma frase
   do que o conteúdo é. Use os padrões dos outliers da conta própria como
   evidência quando houver (com o multiplicador).
5. **Espera** a pessoa escolher (ex.: "1, 3 e 5") ou pedir para repensar.
6. Só com aprovação: `create_pipeline_cards` com uma variação por card
   (`status` `idea`, `format`, `parent_card_id` = o card original, a mesma
   origem do original, `research` = o brief + "Ângulo: ..."). Depois
   `update_pipeline_card` no original com `append_research` = o brief e a nota
   "Desdobrado em N variações". Sugere `escrever_roteiro_reel` /
   `escrever_carrossel` / `escrever_post_linkedin` para o próximo passo.

## 4. Ajustes nos playbooks existentes

**`gerar_ideias`:** no passo 7, cada card criado leva `research` com o ângulo,
o hook sugerido e a origem (o post, o @ e o multiplicador). Sugere
`desenvolver_ideia` para aprofundar uma ideia.

**`escrever_roteiro_reel` e `escrever_carrossel`:**

- Passo 2 lê `research` do card (e do pai, se houver `parent_card_id`) e usa os
  fatos dela; nunca placeholders.
- Hooks: **6** opções no reel (4 que combinam com o tema + 2 contrárias) e 3 no
  carrossel (mantido). Fontes: a origem do card **e** `top_outliers` (`own` e
  `rival`, `min_tier` `hit`) e `search_posts` pelo tema; cada opção diz o modelo
  do hook, o @, o multiplicador e a estrutura. Sem evidência → "palpite".
- Vários hooks escolhidos: o primeiro atualiza o card; cada outro vira um card
  novo (`create_pipeline_cards`) com título "<título> (<estrutura>)", mesmo
  formato e origem, `parent_card_id` = o card original, `research` copiada, e o
  `content` com o roteiro daquele hook, `status` `script`.

**`escrever_post_linkedin`:** com `card_id`, lê `research` (só isso).

## Testes

- `packages/core/test/mcp/prompts.test.ts`: `desenvolver_ideia` renderiza sem
  placeholder sobrando em todas as combinações de argumento; todo prompt tem
  `whenToUse`.
- Novo `packages/core/test/mcp/playbook.test.ts`: `get_playbook` devolve o
  mesmo texto do prompt; nome desconhecido → erro de validação; `card_id`
  ausente → `missing_argument`; argumento inválido → `invalid_args`.
- `packages/core/test/pipeline.test.ts` / `test/mcp/pipeline.test.ts`:
  `appendResearch` concatena com separador e parte do vazio; `research` +
  `appendResearch` → `invalid_body`; `parent_card_id` de outra company →
  `not_found`; apagar o pai zera o filho; `children` em `get_pipeline_card`;
  `adapt` copia `research`.
- `workspace.test.ts`: `playbooks` presente.
- `apps/mcp`: `instructions` contém `get_playbook`; `tools/list` tem a tool.
- `apps/api`: `PATCH` com `research` grava.
- `apps/web`: teste do `CardEditor` (campo Pesquisa envia `research`; linha
  "Variação de").
- `packages/db/test/tenancy.test.ts`: `app_user` atualiza `research`;
  `authenticated` não.

## Deploy

Migration nova → `supabase db push` junto do redeploy de api, mcp e web
(o web lê `research`/`parent_card_id`; o código antigo ignora as colunas, então
o push pode ir antes).
