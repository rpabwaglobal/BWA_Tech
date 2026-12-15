import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DateTimePicker } from '@/components/ui/datetime-picker';
import { useAuth } from '@/context/AuthContext';
import { cardService, type Card as CardType } from '@/services/cardService';
import { cardDateChangeRequestService } from '@/services/cardDateChangeRequestService';
import { formatDateTime } from '@/lib/dateUtils';
import { hasPermission } from '@/lib/permissions';
import { mensagemDeErro } from '@/lib/demandas';
import { CAMPOS_DE_DATA, ehSoDia, instanteParaApi, rotuloDaData } from '@/lib/datasTravadas';
import { fechamentoIsoToDatetimeLocal } from '@/lib/sprintFechamento';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** O card da data a mudar. O pedido sempre parte de dentro do card. */
  preselectedCardId?: string | null;
  /** A data que se quer mudar (uma das quatro). */
  preselectedCampo?: string;
  onCreated?: () => void;
};

const formatarAtual = (campo: string, valor?: string | null) => {
  if (!valor) return '—';
  return ehSoDia(campo) ? new Date(`${valor}T00:00:00`).toLocaleDateString('pt-BR') : formatDateTime(valor);
};

/**
 * Solicitar mudança de data (PRD RF2), dentro do card. Vale para as quatro datas.
 * O motivo é obrigatório. Quem aprova tem o pedido aprovado na hora; para os
 * demais ele fica pendente e o card mantém a data antiga.
 */
export function RequestDueDateChangeModal({
  open,
  onOpenChange,
  preselectedCardId,
  preselectedCampo,
  onCreated,
}: Props) {
  const { user } = useAuth();
  const quemAprova = hasPermission(user, 'approve_due_date_requests');
  const [card, setCard] = useState<CardType | null>(null);
  const [campo, setCampo] = useState<string>('data_fim');
  const [requestedDate, setRequestedDate] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !preselectedCardId) return;
    let ativo = true;
    setError('');
    setReason('');
    setRequestedDate('');
    setCampo(preselectedCampo || 'data_fim');
    cardService
      .getById(String(preselectedCardId))
      .then((c) => ativo && setCard(c))
      .catch(() => ativo && setError('Não foi possível carregar o card.'));
    return () => {
      ativo = false;
    };
  }, [open, preselectedCardId, preselectedCampo]);

  const valorAtual = card ? (card as unknown as Record<string, string | null>)[campo] : null;
  const canSubmit = !!card && !!requestedDate && !!reason.trim() && !saving;

  const handleSubmit = async () => {
    if (!canSubmit || !card) return;
    setSaving(true);
    setError('');
    try {
      await cardDateChangeRequestService.create({
        card: String(card.id),
        campo,
        requested_date: instanteParaApi(campo, requestedDate),
        reason: reason.trim(),
      });
      onOpenChange(false);
      onCreated?.();
    } catch (err) {
      setError(mensagemDeErro(err, 'Não foi possível criar a solicitação.'));
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>Solicitar mudança de data</DialogTitle>
          <DialogDescription>
            {quemAprova
              ? 'Como você aprova mudanças de data, o pedido vale na hora e fica no log do card.'
              : 'O card mantém a data atual, com o selo "Mudança pendente", até alguém aprovar ou recusar.'}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-4">
          {card && (
            <p className="text-sm font-semibold text-[var(--color-foreground)]">{card.nome}</p>
          )}

          <div className="space-y-2">
            <Label htmlFor="mudanca-data-campo">Qual data</Label>
            <select
              id="mudanca-data-campo"
              className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] text-sm"
              value={campo}
              onChange={(e) => {
                setCampo(e.target.value);
                setRequestedDate('');
              }}
              disabled={saving}
            >
              {CAMPOS_DE_DATA.filter(({ campo: c }) =>
                card ? Boolean((card as unknown as Record<string, unknown>)[c]) : c === campo,
              ).map(({ campo: c, rotulo }) => (
                <option key={c} value={c}>{rotulo}</option>
              ))}
            </select>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Atual: <span className="font-medium text-[var(--color-foreground)]">{formatarAtual(campo, valorAtual)}</span>
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="due-date-request-datetime">Nova data{ehSoDia(campo) ? '' : ' e hora'}</Label>
            {ehSoDia(campo) ? (
              <Input
                id="due-date-request-datetime"
                type="date"
                value={requestedDate}
                onChange={(e) => setRequestedDate(e.target.value)}
                disabled={saving}
              />
            ) : (
              <DateTimePicker
                id="due-date-request-datetime"
                pickerTitle={`Nova data — ${rotuloDaData(campo)}`}
                value={requestedDate}
                onChange={(e) => setRequestedDate(e.target.value)}
                suggestedDate={valorAtual ? fechamentoIsoToDatetimeLocal(valorAtual) : undefined}
                disabled={saving}
                className="border-[var(--color-border)]"
              />
            )}
          </div>

          <div className="space-y-2">
            <Label>Motivo *</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Por que a data muda?"
              disabled={saving}
            />
          </div>

          {error && (
            <div className="rounded-[8px] border border-red-200 bg-red-50 p-2 text-sm text-[var(--color-destructive)]">
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {saving ? 'Enviando...' : quemAprova ? 'Mudar a data' : 'Criar solicitação'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
