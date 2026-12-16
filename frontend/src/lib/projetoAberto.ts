// Projeto aberto (PRD RF9): todos os cards do projeto, de todas as sprints, com
// filtro de sprint e de status e exportação. A lógica fica aqui, sem tela,
// porque é o que dá para testar.
import type { Card } from '@/services/cardService';

/** A sprint em que o card está. A API a devolve em `projeto_detail`, que no card
 *  já vem apontando para a sprint DELE, e não para a do projeto. */
export function sprintDoCard(card: Card): { id: string; nome: string } | null {
  const detalhe = card.projeto_detail;
  const id = detalhe?.sprint;
  if (id === undefined || id === null || id === '') return null;
  return { id: String(id), nome: detalhe?.sprint_detail?.nome ?? `Sprint ${id}` };
}

/**
 * Chave de um card NA LISTA. O retrato (RF9) é uma cópia por sprint pela qual o card
 * passou e carrega o MESMO `id` do card vivo; usar só o `id` repete a chave React na
 * mesma coluna. Com chave repetida o React deixa nós soltos no DOM quando a lista
 * encolhe: filtrando por um responsável, ficavam na coluna cards de outra pessoa,
 * que o contador (`cards.length`) já não contava.
 */
export function chaveDoCard(card: Card): string {
  if (!card.seguiu_para) return String(card.id);
  return `${card.id}@${sprintDoCard(card)?.id ?? card.seguiu_para}`;
}

/** Sprints que têm card no projeto, da mais recente (id maior) para a mais antiga. */
export function sprintsDosCards(cards: Card[]): { id: string; nome: string }[] {
  const vistas = new Map<string, string>();
  for (const card of cards) {
    const sprint = sprintDoCard(card);
    if (sprint && !vistas.has(sprint.id)) vistas.set(sprint.id, sprint.nome);
  }
  return [...vistas.entries()]
    .map(([id, nome]) => ({ id, nome }))
    .sort((a, b) => Number(b.id) - Number(a.id));
}

/**
 * As sprints do filtro "Sprint" do projeto aberto.
 *
 * Vêm das sprints em que o PROJETO existiu (`project.sprints`), e não só das dos cards
 * carregados: a tela baixa uma sprint por vez, e se as opções saíssem dos cards, depois de
 * abrir na sprint atual ela seria a única opção e não haveria como pedir as outras.
 * Os cards carregados entram como reforço (nome de sprint que a lista geral não traz).
 */
export function opcoesDeSprint(
  idsDoProjeto: Array<string | number> | undefined,
  sprints: Array<{ id: string | number; nome: string }>,
  cards: Card[],
): { id: string; nome: string }[] {
  const nomes = new Map(sprints.map((sp) => [String(sp.id), sp.nome]));
  const opcoes = new Map<string, string>();
  for (const id of idsDoProjeto ?? []) {
    opcoes.set(String(id), nomes.get(String(id)) ?? `Sprint ${id}`);
  }
  for (const sp of sprintsDosCards(cards)) {
    if (!opcoes.has(sp.id) || opcoes.get(sp.id) === `Sprint ${sp.id}`) opcoes.set(sp.id, sp.nome);
  }
  return [...opcoes.entries()]
    .map(([id, nome]) => ({ id, nome }))
    .sort((a, b) => Number(b.id) - Number(a.id));
}

export type FiltrosDoProjeto = { sprint?: string; status?: string };

/** Vazio em um filtro é "todos". */
export function filtrarPorSprintEStatus(cards: Card[], filtros: FiltrosDoProjeto): Card[] {
  return cards.filter((card) => {
    if (filtros.status && card.status !== filtros.status) return false;
    if (filtros.sprint && sprintDoCard(card)?.id !== filtros.sprint) return false;
    return true;
  });
}

const data = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR') : '';

export const CABECALHO_DA_EXPORTACAO = [
  'Card', 'Projeto', 'Sprint', 'Status', 'Prioridade', 'Área', 'Tipo', 'Responsável',
  'Solicitante', 'Contato', 'Início previsto', 'Fim previsto', 'Início', 'Prazo de entrega',
  'Finalizado em', 'Criado em',
];

/** Uma linha por card, na ordem de `CABECALHO_DA_EXPORTACAO`. */
export function linhasDaExportacao(cards: Card[]): string[][] {
  return cards.map((card) => [
    card.nome,
    card.projeto_detail?.nome ?? '',
    sprintDoCard(card)?.nome ?? '',
    card.status_display ?? card.status,
    card.prioridade_display ?? card.prioridade ?? '',
    card.area_display ?? card.area ?? '',
    card.tipo_display ?? card.tipo ?? '',
    card.responsavel_name ?? '',
    card.solicitante_nome ?? '',
    card.contato_nome ?? '',
    data(card.data_inicio_prevista),
    data(card.data_fim_prevista),
    data(card.data_inicio),
    data(card.data_fim),
    data(card.finalizado_em),
    data(card.created_at),
  ]);
}
