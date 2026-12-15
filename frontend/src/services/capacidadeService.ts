import api from './api';

export interface CardDaCapacidade {
  id: number;
  nome: string;
  projeto: number;
  projeto_nome: string;
  status: string;
  prioridade: string;
  prioridade_display: string;
  responsavel: number | null;
  responsavel_name: string;
  sprint_nome: string;
  prazo_solicitante: string | null;
  data_inicio_prevista: string | null;
  data_fim_prevista: string | null;
  data_fim: string | null;
  // só no calendário
  inicio?: string;
  fim?: string;
  real?: boolean;
  /** Quando o prazo venceu e o card segue em andamento: o dia em que venceu (o `fim` vira hoje). */
  fim_original?: string | null;
  mudanca_pendente?: boolean;
  linha?: number;
  // só nas abas
  sem_data_prevista?: boolean;
  prazo?: string | null;
  sprints?: number;
}

export interface DevDoCalendario {
  id: number;
  nome: string;
  cards: CardDaCapacidade[];
  linhas: number;
  sem_data: number;
  livre_em: string | null;
  /** Cards abertos com prazo já vencido: o dev não está livre. */
  atrasados?: number;
}

export interface Calendario {
  hoje: string;
  dias: string[];
  sprint: { id: number; nome: string } | null;
  /** Sprint do filtro (ou a em andamento), mesmo em período curto: diz onde a sprint termina. */
  sprint_referencia: { nome: string; fim: string } | null;
  devs: DevDoCalendario[];
}

export interface ChamadoDaCapacidade {
  id: number;
  usuario_nome: string;
  empresa: string;
  tipo: string;
  item: string;
  status: string;
  responsavel: string;
  descricao: string;
  data_abertura: string;
}

type Params = Record<string, string>;

export const capacidadeService = {
  calendario: async (params: Params) => (await api.get<Calendario>('/capacidade/', { params })).data,
  backlog: async (params: Params) =>
    (await api.get<CardDaCapacidade[]>('/capacidade/backlog/', { params })).data,
  cardsDosDevs: async (params: Params) =>
    (await api.get<CardDaCapacidade[]>('/capacidade/cards-dos-devs/', { params })).data,
  terceiraSprint: async (params: Params) =>
    (await api.get<CardDaCapacidade[]>('/capacidade/terceira-sprint/', { params })).data,
  suporte: async (params: Params) =>
    (await api.get<ChamadoDaCapacidade[]>('/capacidade/suporte/', { params })).data,
};

export interface Empurrado {
  id: number;
  nome: string;
  inicio_antes: string;
  fim_antes: string;
  inicio_depois: string;
  fim_depois: string;
  dias_de_atraso: number;
}

export interface Sugestao {
  dev: number;
  nome: string;
  entrega?: string;
  empurrados?: number;
  dias_de_atraso?: number;
  /** Todos os cards abertos do dev (com ou sem data) e quantos deles já venceram. */
  abertos?: number;
  atrasados?: number;
  /** Os próximos da fila pelo mesmo critério, para quando o sugerido não serve. */
  alternativas?: Sugestao[];
}

export interface SimulacaoDeEncaixe {
  modo: string;
  responsavel: number;
  inicio: string;
  fim: string;
  duracao: number;
  empurrados: Empurrado[];
  livre_em: string;
  sugestoes: { fica_livre_mais_cedo: Sugestao | null; menor_impacto: Sugestao | null };
}

/** O que o painel manda para simular: modo, dev e datas. O resto do card só vai ao gravar. */
export type PedidoDeEncaixe = {
  modo: string;
  responsavel: number;
  data_fim?: string;
  inicio?: string;
  duracao?: number;
};

export const encaixeService = {
  simular: async (pedido: PedidoDeEncaixe) =>
    (await api.post<SimulacaoDeEncaixe>('/capacidade/encaixe/', pedido)).data,
  encaixar: async (corpo: Record<string, unknown>) =>
    (await api.post<{ card: { id: number; nome: string }; empurrados: number }>('/cards/encaixar/', corpo)).data,
};
