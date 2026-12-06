import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CheckCircle2, KeyRound, Send, Trash2, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Card } from '../components/ui/Card.js';
import { Input } from '../components/ui/Field.js';
import { useToast } from '../components/ui/Toast.js';
import { api, ApiError } from '../lib/api.js';

export function TelegramPage() {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [botToken, setBotToken] = useState('');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  const { data: status, isLoading } = useQuery({
    queryKey: ['telegram-status'],
    queryFn: api.telegram.status,
  });

  const saveBotMutation = useMutation({
    mutationFn: () => api.telegram.saveBot(botToken.trim()),
    onSuccess: (bot) => {
      setBotToken('');
      void queryClient.invalidateQueries({ queryKey: ['telegram-status'] });
      notify(`Bot conectado: @${bot.username ?? 'telegram'}`, 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Token inválido', 'error'),
  });

  const deleteBotMutation = useMutation({
    mutationFn: api.telegram.deleteBot,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['telegram-status'] });
      notify('Token do bot removido.', 'info');
    },
  });

  const startLoginMutation = useMutation({
    mutationFn: () =>
      api.telegram.startLogin({
        ...(apiId.trim() ? { apiId: Number(apiId.trim()) } : {}),
        ...(apiHash.trim() ? { apiHash: apiHash.trim() } : {}),
        phone: phone.trim(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['telegram-status'] });
      notify('Código enviado pelo Telegram!', 'success');
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao enviar código', 'error'),
  });

  const confirmCodeMutation = useMutation({
    mutationFn: () =>
      api.telegram.confirmCode({
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(password ? { password } : {}),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['telegram-status'] });
      if (res.status === '2fa_required') {
        notify('Conta protegida por 2FA — informe sua senha em duas etapas.', 'info');
      } else {
        setCode('');
        setPassword('');
        notify('Conta Telegram conectada para espelhamento!', 'success');
      }
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Código ou senha inválidos', 'error'),
  });

  const disconnectUserMutation = useMutation({
    mutationFn: api.telegram.disconnect,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['telegram-status'] });
      notify('Conta Telegram desconectada.', 'info');
    },
  });

  function handleSaveBot(e: FormEvent) {
    e.preventDefault();
    if (!botToken.trim()) return;
    saveBotMutation.mutate();
  }

  function handleStartLogin(e: FormEvent) {
    e.preventDefault();
    if (!phone.trim()) return;
    startLoginMutation.mutate();
  }

  function handleConfirmCode(e: FormEvent) {
    e.preventDefault();
    confirmCodeMutation.mutate();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Telegram</h1>
        <p className="text-sm text-zinc-400">
          Configure o bot de saída para postar ofertas em canais/grupos do Telegram e,
          opcionalmente, conecte sua conta de usuário para espelhar canais de terceiros.
        </p>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400">Carregando status do Telegram...</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Telegram Bot (Saída) */}
          <Card className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Bot className="h-5 w-5 text-sky-400" />
                <div>
                  <h2 className="text-base font-semibold">Telegram Bot (Saída)</h2>
                  <p className="text-xs text-zinc-400">
                    Crie um bot no <code>@BotFather</code> e adicione-o como administrador dos seus
                    canais de saída.
                  </p>
                </div>
              </div>
              <Badge tone={status?.bot.configured ? 'green' : 'neutral'}>
                {status?.bot.configured ? 'Configurado' : 'Inativo'}
              </Badge>
            </div>

            {status?.bot.configured && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>
                    {status.bot.username
                      ? `Bot ativo: @${status.bot.username}`
                      : 'Bot token configurado'}
                  </span>
                </div>
                {status.bot.source === 'db' && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => deleteBotMutation.mutate()}
                    disabled={deleteBotMutation.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            )}

            <form onSubmit={handleSaveBot} className="space-y-3">
              <Input
                label="Bot Token (@BotFather)"
                type="password"
                placeholder="123456789:ABCdef..."
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
              />
              <Button type="submit" disabled={saveBotMutation.isPending || !botToken.trim()}>
                <KeyRound className="h-4 w-4" />
                <span>{saveBotMutation.isPending ? 'Validando...' : 'Salvar Bot Token'}</span>
              </Button>
            </form>
          </Card>

          {/* Telegram User / GramJS (Espelhamento) */}
          <Card className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-5 w-5 text-violet-400" />
                <div>
                  <h2 className="text-base font-semibold">
                    Telegram User / GramJS (Espelhamento — Opcional)
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Permite ler ofertas de canais que você participa no Telegram usando credenciais
                    de <code>my.telegram.org</code>.
                  </p>
                </div>
              </div>
              <Badge tone={status?.user.connected ? 'green' : 'neutral'}>
                {status?.user.connected ? 'Conectado' : 'Desconectado'}
              </Badge>
            </div>

            {status?.user.connected ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                  Sessão ativa para o telefone{' '}
                  <strong className="font-mono">{status.user.phone}</strong>. Você já pode
                  selecionar canais na aba <strong>Espelhamento</strong> de cada workspace.
                </div>
                <Button
                  variant="danger"
                  onClick={() => disconnectUserMutation.mutate()}
                  disabled={disconnectUserMutation.isPending}
                >
                  Desconectar conta Telegram
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <form onSubmit={handleStartLogin} className="space-y-3">
                  {!status?.user.hasEnvCredentials && (
                    <div className="grid grid-cols-2 gap-3">
                      <Input
                        label="API ID"
                        type="number"
                        placeholder="Ex: 12345678"
                        value={apiId}
                        onChange={(e) => setApiId(e.target.value)}
                      />
                      <Input
                        label="API Hash"
                        type="password"
                        placeholder="Hash de my.telegram.org"
                        value={apiHash}
                        onChange={(e) => setApiHash(e.target.value)}
                      />
                    </div>
                  )}
                  <Input
                    label="Telefone (formato internacional E.164)"
                    placeholder="+5511999999999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                  <Button type="submit" disabled={startLoginMutation.isPending || !phone.trim()}>
                    <Send className="h-4 w-4" />
                    <span>
                      {startLoginMutation.isPending ? 'Enviando...' : 'Enviar código de acesso'}
                    </span>
                  </Button>
                </form>

                {status?.user.pendingStep && (
                  <form
                    onSubmit={handleConfirmCode}
                    className="space-y-3 border-t border-zinc-800 pt-4"
                  >
                    {status.user.pendingStep === 'code' && (
                      <Input
                        label="Código recebido no Telegram"
                        placeholder="12345"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        required
                      />
                    )}
                    {status.user.pendingStep === '2fa' && (
                      <Input
                        label="Senha de verificação em duas etapas (2FA)"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                    )}
                    <Button type="submit" disabled={confirmCodeMutation.isPending}>
                      {confirmCodeMutation.isPending ? 'Validando...' : 'Confirmar login'}
                    </Button>
                  </form>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
