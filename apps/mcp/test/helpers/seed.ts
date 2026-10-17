// Dados de uma company como os de um criador de verdade, para as suites de
// protocolo e isolamento: conta própria e rival com seguidores, posts com
// análise (um com embedding), subreddit com posts, cards e um job.
import { adminSql } from '@repo/db/testing'

const DAY = 24 * 60 * 60 * 1000

/** Vetor unitário de 1536 dimensões (o tamanho do embedding do Gemini). */
export const unitVector = (i = 0) => Array.from({ length: 1536 }, (_, k) => (k === i ? 1 : 0))
const vec = (v: number[]) => `[${v.join(',')}]`

export type SeededCompany = {
  ownHandle: string
  rivalHandle: string
  ownAccountId: string
  rivalAccountId: string
  postIds: string[]
  subreddit: string
  cardId: string
  jobId: string
}

export async function seedCompany(companyId: string, userId: string, tag: string): Promise<SeededCompany> {
  const handle = (kind: string) => `${kind}_${tag}`.toLowerCase().replace(/[^a-z0-9_.]/g, '_').slice(0, 30)
  const ownHandle = handle('eu')
  const rivalHandle = handle('rival')
  const subreddit = `sub${tag}`.replace(/[^A-Za-z0-9_]/g, '').slice(0, 21)

  return adminSql.begin(async (tx) => {
    const account = async (kind: 'own' | 'rival', h: string, followers: number) => {
      const [creator] = await tx<{ id: string }[]>`
        insert into public.creator (company_id, kind, display_name, origin, created_by)
        values (${companyId}, ${kind}, ${h}, 'web', ${userId}) returning id`
      const [row] = await tx<{ id: string }[]>`
        insert into public.account (company_id, creator_id, kind, handle, display_name, status, last_synced_at, origin, created_by)
        values (${companyId}, ${creator!.id}, ${kind}, ${h}, ${h}, 'active', now(), 'web', ${userId}) returning id`
      // Perfil como o sync_profile grava (a foto é só o caminho no bucket `avatars`).
      await tx`
        update public.account
        set bio = ${kind === 'own' ? 'Bio de teste\ncom @mencao' : null},
            avatar_path = ${`${companyId}/${row!.id}/seed.jpg`}
        where id = ${row!.id}`
      const snapshots = Array.from({ length: 5 }, (_, i) => ({
        company_id: companyId,
        account_id: row!.id,
        captured_at: new Date(Date.now() - (4 - i) * DAY),
        followers: followers + i * 25,
        following: 300,
        post_count: 40 + i,
      }))
      await tx`insert into public.account_snapshot ${tx(snapshots)}`
      return row!.id
    }
    const ownAccountId = await account('own', ownHandle, 5_000)
    const rivalAccountId = await account('rival', rivalHandle, 20_000)

    const postIds: string[] = []
    const posts = [
      ...Array.from({ length: 8 }, (_, i) => ({ acc: ownAccountId, h: ownHandle, i, views: 1_000 + i * 50 })),
      { acc: ownAccountId, h: ownHandle, i: 8, views: 9_000 },
      ...Array.from({ length: 4 }, (_, i) => ({ acc: rivalAccountId, h: rivalHandle, i, views: 4_000 + i * 300 })),
    ]
    for (const p of posts) {
      const postedAt = new Date(Date.now() - (20 - p.i * 2) * DAY)
      const format = p.i % 3 === 2 ? 'carousel' : 'reel'
      const [row] = await tx<{ id: string }[]>`
        insert into public.post (company_id, account_id, external_id, format, url, caption, posted_at,
          views, likes, comments, shares, metrics_updated_at, analysis_status)
        values (${companyId}, ${p.acc}, ${`${p.h}-${p.i}`}, ${format},
          ${`https://www.instagram.com/p/${p.h.replace(/\W/g, '')}${p.i}/`},
          ${`Como atrair pacientes pelo Instagram — post ${p.i + 1}`}, ${postedAt},
          ${p.views}, ${p.i === 1 ? null : Math.round(p.views / 20)}, ${12 + p.i}, ${3 + p.i}, now(), 'done')
        returning id`
      postIds.push(row!.id)
      await tx`
        insert into public.post_analysis (company_id, post_id, model, topic, spoken_hook, transcript, embedding)
        values (${companyId}, ${row!.id}, 'seed-model', 'Atrair pacientes',
          ${format === 'reel' ? 'Ninguém te conta isso' : null},
          ${format === 'reel' ? 'Hoje eu te mostro como fazer em três passos.' : null},
          ${postIds.length === 1 ? vec(unitVector(0)) : null}::extensions.vector)`
      await tx`
        insert into public.post_snapshot (company_id, post_id, captured_at, views, likes, comments)
        values (${companyId}, ${row!.id}, now(), ${p.views}, ${Math.round(p.views / 20)}, ${12 + p.i})`
    }

    const [sub] = await tx<{ id: string }[]>`
      insert into public.subreddit (company_id, name, origin, created_by)
      values (${companyId}, ${subreddit}, 'web', ${userId}) returning id`
    await tx`
      insert into public.reddit_post (company_id, subreddit_id, external_id, title, body, score, num_comments, url, posted_at)
      values (${companyId}, ${sub!.id}, ${`t3_${subreddit}`}, 'Reels curtos ainda funcionam?', 'Queria ouvir quem já testou.',
        830, 41, ${`https://www.reddit.com/r/${subreddit}/comments/x1/`}, now() - interval '3 hours')`

    const [card] = await tx<{ id: string }[]>`
      insert into public.pipeline_card (company_id, status, format, title, source_type, source_post_id, content, position, origin, created_by)
      values (${companyId}, 'idea', 'reel', 'Três erros na primeira consulta', 'own', ${postIds[8]!},
        ${tx.json({ spoken_hook: 'Três erros', beats: ['Abrir com a dor'], cta: 'Comente "quero"' })}, 1, 'web', ${userId})
      returning id`
    const [job] = await tx<{ id: string }[]>`
      insert into public.job (company_id, kind, status, progress, total, account_id, origin, created_by, finished_at)
      values (${companyId}, 'sync_account', 'succeeded', 9, 9, ${ownAccountId}, 'web', ${userId}, now())
      returning id`

    return { ownHandle, rivalHandle, ownAccountId, rivalAccountId, postIds, subreddit, cardId: card!.id, jobId: job!.id }
  })
}
