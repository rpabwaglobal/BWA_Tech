import { cardService, type Card } from './cardService';
import { cardDateChangeRequestService, type CardDueDateChangeRequest } from './cardDateChangeRequestService';
import { cardReopenRequestService, type CardReopenRequest } from './cardReopenRequestService';
import { projectService } from './projectService';

export type AbaDeAprovacao = 'demandas' | 'datas' | 'reaberturas';

export type Pendencias = {
  demandas: Card[];
  datas: CardDueDateChangeRequest[];
  reaberturas: CardReopenRequest[];
};

export const SEM_PENDENCIAS: Pendencias = { demandas: [], datas: [], reaberturas: [] };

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

/** As três filas do painel Aprovações. Uma que falhe não derruba as outras. */
export async function carregarPendencias(): Promise<Pendencias> {
  const [demandas, datas, reaberturas] = await Promise.all([
    demandasPendentes().catch(() => []),
    cardDateChangeRequestService.list({ status: 'pending' }).catch(() => []),
    cardReopenRequestService.list({ status: 'pending', ordering: '-created_at' }).catch(() => []),
  ]);
  return { demandas, datas, reaberturas };
}
