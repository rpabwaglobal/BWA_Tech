import api from './api';

/** Setor como o Geek Day o devolve dentro de um grupo. Já vem com nome e cor
 * para a tela desenhar o chip sem uma segunda ida ao catálogo de setores. */
export type GeekDaySetor = {
  id: number;
  codename: string;
  nome: string;
  cor: string | null;
};

/** Grupo de Geek Day: o conjunto de setores que sorteia junto e compartilha a
 * mesma fila (`current_cycle`). Por padrão cada setor é o seu próprio grupo —
 * o sorteio deixou de ser da empresa inteira. */
export type GeekDayGrupo = {
  id: number;
  nome: string;
  setores: number[];
  setores_detalhe: GeekDaySetor[];
  /** Só muda por `resetarSorteios` — é o ciclo da fila DESTE grupo. */
  current_cycle: number;
  updated_at: string;
};

export type GeekDayUserStatus = {
  id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  /** CODENAME do cargo — a roleta decide cor e ordenação por ele. */
  role: string;
  /** Rótulo pronto para exibir (vem do catálogo de cargos do backend). */
  role_display: string;
  profile_picture_url: string | null;
  ja_sorteado: boolean;
  /** `true` quando a pessoa tem `view_content` — o piso de leitura de
   * sprint/projeto/card, que aqui é o critério de PARTICIPAR do sorteio.
   *
   * O backend só manda quem participa OU quem já foi sorteado no ciclo atual;
   * logo `false` significa "está aqui só porque tem sorteio a desfazer" e
   * nunca deve entrar na roleta nem na coluna Participantes.
   *
   * Opcional de propósito: resposta guardada antes deste campo existir volta
   * sem ele. Teste com `participaDoTrabalho`, que falha em ABERTO — nunca com
   * `=== true`, que faria a tela sumir com todo mundo. */
  participa_do_trabalho?: boolean;
  total_sorteios: number;
  ultimo_sorteio: string | null;
};

export type GeekDayDraw = {
  id: number;
  usuario: string | number; // Pode ser string (UUID) ou number (ID)
  usuario_name: string;
  usuario_profile_picture: string | null;
  sorteado_por: string | null;
  sorteado_por_name: string | null;
  data_sorteio: string;
  data_apresentacao?: string | null; // YYYY-MM-DD
  marcado_manual: boolean;
  observacoes: string | null;
  cycle?: number;
  /** Grupo dono do sorteio — sorteio não existe "solto" na empresa. */
  grupo: number;
  grupo_nome: string;
};

/**
 * `?grupo=<id>` é o escopo de TODAS as rotas de sorteio.
 *
 * Sem o parâmetro o backend resolve o grupo do próprio usuário (pelo setor
 * primário), que é o caso comum da tela. Só mandamos o id quando o gestor está
 * olhando OUTRO grupo: passar o parâmetro sempre exigiria `manage_geekday` ou
 * `view_cross_setor` de quem apenas abre o próprio Geek Day.
 */
function escopo(grupoId?: number | null): string {
  return grupoId == null ? '' : `?grupo=${grupoId}`;
}

/** Quem pode entrar na roleta, com a marca de quem o gestor deixou dentro. */
export type GeekDayParticipante = {
  id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  role: string;
  profile_picture_url: string | null;
  participa: boolean;
};

export const geekdayService = {
  async getUsersStatus(grupoId?: number | null): Promise<GeekDayUserStatus[]> {
    const response = await api.get<GeekDayUserStatus[]>(`/geekday-draws/users_status/${escopo(grupoId)}`);
    return response.data;
  },

  async realizarSorteio(dataApresentacao?: string | null, grupoId?: number | null): Promise<GeekDayDraw> {
    const response = await api.post<GeekDayDraw>(`/geekday-draws/realizar_sorteio/${escopo(grupoId)}`, {
      data_apresentacao: dataApresentacao || null,
    });
    return response.data;
  },

  async marcarComoSorteado(
    usuarioId: string,
    observacoes?: string,
    dataApresentacao?: string | null,
    grupoId?: number | null,
  ): Promise<GeekDayDraw> {
    const response = await api.post<GeekDayDraw>(`/geekday-draws/marcar_como_sorteado/${escopo(grupoId)}`, {
      usuario_id: usuarioId,
      observacoes: observacoes || '',
      data_apresentacao: dataApresentacao || null,
    });
    return response.data;
  },

  async desmarcarComoSorteado(
    usuarioId: string,
    grupoId?: number | null,
  ): Promise<{ message: string; usuario_id: string }> {
    const response = await api.post<{ message: string; usuario_id: string }>(
      `/geekday-draws/desmarcar_como_sorteado/${escopo(grupoId)}`,
      { usuario_id: usuarioId },
    );
    return response.data;
  },

  /** Abre um novo ciclo NO GRUPO — resetar um setor não zera a fila do vizinho. */
  async resetarSorteios(
    grupoId?: number | null,
  ): Promise<{ message: string; cycle: number; grupo: number; grupo_nome: string }> {
    const response = await api.post<{ message: string; cycle: number; grupo: number; grupo_nome: string }>(
      `/geekday-draws/resetar_sorteios/${escopo(grupoId)}`,
    );
    return response.data;
  },

  /** Lista de quem pode entrar na roleta (só `manage_geekday`). Quem não atende
   * ao piso automático — visitante, inativo, admin — nem vem: o sorteio o
   * ignoraria de qualquer jeito. */
  async getParticipantes(): Promise<GeekDayParticipante[]> {
    const response = await api.get<GeekDayParticipante[]>('/geekday-draws/participantes/');
    return response.data;
  },

  /** Põe alguém dentro ou fora da roleta. Só vale para os sorteios futuros. */
  async definirParticipacao(usuarioId: string, participa: boolean): Promise<void> {
    await api.post('/geekday-draws/definir-participacao/', { usuario_id: usuarioId, participa });
  },

  async getHistorico(grupoId?: number | null): Promise<GeekDayDraw[]> {
    const response = await api.get<GeekDayDraw[]>(`/geekday-draws/historico/${escopo(grupoId)}`);
    return response.data;
  },
};

/**
 * O grupo do Geek Day — só leitura (RF11: a lista é única para a empresa).
 * Quem decide quem entra na roleta é `geekdayService.definirParticipacao`.
 */
export const geekdayGrupoService = {
  /** Grupo do usuário logado — hoje, o grupo único. A tela tira daqui o ciclo. */
  async meu(): Promise<GeekDayGrupo> {
    const response = await api.get<GeekDayGrupo>('/geekday-grupos/meu/');
    return response.data;
  },
};
