import type { ResearchBusiness } from "./types.js";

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
