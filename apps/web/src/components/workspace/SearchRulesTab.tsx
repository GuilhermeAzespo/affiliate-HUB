import { PLATFORM_NAMES, type Platform } from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

const SEARCH_PRESETS = [
  {
    label: '🏠 Cozinha & Mesa',
    name: 'Cozinha e Mesa Posta',
    keywords: 'air fryer, jogo de panelas, cafeteira eletrica, liquidificador, pote hermetico',
  },
  {
    label: '🛋️ Sala & Decoração',
    name: 'Sala e Decoração',
    keywords: 'luminaria mesa led, tapete sala, quadro decorativo, almofada decorativa, vaso decoracao',
  },
  {
    label: '🧹 Organização & Casa',
    name: 'Organização e Limpeza',
    keywords: 'robo aspirador, organizador guarda roupa, mop giratorio, cesto organizador, prateleira',
  },
  {
    label: '💻 Tech & Gamer',
    name: 'Tech e Gamer',
    keywords: 'ssd nvme, fone bluetooth, monitor gamer, mouse sem fio, teclado mecanico',
  },
];

export function SearchRulesTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('shopee');
  const [keywordsText, setKeywordsText] = useState('');
  const [minDiscount, setMinDiscount] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState('180');

  const { data: rules = [], isLoading } = useQuery({
    queryKey: ['search-rules', workspaceId],
    queryFn: () => api.searchRules.list(workspaceId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.searchRules.create(workspaceId, {
        name: name.trim(),
        platform,
        keywords: keywordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        minDiscount: minDiscount ? Number(minDiscount) : null,
        minPrice: minPrice ? Number(minPrice) : null,
        maxPrice: maxPrice ? Number(maxPrice) : null,
        minRating: null,
        minSales: null,
        minCommission: null,
        sort: null,
        intervalMinutes: Number(intervalMinutes) || 180,
        enabled: true,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      setModalOpen(false);
      setName('');
      setKeywordsText('');
      notify('Regra de busca criada!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao criar regra', 'error');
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

  const deleteMutation = useMutation({
    mutationFn: (rid: string) => api.searchRules.delete(workspaceId, rid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['search-rules', workspaceId] });
      notify('Regra removida.', 'info');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 text-xs text-zinc-300">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Mercado Livre (Anti-Ban):</strong> A busca automática está desativada para o
            Mercado Livre porque a API de busca bloqueia apps não certificados (403 PolicyAgent) e
            raspar resultados gera risco de banimento. Para ofertas do ML, use o{' '}
            <strong>Conversor de Links</strong> ou o <strong>Espelhamento</strong>.
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-200">Regras de Busca Automática</h2>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Nova Regra</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando regras...</div>
      ) : rules.length === 0 ? (
        <Card className="py-10 text-center text-sm text-zinc-400">
          Nenhuma regra configurada. Crie uma regra para Shopee ou KaBuM!.
        </Card>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => (
            <Card key={rule.id} className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-zinc-100">{rule.name}</span>
                  <Badge tone="violet">
                    {PLATFORM_NAMES[rule.platform] ?? rule.platform}
                  </Badge>
                  <Badge tone={rule.enabled ? 'green' : 'neutral'}>
                    {rule.enabled ? 'Ativa' : 'Pausada'}
                  </Badge>
                </div>
                <div className="text-xs text-zinc-400">
                  Keywords: {rule.keywords.length > 0 ? rule.keywords.join(', ') : '(Em alta)'} ·
                  A cada {rule.intervalMinutes} min
                  {rule.minDiscount != null ? ` · Desc. mín: ${rule.minDiscount}%` : ''}
                  {rule.lastRunAt
                    ? ` · Última execução: ${new Date(rule.lastRunAt).toLocaleString('pt-BR')}`
                    : ''}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Toggle
                  checked={rule.enabled}
                  onChange={(enabled) => toggleMutation.mutate({ rid: rule.id, enabled })}
                />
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
                  onClick={() => deleteMutation.mutate(rule.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Nova Regra de Busca">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-400">Modelos rápidos:</span>
            <div className="flex flex-wrap gap-1.5">
              {SEARCH_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setName(preset.name);
                    setKeywordsText(preset.keywords);
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-violet-500/60 hover:bg-violet-500/10"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <Input
            label="Nome da regra"
            placeholder="Ex: SSDs e Placas de Vídeo"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Select
            label="Plataforma"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
          >
            <option value="shopee">Shopee</option>
            <option value="kabum">KaBuM!</option>
            <option value="mercadolivre" disabled>
              Mercado Livre (desativado — proteção anti-ban)
            </option>
          </Select>
          <Input
            label="Palavras-chave (separadas por vírgula)"
            placeholder="Ex: ssd nvme, rtx 4060, monitor 144hz"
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
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Criando...' : 'Criar Regra'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
