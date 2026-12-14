import api from './api';

/**
 * Listas do Portal BWA que alimentam Solicitante e Contato do card (RF1).
 *
 * A consulta passa pelo backend, que cuida de cache, cópia guardada e do
 * disjuntor do Portal. `desatualizado` vem `true` quando o Portal estava fora e
 * a lista é a da última consulta que deu certo — a tela avisa, mas deixa criar.
 */
export type SolicitanteOpcao = { id: string; nome: string };

export type SolicitantesResposta = {
  gestao: SolicitanteOpcao[];
  setores: SolicitanteOpcao[];
  desatualizado: boolean;
  atualizado_em: string | null;
};

export type ContatoOpcao = { id: string; nome: string; setor: string };

export type ContatosResposta = {
  itens: ContatoOpcao[];
  total: number;
  desatualizado: boolean;
  atualizado_em: string | null;
};

export const portalCatalogoService = {
  async solicitantes(): Promise<SolicitantesResposta> {
    const r = await api.get<SolicitantesResposta>('/portal/solicitantes/');
    return r.data;
  },

  /** `deslocamento` pagina: a lista pede a página seguinte ao ser rolada até o fim. */
  async contatos(q: string, limite = 20, deslocamento = 0): Promise<ContatosResposta> {
    const r = await api.get<ContatosResposta>('/portal/contatos/', {
      params: { q, limite, deslocamento },
    });
    return r.data;
  },
};
