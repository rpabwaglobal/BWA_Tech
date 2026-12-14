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
  cardId: string, passagens: PassagemDeSprint[], logs: CardLog[] = [],
): CardLog[] {
  return passagens
    .filter((p) => p.encerrada_em)
    .map((p) => ({
      id: `sprint-${p.sprint}`,
      card: cardId,
      tipo_evento: 'sprint_encerrada',
      descricao: `${p.sprint} encerrada com o card em "${p.status_rotulo}"`
        + (p.responsavel_nome ? `, com ${p.responsavel_nome}.` : ', sem responsável.'),
      data: momentoDoEncerramento(p, logs),
      usuario: null,
    }) as CardLog);
}

/**
 * Quando a sprint encerrou para este card. `encerrada_em` é o fechamento
 * PREVISTO; quem finaliza antes ou depois dele faz a virada em outra hora, e o
 * marco datado no previsto aparecia depois da própria transferência. Havendo a
 * transferência para fora daquela sprint, o marco fica logo antes dela.
 */
function momentoDoEncerramento(passagem: PassagemDeSprint, logs: CardLog[]): string {
  const transferencia = logs.find((log) => log.tipo_evento === 'transferido_sprint'
    && log.descricao.includes(`transferido de "${passagem.sprint}" para`));
  if (!transferencia) return passagem.encerrada_em as string;
  return new Date(new Date(transferencia.data).getTime() - 1).toISOString();
}
