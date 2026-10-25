import { adminSql } from '@repo/db/testing'

type Slide = { id: string; title: string; body: string }

/**
 * Simula o Claude (MCP) escrevendo o body de um slide: altera o card como `postgres` e grava a
 * linha de atividade que o editor usa para atribuir a escrita. Só no banco local (`adminSql`
 * recusa qualquer `DATABASE_URL` fora de 127.0.0.1/localhost).
 */
export async function claudeWritesBody(o: { cardTitle: string; ownerEmail: string; slideIndex: number; body: string }) {
  const [card] = await adminSql<{ id: string; company_id: string; content: { slides: Slide[] } }[]>`
    select id, company_id, content from pipeline_card where title = ${o.cardTitle}
      and company_id in (select cu.company_id from company_user cu join profile p on p.id = cu.profile_id where p.email = ${o.ownerEmail})`
  if (!card) throw new Error(`Card "${o.cardTitle}" não encontrado`)
  const slides = card.content.slides.map((s, i) => (i === o.slideIndex ? { ...s, body: o.body } : s))
  const slide = slides[o.slideIndex]!
  await adminSql`update pipeline_card set content = ${adminSql.json({ ...card.content, slides } as never)} where id = ${card.id}`
  await adminSql`insert into card_activity (company_id, card_id, slide_id, action, fields, origin, origin_detail)
    values (${card.company_id}, ${card.id}, ${slide.id}, 'slide_set', '{body}', 'mcp', 'Claude')`
}

/** `carousel_design` e `content` do card, direto do banco. */
export async function cardRow(title: string, ownerEmail: string) {
  const [row] = await adminSql<{ carousel_design: Record<string, unknown> | null; content: { slides: Slide[] } }[]>`
    select carousel_design, content from pipeline_card where title = ${title}
      and company_id in (select cu.company_id from company_user cu join profile p on p.id = cu.profile_id where p.email = ${ownerEmail})`
  return row!
}
