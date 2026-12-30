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
  /** Campos da Transformação Digital, já em texto; `null` nos outros cards. */
  td?: Record<string, string> | null;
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
export type ColunaDaTabela = { rotulo: string; ordem?: string; valor: (c: LinhaDaTabela) => string };
export const COLUNAS: ColunaDaTabela[] = [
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

const daTD = (rotulo: string, campo: string, ordem?: string): ColunaDaTabela =>
  ({ rotulo, ordem, valor: (c) => c.td?.[campo] ?? '' });

/** Colunas da Transformação Digital: só aparecem quando a consulta é da TD (`consultaDaTD`). */
export const COLUNAS_TD: ColunaDaTabela[] = [
  daTD('Pontuação', 'pontuacao'),
  daTD('Nota de valor', 'nota_valor'),
  daTD('Nota de urgência', 'nota_urgencia'),
  daTD('Nota de risco', 'nota_risco'),
  daTD('Esforço', 'esforco'),
  daTD('Confiança', 'confianca'),
  daTD('Natureza', 'natureza', 'td_natureza'),
  daTD('Tipo de retorno', 'tipos_retorno'),
  daTD('Horas por mês (est.)', 'horas_mes', 'td_horas_mes'),
  daTD('Custo evitado por mês', 'custo_mes', 'td_custo_mes'),
  daTD('Receita por ano', 'receita_ano', 'td_receita_ano'),
  daTD('Base da estimativa', 'base_estimativa'),
  daTD('Horas medidas', 'horas_medidas', 'td_horas_medidas'),
  daTD('Volume', 'volume'),
  daTD('Pessoas impactadas', 'pessoas_impactadas', 'td_pessoas_impactadas'),
  daTD('Dono do processo', 'dono_processo', 'td_dono_processo'),
  daTD('Pontos focais', 'pontos_focais'),
  daTD('Unidade', 'unidade'),
  daTD('Como é feito hoje', 'como_e_hoje'),
  daTD('Sistema que recebe', 'sistema_recebe'),
  daTD('Sistemas envolvidos', 'sistemas_envolvidos'),
  daTD('Dados sensíveis', 'dados_sensiveis'),
  daTD('Responsável técnico', 'responsavel_tecnico'),
  daTD('Versão do DDO', 'versao_ddo'),
  daTD('Link do DDO', 'link_ddo'),
  daTD('Link do PRD', 'link_prd'),
  daTD('Próximo passo', 'proximo_passo'),
  daTD('Data do próximo passo', 'proximo_passo_em', 'td_proximo_passo_em'),
  daTD('Riscos', 'riscos'),
  daTD('Fora do escopo', 'fora_escopo'),
  daTD('Projeto sugerido', 'projeto_destino'),
  daTD('Aceite do dono', 'aceite_dono'),
  daTD('Data de implantação', 'data_implantacao', 'td_data_implantacao'),
  daTD('Bloqueio', 'bloqueio', 'td_bloqueio'),
  daTD('Motivo da inviabilização', 'motivo_inviabilizacao'),
];

/** Filtros da TD na tela Cards, na ordem dos campos. O servidor é `transformacao/tabela.py`. */
export const FILTROS_TD = {
  opcoes: [['natureza', 'Natureza'], ['tipos_retorno', 'Tipo de retorno'], ['unidade', 'Unidade'],
    ['base_estimativa', 'Base da estimativa'], ['dados_sensiveis', 'Dados sensíveis'], ['esforco', 'Esforço'],
    ['confianca', 'Confiança'], ['projeto_destino', 'Projeto sugerido'], ['motivo_inviabilizacao', 'Motivo da inviabilização']],
  sistemas: [['sistema_recebe', 'Sistema que recebe'], ['sistemas_envolvidos', 'Sistema envolvido']],
  minimos: [['nota_valor', 'Nota de valor'], ['nota_urgencia', 'Nota de urgência'], ['nota_risco', 'Nota de risco'],
    ['horas_mes', 'Horas por mês'], ['custo_mes', 'Custo evitado por mês'], ['receita_ano', 'Receita por ano'],
    ['horas_medidas', 'Horas medidas'], ['pessoas_impactadas', 'Pessoas impactadas']],
  periodos: [['data_implantacao', 'Implantação'], ['proximo_passo_em', 'Próximo passo']],
} as const;

/** A consulta é da TD quando há filtro dela ou o projeto filtrado é o dela. Fora
 *  disso os campos da TD não aparecem: ninguém mais os usa. */
export const consultaDaTD = (filtros: Filtros, projetoDaTD: number | null | undefined): boolean =>
  Object.entries(filtros).some(([k, v]) => k.startsWith('td_') && !!v)
  || (!!projetoDaTD && filtros.projeto === String(projetoDaTD));

export const CABECALHO = COLUNAS.map((c) => c.rotulo);
export const linhasDaTabela = (cards: LinhaDaTabela[], colunas = COLUNAS): string[][] =>
  cards.map((card) => colunas.map((c) => c.valor(card)));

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
