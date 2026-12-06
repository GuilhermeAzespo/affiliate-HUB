import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, RefreshCw, Save, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api.js';
import { useLiveEvents } from '../../lib/ws.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input } from '../ui/Field.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

export function WhatsappTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [liveQrDataUrl, setLiveQrDataUrl] = useState<string | null>(null);

  const { data: wa, refetch } = useQuery({
    queryKey: ['wa-status', workspaceId],
    queryFn: () => api.wa.status(workspaceId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'connecting' || status === 'qr' ? 3000 : false;
    },
  });

  useLiveEvents(true, {
    onQr: (evt) => {
      if (evt.workspaceId === workspaceId && evt.qrDataUrl) {
        setLiveQrDataUrl(evt.qrDataUrl);
      }
    },
  });

  const [dailySendCap, setDailySendCap] = useState(300);
  const [warmup, setWarmup] = useState(false);

  useEffect(() => {
    if (wa) {
      setDailySendCap(wa.dailySendCap);
      setWarmup(wa.warmup);
      if (wa.status === 'connected' || wa.status === 'disconnected') {
        setLiveQrDataUrl(null);
      }
    }
  }, [wa]);

  const connectMutation = useMutation({
    mutationFn: () => api.wa.connect(workspaceId),
    onSuccess: () => {
      void refetch();
      notify('Iniciando conexão WhatsApp...', 'info');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao conectar', 'error'),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api.wa.disconnect(workspaceId),
    onSuccess: () => {
      setLiveQrDataUrl(null);
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      notify('Sessão WhatsApp desconectada.', 'info');
    },
  });

  const settingsMutation = useMutation({
    mutationFn: () => api.wa.updateSettings(workspaceId, { dailySendCap, warmup }),
    onSuccess: () => {
      void refetch();
      notify('Limites de envio salvos!', 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao salvar', 'error'),
  });

  const qrToRender = liveQrDataUrl ?? wa?.qrDataUrl ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold">Conexão WhatsApp</h3>
            <p className="text-xs text-zinc-400">Sessão dedicada Baileys para este workspace.</p>
          </div>
          <Badge
            tone={
              wa?.status === 'connected'
                ? 'green'
                : wa?.status === 'qr' || wa?.status === 'connecting'
                  ? 'amber'
                  : 'neutral'
            }
          >
            {wa?.status === 'connected' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span>{wa?.status ?? 'disconnected'}</span>
          </Badge>
        </div>

        {wa?.phone && (
          <div className="text-xs text-zinc-300">
            Número conectado: <strong className="font-mono">+{wa.phone}</strong>
          </div>
        )}

        {qrToRender && wa?.status !== 'connected' && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-zinc-800 bg-white p-4">
            <img src={qrToRender} alt="QR Code WhatsApp" className="h-56 w-56" />
            <span className="text-xs font-medium text-zinc-800">
              Abra o WhatsApp &gt; Aparelhos conectados &gt; Conectar aparelho
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {wa?.status !== 'connected' && (
            <Button onClick={() => connectMutation.mutate()} disabled={connectMutation.isPending}>
              <QrCode className="h-4 w-4" />
              <span>{wa?.status === 'qr' ? 'Gerar novo QR' : 'Conectar WhatsApp'}</span>
            </Button>
          )}
          {wa?.status !== 'disconnected' && (
            <Button
              variant="danger"
              onClick={() => disconnectMutation.mutate()}
              disabled={disconnectMutation.isPending}
            >
              Desconectar
            </Button>
          )}
          <Button variant="ghost" onClick={() => void refetch()}>
            <RefreshCw className="h-4 w-4" />
            <span>Atualizar</span>
          </Button>
        </div>
      </Card>

      <Card className="space-y-4">
        <div>
          <h3 className="text-base font-semibold">Proteção Anti-Ban</h3>
          <p className="text-xs text-zinc-400">
            Controle de volume diário e modo aquecimento para números novos.
          </p>
        </div>

        <Toggle
          label="Modo Warmup (aquecimento)"
          description="Limita automaticamente a sessão a no máximo 50 mensagens por dia."
          checked={warmup}
          onChange={setWarmup}
        />

        <Input
          label="Limite diário padrão (mensagens/dia)"
          type="number"
          min={10}
          max={1000}
          value={dailySendCap}
          onChange={(e) => setDailySendCap(Number(e.target.value) || 300)}
          hint="O limite horário de segurança (60/hora) permanece ativo sempre."
        />

        <Button
          onClick={() => settingsMutation.mutate()}
          disabled={settingsMutation.isPending}
        >
          <Save className="h-4 w-4" />
          <span>Salvar Limites</span>
        </Button>
      </Card>
    </div>
  );
}
