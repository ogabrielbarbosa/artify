// Só para conferir as telas sem conta (ARTIFY_DEMO=1): dados de exemplo no lugar do Supabase.
'use strict'

const now = Date.now()
const d = (days) => new Date(now + days * 86400000).toISOString().slice(0, 10)
const card = (id, title, status, extra = {}) => ({
  id, title, status, format: 'reel', platform: 'instagram', position: 0, source_type: 'free', origin: 'mcp',
  created_at: new Date(now - 86400000 * 3).toISOString(), updated_at: new Date().toISOString(), planned_for: null,
  publish_status: 'none', published_at: null, published_url: null, sibling_group_id: null, source_post: null, published_post: null, ...extra,
})
const cards = [
  card('c1', 'Claude Code fez meu app em 1 hora: o que ninguém te conta', 'idea', { source_type: 'research' }),
  card('c2', '3 prompts que substituem um assessor de imprensa', 'idea', { platform: 'linkedin', format: 'text' }),
  card('c3', 'Por que seu Reels morre nos 3 primeiros segundos', 'idea', { source_type: 'rival', source_post: { id: 'p', thumbnail_url: null, outlier_tier: 'viral', account: { handle: 'noe.ai' } } }),
  card('c4', 'Claude para políticos: o assessor que nunca dorme', 'script', { planned_for: d(2), content: {
    spoken_hook: 'Você é político? Conheça seu novo assessor.',
    on_screen_hook: 'O assessor que nunca dorme',
    beats: ['O Claude escreve seus discursos, com a sua voz.', 'Resume um projeto de lei de 86 páginas em 3 pontos.', 'Prepara respostas para centenas de eleitores.', 'E mostra, nos números, onde investir primeiro.'],
    cta: 'Comenta ASSESSOR que eu te mando o passo a passo.', recording_notes: 'Gravar em pé, luz de janela.', caption: 'Política com IA, sem perder a sua voz. #ia #claude',
  }, research: '## Fatos\n- Assessorias usam IA para triagem de mensagens.\n- PL médio na Câmara tem 40+ páginas.' }),
  card('c5', 'Carrossel: 7 ferramentas de IA para criadores', 'script', { format: 'carousel', planned_for: d(4), content: { slides: [{ title: '7 ferramentas de IA', body: 'Que eu uso toda semana' }, { title: 'Claude', body: 'Roteiros e pesquisa' }], cta: 'Salva pra depois', caption: '' } }),
  card('c6', 'Como eu edito vídeo conversando com a IA', 'ready', { planned_for: d(1) }),
  card('c7', 'Minha rotina de conteúdo em 30 minutos', 'ready', { platform: 'linkedin', format: 'video' }),
  card('c8', 'Testei 5 IAs de voz em português', 'published', { published_at: d(-6), published_post: { id: 'x', views: 48210, likes: 3120, comments: 241, outlier_score: 3.4, outlier_tier: 'viral', thumbnail_url: null, url: null } }),
  card('c9', 'O erro que eu cometi no meu primeiro produto', 'published', { platform: 'linkedin', format: 'text', published_post: { id: 'y', views: 9100, likes: 410, comments: 37, outlier_score: 1.2 } }),
]

module.exports = {
  current: async () => ({ email: 'demo@artify.dev', name: 'Gabriel Barbosa', company: { id: 'demo', name: 'Gabriel Barbosa', niche: 'IA' }, isPlatformAdmin: false }),
  login: async () => module.exports.current(),
  logout: async () => {},
  board: async () => cards,
  card: async (id) => cards.find((c) => c.id === id) || null,
}
