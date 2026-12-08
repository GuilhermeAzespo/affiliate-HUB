import { formatBrl, PLATFORM_NAMES, type Platform } from '@ahub/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Activity,
  ArrowRight,
  BellRing,
  Boxes,
  Clock3,
  Coins,
  MousePointerClick,
  RefreshCw,
  Send,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Card, type CardAccent } from '../components/ui/Card.js';
import { useToast } from '../components/ui/Toast.js';
import { api, ApiError } from '../lib/api.js';
import { CHART } from '../lib/chartTheme.js';

function greeting(hour: number): string {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function displayName(email: string | undefined): string {
  const local = (email ?? '').split('@')[0] ?? '';
  const first = local.split(/[._-]+/)[0] ?? '';
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : 'afiliado';
}

export function DashboardPage() {
  const [days, setDays] = useState<7 | 30>(30);
  const { notify } = useToast();

  const { data: me } = useQuery({ queryKey: ['auth-me'], queryFn: api.auth.me, staleTime: 60_000 });

  const {
    data: analytics,
    isLoading,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['analytics', days],
    queryFn: () => api.analytics.get(days),
  });

  const { data: stats } = useQuery({
    queryKey: ['stats'],
    queryFn: api.stats.get,
  });

  const { data: commissions = [] } = useQuery({
    queryKey: ['commissions'],
    queryFn: api.commissions.list,
  });

  const syncMutation = useMutation({
    mutationFn: api.commissions.sync,
    onSuccess: () => notify('Sincronização de comissões enfileirada!', 'success'),
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao sincronizar comissões', 'error'),
  });

  const dailyData = (analytics?.dailySeries ?? []).map((row) => ({
    ...row,
    label: row.date.slice(5).split('-').reverse().join('/'),
  }));

  const platformData = (analytics?.byPlatform ?? []).map((p) => ({
    name: PLATFORM_NAMES[p.platform as Platform] ?? p.platform,
    cliques: p.clicks,
    envios: p.dispatches,
    comissoes: p.commissions,
  }));

  const channelData = (analytics?.byChannel ?? []).map((c) => ({
    name: c.name.length > 16 ? `${c.name.slice(0, 16)}…` : c.name,
    cliques: c.clicks,
    envios: c.dispatches,
    comissoes: c.commissions,
  }));

  const kpis = analytics?.kpis;
  const totalDispatches = kpis?.totalDispatches ?? 0;
  const totalClicks = kpis?.totalClicks ?? 0;
  const ctr = totalDispatches > 0 ? totalClicks / totalDispatches : 0;
  const queued = stats?.queuedDispatches ?? 0;
  const pendingOffers = stats?.offersByStatus?.pending ?? 0;
  const activeWatchlist = kpis?.activeWatchlist ?? 0;

  const now = new Date();
  const dateLabel = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const updatedLabel = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : '—';

  const topPlatform = [...platformData].sort((a, b) => b.envios - a.envios)[0];
  const topChannel = [...channelData].sort((a, b) => b.cliques - a.cliques)[0];

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="theme-dark relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-brand-800 p-6 text-white shadow-[0_20px_50px_-20px_rgb(8_17_39/0.7)] sm:p-8">
        <div className="bg-dots pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/30 blur-3xl" />

        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-bold capitalize">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {dateLabel}
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
              {greeting(now.getHours())},{' '}
              <span className="text-brand-gradient">
                {displayName(me?.user.email)}
              </span>
              .
            </h1>
            <p className="mt-2 max-w-xl text-sm text-zinc-200 sm:text-base">
              {isLoading
                ? 'Carregando suas métricas...'
                : `${kpis?.sentToday ?? 0} ofertas enviadas hoje · ${totalClicks} cliques e ${formatBrl(
                    kpis?.totalCommissions ?? 0,
                  )} em comissões nos últimos ${days} dias.`}
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              <HeroChip to="/workspaces" icon={Clock3} label="Fila de envio" value={queued} tone="blue" />
              <HeroChip
                to="/workspaces"
                icon={Boxes}
                label="Ofertas pendentes"
                value={pendingOffers}
                tone={pendingOffers > 0 ? 'amber' : 'blue'}
              />
              <HeroChip to="/workspaces" icon={BellRing} label="Watchlist" value={activeWatchlist} tone="green" />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur">
            <RingGauge value={ctr} />
            <div className="space-y-2 text-sm font-semibold">
              <LegendDot className="bg-brand-400" label={`${totalDispatches} envios (${days}d)`} />
              <LegendDot className="bg-teal-300" label={`${totalClicks} cliques (${days}d)`} />
              <LegendDot className="bg-emerald-400" label={`${formatBrl(kpis?.totalCommissions ?? 0)}`} />
            </div>
          </div>
        </div>
      </section>

      {/* Resumo */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="text-xl font-extrabold tracking-tight">Resumo</h2>
            <span className="text-sm text-zinc-500">últimos {days} dias</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-400 shadow-card sm:inline-flex">
              <RefreshCw className="h-3 w-3" />
              Atualizado às {updatedLabel}
            </span>
            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-card">
              {([7, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={clsx(
                    'rounded-lg px-3 py-1.5 text-xs font-bold transition-all',
                    days === d
                      ? 'bg-gradient-to-br from-brand-600 to-brand-700 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {d} dias
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate()}
            >
              <RefreshCw className={clsx('h-3.5 w-3.5', syncMutation.isPending && 'animate-spin')} />
              <span>Sincronizar Comissões</span>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            accent="violet"
            icon={Send}
            title="Enviadas hoje"
            status={{ tone: 'violet', label: 'Hoje' }}
            value={isLoading ? '—' : String(kpis?.sentToday ?? 0)}
            unit="envios"
            lines={[
              { tone: 'violet', text: `${totalDispatches} envios nos últimos ${days} dias` },
              { tone: 'blue', text: `${queued} na fila aguardando disparo` },
            ]}
            to="/workspaces"
          />
          <StatCard
            accent="blue"
            icon={MousePointerClick}
            title="Cliques rastreados"
            status={{ tone: 'blue', label: `${days}d` }}
            value={isLoading ? '—' : String(totalClicks)}
            unit="cliques"
            lines={[
              { tone: 'blue', text: `CTR de ${(ctr * 100).toFixed(1)}% por envio` },
              topChannel
                ? { tone: 'green', text: `Melhor canal: ${topChannel.name}` }
                : { tone: 'neutral', text: 'Encurtador próprio /r/:code' },
            ]}
          />
          <StatCard
            accent="green"
            icon={Coins}
            title="Comissões"
            status={{ tone: 'green', label: 'Importadas' }}
            value={isLoading ? '—' : formatBrl(kpis?.totalCommissions ?? 0)}
            lines={[
              { tone: 'green', text: `${commissions.length} registros importados` },
              { tone: 'neutral', text: 'Shopee + AWIN' },
            ]}
          />
          <StatCard
            accent={pendingOffers > 0 ? 'amber' : 'green'}
            icon={BellRing}
            title="Watchlist & ofertas"
            status={
              pendingOffers > 0
                ? { tone: 'amber', label: 'Atenção' }
                : { tone: 'green', label: 'Em ordem' }
            }
            value={isLoading ? '—' : String(activeWatchlist)}
            unit="itens ativos"
            lines={[
              {
                tone: pendingOffers > 0 ? 'amber' : 'green',
                text: `${pendingOffers} ofertas pendentes de revisão`,
              },
              topPlatform
                ? { tone: 'violet', text: `Loja destaque: ${topPlatform.name}` }
                : { tone: 'neutral', text: 'Sem envios no período' },
            ]}
            to="/workspaces"
          />
        </div>
      </section>

      {/* Evolução Diária */}
      <Card>
        <SectionTitle icon={TrendingUp} title={`Evolução diária — envios e cliques (${days} dias)`} />
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
              <XAxis dataKey="label" stroke={CHART.axis} fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke={CHART.axis} fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={CHART.tooltip} />
              <Legend iconType="circle" />
              <Line
                type="monotone"
                dataKey="dispatches"
                name="Envios"
                stroke={CHART.primary}
                strokeWidth={2.5}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="clicks"
                name="Cliques"
                stroke={CHART.secondary}
                strokeWidth={2.5}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Por Plataforma e Por Canal */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle icon={Activity} title={`Desempenho por loja (${days}d)`} />
          {platformData.length === 0 ? (
            <EmptyChart>Sem dados no período selecionado.</EmptyChart>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={platformData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="name" stroke={CHART.axis} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke={CHART.axis} fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={CHART.tooltip} cursor={{ fill: CHART.cursor }} />
                  <Legend iconType="circle" />
                  <Bar dataKey="envios" name="Envios" fill={CHART.primary} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="cliques" name="Cliques" fill={CHART.secondary} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle icon={Send} title={`Desempenho por canal (${days}d)`} />
          {channelData.length === 0 ? (
            <EmptyChart>Nenhum canal teve envios no período.</EmptyChart>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={channelData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="name" stroke={CHART.axis} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke={CHART.axis} fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={CHART.tooltip} cursor={{ fill: CHART.cursor }} />
                  <Legend iconType="circle" />
                  <Bar dataKey="envios" name="Envios" fill={CHART.green} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="cliques" name="Cliques" fill={CHART.amber} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Top Produtos e Últimas Comissões */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle icon={TrendingUp} title={`Top produtos (${days}d)`} />
          {(analytics?.topProducts ?? []).length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhum produto enviado no período.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-zinc-500">
                  <tr className="border-b border-zinc-800">
                    <th className="pb-2.5 font-bold">Produto</th>
                    <th className="pb-2.5 font-bold">Loja</th>
                    <th className="pb-2.5 text-right font-bold">Envios</th>
                    <th className="pb-2.5 text-right font-bold">Cliques</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {(analytics?.topProducts ?? []).map((p) => (
                    <tr key={p.productId} className="transition-colors hover:bg-zinc-950">
                      <td className="py-2.5 pr-3">
                        <Link
                          to={`/products/${p.productId}`}
                          className="line-clamp-1 font-semibold text-zinc-200 hover:text-brand-300"
                        >
                          {p.title}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone="violet">
                          {PLATFORM_NAMES[p.platform as Platform] ?? p.platform}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right font-mono">{p.dispatches}</td>
                      <td className="py-2.5 text-right font-mono text-sky-400">{p.clicks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle icon={Coins} title="Últimas comissões importadas" />
          {commissions.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhuma comissão importada ainda. Configure Shopee/AWIN e clique em Sincronizar.
            </p>
          ) : (
            <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
              {commissions.slice(0, 15).map((cm) => (
                <div
                  key={cm.id}
                  className="flex items-center gap-3 rounded-xl px-2 py-2.5 text-xs transition-colors hover:bg-zinc-950"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                    <Coins className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-zinc-200">
                        {PLATFORM_NAMES[cm.platform] ?? cm.platform}
                      </span>
                      <Badge tone="neutral">{cm.status}</Badge>
                      {cm.subId && <span className="text-zinc-500">sub: {cm.subId}</span>}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {new Date(cm.orderedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold text-emerald-400">
                    {formatBrl(cm.amount)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

type Tone = 'neutral' | 'violet' | 'green' | 'red' | 'amber' | 'blue';

const toneIconTile: Record<CardAccent, string> = {
  violet: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
  blue: 'bg-sky-500/10 text-sky-400 ring-sky-500/20',
  green: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/20',
  amber: 'bg-amber-500/10 text-amber-400 ring-amber-500/20',
  red: 'bg-rose-500/10 text-rose-400 ring-rose-500/20',
};

const toneDot: Record<Tone, string> = {
  neutral: 'bg-zinc-600',
  violet: 'bg-brand-500',
  blue: 'bg-sky-500',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-rose-500',
};

function StatCard({
  accent,
  icon: Icon,
  title,
  status,
  value,
  unit,
  lines,
  to,
}: {
  accent: CardAccent;
  icon: LucideIcon;
  title: string;
  status: { tone: Tone; label: string };
  value: string;
  unit?: string;
  lines: { tone: Tone; text: string }[];
  to?: string;
}) {
  return (
    <Card accent={accent} interactive className="flex flex-col">
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={clsx(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
              toneIconTile[accent],
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
          </span>
          <span className="text-sm font-bold leading-tight text-zinc-100">{title}</span>
        </div>
        <Badge tone={status.tone} dot>
          {status.label}
        </Badge>
      </div>

      <div className="relative mt-5 flex items-baseline gap-2">
        <span className="text-3xl font-extrabold tracking-tight text-zinc-100">{value}</span>
        {unit && <span className="text-sm text-zinc-500">{unit}</span>}
      </div>

      <ul className="relative mt-3 flex-1 space-y-1.5">
        {lines.map((line) => (
          <li key={line.text} className="flex items-start gap-2 text-[13px] text-zinc-400">
            <span className={clsx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', toneDot[line.tone])} />
            <span>{line.text}</span>
          </li>
        ))}
      </ul>

      {to && (
        <Link
          to={to}
          className="relative mt-4 inline-flex items-center gap-1 self-end text-xs font-bold text-brand-400 hover:text-brand-300"
        >
          Abrir <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </Card>
  );
}

function HeroChip({
  to,
  icon: Icon,
  label,
  value,
  tone,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
  value: number;
  tone: 'blue' | 'amber' | 'green';
}) {
  const pill = {
    blue: 'bg-brand-500',
    amber: 'bg-amber-500',
    green: 'bg-emerald-500',
  }[tone];
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1 pl-3 pr-1 text-xs font-bold transition hover:bg-white/[0.12]"
    >
      <Icon className="h-3.5 w-3.5 text-zinc-300" />
      {label}
      <span className={clsx('rounded-full px-2 py-0.5 text-[11px] text-white', pill)}>{value}</span>
    </Link>
  );
}

function RingGauge({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value));
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="url(#ring-grad)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
        <defs>
          <linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#34d678" />
            <stop offset="100%" stopColor="#1e9c8a" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-extrabold leading-none">{(pct * 100).toFixed(0)}%</span>
        <span className="mt-1 text-[10px] font-bold uppercase tracking-wider text-zinc-300">CTR</span>
      </div>
    </div>
  );
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={clsx('h-2.5 w-2.5 rounded-full', className)} />
      <span>{label}</span>
    </div>
  );
}

function SectionTitle({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <div className="mb-5 flex items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/10 text-brand-400">
        <Icon className="h-4 w-4" />
      </span>
      <h2 className="text-sm font-bold text-zinc-100">{title}</h2>
    </div>
  );
}

function EmptyChart({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-500">
      {children}
    </div>
  );
}
