import type { CardLog } from '@/services/cardLogService';
import type { PassagemDeSprint } from '@/services/cardService';

/**
 * O fechamento de cada sprint por onde o card passou, como evento da timeline.
 *
 * Não é gravado como log: a fonte é o histórico de sprints, e duas cópias da
 * mesma informação acabariam discordando. A sprint aberta fica de fora porque
 * ainda não encerrou.
 */
export function marcosDeSprint(
  cardId: string, passagens: PassagemDeSprint[],
): CardLog[] {
  return passagens
    .filter((p) => p.encerrada_em)
    .map((p) => ({
      id: `sprint-${p.sprint}`,
      card: cardId,
      tipo_evento: 'sprint_encerrada',
      descricao: `${p.sprint} encerrada com o card em "${p.status_rotulo}"`
        + (p.responsavel_nome ? `, com ${p.responsavel_nome}.` : ', sem responsável.'),
      data: p.encerrada_em as string,
      usuario: null,
    }) as CardLog);
}
