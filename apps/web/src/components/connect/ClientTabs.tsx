'use client'

import { Check, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui'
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

const ASK = '“Gere 5 ideias de Reels a partir dos meus outliers”'

const CHATGPT_STEPS: Step[] = [
  { title: 'Ative o Developer Mode', body: 'Em Configurações → Apps e conectores → Avançado, ligue o Developer Mode.' },
  {
    title: 'Crie o conector',
    body: 'Em Apps e conectores, clique em Criar. Nome: autor.ai. Cole a URL do MCP e escolha OAuth.',
  },
  { title: 'Autorize o acesso', body: 'O ChatGPT abre o autor.ai. Entre com sua conta e clique em Permitir.' },
  { title: 'Use em qualquer conversa', body: `No chat, toque em + → autor.ai e peça: ${ASK}.` },
]

const CLAUDE_STEPS: Step[] = [
  {
    title: 'Adicione o conector',
    body: 'Em Configurações → Conectores, clique em Adicionar conector personalizado. Nome: autor.ai. Cole a URL do MCP.',
  },
  { title: 'Autorize o acesso', body: 'Clique em Conectar: o Claude abre o autor.ai. Entre com sua conta e clique em Permitir.' },
  {
    title: 'Use em qualquer conversa',
    body: `No chat, ligue o autor.ai no menu de ferramentas e peça: ${ASK}. Os prompts prontos aparecem no botão +.`,
  },
]

function devSteps(url: string): Step[] {
  const target = url || '<URL do MCP>'
  return [
    {
      title: 'Claude Code',
      body: 'No terminal, adicione o servidor. Depois, dentro do Claude Code, rode /mcp e entre com sua conta.',
      code: { label: 'Copiar o comando do Claude Code', text: `claude mcp add --transport http autor-ai ${target}` },
    },
    {
      title: 'Cursor',
      body: 'Em Cursor Settings → MCP, adicione um servidor (ou edite ~/.cursor/mcp.json). O Cursor abre o autor.ai para você entrar e clicar em Permitir.',
      code: {
        label: 'Copiar a configuração do Cursor',
        text: JSON.stringify({ mcpServers: { 'autor-ai': { url: target } } }, null, 2),
      },
    },
    { title: 'Use em qualquer conversa', body: `Peça ${ASK}. Os prompts prontos aparecem como comandos de barra (/).` },
  ]
}

/** Passo a passo por cliente: ChatGPT · Claude · Cursor / Claude Code. */
export function ClientTabs({ url }: { url: string }) {
  return (
    <section aria-labelledby="passo-a-passo" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="passo-a-passo" className="font-display text-section font-medium text-text-primary">
          Passo a passo
        </h2>
        <p className="text-sm text-text-secondary">Escolha onde você usa IA. Leva uns 2 minutos.</p>
      </div>
      <Tabs defaultValue="chatgpt" className="flex flex-col gap-6">
        <TabsList aria-label="Assistente">
          <TabsTrigger value="chatgpt">ChatGPT</TabsTrigger>
          <TabsTrigger value="claude">Claude</TabsTrigger>
          <TabsTrigger value="dev">Cursor / Claude Code</TabsTrigger>
        </TabsList>
        <TabsContent value="chatgpt" className="flex flex-col gap-6">
          <Alert
            tone="warning"
            title="No ChatGPT, exige Developer Mode"
            description="Disponível nos planos Plus, Pro, Team e Enterprise. Sem ele, o ChatGPT não aceita conectores MCP personalizados."
          />
          <Steps steps={CHATGPT_STEPS} />
        </TabsContent>
        <TabsContent value="claude">
          <Steps steps={CLAUDE_STEPS} />
        </TabsContent>
        <TabsContent value="dev">
          <Steps steps={devSteps(url)} />
        </TabsContent>
      </Tabs>
    </section>
  )
}
