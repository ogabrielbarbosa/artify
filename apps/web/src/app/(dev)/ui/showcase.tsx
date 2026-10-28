'use client'

import { AssistantDialog } from '@/components/connect/AssistantDialog'
import { PROMOS, SpotlightCard } from '@/components/shell/SidebarSpotlight'

import {
  ArrowDownUp,
  Calendar,
  Copy,
  Download,
  Ellipsis,
  Eye,
  Globe,
  Lightbulb,
  Pencil,
  Plus,
  Rocket,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  FilterChip,
  FormatBadge,
  Input,
  Metric,
  MetricCard,
  Modal,
  ModalClose,
  OriginBadge,
  OutlierBadge,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  SourceBadge,
  Stepper,
  Switch,
  TBody,
  TCell,
  TH,
  THead,
  TRow,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tag,
  Textarea,
  ToastProvider,
  Tooltip,
  ViewToggle,
  useToast,
  type ViewMode,
} from '@/components/ui'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-h2 font-medium">{title}</h2>
      <div className="flex flex-col gap-6 rounded-lg border border-border bg-surface p-4 md:p-6">{children}</div>
    </section>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <span className="font-mono text-overline text-text-tertiary uppercase">{label}</span>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  )
}

function ToastDemo() {
  const { toast } = useToast()
  return (
    <>
      <Button variant="secondary" onClick={() => toast({ title: 'Card criado', description: 'Está em Ideia.' })}>
        Toast de sucesso
      </Button>
      <Button
        variant="secondary"
        onClick={() => toast({ title: 'Não deu certo', description: 'Tente de novo.', tone: 'error' })}
      >
        Toast de erro
      </Button>
    </>
  )
}

export function Showcase() {
  const [period, setPeriod] = useState<'7' | '30' | '90' | 'custom'>('30')
  const [view, setView] = useState<ViewMode>('grid')
  const [checked, setChecked] = useState(true)
  const [active, setActive] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [sort, setSort] = useState('recent')
  const [assistantOpen, setAssistantOpen] = useState(false)

  return (
    <ToastProvider>
      <main className="mx-auto flex max-w-300 flex-col gap-10 px-4 py-10 md:px-8">
        <header className="flex flex-col gap-2">
          <h1 className="font-display text-h1 font-medium">DS / Components</h1>
          <p className="text-body text-text-secondary">Vitrine das primitivas (só em desenvolvimento).</p>
        </header>

        <Section title="Botões">
          <Group label="Variantes · md">
            <Button icon={Plus}>Novo servidor</Button>
            <Button variant="secondary" icon={Copy}>
              Copiar prompt
            </Button>
            <Button variant="outline" icon={Download}>
              Exportar
            </Button>
            <Button variant="ghost" icon={X}>
              Cancelar
            </Button>
            <Button variant="destructive" icon={Trash2}>
              Excluir
            </Button>
            <Button size="sm" icon={Rocket}>
              Deploy
            </Button>
            <Button variant="outline" size="icon" aria-label="Mais ações">
              <Ellipsis />
            </Button>
            <Button variant="outline" size="icon-sm" aria-label="Fechar">
              <X />
            </Button>
          </Group>
          <Group label="Estados derivados">
            <Button loading>Salvando</Button>
            <Button disabled>Desabilitado</Button>
            <Button variant="outline" size="sm" loading>
              Reanalisar
            </Button>
          </Group>
        </Section>

        <Section title="Badges & status">
          <Group label="Tons">
            <Badge>Rascunho</Badge>
            <Badge tone="success">Ativo</Badge>
            <Badge tone="warning">Pendente</Badge>
            <Badge tone="error">Falhou</Badge>
            <Badge tone="info">Em andamento</Badge>
            <Badge tone="brand">Novo</Badge>
            <Tag>Contradição</Tag>
            <Badge tone="success" size="sm">
              Analisado
            </Badge>
          </Group>
        </Section>

        <Section title="Selos do produto">
          <Group label="Outlier · viral → abaixo">
            <OutlierBadge tier="viral" score={5.2} />
            <OutlierBadge tier="hit" score={2.8} />
            <OutlierBadge tier="above_average" score={1.4} />
            <OutlierBadge tier="average" score={1} />
            <OutlierBadge tier="below_average" score={0.4} />
            <OutlierBadge tier={null} score={null} />
            <OutlierBadge tier="viral" score={5.2} size="sm" />
          </Group>
          <Group label="Outlier grande">
            <OutlierBadge tier="viral" score={5.2} size="lg" />
          </Group>
          <Group label="Origem do roteiro">
            <OriginBadge origin="web" originDetail={null} />
            <OriginBadge origin="mcp" originDetail="ChatGPT" />
            <OriginBadge origin="mcp" originDetail="Claude" />
            <OriginBadge origin="automation" originDetail={null} />
            <OriginBadge origin="api" originDetail={null} />
          </Group>
          <Group label="Formato">
            <FormatBadge format="reel" />
            <FormatBadge format="carousel" />
            <FormatBadge format="image" />
          </Group>
          <Group label="Fonte da ideia">
            <SourceBadge sourceType="rival" label="Inspiração · @fulano" />
            <SourceBadge sourceType="reddit" label="Reddit · r/desabafos" />
            <SourceBadge sourceType="own" label="Meu post · Hit 2,6×" />
            <SourceBadge sourceType="free" label="Ideia própria" />
            <SourceBadge sourceType="reference" label="Inspiração · @perfil" />
          </Group>
          <Group label="Métrica (nulo = —)">
            <span className="inline-flex items-center gap-1 text-caption text-text-secondary-fg">
              <Eye className="size-3.25 text-text-secondary" /> <Metric value={312500} metric="views" />
            </span>
            <span className="text-caption text-text-secondary-fg">
              Curtidas: <Metric value={null} metric="likes" />
            </span>
            <span className="text-caption text-text-secondary-fg">
              Shares: <Metric value={null} metric="shares" />
            </span>
          </Group>
        </Section>

        <Section title="Formulários">
          <div className="grid gap-6 md:grid-cols-3">
            <Input label="Nome do servidor" placeholder="meu-servidor" helper="Letras minúsculas e hífens." />
            <Input label="Nome do servidor" defaultValue="api-producao" helper="Foco: borda ring + glow." autoFocus />
            <Input label="Nome do servidor" defaultValue="API Produção" error="Use só letras minúsculas e hífens." />
            <Input label="Desabilitado" placeholder="Indisponível" disabled helper="Não editável." />
            <Input label="@ do Instagram" prefix="@" placeholder="clinicasorriso" />
            <Input label="Senha" type="password" defaultValue="segredo-local" />
            <Select label="Região" icon={Globe} defaultValue="sa">
              <option value="sa">São Paulo (sa-east-1)</option>
              <option value="us">Virgínia (us-east-1)</option>
            </Select>
            <SearchInput label="Busca" placeholder="Buscar posts" />
            <Textarea label="Descrição" placeholder="Conte sobre o seu nicho" helper="Opcional." />
          </div>
          <Group label="Seleção">
            <Checkbox label="Marcado" checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
            <Checkbox label="Desmarcado" />
            <Checkbox label="Indeterminado" checked="indeterminate" />
            <Switch label={active ? 'Ativo' : 'Pausado'} checked={active} onCheckedChange={setActive} />
            <Switch label="Desligado" />
          </Group>
        </Section>

        <Section title="Filtros & controles">
          <Group label="Segmented">
            <Segmented
              label="Período"
              value={period}
              onValueChange={setPeriod}
              options={[
                { value: '7', label: '7 dias' },
                { value: '30', label: '30 dias' },
                { value: '90', label: '90 dias' },
                { value: 'custom', label: 'Personalizado', icon: Calendar },
              ]}
            />
          </Group>
          <Group label="View toggle">
            <ViewToggle value={view} onValueChange={setView} />
          </Group>
          <Group label="Filter chip">
            <FilterChip label="Formato" />
            <FilterChip label="Contas" value="Todas · 4" active icon={Users} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <FilterChip label="Ordenar" icon={ArrowDownUp} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Ordenar por</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                  <DropdownMenuRadioItem value="recent">Mais recentes</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="outlier">Maior outlier</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="views">Mais views</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Popover>
              <PopoverTrigger asChild>
                <FilterChip label="Fonte da ideia" icon={Lightbulb} />
              </PopoverTrigger>
              <PopoverContent className="flex w-60 flex-col gap-2">
                <Checkbox label="Inspiração" defaultChecked />
                <Checkbox label="Reddit" />
              </PopoverContent>
            </Popover>
          </Group>
          <Group label="Stepper">
            <Stepper steps={['Sua conta', 'Inspiração', 'Subreddits']} current={2} />
          </Group>
        </Section>

        <Section title="Navegação">
          <Tabs defaultValue="mine">
            <TabsList>
              <TabsTrigger value="mine">Meus posts</TabsTrigger>
              <TabsTrigger value="rivals">Perfis de inspiração</TabsTrigger>
              <TabsTrigger value="reddit">Reddit</TabsTrigger>
              <TabsTrigger value="settings">Configurações</TabsTrigger>
            </TabsList>
            <TabsContent value="mine" className="pt-4 text-body text-text-secondary">
              Conteúdo de Meus posts
            </TabsContent>
            <TabsContent value="rivals" className="pt-4 text-body text-text-secondary">
              Conteúdo de Perfis de inspiração
            </TabsContent>
          </Tabs>
          <Group label="Avatar">
            <Avatar name="Gabriel Barbosa" size={24} />
            <Avatar name="Gabriel Barbosa" size={28} />
            <Avatar name="Gabriel Barbosa" />
            <Avatar name="@clinica.sorriso" size={40} />
            <Avatar name="Gabriel Barbosa" size={48} src="https://invalid.localhost/expirou.jpg" />
          </Group>
        </Section>

        <Section title="Dados">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Seguidores" value={12384} delta={3.2} hint="vs. 30 dias anteriores" icon={Users} />
            <MetricCard label="Views no período" value={412000} delta={18.6} hint="vs. 30 dias anteriores" icon={Eye} />
            <MetricCard label="Comentários" value={1932} delta={-4.3} hint="vs. 30 dias anteriores" />
            <MetricCard label="Curtidas" value={null} nullHint="Curtidas ocultas pela conta" />
          </div>
          <Card className="max-w-120">
            <CardHeader title="Hook" description="Primeiros 3 segundos" action={<Button variant="ghost" size="sm" icon={Pencil}>Editar</Button>} />
            <CardContent>
              <p className="text-body text-text-secondary">Você está escovando os dentes errado há anos.</p>
            </CardContent>
            <CardFooter>
              <Button variant="ghost">Cancelar</Button>
              <Button>Salvar</Button>
            </CardFooter>
          </Card>
          <Table>
            <THead>
              <TRow>
                <TH>Post</TH>
                <TH>Desempenho</TH>
                <TH numeric>Views</TH>
                <TH numeric>Curtidas</TH>
              </TRow>
            </THead>
            <TBody>
              <TRow>
                <TCell>Clareamento caseiro funciona?</TCell>
                <TCell>
                  <OutlierBadge tier="viral" score={5.2} size="sm" />
                </TCell>
                <TCell numeric>
                  <Metric value={312500} metric="views" />
                </TCell>
                <TCell numeric>
                  <Metric value={18400} metric="likes" />
                </TCell>
              </TRow>
              <TRow selected>
                <TCell>3 sinais de que você precisa de canal</TCell>
                <TCell>
                  <OutlierBadge tier={null} score={null} size="sm" />
                </TCell>
                <TCell numeric>
                  <Metric value={9420} metric="views" />
                </TCell>
                <TCell numeric>
                  <Metric value={null} metric="likes" />
                </TCell>
              </TRow>
            </TBody>
          </Table>
        </Section>

        <Section title="Feedback">
          <div className="grid gap-4 md:grid-cols-2">
            <Alert tone="info" title="Coleta em andamento" description="Os posts aparecem conforme chegam." />
            <Alert tone="success" title="Conta conectada" description="Primeira coleta concluída." />
            <Alert
              tone="warning"
              title="Este card foi alterado por ChatGPT há 2 min"
              action={<Button variant="outline" size="sm">Recarregar</Button>}
            />
            <Alert tone="error" title="Conta não encontrada" description="Confira o @ e tente de novo." />
          </div>
          <Group label="Progress">
            <div className="flex w-full max-w-md flex-col gap-4">
              <Progress label="Análise" showLabel value={32} max={50} valueText="64%" />
              <Progress label="Coleta inicial" variant="job" value={32} max={50} />
              <Progress label="Buscando posts" showLabel value={0} max={null} />
            </div>
          </Group>
          <Group label="Overlays">
            <Modal
              trigger={<Button variant="outline">Abrir modal</Button>}
              title="Conectar assistente"
              description="Cole a URL do MCP no seu ChatGPT ou Claude."
              footer={
                <>
                  <ModalClose asChild>
                    <Button variant="outline">Cancelar</Button>
                  </ModalClose>
                  <Button>Copiar URL</Button>
                </>
              }
            >
              <Input label="URL do MCP" readOnly defaultValue="https://mcp.exemplo.localhost/mcp" />
            </Modal>
            <Button variant="destructive" icon={Trash2} onClick={() => setConfirmOpen(true)}>
              Remover perfil
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title="Remover @dra.marinaodonto?"
              description="Os posts já coletados continuam na Biblioteca."
              confirmLabel="Remover"
              destructive
              onConfirm={() => setConfirmOpen(false)}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Mais ações">
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem icon={Pencil} shortcut="E">
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem icon={Copy}>Duplicar</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem icon={Trash2} destructive>
                  Apagar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip content="Dica em primary">
              <Button variant="ghost">Passe o mouse</Button>
            </Tooltip>
            <ToastDemo />
          </Group>
          <Group label="Skeleton">
            <div className="flex w-60 flex-col gap-2">
              <Skeleton className="h-40 w-full rounded-md" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </Group>
          <EmptyState
            icon={Lightbulb}
            title="Nenhum card ainda"
            description="Crie um card a partir de um post da Biblioteca ou peça ao seu assistente."
            action={
              <>
                <Button variant="secondary">Abrir Biblioteca</Button>
                <Button icon={Plus}>Novo card</Button>
              </>
            }
          />
        </Section>

        <Section title="Convites">
          <Group label="Barra lateral (240) · acima de Configurações">
            {Object.values(PROMOS).map((promo, i) => (
              <div key={promo.id} className="w-60 border-r border-border bg-bg-deep py-3">
                <SpotlightCard promo={promo} remaining={2 - i} onAction={() => setAssistantOpen(true)} onDismiss={() => {}} />
              </div>
            ))}
          </Group>
          <AssistantDialog open={assistantOpen} onOpenChange={setAssistantOpen} />
        </Section>
      </main>
    </ToastProvider>
  )
}
