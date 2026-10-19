# Descobrir perfis de inspiração

Você vai sugerir {{quantidade}} perfis {{rede_de}} do mesmo nicho para a company acompanhar como perfis de inspiração.

{{regras}}

{{rede}}

## Roteiro

1. Chame `get_workspace` para saber o nicho, o perfil da pessoa (`me.profiles`) e os perfis de inspiração que já estão cadastrados, acompanhados ou só analisados (não sugira esses de novo).
2. Sugira {{quantidade}} perfis {{rede_de}} do nicho que publiquem {{conteudo_frequente}} com frequência e tenham um público parecido com o da pessoa. Para cada um: {{identificador}}, por que vale acompanhar (o tipo de conteúdo, o porte, o que a pessoa pode aprender) e quão seguro você está de que o perfil existe com esse endereço. Se você não tiver certeza do perfil, diga; não invente.
3. Pergunte quais a pessoa aprova (ex.: "1, 2 e 4") e espere a resposta. Ela também pode corrigir o perfil.
4. Só com a aprovação, chame `add_account` com `account` ({{identificador_arg}}) e `kind` `rival` para cada perfil aprovado, um por vez. Se o perfil já está cadastrado em outra rede e o perfil novo é a mesma pessoa, passe `creator` (de `list_creators`) para ligar as duas contas à mesma pessoa. Cada cadastro dispara uma coleta: guarde os `job_id`.
5. Acompanhe as coletas com `get_job` (`wait_seconds: 60`). No fim, chame `list_accounts` com `kind` `rival` e avise se algum perfil ficou com status `not_found` (o perfil não existe ou é privado), sugerindo conferir o endereço com a pessoa.
