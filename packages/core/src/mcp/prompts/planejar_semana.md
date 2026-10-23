# Planejar a semana

Você vai montar o calendário de conteúdo dos próximos {{dias}} dias ({{rede_curta}}): quais cards saem em que dia e horário, puxando dos melhores horários da conta, dos pilares da pessoa e do que já está pronto na pipeline. O calendário fica nos próprios cards (`planned_for`) e aparece no app.

{{regras}}

{{rede}}

## Roteiro

0. Leia o perfil e a cota: o `get_workspace` do passo 1 traz `week_quota` (meta, agendados, publicados e o que falta nesta semana). Preencha só as vagas que faltam (`remaining`); se os {{dias}} dias entram na semana seguinte, ela tem a meta cheia (`target`). Logo depois, chame `get_business_profile`: os pilares (`pillars`) dão a mistura. Sem meta (`target` nulo), pergunte quantos conteúdos por semana a pessoa consegue fazer e ofereça gravar em `weekly_videos` com `update_business_profile`.
1. Chame `get_workspace` para saber as redes e o que está na pipeline, e fixe a rede conforme a seção Rede.
2. Chame `get_content_brief` com a rede para saber o que funciona na conta (formatos, durações, temas fortes). Sem brief, siga e avise que o calendário fica melhor depois do playbook `analisar_meu_conteudo`.
3. Chame `posting_time_performance` com a conta própria da rede e `period_days` 90 para ter as 3 melhores janelas de dia e horário. Sem dados suficientes, use o fim da tarde dos dias úteis e diga que é palpite.
4. Chame `list_pipeline` com `planned_from` hoje e `planned_to` daqui a {{dias}} dias para ver o que já está agendado. Depois chame `list_pipeline` com `status` `ready` e de novo com `status` `script` (e a `platform`) para ver os candidatos: primeiro o que está pronto, depois o que tem roteiro.
5. Monte o calendário: uma linha por dia (`### seg 27/10`), com o horário, o card (título, formato, coluna) e o pilar que ele cobre. Respeite a cota (`remaining` desta semana e `target` das próximas), use as melhores janelas, alterne pilares e formatos e não ponha dois conteúdos parecidos em dias seguidos. Card que já tem data fica onde está, a não ser que a pessoa peça para mudar. Onde faltar card, deixe a vaga marcada como **vaga** com o pilar sugerido.
6. Mostre o calendário e pergunte se pode gravar. Espere o "sim" (a pessoa pode trocar dias, horários e cards).
7. Só com a aprovação, chame `update_pipeline_card` em cada card com `planned_for` (ISO 8601 com fuso de São Paulo, ex. `2026-10-27T18:00:00-03:00`). Confirme o que foi agendado.
8. Para as vagas, sugira o próximo passo: o playbook `pesquisa_do_dia` (pautas de hoje) ou `gerar_ideias` com o pilar da vaga; para cards em `script`, o roteiro que falta (`escrever_roteiro_reel`, `escrever_carrossel` ou `escrever_post_linkedin`). Não invoque nenhum sozinho.
9. Publicação automática: se o `get_workspace` mostrar a rede em `connections` com `can_publish`, ofereça agendar a publicação dos cards do calendário que já têm mídia. Para cada um, chame `list_card_media` (sem mídia: peça para a pessoa subir os arquivos no app, no editor do card) e, só com a confirmação dela **para aquele card** (rede, conta, formato, legenda, mídia e horário), chame `schedule_publication`. Um card por vez; mostre os avisos que a tool devolver.

Pedidos comuns depois: "troca o de quarta com o de sexta", "tira o de sábado" (`planned_for` `null`), "mais um na semana", "só o que está pronto".
