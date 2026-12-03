# Canva: estilo "Impacto" e imagens pelo assistente — design

Data: 2026-12-03 · Primeiro de três pedaços da reforma do Canva (depois: a tela inicial em galeria e o
editor no jeito do Figma, cada um com o seu design).

## Por que

Os carrosséis do Gabriel no Instagram (@ogabarbosa) têm um visual que funciona e que o Canva do app não
consegue fazer hoje: @ com selo e uma linha fina no topo, título em caixa alta numa fonte pesada com o trecho
forte em azul e o resto em preto ou branco, uma linha de apoio menor e uma imagem forte — um personagem
recortado (sem fundo) entrando por baixo sobre fundo claro, ou uma foto ocupando a página inteira, escurecida.

O Gabriel quer que o assistente dele (Claude/ChatGPT pelo MCP) crie esse modelo de conteúdo **inteiro**,
imagens incluídas: buscando na internet ou gerando. Hoje o assistente só escreve texto e escolhe layout; imagem
só entra quando a pessoa sobe no app.

## Decisões do Gabriel (2026-12-03)

- **IA pode gerar imagem para o Canva.** Muda a regra "nunca gera imagem" do CLAUDE.md, só para imagens de
  página do Canva. O provedor é o Gemini (o mesmo do resto; nome do modelo vem do env). Nada de outro provedor.
- **O assistente busca ou gera** a imagem de cada página; não depende de a pessoa subir.
- **O fundo é tirado no app do Mac** (recorte nativo do macOS), não na VPS nem pelo Gemini.

## Objetivos

1. Um estilo de sistema novo, **Impacto**, no visual dos posts do Gabriel, disponível para todas as companies
   (o @ vem do perfil da conta; as cores vêm do tema, com o azul e o preto/branco dele de padrão).
2. O assistente põe imagem numa página do Canva por **URL** (que ele achou numa busca) ou por **descrição**
   (o Gemini gera), e marca se ela deve sair **recortada**.
3. Com o carrossel aberto no app, imagem marcada para recorte sai sem fundo, sozinha, e fica salva assim.
4. O playbook `escrever_carrossel` ensina quando buscar e quando gerar, e como escrever a descrição.

## Não objetivos (agora)

- A tela inicial nova e o editor no jeito do Figma (próximos designs).
- Biblioteca de imagens com busca por descrição para o assistente reaproveitar.
- Recorte sem o app aberto (na VPS ou no Gemini).
- Gerar imagem fora do Canva (carrossel do formato único antigo, reels, posts).

## Anti-objetivos (falha mesmo funcionando)

- Pico de RAM na VPS: ela já travou em 2026-11-17. Nada de modelo de recorte nem processamento pesado de
  imagem nos workers além do `sharp` que já roda.
- O assistente travado esperando imagem: pôr imagem não pode bloquear a escrita das outras páginas.
- Rosto ou detalhe alterado pela IA numa foto buscada: o que vem por URL nunca passa pelo gerador.
- Download de URL abrindo brecha (SSRF) ou aceitando arquivo que não é imagem.

## Abordagens consideradas (recorte)

| | Onde tira o fundo | Prós | Contras |
|---|---|---|---|
| **Escolhida** | App do Mac, com o Vision do macOS | Qualidade alta, sem custo, zero carga na VPS | Até abrir o app, a imagem aparece com fundo |
| VPS | Modelo de recorte nos workers | Funciona com o app fechado | 200–500 MB de RAM por recorte numa VPS que já travou |
| Gemini | Pede "a mesma imagem sem fundo" | Nada roda na VPS | Custa por recorte, pode mudar rosto e detalhes |

As imagens finais do Canva já só saem pelo app, então "recortar ao abrir no app" quase não atrasa nada.

## Como funciona

### 1. Modelo do documento (`@repo/render/canvas`)

- `ImageEl` ganha:
  - `cutout: boolean` (padrão `false`): a imagem deve sair sem fundo.
  - `brief: string | null` (até 300 caracteres): o que vai ali ("Coringa olhando para a câmera, meio corpo").
    Serve de legenda no espaço vazio do editor e de registro do pedido.
  - `slot: string | null`: nome do espaço no layout (`hero`), para o assistente endereçar sem saber o id.
  - `required: boolean` (padrão `false`): espaço que precisa de imagem (as capas) × opcional (`content`).
- Imagem sem `photo_id` é um **espaço de imagem**: o editor e a miniatura mostram um retângulo pontilhado com o
  `brief`. Espaço `required` vazio gera o aviso `image_missing` e bloqueia exportar (como o `photo_missing`);
  espaço opcional vazio simplesmente não é desenhado na exportação. *Chamada minha.*
- Exportar com recorte pendente: o app, que é quem exporta, **termina os recortes pendentes antes** de gerar as
  imagens (mostra "tirando o fundo…"); nunca exporta a imagem com fundo por engano. *Chamada minha.*
- Trocar o layout da página (`page.set` com `layout`) **leva as imagens pelo `slot`**, como os textos vão pelo
  `role` (hoje `rebuild` em `canvas.ts` só leva a foto do fundo). *Chamada minha.*
- `parseCanvas` aceita os campos novos com padrão para docs antigos (nenhuma migração de dado).
- O `ProfileEl` ganha `variant: 'full' | 'handle'` (padrão `full`): `handle` desenha só o @ e o selo, como nos
  posts do Gabriel.

### 2. Estilo de sistema "Impacto" (`canvas-styles.ts`)

Tema padrão: fundo `#FFFFFF`, texto `#111111`, destaque `#1D9BF0`, secundária `#5B5B5B`, título na fonte
pesada nova (abaixo), texto em `inter`. Layouts (coordenadas em 4:5, 1080×1350):

- `cover` (personagem recortado): perfil `handle` no topo à esquerda + linha fina (`shape line`) até a borda;
  título centralizado em caixa alta (destaque com `**…**`); `kicker` menor centralizado; imagem `slot: hero`,
  `cutout: true`, ocupando a metade de baixo até a borda.
- `cover_photo` (foto inteira): fundo `$background` escuro com `background.photo_id` e `dim` ~45; título e
  `kicker` em branco no terço de cima; perfil `handle` em branco. A foto do fundo é o `slot: hero` da página
  (ver §3: o slot pode ser o fundo).
- `content`: perfil `handle` + linha; título curto em caixa alta; `body` centralizado; imagem `slot: hero`
  opcional na metade de baixo (vazia = a página sai sem imagem, sem aviso).
- `end`: CTA centralizado ("Comenta **PALAVRA**"), perfil e linha.

**Fonte:** entra uma fonte de título pesada e larga, licença OFL, nos 400/700 (o visual do Gabriel é bold
extendido). Vai para `packages/render/fonts`, `FONTS`, `public/render/` do web e o app. Escolha final na
implementação, comparando com as capas; o `archivo` 700 que já existe não tem a largura nem o peso, então
entra uma OFL nova (candidatas: Archivo Black/Expanded, Anton, Bebas Neue). *Chamada minha.*

### 3. Pôr imagem pelo assistente

**Tool nova `set_canvas_image`** (MCP, e `POST /v1/pipeline/:id/canvas/images` na api, junto das rotas de `apps/api/src/routes/canvas.ts` para o app usar depois):

```
{ card_id, page_id, slot? = 'hero' | element_id?,
  source: { url: string } | { prompt: string },
  cutout?: boolean, brief?: string }
→ { job_id, element_id }
```

- Grava na hora o `brief`/`cutout` no elemento (via `applyCanvasOps`, `card_activity` ao vivo: o editor mostra
  o espaço com "buscando imagem…") e enfileira o job `canvas_image`. Devolve o `job_id`; o assistente segue
  escrevendo as outras páginas e confere com `get_job` só no fim.
- `slot` que é o fundo (`cover_photo`) grava em `page.background.photo_id`.
- Se o layout da página não tem o slot, cria um elemento de imagem com tamanho padrão (metade de baixo).

**Job `canvas_image`** (`packages/jobs`, worker na api; fila exclusiva por elemento, 2 tentativas em erro
transitório). Tem linha em `job` (o assistente acompanha por `get_job`): migration soma `canvas_image` ao
`job_kind_check`; não entra no `cancel_job`. Card travado ou elemento sumido → `succeeded` com
`result: { applied: false, reason: 'card_locked' | 'element_gone' }` (não existe status `skipped`). *Chamada minha.*

1. **URL:** o `downloadDocument` só aceita PDF e HTML (`documents/download.ts`): extrair dele o fetch seguro
   (host público em cada redirect, teto em stream) numa função `fetchPublic` e criar `downloadImage` em cima,
   com teto de 15 MB e só `image/jpeg|png|webp|gif` (gif → primeiro quadro). Falha definitiva, sem retry:
   `image_unreachable`, `not_an_image`, `too_large`, `blocked_url`.
2. **Prompt:** método novo `generateImage({ prompt, aspect })` no `createGemini`, com `models.image` vindo de
   `GEMINI_MODEL_IMAGE` (env novo na api). Só os workers geram; o MCP só precisa saber se está disponível
   (`GEMINI_MODEL_IMAGE` também no MCP, só como chave liga/desliga, independente do client de embedding). Sem
   ele, `prompt` responde `503 not_configured` e `url` segue funcionando. Proporção pela caixa do elemento.
   Recusa do modelo (pessoa real, personagem) → falha `generation_refused` com texto que manda o assistente
   **buscar por URL**. Custo: nova `kind` `image` (por imagem) em `usage_price` e no `usage_cost`.
   **Teto:** ver "Limite de geração" abaixo.
3. `sharp`: decodifica (prova que é imagem), corrige orientação, limita a 2160 px no lado maior, grava JPEG
   (ou PNG se já vier com transparência) em `carousel-photos`, cria `carousel_photo` `ready`.
4. Grava `photo_id` no elemento pelo port `JobDeps.applyCanvasOps` (ligado no `server.ts` da api, como o
   `attachLinkedInProfile`, rodando como o `created_by` do job). Card travado (publicação agendada) ou
   elemento sumido → job termina `skipped`, imagem fica na biblioteca.

**Limite de geração** (o Gabriel deixou comigo): **30 imagens geradas por company por dia** (dia de
`America/Sao_Paulo`), contadas nos `carousel_photo` com `source = 'generated'` (mais os jobs `canvas_image` de
prompt na fila). Passou → a tool responde `[quota_exceeded]` dizendo quando volta e mandando **buscar por URL**,
que não tem limite. O número fica numa constante do `core` (`CANVAS_IMAGE_DAILY_LIMIT`), fácil de mudar;
superadmin não tem exceção. *Chamada minha.*

### 4. Recorte no app (`apps/video-editing`)

- Um helper nativo pequeno em Swift (`cutout`, compilado no `npm run build` e no dev) usa
  `VNGenerateForegroundInstanceMaskRequest` (macOS 14+) e devolve um PNG com transparência, recortado à caixa
  do objeto.
- Ao abrir um carrossel (e quando chega `photo_id` novo ao vivo), o app procura imagens com `cutout: true`
  cuja foto **não** é recorte; para cada uma: baixa, recorta, sobe o PNG como foto nova
  (`carousel_photo.cutout_of = foto original`) e troca o `photo_id` no elemento (operação normal do editor,
  sem entrar no desfazer). Se já existe recorte daquela foto, reaproveita sem recortar de novo.
- Nada encontrado no recorte (paisagem, objeto pequeno) → mantém a original e mostra um aviso discreto no
  elemento ("não deu para tirar o fundo").
- No Inspector, imagem ganha a chave **Tirar o fundo** (liga/desliga `cutout`; desligar volta à original).
- macOS abaixo de 14: sem recorte, aviso no elemento.

### 5. Banco e Storage (migration nova, só soma)

- Bucket `carousel-photos`: `allowed_mime_types` passa a `image/jpeg, image/png`; limite do bucket sobe para
  10 MB (PNG com transparência de uma foto passa fácil de 5 MB). No código, JPEG segue até 5 MB e PNG até
  10 MB, e o recorte sai no máximo com 1600 px no lado maior (`completeCarouselPhoto` passa a aceitar PNG).
  *Chamada minha.*
- `carousel_photo`: `mime text not null default 'image/jpeg'`, `cutout_of uuid null` (FK para a mesma tabela,
  `on delete cascade`), `source text not null default 'upload'` (`upload | url | generated | cutout`),
  `source_url text null`, `prompt text null`. Grants de insert para `app_user` nas colunas que o app envia.
- O fluxo de upload do app (`POST /v1/carousel-photos` → PUT → `complete`) aceita `mime: image/png` e
  `cutoutOf`.

### 6. Playbook e kit

- `get_canvas_kit` lista o estilo Impacto com os slots de cada layout e diz se gerar imagem está disponível.
- `escrever_carrossel` (seção Canva): escolha do layout de capa (personagem recortado × foto inteira); para
  cada página com imagem, decidir **buscar** (pessoa real, personagem de filme/série, logo, print) ou **gerar**
  (objeto, cena, conceito); buscar com a busca do próprio assistente, preferindo imagem grande e sem marca
  d'água, e mandar a URL direta do arquivo; `cutout: true` para personagem sobre fundo claro; escrever todas
  as páginas primeiro e conferir os jobs no fim; se a geração for recusada, buscar.

## Restrições

- Regras do repo valem: caso de uso no `core`, tool e rota só delegam; escrita privilegiada só em
  `packages/jobs`; Gemini e downloads nunca chamados em teste (fakes e fixtures).
- Nada de processamento novo pesado na VPS; um build por vez no Coolify.
- Testes: `parseCanvas` com os campos novos e docs antigos; `applyOps` em slot/fundo; o job com fakes
  (URL ok, não imagem, bloqueada, geração recusada, card travado); a tool no protocolo do MCP; o recorte no app
  com o helper falso (o helper real só no teste manual).

## Fica para quem construir

- A fonte exata, as medidas finas dos layouts (comparando lado a lado com as capas do Gabriel) e o tamanho
  padrão do elemento criado quando o layout não tem slot.
- Como o editor desenha o espaço vazio e o "buscando imagem…".
- Detalhes do helper Swift (empacotamento no `.app`, assinatura ad-hoc).

## Pendente antes de produção

- `db push` da migration; `GEMINI_MODEL_IMAGE` na `artify-api` e na `artify-mcp` (Coolify); deploy da api,
  depois do MCP (um build por vez); merge em `main` (web); novo build do app.
- Conferir o preço da geração de imagem no Gemini e gravar em `usage_price`.
- Atualizar o CLAUDE.md: a exceção "gera imagem só no Canva, com Gemini" e o estilo Impacto.
- Teste manual: no Claude.ai, "cria um carrossel no estilo Impacto sobre landing page lenta", ver as páginas e
  as imagens chegando no app e o recorte acontecendo; exportar e conferir o JPEG.
