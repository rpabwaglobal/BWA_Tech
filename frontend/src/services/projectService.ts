import api, { fetchAllPaginated } from './api';

/** Uma linha do log do projeto: criação, edição, (des)arquivamento, card criado, troca de Dono. */
export type LinhaDoLogDoProjeto = {
  id: number;
  criado_em: string;
  usuario_nome: string;
  acao: string;
  acao_display: string;
  detalhe: string;
  valor_anterior: string;
  valor_novo: string;
};

/** Um projeto na tela de Pessoas: um item por NOME (não por sprint). */
export type ProjetoComDonos = {
  /** Linha da sprint mais recente; é com ela que se chama `definirDonos`. */
  project_id: number;
  nome: string;
  dono: number | null;
  dono_name: string | null;
  segundo_dono: number | null;
  segundo_dono_name: string | null;
};

export type Project = {
  /** Dono e Segundo dono (RF13); null = "Sem dono". */
  dono?: number | null;
  dono_name?: string | null;
  segundo_dono?: number | null;
  segundo_dono_name?: string | null;
  /** PK do projeto. Tipado como string para uso em URLs/keys — o backend
   * armazena como inteiro (AutoField); o JS coerce via stringificação. */
  id: string;
  nome: string;
  descricao: string;
  sprint: string; // UUID
  sprint_name?: string;
  gerente_atribuido?: string | null; // UUID
  gerente_name?: string;
  desenvolvedor?: string | null; // UUID
  desenvolvedor_name?: string;
  status: string;
  status_display?: string;
  data_criacao?: string;
  data_avaliacao?: string | null;
  data_atribuicao_gerente?: string | null;
  data_inicio_desenvolvimento?: string | null;
  data_entrega?: string | null;
  data_homologacao?: string | null;
  data_adiamento_solicitada?: string | null;
  nova_data_prevista?: string | null;
  adiamento_aprovado?: boolean;
  /** Projeto sistêmico (Suporte, Sugestões, Projetos Descartados,
   * Monitoramento de Feedbacks).
   * Read-only; excluído de métricas e operações em massa. */
  is_system?: boolean;
  /** Fluxo com tela própria. `transformacao_digital` = o projeto da TD; vazio = nenhum. */
  fluxo?: string;
  /**
   * Recorte do `sprint_detail` que a API já devolve (SprintSerializer inteiro).
   * Só o que o produto pergunta a partir do projeto — tipar o objeto todo aqui
   * duplicaria `Sprint` e sairia do ar na primeira mudança do serializer.
   *
   * `sprint_detail.is_system` é como se ACHA o projeto de monitoramento sem
   * casar por nome: ele é o único projeto sistêmico pendurado na sprint
   * sistêmica (`GET /sprints/` não devolve essa sprint, então perguntar pela
   * lista de sprints não acharia nada). Ver `isProjetoMonitoramento`.
   */
  sprint_detail?: {
    id: string;
    nome?: string;
    is_system?: boolean;
    finalizada?: boolean;
  } | null;
  /** Arquivamento (soft delete reversível). Default false. Backend filtra
   * automaticamente arquivados em todos endpoints exceto quando `?arquivado=true`
   * é passado explicitamente. */
  arquivado?: boolean;
  arquivado_em?: string | null;
  /** UUID do usuário que arquivou (FK para AUTH_USER_MODEL). */
  arquivado_por?: string | null;
  arquivado_por_name?: string | null;
  /** Todas as sprints em que o projeto existiu; `sprint` é só a atual. */
  sprints?: Array<string | number>;
  cards_count?: number;
  cards_entregues_count?: number;
  cards_em_desenvolvimento_count?: number;
  /** Codename do setor dono, herdado da sprint. Os cards do projeto o espelham. */
  setor?: string | null;
  created_at?: string;
  updated_at?: string;
};

/** Resumo do impacto de uma exclusão em massa. "Em jogo" = card de projeto
 * cuja sprint está ativa AND status não-terminal. Usado pelo modal de
 * confirmação para destacar o que será perdido sem retorno. */
export type BulkDeletePreview = {
  total_projects: number;
  /** Quantos IDs foram rejeitados por serem projetos sistêmicos (Sugestões,
   * Projetos Descartados). Exibido como alerta no modal. */
  blocked_system_projects: number;
  projects: Array<{
    id: number;
    nome: string;
    total_cards: number;
    /** True se o projeto está atrelado a uma sprint não-finalizada.
     * Vem do backend (`_sprint_is_active`) — frontend NÃO deve recomputar. */
    em_sprint_ativa: boolean;
    sprint_nome: string | null;
    /** Lista parcial — limitada a `_PREVIEW_CARDS_LIMIT` (100) pelo backend. */
    cards_em_jogo: Array<{
      id: string;
      nome: string;
      status: string;
      status_display: string;
      sprint_nome: string | null;
    }>;
    /** Total real de cards em jogo (pode ser maior que `cards_em_jogo.length`). */
    cards_em_jogo_total: number;
    cards_em_jogo_truncated: boolean;
  }>;
};

/** Resposta padrão das ações em massa (archive/unarchive/delete). */
export type BulkActionResult = {
  requested: number;
  blocked_system_projects: number;
  /** Arquivar: nomes dos que ficaram por terem card em aberto (PRD RF9). */
  com_cards_em_aberto?: string[];
  // Cada action retorna sua chave específica de contagem ('arquivados',
  // 'desarquivados' ou 'deleted_projects'); somos liberais aqui.
  arquivados?: number;
  desarquivados?: number;
  deleted_projects?: number;
  cascade_total?: number;
};

export type ProjectCreate = {
  nome: string;
  descricao?: string;
  sprint: string; // UUID
  gerente_atribuido?: string | null; // UUID
  desenvolvedor?: string | null; // UUID
  status?: string;
};

export const projectService = {
  /** Todos os projetos (todas as páginas). */
  async getAll(): Promise<Project[]> {
    return fetchAllPaginated<Project>('/projects/');
  },

  /**
   * Projetos de uma sprint (todas as páginas; mais eficiente que getAll + filtrar).
   *
   * `page_size=200` é o teto negociável de `PaginacaoPadrao`: sem ele a página
   * é de 20 e uma sprint com mais projetos que isso vira idas SEQUENCIAIS ao
   * servidor (~1,2 s cada em produção), uma esperando a outra.
   */
  async getBySprint(sprintId: string): Promise<Project[]> {
    const id = encodeURIComponent(String(sprintId));
    return fetchAllPaginated<Project>(`/projects/?sprint=${id}&page_size=200`);
  },

  /** Dono e Segundo dono de cada projeto (RF13), um item por nome. */
  async getDonos(): Promise<ProjetoComDonos[]> {
    // Sem `Cache-Control: no-cache` no pedido, de propósito: a resposta não traz
    // cabeçalho de cache (nada a contornar) e, em dev, o front (5173) e a API (8000)
    // são origens diferentes, onde o CORS não libera esse cabeçalho e o navegador
    // derruba a chamada inteira, em silêncio.
    const response = await api.get('/projects/donos/');
    return response.data;
  },

  /**
   * Define Dono e/ou Segundo dono. O que não for enviado fica como está; `null`
   * limpa. Exige a permissão `manage_donos_projeto` (o servidor confere).
   */
  async definirDonos(
    projectId: number,
    donos: { dono?: number | null; segundo_dono?: number | null },
  ): Promise<void> {
    await api.patch(`/projects/${projectId}/definir-donos/`, donos);
  },

  /** Log do projeto (RF9), do mais recente para o mais antigo. */
  async getLog(id: string | number): Promise<LinhaDoLogDoProjeto[]> {
    const response = await api.get(`/projects/${id}/log/`);
    return response.data;
  },

  async getById(id: string): Promise<Project> {
    const response = await api.get(`/projects/${id}/`);
    return response.data;
  },

  async create(data: ProjectCreate): Promise<Project> {
    const response = await api.post('/projects/', data);
    return response.data;
  },

  async update(id: string, data: Partial<ProjectCreate>): Promise<Project> {
    const response = await api.patch(`/projects/${id}/`, data);
    return response.data;
  },

  async delete(id: string): Promise<void> {
    await api.delete(`/projects/${id}/`);
  },

  /** Lista APENAS projetos arquivados (tab Arquivados). Backend retorna ordenado
   * por `arquivado_em desc`. Sem paginação real (fetchAllPaginated percorre todas
   * as páginas); aceitável para a escala atual de arquivados (<centenas). */
  /** Arquivados junto: para contar o passado, em que eles trabalharam. */
  async getAllComArquivados(): Promise<Project[]> {
    return fetchAllPaginated<Project>('/projects/?arquivado=all');
  },

  async getArchived(): Promise<Project[]> {
    return fetchAllPaginated<Project>('/projects/?arquivado=true');
  },

  /** Arquivar N projetos em massa (soft, reversível). 403 se não for supervisor/admin. */
  async bulkArchive(ids: Array<string | number>): Promise<BulkActionResult> {
    const response = await api.post('/projects/bulk-archive/', { ids });
    return response.data;
  },

  /** Desarquivar N projetos em massa. 403 se não for supervisor/admin. */
  async bulkUnarchive(ids: Array<string | number>): Promise<BulkActionResult> {
    const response = await api.post('/projects/bulk-unarchive/', { ids });
    return response.data;
  },

  /** Preview do impacto antes do hard delete — lista cards em jogo por projeto. */
  async bulkDeletePreview(ids: Array<string | number>): Promise<BulkDeletePreview> {
    const response = await api.post('/projects/bulk-delete-preview/', { ids });
    return response.data;
  },

  /** Hard delete em massa. CASCADE elimina cards/logs/etc. 403 se não for supervisor/admin. */
  async bulkDelete(ids: Array<string | number>): Promise<BulkActionResult> {
    const response = await api.post('/projects/bulk-delete/', { ids });
    return response.data;
  },

  async getKanbanConfig(projectId: string): Promise<{ project: string; stages: any[] }> {
    const response = await api.get(`/projects/${projectId}/kanban-config/`);
    return response.data;
  },

  async updateKanbanConfigReorder(
    projectId: string,
    stageKeysOrder: string[],
  ): Promise<{ detail?: string }> {
    const response = await api.post(`/projects/${projectId}/kanban-config/reorder/`, {
      stage_keys_order: stageKeysOrder,
    });
    return response.data;
  },

  async addKanbanStage(projectId: string, stageKey: string): Promise<{ detail?: string }> {
    const response = await api.post(`/projects/${projectId}/kanban-config/add/`, { stage_key: stageKey });
    return response.data;
  },

  /**
   * Cria uma coluna QUE PERTENCE a este projeto.
   *
   * Diferente de `addKanbanStage`, que pendura no quadro uma etapa global já
   * existente. A coluna criada aqui é do projeto: outro projeto pode ter uma com
   * o mesmo nome e cards próprios, e renomear uma não mexe na outra.
   *
   * O backend recusa nome que gere identificador acima de 20 caracteres (o
   * limite real é o campo `status` do card) e os nomes das etapas de sistema.
   */
  async criarColunaDoProjeto(
    projectId: string,
    dados: { label: string; is_terminal?: boolean; requires_required_data?: boolean },
  ): Promise<{ detail?: string; stage_key?: string; stage_id?: number }> {
    const response = await api.post(`/projects/${projectId}/kanban-config/add/`, dados);
    return response.data;
  },

  async removeKanbanStage(
    projectId: string,
    stageKey: string,
    moveToKey?: string,
    // Obrigatório quando o destino é Inviabilizado: um motivo único para o lote.
    motivoInviabilizacao?: string,
  ): Promise<any> {
    const payload: any = { stage_key: stageKey };
    if (moveToKey) payload.move_to_key = moveToKey;
    if (motivoInviabilizacao) payload.motivo_inviabilizacao = motivoInviabilizacao;
    const response = await api.post(`/projects/${projectId}/kanban-config/remove/`, payload);
    return response.data;
  },

  async moveKanbanCards(
    projectId: string,
    fromStageKey: string,
    toStageKey: string,
    motivoInviabilizacao?: string,
  ): Promise<any> {
    const response = await api.post(`/projects/${projectId}/kanban-config/move-cards/`, {
      from_stage_key: fromStageKey,
      to_stage_key: toStageKey,
      ...(motivoInviabilizacao ? { motivo_inviabilizacao: motivoInviabilizacao } : {}),
    });
    return response.data;
  },
};
