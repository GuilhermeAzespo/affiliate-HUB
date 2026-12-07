import { formatBrl, PLATFORM_NAMES, renderOfferTemplate } from '@ahub/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Link2, Rocket, Save } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Card } from '../components/ui/Card.js';
import { Input, Select } from '../components/ui/Field.js';
import { useToast } from '../components/ui/Toast.js';
import { api, ApiError, type ConvertResponse } from '../lib/api.js';

export function ConverterPage() {
  const { notify } = useToast();
  const { data: workspaces = [] } = useQuery({
    queryKey: ['workspaces'],
    queryFn: api.workspaces.list,
  });

  const [workspaceId, setWorkspaceId] = useState('');
  const [url, setUrl] = useState('');
  const [coupon, setCoupon] = useState('');
  const [result, setResult] = useState<ConvertResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const [quickTitle, setQuickTitle] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickOrigPrice, setQuickOrigPrice] = useState('');
  const [quickImageUrl, setQuickImageUrl] = useState('');

  useEffect(() => {
    if (!workspaceId && workspaces[0]) {
      setWorkspaceId(workspaces[0].id);
    }
  }, [workspaceId, workspaces]);

  const convertMutation = useMutation({
    mutationFn: () =>
      api.convert({
        workspaceId,
        url: url.trim(),
        coupon: coupon.trim() || null,
      }),
    onSuccess: (data) => {
      setResult(data);
      setQuickTitle(
        data.product.title !== 'Produto Mercado Livre' && data.product.title !== 'gz'
          ? data.product.title
          : '',
      );
      setQuickPrice(data.offer.price > 0 ? String(data.offer.price) : '');
      setQuickOrigPrice(data.offer.originalPrice != null ? String(data.offer.originalPrice) : '');
      setQuickImageUrl(data.product.imageUrl ?? '');
      notify('Link convertido com sucesso!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Falha ao converter URL', 'error');
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => {
      if (!result) throw new Error('Nenhuma oferta convertida');
      return api.offers.update(workspaceId, result.offer.id, {
        status: 'approved',
        priority: 100,
      });
    },
    onSuccess: (updated) => {
      setResult((prev) => (prev ? { ...prev, offer: { ...prev.offer, ...updated } } : null));
      notify('Oferta aprovada com prioridade 100 na fila!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao aprovar oferta', 'error');
    },
  });

  const quickSaveMutation = useMutation({
    mutationFn: () => {
      if (!result) throw new Error('Nenhuma oferta convertida');
      const parsedPrice = parseFloat(quickPrice);
      const parsedOrig = quickOrigPrice.trim() ? parseFloat(quickOrigPrice) : null;
      return api.offers.update(workspaceId, result.offer.id, {
        ...(quickTitle.trim() ? { title: quickTitle.trim() } : {}),
        ...(Number.isFinite(parsedPrice) && parsedPrice > 0 ? { price: parsedPrice } : {}),
        originalPrice:
          parsedOrig != null && Number.isFinite(parsedOrig) && parsedOrig > 0 ? parsedOrig : null,
        imageUrl: quickImageUrl.trim() || null,
      });
    },
    onSuccess: (updated) => {
      setResult((prev) => {
        if (!prev) return null;
        const nextProduct = updated.product ?? prev.product;
        const nextOffer = { ...prev.offer, ...updated };
        const ws = workspaces.find((w) => w.id === workspaceId);
        const nextPreview = ws
          ? renderOfferTemplate(
              {
                platform: nextProduct.platform,
                title: nextProduct.title,
                price: nextOffer.price,
                originalPrice: nextOffer.originalPrice,
                discount: nextOffer.realDiscount ?? nextOffer.platformDiscount,
                coupon: nextOffer.coupon,
                affiliateUrl: prev.affiliateUrl,
                dealFlags: nextOffer.dealFlags,
                aiCopy: nextOffer.copy,
              },
              ws.settings,
            )
          : prev.preview;
        return {
          ...prev,
          product: nextProduct,
          offer: nextOffer,
          preview: nextPreview,
        };
      });
      notify('Dados da oferta atualizados!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar oferta', 'error');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!workspaceId) {
      notify('Selecione um workspace', 'error');
      return;
    }
    if (!url.trim()) return;
    convertMutation.mutate();
  }

  async function handleCopy() {
    if (!result) return;
    await navigator.clipboard.writeText(result.affiliateUrl);
    setCopied(true);
    notify('Link copiado!', 'success');
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Conversor de Links</h1>
        <p className="text-sm text-zinc-400">
          Cole qualquer URL da Shopee, KaBuM! ou Mercado Livre (inclusive encurtadas) para gerar seu
          link de afiliado e pré-visualizar o post.
        </p>
      </div>

      <Card>
        <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <Select
              label="Workspace"
              value={workspaceId}
              onChange={setWorkspaceId}
              placeholder="Nenhum workspace"
              options={workspaces.map((ws) => ({
                value: ws.id,
                label: ws.name,
              }))}
            />
          </div>
          <div className="md:col-span-6">
            <Input
              label="URL ou mensagem compartilhada do produto"
              type="text"
              placeholder="Cole o link ou a mensagem inteira (ex: Olha o que encontrei por R$ 83,05! https://meli.la/...)"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
          </div>
          <div className="md:col-span-3">
            <Input
              label="Cupom (opcional)"
              placeholder="Ex: PROMO10"
              value={coupon}
              onChange={(e) => setCoupon(e.target.value)}
            />
          </div>
          <div className="md:col-span-12 flex justify-end">
            <Button type="submit" disabled={convertMutation.isPending || !workspaceId}>
              <Link2 className="h-4 w-4" />
              <span>{convertMutation.isPending ? 'Convertendo...' : 'Converter Link'}</span>
            </Button>
          </div>
        </form>
      </Card>

      {result && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-start gap-4">
              {result.product.imageUrl && (
                <img
                  src={result.product.imageUrl}
                  alt={result.product.title}
                  className="h-20 w-20 rounded-xl border border-zinc-800 object-cover"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="violet">
                    {PLATFORM_NAMES[result.product.platform] ?? result.product.platform}
                  </Badge>
                  <Badge tone="blue">Score {result.offer.dealScore}</Badge>
                  <Badge tone={result.offer.status === 'approved' ? 'green' : 'neutral'}>
                    {result.offer.status}
                  </Badge>
                </div>
                <h2 className="font-semibold text-zinc-100">{result.product.title}</h2>
                <div className="text-sm font-bold text-emerald-400">
                  {result.offer.price > 0 ? formatBrl(result.offer.price) : 'Preço não capturado'}
                </div>
              </div>
            </div>

            {(result.offer.price <= 0 ||
              !result.product.imageUrl ||
              result.product.title === 'Produto Mercado Livre' ||
              result.product.title === 'gz') && (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
                <p className="text-xs text-amber-200">
                  O site bloqueou a leitura automática desta página na VPS. Você pode completar o título, preço e foto aqui (ou na aba Ofertas):
                </p>
                <Input
                  label="Título do produto"
                  placeholder="Ex: Bolsa De Couro Feminina..."
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Preço atual (R$)"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="83.05"
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(e.target.value)}
                  />
                  <Input
                    label="Preço original (R$, opcional)"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="119.90"
                    value={quickOrigPrice}
                    onChange={(e) => setQuickOrigPrice(e.target.value)}
                  />
                </div>
                <Input
                  label="URL da foto (opcional)"
                  type="url"
                  placeholder="https://http2.mlstatic.com/..."
                  value={quickImageUrl}
                  onChange={(e) => setQuickImageUrl(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={quickSaveMutation.isPending}
                    onClick={() => quickSaveMutation.mutate()}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>
                      {quickSaveMutation.isPending ? 'Salvando...' : 'Salvar dados da oferta'}
                    </span>
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-400">Link de Afiliado Gerado</label>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={result.affiliateUrl}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200"
                />
                <Button variant="secondary" onClick={handleCopy}>
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? 'Copiado' : 'Copiar'}</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Link
                to={`/products/${result.product.id}`}
                className="inline-flex items-center gap-1.5 text-xs text-violet-400 hover:underline"
              >
                <span>Ver histórico do produto</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <Button
                variant="success"
                disabled={approveMutation.isPending || result.offer.status === 'approved'}
                onClick={() => approveMutation.mutate()}
              >
                <Rocket className="h-4 w-4" />
                <span>
                  {result.offer.status === 'approved'
                    ? 'Aprovada na fila'
                    : approveMutation.isPending
                      ? 'Aprovando...'
                      : 'Aprovar com prioridade'}
                </span>
              </Button>
            </div>
          </Card>

          <Card>
            <div className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-400">
              Preview da Mensagem WhatsApp
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-sans text-sm leading-relaxed text-zinc-200">
              {result.preview}
            </pre>
          </Card>
        </div>
      )}
    </div>
  );
}
