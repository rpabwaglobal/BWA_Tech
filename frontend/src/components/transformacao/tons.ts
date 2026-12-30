import type { Iniciativa } from '@/services/transformacaoService';

/** Cores das pílulas de situação, iguais em todas as abas da TD. */
export const TOM = {
  bom: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  atencao: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  ruim: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  neutro: 'bg-[var(--color-muted)] text-[var(--color-foreground)]',
};
export const pilula = 'inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium';
export const tomDaRevisao = (i: Pick<Iniciativa, 'revisao'>) =>
  ({ feita: TOM.bom, no_prazo: TOM.neutro, revisao_30: TOM.atencao, revisao_90: TOM.ruim }[i.revisao?.situacao ?? 'no_prazo']);
/** Há quantos dias algo espera: até 7, até 14 e acima. */
export const tomDosDias = (n: number) => (n > 14 ? TOM.ruim : n > 7 ? TOM.atencao : TOM.neutro);
