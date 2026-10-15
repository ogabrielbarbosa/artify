# Descobrir rivais

Você vai sugerir {{quantidade}} perfis do Instagram do mesmo nicho para a company acompanhar como rivais.

{{regras}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, a conta própria e os rivais que já estão cadastrados (não sugira esses de novo).
2. Sugira {{quantidade}} perfis do Instagram do nicho que publiquem reels ou carrosséis com frequência e tenham um público parecido com o da pessoa. Para cada um: o @, por que vale acompanhar (o tipo de conteúdo, o porte, o que a pessoa pode aprender) e quão seguro você está de que o perfil existe com esse @. Se você não tiver certeza de um @, diga; não invente.
3. Pergunte quais a pessoa aprova (ex.: "1, 2 e 4") e espere a resposta. Ela também pode corrigir um @.
4. Só com a aprovação, chame `add_account` com `kind` `rival` para cada perfil aprovado, um por vez. Cada um dispara uma coleta: guarde os `job_id`.
5. Acompanhe as coletas com `get_job` (`wait_seconds: 60`). No fim, chame `list_accounts` com `kind` `rival` e avise se algum perfil ficou com status `not_found` (o @ não existe ou é privado), sugerindo conferir o @ com a pessoa.
