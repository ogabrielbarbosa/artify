import { sql as dsql } from 'drizzle-orm'
import { z } from 'zod'
import { withUser } from '@repo/db'
import { linkAccountToCreator } from '../../actions/creators.js'
import type { ToolDef } from '../define.js'
import { fmtNumber, metricFields, metricWithReason, platformArg, toNumber } from '../format.js'
import { resolveAccountRef, resolveCreatorRef } from '../refs.js'

const NETWORK_PT = { instagram: 'Instagram', linkedin: 'LinkedIn' } as const
const KIND_PT = { own: 'própria', rival: 'perfil de inspiração' } as const

// ---------------------------------------------------------------------------
// list_creators
// ---------------------------------------------------------------------------

const ListCreatorsInput = z.object({
  kind: z.enum(['own', 'rival']).optional().describe('Só pessoas deste tipo: `own` (você) ou `rival` (perfil de inspiração).'),
})

const CreatorItem = z.object({
  id: z.string(),
  kind: z.enum(['own', 'rival']),
  display_name: z.string(),
  accounts: z.array(
    z.object({
      id: z.string(),
      platform: platformArg,
      handle: z.string(),
      ...metricFields(['followers'] as const),
    }),
  ),
})
const ListCreatorsOutput = z.object({ creators: z.array(CreatorItem) })

export const listCreatorsTool: ToolDef<typeof ListCreatorsInput, typeof ListCreatorsOutput> = {
  name: 'list_creators',
  title: 'Listar pessoas',
  description:
    'Use para ver as pessoas acompanhadas (você e os perfis de inspiração) com as contas de cada uma no Instagram e no ' +
    'LinkedIn e os seguidores. Uma pessoa pode ter uma conta por rede. Bom para achar o id/nome da pessoa antes ' +
    'de `add_account` com `creator` ou `link_account_to_creator`.',
  input: ListCreatorsInput,
  output: ListCreatorsOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const rows = await withUser(tc.deps.sql, ctx.userId, (tx) =>
      tx.execute<{
        creator_id: string
        kind: 'own' | 'rival'
        display_name: string
        account_id: string | null
        platform: z.infer<typeof platformArg> | null
        handle: string | null
        followers: number | null
      }>(dsql`
        select c.id as creator_id, c.kind, c.display_name, a.id as account_id, a.platform, a.handle,
          (select s.followers from public.account_snapshot s
           where s.account_id = a.id and s.company_id = a.company_id and s.followers is not null
           order by s.captured_at desc limit 1) as followers
        from public.creator c
        left join public.account a on a.creator_id = c.id and a.company_id = c.company_id
        where c.company_id = ${ctx.companyId}::uuid
          ${args.kind ? dsql`and c.kind = ${args.kind}::public.creator_kind` : dsql``}
        order by case c.kind when 'own' then 0 else 1 end, c.display_name, c.id, a.platform
      `),
    )
    const byId = new Map<string, z.infer<typeof CreatorItem>>()
    for (const r of rows) {
      const item = byId.get(r.creator_id) ?? { id: r.creator_id, kind: r.kind, display_name: r.display_name, accounts: [] }
      if (r.account_id && r.platform && r.handle) {
        item.accounts.push({
          id: r.account_id,
          platform: r.platform,
          handle: r.handle,
          ...metricWithReason('followers', toNumber(r.followers)),
        })
      }
      byId.set(r.creator_id, item)
    }
    const creators = [...byId.values()]
    const lines = [
      `${creators.length} pessoas.`,
      ...creators.map(
        (c) =>
          `- ${c.display_name} (${KIND_PT[c.kind]}, id ${c.id}): ` +
          (c.accounts.length
            ? c.accounts
                .map((a) => `${NETWORK_PT[a.platform]} @${a.handle} (${fmtNumber(a.followers)} seguidores)`)
                .join('; ')
            : 'sem contas'),
      ),
    ]
    return { summary: lines.join('\n'), data: { creators } }
  },
}

// ---------------------------------------------------------------------------
// link_account_to_creator
// ---------------------------------------------------------------------------

const LinkInput = z.object({
  account: z.string().min(1).describe('Conta: id, @ do Instagram ou link `/in/` do LinkedIn.'),
  creator: z.string().min(1).describe('Pessoa de destino: id ou nome (de `list_creators`).'),
})
const LinkOutput = z.object({
  account_id: z.string(),
  platform: platformArg,
  handle: z.string(),
  creator_id: z.string(),
  creator_name: z.string(),
})

export const linkAccountToCreatorTool: ToolDef<typeof LinkInput, typeof LinkOutput> = {
  name: 'link_account_to_creator',
  title: 'Ligar conta a uma pessoa',
  description:
    'Use para dizer que uma conta pertence a uma pessoa, por exemplo juntar o LinkedIn e o Instagram do mesmo ' +
    'perfil de inspiração. Move a conta para a pessoa (do mesmo tipo, própria ou perfil de inspiração); se a pessoa já tem conta nessa rede, ' +
    'responde `account_exists`. Um perfil de inspiração que fica sem contas some.',
  input: LinkInput,
  output: LinkOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const { acc, person } = await withUser(tc.deps.sql, ctx.userId, async (tx) => ({
      acc: await resolveAccountRef(tx, ctx, args.account),
      person: await resolveCreatorRef(tx, ctx, args.creator),
    }))
    const moved = await linkAccountToCreator(tc.deps, ctx, { accountId: acc.id, creatorId: person.id })
    return {
      summary: `Conta @${moved.handle} (${NETWORK_PT[moved.platform]}) agora é de ${person.displayName}.`,
      data: {
        account_id: moved.id,
        platform: moved.platform,
        handle: moved.handle,
        creator_id: person.id,
        creator_name: person.displayName,
      },
    }
  },
}
