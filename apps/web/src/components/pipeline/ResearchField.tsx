'use client'

import { Textarea } from '@/components/ui'
import { contentHeadingClass } from './ReelFields'

/** Pesquisa do card: fatos, fontes e o ângulo, escritos pelo assistente (MCP) ou pela pessoa. */
export function ResearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <section className="flex flex-col gap-2">
      <label htmlFor="card-research" className={contentHeadingClass}>
        Pesquisa
      </label>
      <Textarea
        id="card-research"
        placeholder="Fatos, fontes, o que todo mundo está dizendo e o ângulo deste conteúdo."
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        className="field-sizing-content"
      />
    </section>
  )
}
