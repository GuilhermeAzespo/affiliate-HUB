import {
  DEFAULT_OFFER_TEMPLATE,
  renderOfferTemplate,
  TEMPLATE_PRESETS,
  type Platform,
  type WorkspaceSettings,
} from '@ahub/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Save, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError, type WorkspaceItem } from '../../lib/api.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Select, Textarea } from '../ui/Field.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

const PLACEHOLDERS = [
  '{hook}',
  '{titulo}',
  '{badge}',
  '{preco}',
  '{preco_original}',
  '{desconto}',
  '{cupom}',
  '{loja}',
  '{link}',
  '{disclosure}',
  '{ai_copy}',
];

export function TemplateAiTab({ workspace }: { workspace: WorkspaceItem }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [template, setTemplate] = useState(workspace.settings.template);
  const [disclosureEnabled, setDisclosureEnabled] = useState(workspace.settings.disclosure.enabled);
  const [disclosureText, setDisclosureText] = useState(workspace.settings.disclosure.text);
  const [aiEnabled, setAiEnabled] = useState(workspace.settings.ai.enabled);
  const [aiTone, setAiTone] = useState<WorkspaceSettings['ai']['tone']>(workspace.settings.ai.tone);
  const [previewPlatform, setPreviewPlatform] = useState<Platform>('shopee');

  const saveMutation = useMutation({
    mutationFn: () =>
      api.workspaces.update(workspace.id, {
        settings: {
          template,
          disclosure: {
            enabled: disclosureEnabled,
            text: disclosureText.trim() || '#publi',
          },
          ai: {
            enabled: aiEnabled,
            tone: aiTone,
          },
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id] });
      notify('Template e configurações de IA salvos!', 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao salvar', 'error'),
  });

  const previewText = renderOfferTemplate(
    {
      platform: previewPlatform,
      title: 'SSD Kingston NV2 1TB M.2 2280 NVMe PCIe 4.0',
      price: 379.9,
      originalPrice: 529.9,
      discount: 28,
      coupon: 'TECH10',
      affiliateUrl:
        previewPlatform === 'mercadolivre'
          ? 'https://www.mercadolivre.com.br/p/MLB123456?matt_word=tag&matt_tool=999'
          : previewPlatform === 'kabum'
            ? 'https://tidd.ly/exemplo-kabum'
            : 'https://shope.ee/exemplo',
      dealFlags: ['menor_preco_30d'],
      isPix: previewPlatform === 'kabum',
      aiCopy: aiEnabled
        ? 'Excelente upgrade para deixar seu PC ou notebook voando com leitura de 3500 MB/s.'
        : null,
      hook: '🔥 OLHA ESSA OFERTA!',
    },
    {
      template,
      disclosure: { enabled: disclosureEnabled, text: disclosureText },
    },
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Editor de Template</h3>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setTemplate(DEFAULT_OFFER_TEMPLATE)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar padrão</span>
          </Button>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-zinc-400">Modelos por nicho:</span>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_PRESETS.map((tp) => (
              <button
                key={tp.id}
                type="button"
                onClick={() => {
                  setTemplate(tp.template);
                  setAiTone(tp.suggestedTone);
                }}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-violet-500/60 hover:bg-violet-500/10"
              >
                {tp.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PLACEHOLDERS.map((ph) => (
            <button
              key={ph}
              type="button"
              onClick={() => setTemplate((prev) => `${prev}${prev.endsWith('\n') ? '' : ' '}${ph}`)}
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-violet-300 hover:border-violet-500/50"
            >
              {ph}
            </button>
          ))}
        </div>

        <Textarea
          rows={11}
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="font-mono text-xs"
        />

        <div className="space-y-3 border-t border-zinc-800 pt-4">
          <Toggle
            label="Exibir divulgação (#publi)"
            description="No Mercado Livre o #publi é sempre obrigatório mesmo se desativado aqui."
            checked={disclosureEnabled}
            onChange={setDisclosureEnabled}
          />
          <Input
            label="Texto de divulgação"
            value={disclosureText}
            onChange={(e) => setDisclosureText(e.target.value)}
          />
        </div>

        <div className="space-y-3 border-t border-zinc-800 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-400" />
              <span className="text-sm font-medium">Copy com IA (Gemini)</span>
            </div>
            <Badge tone="violet">Gemini IA</Badge>
          </div>
          <Toggle
            label="Gerar hook/descrição curta com IA"
            description="Preços, descontos e links continuam vindo sempre do template."
            checked={aiEnabled}
            onChange={setAiEnabled}
          />
          <Select<WorkspaceSettings['ai']['tone']>
            label="Tom da copy"
            value={aiTone}
            onChange={setAiTone}
            options={[
              { value: 'animado', label: 'Animado / Achadinhos' },
              { value: 'direto', label: 'Direto ao ponto' },
              { value: 'tecnico', label: 'Técnico / Specs' },
              { value: 'economico', label: 'Foco em economia' },
            ]}
          />
        </div>

        <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
          <Save className="h-4 w-4" />
          <span>{saveMutation.isPending ? 'Salvando...' : 'Salvar Template & IA'}</span>
        </Button>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">Preview ao Vivo</h3>
          <Select<Platform>
            className="w-44 shrink-0"
            value={previewPlatform}
            onChange={setPreviewPlatform}
            options={[
              { value: 'shopee', label: 'Shopee' },
              { value: 'kabum', label: 'KaBuM!' },
              { value: 'mercadolivre', label: 'Mercado Livre' },
            ]}
          />
        </div>
        <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-sans text-sm leading-relaxed text-zinc-200">
          {previewText}
        </pre>
      </Card>
    </div>
  );
}
