import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, Trash2, Wifi, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Card } from '../components/ui/Card.js';
import { Input } from '../components/ui/Field.js';
import { Modal } from '../components/ui/Modal.js';
import { useToast } from '../components/ui/Toast.js';
import { api, ApiError, type WorkspaceItem } from '../lib/api.js';

const PRESET_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#e11d48', '#0891b2'];

export function WorkspacesPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceItem | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#7c3aed');
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const { data: workspaces = [], isLoading } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.workspaces.list,
  });

  const createMutation = useMutation({
    mutationFn: () => api.workspaces.create({ name: name.trim(), color }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setName('');
      setCreateOpen(false);
      notify('Workspace criado com sucesso!', 'success');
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

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate();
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
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Novo Workspace</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando workspaces...</div>
      ) : workspaces.length === 0 ? (
        <Card className="py-12 text-center">
          <p className="text-sm text-zinc-400">Nenhum workspace cadastrado ainda.</p>
          <Button className="mt-4" onClick={() => setCreateOpen(true)}>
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
                    <div className="text-lg font-bold text-violet-300">{ws.approvedCount}</div>
                    <div className="text-[11px] text-zinc-500">Na Fila</div>
                  </div>
                  <div>
                    <div className="text-lg font-bold text-emerald-300">{ws.sentToday}</div>
                    <div className="text-[11px] text-zinc-500">Hoje</div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTarget(ws)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Excluir</span>
                </Button>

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

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Novo Workspace">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Nome do nicho / workspace"
            placeholder="Ex: Tech & Hardware"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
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
