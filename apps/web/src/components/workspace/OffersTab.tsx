import {
  formatBrl,
  OFFER_STATUSES,
  PLATFORMS,
  PLATFORM_NAMES,
  type OfferStatus,
  type Platform,
} from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpCircle,
  Check,
  CheckCheck,
  Edit3,
  ExternalLink,
  LayoutGrid,
  List,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type OfferItem, type WorkspaceItem } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select, Textarea } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

const STATUS_LABELS: Record<OfferStatus, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Rejeitada',
  sent: 'Enviada',
  expired: 'Expirada',
  failed: 'Falhou',
};

function flagBadge(flag: string) {
  switch (flag) {
    case 'desconto_inflado':
      return <Badge key={flag} tone="red">Desconto inflado</Badge>;
    case 'menor_preco_30d':
      return <Badge key={flag} tone="green">Menor preço 30d</Badge>;
    case 'sem_historico':
      return <Badge key={flag} tone="neutral">Sem histórico</Badge>;
    case 'alta_comissao':
      return <Badge key={flag} tone="blue">Alta comissão</Badge>;
    default:
      return <Badge key={flag} tone="neutral">{flag}</Badge>;
  }
}

export function OffersTab({
  workspaceId,
  workspace,
}: {
  workspaceId: string;
  workspace: WorkspaceItem;
}) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<OfferStatus | ''>('');
  const [platformFilter, setPlatformFilter] = useState<Platform | ''>('');
  const [ruleFilter, setRuleFilter] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkAll, setConfirmBulkAll] = useState<'approve' | 'reject' | null>(null);

  const [editingOffer, setEditingOffer] = useState<OfferItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editOriginalPrice, setEditOriginalPrice] = useState('');
  const [editCoupon, setEditCoupon] = useState('');
  const [editPriority, setEditPriority] = useState('0');
  const [editCopy, setEditCopy] = useState('');

  const [sendNowOffer, setSendNowOffer] = useState<OfferItem | null>(null);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ['offers', workspaceId, statusFilter, platformFilter, ruleFilter, minScore, search, page],
    queryFn: () =>
      api.offers.list(workspaceId, {
        status: statusFilter,
        platform: platformFilter,
        searchRuleId: ruleFilter || undefined,
        minScore,
        search: search.trim() || undefined,
        page,
        limit: 24,
      }),
  });

  const { data: searchRules = [] } = useQuery({
    queryKey: ['search-rules', workspaceId],
    queryFn: () => api.searchRules.list(workspaceId),
  });

  const { data: channels = [] } = useQuery({
    queryKey: ['channels', workspaceId],
    queryFn: () => api.channels.list(workspaceId),
  });

  const activeChannels = channels.filter((c) => c.active);

  const patchMutation = useMutation({
    mutationFn: ({
      oid,
      body,
    }: {
      oid: string;
      body: Parameters<typeof api.offers.update>[2];
    }) => api.offers.update(workspaceId, oid, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setEditingOffer(null);
      notify('Oferta atualizada!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar oferta', 'error');
    },
  });

  const autoApproveMutation = useMutation({
    mutationFn: (autoApproveAll: boolean) =>
      api.workspaces.update(workspaceId, { settings: { autoApproveAll } }),
    onSuccess: (_, enabled) => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      notify(
        enabled
          ? 'Piloto automático ativado! Pendentes e novas ofertas aprovadas automaticamente.'
          : 'Piloto automático desativado.',
        'success',
      );
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar piloto automático', 'error');
    },
  });

  const bulkMutation = useMutation({
    mutationFn: (body: Parameters<typeof api.offers.bulk>[1]) => api.offers.bulk(workspaceId, body),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setSelectedIds([]);
      setConfirmBulkAll(null);
      notify(`${res.count} oferta(s) atualizada(s).`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro na ação em massa', 'error');
    },
  });

  const sendNowMutation = useMutation({
    mutationFn: () => {
      if (!sendNowOffer) throw new Error('Oferta não selecionada');
      return api.offers.sendNow(workspaceId, sendNowOffer.id, selectedChannelIds);
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      setSendNowOffer(null);
      notify(`Envio imediato agendado para ${res.queued} canal(is)!`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao agendar envio', 'error');
    },
  });

  const generateCopyMutation = useMutation({
    mutationFn: (oid: string) => api.offers.generateCopy(workspaceId, oid),
    onSuccess: (res) => {
      setEditCopy(res.copy);
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      notify('Copy gerada com Gemini IA!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao gerar copy com IA', 'error');
    },
  });

  function openEdit(offer: OfferItem) {
    setEditingOffer(offer);
    setEditTitle(offer.product.title);
    setEditImageUrl(offer.product.imageUrl ?? '');
    setEditPrice(offer.price > 0 ? String(offer.price) : '');
    setEditOriginalPrice(offer.originalPrice != null ? String(offer.originalPrice) : '');
    setEditCoupon(offer.coupon ?? '');
    setEditPriority(String(offer.priority ?? 0));
    setEditCopy(offer.copy ?? '');
  }

  function openSendNow(offer: OfferItem) {
    setSendNowOffer(offer);
    setSelectedChannelIds(activeChannels.map((c) => c.id));
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  const offers = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const pageIds = offers.map((o) => o.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  function toggleSelectPage() {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  }

  return (
    <div className="space-y-4">
      {/* Piloto Automático */}
      <Card className="border-violet-500/30 bg-violet-500/5">
        <Toggle
          label="Aprovar todas automaticamente (Piloto Automático)"
          description="Quando ativado, todas as ofertas novas (e as pendentes atuais com preço válido) já entram como Aprovadas automaticamente."
          checked={workspace.settings.autoApproveAll}
          disabled={autoApproveMutation.isPending}
          onChange={(checked) => autoApproveMutation.mutate(checked)}
        />
      </Card>

      {/* Filtros */}
      <Card>
        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <Input
              placeholder="Buscar por título..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="md:col-span-2">
            <Select<OfferStatus | ''>
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Todos os status' },
                ...OFFER_STATUSES.map((st) => ({
                  value: st,
                  label: STATUS_LABELS[st],
                })),
              ]}
            />
          </div>
          <div className="md:col-span-2">
            <Select<Platform | ''>
              value={platformFilter}
              onChange={(v) => {
                setPlatformFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Todas as lojas' },
                ...PLATFORMS.map((pl) => ({
                  value: pl,
                  label: PLATFORM_NAMES[pl],
                })),
              ]}
            />
          </div>
          <div className="md:col-span-3">
            <Select<string>
              value={ruleFilter}
              onChange={(v) => {
                setRuleFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Todas as categorias' },
                ...searchRules.map((sr) => ({
                  value: sr.id,
                  label: sr.priority > 0 ? `${sr.name} (P${sr.priority})` : sr.name,
                })),
              ]}
            />
          </div>
          <div className="md:col-span-2">
            <Input
              type="number"
              min={0}
              max={100}
              placeholder="Score mín."
              value={minScore || ''}
              onChange={(e) => {
                setMinScore(Number(e.target.value) || 0);
                setPage(1);
              }}
            />
          </div>
        </div>

        {/* Barra de seleção e aprovação em massa */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={allPageSelected}
                disabled={offers.length === 0}
                onChange={toggleSelectPage}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-violet-600"
              />
              <span>Selecionar página ({offers.length})</span>
            </label>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs text-zinc-400 underline hover:text-zinc-200"
              >
                Limpar seleção
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Visualização em grade"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                  viewMode === 'grid'
                    ? 'bg-violet-600/20 text-violet-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Grade</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="Visualização em lista"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                  viewMode === 'list'
                    ? 'bg-violet-600/20 text-violet-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Lista</span>
              </button>
            </div>
            <Button
              size="sm"
              variant="success"
              disabled={bulkMutation.isPending}
              onClick={() => setConfirmBulkAll('approve')}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>Aprovar todas pendentes</span>
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={bulkMutation.isPending}
              onClick={() => setConfirmBulkAll('reject')}
            >
              <X className="h-3.5 w-3.5" />
              <span>Rejeitar pendentes</span>
            </Button>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5">
            <span className="text-xs font-medium text-violet-200">
              {selectedIds.length} oferta(s) selecionada(s)
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkMutation.isPending}
                onClick={() =>
                  bulkMutation.mutate({ action: 'prioritize', priority: 100, ids: selectedIds })
                }
              >
                <ArrowUpCircle className="h-3.5 w-3.5 text-amber-400" />
                <span>Priorizar ({selectedIds.length})</span>
              </Button>
              <Button
                size="sm"
                variant="success"
                disabled={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate({ action: 'approve', ids: selectedIds })}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Aprovar selecionadas ({selectedIds.length})</span>
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate({ action: 'reject', ids: selectedIds })}
              >
                <X className="h-3.5 w-3.5" />
                <span>Rejeitar selecionadas ({selectedIds.length})</span>
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Lista / Grade */}
      {isLoading ? (
        <div className="py-8 text-center text-sm text-zinc-400">Carregando ofertas...</div>
      ) : offers.length === 0 ? (
        <Card className="py-12 text-center">
          <Search className="mx-auto mb-2 h-8 w-8 text-zinc-600" />
          <p className="text-sm text-zinc-400">Nenhuma oferta encontrada com esses filtros.</p>
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {offers.map((offer) => {
            const checked = selectedIds.includes(offer.id);
            const effectiveDiscount = offer.realDiscount ?? offer.platformDiscount;

            return (
              <Card key={offer.id} className="flex h-full flex-col justify-between gap-3 p-4">
                <div className="space-y-3">
                  {/* Topo: checkbox + badges + ver loja */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(offer.id)}
                        className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-violet-600"
                      />
                      <Badge tone="violet">
                        {PLATFORM_NAMES[offer.product.platform] ?? offer.product.platform}
                      </Badge>
                      <Badge
                        tone={
                          offer.status === 'approved'
                            ? 'green'
                            : offer.status === 'rejected' || offer.status === 'failed'
                              ? 'red'
                              : offer.status === 'sent'
                                ? 'blue'
                                : 'amber'
                        }
                      >
                        {STATUS_LABELS[offer.status]}
                      </Badge>
                      <Badge
                        tone={
                          offer.dealScore >= 70
                            ? 'green'
                            : offer.dealScore >= 40
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        Score {offer.dealScore}
                      </Badge>
                      {offer.priority > 0 && (
                        <Badge tone="amber">
                          <ArrowUpCircle className="h-3 w-3" />
                          <span>P{offer.priority}</span>
                        </Badge>
                      )}
                      {offer.searchRule && (
                        <Badge tone="neutral">{offer.searchRule.name}</Badge>
                      )}
                    </div>
                    <a
                      href={offer.baseUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir na loja"
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {/* Imagem */}
                  <div className="relative flex h-44 w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                    {offer.product.imageUrl ? (
                      <img
                        src={offer.product.imageUrl}
                        alt={offer.product.title}
                        className="h-full w-full object-contain p-2"
                      />
                    ) : (
                      <span className="text-xs text-zinc-600">Sem foto</span>
                    )}
                    {effectiveDiscount != null && effectiveDiscount > 0 && (
                      <div className="absolute right-2 top-2">
                        <Badge tone="green">{effectiveDiscount}% OFF</Badge>
                      </div>
                    )}
                  </div>

                  {/* Título */}
                  <Link
                    to={`/products/${offer.product.id}`}
                    title={offer.product.title}
                    className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold text-zinc-100 hover:text-violet-300"
                  >
                    {offer.product.title}
                  </Link>

                  {/* Preço e flags */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      {offer.price > 0 ? (
                        <span className="text-base font-bold text-emerald-400">
                          {formatBrl(offer.price)}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-amber-400">
                          Sem preço (edite antes de enviar)
                        </span>
                      )}
                      {offer.originalPrice != null && offer.originalPrice > offer.price && (
                        <span className="text-xs text-zinc-500 line-through">
                          {formatBrl(offer.originalPrice)}
                        </span>
                      )}
                      {offer.coupon && <Badge tone="amber">Cupom: {offer.coupon}</Badge>}
                    </div>
                    {offer.dealFlags.length > 0 && (
                      <div className="flex flex-wrap gap-1">{offer.dealFlags.map(flagBadge)}</div>
                    )}
                  </div>
                </div>

                {/* Ações */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-3">
                  {offer.status !== 'approved' && offer.status !== 'sent' && (
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() =>
                        patchMutation.mutate({ oid: offer.id, body: { status: 'approved' } })
                      }
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Aprovar</span>
                    </Button>
                  )}
                  {offer.status !== 'rejected' && offer.status !== 'sent' && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        patchMutation.mutate({ oid: offer.id, body: { status: 'rejected' } })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Rejeitar</span>
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => openEdit(offer)}>
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={offer.price <= 0 || activeChannels.length === 0}
                    onClick={() => openSendNow(offer)}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Enviar</span>
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {offers.map((offer) => {
            const checked = selectedIds.includes(offer.id);
            const effectiveDiscount = offer.realDiscount ?? offer.platformDiscount;

            return (
              <Card key={offer.id} className="p-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(offer.id)}
                      className="mt-1 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-violet-600"
                    />
                    {offer.product.imageUrl ? (
                      <img
                        src={offer.product.imageUrl}
                        alt={offer.product.title}
                        className="h-20 w-20 shrink-0 rounded-xl border border-zinc-800 object-cover"
                      />
                    ) : (
                      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-600">
                        Sem foto
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="violet">
                        {PLATFORM_NAMES[offer.product.platform] ?? offer.product.platform}
                      </Badge>
                      <Badge
                        tone={
                          offer.status === 'approved'
                            ? 'green'
                            : offer.status === 'rejected' || offer.status === 'failed'
                              ? 'red'
                              : offer.status === 'sent'
                                ? 'blue'
                                : 'amber'
                        }
                      >
                        {STATUS_LABELS[offer.status]}
                      </Badge>
                      <Badge tone={offer.dealScore >= 70 ? 'green' : offer.dealScore >= 40 ? 'amber' : 'neutral'}>
                        Score {offer.dealScore}
                      </Badge>
                      {offer.dealFlags.map(flagBadge)}
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <Link
                        to={`/products/${offer.product.id}`}
                        className="line-clamp-2 font-semibold text-zinc-100 hover:text-violet-300"
                      >
                        {offer.product.title}
                      </Link>
                      <a
                        href={offer.baseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        <span>Ver loja</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      {offer.price > 0 ? (
                        <span className="font-bold text-emerald-400">{formatBrl(offer.price)}</span>
                      ) : (
                        <span className="font-medium text-amber-400">
                          Sem preço (edite antes de enviar)
                        </span>
                      )}
                      {offer.originalPrice != null && offer.originalPrice > offer.price && (
                        <span className="text-xs text-zinc-500 line-through">
                          {formatBrl(offer.originalPrice)}
                        </span>
                      )}
                      {effectiveDiscount != null && effectiveDiscount > 0 && (
                        <Badge tone="green">{effectiveDiscount}% OFF</Badge>
                      )}
                      {offer.coupon && (
                        <Badge tone="amber">Cupom: {offer.coupon}</Badge>
                      )}
                    </div>

                    {offer.copy && (
                      <p className="rounded-lg bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300">
                        {offer.copy}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {offer.status !== 'approved' && offer.status !== 'sent' && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() =>
                            patchMutation.mutate({ oid: offer.id, body: { status: 'approved' } })
                          }
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Aprovar</span>
                        </Button>
                      )}
                      {offer.status !== 'rejected' && offer.status !== 'sent' && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            patchMutation.mutate({ oid: offer.id, body: { status: 'rejected' } })
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Rejeitar</span>
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => openEdit(offer)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Editar</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={offer.price <= 0 || activeChannels.length === 0}
                        onClick={() => openSendNow(offer)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Enviar agora</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Paginação */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-zinc-400">
            Página {page} de {totalPages} ({data?.total ?? 0} ofertas)
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}

      {/* Modal Editar */}
      <Modal
        open={Boolean(editingOffer)}
        onClose={() => setEditingOffer(null)}
        title="Editar Oferta"
      >
        <div className="space-y-4">
          <Input
            label="Título do produto"
            placeholder="Nome do produto"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
          />
          <Input
            label="URL da foto (opcional)"
            type="url"
            placeholder="https://..."
            value={editImageUrl}
            onChange={(e) => setEditImageUrl(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Preço atual (R$)"
              type="number"
              step="0.01"
              min="0.01"
              value={editPrice}
              onChange={(e) => setEditPrice(e.target.value)}
            />
            <Input
              label="Preço original (R$)"
              type="number"
              step="0.01"
              min="0"
              placeholder="Opcional"
              value={editOriginalPrice}
              onChange={(e) => setEditOriginalPrice(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Cupom"
              placeholder="Ex: OFERTA15"
              value={editCoupon}
              onChange={(e) => setEditCoupon(e.target.value)}
            />
            <Input
              label="Prioridade (0–1000)"
              type="number"
              min={0}
              max={1000}
              value={editPriority}
              onChange={(e) => setEditPriority(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-300">
                Copy personalizada ({'{ai_copy}'})
              </label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={generateCopyMutation.isPending || !editingOffer}
                onClick={() => editingOffer && generateCopyMutation.mutate(editingOffer.id)}
              >
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                <span>
                  {generateCopyMutation.isPending ? 'Gerando...' : 'Gerar copy com IA'}
                </span>
              </Button>
            </div>
            <Textarea
              rows={4}
              placeholder="Texto extra exibido no placeholder {ai_copy}..."
              value={editCopy}
              onChange={(e) => setEditCopy(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditingOffer(null)}>
              Cancelar
            </Button>
            <Button
              disabled={patchMutation.isPending}
              onClick={() => {
                if (!editingOffer) return;
                const parsedPrice = parseFloat(editPrice);
                const parsedOrig = editOriginalPrice.trim()
                  ? parseFloat(editOriginalPrice)
                  : null;
                patchMutation.mutate({
                  oid: editingOffer.id,
                  body: {
                    ...(editTitle.trim() ? { title: editTitle.trim() } : {}),
                    imageUrl: editImageUrl.trim() || null,
                    ...(Number.isFinite(parsedPrice) && parsedPrice > 0
                      ? { price: parsedPrice }
                      : {}),
                    originalPrice:
                      parsedOrig != null && Number.isFinite(parsedOrig) && parsedOrig > 0
                        ? parsedOrig
                        : null,
                    coupon: editCoupon.trim() || null,
                    priority: Math.max(0, Math.min(1000, Number(editPriority) || 0)),
                    copy: editCopy.trim() || null,
                  },
                });
              }}
            >
              Salvar alterações
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Enviar Agora */}
      <Modal
        open={Boolean(sendNowOffer)}
        onClose={() => setSendNowOffer(null)}
        title="Enviar oferta agora"
      >
        <div className="space-y-4">
          <p className="text-xs text-zinc-400">
            Escolha os canais ativos que receberão <strong>{sendNowOffer?.product.title}</strong>:
          </p>
          <div className="space-y-2">
            {activeChannels.map((ch) => {
              const checked = selectedChannelIds.includes(ch.id);
              return (
                <label
                  key={ch.id}
                  className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedChannelIds((prev) =>
                        prev.includes(ch.id)
                          ? prev.filter((x) => x !== ch.id)
                          : [...prev, ch.id],
                      )
                    }
                  />
                  <span>{ch.name}</span>
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSendNowOffer(null)}>
              Cancelar
            </Button>
            <Button
              disabled={sendNowMutation.isPending || selectedChannelIds.length === 0}
              onClick={() => sendNowMutation.mutate()}
            >
              <Send className="h-4 w-4" />
              <span>{sendNowMutation.isPending ? 'Enfileirando...' : 'Disparar agora'}</span>
            </Button>
          </div>
        </div>
      </Modal>
      {/* Modal Confirmação Ação em Massa Global */}
      <Modal
        open={Boolean(confirmBulkAll)}
        onClose={() => setConfirmBulkAll(null)}
        title={
          confirmBulkAll === 'approve'
            ? 'Aprovar todas as ofertas pendentes?'
            : 'Rejeitar todas as ofertas pendentes?'
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-300">
            {confirmBulkAll === 'approve'
              ? 'Todas as ofertas com preço válido que correspondem aos filtros atuais (ou pendentes em todas as páginas) serão marcadas como Aprovadas para disparo.'
              : 'Todas as ofertas correspondentes aos filtros atuais (ou pendentes em todas as páginas) serão marcadas como Rejeitadas.'}
          </p>
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-400">
            Status alvo:{' '}
            <strong>
              {statusFilter && statusFilter !== 'sent' ? STATUS_LABELS[statusFilter] : 'Pendente'}
            </strong>
            {platformFilter ? ` · Loja: ${PLATFORM_NAMES[platformFilter]}` : ''}
            {ruleFilter
              ? ` · Categoria: ${searchRules.find((r) => r.id === ruleFilter)?.name ?? ruleFilter}`
              : ''}
            {minScore > 0 ? ` · Score ≥ ${minScore}` : ''}
            {search.trim() ? ` · Busca: "${search.trim()}"` : ''}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmBulkAll(null)}>
              Cancelar
            </Button>
            <Button
              variant={confirmBulkAll === 'approve' ? 'success' : 'danger'}
              disabled={bulkMutation.isPending}
              onClick={() => {
                if (!confirmBulkAll) return;
                bulkMutation.mutate({
                  action: confirmBulkAll,
                  allMatching: true,
                  filters: {
                    status: statusFilter || 'pending',
                    platform: platformFilter || undefined,
                    searchRuleId: ruleFilter || undefined,
                    minScore: minScore || undefined,
                    search: search.trim() || undefined,
                  },
                });
              }}
            >
              {bulkMutation.isPending
                ? 'Processando...'
                : confirmBulkAll === 'approve'
                  ? 'Confirmar aprovação em massa'
                  : 'Confirmar rejeição em massa'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
