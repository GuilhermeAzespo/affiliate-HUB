import { PLATFORM_NAMES, type Platform } from '@ahub/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity, Boxes, Clock, Send, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '../components/ui/Card.js';
import { api } from '../lib/api.js';

export function DashboardPage() {
  const { data: stats, isLoading } = useQuery({
    queryKey: ['stats'],
    queryFn: api.stats.get,
  });

  const platformData = Object.entries(stats?.sentLast7dByPlatform ?? {}).map(
    ([platform, count]) => ({
      name: PLATFORM_NAMES[platform as Platform] ?? platform,
      envios: count,
    }),
  );

  const channelData = (stats?.sentLast7dByChannel ?? []).map((ch) => ({
    name: ch.name.length > 18 ? `${ch.name.slice(0, 18)}…` : ch.name,
    envios: ch.count,
  }));

  const pendingCount = stats?.offersByStatus?.pending ?? 0;
  const approvedCount = stats?.offersByStatus?.approved ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-zinc-400">
            Visão geral de envios, fila de ofertas e desempenho dos últimos 7 dias.
          </p>
        </div>
        <Link
          to="/workspaces"
          className="rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-violet-500"
        >
          Ver Workspaces
        </Link>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Enviadas Hoje</span>
            <Send className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : stats?.sentToday ?? 0}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Na Fila de Disparo</span>
            <Clock className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : stats?.queuedDispatches ?? 0}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Ofertas Pendentes / Aprovadas</span>
            <Sparkles className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : `${pendingCount} / ${approvedCount}`}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Workspaces Ativos</span>
            <Boxes className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-3xl font-bold">
            {isLoading ? '—' : stats?.workspacesCount ?? 0}
          </div>
        </Card>
      </div>

      {/* Gráficos */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold">Envios nos últimos 7 dias por Plataforma</h2>
          </div>
          {platformData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
              Nenhum envio registrado nos últimos 7 dias.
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
                  <Bar dataKey="envios" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Send className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">Envios nos últimos 7 dias por Canal</h2>
          </div>
          {channelData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
              Nenhum canal enviou ofertas nos últimos 7 dias.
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
                  <Bar dataKey="envios" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
