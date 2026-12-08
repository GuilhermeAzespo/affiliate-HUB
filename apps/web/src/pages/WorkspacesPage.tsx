import { WORKSPACE_PRESETS, type WorkspacePresetId } from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Download, Edit3, Plus, RefreshCw, Save, Trash2, Upload, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Card } from '../components/ui/Card.js';
import { Input, Select } from '../components/ui/Field.js';
import { Modal } from '../components/ui/Modal.js';
import { useToast } from '../components/ui/Toast.js';
import { Toggle } from '../components/ui/Toggle.js';
import { api, ApiError, type WorkspaceItem } from '../lib/api.js';

const PRESET_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#e11d48', '#0891b2'];

export function WorkspacesPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<WorkspaceItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(PRESET_COLORS[0]);
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceItem | null>(null);
  const [preset, setPreset] = useState<WorkspacePresetId>('tech');
  const [name, setName] = useState(WORKSPACE_PRESETS.tech.defaultName);
  const [color, setColor] = useState(WORKSPACE_PRESETS.tech.defaultColor);
  const [reuseAccounts, setReuseAccounts] = useState(true);
  const [sourceWorkspaceId, setSourceWorkspaceId] = useState('');
  const [exportingBackup, setExportingBackup] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Erro devolvido pelo callback OAuth do Mercado Livre
  useEffect(() => {
    const mlError = searchParams.get('mlError');
    if (mlError) {
      notify(`Mercado Livre: ${mlError}`, 'error');
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: workspaces = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.workspaces.list,
  });

  const effectiveSourceId = sourceWorkspaceId || workspaces[0]?.id || '';

  function openCreateModal() {
    setPreset('tech');
    setName(WORKSPACE_PRESETS.tech.defaultName);
    setColor(WORKSPACE_PRESETS.tech.defaultColor);
    setReuseAccounts(workspaces.length > 0);
    setSourceWorkspaceId(workspaces[0]?.id ?? '');
    setCreateOpen(true);
  }

  function handleSelectPreset(nextPreset: WorkspacePresetId) {
    const def = WORKSPACE_PRESETS[nextPreset];
    const isAutoName =
      !name.trim() || Object.values(WORKSPACE_PRESETS).some((p) => p.defaultName === name.trim());
    setPreset(nextPreset);
    setColor(def.defaultColor);
    if (isAutoName) {
      setName(def.defaultName);
    }
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api.workspaces.create({
        name: name.trim(),
        color,
        preset,
        ...(reuseAccounts && effectiveSourceId
          ? { copyPlatformsFromWorkspaceId: effectiveSourceId }
          : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setName('');
      setCreateOpen(false);
      notify(
        preset === 'blank'
          ? 'Workspace criado com sucesso!'
          : 'Workspace criado com regras e template configurados!',
        'success',
      );
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao criar workspace', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.workspaces.delete(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setDeleteTarget(null);
      notify('Workspace excluído.', 'info');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao excluir workspace', 'error');
    },
  });

  function openEditModal(ws: WorkspaceItem) {
    setEditTarget(ws);
    setEditName(ws.name);
    setEditColor(ws.color || PRESET_COLORS[0]);
  }

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('Workspace inválido');
      return api.workspaces.update(editTarget.id, {
        name: editName.trim(),
        color: editColor,
      });
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      void queryClient.invalidateQueries({ queryKey: ['workspace', updated.id] });
      setEditTarget(null);
      notify('Workspace atualizado!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar workspace', 'error');
    },
  });

  function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editName.trim() || !editTarget) return;
    updateMutation.mutate();
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate();
  }

  const importMutation = useMutation({
    mutationFn: (raw: unknown) => api.backup.import(raw),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      notify(`${res.workspacesRestored} workspace(s) restaurado(s) do backup!`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao importar backup', 'error');
    },
  });

  async function handleExportBackup() {
    setExportingBackup(true);
    try {
      const snapshot = await api.backup.export();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `afiliadohub-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Backup baixado com sucesso!', 'success');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Erro ao exportar backup', 'error');
    } finally {
      setExportingBackup(false);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      importMutation.mutate(parsed);
    } catch {
      notify('Arquivo JSON de backup inválido.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Workspaces</h1>
          <p className="text-sm text-zinc-400">
            Cada workspace isola um nicho, suas contas de afiliado, grupos e sessão do WhatsApp.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={importMutation.isPending}
            onClick={() => importInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{importMutation.isPending ? 'Restaurando...' : 'Importar Backup'}</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={exportingBackup}
            onClick={() => void handleExportBackup()}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingBackup ? 'Exportando...' : 'Exportar Backup'}</span>
          </Button>
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>Novo Workspace</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando workspaces...</div>
      ) : error ? (
        <Card className="space-y-3 border-rose-500/30 bg-rose-500/5 py-10 text-center">
          <p className="text-sm text-rose-300">
            Falha ao carregar workspaces:{' '}
            {error instanceof Error ? error.message : 'erro de comunicação'}
          </p>
          <div className="flex justify-center">
            <Button size="sm" variant="secondary" disabled={isFetching} onClick={() => void refetch()}>
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              <span>Tentar novamente</span>
            </Button>
          </div>
        </Card>
      ) : workspaces.length === 0 ? (
        <Card className="py-12 text-center">
          <p className="text-sm text-zinc-400">Nenhum workspace cadastrado ainda.</p>
          <Button className="mt-4" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>Criar primeiro workspace</span>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {workspaces.map((ws) => (
            <Card key={ws.id} className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: ws.color }}
                    />
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold text-zinc-100">{ws.name}</h2>
                      <div className="text-xs text-zinc-500">/{ws.slug}</div>
                    </div>
                  </div>
                  <Badge tone={ws.waStatus === 'connected' ? 'green' : ws.waStatus === 'qr' ? 'amber' : 'neutral'}>
                    {ws.waStatus === 'connected' ? (
                      <Wifi className="h-3 w-3" />
                    ) : (
                      <WifiOff className="h-3 w-3" />
                    )}
                    <span>
                      {ws.waStatus === 'connected'
                        ? 'WA Conectado'
                        : ws.waStatus === 'qr'
                          ? 'Aguardando QR'
                          : ws.waStatus === 'connecting'
                            ? 'Conectando'
                            : 'WA Desconectado'}
                    </span>
                  </Badge>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-zinc-950/70 p-3 text-center">
                  <div>
                    <div className="text-lg font-bold text-zinc-100">{ws.pendingCount}</div>
                    <div className="text-[11px] text-zinc-500">Pendentes</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold text-brand-300">{ws.approvedCount}</div>
                    <div className="text-[11px] text-zinc-500">Na Fila</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold text-emerald-300">{ws.sentToday}</div>
                    <div className="text-[11px] text-zinc-500">Hoje</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setDeleteTarget(ws)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Excluir</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditModal(ws)}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar</span>
                  </Button>
                </div>

                <Link
                  to={`/workspaces/${ws.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  <span>Gerenciar</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo Workspace"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">
              Modelo inicial (regras de busca + template prontos)
            </label>
            <div className="grid gap-2">
              {(['tech', 'casa', 'natal', 'blank'] as const).map((pid) => {
                const item = WORKSPACE_PRESETS[pid];
                const selected = preset === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => handleSelectPreset(pid)}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-brand-500 bg-brand-600/15 ring-1 ring-brand-500/40'
                        : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{item.label}</span>
                      {item.rules.length > 0 && (
                        <Badge tone={selected ? 'violet' : 'neutral'}>
                          {item.rules.length} regras
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">{item.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <Input
            label="Nome do nicho / workspace"
            placeholder="Ex: Tech & Hardware"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          {workspaces.length > 0 && (
            <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
              <Toggle
                label="Reaproveitar contas de afiliado (Shopee, KaBuM!, ML...)"
                description="Copia automaticamente as chaves e tags de afiliado já salvas para o novo workspace."
                checked={reuseAccounts}
                onChange={setReuseAccounts}
              />
              {reuseAccounts && workspaces.length > 1 && (
                <Select
                  label="Copiar credenciais de"
                  value={effectiveSourceId}
                  onChange={setSourceWorkspaceId}
                  options={workspaces.map((ws) => ({
                    value: ws.id,
                    label: ws.name,
                  }))}
                />
              )}
            </div>
          )}

          <div>
            <label className="mb-2 block text-xs font-medium text-zinc-300">Cor</label>
            <div className="flex gap-2">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-7 w-7 rounded-full border-2 ${
                    color === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Criando...' : 'Criar Workspace'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Editar Workspace"
      >
        <form onSubmit={handleEdit} className="space-y-4">
          <Input
            label="Nome do workspace"
            placeholder="Ex: Tech & Hardware"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
            autoFocus
          />

          <div>
            <label className="mb-2 block text-xs font-medium text-zinc-300">Cor</label>
            <div className="flex gap-2">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setEditColor(c)}
                  className={`h-7 w-7 rounded-full border-2 ${
                    editColor === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={updateMutation.isPending || !editName.trim()}>
              <Save className="h-4 w-4" />
              <span>{updateMutation.isPending ? 'Salvando...' : 'Salvar'}</span>
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Confirmar exclusão"
      >
        <p className="text-sm text-zinc-300">
          Deseja excluir o workspace <strong>{deleteTarget?.name}</strong>? Todas as ofertas, canais,
          regras de busca e a sessão do WhatsApp deste nicho serão removidos.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            disabled={deleteMutation.isPending}
            onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
          >
            {deleteMutation.isPending ? 'Excluindo...' : 'Excluir definitivamente'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
