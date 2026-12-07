import {
  PLATFORMS,
  PLATFORM_NAMES,
  SourceFiltersSchema,
  type Platform,
  type RewriteMode,
  type SourceFilters,
} from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type SourceItem, type WaGroupInfo } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select } from '../ui/Field.js';
import { Modal } from '../ui/Modal.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

const REWRITE_LABELS: Record<RewriteMode, string> = {
  keep_text: 'Manter texto original',
  template: 'Template do workspace',
  ai: 'IA (Gemini)',
};

export function SourcesTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [waModalOpen, setWaModalOpen] = useState(false);
  const [tgModalOpen, setTgModalOpen] = useState(false);
  const [tgExternalId, setTgExternalId] = useState('');
  const [tgName, setTgName] = useState('');

  const [editingSource, setEditingSource] = useState<SourceItem | null>(null);
  const [rewriteDraft, setRewriteDraft] = useState<RewriteMode>('keep_text');
  const [autoApproveDraft, setAutoApproveDraft] = useState(false);
  const [filtersDraft, setFiltersDraft] = useState<SourceFilters>(
    SourceFiltersSchema.parse({}),
  );
  const [includeText, setIncludeText] = useState('');
  const [excludeText, setExcludeText] = useState('');

  const { data: sources = [], isLoading } = useQuery({
    queryKey: ['sources', workspaceId],
    queryFn: () => api.sources.list(workspaceId),
  });

  const waGroupsQuery = useQuery({
    queryKey: ['wa-groups', workspaceId],
    queryFn: () => api.wa.groups(workspaceId),
    enabled: waModalOpen,
    retry: false,
  });

  const tgDialogsQuery = useQuery({
    queryKey: ['telegram-dialogs'],
    queryFn: api.telegram.dialogs,
    enabled: tgModalOpen,
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: (body: Parameters<typeof api.sources.create>[1]) =>
      api.sources.create(workspaceId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
      setTgExternalId('');
      setTgName('');
      setTgModalOpen(false);
      notify('Fonte de espelhamento adicionada!', 'success');
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao adicionar fonte', 'error'),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      sid,
      body,
    }: {
      sid: string;
      body: Parameters<typeof api.sources.update>[2];
    }) => api.sources.update(workspaceId, sid, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
      setEditingSource(null);
      notify('Fonte atualizada!', 'success');
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar fonte', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (sid: string) => api.sources.delete(workspaceId, sid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
      notify('Fonte removida.', 'info');
    },
  });

  function openEditor(src: SourceItem) {
    setEditingSource(src);
    setRewriteDraft(src.rewriteMode);
    setAutoApproveDraft(src.autoApprove);
    const parsed = SourceFiltersSchema.parse(src.filters ?? {});
    setFiltersDraft(parsed);
    setIncludeText(parsed.includeKeywords.join(', '));
    setExcludeText(parsed.excludeKeywords.join(', '));
  }

  function saveEditor() {
    if (!editingSource) return;
    updateMutation.mutate({
      sid: editingSource.id,
      body: {
        rewriteMode: rewriteDraft,
        autoApprove: autoApproveDraft,
        filters: {
          ...filtersDraft,
          includeKeywords: includeText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          excludeKeywords: excludeText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      },
    });
  }

  function handleAddWa(g: WaGroupInfo) {
    createMutation.mutate({
      type: 'whatsapp_group',
      externalId: g.jid,
      name: g.name,
      active: true,
      rewriteMode: 'keep_text',
    });
  }

  function handleAddTgManual(e: FormEvent) {
    e.preventDefault();
    if (!tgExternalId.trim() || !tgName.trim()) return;
    createMutation.mutate({
      type: 'telegram_channel',
      externalId: tgExternalId.trim(),
      name: tgName.trim(),
      active: true,
      rewriteMode: 'keep_text',
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-200">
        <div className="flex items-start gap-2.5">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
          <div>
            <strong>Somente leitura (anti-ban):</strong> o bot apenas lê mensagens recebidas nas
            fontes cadastradas, extrai o produto, gera o seu próprio link de afiliado e cria uma
            oferta neste workspace. Ele <strong>nunca posta</strong> nos grupos monitorados.
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-200">Fontes de Espelhamento</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setWaModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Monitorar Grupo WhatsApp</span>
          </Button>
          <Button onClick={() => setTgModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Monitorar Canal Telegram</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando fontes...</div>
      ) : sources.length === 0 ? (
        <Card className="py-10 text-center text-sm text-zinc-400">
          Nenhuma fonte configurada ainda. Adicione um grupo WhatsApp ou canal do Telegram para
          espelhar ofertas automaticamente.
        </Card>
      ) : (
        <div className="space-y-3">
          {sources.map((src) => (
            <Card
              key={src.id}
              className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-zinc-100">{src.name}</span>
                  <Badge tone={src.type === 'whatsapp_group' ? 'green' : 'blue'}>
                    {src.type === 'whatsapp_group' ? 'WhatsApp' : 'Telegram'}
                  </Badge>
                  <Badge tone="violet">{REWRITE_LABELS[src.rewriteMode]}</Badge>
                  {src.autoApprove && <Badge tone="amber">Auto-aprovar</Badge>}
                </div>
                <div className="text-xs text-zinc-400">
                  ID: <code className="break-all">{src.externalId}</code> · Links extras:{' '}
                  {src.filters.unsupportedLinks === 'remove_link'
                    ? 'Remover da mensagem'
                    : 'Descartar mensagem'}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Toggle
                  checked={src.active}
                  onChange={(active) =>
                    updateMutation.mutate({ sid: src.id, body: { active } })
                  }
                />
                <Button size="sm" variant="secondary" onClick={() => openEditor(src)}>
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>Regras & Filtros</span>
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => deleteMutation.mutate(src.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Modal Adicionar Grupo WA */}
      <Modal
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        title="Monitorar Grupo do WhatsApp (somente leitura)"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400">
              Somente leitura — o bot nunca posta no grupo monitorado.
            </span>
            <Button size="sm" variant="ghost" onClick={() => void waGroupsQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Atualizar</span>
            </Button>
          </div>

          {waGroupsQuery.isLoading ? (
            <div className="py-6 text-center text-sm text-zinc-400">Buscando grupos...</div>
          ) : waGroupsQuery.error ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {waGroupsQuery.error instanceof ApiError
                ? waGroupsQuery.error.message
                : 'Conecte o WhatsApp primeiro na aba WhatsApp.'}
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {(waGroupsQuery.data ?? []).map((g) => {
                const added = sources.some(
                  (s) => s.type === 'whatsapp_group' && s.externalId === g.jid,
                );
                return (
                  <div
                    key={g.jid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-zinc-100">{g.name}</div>
                      <div className="text-xs text-zinc-500">{g.participantCount} participantes</div>
                    </div>
                    <Button
                      size="sm"
                      disabled={added || createMutation.isPending}
                      onClick={() => handleAddWa(g)}
                    >
                      {added ? 'Monitorado' : 'Monitorar'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Adicionar Canal Telegram */}
      <Modal
        open={tgModalOpen}
        onClose={() => setTgModalOpen(false)}
        title="Monitorar Canal do Telegram"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          {tgDialogsQuery.data && tgDialogsQuery.data.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-400">
                Canais da sua conta Telegram conectada:
              </div>
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {tgDialogsQuery.data.map((d) => {
                  const extId = d.username ?? d.id;
                  const added = sources.some(
                    (s) =>
                      s.type === 'telegram_channel' &&
                      (s.externalId === d.id || s.externalId === d.username),
                  );
                  return (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-100">{d.title}</div>
                        <div className="text-xs text-zinc-500">
                          {d.username ?? d.id}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        disabled={added || createMutation.isPending}
                        onClick={() =>
                          createMutation.mutate({
                            type: 'telegram_channel',
                            externalId: extId,
                            name: d.title,
                            active: true,
                            rewriteMode: 'keep_text',
                          })
                        }
                      >
                        {added ? 'Monitorado' : 'Monitorar'}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleAddTgManual} className="space-y-3 border-t border-zinc-800 pt-3">
            <div className="text-xs font-medium text-zinc-400">Ou informe manualmente:</div>
            <Input
              label="Nome de identificação"
              placeholder="Ex: Canal Ofertas Tech"
              value={tgName}
              onChange={(e) => setTgName(e.target.value)}
              required
            />
            <Input
              label="@username ou ID numérico (-100...)"
              placeholder="@ofertas_exemplo ou -1001234567890"
              value={tgExternalId}
              onChange={(e) => setTgExternalId(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setTgModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                Adicionar Canal
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Modal Editar Regras & Filtros */}
      <Modal
        open={Boolean(editingSource)}
        onClose={() => setEditingSource(null)}
        title={`Configurar fonte — ${editingSource?.name ?? ''}`}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <Select<RewriteMode>
            label="Modo de reescrita"
            value={rewriteDraft}
            onChange={setRewriteDraft}
            options={[
              {
                value: 'keep_text',
                label: 'Manter texto original',
                description: 'Troca só o link e adiciona #publi',
              },
              {
                value: 'template',
                label: 'Template do workspace',
                description: 'Reformata com o template configurado',
              },
              {
                value: 'ai',
                label: 'Reescrever com IA (Gemini)',
                description: 'Gera novo gancho/descrição',
              },
            ]}
          />

          <Toggle
            label="Auto-aprovar ofertas espelhadas"
            description="Quando ativo, ofertas com preço válido entram direto na fila de envio."
            checked={autoApproveDraft}
            onChange={setAutoApproveDraft}
          />

          <Select<SourceFilters['unsupportedLinks']>
            label="Quando houver links de lojas não suportadas ou convites extras"
            value={filtersDraft.unsupportedLinks}
            onChange={(v) =>
              setFiltersDraft({
                ...filtersDraft,
                unsupportedLinks: v,
              })
            }
            hint="Escolha entre descartar mensagens que contenham links extras/convites de outros grupos ou apenas removê-los."
            options={[
              { value: 'drop_message', label: 'Descartar mensagem inteira' },
              { value: 'remove_link', label: 'Remover links extras e manter o produto' },
            ]}
          />

          <div>
            <label className="mb-2 block text-xs font-medium text-zinc-300">
              Lojas permitidas (vazio = todas)
            </label>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((pl: Platform) => {
                const active = filtersDraft.platforms.includes(pl);
                return (
                  <button
                    key={pl}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? filtersDraft.platforms.filter((p) => p !== pl)
                        : [...filtersDraft.platforms, pl];
                      setFiltersDraft({ ...filtersDraft, platforms: next });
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

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Incluir palavras"
              placeholder="Ex: ssd, monitor"
              value={includeText}
              onChange={(e) => setIncludeText(e.target.value)}
            />
            <Input
              label="Excluir palavras"
              placeholder="Ex: usado, sorteio"
              value={excludeText}
              onChange={(e) => setExcludeText(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditingSource(null)}>
              Cancelar
            </Button>
            <Button onClick={saveEditor} disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Salvando...' : 'Salvar Fonte'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
