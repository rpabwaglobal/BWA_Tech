import { cardService, type Card } from './cardService';
import { cardDateChangeRequestService, type CardDueDateChangeRequest } from './cardDateChangeRequestService';
import { cardReopenRequestService, type CardReopenRequest } from './cardReopenRequestService';
import { demandaProcessosService, type DemandaDeProcesso } from './demandaProcessosService';
import { projectService } from './projectService';

export type AbaDeAprovacao = 'demandas' | 'processos' | 'datas' | 'reaberturas';

export type Pendencias = {
  demandas: Card[];
  processos: DemandaDeProcesso[];
  datas: CardDueDateChangeRequest[];
  reaberturas: CardReopenRequest[];
};

export const SEM_PENDENCIAS: Pendencias = {
  demandas: [],
  processos: [],
  datas: [],
  reaberturas: [],
};

/**
 * A fila de demandas são os cards "A desenvolver" do projeto Sugestões.
 *
 * Só de sprint aberta: a virada leva o pendente adiante, então o que ficou
 * numa encerrada é a cópia antiga de uma demanda que já foi avaliada.
 */
export async function demandasPendentes(): Promise<Card[]> {
  const projetos = await projectService.getAll();
  const filas = projetos.filter((p) => p.nome === 'Sugestões');
  const cards = await Promise.all(
    filas.map((p) =>
      cardService.getByProjectAndStatus(p.id, 'a_desenvolver', { includeSuggestions: true }),
    ),
  );
  return cards.flat().filter((c) => !c.projeto_detail?.sprint_detail?.finalizada);
}

/** As filas do painel Aprovações. Uma que falhe não derruba as outras. */
export async function carregarPendencias(): Promise<Pendencias> {
  const [demandas, processos, datas, reaberturas] = await Promise.all([
    demandasPendentes().catch(() => []),
    // 403 para quem não avalia: a aba fica vazia, como as outras.
    demandaProcessosService.list().catch(() => []),
    cardDateChangeRequestService.list({ status: 'pending' }).catch(() => []),
    cardReopenRequestService.list({ status: 'pending', ordering: '-created_at' }).catch(() => []),
  ]);
  return { demandas, processos, datas, reaberturas };
}
