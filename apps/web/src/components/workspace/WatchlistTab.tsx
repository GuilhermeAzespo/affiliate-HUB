import { formatBrl, PLATFORM_NAMES } from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

export function WatchlistTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [modalOpen, setModalOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [dropPercent, setDropPercent] = useState('10');
  const [autoApprove, setAutoApprove] = useState(true);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['watchlist', workspaceId],
    queryFn: () => api.watchlist.list(workspaceId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.watchlist.create(workspaceId, {
        url: url.trim(),
        targetPrice: targetPrice.trim() ? Number(targetPrice) : null,
        dropPercent: dropPercent.trim() ? Number(dropPercent) : null,
        autoApprove,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['watchlist', workspaceId] });
      setUrl('');
      setTargetPrice('');
      setModalOpen(false);
      notify('Produto adicionado à Watchlist!', 'success');
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao adicionar produto', 'error'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ wid, active }: { wid: string; active: boolean }) =>
      api.watchlist.update(workspaceId, wid, { active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['watchlist', workspaceId] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (wid: string) => api.watchlist.delete(workspaceId, wid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['watchlist', workspaceId] });
      notify('Item removido da Watchlist.', 'info');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    createMutation.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 text-xs text-zinc-300">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Monitoramento de Queda de Preço:</strong> verifica automaticamente produtos da{' '}
            <strong>Shopee</strong> e <strong>KaBuM!</strong> e dispara oferta prioritária quando
            atinge o preço-alvo ou cai a % configurada. <em>Mercado Livre não usa polling</em> para
            evitar bloqueio.
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-200">Produtos Monitorados</h2>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Adicionar Produto</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando watchlist...</div>
      ) : items.length === 0 ? (
        <Card className="py-10 text-center text-sm text-zinc-400">
          <BellRing className="mx-auto mb-2 h-8 w-8 text-zinc-600" />
          Nenhum produto monitorado ainda.
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card
              key={item.id}
              className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {item.product.imageUrl && (
                  <img
                    src={item.product.imageUrl}
                    alt={item.product.title}
                    className="h-14 w-14 shrink-0 rounded-lg border border-zinc-800 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/products/${item.product.id}`}
                      className="line-clamp-1 font-semibold text-zinc-100 hover:text-violet-300"
                    >
                      {item.product.title}
                    </Link>
                    <Badge tone="violet">
                      {PLATFORM_NAMES[item.product.platform] ?? item.product.platform}
                    </Badge>
                    {item.autoApprove && <Badge tone="green">Auto-aprovar</Badge>}
                  </div>
                  <div className="text-xs text-zinc-400">
                    Base: <strong>{formatBrl(item.baselinePrice)}</strong> · Atual:{' '}
                    <strong className="text-emerald-400">
                      {item.product.lastPrice != null ? formatBrl(item.product.lastPrice) : '—'}
                    </strong>
                    {item.targetPrice != null ? ` · Alvo: ${formatBrl(item.targetPrice)}` : ''}
                    {item.dropPercent != null ? ` · Queda ≥ ${item.dropPercent}%` : ''}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Toggle
                  checked={item.active}
                  onChange={(active) => toggleMutation.mutate({ wid: item.id, active })}
                />
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => deleteMutation.mutate(item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Monitorar Queda de Preço">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="URL do produto (Shopee ou KaBuM!)"
            type="url"
            placeholder="https://www.kabum.com.br/produto/..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Preço-alvo (R$, opcional)"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="Ex: 349.90"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
            />
            <Input
              label="Ou queda mínima (%)"
              type="number"
              min="1"
              max="95"
              value={dropPercent}
              onChange={(e) => setDropPercent(e.target.value)}
            />
          </div>
          <Toggle
            label="Auto-aprovar oferta ao disparar alerta"
            description="Quando cair de preço, entra direto na fila com prioridade 90."
            checked={autoApprove}
            onChange={setAutoApprove}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Adicionando...' : 'Monitorar'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
