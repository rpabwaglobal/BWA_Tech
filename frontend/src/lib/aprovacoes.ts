import type { AbaDeAprovacao } from '@/services/aprovacoesService';
import { hasPermission } from '@/lib/permissions';

/** O painel Aprovações é montado no Layout; este evento o abre de qualquer tela. */
export const EVENTO_ABRIR_APROVACOES = 'abrirAprovacoes';

export function abrirAprovacoes(aba?: AbaDeAprovacao) {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_APROVACOES, { detail: { aba } }));
}

/** Quem pode avaliar cada fila. O painel aparece para quem avalia alguma. */
export function filasQueAvalia(user: Parameters<typeof hasPermission>[0]) {
  return {
    demandas: hasPermission(user, 'manage_projects'),
    processos: hasPermission(user, 'manage_projects'),
    datas: hasPermission(user, 'approve_due_date_requests'),
    reaberturas: hasPermission(user, 'approve_card_reopen'),
  };
}
