import { Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { datasPendentes, datasTravadas, type CampoDeData } from '@/lib/datasTravadas';
import { hasPermission } from '@/lib/permissions';
import type { Card } from '@/services/cardService';

/**
 * O que aparece sob uma data travada (PRD RF2): o cadeado, o selo "Mudança
 * pendente" enquanto há pedido esperando, e o botão para pedir a mudança. Quem
 * aprova vê o mesmo botão: o pedido dele vale na hora.
 */
export function SolicitarMudancaDeData({
  card,
  campo,
  onSolicitar,
}: {
  card: Card | null | undefined;
  campo: CampoDeData;
  onSolicitar: (campo: CampoDeData) => void;
}) {
  const { user } = useAuth();
  if (!card || !datasTravadas(card).includes(campo)) return null;

  const pendente = datasPendentes(card).includes(campo);
  const podePedir =
    String(card.responsavel ?? '') === String(user?.id) ||
    hasPermission(user, 'approve_due_date_requests');

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-1 text-xs text-[var(--color-muted-foreground)]">
        <Lock className="h-3 w-3" aria-hidden /> Data travada
        {pendente && (
          <Badge variant="outline" className="ml-1 border-amber-400 text-amber-700">
            Mudança pendente
          </Badge>
        )}
      </span>
      {podePedir && !pendente && (
        <Button
          type="button"
          variant="outline"
          className="h-[32px] px-[12px] text-xs"
          onClick={() => onSolicitar(campo)}
        >
          Solicitar mudança de data
        </Button>
      )}
    </div>
  );
}
