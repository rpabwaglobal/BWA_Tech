import api from './api';

/** Pedido vindo da Gestão de Demandas de Processos do Portal, ainda sem card. */
export type DemandaDeProcesso = {
  id: string;
  /** Código no Portal (GDP-AAAA-NNNN). */
  codigo: string;
  titulo: string;
  descricao: string;
  solicitante_nome: string;
  enviado_por_nome: string;
  /** Sugestão de tipo de card; vazio quando não há equivalente. */
  tipo: string;
  created_at: string;
};

export const demandaProcessosService = {
  async list(): Promise<DemandaDeProcesso[]> {
    return (await api.get('/demandas-processos/')).data;
  },
  async get(id: string): Promise<DemandaDeProcesso> {
    return (await api.get(`/demandas-processos/${id}/`)).data;
  },
  async recusar(id: string, justificativa: string): Promise<void> {
    await api.post(`/demandas-processos/${id}/recusar/`, { justificativa });
  },
};
