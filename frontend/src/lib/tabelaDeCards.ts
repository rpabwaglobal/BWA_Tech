// Tela de cards (PRD RF7): colunas, parâmetros e linhas de exportação. Sem tela,
// para dar para testar.
export type LinhaDaTabela = {
  id: number | string;
  nome: string;
  projeto: number | string;
  projeto_nome: string;
  sprint: number | string | null;
  sprint_nome: string;
  status: string;
  status_display: string;
  area: string;
  area_display: string;
  tipo: string;
  tipo_display: string;
  prioridade: string;
  prioridade_display: string;
  solicitante_nome: string;
  contato_nome: string;
  contato_setor: string;
  responsavel: number | string | null;
  responsavel_name: string;
  created_at: string | null;
  data_inicio: string | null;
  data_fim: string | null;
  finalizado_em: string | null;
  data_inicio_prevista: string | null;
  data_fim_prevista: string | null;
  prazo_solicitante: string | null;
};

const dia = (v?: string | null) => {
  if (!v) return '';
  // Data pura (sem hora) lida como dia local: `new Date('2026-12-20')` viraria o dia anterior.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
  return d.toLocaleDateString('pt-BR');
};
const diaHora = (v?: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

/**
 * Etapas do quadro que viram `Card.status` mas não estão na lista fixa de status do servidor:
 * os cards delas aparecem na tabela, e sem estas opções o filtro de Status não achava nenhum.
 */
export const ETAPAS_DO_KANBAN: Record<string, string> = {
  backlog: 'Backlog',
  em_descoberta: 'Em Descoberta',
  demandas_recebidas: 'Demandas Recebidas',
};

/** As opções do filtro de Status da Tela de cards: os status fixos e mais as etapas do quadro. */
export function opcoesDeStatus(fixos: { value: string; label: string }[]): { value: string; label: string }[] {
  const ja = new Set(fixos.map((o) => o.value));
  return [...fixos, ...Object.entries(ETAPAS_DO_KANBAN).filter(([v]) => !ja.has(v)).map(([value, label]) => ({ value, label }))];
}

/**
 * Status sem rótulo cadastrado ("demandas_recebidas") chegam do servidor com o próprio código
 * no lugar do nome; vira "Demandas recebidas" em vez de mostrar o código cru na tela.
 */
export function rotuloDoStatus(card: { status: string; status_display: string }): string {
  const texto = card.status_display || card.status;
  if (texto === card.status && ETAPAS_DO_KANBAN[card.status]) return ETAPAS_DO_KANBAN[card.status];
  if (texto !== card.status || !/^[a-z0-9_]+$/.test(texto)) return texto;
  const frase = texto.replace(/_/g, ' ');
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

/** Uma coluna por campo do card. `ordem` é o nome que o servidor aceita; sem ele a coluna não ordena. */
export const COLUNAS: { rotulo: string; ordem?: string; valor: (c: LinhaDaTabela) => string }[] = [
  { rotulo: 'Card', ordem: 'nome', valor: (c) => c.nome },
  { rotulo: 'Projeto', ordem: 'projeto', valor: (c) => c.projeto_nome },
  { rotulo: 'Sprint', ordem: 'sprint', valor: (c) => c.sprint_nome },
  { rotulo: 'Status', ordem: 'status', valor: (c) => rotuloDoStatus(c) },
  { rotulo: 'Área', ordem: 'area', valor: (c) => c.area_display },
  { rotulo: 'Tipo', ordem: 'tipo', valor: (c) => c.tipo_display },
  { rotulo: 'Prioridade', ordem: 'prioridade', valor: (c) => c.prioridade_display },
  { rotulo: 'Solicitante', ordem: 'solicitante', valor: (c) => c.solicitante_nome },
  {
    rotulo: 'Contato',
    ordem: 'contato',
    valor: (c) => (c.contato_setor ? `${c.contato_nome} · ${c.contato_setor}` : c.contato_nome),
  },
  { rotulo: 'Responsável', ordem: 'responsavel', valor: (c) => c.responsavel_name },
  { rotulo: 'Criado em', ordem: 'criacao', valor: (c) => diaHora(c.created_at) },
  { rotulo: 'Início', ordem: 'inicio', valor: (c) => diaHora(c.data_inicio) },
  { rotulo: 'Prazo de entrega', ordem: 'entrega', valor: (c) => diaHora(c.data_fim) },
  { rotulo: 'Início previsto', ordem: 'inicio_prevista', valor: (c) => dia(c.data_inicio_prevista) },
  { rotulo: 'Fim previsto', ordem: 'fim_prevista', valor: (c) => dia(c.data_fim_prevista) },
  { rotulo: 'Prazo p/ solicitante', ordem: 'prazo_solicitante', valor: (c) => dia(c.prazo_solicitante) },
  { rotulo: 'Finalizado em', valor: (c) => diaHora(c.finalizado_em) },
];

export const CABECALHO = COLUNAS.map((c) => c.rotulo);
export const linhasDaTabela = (cards: LinhaDaTabela[]): string[][] =>
  cards.map((card) => COLUNAS.map((c) => c.valor(card)));

/** Os períodos de data da tela: prefixo do parâmetro e rótulo. */
export const PERIODOS = [
  { chave: 'criacao', rotulo: 'Criação' },
  { chave: 'inicio', rotulo: 'Início real' },
  { chave: 'entrega', rotulo: 'Entrega' },
  { chave: 'inicio_prevista', rotulo: 'Início previsto' },
  { chave: 'fim_prevista', rotulo: 'Fim previsto' },
  { chave: 'prazo_solicitante', rotulo: 'Prazo para o solicitante' },
] as const;

export type Filtros = Record<string, string>;

/** Parâmetros da consulta: campo vazio não vai. */
export function paramsDaTabela(
  filtros: Filtros,
  opcoes: { pagina: number; tamanho: number; ordem?: string },
): Record<string, string | number> {
  const params: Record<string, string | number> = { page: opcoes.pagina, page_size: opcoes.tamanho };
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor.trim()) params[chave] = valor.trim();
  }
  if (opcoes.ordem) params.ordem = opcoes.ordem;
  return params;
}

/** Clicar no cabeçalho: crescente, depois decrescente, e assim por diante. */
export function proximaOrdem(atual: string, coluna: string): string {
  return atual === coluna ? `-${coluna}` : coluna;
}

/** Card encerrado com Área, Tipo ou Prioridade antigos: pode ser reclassificado aqui (RF8). */
export function ehCardLegado(
  card: Pick<LinhaDaTabela, 'status' | 'area' | 'tipo' | 'prioridade'>,
  atuais: { area: string[]; tipo: string[]; prioridade: string[] },
): boolean {
  if (!['finalizado', 'inviabilizado'].includes(card.status)) return false;
  return (
    !atuais.area.includes(card.area) ||
    !atuais.tipo.includes(card.tipo) ||
    !atuais.prioridade.includes(card.prioridade)
  );
}
