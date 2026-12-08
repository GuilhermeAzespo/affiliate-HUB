import { PLATFORM_NAMES, PRIORITY_LEVELS, SINGLE_RULE_PRESETS, type Platform } from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, Clock, Edit3, Play, Plus, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type SearchRuleItem } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

export function SearchRulesTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<SearchRuleItem | null>(null);

  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('shopee');
  const [keywordsText, setKeywordsText] = useState('');
  const [minDiscount, setMinDiscount] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState('180');
  const [priority, setPriority] = useState('0');

  const { data: rules = [], isLoading } = useQuery({
    queryKey: ['search-rules', workspaceId],
    queryFn: () => api.searchRules.list(workspaceId),
  });

  // Busca no ML só existe com a API oficial conectada.
  const { data: mlApi } = useQuery({
    queryKey: ['ml-api', workspaceId],
    queryFn: () => api.platforms.mlApiStatus(workspaceId),
  });
  const mlApiConnected = Boolean(mlApi?.connected);
  const visibleRulePresets = SINGLE_RULE_PRESETS.filter(
    (p) => p.platform !== 'mercadolivre' || mlApiConnected,
  );

  function openCreateModal() {
    setEditingRule(null);
    setName('');
    setPlatform('shopee');
    setKeywordsText('');
    setMinDiscount('');
    setMinPrice('');
    setMaxPrice('');
    setIntervalMinutes('180');
    setPriority('0');
    setModalOpen(true);
  }

  function openEditModal(rule: SearchRuleItem) {
    setEditingRule(rule);
    setName(rule.name);
    setPlatform(rule.platform);
    setKeywordsText(rule.keywords.join(', '));
    setMinDiscount(rule.minDiscount != null ? String(rule.minDiscount) : '');
    setMinPrice(rule.minPrice != null ? String(rule.minPrice) : '');
    setMaxPrice(rule.maxPrice != null ? String(rule.maxPrice) : '');
    setIntervalMinutes(String(rule.intervalMinutes));
    setPriority(String(rule.priority ?? 0));
    setModalOpen(true);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        platform,
        keywords: keywordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        minDiscount: minDiscount.trim() ? Number(minDiscount) : null,
        minPrice: minPrice.trim() ? Number(minPrice) : null,
        maxPrice: maxPrice.trim() ? Number(maxPrice) : null,
        intervalMinutes: Number(intervalMinutes) || 180,
        priority: Math.max(0, Math.min(1000, Number(priority) || 0)),
      };

      if (editingRule) {
        return api.searchRules.update(workspaceId, editingRule.id, payload);
      }

      return api.searchRules.create(workspaceId, {
        ...payload,
        minRating: null,
        minSales: null,
        minCommission: null,
        sort: null,
        enabled: true,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      setModalOpen(false);
      setEditingRule(null);
      notify(editingRule ? 'Regra atualizada!' : 'Regra de busca criada!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao salvar regra', 'error');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ rid, enabled }: { rid: string; enabled: boolean }) =>
      api.searchRules.update(workspaceId, rid, { enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
    },
  });

  const runMutation = useMutation({
    mutationFn: (rid: string) => api.searchRules.run(workspaceId, rid),
    onSuccess: () => notify('Busca enfileirada para execução imediata!', 'success'),
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao rodar regra', 'error'),
  });

  const runAllMutation = useMutation({
    mutationFn: async () => {
      const activeRules = rules.filter((r) => r.enabled);
      await Promise.all(activeRules.map((r) => api.searchRules.run(workspaceId, r.id)));
      return activeRules.length;
    },
    onSuccess: (count) => notify(`${count} regra(s) ativa(s) enfileirada(s)!`, 'success'),
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao rodar regras', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (rid: string) => api.searchRules.delete(workspaceId, rid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      notify('Regra removida.', 'info');
    },
  });

  const applyPackMutation = useMutation({
    mutationFn: (preset: 'tech' | 'casa' | 'natal') => api.searchRules.applyPreset(workspaceId, preset),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      notify(
        res.created > 0
          ? `${res.created} regra(s) importada(s) para o workspace!`
          : 'Todas as regras deste pacote já existem neste workspace.',
        res.created > 0 ? 'success' : 'info',
      );
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao aplicar pacote', 'error'),
  });

  const prioritizeMutation = useMutation({
    mutationFn: ({ rid, priority: nextPriority }: { rid: string; priority: number }) =>
      api.searchRules.prioritizeOffers(workspaceId, rid, nextPriority),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['offers', workspaceId] });
      notify(
        res.updated > 0
          ? `Prioridade definida para ${res.priority} (${res.updated} oferta(s) na fila atualizadas)!`
          : `Prioridade da categoria definida para ${res.priority}.`,
        'success',
      );
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar prioridade', 'error'),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    saveMutation.mutate();
  }

  const activeCount = rules.filter((r) => r.enabled).length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 text-xs text-zinc-300">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          {mlApiConnected ? (
            <div>
              <strong>Mercado Livre via API oficial:</strong> as regras de ML buscam somente pela
              API (nunca acessam o site). Se a busca de anúncios for recusada para o seu app (403),
              o sistema usa a busca de catálogo e o preço do vendedor em destaque. Cada execução
              traz no máximo 40 produtos e o envio respeita o limite diário de ML do workspace.
            </div>
          ) : (
            <div>
              <strong>Mercado Livre (Anti-Ban):</strong> a busca de ML fica desligada até você
              conectar a <strong>API oficial</strong> em Plataformas. Sem ela, use o{' '}
              <strong>Conversor de Links</strong> ou o <strong>Espelhamento</strong>.
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-200">
          Regras de Busca Automática ({rules.length})
        </h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={applyPackMutation.isPending}
            onClick={() => applyPackMutation.mutate('natal')}
          >
            <Sparkles className="h-3.5 w-3.5 text-rose-400" />
            <span>Pacote Natal (6 regras)</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={applyPackMutation.isPending}
            onClick={() => applyPackMutation.mutate('tech')}
          >
            <Sparkles className="h-3.5 w-3.5 text-brand-400" />
            <span>Pacote TI &amp; Hardware (7 regras)</span>
          </Button>
          {activeCount > 0 && (
            <Button
              size="sm"
              variant="secondary"
              disabled={runAllMutation.isPending}
              onClick={() => runAllMutation.mutate()}
            >
              <Play className="h-3.5 w-3.5" />
              <span>Rodar todas ativas ({activeCount})</span>
            </Button>
          )}
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>Nova Regra</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando regras...</div>
      ) : rules.length === 0 ? (
        <Card className="space-y-3 py-10 text-center text-sm text-zinc-400">
          <p>Nenhuma regra configurada. Crie uma regra ou importe um pacote pronto:</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={applyPackMutation.isPending}
              onClick={() => applyPackMutation.mutate('tech')}
            >
              <Sparkles className="h-3.5 w-3.5 text-brand-400" />
              <span>Importar Pacote TI &amp; Hardware</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={applyPackMutation.isPending}
              onClick={() => applyPackMutation.mutate('casa')}
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              <span>Importar Pacote Casa &amp; Decoração</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={applyPackMutation.isPending}
              onClick={() => applyPackMutation.mutate('natal')}
            >
              <Sparkles className="h-3.5 w-3.5 text-rose-400" />
              <span>Importar Pacote Natal &amp; Presentes</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rules.map((rule) => (
            <Card key={rule.id} className="flex h-full flex-col justify-between gap-4 p-5">
              {/* Cabeçalho do card */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h3 className="truncate text-base font-semibold text-zinc-100" title={rule.name}>
                      {rule.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="violet">
                        {PLATFORM_NAMES[rule.platform] ?? rule.platform}
                      </Badge>
                      <Badge tone={rule.enabled ? 'green' : 'neutral'}>
                        {rule.enabled ? 'Ativa' : 'Pausada'}
                      </Badge>
                      {rule.priority > 0 && (
                        <Badge tone={rule.priority >= 100 ? 'amber' : 'violet'}>
                          <ArrowUpCircle className="h-3 w-3" />
                          <span>Prioridade {rule.priority}</span>
                        </Badge>
                      )}
                      <Badge tone="neutral">A cada {rule.intervalMinutes} min</Badge>
                      {rule.minDiscount != null && (
                        <Badge tone="amber">Desc. ≥ {rule.minDiscount}%</Badge>
                      )}
                      {(rule.minPrice != null || rule.maxPrice != null) && (
                        <Badge tone="neutral">
                          R$ {rule.minPrice ?? 0}–{rule.maxPrice ?? '∞'}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    <Toggle
                      checked={rule.enabled}
                      onChange={(enabled) => toggleMutation.mutate({ rid: rule.id, enabled })}
                    />
                  </div>
                </div>

                {/* Keywords em chips */}
                {rule.keywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {rule.keywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-950/90 px-2.5 py-1 text-xs text-zinc-300"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs italic text-zinc-500">
                    Busca geral (ofertas em alta da plataforma)
                  </div>
                )}
              </div>

              {/* Prioridade rápida da categoria */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <ArrowUpCircle className="h-3.5 w-3.5 text-amber-400" />
                  <span>Prioridade na fila:</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {PRIORITY_LEVELS.map((lvl) => {
                    const active = rule.priority === lvl.value;
                    return (
                      <button
                        key={lvl.value}
                        type="button"
                        disabled={prioritizeMutation.isPending}
                        onClick={() =>
                          prioritizeMutation.mutate({ rid: rule.id, priority: lvl.value })
                        }
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                            : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rodapé do card */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3">
                <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-500">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {rule.lastRunAt
                      ? `Última: ${new Date(rule.lastRunAt).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Ainda não executada'}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => openEditModal(rule)}>
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={runMutation.isPending}
                    onClick={() => runMutation.mutate(rule.id)}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Rodar agora</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    title="Remover regra"
                    onClick={() => deleteMutation.mutate(rule.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingRule(null);
        }}
        title={editingRule ? 'Editar Regra de Busca' : 'Nova Regra de Busca'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editingRule && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">Modelos rápidos:</span>
              <div className="flex flex-wrap gap-1.5">
                {visibleRulePresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setName(preset.name);
                      setPlatform(preset.platform);
                      setKeywordsText(preset.keywords.join(', '));
                      setMinDiscount(preset.minDiscount != null ? String(preset.minDiscount) : '');
                      setMinPrice(preset.minPrice != null ? String(preset.minPrice) : '');
                      setMaxPrice(preset.maxPrice != null ? String(preset.maxPrice) : '');
                      setIntervalMinutes(String(preset.intervalMinutes));
                      setPriority(String(preset.priority ?? 0));
                    }}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-brand-500/60 hover:bg-brand-500/10"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <Input
            label="Nome da regra"
            placeholder="Ex: Casa - Cozinha & Mesa"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Select<Platform>
            label="Plataforma"
            value={platform}
            onChange={setPlatform}
            options={[
              { value: 'shopee', label: 'Shopee' },
              { value: 'kabum', label: 'KaBuM!' },
              {
                value: 'mercadolivre',
                label: 'Mercado Livre',
                description: mlApiConnected
                  ? 'Via API oficial — sem acessar o site'
                  : 'Conecte a API oficial em Plataformas para liberar',
                disabled: !mlApiConnected,
              },
            ]}
          />
          <Input
            label="Palavras-chave (separadas por vírgula)"
            placeholder="Ex: air fryer, cafeteira eletrica, jogo de panelas"
            value={keywordsText}
            onChange={(e) => setKeywordsText(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Desconto mín. (%)"
              type="number"
              min={0}
              max={100}
              value={minDiscount}
              onChange={(e) => setMinDiscount(e.target.value)}
            />
            <Input
              label="Intervalo (min)"
              type="number"
              min={15}
              value={intervalMinutes}
              onChange={(e) => setIntervalMinutes(e.target.value)}
            />
            <Input
              label="Preço mín. (R$)"
              type="number"
              min={0}
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
            />
            <Input
              label="Preço máx. (R$)"
              type="number"
              min={0}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
            <Input
              label="Prioridade na fila (0–1000)"
              type="number"
              min={0}
              max={1000}
              hint="Ofertas dessa categoria vão na frente no envio automático (ex: 100 = Alta)."
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setModalOpen(false);
                setEditingRule(null);
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? 'Salvando...'
                : editingRule
                  ? 'Salvar Alterações'
                  : 'Criar Regra'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
