import { eq } from "drizzle-orm";
import { createServiceDb, schema, type Sql } from "@repo/db";
import type { ResearchBusiness } from "./types.js";

/** Perfil de negócio da company para os prompts; `null` sem linha ou com tudo vazio. */
export async function loadResearchBusiness(sql: Sql, companyId: string): Promise<ResearchBusiness | null> {
  const [bp] = await createServiceDb(sql).select().from(schema.businessProfile).where(eq(schema.businessProfile.companyId, companyId));
  if (!bp) return null;
  const business: ResearchBusiness = {
    whatYouDo: bp.whatYouDo?.trim() || null,
    audience: bp.audience?.trim() || null,
    pains: bp.pains,
    desires: bp.desires,
    pillars: bp.pillars,
    goals: bp.goals,
    neverDo: bp.neverDo,
  };
  // Linha existente mas toda vazia = não informado.
  const filled =
    !!business.whatYouDo ||
    !!business.audience ||
    [business.pains, business.desires, business.pillars, business.goals, business.neverDo].some((l) => l.length > 0);
  return filled ? business : null;
}

const EMPTY = "Negócio da pessoa: (não informado)";

/** Bloco de texto do perfil de negócio para os prompts da pesquisa; só as linhas preenchidas. */
export function businessLines(b: ResearchBusiness | null): string {
  if (!b) return EMPTY;
  const rows: [string, string | null | string[]][] = [
    ["O que faz", b.whatYouDo],
    ["Público", b.audience],
    ["Dores", b.pains],
    ["Desejos", b.desires],
    ["Pilares", b.pillars],
    ["Objetivo", b.goals],
    ["Nunca fazer", b.neverDo],
  ];
  const lines = rows.flatMap(([label, v]) => {
    const text = Array.isArray(v) ? v.join("; ") : v?.trim();
    return text ? [`- ${label}: ${text}`] : [];
  });
  return lines.length ? ["Negócio da pessoa:", ...lines].join("\n") : EMPTY;
}

/** Bloco com o brief de desempenho de cada rede (o que funciona na conta); vazio quando não há. */
export function briefLines(briefs: { platform: string; body: string }[] | undefined): string {
  if (!briefs?.length) return "O que funciona na conta: (sem brief de desempenho)";
  return ["O que funciona na conta (brief de desempenho):", ...briefs.map((b) => `### ${b.platform}\n${b.body.trim()}`)].join("\n");
}

// E — comentários e carrossel
const AUDIENCE_LABEL: Record<string, string> = { question: "pergunta", request: "pedido", objection: "objeção", praise: "elogio" };

/** Bloco das perguntas abertas do público (comentários dos últimos 30 dias) para o plano e a avaliação. */
export function audienceLines(q: { text: string; kind: string; mentions: number }[] | undefined): string {
  if (!q?.length) return "Perguntas do seu público: (sem comentários lidos)";
  return [
    "Perguntas do seu público (comentários dos últimos 30 dias):",
    ...q.map((x) => `- [${AUDIENCE_LABEL[x.kind] ?? x.kind}] ${x.text} (${x.mentions} ${x.mentions === 1 ? "menção" : "menções"})`),
  ].join("\n");
}
