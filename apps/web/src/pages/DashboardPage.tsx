import { formatBrl, PLATFORM_NAMES, type Platform } from '@ahub/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Activity,
  BellRing,
  Coins,
  MousePointerClick,
  RefreshCw,
  Send,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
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
import { Card } from '../components/ui/Card.js';
import { useToast } from '../components/ui/Toast.js';
import { api, ApiError } from '../lib/api.js';

export function DashboardPage() {
  const [days, setDays] = useState<7 | 30>(30);
  const { notify } = useToast();

  const { data: analytics, isLoading } = useQuery({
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard & Métricas</h1>
          <p className="text-sm text-zinc-400">
            Envios, cliques rastreados, comissões importadas e desempenho por loja e canal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
            <button
              type="button"
              onClick={() => setDays(7)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                days === 7 ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              7 dias
            </button>
            <button
              type="button"
              onClick={() => setDays(30)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                days === 30 ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              30 dias
            </button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Sincronizar Comissões</span>
          </Button>
          <Link
            to="/workspaces"
            className="rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-violet-500"
          >
            Workspaces
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Enviadas Hoje</span>
            <Send className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : analytics?.kpis.sentToday ?? 0}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {analytics?.kpis.totalDispatches ?? 0} nos últimos {days}d
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Cliques ({days}d)</span>
            <MousePointerClick className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : analytics?.kpis.totalClicks ?? 0}
          </div>
          <div className="mt-1 text-xs text-zinc-500">Encurtador próprio /r/:code</div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Comissões ({days}d)</span>
            <Coins className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-3xl font-bold text-emerald-400">
            {isLoading ? '—' : formatBrl(analytics?.kpis.totalCommissions ?? 0)}
          </div>
          <div className="mt-1 text-xs text-zinc-500">Shopee + AWIN importadas</div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Watchlist Ativa / Fila</span>
            <BellRing className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading
              ? '—'
              : `${analytics?.kpis.activeWatchlist ?? 0} / ${stats?.queuedDispatches ?? 0}`}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {stats?.offersByStatus?.pending ?? 0} ofertas pendentes
          </div>
        </Card>
      </div>

      {/* Evolução Diária */}
      <Card>
        <div className="mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-semibold">
            Evolução Diária — Envios e Cliques ({days} dias)
          </h2>
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis dataKey="label" stroke="#a1a1aa" fontSize={12} />
              <YAxis stroke="#a1a1aa" fontSize={12} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#18181b',
                  borderColor: '#3f3f46',
                  borderRadius: '0.5rem',
                }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="dispatches"
                name="Envios"
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="clicks"
                name="Cliques"
                stroke="#38bdf8"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Por Plataforma e Por Canal */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold">Desempenho por Loja ({days}d)</h2>
          </div>
          {platformData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
              Sem dados no período selecionado.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={platformData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="name" stroke="#a1a1aa" fontSize={12} />
                  <YAxis stroke="#a1a1aa" fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#3f3f46',
                      borderRadius: '0.5rem',
                    }}
                  />
                  <Legend />
                  <Bar dataKey="envios" name="Envios" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cliques" name="Cliques" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Send className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">Desempenho por Canal ({days}d)</h2>
          </div>
          {channelData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
              Nenhum canal teve envios no período.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={channelData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="name" stroke="#a1a1aa" fontSize={12} />
                  <YAxis stroke="#a1a1aa" fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#3f3f46',
                      borderRadius: '0.5rem',
                    }}
                  />
                  <Legend />
                  <Bar dataKey="envios" name="Envios" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cliques" name="Cliques" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Top Produtos e Últimas Comissões */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">Top Produtos ({days}d)</h2>
          {(analytics?.topProducts ?? []).length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhum produto enviado no período.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="pb-2">Produto</th>
                    <th className="pb-2">Loja</th>
                    <th className="pb-2 text-right">Envios</th>
                    <th className="pb-2 text-right">Cliques</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {(analytics?.topProducts ?? []).map((p) => (
                    <tr key={p.productId}>
                      <td className="py-2.5 pr-3">
                        <Link
                          to={`/products/${p.productId}`}
                          className="line-clamp-1 font-medium text-zinc-200 hover:text-violet-300"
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

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">Últimas Comissões Importadas</h2>
          {commissions.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhuma comissão importada ainda. Configure Shopee/AWIN e clique em Sincronizar.
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {commissions.slice(0, 15).map((cm) => (
                <div
                  key={cm.id}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge tone="violet">
                        {PLATFORM_NAMES[cm.platform] ?? cm.platform}
                      </Badge>
                      <Badge tone="neutral">{cm.status}</Badge>
                      {cm.subId && <span className="text-zinc-400">sub: {cm.subId}</span>}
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
