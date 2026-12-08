import { formatBrl, PLATFORM_NAMES } from '@ahub/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, TrendingDown } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CartesianGrid,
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
import { api } from '../lib/api.js';
import { CHART } from '../lib/chartTheme.js';

export function ProductPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const { data: product, isLoading, error } = useQuery({
    queryKey: ['product', id],
    queryFn: () => api.products.get(id),
    enabled: Boolean(id),
  });

  if (isLoading) {
    return <div className="text-sm text-zinc-400">Carregando histórico do produto...</div>;
  }

  if (error || !product) {
    return (
      <Card>
        <p className="text-sm text-rose-400">Produto não encontrado.</p>
        <Button className="mt-3" variant="secondary" onClick={() => navigate(-1)}>
          Voltar
        </Button>
      </Card>
    );
  }

  const chartData = product.snapshots.map((s) => ({
    date: new Date(s.capturedAt).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
    }),
    preco: s.price,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-4 w-4" />
          <span>Voltar</span>
        </Button>
      </div>

      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          {product.imageUrl && (
            <img
              src={product.imageUrl}
              alt={product.title}
              className="h-24 w-24 rounded-xl border border-zinc-800 object-cover"
            />
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="violet">
                {PLATFORM_NAMES[product.platform] ?? product.platform}
              </Badge>
              <Badge tone="neutral">{product.externalId}</Badge>
            </div>
            <h1 className="text-xl font-bold text-zinc-100">{product.title}</h1>
            <div className="flex flex-wrap items-center gap-4 text-sm text-zinc-400">
              {product.lastPrice != null && (
                <span>
                  Último preço: <strong className="text-emerald-400">{formatBrl(product.lastPrice)}</strong>
                </span>
              )}
              <a
                href={product.canonicalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-brand-400 hover:underline"
              >
                <span>Abrir na loja</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <div className="text-xs text-zinc-400">Mínimo (30d)</div>
          <div className="mt-1 text-xl font-bold text-emerald-400">
            {product.history30d.count > 0 ? formatBrl(product.history30d.min) : '—'}
          </div>
        </Card>
        <Card>
          <div className="text-xs text-zinc-400">Mediana (30d)</div>
          <div className="mt-1 text-xl font-bold text-zinc-100">
            {product.history30d.count > 0 ? formatBrl(product.history30d.median) : '—'}
          </div>
        </Card>
        <Card>
          <div className="text-xs text-zinc-400">Máximo (30d)</div>
          <div className="mt-1 text-xl font-bold text-rose-400">
            {product.history30d.count > 0 ? formatBrl(product.history30d.max) : '—'}
          </div>
        </Card>
        <Card>
          <div className="text-xs text-zinc-400">Observações (30d)</div>
          <div className="mt-1 text-xl font-bold text-zinc-200">{product.history30d.count}</div>
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center gap-2">
          <TrendingDown className="h-4 w-4 text-brand-400" />
          <h2 className="text-sm font-semibold">Histórico de Preço (últimos 90 dias)</h2>
        </div>
        {chartData.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
            Ainda não há snapshots suficientes para este produto.
          </div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="date" stroke={CHART.axis} fontSize={12} tickLine={false} axisLine={false} />
                <YAxis
                  stroke={CHART.axis}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `R$${v}`}
                  domain={['auto', 'auto']}
                />
                <Tooltip
                  formatter={(v: number) => [formatBrl(v), 'Preço']}
                  contentStyle={CHART.tooltip}
                />
                <Line
                  type="monotone"
                  dataKey="preco"
                  stroke={CHART.primary}
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </div>
  );
}
