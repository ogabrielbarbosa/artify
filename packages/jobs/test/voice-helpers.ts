import { schema } from '@repo/db'
import { db, insertAccount, newCompany } from './helpers.js'

export type VoiceCompany = { userId: string; companyId: string; ownIg: string; ownLi: string; rival: string }

/** Company com conta própria no Instagram e no LinkedIn e um rival, para os testes do guia de voz. */
export async function voiceCompany(): Promise<VoiceCompany> {
  const u = await newCompany()
  const ownIg = await insertAccount(u, { kind: 'own', platform: 'instagram', handle: `voz${u.companyId.slice(0, 6)}` })
  const ownLi = await insertAccount(u, { kind: 'own', platform: 'linkedin', handle: `voz-li-${u.companyId.slice(0, 6)}` })
  const rival = await insertAccount(u, { kind: 'rival', platform: 'instagram', handle: `rival${u.companyId.slice(0, 6)}` })
  return { ...u, ownIg, ownLi, rival }
}

let seq = 0

/** Post (e, com `transcript` ou `analyzed`, a análise) com legenda; padrão: analisado (`done`). */
export async function voicePost(
  c: { companyId: string },
  accountId: string,
  a: {
    caption?: string | null
    transcript?: string | null
    status?: 'pending' | 'done' | 'failed'
    platform?: 'instagram' | 'linkedin'
    format?: 'reel' | 'carousel' | 'image' | 'text' | 'document' | 'video'
    postedAt?: Date
    views?: number
  } = {},
): Promise<string> {
  seq += 1
  const platform = a.platform ?? 'instagram'
  const [p] = await db()
    .insert(schema.post)
    .values({
      companyId: c.companyId,
      accountId,
      platform,
      externalId: `voice_${Date.now()}_${seq}`,
      format: a.format ?? (platform === 'linkedin' ? 'text' : 'reel'),
      caption: a.caption === undefined ? `Legenda número ${seq} com texto suficiente para contar no guia` : a.caption,
      postedAt: a.postedAt ?? new Date(Date.UTC(2026, 9, 1) + seq * 60_000),
      views: a.views ?? 1000,
      analysisStatus: a.status ?? 'done',
    })
    .returning({ id: schema.post.id })
  if ((a.status ?? 'done') === 'done') {
    await db()
      .insert(schema.postAnalysis)
      .values({ companyId: c.companyId, postId: p!.id, model: 'fake-model', transcript: a.transcript ?? null })
  }
  return p!.id
}

export async function setGuide(
  companyId: string,
  g: { voiceGuide?: string | null; source?: 'auto' | 'manual' | null; postCount?: number; updatedAt?: Date | null },
) {
  const values = {
    voiceGuide: g.voiceGuide ?? null,
    voiceGuideSource: g.source ?? null,
    voiceGuidePostCount: g.postCount ?? 0,
    voiceGuideUpdatedAt: g.updatedAt ?? null,
  }
  await db()
    .insert(schema.businessProfile)
    .values({ companyId, ...values })
    .onConflictDoUpdate({ target: schema.businessProfile.companyId, set: values })
}
