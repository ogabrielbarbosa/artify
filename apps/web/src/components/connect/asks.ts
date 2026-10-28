/**
 * Frase de exemplo por playbook do MCP (`PROMPTS` de `@repo/core/mcp-prompts`), para a pessoa colar na IA.
 * Não depende do menu de prompts do cliente (o ChatGPT não tem): as instruções do servidor mandam a IA
 * chamar `get_playbook` sozinha. O teste da tela falha se um playbook novo ficar sem frase.
 */
export const PROMPT_ASKS: Record<string, string> = {
  gerar_ideias: 'Gere 5 ideias de Reels a partir dos meus outliers no autor.ai',
  desenvolver_ideia: 'Desenvolva uma ideia da minha pipeline do autor.ai em 5 variações',
  escrever_roteiro_reel: 'Escreva o roteiro do próximo reel da minha pipeline no autor.ai',
  escrever_carrossel: 'Escreva o carrossel do card [nome do card] no autor.ai',
  escrever_post_linkedin: 'Escreva um post de LinkedIn sobre [tema] com o autor.ai',
  analisar_meu_conteudo: 'Analise como meu Instagram foi nos últimos 30 dias no autor.ai',
  analisar_rivais: 'O que está funcionando para os meus perfis de inspiração no autor.ai?',
  pesquisa_do_dia: 'Me mostre a pesquisa do dia do autor.ai e crie cards das melhores ideias',
  planejar_semana: 'Planeje minha semana de posts no autor.ai',
  descobrir_rivais: 'Sugira 10 perfis do meu nicho para eu acompanhar no autor.ai',
}
