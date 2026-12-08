import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  PlugZap,
  Save,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input } from '../ui/Field.js';
import { useToast } from '../ui/Toast.js';

/**
 * Conexão OAuth com a API oficial do Mercado Livre.
 * Com ela, os dados de produto (preço, imagem, título) vêm da API — sem raspar o site —
 * e a Watchlist de ML passa a funcionar.
 */
export function MlOfficialApiCard({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [customRedirect, setCustomRedirect] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [showManual, setShowManual] = useState(false);

  const { data: status } = useQuery({
    queryKey: ['ml-api', workspaceId],
    queryFn: () => api.platforms.mlApiStatus(workspaceId),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['ml-api', workspaceId] });
    void queryClient.invalidateQueries({ queryKey: ['platforms', workspaceId] });
  };
  const onError = (fallback: string) => (err: unknown) =>
    notify(err instanceof ApiError ? err.message : fallback, 'error');

  const saveAppMutation = useMutation({
    mutationFn: () =>
      api.platforms.upsert(workspaceId, 'mercadolivre', {
        credentials: {
          ...(clientId.trim() ? { mlClientId: clientId.trim() } : {}),
          ...(clientSecret.trim() ? { mlClientSecret: clientSecret.trim() } : {}),
        },
        ...(customRedirect.trim() ? { config: { mlRedirectUri: customRedirect.trim() } } : {}),
      }),
    onSuccess: () => {
      invalidate();
      setClientId('');
      setClientSecret('');
      notify('Dados do app salvos. Agora clique em "Conectar com Mercado Livre".', 'success');
    },
    onError: onError('Erro ao salvar o app'),
  });

  const connectMutation = useMutation({
    mutationFn: () => api.platforms.mlOAuthStart(workspaceId),
    onSuccess: (res) => {
      window.open(res.url, '_blank', 'noopener');
      setShowManual(true);
    },
    onError: onError('Erro ao iniciar conexão'),
  });

  const completeMutation = useMutation({
    mutationFn: () => api.platforms.mlOAuthComplete(workspaceId, manualUrl.trim()),
    onSuccess: (res) => {
      invalidate();
      setManualUrl('');
      setShowManual(false);
      notify(`Conectado como ${res.nickname}!`, 'success');
    },
    onError: onError('Erro ao concluir conexão'),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api.platforms.mlOAuthDisconnect(workspaceId),
    onSuccess: () => {
      invalidate();
      notify('API do Mercado Livre desconectada neste workspace.', 'info');
    },
    onError: onError('Erro ao desconectar'),
  });

  const redirectUri = status?.redirectUri ?? null;

  async function copyRedirect() {
    if (!redirectUri) return;
    await navigator.clipboard.writeText(redirectUri).catch(() => {});
    notify('Redirect URI copiada!', 'success');
  }

  return (
    <Card accent={status?.connected ? 'green' : 'violet'} className="space-y-5 lg:col-span-2">
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-400 ring-1 ring-inset ring-brand-500/20">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-bold">Mercado Livre — API oficial</h3>
            <p className="text-xs text-zinc-400">
              Preço, imagem e título dos produtos direto da API do ML, sem acessar o site. Libera a
              Watchlist de ML para disparos automáticos quando o preço cair.
            </p>
          </div>
        </div>
        {status?.connected ? (
          <Badge tone="green" dot>
            Conectado
          </Badge>
        ) : (
          <Badge tone="neutral" dot>
            Não conectado
          </Badge>
        )}
      </div>

      {status?.connected ? (
        <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3">
          <div className="flex items-center gap-2.5 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>
              Conectado como <strong>{status.nickname}</strong>
              {status.connectedAt && (
                <span className="text-emerald-400">
                  {' '}
                  · desde {new Date(status.connectedAt).toLocaleDateString('pt-BR')}
                </span>
              )}
            </span>
          </div>
          <Button
            size="sm"
            variant="danger"
            disabled={disconnectMutation.isPending}
            onClick={() => disconnectMutation.mutate()}
          >
            <Unplug className="h-3.5 w-3.5" />
            <span>Desconectar</span>
          </Button>
        </div>
      ) : (
        status?.lastError && (
          <div className="relative rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            A conexão anterior caiu: {status.lastError}. Conecte novamente.
          </div>
        )
      )}

      <div className="relative grid gap-5 lg:grid-cols-2">
        {/* Passo a passo */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-400">
          <div className="mb-2 text-sm font-bold text-zinc-200">Como criar o app (uma vez só)</div>
          <ol className="list-inside list-decimal space-y-1.5">
            <li>
              Acesse{' '}
              <a
                href="https://developers.mercadolivre.com.br/devcenter"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-semibold text-brand-400 hover:text-brand-300"
              >
                developers.mercadolivre.com.br <ExternalLink className="h-3 w-3" />
              </a>{' '}
              com sua conta e crie uma aplicação.
            </li>
            <li>
              Em <strong>Redirect URI</strong>, cadastre exatamente:
              <div className="mt-1.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-200">
                  {redirectUri ?? 'Defina PUBLIC_URL no .env do servidor'}
                </code>
                {redirectUri && (
                  <Button size="sm" variant="secondary" onClick={() => void copyRedirect()}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </li>
            <li>
              Em <strong>Fluxos OAuth</strong>, marque <strong>Authorization Code</strong> e{' '}
              <strong>Refresh Token</strong> (sem ele o sistema não consegue renovar o acesso
              sozinho). Em <strong>PKCE</strong>, pode marcar — o sistema já usa.
            </li>
            <li>Copie o Client ID e o Client Secret para os campos ao lado e salve.</li>
            <li>Clique em "Conectar com Mercado Livre" e autorize.</li>
          </ol>
        </div>

        {/* Formulário */}
        <div className="space-y-3">
          <Input
            label="Client ID (App ID)"
            placeholder={status?.clientId ? `${status.clientId} (salvo — preencha para trocar)` : 'Ex: 1234567890123456'}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          />
          <Input
            label="Client Secret"
            type="password"
            placeholder={status?.hasApp ? '••••••• (salvo — preencha para trocar)' : 'Secret do seu app'}
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
          />
          <Input
            label="Redirect URI personalizada (opcional)"
            placeholder={status?.defaultRedirectUri ?? 'https://seu-dominio.com/api/ml/oauth/callback'}
            hint="Só preencha se o endereço público do servidor for diferente do PUBLIC_URL."
            value={customRedirect}
            onChange={(e) => setCustomRedirect(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={
                saveAppMutation.isPending ||
                (!clientId.trim() && !clientSecret.trim() && !customRedirect.trim()) ||
                (!status?.hasApp && (!clientId.trim() || !clientSecret.trim()))
              }
              onClick={() => saveAppMutation.mutate()}
            >
              <Save className="h-4 w-4" />
              <span>Salvar app</span>
            </Button>
            <Button
              disabled={!status?.hasApp || connectMutation.isPending}
              onClick={() => connectMutation.mutate()}
            >
              <PlugZap className="h-4 w-4" />
              <span>{status?.connected ? 'Reconectar' : 'Conectar com Mercado Livre'}</span>
            </Button>
          </div>

          {showManual && (
            <div className="space-y-2 rounded-xl border border-dashed border-zinc-700 p-3">
              <p className="text-xs text-zinc-400">
                Uma aba do Mercado Livre foi aberta. Depois de autorizar, você volta para cá
                automaticamente. Se a página não carregar, copie a URL da barra de endereço dela e cole
                aqui:
              </p>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <Input
                    placeholder="https://.../api/ml/oauth/callback?code=...&state=..."
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                  />
                </div>
                <Button
                  variant="secondary"
                  disabled={!manualUrl.trim() || completeMutation.isPending}
                  onClick={() => completeMutation.mutate()}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  <span>Concluir</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
