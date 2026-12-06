import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type WorkspaceItem } from '../../lib/api.js';
import { Button } from '../ui/Button.js';
import { Card } from '../ui/Card.js';
import { Input, Textarea } from '../ui/Field.js';
import { useToast } from '../ui/Toast.js';
import { Toggle } from '../ui/Toggle.js';

export function SettingsTab({ workspace }: { workspace: WorkspaceItem }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState(workspace.name);
  const [timezone, setTimezone] = useState(workspace.settings.timezone);
  const [quietStart, setQuietStart] = useState(workspace.settings.quietHours.start);
  const [quietEnd, setQuietEnd] = useState(workspace.settings.quietHours.end);
  const [paused, setPaused] = useState(workspace.settings.paused);
  const [dedupeHours, setDedupeHours] = useState(workspace.settings.dedupeHours);
  const [resendAfterDays, setResendAfterDays] = useState(workspace.settings.resendAfterDays);
  const [autoApproveAll, setAutoApproveAll] = useState(workspace.settings.autoApproveAll);
  const [autoApproveSearch, setAutoApproveSearch] = useState(workspace.settings.autoApproveSearch);
  const [minScore, setMinScore] = useState(workspace.settings.minDealScoreAutoApprove);
  const [mlMaxPostsPerDay, setMlMaxPostsPerDay] = useState(workspace.settings.mlMaxPostsPerDay);
  const [useShortener, setUseShortener] = useState(workspace.settings.useShortener);
  const [ownerNumbersText, setOwnerNumbersText] = useState(
    workspace.settings.ownerNumbers.join('\n'),
  );

  const saveMutation = useMutation({
    mutationFn: () => {
      const ownerNumbers = ownerNumbersText
        .split(/[\n,;]+/)
        .map((s) => s.replace(/\D/g, ''))
        .filter((s) => s.length >= 8);

      return api.workspaces.update(workspace.id, {
        name: name.trim(),
        settings: {
          timezone: timezone.trim(),
          quietHours: { start: quietStart, end: quietEnd },
          paused,
          dedupeHours: Number(dedupeHours) || 24,
          resendAfterDays: Number(resendAfterDays) || 7,
          autoApproveAll,
          autoApproveSearch,
          minDealScoreAutoApprove: Number.isFinite(Number(minScore))
            ? Math.max(0, Math.min(100, Number(minScore)))
            : 60,
          mlMaxPostsPerDay: Number(mlMaxPostsPerDay) || 40,
          useShortener,
          ownerNumbers,
        },
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id] });
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      notify('Configurações salvas!', 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao salvar', 'error'),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    saveMutation.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Geral e Horários</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Nome do workspace"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            label="Timezone (IANA)"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            required
          />
          <Input
            label="Início do horário silencioso (Quiet Hours)"
            type="time"
            value={quietStart}
            onChange={(e) => setQuietStart(e.target.value)}
          />
          <Input
            label="Fim do horário silencioso"
            type="time"
            value={quietEnd}
            onChange={(e) => setQuietEnd(e.target.value)}
          />
        </div>

        <Toggle
          label="Pausar automação deste workspace"
          description="Interrompe agendamentos no planner até ser retomado."
          checked={paused}
          onChange={setPaused}
        />
      </Card>

      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Regras de Curadoria e Anti-Ban</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Deduplicação (horas)"
            type="number"
            min={1}
            value={dedupeHours}
            onChange={(e) => setDedupeHours(Number(e.target.value))}
          />
          <Input
            label="Reenvio do mesmo produto (dias)"
            type="number"
            min={1}
            value={resendAfterDays}
            onChange={(e) => setResendAfterDays(Number(e.target.value))}
          />
          <Input
            label="Score mín. auto-aprovar"
            type="number"
            min={0}
            max={100}
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
          />
          <Input
            label="Máx. posts ML por dia"
            type="number"
            min={1}
            max={200}
            value={mlMaxPostsPerDay}
            onChange={(e) => setMlMaxPostsPerDay(Number(e.target.value))}
          />
        </div>

        <Toggle
          label="Aprovar TODAS as ofertas automaticamente (Piloto Automático)"
          description="Ignora score mínimo e aprova automaticamente qualquer oferta com preço válido (busca, conversor e espelhamento)."
          checked={autoApproveAll}
          onChange={setAutoApproveAll}
        />

        <Toggle
          label="Auto-aprovar ofertas da busca automática"
          description="Aprova automaticamente ofertas de Shopee e KaBuM! que atingirem o score mínimo."
          checked={autoApproveSearch}
          onChange={setAutoApproveSearch}
        />

        <Toggle
          label="Rastrear cliques com encurtador próprio (/r/:code)"
          description="Requer PUBLIC_URL configurada. Nunca aplicado a links do Mercado Livre (proteção anti-ban)."
          checked={useShortener}
          onChange={setUseShortener}
        />
      </Card>

      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Comandos via WhatsApp</h3>
        <Textarea
          label="Números autorizados (E.164, apenas dígitos, um por linha)"
          rows={3}
          placeholder="5511999999999"
          value={ownerNumbersText}
          onChange={(e) => setOwnerNumbersText(e.target.value)}
          hint="Estes números podem enviar links por DM para converter ou usar !postar, !status, !pausar e !retomar."
        />

        <div>
          <Button type="submit" disabled={saveMutation.isPending}>
            <Save className="h-4 w-4" />
            <span>{saveMutation.isPending ? 'Salvando...' : 'Salvar Configurações'}</span>
          </Button>
        </div>
      </Card>
    </form>
  );
}
