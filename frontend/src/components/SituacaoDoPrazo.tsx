import { entregueAtrasado, prazoVencido } from '@/lib/prazoDoCard';

/**
 * O que aconteceu com o prazo, logo abaixo do campo "Prazo de Entrega".
 *
 * Sem esta linha a data do campo era lida como o dia em que o card foi
 * entregue. Lê o card SALVO, não o formulário: a frase fala do que já
 * aconteceu, não do que está sendo digitado.
 */
export function SituacaoDoPrazo({ card }: {
  card: { status: string; data_fim?: string | null; finalizado_em?: string | null } | null | undefined;
}) {
  if (!card) return null;

  if (card.status === 'finalizado' && card.finalizado_em) {
    const quando = new Date(card.finalizado_em);
    const atrasado = entregueAtrasado(card);
    return (
      <p className={`text-xs ${atrasado ? 'text-[var(--color-destructive)]' : 'text-[var(--color-muted-foreground)]'}`}>
        Concluído em {quando.toLocaleDateString('pt-BR')} às{' '}
        {quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        {card.data_fim ? (atrasado ? ', com atraso' : ', no prazo') : ''}
      </p>
    );
  }

  if (card.status !== 'inviabilizado' && prazoVencido(card.data_fim)) {
    return <p className="text-xs text-[var(--color-destructive)]">Prazo vencido</p>;
  }
  return null;
}
