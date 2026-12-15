// Datas travadas (PRD RF2): depois de salva, cada uma das quatro datas só muda
// por "Solicitar mudança de data". O servidor é quem barra; aqui se decide o que
// a tela mostra: cadeado, botão e o selo "Mudança pendente".
import type { Card } from '@/services/cardService';

export type CampoDeData =
  | 'data_inicio'
  | 'data_fim'
  | 'data_inicio_prevista'
  | 'data_fim_prevista';

export const CAMPOS_DE_DATA: { campo: CampoDeData; rotulo: string; soDia: boolean }[] = [
  { campo: 'data_inicio', rotulo: 'Data e Hora de Início', soDia: false },
  { campo: 'data_fim', rotulo: 'Prazo de Entrega', soDia: false },
  { campo: 'data_inicio_prevista', rotulo: 'Data Início Prevista', soDia: true },
  { campo: 'data_fim_prevista', rotulo: 'Data Fim Prevista', soDia: true },
];

export const rotuloDaData = (campo: string): string =>
  CAMPOS_DE_DATA.find((c) => c.campo === campo)?.rotulo ?? campo;

export const ehSoDia = (campo: string): boolean =>
  CAMPOS_DE_DATA.find((c) => c.campo === campo)?.soDia ?? false;

/** As datas que o card já tem salvas, e portanto não se editam direto. Projeto de
 *  sistema fica de fora, como no servidor, e card encerrado nem se edita. */
export function datasTravadas(card: Card | null | undefined): CampoDeData[] {
  if (!card) return [];
  if (card.projeto_detail?.is_system) return [];
  if (['finalizado', 'inviabilizado'].includes(card.status)) return [];
  return CAMPOS_DE_DATA.filter(({ campo }) => Boolean(card[campo])).map((c) => c.campo);
}

/** As datas do card com mudança esperando aprovação. */
export const datasPendentes = (card: Card | null | undefined): string[] =>
  card?.datas_pendentes ?? [];

/** Por que o card não pode ser concluído agora, ou null se pode (PRD RF2: o pedido de data é decidido antes). */
export const MOTIVO_DATA_PENDENTE =
  'Este card tem um pedido de mudança de data aguardando decisão. '
  + 'Peça ao supervisor para aceitar ou recusar antes de concluir.';

export function impedimentoParaConcluir(card: Card | null | undefined): string | null {
  return datasPendentes(card).length > 0 ? MOTIVO_DATA_PENDENTE : null;
}

/** O valor do campo de data/hora ou de dia, no formato que o backend lê. */
export function instanteParaApi(campo: string, valor: string): string {
  const t = valor.trim();
  if (!t) return '';
  if (ehSoDia(campo)) return `${t.slice(0, 10)}T00:00:00`;
  return /T\d{2}:\d{2}$/.test(t) ? `${t}:00` : t;
}
