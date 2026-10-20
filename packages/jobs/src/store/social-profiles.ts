import { and, eq, ne, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema, type Platform, type Sql } from '@repo/db'
import type { Profile } from '@repo/integrations'

const sp = schema.socialProfile

/**
 * Completa o catálogo global com o perfil coletado (spec "Quem escreve →
 * Worker"), numa transação com a conexão privilegiada. A linha final é a do
 * `(platform, external_id)`; sem ela, a atual da conta se ainda não tem outro
 * `external_id`; senão nasce uma nova (o @ foi reaproveitado por outra pessoa).
 * Outra linha com o mesmo @ é liberada com o handle sufixado (`<handle>#<id>`);
 * se não tinha `external_id`, era a mesma pessoa e as contas dela passam para
 * a final. Devolve o `social_profile_id` final da conta.
 */
export async function catalogProfile(
  sql: Sql,
  a: { accountId: string; platform: Platform; handle: string; profile: Profile; avatarPath: string | null; seenAt: Date },
): Promise<string | null> {
  const details = {
    displayName: a.profile.displayName,
    avatarPath: a.avatarPath,
    followers: a.profile.followers,
    lastSeenAt: a.seenAt,
  }
  const externalId = a.profile.externalId || null

  return createServiceDb(sql).transaction(async (tx) => {
    const [account] = await tx
      .select({ socialProfileId: schema.account.socialProfileId })
      .from(schema.account)
      .where(eq(schema.account.id, a.accountId))
    const currentId = account?.socialProfileId ?? null

    // Sem external_id: só atualiza a linha atual.
    if (!externalId) {
      if (currentId) await tx.update(sp).set(details).where(eq(sp.id, currentId))
      return currentId
    }

    // Trava a linha do external_id: refreshes da mesma pessoa ficam em fila.
    const [byExternal] = await tx
      .select({ id: sp.id })
      .from(sp)
      .where(and(eq(sp.platform, a.platform), eq(sp.externalId, externalId)))
      .for('update')
    let finalId = byExternal?.id ?? null
    if (!finalId && currentId) {
      const [current] = await tx
        .select({ id: sp.id, externalId: sp.externalId })
        .from(sp)
        .where(eq(sp.id, currentId))
        .for('update')
      if (current && (current.externalId === null || current.externalId === externalId)) finalId = current.id
    }

    // Libera o @ para a linha final.
    const holders = await tx
      .select({ id: sp.id, externalId: sp.externalId })
      .from(sp)
      .where(and(eq(sp.platform, a.platform), eq(sp.handle, a.handle), finalId ? ne(sp.id, finalId) : undefined))
      .for('update')
    for (const l of holders) {
      await tx
        .update(sp)
        .set({ handle: dsql`${sp.handle} || '#' || ${sp.id}::text` })
        .where(eq(sp.id, l.id))
    }

    if (finalId) {
      await tx
        .update(sp)
        .set({ handle: a.handle, externalId, ...details })
        .where(eq(sp.id, finalId))
    } else {
      const [inserted] = await tx
        .insert(sp)
        .values({ platform: a.platform, handle: a.handle, externalId, ...details })
        .returning({ id: sp.id })
      finalId = inserted!.id
    }

    // Linha sem external_id com o mesmo @ era a mesma pessoa: as contas dela vêm junto.
    for (const l of holders) {
      if (l.externalId === null) {
        await tx.update(schema.account).set({ socialProfileId: finalId }).where(eq(schema.account.socialProfileId, l.id))
      }
    }
    await tx.update(schema.account).set({ socialProfileId: finalId }).where(eq(schema.account.id, a.accountId))
    return finalId
  })
}
