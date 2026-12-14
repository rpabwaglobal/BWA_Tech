import { useEffect, useState } from 'react';

import { Label } from '@/components/ui/label';
import { cardService, type PassagemDeSprint } from '@/services/cardService';

/**
 * Por quais sprints o card passou e como terminou em cada uma (PRD RF9).
 *
 * Não desenha nada quando o card nunca saiu da sprint em que está. Falha de
 * rede é dita na tela: um histórico que some em silêncio parece não existir.
 */
export function HistoricoSprints({ cardId }: { cardId: string | number | null | undefined }) {
  const [resposta, setResposta] = useState<{
    id: string | number; itens: PassagemDeSprint[] | null;
  } | null>(null);

  useEffect(() => {
    if (!cardId) return;
    let valendo = true;
    cardService.historicoSprints(cardId)
      .then((itens) => { if (valendo) setResposta({ id: cardId, itens }); })
      .catch(() => { if (valendo) setResposta({ id: cardId, itens: null }); });
    return () => { valendo = false; };
  }, [cardId]);

  // Resposta de outro card não é desenhada enquanto a deste não chega.
  if (!cardId || resposta?.id !== cardId) return null;
  if (resposta.itens === null) {
    return (
      <p className="text-xs text-[var(--color-muted-foreground)]">
        Não foi possível carregar o histórico de sprints.
      </p>
    );
  }
  if (resposta.itens.length === 0) return null;

  return (
    <div className="space-y-[8px]">
      <Label>Histórico de sprints</Label>
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] text-sm">
        {resposta.itens.map((item) => (
          <li
            key={item.sprint}
            className={`grid grid-cols-[1fr_1.4fr_1.4fr] items-center gap-[8px] px-[12px] py-[8px] ${
              item.aberta_aqui ? 'bg-[var(--color-accent)]' : ''
            }`}
          >
            <span className="font-medium">{item.sprint}</span>
            <span>
              {item.status_rotulo}
              {item.finalizado_em && ` em ${new Date(item.finalizado_em).toLocaleDateString('pt-BR')}`}
              {item.atual && (
                <span className="text-xs text-[var(--color-muted-foreground)]"> (agora)</span>
              )}
            </span>
            <span className="truncate text-[var(--color-muted-foreground)]">
              {item.responsavel_nome || 'Sem responsável'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
