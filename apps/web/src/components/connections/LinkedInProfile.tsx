"use client";

import { BadgeCheck, ExternalLink, MapPin } from "lucide-react";
import { useState } from "react";
import { Avatar, Metric } from "@/components/ui";
import { avatarUrl } from "@/lib/avatar";
import type { AccountListItem } from "@/lib/queries/connections";
import { profileUrl } from "@/lib/platform";
import { Bio } from "./Bio";

/** As experiências abertas por padrão: as 3 mais recentes (o actor devolve da mais nova para a mais antiga). */
export const OPEN_EXPERIENCES = 3;

export type LinkedInExperience = {
  position: string | null;
  companyName: string | null;
  duration: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
};

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** Data como o normalizador guarda (texto: "jan 2023", "Present") ou como o actor manda (`{ text }`). */
const dateText = (v: unknown): string | null =>
  v && typeof v === "object" ? text((v as { text?: unknown }).text) : text(v);

const MONTHS = [
  "jan",
  "fev",
  "feb",
  "mar",
  "abr",
  "apr",
  "mai",
  "may",
  "jun",
  "jul",
  "ago",
  "aug",
  "set",
  "sep",
  "out",
  "oct",
  "nov",
  "dez",
  "dec",
];
const MONTH_NUMBER: Record<string, number> = {
  jan: 1,
  fev: 2,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  mai: 5,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  set: 9,
  sep: 9,
  out: 10,
  oct: 10,
  nov: 11,
  dez: 12,
  dec: 12,
};

/** Cargo atual: sem data final ou "Present"/"Atual". */
const isCurrent = (e: LinkedInExperience) =>
  !e.endDate || /^(present|atual|presente|current)$/i.test(e.endDate);

/** Ano*12 + mês do início ("jan 2023" → 24277); nulo se não houver ano. */
function startKey(e: LinkedInExperience): number | null {
  const year = /\b(19|20)\d{2}\b/.exec(e.startDate ?? "")?.[0];
  if (!year) return null;
  const word = (e.startDate ?? "").toLowerCase().match(/[a-zç]{3}/)?.[0];
  const month = word && MONTHS.includes(word) ? MONTH_NUMBER[word]! : 1;
  return Number(year) * 12 + month;
}

/** As mais recentes primeiro: cargos atuais, depois início mais novo; sem data, mantém a ordem guardada. */
export function sortExperiences(
  items: LinkedInExperience[],
): LinkedInExperience[] {
  return items
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const cur = Number(isCurrent(b.e)) - Number(isCurrent(a.e));
      if (cur !== 0) return cur;
      const ka = startKey(a.e);
      const kb = startKey(b.e);
      if (ka !== null && kb !== null && ka !== kb) return kb - ka;
      return a.i - b.i;
    })
    .map(({ e }) => e);
}

/** `account.platform_data` é jsonb livre: lê só o que a tela usa, sem confiar no formato. */
export function readExperiences(platformData: unknown): LinkedInExperience[] {
  if (!platformData || typeof platformData !== "object") return [];
  const raw = (platformData as { experience?: unknown }).experience;
  if (!Array.isArray(raw)) return [];
  return sortExperiences(
    raw
      .filter(
        (e): e is Record<string, unknown> =>
          Boolean(e) && typeof e === "object",
      )
      .map((e) => ({
        position: text(e.position),
        companyName: text(e.companyName),
        duration: text(e.duration),
        startDate: dateText(e.startDate),
        endDate: dateText(e.endDate),
        description: text(e.description),
      }))
      .filter((e) => e.position || e.companyName),
  );
}

function readLocation(platformData: unknown): string | null {
  if (!platformData || typeof platformData !== "object") return null;
  return text((platformData as { location?: unknown }).location);
}

function ExperienceItem({ e }: { e: LinkedInExperience }) {
  const title = [e.position, e.companyName].filter(Boolean).join(" · ");
  const period = [
    [e.startDate, e.endDate].filter(Boolean).join(" – "),
    e.duration,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-body font-medium text-text-primary">{title}</span>
      {period && (
        <span className="text-caption text-text-tertiary">{period}</span>
      )}
      {e.description && (
        <p className="line-clamp-3 whitespace-pre-line text-caption text-text-secondary">
          {e.description}
        </p>
      )}
    </li>
  );
}

function Experiences({ items }: { items: LinkedInExperience[] }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const hidden = items.length - OPEN_EXPERIENCES;
  const shown = open || hidden <= 0 ? items : items.slice(0, OPEN_EXPERIENCES);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-caption font-medium text-text-tertiary">
        Experiência
      </h3>
      <ul aria-label="Experiência" className="flex flex-col gap-3">
        {shown.map((e, i) => (
          <ExperienceItem key={i} e={e} />
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="cursor-pointer self-start rounded-xs text-caption font-medium text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          {open ? "ver menos" : `ver mais ${hidden}`}
        </button>
      )}
    </div>
  );
}

/**
 * Perfil do LinkedIn: foto, nome, headline (`category`), seguidores, "sobre" (`bio`) e as
 * experiências de `platform_data`. `compact` (cartão do hover) deixa as experiências de fora.
 */
export function LinkedInProfile({
  account,
  compact = false,
}: {
  account: AccountListItem;
  compact?: boolean;
}) {
  const name = account.display_name ?? account.handle;
  const location = readLocation(account.platform_data);
  const experiences = compact ? [] : readExperiences(account.platform_data);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-4">
        <Avatar name={name} src={avatarUrl(account.avatar_path)} size={64} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-section font-medium text-text-primary">
              {name}
            </span>
            {account.is_verified && (
              <span
                role="img"
                aria-label="Conta verificada"
                className="inline-flex text-brand-blue"
              >
                <BadgeCheck className="size-4.5" aria-hidden />
              </span>
            )}
          </div>
          {account.category && (
            <p className="text-body text-text-primary">{account.category}</p>
          )}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-text-secondary">
            {account.followers === null ? (
              <span className="text-text-tertiary">
                Aguardando a primeira coleta
              </span>
            ) : (
              <span>
                <Metric
                  value={account.followers}
                  metric="views"
                  className="font-medium text-text-primary"
                />{" "}
                {account.followers === 1 ? "seguidor" : "seguidores"}
              </span>
            )}
            {location && (
              <span className="inline-flex items-center gap-1">
                <MapPin aria-hidden className="size-3.5" />
                {location}
              </span>
            )}
          </p>
          <a
            href={profileUrl(account)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 self-start rounded-xs text-caption font-medium text-text-secondary outline-none hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Abrir no LinkedIn
            <ExternalLink aria-hidden className="size-3" />
          </a>
        </div>
      </div>
      {account.bio && (
        <div className="flex flex-col gap-2">
          {!compact && (
            <h3 className="text-caption font-medium text-text-tertiary">
              Sobre
            </h3>
          )}
          <Bio text={account.bio} collapsible mentions={false} />
        </div>
      )}
      <Experiences items={experiences} />
    </div>
  );
}
