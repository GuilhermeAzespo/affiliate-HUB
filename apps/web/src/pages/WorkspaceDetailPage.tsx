import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BellRing,
  Cog,
  CopyCheck,
  FileText,
  Inbox,
  Plug,
  QrCode,
  Radio,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../components/ui/Badge.js';
import { Tabs, type TabOption } from '../components/ui/Tabs.js';
import { ChannelsTab } from '../components/workspace/ChannelsTab.js';
import { OffersTab } from '../components/workspace/OffersTab.js';
import { PlatformsTab } from '../components/workspace/PlatformsTab.js';
import { SearchRulesTab } from '../components/workspace/SearchRulesTab.js';
import { SettingsTab } from '../components/workspace/SettingsTab.js';
import { SourcesTab } from '../components/workspace/SourcesTab.js';
import { TemplateAiTab } from '../components/workspace/TemplateAiTab.js';
import { WatchlistTab } from '../components/workspace/WatchlistTab.js';
import { WhatsappTab } from '../components/workspace/WhatsappTab.js';
import { api } from '../lib/api.js';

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

export function WorkspaceDetailPage() {
  const { id = '' } = useParams();
  const [activeTab, setActiveTab] = useState<TabId>('offers');

  const { data: workspace, isLoading, error } = useQuery({
    queryKey: ['workspace', id],
    queryFn: () => api.workspaces.get(id),
    enabled: Boolean(id),
  });

  if (isLoading) {
    return <div className="text-sm text-zinc-400">Carregando workspace...</div>;
  }

  if (error || !workspace) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">Workspace não encontrado.</p>
        <Link to="/workspaces" className="text-sm text-violet-400 hover:underline">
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
          <div className="flex items-center gap-3">
            <span
              className="h-4 w-4 rounded-full"
              style={{ backgroundColor: workspace.color }}
            />
            <h1 className="text-2xl font-bold tracking-tight">{workspace.name}</h1>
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
    </div>
  );
}
