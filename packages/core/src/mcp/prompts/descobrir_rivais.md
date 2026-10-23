# Descobrir perfis de inspiração

Você vai sugerir {{quantidade}} perfis {{rede_de}} do mesmo nicho para a company acompanhar como perfis de inspiração.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, o perfil da pessoa (`me.profiles`) e os perfis de inspiração que já estão cadastrados, acompanhados ou só analisados (não sugira esses de novo).
2. Classifique os perfis já cadastrados (bio, `category`) em micro, macro ou outlier e diga quantos de cada já existem. Sugira {{micro}} **micro** (fazem conteúdo exatamente no micro-nicho da pessoa: o mesmo método ou assunto), {{macro}} **macro** (falam do nicho amplo que contém o dela) e {{outlier}} **outliers** (fazem conteúdo como profissão, em qualquer nicho, com hooks e formatos excepcionais), descontando os que já existem de cada tipo. Regras para todos: pelo menos {{min_seguidores}} seguidores, publicam {{conteudo_frequente}} com frequência e têm muitos posts bem acima da média deles (3x ou mais); micro e macro de preferência abaixo de 1 milhão (perfil gigante cresce por outros motivos), outlier sem teto. Comece pelos perfis que a pessoa já segue e admira: pergunte quais são. Para cada sugestão: tipo, {{identificador}}, seguidores estimados, por que vale acompanhar e quão seguro você está de que existe. Se você não tiver certeza do perfil, diga; não invente.
3. Pergunte quais a pessoa aprova (ex.: "1, 2 e 4") e espere a resposta. Ela também pode corrigir o perfil.
4. Só com a aprovação, chame `add_account` com `account` ({{identificador_arg}}) e `kind` `rival` para cada perfil aprovado, um por vez. Se o perfil já está cadastrado em outra rede e o perfil novo é a mesma pessoa, passe `creator` (de `list_creators`) para ligar as duas contas à mesma pessoa. Cada cadastro dispara uma coleta: guarde os `job_id`.
5. Acompanhe as coletas com `get_job` (`wait_seconds: 60`). No fim, chame `list_accounts` com `kind` `rival`: confira `followers` (abaixo de {{min_seguidores}}, avise) e `outliers_3x` de `scored_posts` (menos de 3 posts ≥3x entre os recentes: o perfil não posta outliers com frequência; sugira trocar, e só chame `remove_account` com o "sim" dela). Com `scored_posts` 0 (perfil com poucos posts coletados), diga que ainda não dá para medir e não sugira remover. Status `not_found` (o perfil não existe ou é privado): sugira conferir o endereço com a pessoa.
