import type { Platform } from '@ahub/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, FlaskConical, KeyRound, Link2, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError, type PlatformSummary } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select } from '../ui/Field.js';
import { useToast } from '../ui/Toast.js';
import { MlOfficialApiCard } from './MlOfficialApiCard.js';

function PlatformStatusMeta({ acc }: { acc?: PlatformSummary }) {
  if (!acc) return <Badge tone="neutral">Não configurada</Badge>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {acc.hasCredentials && (
          <Badge tone="green">
            <KeyRound className="h-3 w-3" />
            <span>Credenciais salvas</span>
          </Badge>
        )}
        {acc.lastCheckAt && (
          <span className="text-[11px] text-zinc-500">
            Último teste: {new Date(acc.lastCheckAt).toLocaleString('pt-BR')}
          </span>
        )}
      </div>
      {acc.lastError && (
        <div className="break-words rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
          {acc.lastError}
        </div>
      )}
    </div>
  );
}

export function PlatformsTab({ workspaceId }: { workspaceId: string }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const { data: accounts = [] } = useQuery({
    queryKey: ['platforms', workspaceId],
    queryFn: () => api.platforms.list(workspaceId),
  });

  const { data: allWorkspaces = [] } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.workspaces.list,
  });
  const otherWorkspaces = allWorkspaces.filter((w) => w.id !== workspaceId);
  const [copySourceId, setCopySourceId] = useState('');
  const effectiveCopySourceId = copySourceId || otherWorkspaces[0]?.id || '';

  const accMap = new Map(accounts.map((a) => [a.platform, a]));
  const shopeeAcc = accMap.get('shopee');
  const kabumAcc = accMap.get('kabum');
  const mlAcc = accMap.get('mercadolivre');
  const amazonAcc = accMap.get('amazon');
  const magaluAcc = accMap.get('magalu');
  const aliAcc = accMap.get('aliexpress');

  // Shopee form
  const [shopeeAppId, setShopeeAppId] = useState('');
  const [shopeeSecret, setShopeeSecret] = useState('');

  // KaBuM form
  const [awinPublisherId, setAwinPublisherId] = useState('');
  const [awinApiToken, setAwinApiToken] = useState('');

  // Mercado Livre sample link
  const [mlSampleLink, setMlSampleLink] = useState('');

  // Amazon / Magalu / AliExpress
  const [amazonTag, setAmazonTag] = useState('');
  const [magaluSlug, setMagaluSlug] = useState('');
  const [aliAppKey, setAliAppKey] = useState('');
  const [aliAppSecret, setAliAppSecret] = useState('');
  const [aliTrackingId, setAliTrackingId] = useState('');

  useEffect(() => {
    if (kabumAcc?.config?.awinPublisherId) {
      setAwinPublisherId(String(kabumAcc.config.awinPublisherId));
    }
    if (amazonAcc?.config?.associateTag) {
      setAmazonTag(String(amazonAcc.config.associateTag));
    }
    if (magaluAcc?.config?.storeSlug) {
      setMagaluSlug(String(magaluAcc.config.storeSlug));
    }
    if (aliAcc?.config?.trackingId) {
      setAliTrackingId(String(aliAcc.config.trackingId));
    }
  }, [kabumAcc, amazonAcc, magaluAcc, aliAcc]);

  const saveMutation = useMutation({
    mutationFn: ({
      platform,
      body,
    }: {
      platform: Platform;
      body: Parameters<typeof api.platforms.upsert>[2];
    }) => api.platforms.upsert(workspaceId, platform, body),
    onSuccess: (_, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['platforms', workspaceId] });
      if (vars.platform === 'shopee') {
        setShopeeAppId('');
        setShopeeSecret('');
      }
      if (vars.platform === 'kabum') {
        setAwinApiToken('');
      }
      if (vars.platform === 'aliexpress') {
        setAliAppKey('');
        setAliAppSecret('');
      }
      notify('Configuração salva!', 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao salvar', 'error'),
  });

  const testMutation = useMutation({
    mutationFn: (platform: Platform) => api.platforms.test(workspaceId, platform),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['platforms', workspaceId] });
      notify(res.message, res.ok ? 'success' : 'error');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro no teste', 'error'),
  });

  const mlExtractMutation = useMutation({
    mutationFn: () => api.platforms.mlSampleLink(workspaceId, mlSampleLink.trim()),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['platforms', workspaceId] });
      setMlSampleLink('');
      notify(`Parâmetros extraídos: matt_word=${res.mattWord}, matt_tool=${res.mattTool}`, 'success');
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao extrair parâmetros', 'error'),
  });

  const copyFromMutation = useMutation({
    mutationFn: () => api.platforms.copyFrom(workspaceId, effectiveCopySourceId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['platforms', workspaceId] });
      notify(
        res.copied > 0
          ? `${res.copied} conta(s) copiada(s) para este workspace!`
          : 'Nenhuma credencial configurada no workspace selecionado.',
        res.copied > 0 ? 'success' : 'info',
      );
    },
    onError: (err) =>
      notify(err instanceof ApiError ? err.message : 'Erro ao copiar credenciais', 'error'),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {otherWorkspaces.length > 0 && (
        <Card className="flex flex-col gap-3 border-brand-500/25 bg-brand-500/5 sm:flex-row sm:items-end sm:justify-between lg:col-span-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-semibold text-zinc-100">
              Copiar credenciais de outro workspace
            </h3>
            <p className="text-xs text-zinc-400">
              Reaproveita Shopee, KaBuM!/AWIN, Mercado Livre, Amazon, Magalu e AliExpress sem redigitar chaves.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-end gap-2">
            <Select
              className="w-56"
              value={effectiveCopySourceId}
              onChange={setCopySourceId}
              options={otherWorkspaces.map((w) => ({ value: w.id, label: w.name }))}
            />
            <Button
              variant="secondary"
              disabled={!effectiveCopySourceId || copyFromMutation.isPending}
              onClick={() => copyFromMutation.mutate()}
            >
              <Copy className="h-4 w-4" />
              <span>{copyFromMutation.isPending ? 'Copiando...' : 'Copiar contas'}</span>
            </Button>
          </div>
        </Card>
      )}
      {/* Shopee */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Shopee Open API</h3>
            <p className="text-xs text-zinc-400">
              Usa GraphQL oficial (`productOfferV2` + `generateShortLink` com `subIds`).
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('shopee')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>

        <PlatformStatusMeta acc={shopeeAcc} />

        <div className="space-y-3">
          <Input
            label="App ID"
            placeholder={shopeeAcc?.hasCredentials ? '••••••• (salvo — preencha para substituir)' : 'Seu App ID da Shopee'}
            value={shopeeAppId}
            onChange={(e) => setShopeeAppId(e.target.value)}
          />
          <Input
            label="Secret"
            type="password"
            placeholder={shopeeAcc?.hasCredentials ? '••••••• (salvo — preencha para substituir)' : 'Seu Secret da Shopee'}
            value={shopeeSecret}
            onChange={(e) => setShopeeSecret(e.target.value)}
          />
          <Button
            disabled={
              saveMutation.isPending ||
              (!shopeeAppId.trim() && !shopeeSecret.trim()) ||
              (!shopeeAcc?.hasCredentials && (!shopeeAppId.trim() || !shopeeSecret.trim()))
            }
            onClick={() =>
              saveMutation.mutate({
                platform: 'shopee',
                body: {
                  enabled: true,
                  credentials: {
                    ...(shopeeAppId.trim() ? { appId: shopeeAppId.trim() } : {}),
                    ...(shopeeSecret.trim() ? { secret: shopeeSecret.trim() } : {}),
                  },
                },
              })
            }
          >
            <Save className="h-4 w-4" />
            <span>Salvar Shopee</span>
          </Button>
        </div>
      </Card>

      {/* KaBuM! / AWIN */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">KaBuM! (AWIN)</h3>
            <p className="text-xs text-zinc-400">
              Usa Link Builder AWIN (`tidd.ly`) se houver token ou fallback `cread.php`.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('kabum')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>

        <PlatformStatusMeta acc={kabumAcc} />

        <div className="space-y-3">
          <Input
            label="Publisher ID AWIN"
            placeholder="Ex: 3043887"
            value={awinPublisherId}
            onChange={(e) => setAwinPublisherId(e.target.value)}
          />
          <Input
            label="AWIN API Token (opcional, gera tidd.ly curto)"
            type="password"
            placeholder={kabumAcc?.hasCredentials ? '••••••• (salvo — preencha para substituir)' : 'Bearer token da API AWIN'}
            value={awinApiToken}
            onChange={(e) => setAwinApiToken(e.target.value)}
          />
          <Button
            disabled={saveMutation.isPending || !awinPublisherId.trim()}
            onClick={() =>
              saveMutation.mutate({
                platform: 'kabum',
                body: {
                  enabled: true,
                  config: { awinPublisherId: awinPublisherId.trim() },
                  ...(awinApiToken.trim()
                    ? { credentials: { awinApiToken: awinApiToken.trim() } }
                    : {}),
                },
              })
            }
          >
            <Save className="h-4 w-4" />
            <span>Salvar KaBuM! / AWIN</span>
          </Button>
        </div>
      </Card>

      {/* Mercado Livre */}
      <Card className="space-y-4 lg:col-span-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Mercado Livre Afiliados (Anti-Ban)</h3>
            <p className="text-xs text-zinc-400">
              Extrai `matt_word` e `matt_tool` de um link oficial gerado por você — sem scraping de busca e sem encurtador externo.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('mercadolivre')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>

        {Boolean(mlAcc?.config?.mattWord) && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>
              Configurado: <code>matt_word={String(mlAcc?.config?.mattWord)}</code> ·{' '}
              <code>matt_tool={String(mlAcc?.config?.mattTool)}</code>
            </span>
          </div>
        )}

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 text-xs text-zinc-300">
          <div className="mb-2 font-semibold text-zinc-200">Passo a passo para configurar:</div>
          <ol className="list-inside list-decimal space-y-1 text-zinc-400">
            <li>Acesse o Link Builder oficial do Programa de Afiliados do Mercado Livre.</li>
            <li>Gere um link de qualquer produto (`https://meli.la/...` ou `mercadolivre.com/sec/...`).</li>
            <li>Cole esse link no campo abaixo e clique em "Extrair parâmetros".</li>
            <li>
              <strong>Validação recomendada:</strong> após gerar sua primeira oferta aqui, abra o
              link final em uma aba anônima e confira no dia seguinte se o clique apareceu no seu
              painel de afiliados do ML.
            </li>
          </ol>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Cole um link meli.la gerado por você"
              type="url"
              placeholder="https://meli.la/2abcDEF"
              value={mlSampleLink}
              onChange={(e) => setMlSampleLink(e.target.value)}
            />
          </div>
          <Button
            disabled={mlExtractMutation.isPending || !mlSampleLink.trim()}
            onClick={() => mlExtractMutation.mutate()}
          >
            <Link2 className="h-4 w-4" />
            <span>{mlExtractMutation.isPending ? 'Extraindo...' : 'Extrair parâmetros'}</span>
          </Button>
        </div>
      </Card>

      <MlOfficialApiCard workspaceId={workspaceId} />

      {/* Amazon Associados */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Amazon Associados</h3>
            <p className="text-xs text-zinc-400">
              Anexa <code>?tag=</code> na URL canônica <code>/dp/ASIN</code>.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('amazon')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>
        <PlatformStatusMeta acc={amazonAcc} />
        <div className="space-y-3">
          <Input
            label="Associate Tag"
            placeholder="Ex: afiliadohub-20"
            value={amazonTag}
            onChange={(e) => setAmazonTag(e.target.value)}
          />
          <Button
            disabled={saveMutation.isPending || !amazonTag.trim()}
            onClick={() =>
              saveMutation.mutate({
                platform: 'amazon',
                body: { enabled: true, config: { associateTag: amazonTag.trim() } },
              })
            }
          >
            <Save className="h-4 w-4" />
            <span>Salvar Amazon</span>
          </Button>
        </div>
      </Card>

      {/* Parceiro Magalu */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Parceiro Magalu</h3>
            <p className="text-xs text-zinc-400">
              Converte links para <code>magazinevoce.com.br/magazine&#123;loja&#125;</code>.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('magalu')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>
        <PlatformStatusMeta acc={magaluAcc} />
        <div className="space-y-3">
          <Input
            label="Slug da sua loja Parceiro Magalu"
            placeholder="Ex: magazineofertas (ou apenas ofertas)"
            value={magaluSlug}
            onChange={(e) => setMagaluSlug(e.target.value)}
          />
          <Button
            disabled={saveMutation.isPending || !magaluSlug.trim()}
            onClick={() =>
              saveMutation.mutate({
                platform: 'magalu',
                body: { enabled: true, config: { storeSlug: magaluSlug.trim() } },
              })
            }
          >
            <Save className="h-4 w-4" />
            <span>Salvar Magalu</span>
          </Button>
        </div>
      </Card>

      {/* AliExpress Portals */}
      <Card className="space-y-4 lg:col-span-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">AliExpress Portals</h3>
            <p className="text-xs text-zinc-400">
              Gera links curtos via Open Platform (`aliexpress.affiliate.link.generate`).
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate('aliexpress')}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Testar</span>
          </Button>
        </div>
        <PlatformStatusMeta acc={aliAcc} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label="App Key"
            placeholder={aliAcc?.hasCredentials ? '••••••• (salvo)' : 'App Key'}
            value={aliAppKey}
            onChange={(e) => setAliAppKey(e.target.value)}
          />
          <Input
            label="App Secret"
            type="password"
            placeholder={aliAcc?.hasCredentials ? '••••••• (salvo)' : 'App Secret'}
            value={aliAppSecret}
            onChange={(e) => setAliAppSecret(e.target.value)}
          />
          <Input
            label="Tracking ID"
            placeholder="Ex: default"
            value={aliTrackingId}
            onChange={(e) => setAliTrackingId(e.target.value)}
          />
        </div>
        <div>
          <Button
            disabled={saveMutation.isPending || !aliTrackingId.trim()}
            onClick={() =>
              saveMutation.mutate({
                platform: 'aliexpress',
                body: {
                  enabled: true,
                  config: { trackingId: aliTrackingId.trim() },
                  ...(aliAppKey.trim() && aliAppSecret.trim()
                    ? {
                        credentials: {
                          appKey: aliAppKey.trim(),
                          appSecret: aliAppSecret.trim(),
                        },
                      }
                    : {}),
                },
              })
            }
          >
            <Save className="h-4 w-4" />
            <span>Salvar AliExpress</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
