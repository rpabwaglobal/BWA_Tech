import api from './api';

/** API da Transformação Digital (`/api/td/`). As regras de passagem moram no servidor:
 *  a tela só mostra o que ele responde. */
export type Opcao = { value: string; label: string };
export type AbaDoCard = 'resumo' | 'valor' | 'descoberta' | 'entrega';

export type Exigencia = {
  campo: string; rotulo: string; aba: AbaDoCard | ''; ok: boolean; etapa: string; etapa_nome: string;
};

export type Avaliacao = {
  destino: string; destino_nome: string;
  tipo: 'avancar' | 'voltar' | 'inviabilizar' | 'reabrir' | 'recusado';
  motivo: string; liberado: boolean; confirmar: boolean;
  exigencias: Exigencia[];
};

export type EtapaTD = {
  key: string; nome: string; curto: string; fase: string; aprova: string; descricao: string;
  exige: string[]; automatica: boolean;
};

export type ItemDoChecklist = { id: number; ordem: number; texto: string; ativo: boolean };

export type ConfiguracaoTD = {
  preparada: boolean; projeto: number | null; pode_editar: boolean;
  /** O Contato dos cards que vão para os devs (o Líder TD), uma pessoa do Portal. */
  contato_id: string; contato_nome: string;
  fases: { id: string; cor: string }[];
  etapas: EtapaTD[];
  limite_descoberta: number;
  /** Dias de cada alerta e lembrete (`regras.PRAZOS`). */
  prazos: { pendencia: number; parado_na_descoberta: number; sem_movimento: number; revisao_30: number; revisao_90: number };
  sistemas: string[];
  checklist: ItemDoChecklist[];
  opcoes: Record<string, Opcao[]>;
};

export type PendenciaTD = {
  id: number; codigo: string; descricao: string; de_quem: string; aberta_em: string;
  bloqueia: boolean; resolvida: boolean; resolvida_em: string | null;
  resolvida_por_nome: string; dias: number;
};

export type Iniciativa = {
  id: number; nome: string; descricao: string;
  etapa: string; etapa_nome: string; etapa_desde: string; dias_na_etapa: number; criado_em: string;
  responsavel: number | null; responsavel_nome: string; responsavel_cargo: string;
  responsavel_tecnico: number | null; responsavel_tecnico_nome: string;
  solicitante_id: string; solicitante_nome: string;
  contato_id: string; contato_nome: string; contato_setor: string;
  unidade: string; dono_processo: string; pontos_focais: string[]; natureza: string;
  como_e_hoje: string; sistema_recebe: string; sistemas_envolvidos: string[]; dados_sensiveis: string;
  tipos_retorno: string[]; horas_mes: number | null; custo_mes: number | null;
  receita_ano: number | null; volume: string; pessoas_impactadas: number | null;
  base_estimativa: string; horas_medidas: number | null; desvio_percentual: number | null;
  nota_valor: number | null; nota_urgencia: number | null; nota_risco: number | null;
  esforco: string; confianca: string; pontuacao: number | null;
  prioridade: string; prioridade_nome: string; prioridade_automatica: boolean; prioridade_sugerida: string;
  versao_ddo: string; link_ddo: string; link_prd: string;
  proximo_passo: string; proximo_passo_em: string | null; riscos: string; fora_escopo: string;
  area: string; tipo: string; prazo_solicitante: string | null;
  projeto_destino: number | null; projeto_destino_nome: string;
  aceite_dono: boolean; data_implantacao: string | null;
  links: { url: string; label: string }[];
  bloqueio: { motivo: string; de_quem: string; desde: string; dias: number } | null;
  inviabilizacao: { motivo: string; motivo_nome: string; observacao: string } | null;
  pendencias: PendenciaTD[];
  checklist: { item: number; texto: string; situacao: string; justificativa: string }[];
  prontidao: { atendidos: number; total: number; desconsiderados: number };
  vinculos: {
    card: number; nome: string; projeto: number; projeto_nome: string;
    responsavel: number | null; responsavel_nome: string;
    status: string; status_nome: string; concluido: boolean; sprint: number | null;
  }[];
  proxima: Avaliacao | null;
  para_a_fila: Avaliacao | null;
  envio_direto: Avaliacao | null;
  /** Revisão do ganho (RF-41): só em Implantado e Valor confirmado. */
  revisao: { situacao: 'no_prazo' | 'revisao_30' | 'revisao_90' | 'feita'; dias: number | null } | null;
  /** Cada permanência em cada etapa; `ate` vazio é a atual. */
  percurso: { etapa: string; desde: string; ate: string | null }[];
  /** A última passagem para os devs. */
  passagem: {
    demanda: number | null; situacao: 'aguardando' | 'aceita' | 'devolvida' | 'recolhida';
    situacao_nome: string; direto: boolean; motivo: string; criada_em: string;
    decidida_em: string | null; decidida_por_nome: string;
  } | null;
};

export type DadoDaTD = { rotulo: string; valor: string; url: string };

/** O card da TD de onde veio uma demanda ou um card dos devs. */
export type OrigemTD = {
  id: number; nome: string; etapa_nome: string; projeto_sugerido: number | null; dados: DadoDaTD[];
};

/** O que `mover` devolve: moveu, precisa confirmar, ou o servidor recusou. */
export type ResultadoDoMovimento =
  | { tipo: 'moveu'; iniciativa: Iniciativa }
  | { tipo: 'confirmar'; avaliacao: Avaliacao; conferencia: DadoDaTD[] }
  | { tipo: 'recusou'; avaliacao: Avaliacao };

const base = '/td/iniciativas/';

export const transformacaoService = {
  configuracao: async () => (await api.get<ConfiguracaoTD>('/td/configuracao/')).data,
  salvarConfiguracao: async (corpo: { limite_descoberta?: number; sistemas?: string[]; contato_id?: string }) =>
    (await api.patch<ConfiguracaoTD>('/td/configuracao/', corpo)).data,
  criarItem: async (texto: string) =>
    (await api.post<ConfiguracaoTD>('/td/checklist-itens/', { texto })).data,
  editarItem: async (id: number, corpo: { texto?: string; ativo?: boolean }) =>
    (await api.patch<ConfiguracaoTD>(`/td/checklist-itens/${id}/`, corpo)).data,

  listar: async () => (await api.get<Iniciativa[]>(base)).data,
  criar: async (corpo: Record<string, unknown>) => (await api.post<Iniciativa>(base, corpo)).data,
  salvar: async (id: number, corpo: Record<string, unknown>) =>
    (await api.patch<Iniciativa>(`${base}${id}/`, corpo)).data,

  async mover(
    id: number, destino: string,
    extra: { motivo?: string; observacao?: string; confirmado?: boolean; direto?: boolean } = {},
  ): Promise<ResultadoDoMovimento> {
    // 409 é resposta de negócio ("falta isto"), e não erro: quem chama não precisa de catch.
    const r = await api.post(`${base}${id}/mover/`, { destino, ...extra }, {
      validateStatus: (s) => (s >= 200 && s < 300) || s === 409,
    });
    if (r.status === 409) return { tipo: 'recusou', avaliacao: r.data.avaliacao };
    if (r.data.confirmar) return { tipo: 'confirmar', avaliacao: r.data.confirmar, conferencia: r.data.conferencia };
    return { tipo: 'moveu', iniciativa: r.data };
  },

  bloquear: async (id: number, corpo: { motivo: string; de_quem: string; desde: string }) =>
    (await api.post<Iniciativa>(`${base}${id}/bloqueio/`, corpo)).data,
  desbloquear: async (id: number) => (await api.delete<Iniciativa>(`${base}${id}/bloqueio/`)).data,
  abrirPendencia: async (
    id: number, corpo: { descricao: string; de_quem: string; aberta_em: string; bloqueia: boolean },
  ) => (await api.post<Iniciativa>(`${base}${id}/pendencias/`, corpo)).data,
  alterarPendencia: async (id: number, pendencia: number, corpo: Record<string, unknown>) =>
    (await api.patch<Iniciativa>(`${base}${id}/pendencias/${pendencia}/`, corpo)).data,
  responderChecklist: async (id: number, item: number, situacao: string, justificativa = '') =>
    (await api.post<Iniciativa>(`${base}${id}/checklist/`, { item, situacao, justificativa })).data,
  vincular: async (id: number, card: number) =>
    (await api.post<Iniciativa>(`${base}${id}/vinculos/`, { card })).data,
  desvincular: async (id: number, card: number) =>
    (await api.delete<Iniciativa>(`${base}${id}/vinculos/${card}/`)).data,
  abrirCorrecao: async (
    id: number, corpo: { nome: string; descricao: string; projeto: number | null; responsavel: number | null },
  ) => (await api.post<Iniciativa>(`${base}${id}/correcao/`, corpo)).data,
  /** De que card da TD vêm estes cards? Só responde pelos que vêm de algum. */
  origem: async (cards: (string | number)[]) =>
    (await api.get<Record<string, OrigemTD[]>>('/td/origem/', { params: { cards: cards.join(',') } })).data,
};
