import api from './api';
import type { LinhaDaTabela } from '@/lib/tabelaDeCards';

/** Uma linha do log de mudanças do card. */
export type LinhaDoLog = {
  id: number;
  criado_em: string;
  usuario_nome: string;
  campo_rotulo: string;
  valor_anterior: string;
  valor_novo: string;
  acao_display: string;
  motivo: string;
  aprovado_por: string;
};

export type PassagemDeSprint = {
  sprint: string;
  /** Fechamento da sprint; nulo na sprint ainda aberta. */
  encerrada_em: string | null;
  status: string;
  status_rotulo: string;
  responsavel_nome: string;
  data_fim: string | null;
  /** Quando foi concluído; só existe na sprint em que isso aconteceu. */
  finalizado_em: string | null;
  /** Sprint ainda aberta: situação ao vivo, não foto de fechamento. */
  atual: boolean;
  /** A linha correspondente ao card que está aberto na tela. */
  aberta_aqui: boolean;
};

export type ProjectDetail = {
  id: string;
  nome: string;
  descricao?: string;
  sprint?: string; // UUID
  sprint_detail?: {
    id: string;
    nome: string;
    data_inicio: string;
    fechamento_em: string;
    data_fim?: string;
    duracao_dias: number;
    supervisor: string;
    supervisor_name?: string;
    finalizada?: boolean;
  };
  gerente_atribuido?: string | null;
  gerente_name?: string;
  desenvolvedor?: string | null;
  desenvolvedor_name?: string;
  status: string;
  status_display?: string;
  /** Projeto sistêmico (Suporte, Sugestões, Projetos Descartados).
   * Quando true, deve ser excluído de métricas e operações em massa. */
  is_system?: boolean;
};

export type CardLink = {
  url: string;
  label: string;
};

export type Card = {
  id: string; // UUID
  nome: string;
  descricao: string;
  script_url?: string | null;
  links?: CardLink[];
  projeto: string; // UUID
  projeto_detail?: ProjectDetail;
  area: string;
  area_display?: string;
  tipo: string;
  tipo_display?: string;
  responsavel?: string | null; // UUID
  responsavel_name?: string;
  responsavel_role?: string;
  responsavel_profile_picture_url?: string | null;
  criado_por?: string | null; // UUID
  criado_por_name?: string;
  criado_por_profile_picture_url?: string | null;
  status: string;
  status_display?: string;
  prioridade: string;
  prioridade_display?: string;
  /** RF1 (PRD dez/2026). Solicitante e Contato guardam o id do Portal E o nome:
   *  o card nunca depende do Portal para ser exibido. Vazio nos cards antigos. */
  solicitante_id?: string;
  solicitante_nome?: string;
  contato_id?: string;
  contato_nome?: string;
  contato_setor?: string;
  data_inicio_prevista?: string | null;
  data_fim_prevista?: string | null;
  prazo_solicitante?: string | null;
  data_inicio?: string | null;
  data_fim?: string | null;
  /** Instant em que o card passou a finalizado pela última vez (API). */
  finalizado_em?: string | null;
  segundos_corridos_desenvolvimento?: number | null;
  dias_corridos_desenvolvimento?: string | null;
  dias_uteis_desenvolvimento?: number | null;
  minutos_uteis_desenvolvimento?: number | null;
  horas_uteis_desenvolvimento?: string | null;
  complexidade_selected_items?: string[];
  complexidade_selected_development?: string | null;
  complexidade_custom_items?: Array<{ id: string; label: string; hours: number }>;
  card_comment?: string | null;
  events_count?: number;
  /** Preenchido só no retrato de um card numa sprint fechada: para onde ele foi (RF9). */
  seguiu_para?: string | null;
  /** Projeto em que o card do retrato está hoje. */
  projeto_atual?: number | string | null;
  /** Score final do card (null se ainda não pontuado). DecimalField → string. */
  score_final?: string | null;
  /**
   * Checkbox "Gerar formulário de feedback". Quando o PROJETO deste card vira
   * "Entregue", o backend cria UM formulário e UM link públicos para ESTE card
   * e um card de acompanhamento no fluxo de monitoramento.
   *
   * O link NÃO vem junto do card de propósito (ele contém o token, que é a
   * credencial inteira da rota anônima) — busca-se sob demanda em
   * `pedidoFeedbackService.buscarPedidoDoCard`.
   */
  gerar_formulario_feedback?: boolean;
  /** Datas (campos) com pedido de mudança esperando aprovação: o selo "Mudança pendente". */
  datas_pendentes?: string[];
  created_at?: string;
  updated_at?: string;
};

export interface IndicadorPorSprint { sprint: string; ordem: string }
export interface Indicadores {
  total_de_cards: number;
  prazo_ao_solicitante: {
    total: number; no_prazo: number; percentual: number | null; sem_registro: number;
    por_sprint: (IndicadorPorSprint & { total: number; no_prazo: number; percentual: number })[];
  };
  solicitacoes: Record<'real' | 'previsto', {
    total: number; aprovadas: number; recusadas: number; pendentes: number;
    por_sprint: (IndicadorPorSprint & { total: number; aprovadas: number; recusadas: number; pendentes: number })[];
  }>;
  encaixes: {
    criados: number; empurrados: number;
    por_sprint: (IndicadorPorSprint & { criados: number; empurrados: number })[];
  };
  por_area: { valor: string; quantidade: number }[];
  por_tipo: { valor: string; quantidade: number }[];
  por_prioridade: { valor: string; quantidade: number }[];
  /** `valor` é o nome do projeto; `projeto` é o id, para o clique abrir a Tela de cards nele. */
  por_projeto: { valor: string; projeto: number; quantidade: number }[];
}

export type CardCreate = {
  /** Só na ida para Inviabilizado: obrigatório, vai para o log (PRD RF1). Não é lido de volta. */
  motivo_inviabilizacao?: string;
  nome: string;
  descricao?: string;
  script_url?: string | null;
  projeto: string; // UUID
  /** Só na criação: sprint em que o card nasce, quando não é a atual do projeto. */
  na_sprint?: string;
  area?: string;
  tipo?: string;
  responsavel?: string | null; // UUID
  status?: string;
  prioridade?: string;
  solicitante_id?: string;
  contato_id?: string;
  data_inicio_prevista?: string | null;
  data_fim_prevista?: string | null;
  prazo_solicitante?: string | null;
  data_inicio?: string | null;
  data_fim?: string | null;
  complexidade_selected_items?: string[];
  complexidade_selected_development?: string | null;
  complexidade_custom_items?: Array<{ id: string; label: string; hours: number }>;
  card_comment?: string | null;
  links?: CardLink[];
  /** Opcional e desmarcado por padrão — ver o comentário no tipo `Card`. */
  gerar_formulario_feedback?: boolean;
};

// Opções para os campos.
//
// DUAS LISTAS POR CAMPO (RF1/RF8 do PRD de dez/2026):
//   - `*_ATUAIS`: o que um card NOVO, ou reclassificado, pode escolher;
//   - `*_ANTIGAS`: valores que ainda existem em cards antigos e continuam sendo
//     exibidos, filtrados e somados nas métricas, mas que ninguém mais escolhe.
// `CARD_AREAS`/`CARD_TYPES`/`CARD_PRIORITIES` são a UNIÃO das duas: servem para
// rótulo e para filtro. Formulário de card usa `opcoesDoCampo`, nunca a união —
// senão a lista nova volta a oferecer valor que o backend recusa.
export const CARD_AREAS_ATUAIS = [
  { value: 'rpa', label: 'RPA' },
  { value: 'consulta', label: 'Consulta' },
  { value: 'painel', label: 'Painel' },
  { value: 'sistema', label: 'Sistema' },
  { value: 'especialista', label: 'Especialista' },
  { value: 'automacao', label: 'Automação' },
];
export const CARD_AREAS_ANTIGAS = [
  { value: 'frontend', label: 'Frontend' },
  { value: 'backend', label: 'Backend' },
  { value: 'script', label: 'Script' },
];
export const CARD_AREAS = [...CARD_AREAS_ATUAIS, ...CARD_AREAS_ANTIGAS];

export const CARD_TYPES_ATUAIS = [
  { value: 'nova_robotizacao', label: 'Nova Robotização' },
  { value: 'nova_automacao', label: 'Nova Automação' },
  { value: 'novo_painel', label: 'Novo Painel' },
  { value: 'novo_especialista', label: 'Novo Especialista' },
  { value: 'novo_sistema', label: 'Novo Sistema' },
  { value: 'feature', label: 'Feature' },
  { value: 'bug', label: 'Bug' },
  { value: 'refact_completo', label: 'Refact Completo' },
  { value: 'refact_pontual', label: 'Refact Pontual' },
  { value: 'raspagem_dados', label: 'Raspagem de Dados' },
  { value: 'manutencao', label: 'Manutenção' },
  { value: 'auditoria', label: 'Auditoria' },
  { value: 'analise_teste_qualidade', label: 'Análise/Teste/Qualidade' },
  { value: 'micro_ajuste', label: 'Micro Ajuste' },
];
export const CARD_TYPES_ANTIGOS = [
  { value: 'otimizacao_processo', label: 'Otimização de Processo' },
  { value: 'melhoria_fluxo', label: 'Melhoria de Fluxo' },
  { value: 'novo_script', label: 'Novo Script' },
  { value: 'ferramenta', label: 'Ferramenta' },
  { value: 'qualidade', label: 'Qualidade' },
  { value: 'teste_software', label: 'Teste de Software' },
  { value: 'ia', label: 'IA' },
];
export const CARD_TYPES = [...CARD_TYPES_ATUAIS, ...CARD_TYPES_ANTIGOS];

export const CARD_PRIORITIES_ATUAIS = [
  { value: 'urgente', label: 'Urgente' },
  { value: 'prioridade_bwa', label: 'Prioridade BWA' },
  { value: 'melhoria_com_ganho', label: 'Melhoria com Ganho' },
  { value: 'demais_pedidos', label: 'Demais Pedidos' },
];
export const CARD_PRIORITIES_ANTIGAS = [
  { value: 'baixa', label: 'Baixa' },
  { value: 'media', label: 'Média' },
  { value: 'alta', label: 'Alta' },
  { value: 'absoluta', label: 'Absoluta' },
];
export const CARD_PRIORITIES = [...CARD_PRIORITIES_ATUAIS, ...CARD_PRIORITIES_ANTIGAS];

type Opcao = { value: string; label: string };

/**
 * Opções de um campo num FORMULÁRIO de card: as atuais e, se o card já traz um
 * valor antigo, esse valor também — marcado "(antigo)". Sem isso o select de um
 * card antigo apareceria vazio, como se o dado tivesse sumido. Quem decide se o
 * valor antigo pode ser salvo é o backend (só vale enquanto o card não é
 * trabalhado); aqui a pessoa só enxerga o que há e escolhe uma opção atual.
 */
export function opcoesDoCampo(atuais: Opcao[], antigas: Opcao[], valor: string | undefined): Opcao[] {
  const antiga = valor ? antigas.find((o) => o.value === valor) : undefined;
  return antiga ? [...atuais, { value: antiga.value, label: `${antiga.label} (antigo)` }] : atuais;
}

/** O valor é uma das opções atuais? (Vazio e antigo: não.) */
export function ehOpcaoAtual(atuais: Opcao[], valor: string | undefined): boolean {
  return !!valor && atuais.some((o) => o.value === valor);
}

export const CARD_STATUSES = [
  { value: 'a_desenvolver', label: 'A Desenvolver' },
  { value: 'em_desenvolvimento', label: 'Em Desenvolvimento' },
  { value: 'parado_pendencias', label: 'Parado por Pendências' },
  { value: 'em_homologacao', label: 'Em Homologação' },
  { value: 'finalizado', label: 'Finalizado' },
  { value: 'inviabilizado', label: 'Inviabilizado' },
];

// Tipo para resposta paginada
type PaginatedResponse<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

/**
 * Card slim para a página de Métricas. Apenas os campos usados nos cálculos.
 * Espelha CardMetricsSerializer do backend (~75% menor que o Card completo).
 */
export type CardForMetrics = {
  id: number;
  nome: string;
  status: string;
  area: string;
  tipo: string;
  // Só para os filtros do topo das Métricas (valem para a página inteira).
  prioridade?: string;
  solicitante_nome?: string;
  contato_nome?: string;
  responsavel: number | null;
  projeto: number;
  projeto_nome: string;
  /** Flag denormalizada do projeto (substitui o nested projeto_detail.is_system). */
  projeto_is_system: boolean;
  projeto_arquivado: boolean;
  /** ID da sprint do card (o projeto pode já estar em outra). */
  sprint: number | null;
  data_inicio: string | null;
  data_fim: string | null;
  finalizado_em: string | null;
  created_at: string;
  updated_at: string;
};

const isSuggestionCard = (card: Card): boolean => {
  return card?.projeto_detail?.nome === 'Sugestões';
};

const filterSuggestionCards = (cards: Card[], includeSuggestions: boolean): Card[] => {
  if (includeSuggestions) return cards;
  return cards.filter((c) => !isSuggestionCard(c));
};

export const cardService = {
  async getAll(): Promise<Card[]> {
    return cardService.getAllWithOptions({ includeSuggestions: false });
  },

  /**
   * Versão otimizada para a página de Métricas: 1 request único, sem nested,
   * sem paginação. Cerca de 75% mais leve que getAll() e ~30x mais rápido
   * (1 request vs. N páginas sequenciais).
   */
  async getForMetrics(): Promise<CardForMetrics[]> {
    const response = await api.get<CardForMetrics[]>('/cards/metrics/');
    return response.data;
  },

  async getAllWithSuggestions(): Promise<Card[]> {
    return cardService.getAllWithOptions({ includeSuggestions: true });
  },

  async getAllWithOptions(options?: { includeSuggestions?: boolean }): Promise<Card[]> {
    const includeSuggestions = !!options?.includeSuggestions;
    const allCards: Card[] = [];
    let nextUrl: string | null = '/cards/';
    
    // Fazer requisições paginadas até obter todos os cards
    while (nextUrl) {
      const response = await api.get<PaginatedResponse<Card> | Card[]>(nextUrl);
      
      if (Array.isArray(response.data)) {
        // Se não for paginado, retornar diretamente
        return filterSuggestionCards(response.data, includeSuggestions);
      }
      
      // Se for paginado, adicionar os resultados e verificar se há próxima página
      const paginatedData = response.data as PaginatedResponse<Card>;
      allCards.push(...filterSuggestionCards((paginatedData.results || []), includeSuggestions));
      
      // Se houver próxima página, extrair o caminho da URL
      if (paginatedData.next) {
        try {
          const url = new URL(paginatedData.next);
          let path = url.pathname + url.search;
          // Remover /api/ do início se estiver presente (já está no baseURL)
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        } catch {
          // Se não for uma URL válida, tentar usar diretamente
          let path = paginatedData.next.startsWith('/') 
            ? paginatedData.next 
            : paginatedData.next.replace(/^https?:\/\/[^/]+/, '');
          // Remover /api/ do início se estiver presente
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        }
      } else {
        nextUrl = null;
      }
    }
    
    return allCards;
  },

  async getByProject(
    projectId: string,
    options?: { includeSuggestions?: boolean; incluirPassagens?: boolean },
  ): Promise<Card[]> {
    const includeSuggestions = !!options?.includeSuggestions;
    const allCards: Card[] = [];
    // `page_size` alto de propósito: o quadro precisa de TODOS os cards para
    // desenhar as colunas, e o laço abaixo busca as páginas em SEQUÊNCIA — uma
    // esperando a outra. Com a página padrão de 20, um projeto de 56 cards
    // custava três idas ao servidor. O backend limita em 200 (ver
    // config/paginacao.py), então o laço continua aqui para o caso raro de
    // passar disso.
    let nextUrl: string | null = `/cards/?projeto=${projectId}&page_size=200`;
    // Sprint fechada: o quadro mostra também quem passou por ela e seguiu (RF9).
    if (options?.incluirPassagens) nextUrl += '&incluir_passagens=1';
    
    // Fazer requisições paginadas até obter todos os cards do projeto
    while (nextUrl) {
      const response = await api.get<PaginatedResponse<Card> | Card[]>(nextUrl);
      
      if (Array.isArray(response.data)) {
        // Se não for paginado, retornar diretamente (respeitando filtro de sugestões)
        return filterSuggestionCards(response.data, includeSuggestions);
      }
      
      // Se for paginado, adicionar os resultados e verificar se há próxima página
      const paginatedData = response.data as PaginatedResponse<Card>;
      allCards.push(...(paginatedData.results || []));
      
      // Se houver próxima página, extrair o caminho da URL
      if (paginatedData.next) {
        try {
          const url = new URL(paginatedData.next);
          let path = url.pathname + url.search;
          // Remover /api/ do início se estiver presente (já está no baseURL)
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        } catch {
          // Se não for uma URL válida, tentar usar diretamente
          let path = paginatedData.next.startsWith('/') 
            ? paginatedData.next 
            : paginatedData.next.replace(/^https?:\/\/[^/]+/, '');
          // Remover /api/ do início se estiver presente
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        }
      } else {
        nextUrl = null;
      }
    }
    
    return filterSuggestionCards(allCards, includeSuggestions);
  },

  async getByProjectAndStatus(
    projectId: string,
    status: string,
    options?: { includeSuggestions?: boolean }
  ): Promise<Card[]> {
    const includeSuggestions = !!options?.includeSuggestions;
    const allCards: Card[] = [];
    let nextUrl: string | null = `/cards/?projeto=${projectId}&status=${encodeURIComponent(status)}`;

    while (nextUrl) {
      const response = await api.get<PaginatedResponse<Card> | Card[]>(nextUrl);

      if (Array.isArray(response.data)) {
        // Se não for paginado, retornar diretamente (respeitando filtro de sugestões)
        return filterSuggestionCards(response.data, includeSuggestions);
      }

      const paginatedData = response.data as PaginatedResponse<Card>;
      allCards.push(...(paginatedData.results || []));

      if (paginatedData.next) {
        try {
          const url = new URL(paginatedData.next);
          let path = url.pathname + url.search;
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        } catch {
          let path = paginatedData.next.startsWith('/')
            ? paginatedData.next
            : paginatedData.next.replace(/^https?:\/\/[^/]+/, '');
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        }
      } else {
        nextUrl = null;
      }
    }

    return filterSuggestionCards(allCards, includeSuggestions);
  },

  async getByResponsavel(userId: string): Promise<Card[]> {
    const allCards: Card[] = [];
    let nextUrl: string | null = `/cards/?responsavel=${userId}`;
    
    // Fazer requisições paginadas até obter todos os cards do responsável
    while (nextUrl) {
      const response = await api.get<PaginatedResponse<Card> | Card[]>(nextUrl);
      
      if (Array.isArray(response.data)) {
        // Se não for paginado, retornar diretamente
        return response.data;
      }
      
      // Se for paginado, adicionar os resultados e verificar se há próxima página
      const paginatedData = response.data as PaginatedResponse<Card>;
      allCards.push(...(paginatedData.results || []));
      
      // Se houver próxima página, extrair o caminho da URL
      if (paginatedData.next) {
        try {
          const url = new URL(paginatedData.next);
          let path = url.pathname + url.search;
          // Remover /api/ do início se estiver presente (já está no baseURL)
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        } catch {
          // Se não for uma URL válida, tentar usar diretamente
          let path = paginatedData.next.startsWith('/') 
            ? paginatedData.next 
            : paginatedData.next.replace(/^https?:\/\/[^/]+/, '');
          // Remover /api/ do início se estiver presente
          if (path.startsWith('/api/')) {
            path = path.substring(4); // Remove '/api'
          }
          nextUrl = path;
        }
      } else {
        nextUrl = null;
      }
    }
    
    return allCards;
  },

  /** A Tela de cards (RF7): uma página da tabela, já filtrada e ordenada pelo servidor. */
  async tabela(
    params: Record<string, string | number>,
  ): Promise<{ count: number; results: LinhaDaTabela[] }> {
    const response = await api.get('/cards/tabela/', { params });
    return response.data;
  },

  /** O log de mudanças do card (RF3). Exige a permissão `view_card_log`. */
  async logMudancas(id: string | number): Promise<LinhaDoLog[]> {
    const response = await api.get(`/cards/${id}/log-mudancas/`, { params: { page_size: 200 } });
    return Array.isArray(response.data) ? response.data : response.data.results;
  },

  /** Indicadores da tela Métricas (RF6), sobre os cards dos filtros. */
  async indicadores(params: Record<string, string>): Promise<Indicadores> {
    const response = await api.get<Indicadores>('/cards/indicadores/', { params });
    return response.data;
  },

  async getById(id: string): Promise<Card> {
    const response = await api.get(`/cards/${id}/`);
    return response.data;
  },

  /** As sprints por onde o card passou; vazio se nunca saiu da atual. */
  async historicoSprints(id: string | number): Promise<PassagemDeSprint[]> {
    const response = await api.get(`/cards/${id}/historico-sprints/`);
    return response.data;
  },

  async create(data: CardCreate): Promise<Card> {
    const response = await api.post('/cards/', data);
    return response.data;
  },

  async update(id: string, data: Partial<CardCreate>): Promise<Card> {
    const response = await api.patch(`/cards/${id}/`, data);
    return response.data;
  },

  async delete(id: string): Promise<void> {
    await api.delete(`/cards/${id}/`);
  },

  /**
   * Recusa uma demanda da fila "Demandas a avaliar".
   *
   * O servidor arquiva o card em "Projetos Descartados" e o encerra como
   * inviabilizado. NÃO é um `update` disfarçado: o projeto de descarte precisa
   * nascer marcado como sistêmico, e `is_system` é somente leitura na API de
   * projetos — de propósito. Feito daqui com dois `update`, cada recusa criaria
   * um projeto comum e passaria a contar como trabalho em aberto em relatório e
   * dashboard. A regra de quem pode recusar também mora lá.
   */
  async recusarDemanda(id: string): Promise<Card> {
    const response = await api.post(`/cards/${id}/recusar/`);
    return response.data;
  },
};
