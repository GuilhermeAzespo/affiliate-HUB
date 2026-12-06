import {
  ChannelFiltersSchema,
  ChannelScheduleSchema,
  PLATFORMS,
  PLATFORM_NAMES,
  type ChannelFilters,
  type ChannelSchedule,
  type Platform,
} from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  FlaskConical,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type ChannelItem, type WaGroupInfo } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

const WEEKDAYS = [
  { id: 0, label: 'Dom' },
  { id: 1, label: 'Seg' },
  { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' },
  { id: 4, label: 'Qui' },
  { id: 5, label: 'Sex' },
  { id: 6, label: 'Sáb' },
];

export function ChannelsTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [tgModalOpen, setTgModalOpen] = useState(false);
  const [tgName, setTgName] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [editingChannel, setEditingChannel] = useState<ChannelItem | null>(null);
  const [scheduleDraft, setScheduleDraft] = useState<ChannelSchedule>(
    ChannelScheduleSchema.parse({}),
  );
  const [filtersDraft, setFiltersDraft] = useState<ChannelFilters>(
    ChannelFiltersSchema.parse({}),
  );
  const [includeText, setIncludeText] = useState('');
  const [excludeText, setExcludeText] = useState('');

  const { data: channels = [], isLoading } = useQuery({
    queryKey: ['channels', workspaceId],
    queryFn: () => api.channels.list(workspaceId),
  });

  const groupsQuery = useQuery({
    queryKey: ['wa-groups', workspaceId],
    queryFn: () => api.wa.groups(workspaceId),
    enabled: groupPickerOpen,
    retry: false,
  });

  const addChannelMutation = useMutation({
    mutationFn: (g: WaGroupInfo) =>
      api.channels.create(workspaceId, {
        type: 'whatsapp_group',
        externalId: g.jid,
        name: g.name,
        active: true,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['channels', workspaceId] });
      notify('Canal adicionado!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao adicionar canal', 'error');
    },
  });

  const updateChannelMutation = useMutation({
    mutationFn: ({
      cid,
      body,
    }: {
      cid: string;
      body: Parameters<typeof api.channels.update>[2];
    }) => api.channels.update(workspaceId, cid, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['channels', workspaceId] });
      setEditingChannel(null);
      notify('Canal atualizado!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar canal', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (cid: string) => api.channels.delete(workspaceId, cid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['channels', workspaceId] });
      notify('Canal removido.', 'info');
    },
  });

  const testMutation = useMutation({
    mutationFn: (cid: string) => api.channels.test(workspaceId, cid),
    onSuccess: () => notify('Mensagem de teste enviada ao grupo!', 'success'),
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro no teste', 'error'),
  });

  function openEditor(ch: ChannelItem) {
    setEditingChannel(ch);
    setScheduleDraft(ChannelScheduleSchema.parse(ch.schedule ?? {}));
    const parsedFilters = ChannelFiltersSchema.parse(ch.filters ?? {});
    setFiltersDraft(parsedFilters);
    setIncludeText(parsedFilters.includeKeywords.join(', '));
    setExcludeText(parsedFilters.excludeKeywords.join(', '));
  }

  function saveEditor() {
    if (!editingChannel) return;
    const nextFilters: ChannelFilters = {
      ...filtersDraft,
      includeKeywords: includeText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      excludeKeywords: excludeText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    updateChannelMutation.mutate({
      cid: editingChannel.id,
      body: {
        schedule: scheduleDraft,
        filters: nextFilters,
      },
    });
  }

  const groupAdminMap = new Map(
    (groupsQuery.data ?? []).map((g) => [g.jid, g.isAdmin]),
  );

  const addTelegramMutation = useMutation({
    mutationFn: () =>
      api.channels.create(workspaceId, {
        type: 'telegram_chat',
        externalId: tgChatId.trim(),
        name: tgName.trim(),
        active: true,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['channels', workspaceId] });
      setTgName('');
      setTgChatId('');
      setTgModalOpen(false);
      notify('Canal do Telegram adicionado!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao adicionar canal Telegram', 'error');
    },
  });

  function handleAddTelegram(e: FormEvent) {
    e.preventDefault();
    if (!tgName.trim() || !tgChatId.trim()) return;
    addTelegramMutation.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Regra anti-ban (Mercado Livre & WhatsApp):</strong> poste apenas em grupos
            próprios onde você é administrador e os membros entraram voluntariamente para receber
            ofertas. Nunca adicione grupos de terceiros como canal de envio.
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-200">Canais de Disparo</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setTgModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Adicionar Canal Telegram</span>
          </Button>
          <Button onClick={() => setGroupPickerOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Adicionar Grupo WhatsApp</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando canais...</div>
      ) : channels.length === 0 ? (
        <Card className="py-10 text-center text-sm text-zinc-400">
          Nenhum canal cadastrado ainda. Conecte o WhatsApp ou configure o Bot do Telegram acima.
        </Card>
      ) : (
        <div className="space-y-3">
          {channels.map((ch) => {
            const isAdmin =
              ch.type === 'whatsapp_group' ? groupAdminMap.get(ch.externalId) : undefined;
            const win = ch.schedule.windows[0];
            return (
              <Card key={ch.id} className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-zinc-100">{ch.name}</span>
                    <Badge tone={ch.type === 'whatsapp_group' ? 'green' : 'blue'}>
                      {ch.type === 'whatsapp_group' ? 'WhatsApp' : 'Telegram'}
                    </Badge>
                    <Badge tone={ch.active ? 'green' : 'neutral'}>
                      {ch.active ? 'Ativo' : 'Pausado'}
                    </Badge>
                    {isAdmin === false && <Badge tone="amber">Não é admin</Badge>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                    <span className="whitespace-nowrap">
                      Intervalo: {ch.schedule.minIntervalMinutes} min (+0–{ch.schedule.jitterMinutes} min)
                    </span>
                    <span className="whitespace-nowrap">Máx/dia: {ch.schedule.maxPerDay}</span>
                    <span className="whitespace-nowrap">Score mín.: {ch.schedule.minDealScore}</span>
                    {win && (
                      <span className="whitespace-nowrap">
                        Janela: {win.start}–{win.end}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Toggle
                    checked={ch.active}
                    onChange={(active) =>
                      updateChannelMutation.mutate({ cid: ch.id, body: { active } })
                    }
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => testMutation.mutate(ch.id)}
                    disabled={testMutation.isPending}
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>Testar</span>
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openEditor(ch)}>
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>Agendamento & Filtros</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => deleteMutation.mutate(ch.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Picker de Grupos do WhatsApp */}
      <Modal
        open={groupPickerOpen}
        onClose={() => setGroupPickerOpen(false)}
        title="Selecionar Grupo do WhatsApp"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400">Grupos encontrados na sessão conectada:</span>
            <Button size="sm" variant="ghost" onClick={() => void groupsQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Atualizar</span>
            </Button>
          </div>

          {groupsQuery.isLoading ? (
            <div className="py-6 text-center text-sm text-zinc-400">Buscando grupos...</div>
          ) : groupsQuery.error ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {groupsQuery.error instanceof ApiError
                ? groupsQuery.error.message
                : 'Conecte o WhatsApp primeiro na aba WhatsApp.'}
            </div>
          ) : (groupsQuery.data ?? []).length === 0 ? (
            <div className="py-6 text-center text-sm text-zinc-400">Nenhum grupo encontrado.</div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {(groupsQuery.data ?? []).map((g) => {
                const alreadyAdded = channels.some((c) => c.externalId === g.jid);
                return (
                  <div
                    key={g.jid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-100">{g.name}</span>
                        {!g.isAdmin && <Badge tone="amber">não é admin</Badge>}
                      </div>
                      <div className="text-xs text-zinc-500">{g.participantCount} participantes</div>
                    </div>
                    <Button
                      size="sm"
                      disabled={alreadyAdded || addChannelMutation.isPending}
                      onClick={() => addChannelMutation.mutate(g)}
                    >
                      {alreadyAdded ? 'Adicionado' : 'Adicionar'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Editor de Schedule e Filtros */}
      <Modal
        open={Boolean(editingChannel)}
        onClose={() => setEditingChannel(null)}
        title={`Configurar canal — ${editingChannel?.name ?? ''}`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Janelas de Envio
            </h3>
            {scheduleDraft.windows.map((win, idx) => (
              <div
                key={idx}
                className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
              >
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((d) => {
                    const selected = win.days.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          const nextDays = selected
                            ? win.days.filter((x) => x !== d.id)
                            : [...win.days, d.id].sort();
                          if (nextDays.length === 0) return;
                          const next = [...scheduleDraft.windows];
                          next[idx] = { ...win, days: nextDays };
                          setScheduleDraft({ ...scheduleDraft, windows: next });
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                          selected
                            ? 'bg-violet-600 text-white'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Início"
                    type="time"
                    value={win.start}
                    onChange={(e) => {
                      const next = [...scheduleDraft.windows];
                      next[idx] = { ...win, start: e.target.value };
                      setScheduleDraft({ ...scheduleDraft, windows: next });
                    }}
                  />
                  <Input
                    label="Fim"
                    type="time"
                    value={win.end}
                    onChange={(e) => {
                      const next = [...scheduleDraft.windows];
                      next[idx] = { ...win, end: e.target.value };
                      setScheduleDraft({ ...scheduleDraft, windows: next });
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Input
              label="Intervalo mín. (min)"
              type="number"
              min={1}
              value={scheduleDraft.minIntervalMinutes}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  minIntervalMinutes: Number(e.target.value) || 1,
                })
              }
            />
            <Input
              label="Jitter aleatório (min)"
              type="number"
              min={0}
              value={scheduleDraft.jitterMinutes}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  jitterMinutes: Number(e.target.value) || 0,
                })
              }
            />
            <Input
              label="Máximo por dia"
              type="number"
              min={1}
              value={scheduleDraft.maxPerDay}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  maxPerDay: Number(e.target.value) || 1,
                })
              }
            />
            <Input
              label="Score mínimo"
              type="number"
              min={0}
              max={100}
              value={scheduleDraft.minDealScore}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  minDealScore: Number(e.target.value) || 0,
                })
              }
            />
            <Input
              label="Desconto mínimo (%)"
              type="number"
              min={0}
              max={100}
              value={scheduleDraft.minDiscount}
              onChange={(e) =>
                setScheduleDraft({
                  ...scheduleDraft,
                  minDiscount: Number(e.target.value) || 0,
                })
              }
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-zinc-300">
              Lojas permitidas (vazio = todas)
            </label>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((pl: Platform) => {
                const active = scheduleDraft.platforms.includes(pl);
                return (
                  <button
                    key={pl}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? scheduleDraft.platforms.filter((p) => p !== pl)
                        : [...scheduleDraft.platforms, pl];
                      setScheduleDraft({ ...scheduleDraft, platforms: next });
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs ${
                      active
                        ? 'border-violet-500 bg-violet-600/20 text-violet-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                    }`}
                  >
                    {PLATFORM_NAMES[pl]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Filtros de Conteúdo
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Incluir palavras (separadas por vírgula)"
                placeholder="Ex: ssd, rtx, monitor"
                value={includeText}
                onChange={(e) => setIncludeText(e.target.value)}
              />
              <Input
                label="Excluir palavras (separadas por vírgula)"
                placeholder="Ex: usado, capa, película"
                value={excludeText}
                onChange={(e) => setExcludeText(e.target.value)}
              />
              <Input
                label="Preço mínimo (R$)"
                type="number"
                min={0}
                value={filtersDraft.minPrice ?? ''}
                onChange={(e) =>
                  setFiltersDraft({
                    ...filtersDraft,
                    minPrice: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
              <Input
                label="Preço máximo (R$)"
                type="number"
                min={0}
                value={filtersDraft.maxPrice ?? ''}
                onChange={(e) =>
                  setFiltersDraft({
                    ...filtersDraft,
                    maxPrice: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditingChannel(null)}>
              Cancelar
            </Button>
            <Button onClick={saveEditor} disabled={updateChannelMutation.isPending}>
              {updateChannelMutation.isPending ? 'Salvando...' : 'Salvar Canal'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Adicionar Canal Telegram */}
      <Modal
        open={tgModalOpen}
        onClose={() => setTgModalOpen(false)}
        title="Adicionar Canal / Grupo do Telegram"
      >
        <form onSubmit={handleAddTelegram} className="space-y-4">
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">
            Configure o token do seu bot na página <strong>Telegram</strong> e adicione o bot como{' '}
            <strong>administrador</strong> do canal/grupo para poder publicar mensagens.
          </div>
          <Input
            label="Nome do canal"
            placeholder="Ex: Canal Ofertas Tech"
            value={tgName}
            onChange={(e) => setTgName(e.target.value)}
            required
          />
          <Input
            label="@canal ou Chat ID (-100...)"
            placeholder="@ofertas_tech ou -1001234567890"
            value={tgChatId}
            onChange={(e) => setTgChatId(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setTgModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={addTelegramMutation.isPending}>
              {addTelegramMutation.isPending ? 'Adicionando...' : 'Adicionar Canal'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
