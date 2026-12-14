/**
 * Valores dos campos que o RF1 (PRD de dez/2026) acrescenta ao card, exceto
 * Prioridade, Área e Tipo, que ficam nos selects de cada tela. Fica fora do
 * componente porque o ESLint (fast refresh) não aceita arquivo de componente
 * que também exporta constante.
 */
export type ValoresCamposNovos = {
  solicitante_id: string;
  contato_id: string;
  /** Só para exibir o contato já salvo sem depender do Portal estar no ar. */
  contato_nome: string;
  contato_setor: string;
  data_inicio_prevista: string;
  data_fim_prevista: string;
  prazo_solicitante: string;
};

export const CAMPOS_NOVOS_VAZIOS: ValoresCamposNovos = {
  solicitante_id: '',
  contato_id: '',
  contato_nome: '',
  contato_setor: '',
  data_inicio_prevista: '',
  data_fim_prevista: '',
  prazo_solicitante: '',
};
