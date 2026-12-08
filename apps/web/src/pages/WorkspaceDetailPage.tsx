import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BellRing,
  Cog,
  CopyCheck,
  Edit3,
  FileText,
  Inbox,
  Plug,
  QrCode,
  Radio,
  Save,
  Search,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Input } from '../components/ui/Field.js';
import { Modal } from '../components/ui/Modal.js';
import { Tabs, type TabOption } from '../components/ui/Tabs.js';
import { useToast } from '../components/ui/Toast.js';
import { ChannelsTab } from '../components/workspace/ChannelsTab.js';
import { OffersTab } from '../components/workspace/OffersTab.js';
import { PlatformsTab } from '../components/workspace/PlatformsTab.js';
import { SearchRulesTab } from '../components/workspace/SearchRulesTab.js';
import { SettingsTab } from '../components/workspace/SettingsTab.js';
import { SourcesTab } from '../components/workspace/SourcesTab.js';
import { TemplateAiTab } from '../components/workspace/TemplateAiTab.js';
import { WatchlistTab } from '../components/workspace/WatchlistTab.js';
import { WhatsappTab } from '../components/workspace/WhatsappTab.js';
import { api, ApiError } from '../lib/api.js';

const PRESET_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#e11d48', '#0891b2'];

type TabId =
  | 'offers'
  | 'channels'
  | 'sources'
  | 'rules'
  | 'watchlist'
  | 'platforms'
  | 'whatsapp'
  | 'template'
  | 'settings';

const TAB_IDS: TabId[] = [
  'offers',
  'channels',
  'sources',
  'rules',
  'watchlist',
  'platforms',
  'whatsapp',
  'template',
  'settings',
];

export function WorkspaceDetailPage() {
  const { id = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') as TabId | null;
  const [activeTab, setActiveTab] = useState<TabId>(
    initialTab && TAB_IDS.includes(initialTab) ? initialTab : 'offers',
  );
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(PRESET_COLORS[0]);
  const { notify } = useToast();
  const queryClient = useQueryClient();

  // Retorno do OAuth do Mercado Livre (?tab=platforms&ml=connected)
  useEffect(() => {
    if (searchParams.get('ml') === 'connected') {
      notify('API oficial do Mercado Livre conectada!', 'success');
      void queryClient.invalidateQueries({ queryKey: ['ml-api', id] });
      void queryClient.invalidateQueries({ queryKey: ['platforms', id] });
    }
    if (searchParams.has('tab') || searchParams.has('ml')) {
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: workspace, isLoading, error } = useQuery({
    queryKey: ['workspace', id],
    queryFn: () => api.workspaces.get(id),
    enabled: Boolean(id),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      api.workspaces.update(id, {
        name: editName.trim(),
        color: editColor,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', id] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setEditOpen(false);
      notify('Workspace atualizado!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar workspace', 'error');
    },
  });

  function openEditModal() {
    if (!workspace) return;
    setEditName(workspace.name);
    setEditColor(workspace.color || PRESET_COLORS[0]);
    setEditOpen(true);
  }

  function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editName.trim()) return;
    updateMutation.mutate();
  }

  if (isLoading) {
    return <div className="text-sm text-zinc-400">Carregando workspace...</div>;
  }

  if (error || !workspace) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">Workspace não encontrado.</p>
        <Link to="/workspaces" className="text-sm text-brand-400 hover:underline">
          Voltar para Workspaces
        </Link>
      </div>
    );
  }

  const tabs: TabOption<TabId>[] = [
    { id: 'offers', label: 'Ofertas', icon: <Inbox className="h-4 w-4" /> },
    { id: 'channels', label: 'Canais', icon: <Radio className="h-4 w-4" /> },
    { id: 'sources', label: 'Espelhamento', icon: <CopyCheck className="h-4 w-4" /> },
    { id: 'rules', label: 'Regras de Busca', icon: <Search className="h-4 w-4" /> },
    { id: 'watchlist', label: 'Watchlist', icon: <BellRing className="h-4 w-4" /> },
    { id: 'platforms', label: 'Plataformas', icon: <Plug className="h-4 w-4" /> },
    { id: 'whatsapp', label: 'WhatsApp', icon: <QrCode className="h-4 w-4" /> },
    { id: 'template', label: 'Template & IA', icon: <FileText className="h-4 w-4" /> },
    { id: 'settings', label: 'Configurações', icon: <Cog className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to="/workspaces"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Todos os workspaces</span>
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="h-4 w-4 rounded-full"
              style={{ backgroundColor: workspace.color }}
            />
            <h1 className="text-2xl font-bold tracking-tight">{workspace.name}</h1>
            <Button
              variant="ghost"
              size="sm"
              onClick={openEditModal}
              title="Editar nome e cor do workspace"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Editar</span>
            </Button>
            {workspace.settings.paused && <Badge tone="amber">Pausado</Badge>}
          </div>
          <Badge tone={workspace.waStatus === 'connected' ? 'green' : 'neutral'}>
            WhatsApp: {workspace.waStatus}
          </Badge>
        </div>
      </div>

      <Tabs tabs={tabs} active={activeTab} onChange={setActiveTab} />

      <div>
        {activeTab === 'offers' && <OffersTab workspaceId={workspace.id} workspace={workspace} />}
        {activeTab === 'channels' && <ChannelsTab workspaceId={workspace.id} />}
        {activeTab === 'sources' && <SourcesTab workspaceId={workspace.id} />}
        {activeTab === 'rules' && <SearchRulesTab workspaceId={workspace.id} />}
        {activeTab === 'watchlist' && <WatchlistTab workspaceId={workspace.id} />}
        {activeTab === 'platforms' && <PlatformsTab workspaceId={workspace.id} />}
        {activeTab === 'whatsapp' && <WhatsappTab workspaceId={workspace.id} />}
        {activeTab === 'template' && <TemplateAiTab workspace={workspace} />}
        {activeTab === 'settings' && <SettingsTab workspace={workspace} />}
      </div>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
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
            <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={updateMutation.isPending || !editName.trim()}>
              <Save className="h-4 w-4" />
              <span>{updateMutation.isPending ? 'Salvando...' : 'Salvar'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
