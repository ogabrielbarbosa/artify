'use client'

import { ArrowUpRight, Check, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui'
import { AssistantLogo } from './AssistantLogo'
import { useCopy } from './McpUrl'

type Step = { title: string; body: ReactNode; code?: { label: string; text: string } }

/** Bloco de código mono com botão de copiar (comando do terminal, JSON de configuração). */
function CodeBlock({ label, text }: { label: string; text: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="relative min-w-0 rounded-md border border-border bg-input">
      <pre className="overflow-x-auto p-3.5 pr-12 font-mono text-caption leading-5 text-text-primary">
        <code>{text}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        icon={copied ? Check : Copy}
        onClick={() => void copy(text)}
        className="absolute top-2 right-2"
      />
    </div>
  )
}

/** Passos numerados: trilho de 28 com o número em círculo e a linha até o próximo. */
function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => (
        <li key={s.title} className="flex gap-4">
          <div className="flex w-7 shrink-0 flex-col items-center">
            <span className="grid size-7 place-items-center rounded-full border border-border-strong bg-muted font-mono text-caption text-text-primary">
              {i + 1}
            </span>
            {i < steps.length - 1 && <span aria-hidden className="w-px flex-1 bg-border-strong" />}
          </div>
          <div className={i < steps.length - 1 ? 'flex min-w-0 flex-1 flex-col gap-2 pb-7' : 'flex min-w-0 flex-1 flex-col gap-2'}>
            <h3 className="pt-1 text-[15px] leading-5 font-medium text-text-primary">{s.title}</h3>
            <div className="text-body leading-[1.55] text-text-secondary">{s.body}</div>
            {s.code && <CodeBlock {...s.code} />}
          </div>
        </li>
      ))}
    </ol>
  )
}

const ASK = '“Gere 5 ideias de Reels a partir dos meus outliers no autor.ai”'

/** Link para a página de conectores do cliente (abre em outra aba). */
function SettingsLink({ href, client }: { href: string; client: string }) {
  return (
    <Button asChild variant="outline" size="sm" className="self-start">
      <a href={href} target="_blank" rel="noreferrer">
        Abrir os conectores do {client}
        <ArrowUpRight aria-hidden />
      </a>
    </Button>
  )
}

const CHATGPT_STEPS: Step[] = [
  {
    title: 'Ligue o Developer Mode e crie o conector',
    body: (
      <div className="flex flex-col gap-3">
        <p>
          Em Configurações → Apps e conectores → Avançado, ligue o Developer Mode. Volte em Apps e conectores, clique em
          Criar, dê o nome autor.ai, cole a URL do MCP e escolha OAuth.
        </p>
        <SettingsLink href="https://chatgpt.com/#settings/Connectors" client="ChatGPT" />
      </div>
    ),
  },
  { title: 'Autorize', body: 'O ChatGPT abre o autor.ai: entre com sua conta e clique em Permitir.' },
  { title: 'Peça', body: `Numa conversa, toque em + → autor.ai e peça: ${ASK}.` },
]

const CLAUDE_STEPS: Step[] = [
  {
    title: 'Adicione o conector',
    body: (
      <div className="flex flex-col gap-3">
        <p>Em Configurações → Conectores, clique em Adicionar conector personalizado, dê o nome autor.ai e cole a URL do MCP.</p>
        <SettingsLink href="https://claude.ai/settings/connectors" client="Claude" />
      </div>
    ),
  },
  { title: 'Autorize', body: 'Clique em Conectar: o Claude abre o autor.ai. Entre com sua conta e clique em Permitir.' },
  { title: 'Peça', body: `Numa conversa, ligue o autor.ai no menu de ferramentas e peça: ${ASK}.` },
]

function cursorSteps(target: string): Step[] {
  return [
    {
      title: 'Adicione o servidor',
      body: 'Em Cursor Settings → MCP, adicione um servidor, ou cole no ~/.cursor/mcp.json:',
      code: {
        label: 'Copiar a configuração do Cursor',
        text: JSON.stringify({ mcpServers: { 'autor-ai': { url: target } } }, null, 2),
      },
    },
    { title: 'Autorize', body: 'O Cursor abre o autor.ai: entre com sua conta e clique em Permitir.' },
    { title: 'Peça', body: `No chat do Cursor, peça: ${ASK}.` },
  ]
}

function claudeCodeSteps(target: string): Step[] {
  return [
    {
      title: 'Adicione o servidor',
      body: 'No terminal:',
      code: { label: 'Copiar o comando do Claude Code', text: `claude mcp add --transport http autor-ai ${target}` },
    },
    { title: 'Autorize', body: 'Dentro do Claude Code, rode /mcp, escolha autor-ai e entre com sua conta.' },
    { title: 'Peça', body: `Peça: ${ASK}.` },
  ]
}

const CLIENTS = ['ChatGPT', 'Claude', 'Cursor', 'Claude Code'] as const

/** Como conectar, por cliente: ChatGPT · Claude · Cursor · Claude Code, e a dica para as outras IAs. */
export function ClientTabs({ url }: { url: string }) {
  const target = url || '<URL do MCP>'
  return (
    <section aria-labelledby="como-conectar" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="como-conectar" className="font-display text-section font-medium text-text-primary">
          Como conectar
        </h2>
        <p className="text-sm text-text-secondary">Escolha onde você usa IA. Leva uns 2 minutos.</p>
      </div>
      <Tabs defaultValue="ChatGPT" className="flex flex-col gap-6">
        <TabsList aria-label="Assistente">
          {CLIENTS.map((c) => (
            <TabsTrigger key={c} value={c} className="flex items-center gap-2">
              <AssistantLogo name={c} size="sm" decorative />
              {c}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="ChatGPT" className="flex flex-col gap-6">
          <Alert
            tone="warning"
            title="No ChatGPT, exige Developer Mode"
            description="Disponível nos planos Plus, Pro, Team e Enterprise. Sem ele, o ChatGPT não aceita conectores MCP personalizados."
          />
          <Steps steps={CHATGPT_STEPS} />
        </TabsContent>
        <TabsContent value="Claude">
          <Steps steps={CLAUDE_STEPS} />
        </TabsContent>
        <TabsContent value="Cursor">
          <Steps steps={cursorSteps(target)} />
        </TabsContent>
        <TabsContent value="Claude Code">
          <Steps steps={claudeCodeSteps(target)} />
        </TabsContent>
      </Tabs>
      <p className="border-t border-border pt-4 text-sm text-text-secondary">
        Outra IA? Procure por <span className="text-text-primary">conector MCP personalizado</span> (ou servidor MCP
        remoto), cole a URL do MCP e entre com sua conta quando ela pedir.
      </p>
    </section>
  )
}
