import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { useSprintKanbanWebSocket, type KanbanChangedEvent } from '@/hooks/useSprintKanbanWebSocket';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CardAnexosSection } from '@/components/CardAnexosSection';
import { CardFeedbackSection } from '@/components/CardFeedbackSection';
import { isProjetoMonitoramento } from '@/lib/monitoramentoFeedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { DateTimePicker } from '@/components/ui/datetime-picker';
import { Textarea } from '@/components/ui/textarea';
import { UserSelect } from '@/components/ui/user-select';
import { RequestDueDateChangeModal } from '@/components/RequestDueDateChangeModal';
import { RequestCardReopenModal } from '@/components/RequestCardReopenModal';
import { SprintPeriodHelpNote } from '@/components/SprintPeriodHelpNote';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { sprintService, type SprintBundle } from '@/services/sprintService';
import { cachedFetch, invalidateCache, METRICS_BUNDLE_CACHE_KEY } from '@/lib/cachedFetch';
import { entregueAtrasado, instanteDoVeredito, prazoVencido } from '@/lib/prazoDoCard';
import { projectService } from '@/services/projectService';
import {
  cardService, CARD_STATUSES, CARD_AREAS, CARD_TYPES, CARD_PRIORITIES,
  CARD_AREAS_ATUAIS, CARD_AREAS_ANTIGAS, CARD_TYPES_ATUAIS, CARD_TYPES_ANTIGOS,
  CARD_PRIORITIES_ATUAIS, CARD_PRIORITIES_ANTIGAS, opcoesDoCampo, ehOpcaoAtual,
} from '@/services/cardService';
import { CamposNovosCard } from '@/components/CamposNovosCard';
import { CardDaTD } from '@/components/transformacao/DadosDaTD';
import { SolicitarMudancaDeData } from '@/components/SolicitarMudancaDeData';
import { datasTravadas, impedimentoParaConcluir } from '@/lib/datasTravadas';
import { DescricaoDoCard } from '@/components/DescricaoDoCard';
import { HistoricoSprints } from '@/components/HistoricoSprints';
import { VerCardModal } from '@/components/VerCardModal';
import { SituacaoDoPrazo } from '@/components/SituacaoDoPrazo';
import { CAMPOS_NOVOS_VAZIOS } from '@/lib/camposNovos';
import { ordenarPorCards } from '@/lib/projetoSprint';
import { GerenciarProjetosDialog } from '@/components/GerenciarProjetosDialog';
import { usePendencias } from '@/hooks/usePendencias';
import { abrirAprovacoes, filasQueAvalia } from '@/lib/aprovacoes';
import { abrirDemandas } from '@/lib/demandas';
import { userService } from '@/services/userService';
import { cardLogService } from '@/services/cardLogService';
import { cardPinService } from '@/services/cardPinService';
import { CardLogsModal } from '@/components/CardLogsModal';
import type { Sprint } from '@/services/sprintService';
import type { Project } from '@/services/projectService';
import type { Card as CardType, CardLink } from '@/services/cardService';
import { opcoesDeStatus } from '@/lib/tabelaDeCards';
import { createPortal } from 'react-dom';
import {
  DndContext, DragOverlay, PointerSensor, pointerWithin, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  ANIMACAO_DE_SOLTAR_ESTILINGUE, MEDICAO_DO_ARRASTO, assentarCard, marcarArrastoNoDocumento,
} from '@/lib/arrastar';
import { ArrastoEstilingue } from '@/components/kanban/ArrastoEstilingue';
import { CartaoArrastavel, ColunaSoltavel } from '@/components/kanban/ArrastoPorStatus';
import { PendenciaModal } from '@/components/PendenciaModal';
import { ConclusaoModal } from '@/components/ConclusaoModal';
import { decidirMovimento } from '@/lib/arrastoPorStatus';
import { diferencaDeEtapas, ETAPAS_PADRAO, ordenarEtapas } from '@/lib/etapasIniciais';
import { kanbanStageService, type KanbanStage } from '@/services/kanbanStageService';
import type { User as UserType } from '@/services/userService';
import { ROUTES } from '@/routes';
import { lerAbrir, retornoPara } from '@/lib/voltar';
import {
  Plus,
  Calendar,
  Clock,
  FolderKanban,
  Loader2,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Zap,
  Users,
  ArrowLeft,
  User,
  LayoutGrid,
  Settings,
  AlertCircle,
  CheckCircle2,
  Circle,
  XCircle,
  ExternalLink,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Lock,
  List,
  Check,
  Columns3,
  FileSpreadsheet,
  Download,
  Filter,
  Trophy,
  ListChecks,
  Share2,
  ClipboardCheck,
  Lightbulb,
} from 'lucide-react';
import { calcularDiasTotais, calcularDiasUteis, formatDate, formatDateTime } from '@/lib/dateUtils';
import { ATRASADO_STATUS_BADGE } from '@/lib/dueDateBadgeClasses';
import { QuickCreateCardModal } from '@/components/QuickCreateCardModal';
import { CompartilharSetoresDialog } from '@/components/CompartilharSetoresDialog';
import {
  fechamentoIsoToDatetimeLocal,
  datetimeLocalToFechamentoIso,
  isSprintPastFechamento,
  sprintFimDiaParaCalendario,
  sprintInicioDiaParaCalendario,
  isSprintEmAndamentoJanela,
} from '@/lib/sprintFechamento';
import {
  getColumnDefsByGroup,
  SPRINT_CARDS_COLUMN_DEFS,
  SPRINT_CARDS_COLUMN_IDS,
  type ColumnGroup,
  formatColumnValueForDisplay,
} from '@/lib/sprintCardsColumns';
import { exportCardsToCSV, exportCardsToXLSX } from '@/lib/exportCards';
import {
  getPriorityLabel,
  getPriorityStyle,
  kanbanCardInkTextClass,
  getKanbanAreaBadgeClasses,
  kanbanMutedChipOnPastelClass,
  kanbanScriptLinkOnPastelClass,
} from '@/lib/priorityColors';
import { cn, normalizeExternalUrl } from '@/lib/utils';
import { dadosBasicosFaltando, explicarPendencias, NOME_DO_DADO } from '@/lib/camposNovos';
import {
  readShowPriorityColorsOnKanbanCards,
  SHOW_PRIORITY_COLORS_ON_KANBAN_CARDS_KEY,
} from '@/lib/kanbanCardDisplayPreference';

type CardSortField = 'nome' | 'created_at' | 'responsavel_name' | 'prioridade' | 'status' | 'area' | 'tipo';
type CardSortDirection = 'asc' | 'desc';

type ProjectStageConfig = {
  id: string;
  label: string;
  is_terminal: boolean;
  requires_required_data: boolean;
};

const DEFAULT_SPRINT_STAGE_CONFIGS: ProjectStageConfig[] = [
  { id: 'a_desenvolver', label: 'A Desenvolver', is_terminal: false, requires_required_data: false },
  { id: 'em_desenvolvimento', label: 'Em Desenvolvimento', is_terminal: false, requires_required_data: true },
  { id: 'parado_pendencias', label: 'Parado por Pendências', is_terminal: false, requires_required_data: true },
  { id: 'em_homologacao', label: 'Em Homologação', is_terminal: false, requires_required_data: true },
  { id: 'finalizado', label: 'Finalizado', is_terminal: true, requires_required_data: true },
  { id: 'inviabilizado', label: 'Inviabilizado', is_terminal: true, requires_required_data: false },
];

/**
 * Junta as etapas de vários projetos numa única lista de colunas, preservando a
 * ordem relativa de cada projeto (usado em "Meus Cards → Por status").
 *
 * As etapas são POR PROJETO (cada um tem as suas, em ordem definida pelo
 * supervisor), mas `Card.status` guarda a chave da etapa — então a mesma chave
 * em dois projetos é a mesma coluna. Uma etapa nova entra logo depois da
 * anterior do próprio projeto, e não no fim, para que "Em Homologação" não
 * acabe depois de "Finalizado" só porque outro projeto a trouxe primeiro.
 */
function mesclarEtapas(listas: ProjectStageConfig[][]): ProjectStageConfig[] {
  const out: ProjectStageConfig[] = [];
  for (const lista of listas) {
    let ultimo = -1;
    for (const etapa of lista) {
      const i = out.findIndex((e) => e.id === etapa.id);
      if (i >= 0) {
        ultimo = i;
        continue;
      }
      out.splice(ultimo + 1, 0, etapa);
      ultimo += 1;
    }
  }
  return out;
}

/** Os status fixos mais as etapas do quadro (Backlog, Em Descoberta, Demandas Recebidas): sem elas não havia como filtrar o Backlog. */
const OPCOES_DE_STATUS = opcoesDeStatus(CARD_STATUSES);

/** Chars do maior rótulo do filtro de status + margem para ícone funil, seta e padding */
const STATUS_FILTER_TRIGGER_CH =
  Math.max('Todos os status'.length, ...OPCOES_DE_STATUS.map((s) => s.label.length)) + 11;

// Nome exibido para usuários: Primeiro nome + primeiro sobrenome
const getShortDisplayName = (user: UserType): string => {
  const firstRaw = user.first_name?.trim() ?? '';
  const lastRaw = user.last_name?.trim() ?? '';

  const firstParts = firstRaw.split(/\s+/).filter(Boolean);
  const lastParts = lastRaw.split(/\s+/).filter(Boolean);

  const firstName = firstParts[0] ?? '';
  const firstSurname = lastParts[0] ?? (firstParts.length > 1 ? firstParts[1] : '');

  const name = `${firstName} ${firstSurname}`.trim();
  return name || user.username || '';
};

/** Por quanto tempo a marca de "eu já apliquei este card" vale. Fora do
 *  componente: dentro, um `useCallback([])` capturaria a constante do primeiro
 *  render, o que funciona por acidente e confunde quem lê. */
const VALIDADE_DA_MARCA_MS = 15_000;

export default function SprintDetails() {
  const { sprintId, cardId } = useParams<{ sprintId: string; cardId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [sprint, setSprint] = useState<Sprint | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [cards, setCards] = useState<CardType[]>([]);
  // Atalhos rápidos (mesmos do Dashboard).
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  // Quem volta de um projeto aberto por Gerenciar Projetos reencontra o diálogo aberto.
  const location = useLocation();
  const [gerenciarProjetosOpen, setGerenciarProjetosOpen] = useState(
    () => lerAbrir(location.state) === 'gerenciar_projetos',
  );
  // O pedido de abrir vale uma vez: sem limpar, recarregar a página reabriria o diálogo.
  useEffect(() => {
    if (lerAbrir(location.state)) navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);

  /** Invalida o cache SWR desta sprint + o cache de métricas globais.
   * Chamar SEMPRE que um card é criado/editado/movido/excluído (local ou
   * via WebSocket). Evita que a próxima visita à página mostre dados velhos. */
  const invalidateCardCaches = useCallback(() => {
    if (sprintId) invalidateCache(`sprint-bundle:${sprintId}`);
    // Constante compartilhada, não string solta: a chave é versionada e
    // repetir o literal aqui já fez a invalidação divergir da gravação.
    invalidateCache(METRICS_BUNDLE_CACHE_KEY);
  }, [sprintId]);

  /**
   * Cards que ESTA tela acabou de atualizar sozinha.
   *
   * O eco do WebSocket chega logo depois de qualquer mutação — inclusive das
   * que a própria página já aplicou no estado local. Recarregar o pacote
   * inteiro nesse caso é trabalho jogado fora, e foi o que abriu espaço para o
   * card finalizado voltar a aparecer como "em desenvolvimento".
   *
   * O CRITÉRIO É "EU JÁ APLIQUEI", e não "fui eu que fiz". A diferença importa:
   * o `QuickCreateCardModal` desta tela é montado sem `onSuccess`, então um
   * card criado por ele NÃO passa pelo estado local — e depende justamente
   * deste recarregamento para aparecer. Um anti-eco por autor faria esse card
   * sumir até um F5.
   *
   * A marca expira: se o evento não chegar (rede caiu, sprint saiu de
   * andamento), a entrada velha não pode calar um recarregamento legítimo mais
   * tarde.
   */
  const aplicadosLocalmenteRef = useRef<Map<string, number>>(new Map());
  const marcarAplicadoLocalmente = useCallback((cardId: string | number) => {
    aplicadosLocalmenteRef.current.set(String(cardId), Date.now());
  }, []);
  const jaApliqueiEsteCard = useCallback((cardId: number | null) => {
    if (cardId === null) return false;
    const chave = String(cardId);
    const quando = aplicadosLocalmenteRef.current.get(chave);
    if (quando === undefined) return false;

    // NÃO CONSOME A MARCA. Escrevi assim primeiro, achando que um eco bastava:
    // uma movimentação dispara DOIS avisos (o hook chama este handler pelo
    // `card_moved` e de novo pelo `kanban_changed`), então o segundo não
    // encontraria a marca e recarregaria assim mesmo — anti-eco nenhum. A marca
    // vale pela janela toda e some pela validade.
    if (Date.now() - quando >= VALIDADE_DA_MARCA_MS) {
      aplicadosLocalmenteRef.current.delete(chave);
      return false;
    }
    return true;
  }, []);

  // Real-time: outros usuários movendo cards aparecem aqui sem F5.
  // Backend só dispara broadcast se a sprint estiver em andamento.
  const handleCardMovedRealtime = useCallback(
    (evt: { card_id: number; new_status: string; actor_user_id: number | null }) => {
      // Anti-eco: se foi o próprio usuário que moveu, já atualizou via PATCH
      if (user?.id !== undefined && String(evt.actor_user_id) === String(user.id)) return;
      setCards((prev) =>
        prev.map((c) =>
          String(c.id) === String(evt.card_id) ? { ...c, status: evt.new_status as CardType['status'] } : c
        )
      );
      // Outro usuário moveu → cache local fica defasado.
      invalidateCardCaches();
    },
    [user?.id, invalidateCardCaches]
  );

  /**
   * CARD CRIADO OU APAGADO POR QUALQUER UM APARECE SEM F5.
   *
   * Mesma lacuna que a pagina do projeto tinha: o backend ja transmitia
   * `kanban_changed` na criacao do card e o hook ja expunha `onKanbanChanged`
   * (a documentacao dele diz "criacao/exclusao de card"), mas esta tela so
   * registrava `onCardMoved`. Movimentacao chegava; criacao passava batido.
   *
   * Recarrega o BUNDLE com `force`, e nao so a lista de cards: um card novo
   * pode vir junto de um projeto novo, e o quadro daqui e montado por projeto.
   * `invalidateCardCaches` antes porque o bundle passa pelo cache local.
   *
   * DEBOUNCE porque um unico movimento dispara DOIS eventos (`card_moved` e
   * `kanban_changed`), e uma criacao em lote dispararia um por card.
   */
  const refetchAgendadoRef = useRef<number | null>(null);
  const handleKanbanChangedRealtime = useCallback((evt: KanbanChangedEvent) => {
    // ECO DE MUDANÇA QUE ESTA TELA JÁ APLICOU: nada a fazer. As duas condições
    // são necessárias — ver a explicação em `aplicadosLocalmenteRef`.
    const souEu = user?.id !== undefined && String(evt.actor_user_id) === String(user.id);
    if (souEu && jaApliqueiEsteCard(evt.card_id)) return;

    if (refetchAgendadoRef.current !== null) {
      window.clearTimeout(refetchAgendadoRef.current);
    }
    refetchAgendadoRef.current = window.setTimeout(() => {
      refetchAgendadoRef.current = null;
      invalidateCardCaches();
      void loadDataRef.current?.({ force: true });
    }, 400);
  }, [invalidateCardCaches, jaApliqueiEsteCard, user?.id]);

  useEffect(() => {
    return () => {
      if (refetchAgendadoRef.current !== null) {
        window.clearTimeout(refetchAgendadoRef.current);
      }
    };
  }, []);

  useSprintKanbanWebSocket({
    sprintId: sprint?.id ?? sprintId ?? null,
    enabled: !!(sprint?.id ?? sprintId),
    onCardMoved: handleCardMovedRealtime,
    onKanbanChanged: handleKanbanChangedRealtime,
  });

  // `loadData` e declarada mais abaixo neste componente. A ref quebra a
  // dependencia de ORDEM: o handler do WebSocket e criado aqui em cima e so
  // dispara depois da montagem, quando a ref ja aponta para a funcao.
  const loadDataRef = useRef<((options?: { force?: boolean }) => Promise<void>) | null>(null);

  const [searchParams] = useSearchParams();
  const [projectKanbanStagesByProjectId, setProjectKanbanStagesByProjectId] = useState<
    Record<string, ProjectStageConfig[]>
  >({});
  const [users, setUsers] = useState<UserType[]>([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState<'kanban' | 'lista'>('kanban');
  const [showPriorityColorsOnCards, setShowPriorityColorsOnCards] = useState(readShowPriorityColorsOnKanbanCards);
  const [selectedColumnIds, setSelectedColumnIds] = useState<string[]>(SPRINT_CARDS_COLUMN_IDS);
  const [columnsDialogOpen, setColumnsDialogOpen] = useState(false);
  /** Lista: colunas com células expandidas (texto completo) */
  const [listExpandedColumnIds, setListExpandedColumnIds] = useState<Set<string>>(() => new Set());
  /** Lista: como no Excel — mostrar conteúdo completo em todas as colunas */
  const [listExpandAllColumns, setListExpandAllColumns] = useState(false);
  const listHeaderClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (viewMode !== 'lista') {
      setListExpandedColumnIds(new Set());
      setListExpandAllColumns(false);
    }
  }, [viewMode]);

  useEffect(() => {
    setListExpandedColumnIds(new Set());
    setListExpandAllColumns(false);
  }, [selectedColumnIds.join('|')]);

  useEffect(() => {
    return () => {
      if (listHeaderClickTimerRef.current) {
        clearTimeout(listHeaderClickTimerRef.current);
        listHeaderClickTimerRef.current = null;
      }
    };
  }, []);

  // Search and filter state for cards
  const [cardSearchQuery, setCardSearchQuery] = useState('');
  const [cardSortField, setCardSortField] = useState<CardSortField>('created_at');
  const [cardSortDirection, setCardSortDirection] = useState<CardSortDirection>('desc');
  const [showCardFilters, setShowCardFilters] = useState(false);

  // Filter state for projects
  const [projectStatusFilter, setProjectStatusFilter] = useState<string>('');
  const [projectDeveloperFilter, setProjectDeveloperFilter] = useState<string>('');
  // "Meus Cards" (Atalhos Rápidos) aparece aceso/pressionado enquanto o
  // filtro de responsável estiver no próprio usuário logado.
  const meusCardsAtivo = !!user?.id && projectDeveloperFilter === String(user.id);
  // "Por status" (RF10): um único kanban com uma coluna por status, com os cards
  // de todos os projetos juntos. Vale para a visão geral da sprint e para o "Meus Cards" (que
  // é só o filtro de responsável ligado no próprio usuário). NÃO é salvo: a tela sempre abre
  // na visão por projeto.
  const [meusCardsPorStatus, setMeusCardsPorStatus] = useState(false);
  // Arrasto na visão "Por status": o card em voo e o fluxo que pede algo antes de mover
  // (motivo de pendência/inviabilização, confirmação de conclusão).
  const [cardArrastado, setCardArrastado] = useState<CardType | null>(null);
  const [fluxoDoArrasto, setFluxoDoArrasto] = useState<
    { tipo: 'pendencia' | 'inviabilizar' | 'concluir'; card: CardType } | null
  >(null);
  const sensoresPorStatus = useSensors(
    // 4px separa o CLIQUE (abrir o card) do começo do arrasto; abaixo disso não é um gesto de mover.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // Deep-link `?dev=<id>` (Dashboard → "Meus Cards") — pré-filtra por responsável.
  useEffect(() => {
    const devParam = searchParams.get('dev');
    if (devParam) {
      setProjectDeveloperFilter(devParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Etapas iniciais do projeto novo (quem gerencia projetos escolhe; sem escolha, valem as padrão).
  const [etapasGlobais, setEtapasGlobais] = useState<KanbanStage[]>([]);
  const [etapasEscolhidas, setEtapasEscolhidas] = useState<string[]>([]);
  const [carregandoEtapas, setCarregandoEtapas] = useState(false);

  // Project dialog state
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectFormLoading, setProjectFormLoading] = useState(false);
  const [projectFormError, setProjectFormError] = useState('');
  const [projectFormData, setProjectFormData] = useState({
    nome: '',
    descricao: '',
  });

  // Card dialog state
  /** Evita aplicar estado de aberturas concorrentes (clique + useEffect do deep link). */
  const openCardGenerationRef = useRef(0);
  /** Enquanto true, não abrir pelo deep link até a URL perder /card/:id. */
  const suppressCardDeepLinkRef = useRef(false);
  const cardSubmitInFlightRef = useRef(false);
  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [logsModalOpen, setLogsModalOpen] = useState(false);
  const [logsRefreshTrigger, setLogsRefreshTrigger] = useState(0);
  const [editingCard, setEditingCard] = useState<CardType | null>(null);
  // Card que já saiu desta sprint: abre só para leitura, como saiu (RF9).
  const [retrato, setRetrato] = useState<CardType | null>(null);
  const [cardFormLoading, setCardFormLoading] = useState(false);
  const [cardFormError, setCardFormError] = useState('');
  const [dueDateRequestOpen, setDueDateRequestOpen] = useState(false);
  const [dueDateRequestCampo, setDueDateRequestCampo] = useState<string>('data_fim');
  // Reabertura é o espelho invertido do pedido de data: só existe para card
  // FECHADO, então mora ao lado dele mas nunca aparece junto.
  const [reopenRequestOpen, setReopenRequestOpen] = useState(false);
  // Guarda o CARD INTEIRO, não o id: o modal de reabertura trabalha sobre um
  // card só e recebe o objeto pronto, então abre sem nenhuma requisição.
  const [reopenCard, setReopenCard] = useState<CardType | null>(null);
  const [selectedProjectForCard, setSelectedProjectForCard] = useState<string | null>(null);
  const [cardFormData, setCardFormData] = useState({
    nome: '',
    descricao: '',
    script_url: '',
    area: '',
    tipo: 'feature',
    // Sem padrão: 'media' é opção ANTIGA e o card novo escolhe uma das atuais.
    prioridade: '',
    status: 'a_desenvolver',
    responsavel: '',
    data_inicio: '',
    data_fim: '',
    // Checkbox "Gerar formulário de feedback": opcional e DESMARCADA por
    // padrão. Precisa existir nas duas telas que criam card — senão o campo
    // sumiria dependendo de onde a pessoa clicou em "Novo Card".
    gerar_formulario_feedback: false,
    ...CAMPOS_NOVOS_VAZIOS,
  });
  // Erros por campo devolvidos pelo backend nos campos novos do RF1.
  const [errosCamposNovos, setErrosCamposNovos] = useState<Record<string, string>>({});
  const [cardLinks, setCardLinks] = useState<CardLink[]>([]);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  // Formulário de link recolhido por padrão: só aparece ao clicar em "Adicionar link".
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [editingLinkIdx, setEditingLinkIdx] = useState<number | null>(null);
  // Link do Script: com valor vira link + editar/remover; ao editar, volta ao input.
  const [editingScript, setEditingScript] = useState(false);

  const openAddLink = () => {
    setEditingLinkIdx(null);
    setNewLinkUrl('');
    setNewLinkLabel('');
    setShowLinkForm(true);
  };
  const openEditLink = (idx: number) => {
    const link = cardLinks[idx];
    if (!link) return;
    setEditingLinkIdx(idx);
    setNewLinkUrl(link.url);
    setNewLinkLabel(link.label);
    setShowLinkForm(true);
  };
  const cancelLinkForm = () => {
    setShowLinkForm(false);
    setEditingLinkIdx(null);
    setNewLinkUrl('');
    setNewLinkLabel('');
  };
  // Enter salva: adiciona (ou atualiza, se editando) sem precisar clicar em botão.
  const submitCardLink = () => {
    const url = newLinkUrl.trim();
    if (!url) return;
    const label = newLinkLabel.trim();
    const wasEditing = editingLinkIdx !== null;
    setCardLinks((prev) =>
      wasEditing
        ? prev.map((l, i) => (i === editingLinkIdx ? { url, label } : l))
        : [...prev, { url, label }],
    );
    setNewLinkUrl('');
    setNewLinkLabel('');
    setEditingLinkIdx(null);
    // Edição pontual → fecha o form. Adição → mantém aberto para incluir outro.
    if (wasEditing) setShowLinkForm(false);
  };
  const handleRemoveCardLink = (idx: number) => {
    setCardLinks((prev) => prev.filter((_, i) => i !== idx));
    if (editingLinkIdx === idx) cancelLinkForm();
  };

  // Sprint dialog state
  const [sprintDialogOpen, setSprintDialogOpen] = useState(false);
  
  // Delete confirmation dialogs
  const [deleteProjectDialogOpen, setDeleteProjectDialogOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleteProjectLoading, setDeleteProjectLoading] = useState(false);
  
  const [deleteCardDialogOpen, setDeleteCardDialogOpen] = useState(false);
  const [cardToDelete, setCardToDelete] = useState<CardType | null>(null);
  const [deleteCardLoading, setDeleteCardLoading] = useState(false);
  
  const [deleteSprintDialogOpen, setDeleteSprintDialogOpen] = useState(false);
  const [deleteSprintLoading, setDeleteSprintLoading] = useState(false);

  // Finalizar sprint dialog
  const [finalizarDialogOpen, setFinalizarDialogOpen] = useState(false);
  const [finalizarLoading, setFinalizarLoading] = useState(false);
  const [finalizarError, setFinalizarError] = useState('');
  
  // Alert dialog
  const [alertDialogOpen, setAlertDialogOpen] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [sprintFormLoading, setSprintFormLoading] = useState(false);
  const [sprintFormError, setSprintFormError] = useState('');
  const [sprintFormData, setSprintFormData] = useState({
    nome: '',
    data_inicio: '',
    fechamento_em: '',
  });

  const canCreate = hasPermission(user, 'manage_sprints');
  // Arquivar e desarquivar são as ações em massa do servidor (PRD RF9).
  const podeArquivarProjetos = hasPermission(user, 'bulk_project_actions');
  // Aprovações (PRD RF9): o botão aparece para quem avalia alguma fila, com o
  // total pendente nas três.
  const filasAvaliadas = filasQueAvalia(user);
  const podeAprovar = Object.values(filasAvaliadas).some(Boolean);
  const { pendencias } = usePendencias(podeAprovar);
  const totalPendente =
    pendencias.demandas.length + pendencias.processos.length + pendencias.datas.length + pendencias.reaberturas.length;
  const canFinalizar = hasPermission(user, 'finalize_sprints');
  const canCompartilhar = hasPermission(user, 'manage_setor_sharing');
  const canCreateCard = true;

  const [compartilharOpen, setCompartilharOpen] = useState(false);

  useEffect(() => {
    if (sprintId) {
      // Persistência das colunas selecionadas na visualização em Lista
      try {
        const storageKey = `bwa_sprint_list_columns_v1:${sprintId}`;
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const allowed = new Set(SPRINT_CARDS_COLUMN_IDS);
            const normalized = parsed.map(String).filter((id) => allowed.has(id));
            setSelectedColumnIds(normalized.length ? normalized : SPRINT_CARDS_COLUMN_IDS);
          }
        } else {
          setSelectedColumnIds(SPRINT_CARDS_COLUMN_IDS);
        }
      } catch {
        setSelectedColumnIds(SPRINT_CARDS_COLUMN_IDS);
      }
      setCards([]);
      void loadData();
    }
  }, [sprintId]);

  useEffect(() => {
    if (!sprintId) return;
    try {
      const storageKey = `bwa_sprint_list_columns_v1:${sprintId}`;
      window.localStorage.setItem(storageKey, JSON.stringify(selectedColumnIds));
    } catch {
      // Ignore se localStorage estiver indisponível
    }
  }, [selectedColumnIds, sprintId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SHOW_PRIORITY_COLORS_ON_KANBAN_CARDS_KEY,
        showPriorityColorsOnCards ? 'true' : 'false',
      );
    } catch {
      // Ignore se localStorage estiver indisponível
    }
  }, [showPriorityColorsOnCards]);

  /** Aplica um SprintBundle ao estado. Compartilhado entre carga inicial,
   * revalidação SWR e reloads forçados. */
  const applySprintBundle = (bundle: SprintBundle) => {
    setSprint(bundle.sprint);
    setProjects(bundle.projects);
    setCards(bundle.cards);

    // Normaliza kanban_configs (record indexado por project_id) para o
    // formato do estado local (ProjectStageConfig[]).
    const map: Record<string, ProjectStageConfig[]> = {};
    for (const project of bundle.projects) {
      const pid = String(project.id);
      const apiStages = bundle.kanban_configs?.[pid];
      if (Array.isArray(apiStages) && apiStages.length) {
        map[pid] = apiStages.map((s) => ({
          id: s.key,
          label: s.label,
          is_terminal: !!s.is_terminal,
          requires_required_data: !!s.requires_required_data,
        }));
      } else {
        map[pid] = DEFAULT_SPRINT_STAGE_CONFIGS;
      }
    }
    setProjectKanbanStagesByProjectId(map);

    setSprintFormData({
      nome: bundle.sprint.nome,
      data_inicio: fechamentoIsoToDatetimeLocal(bundle.sprint.data_inicio),
      fechamento_em: fechamentoIsoToDatetimeLocal(bundle.sprint.fechamento_em),
    });
  };

  const loadData = async (options?: { force?: boolean }) => {
    if (!sprintId) return;

    const cacheKey = `sprint-bundle:${sprintId}`;
    const TTL_MS = 60_000; // 60s SWR

    // Após mutações (criar/editar/excluir card), `force: true` garante que
    // ignoramos o cache e re-buscamos do server.
    if (options?.force) {
      invalidateCache(cacheKey);
    }

    // SWR: usa cache (mesmo stale) se houver, e revalida em background.
    // `users` não vem no bundle — vai paralelo, também cacheado.
    // `force` significa "acabei de mudar algo": aí o pedido precisa furar
    // TAMBÉM o cache do navegador, senão volta o pacote de antes da mudança.
    const fetchBundle = () => sprintService.getBundle(sprintId, {
      semCacheHttp: options?.force === true,
    });
    const { cached, fresh, revalidate } = cachedFetch<SprintBundle>(
      cacheKey,
      fetchBundle,
      TTL_MS,
    );

    if (cached) {
      applySprintBundle(cached);
      setLoading(false);
    } else if (!options?.force) {
      // Recarga depois de uma mudança acontece por baixo da tela: trocar tudo
      // por "Carregando" desmontaria o diálogo aberto.
      setLoading(true);
    }

    // Users carregam em paralelo (não estão no bundle pra manter o endpoint
    // focado; userService.getAll() é leve e o frontend tende a ter cache).
    const usersPromise = userService
      .getAll()
      .then((u) => setUsers(u))
      .catch(() => undefined);

    const revalidatePromise = revalidate ?? (fresh ? Promise.resolve(cached!) : null);
    if (revalidatePromise) {
      revalidatePromise
        .then((bundle) => applySprintBundle(bundle))
        .catch((error) => {
          console.error('Erro ao carregar bundle da sprint:', error);
          // Uma recarga que falha mantém o que está na tela.
          if (!cached && !options?.force) setSprint(null);
        })
        .finally(() => {
          setLoading(false);
        });
    }

    await usersPromise;
  };

  // Mantém a ref apontando para a versão mais recente de `loadData`. Roda a
  // cada render de propósito: `loadData` é recriada a cada um, e uma ref presa
  // à primeira versão fecharia sobre estado velho.
  useEffect(() => {
    loadDataRef.current = loadData;
  });

  const getProjectsForSprint = (sprintId: string) => {
    return projects.filter((p) => {
      const projectSprintId = String(p.sprint || '');
      const targetSprintId = String(sprintId || sprint?.id || '');
      return projectSprintId === targetSprintId;
    });
  };

  const getCardsForProject = (projectId: string | number) => {
    // Garantir comparação correta de IDs (convertendo ambos para string)
    // O backend pode retornar IDs como números, então precisamos normalizar
    const normalizedProjectId = String(projectId || '').trim();
    return cards.filter((c) => {
      const cardProjeto = String(c.projeto || '').trim();
      return cardProjeto === normalizedProjectId;
    });
  };


  // Card filter and sort functions
  const getFilteredAndSortedCards = (projectCards: CardType[]) => {
    let filtered = [...projectCards];

    // Search filter
    if (cardSearchQuery.trim()) {
      const query = cardSearchQuery.toLowerCase();
      filtered = filtered.filter(
        (card) => {
          return (
            card.nome.toLowerCase().includes(query) ||
            (card.descricao && card.descricao.toLowerCase().includes(query)) ||
            (card.responsavel_name && card.responsavel_name.toLowerCase().includes(query)) ||
            (card.area_display && card.area_display.toLowerCase().includes(query)) ||
            (card.tipo_display && card.tipo_display.toLowerCase().includes(query))
          );
        }
      );
    }

    // Filter by status
    if (projectStatusFilter) {
      filtered = filtered.filter((card) => card.status === projectStatusFilter);
    }

    // Filter by developer/responsável
    if (projectDeveloperFilter) {
      filtered = filtered.filter(
        (card) => card.responsavel?.toString() === projectDeveloperFilter
      );
    }

    // Sort
    filtered.sort((a, b) => {
      let comparison = 0;

      switch (cardSortField) {
        case 'nome':
          comparison = a.nome.localeCompare(b.nome);
          break;
        case 'created_at':
          comparison = new Date(a.created_at || '').getTime() - new Date(b.created_at || '').getTime();
          break;
        case 'responsavel_name':
          comparison = (a.responsavel_name || '').localeCompare(b.responsavel_name || '');
          break;
        case 'prioridade':
          // Cada prioridade nova fica no mesmo degrau da antiga equivalente (RF8).
          const priorityOrder = {
            'urgente': 4, 'absoluta': 4,
            'prioridade_bwa': 3, 'alta': 3,
            'melhoria_com_ganho': 2, 'media': 2,
            'demais_pedidos': 1, 'baixa': 1,
          };
          comparison = (priorityOrder[a.prioridade as keyof typeof priorityOrder] || 0) - 
                      (priorityOrder[b.prioridade as keyof typeof priorityOrder] || 0);
          break;
        case 'status':
          comparison = (a.status_display || '').localeCompare(b.status_display || '');
          break;
        case 'area':
          comparison = (a.area_display || '').localeCompare(b.area_display || '');
          break;
        case 'tipo':
          comparison = (a.tipo_display || '').localeCompare(b.tipo_display || '');
          break;
        default:
          comparison = 0;
      }

      return cardSortDirection === 'asc' ? comparison : -comparison;
    });

    return filtered;
  };

  const handleCardSort = (field: CardSortField) => {
    if (cardSortField === field) {
      setCardSortDirection(cardSortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setCardSortField(field);
      setCardSortDirection('asc');
    }
  };

  const getCardSortIcon = (field: CardSortField) => {
    if (cardSortField !== field) {
      return <ArrowUpDown className="h-[14px] w-[14px]" />;
    }
    return cardSortDirection === 'asc' 
      ? <ArrowUp className="h-[14px] w-[14px]" />
      : <ArrowDown className="h-[14px] w-[14px]" />;
  };

  // Project handlers
  const openCreateProjectDialog = async () => {
    if (sprint && isSprintFinished(sprint)) {
      setAlertMessage('Não é possível criar projetos em sprints finalizadas.');
      setAlertDialogOpen(true);
      return;
    }
    setEditingProject(null);
    setProjectFormData({
      nome: '',
      descricao: '',
    });
    setProjectFormError('');
    setProjectDialogOpen(true);

    // Escolha das etapas iniciais: só para quem gerencia projetos. Falhar ao carregar não
    // impede criar o projeto, que nasce com as etapas padrão.
    if (hasPermission(user, 'manage_projects')) {
      setCarregandoEtapas(true);
      try {
        const globais = await kanbanStageService.getAll();
        setEtapasGlobais(globais);
        setEtapasEscolhidas(ETAPAS_PADRAO.filter((k) => globais.some((s) => s.key === k)));
      } catch {
        setEtapasGlobais([]);
        setEtapasEscolhidas([]);
      } finally {
        setCarregandoEtapas(false);
      }
    } else {
      setEtapasGlobais([]);
      setEtapasEscolhidas([]);
    }
  };

  const openEditProjectDialog = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    if (isProjectFromFinishedSprint(project)) {
      setAlertMessage('Projetos de sprints finalizadas não podem ser editados.');
      setAlertDialogOpen(true);
      return;
    }
    setEditingProject(project);
    setProjectFormData({
      nome: project.nome,
      descricao: project.descricao || '',
    });
    setProjectFormError('');
    setProjectDialogOpen(true);
  };

  const handleProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProjectFormError('');
    
    // Verificar se está editando um projeto de sprint finalizada
    if (editingProject && isProjectFromFinishedSprint(editingProject)) {
      setProjectFormError('Projetos de sprints finalizadas não podem ser editados.');
      return;
    }
    
    // Verificar se a sprint atual está finalizada ao criar novo projeto
    if (!editingProject && sprint && isSprintFinished(sprint)) {
      setProjectFormError('Não é possível criar projetos em sprints finalizadas.');
      return;
    }
    
    setProjectFormLoading(true);

    try {
      if (editingProject) {
        await projectService.update(editingProject.id, projectFormData);
      } else {
        const criado = await projectService.create({
          ...projectFormData,
          sprint: sprintId!,
        });
        // Só aplica a diferença se a pessoa mexeu: sem escolha, ou com a escolha igual à padrão,
        // o projeto fica como nasceu. O projeto recém-criado está vazio, então remover é seguro.
        if (hasPermission(user, 'manage_projects') && etapasEscolhidas.length > 0 && criado?.id) {
          const { remover, adicionar, ordem } = diferencaDeEtapas(etapasEscolhidas, etapasGlobais);
          if (remover.length > 0 || adicionar.length > 0) {
            try {
              await Promise.all(remover.map((k) => projectService.removeKanbanStage(criado.id, k).catch(() => null)));
              await Promise.all(adicionar.map((k) => projectService.addKanbanStage(criado.id, k).catch(() => null)));
              await projectService.updateKanbanConfigReorder(criado.id, ordem);
            } catch {
              setAlertMessage('O projeto foi criado, mas não foi possível aplicar as etapas escolhidas. Ajuste em Configurações do projeto.');
              setAlertDialogOpen(true);
            }
          }
        }
      }
      setProjectDialogOpen(false);
      void loadData({ force: true });
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao salvar projeto';
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        } else {
          const firstError = Object.values(errorData)[0];
          if (Array.isArray(firstError)) {
            errorMessage = firstError[0] as string;
          }
        }
      }
      setProjectFormError(errorMessage);
    } finally {
      setProjectFormLoading(false);
    }
  };

  const handleDeleteProject = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const project = projects.find(p => p.id === id);
    if (project && isProjectFromFinishedSprint(project)) {
      setAlertMessage('Projetos de sprints finalizadas não podem ser excluídos.');
      setAlertDialogOpen(true);
      return;
    }
    setProjectToDelete(project || null);
    setDeleteProjectDialogOpen(true);
  };

  const confirmDeleteProject = async () => {
    if (!projectToDelete) return;
    
    setDeleteProjectLoading(true);
    try {
      await projectService.delete(projectToDelete.id);
      setDeleteProjectDialogOpen(false);
      setProjectToDelete(null);
      void loadData({ force: true });
    } catch (error) {
      console.error('Erro ao excluir projeto:', error);
    } finally {
      setDeleteProjectLoading(false);
    }
  };

  // Card handlers
  const closeCardDialog = () => {
    setCardDialogOpen(false);
    setLogsModalOpen(false);
    const sid = sprintId?.trim();
    if (sid && cardId) {
      suppressCardDeepLinkRef.current = true;
      navigate(ROUTES.sprintPorId(sid), { replace: true });
    }
  };

  const openCreateCardDialog = (projectId: string) => {
    const project = projects.find(p => p.id === projectId);
    if (project && isProjectFromFinishedSprint(project)) {
      setAlertMessage('Não é possível criar cards em projetos de sprints finalizadas.');
      setAlertDialogOpen(true);
      return;
    }
    setLogsModalOpen(false);
    const sid = sprintId?.trim();
    if (sid && cardId) {
      suppressCardDeepLinkRef.current = true;
      navigate(ROUTES.sprintPorId(sid), { replace: true });
    }
    setEditingCard(null);
    setSelectedProjectForCard(projectId);
    const allowedStages = projectKanbanStagesByProjectId[projectId];
    const initialStatus = allowedStages?.[0]?.id ?? 'a_desenvolver';
    setCardFormData({
      nome: '',
      descricao: '',
      script_url: '',
      area: '',
      tipo: 'feature',
      prioridade: '',
      status: initialStatus,
      responsavel: '',
      data_inicio: '',
      data_fim: '',
      gerar_formulario_feedback: false,
      ...CAMPOS_NOVOS_VAZIOS,
    });
    setErrosCamposNovos({});
    setCardLinks([]);
    setNewLinkUrl('');
    setNewLinkLabel('');
    setShowLinkForm(false);
    setEditingLinkIdx(null);
    setEditingScript(false);
    setCardFormError('');
    setCardDialogOpen(true);
  };

  const openEditCardDialog = async (
    e: React.MouseEvent | null,
    card: CardType,
    options?: { skipUrlSync?: boolean },
  ) => {
    e?.stopPropagation();

    // O formulário buscaria o card de hoje e deixaria editá-lo daqui.
    if (card.seguiu_para) {
      setRetrato(card);
      return;
    }

    const sid = sprintId?.trim();
    if (editingCard?.id === card.id && cardDialogOpen) {
      if (!options?.skipUrlSync && sid) {
        navigate(ROUTES.sprintCard(sid, String(card.id)), { replace: true });
      }
      return;
    }

    if (!options?.skipUrlSync) {
      suppressCardDeepLinkRef.current = false;
    }

    if (!options?.skipUrlSync && sid) {
      navigate(ROUTES.sprintCard(sid, String(card.id)), { replace: true });
    }

    const gen = ++openCardGenerationRef.current;

    const applyCardToEditDialog = (fullCard: CardType) => {
      setEditingCard(fullCard);
      setSelectedProjectForCard(fullCard.projeto);
      setCardDialogOpen(true);
      setLogsModalOpen(true);

      let dataInicio =
        fullCard.status === 'a_desenvolver' ? '' : fullCard.data_inicio || '';
      if (fullCard.status === 'em_desenvolvimento' && !dataInicio) {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        dataInicio = `${year}-${month}-${day}T${hours}:${minutes}`;
      }

      setCardFormData({
        nome: fullCard.nome,
        descricao: fullCard.descricao || '',
        script_url: fullCard.script_url || '',
        area: fullCard.area || '',
        tipo: fullCard.tipo || 'feature',
        prioridade: fullCard.prioridade || '',
        status: fullCard.status || 'a_desenvolver',
        responsavel: fullCard.responsavel || '',
        data_inicio: dataInicio,
        data_fim: fullCard.data_fim || '',
        gerar_formulario_feedback: !!fullCard.gerar_formulario_feedback,
        solicitante_id: fullCard.solicitante_id || '',
        contato_id: fullCard.contato_id || '',
        contato_nome: fullCard.contato_nome || '',
        contato_setor: fullCard.contato_setor || '',
        data_inicio_prevista: fullCard.data_inicio_prevista || '',
        data_fim_prevista: fullCard.data_fim_prevista || '',
        prazo_solicitante: fullCard.prazo_solicitante || '',
      });
      setErrosCamposNovos({});
      setCardLinks(fullCard.links ?? []);
      setNewLinkUrl('');
      setNewLinkLabel('');
      setShowLinkForm(false);
      setEditingLinkIdx(null);
      setEditingScript(false);

      setCardFormError('');
    };

    // Abre na hora com dados do Kanban; revalida em background.
    applyCardToEditDialog(card);

    try {
      const fullCard = await cardService.getById(card.id);
      if (gen !== openCardGenerationRef.current) return;

      if (
        sid &&
        projects.length > 0 &&
        !projects.some((p) => String(p.id) === String(fullCard.projeto))
      ) {
        navigate(ROUTES.projetoCard(String(fullCard.projeto), String(fullCard.id)), { replace: true });
        return;
      }

      applyCardToEditDialog(fullCard);
    } catch (error) {
      console.error('Erro ao carregar card completo:', error);
    }
  };

  // Link direto: /sprint/:sprintId/card/:cardId
  useEffect(() => {
    const sid = sprintId?.trim();
    if (!sid || cards.length === 0 || loading) return;

    if (!cardId) {
      suppressCardDeepLinkRef.current = false;
      return;
    }

    if (suppressCardDeepLinkRef.current) {
      return;
    }

    if (cardDialogOpen && editingCard && String(editingCard.id) === String(cardId)) return;
    const card = cards.find((c) => String(c.id) === String(cardId));
    if (!card) {
      suppressCardDeepLinkRef.current = true;
      // Link antigo de um card que passou a morar na TD: vai para a tela dele.
      void cardService.getById(cardId)
        .then((c) => (c.status.startsWith('td_') ? ROUTES.transformacaoCard(cardId) : ROUTES.sprintPorId(sid)))
        .catch(() => ROUTES.sprintPorId(sid))
        .then((destino) => navigate(destino, { replace: true }));
      return;
    }
    void openEditCardDialog(null, card, { skipUrlSync: true });
  }, [sprintId, cardId, cards, cardDialogOpen, editingCard, loading]);

  // Função auxiliar para obter label do status
  const getStageLabel = (status: string): string => {
    const projectStages = selectedProjectForCard
      ? projectKanbanStagesByProjectId[selectedProjectForCard]
      : undefined;
    const stageFromConfig = projectStages?.find((s) => s.id === status);
    if (stageFromConfig) return stageFromConfig.label;

    const stageLegacy = CARD_STATUSES.find((s) => s.value === status);
    return stageLegacy?.label || status;
  };

  // Detectar alterações no card
  const detectCardChanges = (oldCard: CardType, newData: any, excludeStatus: boolean = false): string[] => {
    const changes: string[] = [];
    
    // Nome
    if (oldCard.nome !== newData.nome) {
      changes.push(`Nome: "${oldCard.nome}" → "${newData.nome}"`);
    }
    
    // Descrição
    const oldDescricao = oldCard.descricao || '';
    const newDescricao = newData.descricao || '';
    if (oldDescricao !== newDescricao) {
      changes.push(`Descrição: "${oldDescricao || 'Vazio'}" → "${newDescricao || 'Vazio'}"`);
    }
    
    // Link do script
    const oldScriptUrl = oldCard.script_url || null;
    const newScriptUrl = newData.script_url || null;
    if (oldScriptUrl !== newScriptUrl) {
      changes.push(`Link do script: "${oldScriptUrl || 'Vazio'}" → "${newScriptUrl || 'Vazio'}"`);
    }

    // Links adicionais
    const oldLinks = JSON.stringify(oldCard.links ?? []);
    const newLinks = JSON.stringify((newData as { links?: CardLink[] }).links ?? []);
    if (oldLinks !== newLinks) {
      changes.push('Links adicionais alterados');
    }
    
    // Área
    if (oldCard.area !== newData.area) {
      const oldArea = CARD_AREAS.find(a => a.value === oldCard.area)?.label || oldCard.area;
      const newArea = CARD_AREAS.find(a => a.value === newData.area)?.label || newData.area;
      changes.push(`Área: "${oldArea}" → "${newArea}"`);
    }
    
    // Tipo
    if (oldCard.tipo !== newData.tipo) {
      const oldTipo = CARD_TYPES.find(t => t.value === oldCard.tipo)?.label || oldCard.tipo;
      const newTipo = CARD_TYPES.find(t => t.value === newData.tipo)?.label || newData.tipo;
      changes.push(`Tipo: "${oldTipo}" → "${newTipo}"`);
    }
    
    // Prioridade
    if (oldCard.prioridade !== newData.prioridade) {
      const oldPrioridade = CARD_PRIORITIES.find(p => p.value === oldCard.prioridade)?.label || oldCard.prioridade;
      const newPrioridade = CARD_PRIORITIES.find(p => p.value === newData.prioridade)?.label || newData.prioridade;
      changes.push(`Prioridade: "${oldPrioridade}" → "${newPrioridade}"`);
    }
    
    // Status (apenas se não for movimentação)
    if (!excludeStatus && oldCard.status !== newData.status) {
      const oldStatus = getStageLabel(oldCard.status);
      const newStatus = getStageLabel(newData.status);
      changes.push(`Status: "${oldStatus}" → "${newStatus}"`);
    }
    
    // Responsável
    if (oldCard.responsavel !== (newData.responsavel || null)) {
      const oldResponsavel = oldCard.responsavel_name || 'Não atribuído';
      const newResponsavel = newData.responsavel ? users.find(u => u.id === newData.responsavel)?.first_name || 'Não atribuído' : 'Não atribuído';
      changes.push(`Responsável: "${oldResponsavel}" → "${newResponsavel}"`);
    }
    
    // Data de início
    const oldDataInicio = oldCard.data_inicio || null;
    const newDataInicio = newData.data_inicio || null;
    if (oldDataInicio !== newDataInicio) {
      const oldDataInicioStr = oldDataInicio ? formatDateTime(oldDataInicio) : 'Não definida';
      const newDataInicioStr = newDataInicio ? formatDateTime(newDataInicio) : 'Não definida';
      changes.push(`Data de início: "${oldDataInicioStr}" → "${newDataInicioStr}"`);
    }
    
    // Data de entrega
    const oldDataFim = oldCard.data_fim || null;
    const newDataFim = newData.data_fim || null;
    if (oldDataFim !== newDataFim) {
      const oldDataFimStr = oldDataFim ? formatDateTime(oldDataFim) : 'Não definida';
      const newDataFimStr = newDataFim ? formatDateTime(newDataFim) : 'Não definida';
      changes.push(`Prazo de entrega: "${oldDataFimStr}" → "${newDataFimStr}"`);
    }
    
    return changes;
  };

  /**
   * O card aberto pertence ao fluxo de monitoramento de feedbacks?
   *
   * Na prática isto é sempre falso NESTA tela — a sprint sistêmica não aparece
   * na listagem, então não se chega aqui pelo caminho normal. Existe porque
   * alguém pode abrir a URL da sprint direto, e nesse caso a checkbox precisa
   * sumir pelo mesmo motivo do ProjectDetails: pedir feedback de um card que já
   * É o acompanhamento do feedback não significa nada.
   */
  const cardEhDeMonitoramento = isProjetoMonitoramento(
    projects.find((p) => String(p.id) === String(selectedProjectForCard || '')),
  );

  // RF1 (PRD dez/2026): quando os campos novos do card são obrigatórios. ESPELHA
  // `projects/campos_novos.py`, que é quem faz valer: card NOVO exige sempre; card
  // existente só numa etapa de trabalho (exige dados e não é terminal); projeto de
  // sistema é isento. Aqui só se avisa antes — a recusa de verdade vem do backend.
  const exigeCamposNovos = (status: string, criando: boolean): boolean => {
    const projeto = projects.find((p) => p.id === selectedProjectForCard);
    if (projeto?.is_system) return false;
    if (criando) return true;
    const etapas = (selectedProjectForCard
      ? projectKanbanStagesByProjectId[selectedProjectForCard]
      : undefined) ?? DEFAULT_SPRINT_STAGE_CONFIGS;
    const etapa = etapas.find((s) => s.id === status);
    return !!etapa?.requires_required_data && !etapa?.is_terminal;
  };

  // Validar se card tem todos os dados obrigatórios para etapas que exigem dados
  const validateCardRequiredData = (card: typeof cardFormData): { valid: boolean; missing: string[] } => {
    const missing: string[] = dadosBasicosFaltando(card, requiresRequiredData(card.status))
      .map((campo) => NOME_DO_DADO[campo]);

    // Campos novos do RF1. Valor ANTIGO (ex.: "Absoluta") conta como pendência.
    if (exigeCamposNovos(card.status, !editingCard)) {
      if (!ehOpcaoAtual(CARD_PRIORITIES_ATUAIS, card.prioridade)) missing.push('prioridade');
      if (!ehOpcaoAtual(CARD_AREAS_ATUAIS, card.area)) missing.push('área');
      if (!ehOpcaoAtual(CARD_TYPES_ATUAIS, card.tipo)) missing.push('tipo');
      if (!card.solicitante_id) missing.push('solicitante');
      if (!card.contato_id) missing.push('contato');
    }
    
    return {
      valid: missing.length === 0,
      missing,
    };
  };

  // Verificar se uma etapa exige dados obrigatórios
  const requiresRequiredData = (stageId: string): boolean => {
    const projectStages = selectedProjectForCard
      ? projectKanbanStagesByProjectId[selectedProjectForCard]
      : undefined;

    return (
      projectStages?.find((s) => s.id === stageId)?.requires_required_data ??
      DEFAULT_SPRINT_STAGE_CONFIGS.find((s) => s.id === stageId)?.requires_required_data ??
      false
    );
  };

  const handleCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (cardSubmitInFlightRef.current) return;
    setCardFormError('');
    
    // Validar se a área foi selecionada
    if (!cardFormData.area || cardFormData.area.trim() === '') {
      setCardFormError('Por favor, selecione uma área para o card.');
      setCardFormLoading(false);
      return;
    }
    
    // Concluir com pedido de data pendente: o supervisor decide antes (o servidor também recusa).
    if (cardFormData.status === 'finalizado' && editingCard && editingCard.status !== 'finalizado') {
      const impedimento = impedimentoParaConcluir(editingCard);
      if (impedimento) {
        setCardFormError(impedimento);
        setCardFormLoading(false);
        return;
      }
    }

    // Verificar se está editando um card de sprint finalizada
    if (editingCard && isCardFromFinishedSprint(editingCard)) {
      setCardFormError('Cards de sprints finalizadas não podem ser editados.');
      setCardFormLoading(false);
      return;
    }
    
    // Verificar se o projeto selecionado pertence a uma sprint finalizada
    if (selectedProjectForCard) {
      const project = projects.find(p => p.id === selectedProjectForCard);
      if (project && isProjectFromFinishedSprint(project)) {
        setCardFormError('Não é possível criar ou editar cards em projetos de sprints finalizadas.');
        setCardFormLoading(false);
        return;
      }
    }
    
    // Validar se está mudando para uma etapa que exige dados obrigatórios (ou, no
    // card NOVO, os campos do RF1, que valem em qualquer coluna).
    if (requiresRequiredData(cardFormData.status) || exigeCamposNovos(cardFormData.status, !editingCard)) {
      const validation = validateCardRequiredData(cardFormData);
      if (!validation.valid) {
        const missingList = explicarPendencias(validation.missing, cardFormData, {
          prioridade: { atuais: CARD_PRIORITIES_ATUAIS, antigas: CARD_PRIORITIES_ANTIGAS },
          area: { atuais: CARD_AREAS_ATUAIS, antigas: CARD_AREAS_ANTIGAS },
          tipo: { atuais: CARD_TYPES_ATUAIS, antigas: CARD_TYPES_ANTIGOS },
        });
        const stageLabel = cardFormData.status === 'em_desenvolvimento' ? 'Em Desenvolvimento' :
                          cardFormData.status === 'parado_pendencias' ? 'Parado por Pendências' :
                          cardFormData.status === 'em_homologacao' ? 'Em Homologação' :
                          cardFormData.status === 'finalizado' ? 'Concluído' :
                          (CARD_STATUSES.find((st) => st.value === cardFormData.status)?.label ?? cardFormData.status);
        setCardFormError(`Para o status "${stageLabel}", corrija:\n\n${missingList}`);
        setCardFormLoading(false);
        return;
      }
      
      // Sempre preencher data_inicio com a data/hora atual se não estiver preenchida (apenas para em_desenvolvimento)
      if (cardFormData.status === 'em_desenvolvimento' && (!cardFormData.data_inicio || cardFormData.data_inicio.trim() === '')) {
        const now = new Date();
        // Formatar como YYYY-MM-DDTHH:mm
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        cardFormData.data_inicio = `${year}-${month}-${day}T${hours}:${minutes}`;
      }
    }

    cardSubmitInFlightRef.current = true;
    setCardFormLoading(true);

    try {
      // Garantir que datas vazias sejam null, não string vazia
      const dataInicio =
        cardFormData.status === 'a_desenvolver'
          ? null
          : cardFormData.data_inicio && cardFormData.data_inicio.trim() !== ''
            ? cardFormData.data_inicio
            : null;
      const dataFim = cardFormData.data_fim && cardFormData.data_fim.trim() !== '' 
        ? cardFormData.data_fim 
        : null;
      
      const dataToSend = {
        nome: cardFormData.nome,
        descricao: cardFormData.descricao,
        script_url: cardFormData.script_url || null,
        area: cardFormData.area,
        tipo: cardFormData.tipo,
        prioridade: cardFormData.prioridade,
        status: cardFormData.status,
        responsavel: cardFormData.responsavel || null,
        data_inicio: dataInicio,
        data_fim: dataFim,
        projeto: selectedProjectForCard!,
        links: cardLinks,
        gerar_formulario_feedback: cardFormData.gerar_formulario_feedback,
        solicitante_id: cardFormData.solicitante_id,
        contato_id: cardFormData.contato_id,
        data_inicio_prevista: cardFormData.data_inicio_prevista || null,
        data_fim_prevista: cardFormData.data_fim_prevista || null,
        prazo_solicitante: cardFormData.prazo_solicitante || null,
      };

      if (editingCard) {
        // Detectar alterações antes de atualizar
        const changes = detectCardChanges(editingCard, dataToSend, true); // excludeStatus=true porque mudanças de status são tratadas separadamente

        await cardService.update(editingCard.id, dataToSend);

        // Recarregar o card completo do servidor para garantir que temos todos os dados atualizados
        const refreshedCard = await cardService.getById(editingCard.id);

        // Atualizar o card na lista local com os dados recarregados
        setCards((prevCards) =>
          prevCards.map((card) =>
            card.id === editingCard.id
              ? {
                  ...refreshedCard,
                  responsavel_name: refreshedCard.responsavel_name ?? (refreshedCard.responsavel ? users.find(u => u.id === refreshedCard.responsavel)?.first_name : undefined),
                }
              : card,
          ),
        );
        marcarAplicadoLocalmente(editingCard.id);
        // Invalida cache para próxima visita refletir a edição.
        invalidateCardCaches();
        
        // Registrar log de alteração se houver mudanças
        if (changes.length > 0) {
          await cardLogService.create({
            card: editingCard.id,
            tipo_evento: 'alteracao',
            descricao: `Alteração no Card\n\n${changes.join('\n')}`,
            usuario: user?.id || null,
          });
          // Atualizar trigger para recarregar logs em tempo real
          setLogsRefreshTrigger(prev => prev + 1);
        }
      } else {
        // O card nasce NESTA sprint: o projeto pode estar em mais de uma (RF9).
        const newCard = await cardService.create({
          ...dataToSend,
          na_sprint: sprint && !sprint.finalizada ? sprint.id : undefined,
        });

        // Adicionar o novo card à lista local sem recarregar tudo
        const cardWithUser = {
          ...newCard,
          responsavel_name: newCard.responsavel_name ?? (newCard.responsavel ? users.find(u => u.id === newCard.responsavel)?.first_name : undefined),
        };
        setCards((prevCards) => [...prevCards, cardWithUser]);
        marcarAplicadoLocalmente(newCard.id);

        // Invalida cache para próxima visita já mostrar o novo card.
        invalidateCardCaches();

        // Log de criação é criado automaticamente pelo backend
        // Atualizar trigger para recarregar logs em tempo real
        setLogsRefreshTrigger(prev => prev + 1);
      }
      closeCardDialog();
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao salvar card';
      if (errorData && typeof errorData === 'object') {
        // Erro de cada campo novo do RF1 aparece embaixo do próprio campo.
        const porCampo: Record<string, string> = {};
        for (const campo of ['prioridade', 'area', 'tipo', 'solicitante_id', 'contato_id',
          'data_inicio_prevista', 'data_fim_prevista', 'prazo_solicitante']) {
          const v = (errorData as Record<string, unknown>)[campo];
          if (Array.isArray(v) && v.length) porCampo[campo] = String(v[0]);
        }
        setErrosCamposNovos(porCampo);
      }
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        } else {
          const firstError = Object.values(errorData)[0];
          if (Array.isArray(firstError)) {
            errorMessage = firstError[0] as string;
          }
        }
      }
      setCardFormError(errorMessage);
    } finally {
      cardSubmitInFlightRef.current = false;
      setCardFormLoading(false);
    }
  };

  /** Cards fixados pelo usuário (Meus Afazeres → Cards Fixados). */
  const [pinnedCardIds, setPinnedCardIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    cardPinService
      .list()
      .then((pins) => {
        if (cancelled) return;
        setPinnedCardIds(new Set(pins.map((p) => p.card)));
      })
      .catch((err) => console.error('Erro ao carregar pins do usuário:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTogglePin = useCallback(async (cardId: string, pin: boolean) => {
    setPinnedCardIds((prev) => {
      const next = new Set(prev);
      if (pin) next.add(cardId);
      else next.delete(cardId);
      return next;
    });
    try {
      if (pin) await cardPinService.pin(cardId);
      else await cardPinService.unpin(cardId);
    } catch (err) {
      console.error('Erro ao alternar pin do card:', err);
      setPinnedCardIds((prev) => {
        const next = new Set(prev);
        if (pin) next.delete(cardId);
        else next.add(cardId);
        return next;
      });
    }
  }, []);

  const handleDeleteCard = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const card = cards.find(c => c.id === id);
    if (card && isCardFromFinishedSprint(card)) {
      setAlertMessage('Cards de sprints finalizadas não podem ser excluídos.');
      setAlertDialogOpen(true);
      return;
    }
    setCardToDelete(card || null);
    setDeleteCardDialogOpen(true);
  };

  const confirmDeleteCard = async () => {
    if (!cardToDelete) return;
    
    setDeleteCardLoading(true);
    try {
      await cardService.delete(cardToDelete.id);
      // Remover o card da lista local sem recarregar tudo
      setCards((prevCards) => prevCards.filter((card) => card.id !== cardToDelete.id));
      marcarAplicadoLocalmente(cardToDelete.id);
      // Invalida cache para próxima visita.
      invalidateCardCaches();
      setDeleteCardDialogOpen(false);
      setCardToDelete(null);
      if (editingCard?.id === cardToDelete.id || (cardId && String(cardToDelete.id) === String(cardId))) {
        closeCardDialog();
      }
    } catch (error) {
      console.error('Erro ao excluir card:', error);
    } finally {
      setDeleteCardLoading(false);
    }
  };

  // Sprint handlers
  const openEditSprintDialog = (e: React.MouseEvent) => {
    if (!sprint) return;
    e.stopPropagation();
    if (isSprintPastFechamento(sprint)) {
      setAlertMessage('Sprints finalizadas não podem ser editadas.');
      setAlertDialogOpen(true);
      return;
    }
    setSprintFormData({
      nome: sprint.nome,
      data_inicio: fechamentoIsoToDatetimeLocal(sprint.data_inicio),
      fechamento_em: fechamentoIsoToDatetimeLocal(sprint.fechamento_em),
    });
    setSprintFormError('');
    setSprintDialogOpen(true);
  };

  const handleSprintSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprint) return;
    if (isSprintPastFechamento(sprint)) {
      setSprintFormError('Sprints finalizadas não podem ser editadas.');
      return;
    }
    setSprintFormError('');
    setSprintFormLoading(true);

    try {
      const inicioIso = datetimeLocalToFechamentoIso(sprintFormData.data_inicio);
      const fechamentoIso = datetimeLocalToFechamentoIso(sprintFormData.fechamento_em);

      if (!inicioIso || !fechamentoIso) {
        setSprintFormError('Preencha a data e hora de início e a data e hora de fechamento.');
        setSprintFormLoading(false);
        return;
      }

      await sprintService.update(sprint.id, {
        nome: sprintFormData.nome,
        data_inicio: inicioIso,
        fechamento_em: fechamentoIso,
      });
      setSprintDialogOpen(false);
      void loadData({ force: true });
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao salvar sprint';
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        } else {
          const firstError = Object.values(errorData)[0];
          if (Array.isArray(firstError)) {
            errorMessage = firstError[0] as string;
          }
        }
      }
      setSprintFormError(errorMessage);
    } finally {
      setSprintFormLoading(false);
    }
  };

  const handleDeleteSprint = (e: React.MouseEvent) => {
    if (!sprint) return;
    e.stopPropagation();
    setDeleteSprintDialogOpen(true);
  };

  const confirmDeleteSprint = async () => {
    if (!sprint) return;
    
    setDeleteSprintLoading(true);
    try {
      await sprintService.delete(sprint.id);
      setDeleteSprintDialogOpen(false);
      navigate(ROUTES.sprintGerenciar);
    } catch (error) {
      console.error('Erro ao excluir sprint:', error);
    } finally {
      setDeleteSprintLoading(false);
    }
  };

  const handleFinalizarSprint = () => {
    setFinalizarError('');
    setFinalizarDialogOpen(true);
  };

  const confirmFinalizarSprint = async () => {
    if (!sprint) return;
    setFinalizarLoading(true);
    setFinalizarError('');
    try {
      await sprintService.finalizar(sprint.id);
      setFinalizarDialogOpen(false);
      void loadData({ force: true });
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      setFinalizarError(typeof detail === 'string' ? detail : 'Erro ao finalizar sprint.');
    } finally {
      setFinalizarLoading(false);
    }
  };

  const getSprintStatus = (sprint: Sprint) => {
    if (sprint.finalizada) {
      return { label: 'Finalizada', variant: 'success' as const };
    }
    const startMs = new Date(sprint.data_inicio).getTime();
    const endMs = new Date(sprint.fechamento_em).getTime();
    const nowMs = Date.now();

    if (nowMs < startMs) {
      return { label: 'Planejada', variant: 'secondary' as const };
    }
    if (nowMs > endMs) {
      return { label: 'Prazo encerrado', variant: 'outline' as const };
    }
    return { label: 'Em andamento', variant: 'default' as const };
  };

  const isSprintFinished = (sprint: Sprint) => isSprintPastFechamento(sprint);

  // Verificar se um projeto pertence a uma sprint finalizada
  const isProjectFromFinishedSprint = (project: Project): boolean => {
    if (!sprint) return false;
    // Se o projeto pertence à sprint atual e ela está finalizada
    const projectSprintId = String(project.sprint || '');
    const currentSprintId = String(sprint.id || '');
    if (projectSprintId === currentSprintId) {
      return isSprintFinished(sprint);
    }
    // Verificar se o projeto pertence a outra sprint finalizada
    // Isso requer buscar todas as sprints, mas por enquanto vamos verificar apenas a sprint atual
    return false;
  };

  // Verificar se um card pertence a uma sprint finalizada
  const isCardFromFinishedSprint = (card: CardType): boolean => {
    if (!sprint) return false;
    // Encontrar o projeto do card
    const project = projects.find((p) => {
      const projectId = String(p.id || '');
      const cardProjectId = String(card.projeto || '');
      return projectId === cardProjectId;
    });
    if (!project) return false;
    return isProjectFromFinishedSprint(project);
  };

  const getCardStatusIcon = (status: string) => {
    switch (status) {
      case 'a_desenvolver':
        return <Circle className="h-[14px] w-[14px] text-gray-400" />;
      case 'em_desenvolvimento':
        return <AlertCircle className="h-[14px] w-[14px] text-blue-500" />;
      case 'parado_pendencias':
        return <XCircle className="h-[14px] w-[14px] text-orange-500" />;
      case 'em_homologacao':
        return <Clock className="h-[14px] w-[14px] text-purple-500" />;
      case 'finalizado':
        return <CheckCircle2 className="h-[14px] w-[14px] text-green-500" />;
      case 'inviabilizado':
        return <XCircle className="h-[14px] w-[14px] text-red-500" />;
      default:
        return <Circle className="h-[14px] w-[14px] text-gray-400" />;
    }
  };

  // Tag abreviada de cargo (mesma ideia do UserSelect)
  const getRoleLabel = (role: string): string => {
    switch (role) {
      case 'desenvolvedor':
        return 'Dev.';
      case 'dados':
        return 'Dados';
      case 'processos':
        return 'Proc.';
      case 'supervisor':
        return 'Super.';
      case 'gerente':
        return 'G. Proj.';
      case 'admin':
        return 'Admin';
      default:
        return role;
    }
  };

  // Cores do cargo (mesmas do UserSelect)
  const getRoleColor = (role: string): string => {
    switch (role) {
      case 'admin':
        return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'supervisor':
        return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'gerente':
        return 'bg-green-100 text-green-800 border-green-300';
      case 'desenvolvedor':
        return 'bg-orange-100 text-orange-800 border-orange-300';
      case 'dados':
        return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'processos':
        return 'bg-red-100 text-red-800 border-red-300';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[256px]">
        <Loader2 className="h-[32px] w-[32px] animate-spin text-[var(--color-primary)]" />
      </div>
    );
  }

  if (!sprint) {
    return (
      <div className="flex flex-col items-center justify-center h-[256px]">
        <p className="text-lg font-medium text-[var(--color-foreground)]">
          Sprint não encontrada
        </p>
        <Button variant="outline" onClick={() => navigate(-1)} className="mt-[16px]">
          Voltar
        </Button>
      </div>
    );
  }

  const sprintProjects = getProjectsForSprint(sprint.id);
  const status = getSprintStatus(sprint);

  /** Duração da sprint — o mesmo texto que ficava na linha de baixo, agora
   *  dentro da tag ao lado do título. Sai dos helpers já usados na página, para
   *  a tag nunca discordar do resto da tela. */
  const duracaoSprint = `${calcularDiasTotais(
    sprintInicioDiaParaCalendario(sprint),
    sprintFimDiaParaCalendario(sprint),
  )} dias (${calcularDiasUteis(
    sprintInicioDiaParaCalendario(sprint),
    sprintFimDiaParaCalendario(sprint),
  )} úteis)`;

  /* O fluxo de feedback NÃO é mais desenhado aqui: ele passou para a aba
     "Feedbacks" da página de Relatórios. Continua sendo um projeto por
     dentro, mas some do quadro da sprint — que volta a mostrar só o
     trabalho daquela sprint. */

  const sprintProjectsNoSuggestions = sprintProjects.filter((p) => {
    const normalizedName = normalizeProjectName(p.nome || '');
    return normalizedName !== 'sugestoes' && normalizedName !== 'suporte';
  });
  const sprintProjectIdsSet = new Set(sprintProjectsNoSuggestions.map((p) => String(p.id).trim()));
  const sprintCardsForList = cards.filter((c) =>
    sprintProjectIdsSet.has(String(c.projeto || '').trim()),
  );
  const visibleCardsForList = getFilteredAndSortedCards(sprintCardsForList);

  const selectedColumnDefs = SPRINT_CARDS_COLUMN_DEFS.filter((c) => selectedColumnIds.includes(c.id));
  const selectedColumnDefsSafe = selectedColumnDefs;
  // O selo "Atrasado" desta lista fica ao lado do prazo DO CARD, então tem de
  // responder sobre o prazo do card — e passa pela mesma regra do kanban, das
  // metricas e dos relatorios.
  //
  // Antes respondia outra coisa, e o rotulo acertava ao contrario: para card
  // finalizado comparava o PRAZO com o fechamento da sprint, ignorando quando
  // a entrega saiu. Medido na base: dos 902 cards finalizados com prazo, ele
  // marcava 28 que NAO atrasaram e deixava sem selo os 100 que atrasaram —
  // zero acertos em comum com a regra.
  const isCardLateForSprintView = (card: CardType): boolean => {
    if (!card.data_fim) return false;
    if (card.status === 'inviabilizado') return false;
    if (card.status === 'finalizado') return entregueAtrasado(card);
    // Retrato (card que seguiu para outra sprint): julgado no fechamento da sprint da foto,
    // não por hoje. Ver `instanteDoVeredito`.
    const quando = instanteDoVeredito(card);
    return quando !== null && prazoVencido(card.data_fim, quando);
  };

  /** Nome base: «nome da sprint» - datahora (local), seguro para nome de arquivo */
  const getExportFileBaseName = () => {
    const nome = (sprint.nome || 'Sprint').trim();
    const safeNome = nome
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180) || 'Sprint';
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const datahora = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
    return `${safeNome} - ${datahora}`;
  };

  const handleExportCSV = (delimiter: ',' | ';') => {
    if (!selectedColumnDefsSafe.length) return;
    const headers = selectedColumnDefsSafe.map((c) => c.label);
    const rows = visibleCardsForList.map((card) =>
      selectedColumnDefsSafe.map((col) => {
        const raw = col.getValue({ card });
        return exportValueToString(raw);
      }),
    );

    const suffix = delimiter === ';' ? ' - ponto-e-virgula' : ' - virgula';
    const filename = `${getExportFileBaseName()}${suffix}.csv`;
    exportCardsToCSV({ filename, headers, rows, delimiter });
  };

  const handleExportXLSX = async () => {
    if (!selectedColumnDefsSafe.length) return;
    const headers = selectedColumnDefsSafe.map((c) => c.label);
    const rows = visibleCardsForList.map((card) =>
      selectedColumnDefsSafe.map((col) => {
        const raw = col.getValue({ card });
        return exportValueToString(raw);
      }),
    );

    const filename = `${getExportFileBaseName()}.xlsx`;
    await exportCardsToXLSX({ filename, headers, rows });
  };

  const exportValueToString = (value: unknown): string => {
    // exportCards.ts já tem um normalizador, mas aqui mantemos explicitamente para garantir tipo string[][]
    // sem depender do formato do getValue.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return typeof value === 'string' ? value : JSON.stringify(value ?? '');
  };

  const toggleColumnId = (columnId: string, checked: boolean) => {
    setSelectedColumnIds((prev) => {
      const allowed = new Set(SPRINT_CARDS_COLUMN_IDS);
      if (!allowed.has(columnId)) return prev;

      const nextSet = new Set(prev);
      if (checked) nextSet.add(columnId);
      else nextSet.delete(columnId);

      // Garantir ordem estável conforme `SPRINT_CARDS_COLUMN_DEFS`
      return SPRINT_CARDS_COLUMN_DEFS.map((c) => c.id).filter((id) => nextSet.has(id));
    });
  };

  const clearListHeaderClickTimer = () => {
    if (listHeaderClickTimerRef.current) {
      clearTimeout(listHeaderClickTimerRef.current);
      listHeaderClickTimerRef.current = null;
    }
  };

  const onListColumnHeaderClick = (colId: string) => {
    clearListHeaderClickTimer();
    listHeaderClickTimerRef.current = setTimeout(() => {
      listHeaderClickTimerRef.current = null;
      setListExpandAllColumns((expandAll) => {
        if (expandAll) {
          setListExpandedColumnIds(new Set([colId]));
          return false;
        }
        setListExpandedColumnIds((prev) => {
          const n = new Set(prev);
          if (n.has(colId)) n.delete(colId);
          else n.add(colId);
          return n;
        });
        return expandAll;
      });
    }, 280);
  };

  /** Duplo clique no cabeçalho: expande/recolhe todas as colunas (conteúdo completo), estilo Excel */
  const onListColumnHeaderDoubleClick = (e: MouseEvent<HTMLTableCellElement>) => {
    e.preventDefault();
    e.stopPropagation();
    clearListHeaderClickTimer();
    setListExpandAllColumns((prev) => {
      if (!prev) {
        setListExpandedColumnIds(new Set());
        return true;
      }
      setListExpandedColumnIds(new Set());
      return false;
    });
  };

  const renderCard = (card: CardType, opts?: { mostrarProjeto?: boolean }) => {
    const isFinished = isCardFromFinishedSprint(card);
    const isCardDelivered = card.status === 'finalizado' || card.status === 'inviabilizado';
    // Permitir clique para visualização sempre (mesmo se sprint finalizada ou card finalizado)
    const canClick = true;

    const responsibleUser = card.responsavel
      ? users.find((u) => String(u.id) === String(card.responsavel))
      : undefined;
    const responsibleRoleLabel = responsibleUser ? getRoleLabel(responsibleUser.role) : '';
    const ink = kanbanCardInkTextClass(showPriorityColorsOnCards);

    return (
      <div
        key={card.id}
        className={cn(
          'p-[12px] rounded-[8px] border-l-[3px] shadow-sm hover:shadow-md transition-shadow cursor-pointer bg-[var(--color-kanban-card)] group',
          showPriorityColorsOnCards ? '' : 'border-l-[var(--color-border)]',
          isCardDelivered ? 'opacity-70' : '',
          isFinished ? 'opacity-60' : '',
        )}
        style={showPriorityColorsOnCards ? getPriorityStyle(card.prioridade, card.id) : undefined}
        onClick={(e) => openEditCardDialog(e, card)}
      >
        <div className="flex items-start justify-between gap-[8px]">
          <div className="flex items-center gap-[8px] flex-1 min-w-0">
            <span className={cn('font-medium text-sm truncate flex-1', ink)}>
              {card.nome}
            </span>
          </div>
          {card.seguiu_para && (
            <Badge variant="outline" className="shrink-0 text-[10px]">
              → {card.seguiu_para}
            </Badge>
          )}
          {!isFinished && !isCardDelivered && (
            <div className="flex gap-[2px] opacity-0 group-hover:opacity-100 transition-opacity">
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTogglePin(card.id, !pinnedCardIds.has(card.id));
                }}
                className="h-[24px] w-[24px]"
                title={pinnedCardIds.has(card.id) ? 'Desafixar de Meus Afazeres' : 'Fixar em Meus Afazeres'}
              >
                {pinnedCardIds.has(card.id) ? (
                  <PinOff className="h-[12px] w-[12px] text-[var(--color-primary)]" />
                ) : (
                  <Pin className="h-[12px] w-[12px] text-[var(--color-muted-foreground)]" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteCard(e, card.id);
                }}
                className="h-[24px] w-[24px]"
                title="Excluir card"
              >
                <Trash2 className="h-[12px] w-[12px] text-red-500" />
              </Button>
            </div>
          )}
        </div>

        {/* Na visão "Por status" os projetos se misturam na mesma coluna, então
            o card diz de qual é. */}
        {opts?.mostrarProjeto && (
          <div className={cn('mt-[4px] flex items-center gap-[4px] text-[11px]', ink)}>
            <FolderKanban className="h-[11px] w-[11px] shrink-0" />
            <span className="truncate">
              {sprintProjects.find((p) => String(p.id) === String(card.projeto))?.nome ?? 'Projeto'}
            </span>
          </div>
        )}

        {/* Entrega (logo abaixo do nome) + Tag atrasado/pendencias alinhada à direita */}
        {card.data_fim && (
          <div className="flex items-center justify-between gap-[8px] mt-[6px]">
            <div className={cn('flex items-center gap-[4px] text-xs', ink)}>
              <Calendar className="h-[12px] w-[12px]" />
              {formatDateTime(card.data_fim)}
            </div>
            <div className="flex items-center gap-[8px]">
              {isCardLateForSprintView(card) ? (
                <Badge variant="outline" className={ATRASADO_STATUS_BADGE}>
                  Atrasado
                </Badge>
              ) : card.status === 'parado_pendencias' ? (
                <Badge variant="secondary" className="text-[10px] px-[6px] py-0 shrink-0">
                  Pendências
                </Badge>
              ) : null}
            </div>
          </div>
        )}
      
      {/* Badges de área e tipo */}
      <div className="flex flex-wrap gap-[4px] mt-[8px]">
        {card.area_display && (
          <span
            className={`text-[10px] px-[6px] py-[2px] rounded-full ${getKanbanAreaBadgeClasses(card.area, showPriorityColorsOnCards)}`}
          >
            {card.area_display}
          </span>
        )}
        {card.tipo_display && (
          <span
            className={cn(
              'text-[10px] px-[6px] py-[2px] rounded-full',
              showPriorityColorsOnCards ? kanbanMutedChipOnPastelClass : cn('bg-[var(--color-muted)]', ink),
            )}
          >
            {card.tipo_display}
          </span>
        )}
        {card.script_url && (
          <a
            href={normalizeExternalUrl(card.script_url)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'flex items-center gap-[2px] text-[10px] px-[6px] py-[2px] rounded-full transition-colors',
              showPriorityColorsOnCards
                ? kanbanScriptLinkOnPastelClass
                : 'bg-[var(--color-primary)]/20 text-[var(--color-primary)] hover:bg-[var(--color-primary)]/35',
            )}
          >
            <ExternalLink className="h-[10px] w-[10px]" />
            Script
          </a>
        )}
      </div>

      {card.descricao && (
        <p className={cn('mt-[8px] text-xs line-clamp-2', ink)}>
          {card.descricao}
        </p>
      )}
      
      <div className="flex items-center justify-between mt-[8px]">
        <div className="flex items-center gap-[8px] flex-wrap">
          {card.responsavel_name ? (
            <div className={cn('flex items-center gap-[6px] text-xs', ink)}>
              {responsibleRoleLabel ? (
                <Badge
                  variant="secondary"
                  className={`whitespace-nowrap text-[10px] px-[6px] py-[2px] rounded-full ${responsibleUser ? getRoleColor(responsibleUser.role) : ''}`}
                >
                  {responsibleRoleLabel}
                </Badge>
              ) : null}
              <span className="truncate">{card.responsavel_name}</span>
            </div>
          ) : (
            <div className={cn('flex items-center gap-[6px] text-xs', ink)}>
              <User className="h-[12px] w-[12px]" />
              <span className="truncate">Sem usuário atribuído</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-[6px] shrink-0">
          {card.score_final != null && (
            <span
              title={`Score: ${Number(card.score_final).toFixed(1)}`}
              className="inline-flex items-center gap-[3px] rounded-full bg-[var(--color-primary)] px-[6px] py-[2px] text-[10px] font-semibold text-[var(--color-primary-foreground)]"
            >
              <Trophy className="h-[10px] w-[10px]" />
              {Number(card.score_final).toFixed(1)}
            </span>
          )}
          <span
            className={cn(
              'text-[10px] px-[6px] py-[2px] rounded-full font-medium',
              showPriorityColorsOnCards
                ? kanbanMutedChipOnPastelClass
                : cn('bg-[var(--color-muted)]/50', ink),
            )}
          >
            {getPriorityLabel(card.prioridade)}
          </span>
        </div>
      </div>
    </div>
    );
  };

  // Cards do "Meus Cards" (só calculado com o filtro ligado). Mesma regra de
  // projetos do quadro por projeto: Sugestões e Suporte ficam de fora.
  const projetosMeusCards = (meusCardsAtivo || meusCardsPorStatus)
    ? sprintProjects.filter((p) => {
        const nome = normalizeProjectName(p.nome || '');
        return nome !== 'sugestoes' && nome !== 'suporte';
      })
    : [];
  // Ordenação aplicada à lista TODA, não projeto a projeto: na visão por status
  // os projetos dividem a coluna, e a ordem escolhida tem de valer entre eles.
  const cardsMeusCards = (meusCardsAtivo || meusCardsPorStatus)
    ? getFilteredAndSortedCards(projetosMeusCards.flatMap((p) => getCardsForProject(p.id)))
    : [];
  const projetosComCardsMeusCards = new Set(cardsMeusCards.map((c) => String(c.projeto))).size;

  // Colunas da visão por status: união das etapas dos projetos em que há card.
  // Um status que nenhuma etapa conhece (ex.: etapa removida do projeto) ganha
  // coluna própria no fim — sumir com o card em silêncio seria pior.
  const colunasMeusCards = (() => {
    if (!meusCardsPorStatus) return [] as ProjectStageConfig[];
    const idsComCard = new Set(cardsMeusCards.map((c) => String(c.projeto)));
    const listas = projetosMeusCards
      .filter((p) => idsComCard.has(String(p.id)))
      .map((p) =>
        projectKanbanStagesByProjectId[String(p.id)]?.length
          ? projectKanbanStagesByProjectId[String(p.id)]
          : DEFAULT_SPRINT_STAGE_CONFIGS,
      );
    const colunas = mesclarEtapas(listas.length > 0 ? listas : [DEFAULT_SPRINT_STAGE_CONFIGS]);
    for (const card of cardsMeusCards) {
      if (!colunas.some((c) => c.id === card.status)) {
        colunas.push({
          id: card.status,
          label: OPCOES_DE_STATUS.find((st) => st.value === card.status)?.label ?? String(card.status),
          is_terminal: false,
          requires_required_data: false,
        });
      }
    }
    return colunas;
  })();

  // ---- Arrastar na visão "Por status" ----------------------------------------
  // A decisão (pode? pede motivo? falta dado?) mora em `lib/arrastoPorStatus.ts`,
  // com teste. Aqui só se executa o resultado. As regras espelham as de
  // `ProjectDetails.handleDragEnd`: mudou lá, mude lá e aqui.
  const rotuloDaEtapa = (id: string) =>
    colunasMeusCards.find((c) => c.id === id)?.label
    ?? OPCOES_DE_STATUS.find((st) => st.value === id)?.label
    ?? id;

  const mensagemDoServidor = (error: unknown, padrao: string): string => {
    const dados = (error as { response?: { data?: unknown } })?.response?.data;
    if (dados && typeof dados === 'object') {
      const primeiro = Object.values(dados as Record<string, unknown>)[0];
      if (Array.isArray(primeiro) && primeiro.length) return `${padrao}\n\n${String(primeiro[0])}`;
      if (typeof primeiro === 'string') return `${padrao}\n\n${primeiro}`;
    }
    return padrao;
  };

  const avisar = (mensagem: string) => {
    setAlertMessage(mensagem);
    setAlertDialogOpen(true);
  };

  const registrarMovimento = async (card: CardType, tipo: string, descricao: string) => {
    try {
      await cardLogService.create({
        card: card.id, tipo_evento: tipo, descricao, usuario: user?.id || null,
      });
      setLogsRefreshTrigger((prev) => prev + 1);
    } catch (error) {
      // O log não pode desfazer um movimento que o servidor já aceitou.
      console.error('Erro ao criar log do card:', error);
    }
  };

  /** Move o card JÁ (otimista) e desfaz se o servidor recusar. */
  const moverCardArrastado = async (card: CardType, novoStatus: string, dataInicio?: string) => {
    const anterior = card;
    const extras = dataInicio ? { data_inicio: dataInicio } : {};
    setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, status: novoStatus, ...extras } : c)));
    assentarCard(card.id);
    marcarAplicadoLocalmente(card.id);
    try {
      await cardService.update(card.id, { status: novoStatus, ...extras });
      invalidateCardCaches();
      await registrarMovimento(card, 'movimentado',
        `${rotuloDaEtapa(anterior.status)} → ${rotuloDaEtapa(novoStatus)}`);
    } catch (error) {
      console.error('Erro ao mover card:', error);
      setCards((prev) => prev.map((c) => (c.id === card.id ? anterior : c)));
      avisar(mensagemDoServidor(error, `Não foi possível mover o card "${card.nome}".`));
    }
  };

  const handleDragStartPorStatus = (event: { active: { id: string | number } }) => {
    setCardArrastado(cards.find((c) => String(c.id) === String(event.active.id)) ?? null);
    marcarArrastoNoDocumento(true);
  };

  /** Esc, ou soltar fora de coluna: não passa por `onDragEnd`, e sem isto o cursor de "agarrado" ficaria. */
  const handleDragCancelPorStatus = () => {
    setCardArrastado(null);
    marcarArrastoNoDocumento(false);
  };

  const handleDragEndPorStatus = (event: { active: { id: string | number }; over: { id: string | number } | null }) => {
    setCardArrastado(null);
    marcarArrastoNoDocumento(false);
    if (!event.over) return;
    const card = cards.find((c) => String(c.id) === String(event.active.id));
    if (!card) return;
    const destino = String(event.over.id);
    const projeto = projects.find((p) => String(p.id) === String(card.projeto));
    const etapas = projectKanbanStagesByProjectId[String(card.projeto)]?.length
      ? projectKanbanStagesByProjectId[String(card.projeto)]
      : DEFAULT_SPRINT_STAGE_CONFIGS;

    const decisao = decidirMovimento({
      card,
      destino,
      etapasDoProjeto: etapas,
      rotuloDoDestino: rotuloDaEtapa(destino),
      nomeDoProjeto: projeto?.nome ?? '',
      sprintFechada: isCardFromFinishedSprint(card),
      projetoDeSistema: !!projeto?.is_system,
      impedimentoParaConcluir: impedimentoParaConcluir(card),
      opcaoAtual: (campo, valor) => ehOpcaoAtual(
        campo === 'prioridade' ? CARD_PRIORITIES_ATUAIS
          : campo === 'area' ? CARD_AREAS_ATUAIS : CARD_TYPES_ATUAIS,
        valor ?? '',
      ),
    });

    switch (decisao.tipo) {
      case 'ignorar':
        return;
      case 'recusar':
        avisar(decisao.mensagem);
        return;
      case 'faltam_dados':
        avisar(
          `O card "${card.nome}" não pode ir para "${rotuloDaEtapa(destino)}": faltam `
          + `${decisao.faltando.join(', ')}.\n\nAbra o card, preencha e tente de novo.`,
        );
        return;
      case 'pendencia':
      case 'inviabilizar':
      case 'concluir':
        setFluxoDoArrasto({ tipo: decisao.tipo, card });
        return;
      case 'mover': {
        let dataInicio: string | undefined;
        if (decisao.preencherDataInicio) {
          const agora = new Date();
          const dois = (n: number) => String(n).padStart(2, '0');
          dataInicio = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`
            + `T${dois(agora.getHours())}:${dois(agora.getMinutes())}`;
        }
        void moverCardArrastado(card, destino, dataInicio);
        return;
      }
    }
  };

  const confirmarFluxoDoArrasto = async (motivo?: string) => {
    if (!fluxoDoArrasto) return;
    const { tipo, card } = fluxoDoArrasto;
    const novoStatus = tipo === 'pendencia' ? 'parado_pendencias'
      : tipo === 'inviabilizar' ? 'inviabilizado' : 'finalizado';
    // O servidor valida ANTES de o card mudar de coluna (motivo vazio, campo recusado):
    // só depois da resposta ele se move, senão seria mover e voltar.
    try {
      await cardService.update(card.id, tipo === 'inviabilizar'
        ? { status: novoStatus, motivo_inviabilizacao: motivo }
        : { status: novoStatus });
    } catch (error) {
      console.error('Erro ao mover card:', error);
      setFluxoDoArrasto(null);
      avisar(mensagemDoServidor(error, `Não foi possível mover o card "${card.nome}" para "${rotuloDaEtapa(novoStatus)}".`
        + (tipo === 'pendencia' ? '\n\nAbra o card, preencha os campos que faltam e tente de novo.' : '')));
      return;
    }
    setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, status: novoStatus } : c)));
    assentarCard(card.id);
    marcarAplicadoLocalmente(card.id);
    invalidateCardCaches();
    const movimento = `${rotuloDaEtapa(card.status)} → ${rotuloDaEtapa(novoStatus)}`;
    await registrarMovimento(
      card,
      tipo === 'pendencia' ? 'pendencia' : 'movimentado',
      tipo === 'pendencia' ? `${movimento}\n\nMotivo: ${motivo}`
        : tipo === 'inviabilizar' ? `${movimento}\n\nMotivo da inviabilização: ${motivo}` : movimento,
    );
    setFluxoDoArrasto(null);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-64px-64px)] min-h-0">
      {/* Header com botão voltar */}
      <div className="flex items-center gap-[16px] mb-[24px] flex-shrink-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate(-1)}
          className="h-[40px] w-[40px]"
        >
          <ArrowLeft className="h-[20px] w-[20px]" />
        </Button>
        <div className="flex items-center gap-[16px] flex-1">
          <div className="flex h-[48px] w-[48px] items-center justify-center rounded-[8px] bg-[var(--color-primary)]/10">
            <Zap className="h-[24px] w-[24px] text-[var(--color-primary)]" />
          </div>
          <div>
            <div className="flex items-center gap-[12px]">
              <h1 className="text-2xl font-bold text-[var(--color-foreground)]">
                {sprint.nome}
              </h1>
              {/* A duração entra na própria tag, separada por "|". Antes ela era
                  uma terceira linha abaixo do título; ali competia por atenção
                  com o período, que é a informação que muda. */}
              {sprint.finalizada ? (
                <Badge variant="secondary">Finalizada | {duracaoSprint}</Badge>
              ) : (
                <Badge variant={status.variant}>{status.label} | {duracaoSprint}</Badge>
              )}
              {/* Editar/excluir ficam COLADOS na sprint que eles afetam. Antes
                  moravam no canto direito do header, longe do nome — o que numa
                  tela cheia de outros botões deixava ambíguo o que seria
                  editado ou apagado. */}
              {canCreate && sprint && !isSprintFinished(sprint) && (
                <div className="flex items-center gap-[4px]">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={openEditSprintDialog}
                    className="h-[32px] w-[32px]"
                    title="Editar sprint"
                  >
                    <Pencil className="h-[16px] w-[16px]" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleDeleteSprint}
                    className="h-[32px] w-[32px]"
                    title="Excluir sprint"
                  >
                    <Trash2 className="h-[16px] w-[16px] text-red-500" />
                  </Button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-[16px] mt-[4px] text-sm text-[var(--color-muted-foreground)]">
              <span className="flex items-center gap-[4px]">
                <Calendar className="h-[14px] w-[14px]" />
                {formatDateTime(sprint.data_inicio)} → {formatDateTime(sprint.fechamento_em)}
              </span>
            </div>
          </div>
        </div>
        <div className="flex gap-[8px]">
          {/* Atalhos Rápidos — bloco idêntico ao do Dashboard (rótulo em cima,
              botões numa linha abaixo), dimensionado só ao conteúdo (shrink-0).
              "Projeto" veio para cá do canto direito do header: é uma ação de
              criação como as outras, e mantê-la avulsa duplicava o mesmo tipo de
              botão em dois cantos da mesma tela. */}
          <div className="shrink-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]/40 px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider font-medium text-[var(--color-muted-foreground)] mb-2">
              Atalhos Rápidos
            </div>
            <div className="flex gap-2">
              {canCreate && (
                <Button
                  type="button"
                  variant="default"
                  onClick={openCreateProjectDialog}
                  disabled={sprint && isSprintFinished(sprint)}
                  className="gap-2"
                  title={sprint && isSprintFinished(sprint)
                    ? 'Sprint finalizada — não é possível criar projeto'
                    : 'Novo projeto'}
                >
                  {sprint && isSprintFinished(sprint) ? (
                    <Lock className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Projeto
                </Button>
              )}
              {podeAprovar && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => abrirAprovacoes()}
                  className="gap-2"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  Aprovações ({totalPendente})
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => abrirDemandas('minhas')}
                className="gap-2"
                title="Editar ou retirar as demandas que você criou e ainda não foram avaliadas"
              >
                <Lightbulb className="h-4 w-4" />
                Minhas demandas
              </Button>
              {(podeArquivarProjetos || canCreate) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setGerenciarProjetosOpen(true)}
                  className="gap-2"
                >
                  <FolderKanban className="h-4 w-4" />
                  Gerenciar Projetos
                </Button>
              )}
              <Button
                type="button"
                variant="default"
                onClick={() => setQuickCreateOpen(true)}
                className="gap-2"
                title="Novo card"
              >
                <Plus className="h-4 w-4" />
                Card
              </Button>
              <Button
                type="button"
                variant={meusCardsAtivo ? 'default' : 'outline'}
                aria-pressed={meusCardsAtivo}
                onClick={() => {
                  // Já estamos nesta sprint — seta o filtro direto em vez de
                  // navegar pra `?dev=<id>`: como a URL não muda (mesma
                  // rota), o Router não gera nova location e o efeito que lê
                  // o query param não dispara de novo. Isso deixava o botão
                  // "morto" depois de limpar o filtro pela barra (que só
                  // mexe no state, nunca na URL) e clicar de novo.
                  // Toggle: clicar de novo com o filtro já ativo desliga.
                  if (!user?.id) return;
                  setProjectDeveloperFilter(meusCardsAtivo ? '' : String(user.id));
                }}
                disabled={!sprint}
                title={!sprint ? 'Nenhuma sprint em andamento' : undefined}
                className="gap-2"
              >
                <ListChecks className="h-4 w-4" />
                Meus Cards
              </Button>
              {sprint && isSprintEmAndamentoJanela(sprint) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate(ROUTES.sprintGerenciar, {
                    state: retornoPara(ROUTES.sprintPorId(String(sprint.id)), 'Sprint'),
                  })}
                  className="gap-2"
                >
                  <FolderKanban className="h-4 w-4" />
                  Gerenciar Sprints
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="mb-[24px] flex-shrink-0 space-y-[16px]">
        <div className="flex flex-col gap-[8px] lg:flex-row lg:items-center lg:gap-[8px]">
          {/* 1. Pesquisa — flex-1 absorve o espaço livre (empurra filtros para a direita colados entre si) */}
          <div className="relative min-h-[40px] min-w-0 w-full lg:min-w-[min(280px,100%)] lg:flex-1">
            <Search className="absolute left-[12px] top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--color-muted-foreground)]" />
            <Input
              type="text"
              placeholder="Pesquisar cards por nome, descrição, responsável, área, tipo ou projeto..."
              value={cardSearchQuery}
              onChange={(e) => setCardSearchQuery(e.target.value)}
              className="h-[40px] pl-[40px]"
            />
          </div>

          {/* 2–5. Mesmo gap-[8px] que Gerenciar Sprints | lápis | lixeira — um único flex, sem wrapper que estique */}
          <div className="flex w-full min-w-0 flex-col gap-[8px] sm:flex-row sm:flex-wrap sm:items-stretch sm:gap-[8px] lg:w-auto lg:flex-nowrap lg:items-center lg:gap-[8px]">
          {/* 2. Opções */}
          <div className="flex shrink-0 items-center">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-[40px] gap-[8px] border-[var(--color-border)] px-[14px] shadow-sm hover:bg-[var(--color-accent)]"
                    title="Opções da sprint"
                  >
                    <Settings className="h-[18px] w-[18px] shrink-0 text-[var(--color-muted-foreground)]" />
                    <span className="hidden text-sm font-medium sm:inline">Opções</span>
                    <ChevronDown className="h-[16px] w-[16px] shrink-0 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                {/* A altura máxima e a rolagem são do próprio DropdownMenuContent,
                    que MEDE o espaço até a borda da janela. Não cravar `max-h`
                    aqui é o ponto: o menu abre em alturas diferentes conforme a
                    página, e um valor fixo ou sobra espaço ou volta a cortar. */}
                <DropdownMenuContent
                  align="end"
                  className="w-[min(100vw-24px,300px)] p-0"
                >
                  <div className="border-b border-[var(--color-border)] bg-[var(--color-muted)]/25 px-3 py-2.5">
                    <p className="text-sm font-semibold text-[var(--color-foreground)]">Sprint</p>
                    <p className="mt-0.5 text-[11px] leading-tight text-[var(--color-muted-foreground)]">
                      {canCompartilhar && sprint
                        ? 'Acesso, visualização da página e exportação dos cards'
                        : 'Visualização da página e exportação dos cards'}
                    </p>
                  </div>
                  <div className="p-1.5">
                    {canCompartilhar && sprint && (
                      <>
                        <p className="mb-1 px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                          Acesso
                        </p>
                        <DropdownMenuItem
                          className="gap-2 rounded-md py-2.5"
                          onClick={() => setCompartilharOpen(true)}
                        >
                          <Share2 className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                          <span className="flex-1 text-left">Compartilhar entre setores</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="my-2" />
                      </>
                    )}
                    <p className="mb-1 px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                      Exibição
                    </p>
                    <p className="mb-1 px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                      Modo de visualização
                    </p>
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => setViewMode('kanban')}
                      closeOnSelect={false}
                    >
                      <LayoutGrid className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                      <span className="flex-1 text-left font-medium">Kanban</span>
                      {viewMode === 'kanban' ? (
                        <Check className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                      ) : (
                        <span className="h-4 w-4 shrink-0" aria-hidden />
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => setViewMode('lista')}
                      closeOnSelect={false}
                    >
                      <List className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                      <span className="flex-1 text-left font-medium">Lista</span>
                      {viewMode === 'lista' ? (
                        <Check className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                      ) : (
                        <span className="h-4 w-4 shrink-0" aria-hidden />
                      )}
                    </DropdownMenuItem>

                    <DropdownMenuSeparator className="my-2" />
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2.5 text-sm text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-accent)]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
                        checked={showPriorityColorsOnCards}
                        onChange={(e) => setShowPriorityColorsOnCards(e.target.checked)}
                      />
                      <span className="flex-1 text-left leading-snug">
                        Exibir cores de prioridade nos cards
                      </span>
                    </label>

                    {viewMode === 'lista' && (
                      <>
                        <DropdownMenuSeparator className="my-2" />
                        <DropdownMenuItem
                          className="gap-2 rounded-md py-2.5"
                          onClick={() => setColumnsDialogOpen(true)}
                        >
                          <Columns3 className="h-4 w-4 shrink-0 text-[var(--color-muted-foreground)]" />
                          <span className="flex-1 text-left">Selecionar colunas</span>
                        </DropdownMenuItem>
                      </>
                    )}

                    <DropdownMenuSeparator className="my-2" />
                    <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                      Exportar cards
                    </p>
                    <p className="mb-2 px-2 text-[11px] leading-snug text-[var(--color-muted-foreground)]">
                      Usa os filtros atuais e as colunas marcadas na lista.
                    </p>
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => handleExportCSV(',')}
                      disabled={
                        visibleCardsForList.length === 0 || selectedColumnDefsSafe.length === 0
                      }
                    >
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-green-600" />
                      <span className="flex-1 text-left">{'CSV separado por ","'}</span>
                      <Download className="h-3.5 w-3.5 shrink-0 opacity-50" />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => handleExportCSV(';')}
                      disabled={
                        visibleCardsForList.length === 0 || selectedColumnDefsSafe.length === 0
                      }
                    >
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-green-600" />
                      <span className="flex-1 text-left">{'CSV separado por ";"'}</span>
                      <Download className="h-3.5 w-3.5 shrink-0 opacity-50" />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => {
                        void handleExportXLSX();
                      }}
                      disabled={
                        visibleCardsForList.length === 0 || selectedColumnDefsSafe.length === 0
                      }
                    >
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                      <span className="flex-1 text-left">Planilha (.xlsx)</span>
                      <Download className="h-3.5 w-3.5 shrink-0 opacity-50" />
                    </DropdownMenuItem>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
          </div>

          {/* 3. Status */}
            <div
              className="min-w-0 w-full shrink-0 sm:min-w-0 sm:w-[min(100%,var(--status-filter-trigger-w))] lg:w-[var(--status-filter-trigger-w)] lg:min-w-[var(--status-filter-trigger-w)] lg:max-w-[var(--status-filter-trigger-w)]"
              style={
                {
                  ['--status-filter-trigger-w' as string]: `${STATUS_FILTER_TRIGGER_CH}ch`,
                } as React.CSSProperties
              }
            >
              {/* block w-full: wrapper do menu era inline-block e encolhia o botão dentro da div com largura fixa */}
              <DropdownMenu className="block w-full min-w-0 max-w-full">
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="flex h-[40px] w-full min-w-0 max-w-full justify-between gap-2 border-[var(--color-border)] px-3 font-normal shadow-sm hover:bg-[var(--color-accent)]"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                      <Filter className="h-4 w-4 shrink-0 text-[var(--color-muted-foreground)]" />
                      <span className="min-w-0 truncate text-left text-sm whitespace-nowrap">
                        {projectStatusFilter
                          ? OPCOES_DE_STATUS.find((s) => s.value === projectStatusFilter)?.label ??
                            'Status'
                          : 'Todos os status'}
                      </span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[min(100vw-24px,max(260px,var(--status-filter-trigger-w)))] p-0"
                  style={
                    {
                      ['--status-filter-trigger-w' as string]: `${STATUS_FILTER_TRIGGER_CH}ch`,
                    } as React.CSSProperties
                  }
                >
                  <div className="border-b border-[var(--color-border)] bg-[var(--color-muted)]/25 px-3 py-2">
                    <p className="text-xs font-semibold text-[var(--color-foreground)]">
                      Filtrar por status do card
                    </p>
                  </div>
                  <div className="max-h-[280px] overflow-y-auto p-1.5">
                    <DropdownMenuItem
                      className="gap-2 rounded-md py-2.5"
                      onClick={() => setProjectStatusFilter('')}
                    >
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                        {!projectStatusFilter ? (
                          <Check className="h-4 w-4 text-[var(--color-primary)]" />
                        ) : null}
                      </span>
                      <span className="flex-1 text-left font-medium">Todos os status</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="my-1.5" />
                    {OPCOES_DE_STATUS.map((st) => (
                      <DropdownMenuItem
                        key={st.value}
                        className="gap-2 rounded-md py-2.5"
                        onClick={() => setProjectStatusFilter(st.value)}
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {projectStatusFilter === st.value ? (
                            <Check className="h-4 w-4 text-[var(--color-primary)]" />
                          ) : null}
                        </span>
                        <span className="flex-1 text-left">{st.label}</span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          {/* 4. Desenvolvedores */}
            <div className="min-w-0 w-full shrink-0 sm:w-[220px] sm:max-w-full lg:w-[220px] lg:max-w-[220px]">
              {/* Lista completa: o UserSelect recorta as OPÇÕES por permissão
                  (quem participa do trabalho) e mantém resolvível o
                  responsável já gravado que ficou fora do recorte. */}
              <UserSelect
                users={users}
                value={projectDeveloperFilter}
                onChange={setProjectDeveloperFilter}
                placeholder="Todos os responsáveis"
              />
            </div>
          {/* 5. Filtros */}
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant={showCardFilters ? 'default' : 'outline'}
              onClick={() => setShowCardFilters(!showCardFilters)}
              className="flex h-[40px] items-center gap-2 px-4 whitespace-nowrap shadow-sm"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" />
              Filtros
            </Button>
          </div>
          </div>
        </div>

        {/* Filters Panel */}
        {showCardFilters && (
          <div className="space-y-[16px] p-[16px] bg-[var(--color-muted)]/30 rounded-[12px] border border-[var(--color-border)]">
            {/* Card Sort Options */}
            <div className="space-y-[12px]">
              <h3 className="text-sm font-semibold text-[var(--color-foreground)]">Ordenar Cards</h3>
              <div className="flex flex-wrap gap-[8px]">
                <span className="text-sm text-[var(--color-muted-foreground)] mr-[8px] self-center">Ordenar por:</span>
                <Button
                  variant={cardSortField === 'nome' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('nome')}
                  className="flex items-center gap-[4px]"
                >
                  Nome
                  {getCardSortIcon('nome')}
                </Button>
                <Button
                  variant={cardSortField === 'created_at' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('created_at')}
                  className="flex items-center gap-[4px]"
                >
                  Data de Criação
                  {getCardSortIcon('created_at')}
                </Button>
                <Button
                  variant={cardSortField === 'responsavel_name' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('responsavel_name')}
                  className="flex items-center gap-[4px]"
                >
                  Responsável
                  {getCardSortIcon('responsavel_name')}
                </Button>
                <Button
                  variant={cardSortField === 'prioridade' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('prioridade')}
                  className="flex items-center gap-[4px]"
                >
                  Prioridade
                  {getCardSortIcon('prioridade')}
                </Button>
                <Button
                  variant={cardSortField === 'status' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('status')}
                  className="flex items-center gap-[4px]"
                >
                  Status
                  {getCardSortIcon('status')}
                </Button>
                <Button
                  variant={cardSortField === 'area' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('area')}
                  className="flex items-center gap-[4px]"
                >
                  Área
                  {getCardSortIcon('area')}
                </Button>
                <Button
                  variant={cardSortField === 'tipo' ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleCardSort('tipo')}
                  className="flex items-center gap-[4px]"
                >
                  Tipo
                  {getCardSortIcon('tipo')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Resumo e a flag "Por status": no Meus Cards e também na visão geral da sprint */}
      {viewMode === 'kanban' && (meusCardsAtivo || sprintProjects.length > 0) && (
        <div className="mb-[16px] flex flex-shrink-0 items-center justify-between gap-[12px]">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">
              {meusCardsAtivo ? 'Meus Cards' : 'Visão geral'} · {sprint.nome}
            </h2>
            {(meusCardsAtivo || meusCardsPorStatus) && (
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {cardsMeusCards.length} {cardsMeusCards.length === 1 ? 'card' : 'cards'} em{' '}
                {projetosComCardsMeusCards} {projetosComCardsMeusCards === 1 ? 'projeto' : 'projetos'}
              </p>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant={meusCardsPorStatus ? 'default' : 'outline'}
            aria-pressed={meusCardsPorStatus}
            onClick={() => setMeusCardsPorStatus((v) => !v)}
            className="gap-2"
            title="Um único kanban, com uma coluna por status e os cards de todos os projetos juntos"
          >
            <ListChecks className="h-4 w-4" />
            Por status
          </Button>
        </div>
      )}

      {/* "Por status": um kanban só, uma coluna por status */}
      {viewMode === 'kanban' && meusCardsPorStatus && (
        <div className="flex-1 min-h-0 flex flex-col">
          {cardsMeusCards.length === 0 ? (
            <Card className="flex-1">
              <CardContent className="flex h-full flex-col items-center justify-center py-[48px]">
                <LayoutGrid className="mb-[16px] h-[48px] w-[48px] text-[var(--color-muted-foreground)]" />
                <p className="text-lg font-medium text-[var(--color-foreground)]">
                  {meusCardsAtivo ? 'Nenhum card seu nesta sprint' : 'Nenhum card nesta sprint com esses filtros'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <DndContext
              sensors={sensoresPorStatus}
              collisionDetection={pointerWithin}
              measuring={MEDICAO_DO_ARRASTO}
              onDragStart={handleDragStartPorStatus}
              onDragEnd={handleDragEndPorStatus}
              onDragCancel={handleDragCancelPorStatus}
            >
            <div className="flex flex-1 min-h-0 gap-[16px] overflow-x-auto pb-[16px]">
              {colunasMeusCards.map((coluna) => {
                const cardsDaColuna = cardsMeusCards.filter((c) => c.status === coluna.id);
                return (
                  <ColunaSoltavel
                    key={coluna.id}
                    id={coluna.id}
                    className={cn(
                      'flex h-full w-[300px] flex-shrink-0 flex-col rounded-[12px] border',
                      'border-[var(--color-border)] bg-[var(--color-muted)]/30',
                    )}
                  >
                    <div className="border-b border-[var(--color-border)] p-[12px]">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
                        {coluna.label}
                        {cardsDaColuna.length > 0 && (
                          <span className="ml-[6px]">{cardsDaColuna.length}</span>
                        )}
                      </h3>
                    </div>
                    <div className="min-h-0 flex-1 space-y-[8px] overflow-y-auto p-[12px]">
                      {cardsDaColuna.length > 0 ? (
                        cardsDaColuna.map((c) => (
                          <CartaoArrastavel
                            key={c.id}
                            cardId={String(c.id)}
                            desabilitado={
                              c.status === 'finalizado' || c.status === 'inviabilizado'
                              || !!c.seguiu_para || isCardFromFinishedSprint(c)
                            }
                          >
                            {renderCard(c, { mostrarProjeto: true })}
                          </CartaoArrastavel>
                        ))
                      ) : (
                        <div className="py-[16px] text-center text-xs text-[var(--color-muted-foreground)]">
                          Nenhum card
                        </div>
                      )}
                    </div>
                  </ColunaSoltavel>
                );
              })}
            </div>
            {/* O CLONE VAI PARA O `body`: a tela vive dentro de `.pagina-entra`, cuja animação de
                `transform` cria um containing block e desloca o `position: fixed` do overlay
                (mesma razão do quadro do projeto). `createPortal` tira o nó dessa árvore no
                DOM sem tirá-lo da árvore do React, então o `DndContext` ainda o enxerga. */}
            {createPortal(
              <DragOverlay dropAnimation={ANIMACAO_DE_SOLTAR_ESTILINGUE}>
                {cardArrastado ? (
                  <ArrastoEstilingue>{renderCard(cardArrastado, { mostrarProjeto: true })}</ArrastoEstilingue>
                ) : null}
              </DragOverlay>,
              document.body,
            )}
            </DndContext>
          )}
        </div>
      )}

      {/* Kanban de Projetos */}
      {viewMode === 'kanban' && !meusCardsPorStatus && (
      <div className="flex-1 min-h-0 flex flex-col">
        {sprintProjects.length === 0 ? (
          <Card className="flex-1">
            <CardContent className="flex flex-col items-center justify-center h-full py-[48px]">
              <LayoutGrid className="h-[48px] w-[48px] text-[var(--color-muted-foreground)] mb-[16px]" />
              <p className="text-lg font-medium text-[var(--color-foreground)]">
                Nenhum projeto nesta sprint
              </p>
              <p className="text-[var(--color-muted-foreground)] mb-[16px]">
                {canCreate 
                  ? 'Use o botão "Projeto" em Atalhos Rápidos para criar o primeiro.' 
                  : 'Os projetos aparecerão aqui.'}
              </p>
              {canCreate && (
                <Button 
                  onClick={openCreateProjectDialog}
                  disabled={sprint && isSprintFinished(sprint)}
                  className={sprint && isSprintFinished(sprint) ? 'opacity-50 cursor-not-allowed' : ''}
                >
                  {sprint && isSprintFinished(sprint) ? (
                    <>
                      <Lock className="mr-[8px] h-[16px] w-[16px]" />
                      Criar Projeto
                    </>
                  ) : (
                    <>
                      <Plus className="mr-[8px] h-[16px] w-[16px]" />
                      Criar Projeto
                    </>
                  )}
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="flex gap-[16px] overflow-x-auto pb-[16px] flex-1 min-h-0">
            {ordenarPorCards(sprintProjects, cards, isProjetoMonitoramento)
              .filter((project) => {
                // Ocultar projetos especiais do Kanban da sprint
                const normalizedName = normalizeProjectName(project.nome || '');
                if (normalizedName === 'sugestoes' || normalizedName === 'suporte') return false;

                // Se há busca ativa, verificar se o projeto ou algum card corresponde
                if (cardSearchQuery.trim()) {
                  const query = cardSearchQuery.toLowerCase();
                  const projectName = project.nome.toLowerCase();
                  
                  // Se o nome do projeto corresponde, mostrar o projeto
                  if (projectName.includes(query)) {
                    return true;
                  }
                  
                  // Se algum card do projeto corresponde, mostrar o projeto
                  const projectCards = getCardsForProject(project.id);
                  const hasMatchingCard = projectCards.some(
                    (card) =>
                      card.nome.toLowerCase().includes(query) ||
                      (card.descricao && card.descricao.toLowerCase().includes(query)) ||
                      (card.responsavel_name && card.responsavel_name.toLowerCase().includes(query)) ||
                      (card.area_display && card.area_display.toLowerCase().includes(query)) ||
                      (card.tipo_display && card.tipo_display.toLowerCase().includes(query))
                  );
                  
                  return hasMatchingCard;
                }
                
                // Se há outros filtros ativos (status ou desenvolvedor), mostrar apenas projetos com cards que correspondem
                if (projectStatusFilter || projectDeveloperFilter) {
                  const projectCards = getCardsForProject(project.id);
                  const filteredCards = getFilteredAndSortedCards(projectCards);
                  return filteredCards.length > 0;
                }
                
                // Se não há filtros, mostrar todos os projetos
                return true;
              })
              .map((project) => {
              const projectCards = getCardsForProject(project.id);
              const filteredCards = getFilteredAndSortedCards(projectCards);

              // Etapas configuradas para este projeto (ordem definida pelo supervisor)
              const configuredStages =
                projectKanbanStagesByProjectId[String(project.id)]?.length
                  ? projectKanbanStagesByProjectId[String(project.id)]
                  : DEFAULT_SPRINT_STAGE_CONFIGS;

              const ehMonitoramento = isProjetoMonitoramento(project);

              return (
                <div
                  key={project.id}
                  className={cn(
                    'flex-shrink-0 w-[320px] rounded-[12px] border flex flex-col h-full',
                    'bg-[var(--color-muted)]/30 border-[var(--color-border)]',
                  )}
                >
                  {/* Header da Coluna (Projeto) */}
                  <div
                    className="p-[16px] border-b border-[var(--color-border)] cursor-pointer hover:bg-[var(--color-muted)]/50 transition-colors"
                    onClick={() => navigate(ROUTES.projeto(String(project.id)))}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-[12px] flex-1">
                        <div className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] bg-[var(--color-primary)]/10">
                          {/* Balão de fala no fluxo de feedback: o ícone é o que
                              diferencia a coluna à distância, já que a estrutura
                              é a mesma dos projetos comuns. */}
                          {ehMonitoramento ? (
                            <MessageCircle className="h-[16px] w-[16px] text-[var(--color-primary)]" />
                          ) : (
                            <FolderKanban className="h-[16px] w-[16px] text-[var(--color-primary)]" />
                          )}
                        </div>
                        <div className="flex-1">
                          <h3 className="font-semibold text-[var(--color-foreground)]">
                            {project.nome}
                          </h3>
                          {project.arquivado && (
                            <Badge variant="secondary" className="mr-2">Arquivado</Badge>
                          )}
                          <span className="text-xs text-[var(--color-muted-foreground)]">
                            {(cardSearchQuery || projectStatusFilter || projectDeveloperFilter)
                              ? `${filteredCards.length} de ${projectCards.length} cards`
                              : `${projectCards.length} cards`}
                          </span>
                        </div>
                      </div>
                      {/* O fluxo de feedback é mantido pelo sistema: nada de
                          criar, editar ou excluir. O backend recusa os três
                          verbos (CardViewSet e kanban-config/move-cards); aqui
                          os botões somem para não oferecer o que a API nega. */}
                      <div className="flex gap-[4px]" onClick={(e) => e.stopPropagation()}>
                        {canCreate && !ehMonitoramento && !isProjectFromFinishedSprint(project) && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => openEditProjectDialog(e, project)}
                              className="h-[28px] w-[28px]"
                            >
                              <Pencil className="h-[14px] w-[14px]" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => handleDeleteProject(e, project.id)}
                              className="h-[28px] w-[28px]"
                            >
                              <Trash2 className="h-[14px] w-[14px] text-red-500" />
                            </Button>
                          </>
                        )}
                        {canCreateCard && !ehMonitoramento && !project.arquivado && !isProjectFromFinishedSprint(project) && (
                          <Button
                            variant="default"
                            size="sm"
                            onClick={() => openCreateCardDialog(project.id)}
                            className="h-[28px] px-3"
                            title="Adicionar card"
                          >
                            <Plus className="h-[14px] w-[14px] mr-1" />
                            Card
                          </Button>
                        )}
                      </div>
                    </div>
                    {project.desenvolvedor_name && (
                      <div className="flex items-center gap-[4px] mt-[8px] text-xs text-[var(--color-muted-foreground)]">
                        <Users className="h-[12px] w-[12px]" />
                        {project.desenvolvedor_name}
                      </div>
                    )}
                  </div>

                  {/* Cards do Projeto */}
                  <div className="p-[16px] space-y-[16px] flex-1 min-h-0 overflow-y-auto">
                    {configuredStages.map((stage) => {
                      const stageCards = filteredCards.filter((card) => card.status === stage.id);
                      return (
                        <div key={stage.id} className="space-y-[8px]">
                          <h4 className="text-xs font-semibold text-[var(--color-muted-foreground)] uppercase tracking-wide px-[4px]">
                            {stage.label}
                          </h4>
                          <div className="space-y-[8px]">
                            {stageCards.length > 0 ? (
                              stageCards.map((c) => renderCard(c))
                            ) : (
                              <div className="text-center py-[16px] text-xs text-[var(--color-muted-foreground)]">
                                Nenhum card
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Lista de Cards */}
      {viewMode === 'lista' && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {sprintProjectsNoSuggestions.length === 0 ? (
            <Card className="flex-1">
              <CardContent className="flex flex-col items-center justify-center h-full py-[48px]">
                <LayoutGrid className="h-[48px] w-[48px] text-[var(--color-muted-foreground)] mb-[16px]" />
                <p className="text-lg font-medium text-[var(--color-foreground)]">
                  Nenhum projeto nesta sprint
                </p>
                <p className="text-[var(--color-muted-foreground)] mb-[16px] text-center">
                  {canCreate
                    ? 'Use o botão "Projeto" em Atalhos Rápidos para criar o primeiro.'
                    : 'Os projetos aparecerão aqui.'}
                </p>
                {canCreate && (
                  <Button
                    onClick={openCreateProjectDialog}
                    disabled={sprint && isSprintFinished(sprint)}
                  >
                    {sprint && isSprintFinished(sprint) ? (
                      <>
                        <Lock className="mr-[8px] h-[16px] w-[16px]" />
                        Criar Projeto
                      </>
                    ) : (
                      <>
                        <Plus className="mr-[8px] h-[16px] w-[16px]" />
                        Criar Projeto
                      </>
                    )}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="flex flex-col flex-1 min-h-0 min-w-0">
              {/* Tabela/lista: só esta área rola; barra horizontal fica visível na base da viewport */}
              <div className="flex flex-col flex-1 min-h-0 min-w-0 mt-[16px] px-[8px] pb-[8px]">
                {selectedColumnDefsSafe.length === 0 ? (
                  <div className="flex flex-1 min-h-0 items-center justify-center text-center px-[16px] text-sm text-[var(--color-muted-foreground)]">
                    Selecione ao menos uma coluna em <span className="font-semibold">Selecionar colunas</span>.
                  </div>
                ) : visibleCardsForList.length === 0 ? (
                  <div className="flex flex-1 min-h-0 items-center justify-center text-center px-[16px] text-sm text-[var(--color-muted-foreground)]">
                    Nenhum card na lista (com os filtros atuais).
                  </div>
                ) : (
                  <div className="flex flex-col flex-1 min-h-0 min-w-0 gap-[8px]">
                    <p className="flex-shrink-0 text-[11px] text-[var(--color-muted-foreground)] leading-snug px-[4px]">
                      <span className="font-medium text-[var(--color-foreground)]">Tabela:</span>{' '}
                      clique no <span className="font-medium">cabeçalho</span> da coluna para mostrar/ocultar o texto
                      completo nela; <span className="font-medium">duplo clique</span> no cabeçalho expande ou recolhe{' '}
                      <span className="font-medium">todas</span> as colunas (como ajustar largura no Excel).
                      {listExpandAllColumns ? (
                        <span className="ml-[6px] text-primary font-medium">(modo: todas expandidas)</span>
                      ) : null}
                    </p>
                    <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain rounded-[8px] border border-[var(--color-border)] bg-[var(--color-background)] [scrollbar-gutter:stable]">
                      <table className="w-max min-w-full border-collapse text-xs">
                        <thead className="sticky top-0 z-[10] bg-[var(--color-background)] shadow-[0_1px_0_var(--color-border)]">
                          <tr>
                            {selectedColumnDefsSafe.map((col) => {
                              const colExpanded =
                                listExpandAllColumns || listExpandedColumnIds.has(col.id);
                              return (
                                <th
                                  key={col.id}
                                  scope="col"
                                  className={cn(
                                    'border-b border-r border-[var(--color-border)] px-2 py-2 text-left font-semibold text-[var(--color-foreground)] align-bottom',
                                    'cursor-pointer select-none whitespace-nowrap w-auto max-w-[14rem]',
                                    colExpanded ? 'bg-[var(--color-primary)]/12' : 'bg-[var(--color-muted)]/35',
                                  )}
                                  title="Clique: expandir/recolher esta coluna · Duplo clique: todas as colunas"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onListColumnHeaderClick(col.id);
                                  }}
                                  onDoubleClick={(e) => onListColumnHeaderDoubleClick(e)}
                                >
                                  {col.label}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {visibleCardsForList.map((card) => (
                            <tr
                              key={card.id}
                              className="border-b border-[var(--color-border)] hover:bg-[var(--color-muted)]/20 cursor-pointer"
                              onClick={(e) => openEditCardDialog(e, card)}
                            >
                              {selectedColumnDefsSafe.map((col) => {
                                const text = formatColumnValueForDisplay(col.getValue({ card }));
                                const expanded =
                                  listExpandAllColumns || listExpandedColumnIds.has(col.id);
                                return (
                                  <td
                                    key={col.id}
                                    className={cn(
                                      'border-r border-[var(--color-border)] px-2 py-1.5 align-top text-[var(--color-foreground)]',
                                      expanded
                                        ? 'whitespace-pre-wrap break-words max-w-[min(42rem,92vw)]'
                                        : 'max-w-[9rem] sm:max-w-[12rem] overflow-hidden text-ellipsis whitespace-nowrap',
                                    )}
                                    title={expanded || text.length <= 80 ? undefined : text}
                                  >
                                    {text}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Selecionar colunas — wrapper largo para 5 colunas por linha */}
      <Dialog
        open={columnsDialogOpen}
        onOpenChange={setColumnsDialogOpen}
        containerClassName="max-w-[min(1420px,calc(100vw-1.5rem))]"
      >
        <DialogContent className="flex max-h-[min(90vh,900px)] w-full max-w-none flex-col gap-0 overflow-hidden p-0">
          <div className="border-b border-[var(--color-border)] px-6 pb-4 pt-6">
            <DialogHeader className="space-y-1 text-left">
              <DialogTitle>Selecionar colunas</DialogTitle>
              <DialogDescription>
                Card, depois Projeto, depois Sprint — até 5 opções por linha em cada bloco. As marcas valem para a
                lista e para CSV/XLSX.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedColumnIds(SPRINT_CARDS_COLUMN_IDS)}
              >
                Marcar todos
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedColumnIds([])}
              >
                Desmarcar todos
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            <div className="flex flex-col gap-6">
              {(['card', 'projeto', 'sprint'] as const).map((group) => {
                const groupColumns = getColumnDefsByGroup(group);
                const title =
                  group === 'card' ? 'Card' : group === 'projeto' ? 'Projeto' : 'Sprint';
                const groupIds = groupColumns.map((c) => c.id);
                const toggleGroup = (checked: boolean) => {
                  setSelectedColumnIds((prev) => {
                    const set = new Set(prev);
                    if (checked) {
                      groupIds.forEach((id) => set.add(id));
                    } else {
                      groupIds.forEach((id) => set.delete(id));
                    }
                    return SPRINT_CARDS_COLUMN_DEFS.map((c) => c.id).filter((id) => set.has(id));
                  });
                };
                return (
                  <section
                    key={group}
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-muted)]/30 px-4 py-3">
                      <h3 className="text-sm font-semibold tracking-tight text-[var(--color-foreground)]">
                        {title}
                      </h3>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => toggleGroup(true)}
                        >
                          Marcar bloco
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => toggleGroup(false)}
                        >
                          Limpar bloco
                        </Button>
                      </div>
                    </div>
                    <div className="px-4 py-3">
                      <div className="grid w-full grid-cols-5 gap-x-3 gap-y-3">
                        {groupColumns.map((col) => {
                          const on = selectedColumnIds.includes(col.id);
                          return (
                            <label
                              key={col.id}
                              className="flex min-w-0 cursor-pointer items-start gap-2 py-0.5 hover:bg-[var(--color-muted)]/20"
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--color-input)]"
                                checked={on}
                                onChange={(e) => toggleColumnId(col.id, e.target.checked)}
                              />
                              <span
                                className={cn(
                                  'text-xs leading-snug break-words [overflow-wrap:anywhere]',
                                  on
                                    ? 'font-medium text-[var(--color-primary)]'
                                    : 'text-[var(--color-foreground)]',
                                )}
                              >
                                {col.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--color-border)] px-6 py-4">
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setColumnsDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => setColumnsDialogOpen(false)}>
                Concluir
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Sprint Dialog */}
      <Dialog open={sprintDialogOpen} onOpenChange={setSprintDialogOpen}>
        <DialogContent onClose={() => setSprintDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>Editar Sprint</DialogTitle>
            <DialogDescription>
              Atualize o nome, o instante de início e o instante de fechamento.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSprintSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="sprint-nome">Nome da Sprint</Label>
              <Input
                id="sprint-nome"
                placeholder="Ex: Sprint 1 - Janeiro"
                value={sprintFormData.nome}
                onChange={(e) => setSprintFormData({ ...sprintFormData, nome: e.target.value })}
                required
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="sprint-detail-data-inicio">Data e hora de início</Label>
              <Input
                id="sprint-detail-data-inicio"
                type="datetime-local"
                value={sprintFormData.data_inicio}
                onChange={(e) => {
                  setSprintFormData((prev) => ({ ...prev, data_inicio: e.target.value }));
                  if (e.target.value && sprintFormError) setSprintFormError('');
                }}
                required
              />
            </div>
            <div className="space-y-[8px]">
              <Label htmlFor="sprint-detail-fechamento">Data e hora de fechamento</Label>
              <Input
                id="sprint-detail-fechamento"
                type="datetime-local"
                value={sprintFormData.fechamento_em}
                onChange={(e) => {
                  setSprintFormData((prev) => ({ ...prev, fechamento_em: e.target.value }));
                  if (e.target.value && sprintFormError) setSprintFormError('');
                }}
                required
              />
              <SprintPeriodHelpNote showPrioritiesLink={canCreate} />
            </div>

            {sprintFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {sprintFormError}
              </div>
            )}

            <DialogFooter className="flex-col gap-[12px] sm:flex-row sm:items-center sm:justify-between">
              {canFinalizar && sprint && !sprint.finalizada && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSprintDialogOpen(false);
                    handleFinalizarSprint();
                  }}
                  className="w-full sm:w-auto border-green-200 text-green-700 hover:bg-green-50"
                >
                  <CheckCircle2 className="mr-[8px] h-[16px] w-[16px]" />
                  Finalizar sprint
                </Button>
              )}
              <div className="flex w-full gap-[8px] sm:w-auto sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setSprintDialogOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={sprintFormLoading}>
                  {sprintFormLoading ? (
                    <>
                      <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    'Salvar Alterações'
                  )}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Project Dialog */}
      <GerenciarProjetosDialog
        open={gerenciarProjetosOpen}
        onOpenChange={setGerenciarProjetosOpen}
        sprintAtualId={String(sprint.id)}
        podeArquivar={podeArquivarProjetos}
        onNovoProjeto={
          canCreate && !isSprintFinished(sprint)
            ? () => {
                setGerenciarProjetosOpen(false);
                openCreateProjectDialog();
              }
            : undefined
        }
        onMudou={() => {
          invalidateCardCaches();
          void loadDataRef.current?.({ force: true });
        }}
      />

      <Dialog open={projectDialogOpen} onOpenChange={setProjectDialogOpen}>
        <DialogContent onClose={() => setProjectDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>
              {editingProject ? 'Editar Projeto' : 'Novo Projeto'}
            </DialogTitle>
            <DialogDescription>
              {editingProject
                ? 'Atualize as informações do projeto.'
                : `Crie um novo projeto na sprint "${sprint.nome}".`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleProjectSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="project-nome">Nome do Projeto</Label>
              <Input
                id="project-nome"
                placeholder="Ex: Certidões"
                value={projectFormData.nome}
                onChange={(e) => setProjectFormData({ ...projectFormData, nome: e.target.value })}
                required
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="project-descricao">Descrição</Label>
              <Textarea
                id="project-descricao"
                placeholder="Descreva o projeto..."
                value={projectFormData.descricao}
                onChange={(e) => setProjectFormData({ ...projectFormData, descricao: e.target.value })}
                rows={4}
              />
            </div>

            {/* Etapas iniciais do kanban: só ao criar, e só para quem gerencia projetos */}
            {!editingProject && hasPermission(user, 'manage_projects') && (
              <div className="space-y-[8px]">
                <Label>Etapas iniciais do Kanban</Label>
                {carregandoEtapas ? (
                  <div className="flex items-center gap-[8px] text-sm text-[var(--color-muted-foreground)]">
                    <Loader2 className="h-[16px] w-[16px] animate-spin" />
                    Carregando etapas...
                  </div>
                ) : (
                  <>
                    <div className="max-h-[200px] space-y-[8px] overflow-y-auto rounded-[10px] border border-[var(--color-border)] bg-[var(--color-muted)]/20 p-[12px]">
                      {ordenarEtapas(etapasGlobais).map((etapa) => (
                        <label key={etapa.key} className="flex cursor-pointer select-none items-center gap-[10px]">
                          <input
                            type="checkbox"
                            checked={etapasEscolhidas.includes(etapa.key)}
                            onChange={(e) => setEtapasEscolhidas((prev) => (
                              e.target.checked ? Array.from(new Set([...prev, etapa.key])) : prev.filter((k) => k !== etapa.key)
                            ))}
                          />
                          <span className="text-sm">{etapa.label}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-[var(--color-muted-foreground)]">
                      Se nenhuma etapa for marcada, o projeto é criado com as etapas padrão.
                    </p>
                  </>
                )}
              </div>
            )}

            {projectFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {projectFormError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setProjectDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={projectFormLoading}>
                {projectFormLoading ? (
                  <>
                    <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                    Salvando...
                  </>
                ) : editingProject ? (
                  'Salvar Alterações'
                ) : (
                  'Criar Projeto'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Card Dialog */}
      {/* O card some da tela enquanto a solicitação de reabertura está aberta,
          mas `cardDialogOpen` continua TRUE de propósito: o efeito de deep link
          (que observa `cardDialogOpen` e a URL) reabriria o card na hora se o
          estado virasse false, engolindo o modal — era essa a piscada. Derivar
          a visibilidade aqui mantém aquele efeito quieto e faz o card
          reaparecer sozinho quando a solicitação fecha, sem restaurar nada. */}
      <Dialog
        open={cardDialogOpen && !reopenRequestOpen}
        onOpenChange={(open) => {
          if (open) {
            setCardDialogOpen(true);
          } else {
            closeCardDialog();
          }
        }}
      >
        <DialogContent onClose={closeCardDialog} className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle>
              {editingCard 
                ? (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado')
                  ? 'Visualizar Card'
                  : 'Editar Card'
                : 'Novo Card'}
            </DialogTitle>
            <DialogDescription>
              {editingCard
                ? (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado')
                  ? 'Visualize as informações do card. Cards finalizados não podem ser editados.'
                  : 'Atualize as informações do card.'
                : 'Crie um novo card neste projeto.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCardSubmit} className="space-y-[16px] mt-[16px] max-h-[70vh] overflow-y-auto pr-[8px]" noValidate>
            {editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado') && (
              <div className="p-[12px] text-sm text-[var(--color-muted-foreground)] bg-[var(--color-muted)]/30 border border-[var(--color-border)] rounded-[8px]">
                Este card está {editingCard.status === 'finalizado' ? 'finalizado' : 'inviabilizado'} e não pode ser editado.
              </div>
            )}
            <div className="space-y-[8px]">
              <Label htmlFor="card-nome">Nome do Card *</Label>
              <Input
                id="card-nome"
                placeholder="Ex: Certidões PE"
                value={cardFormData.nome}
                onChange={(e) => setCardFormData({ ...cardFormData, nome: e.target.value })}
                required
                disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
              />
            </div>

            <DescricaoDoCard
              id="card-descricao"
              placeholder="Descreva o card, instruções detalhadas, requisitos, etc..."
              value={cardFormData.descricao}
              onChange={(valor) => setCardFormData((prev) => ({ ...prev, descricao: valor }))}
              disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
            />

            {/* ── Links do Card ─────────────────────────────────── */}
            <div className="space-y-[12px] rounded-lg border border-[var(--color-border)] p-[12px]">
              <div className="space-y-[6px]">
                <Label htmlFor="card-script_url">Link do Script</Label>
                {(!cardFormData.script_url || editingScript) ? (
                  <Input
                    id="card-script_url"
                    type="url"
                    placeholder="https://exemplo.com/script..."
                    value={cardFormData.script_url}
                    autoFocus={editingScript}
                    onChange={(e) => setCardFormData({ ...cardFormData, script_url: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && cardFormData.script_url.trim()) {
                        e.preventDefault();
                        setEditingScript(false);
                      }
                    }}
                    onBlur={() => { if (cardFormData.script_url.trim()) setEditingScript(false); }}
                    disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                    className="flex-1"
                  />
                ) : (
                  <div className="flex items-center gap-[6px] rounded-md bg-[var(--color-accent)] px-[10px] py-[6px]">
                    <ExternalLink className="h-[13px] w-[13px] shrink-0 text-[var(--color-primary)]" />
                    <a
                      href={normalizeExternalUrl(cardFormData.script_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={cardFormData.script_url}
                      className="flex-1 truncate text-sm text-[var(--color-primary)] underline underline-offset-2 hover:opacity-75"
                    >
                      {cardFormData.script_url}
                    </a>
                    {!(!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))) && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingScript(true)}
                          className="shrink-0 rounded p-[2px] text-[var(--color-muted-foreground)] hover:bg-[var(--color-accent)] hover:text-[var(--color-foreground)]"
                          title="Editar"
                        >
                          <Pencil className="h-[13px] w-[13px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setCardFormData({ ...cardFormData, script_url: '' }); setEditingScript(false); }}
                          className="shrink-0 rounded p-[2px] text-[var(--color-muted-foreground)] hover:bg-[var(--color-destructive)]/10 hover:text-[var(--color-destructive)]"
                          title="Remover"
                        >
                          <Trash2 className="h-[13px] w-[13px]" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--color-border)]" />

              <div className="space-y-[6px]">
                <div className="flex items-center justify-between gap-[8px]">
                  <Label>Links adicionais</Label>
                  {!(!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))) && !showLinkForm && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 gap-[4px] min-w-[160px] justify-center"
                      onClick={openAddLink}
                    >
                      <Plus className="h-[13px] w-[13px]" />
                      Adicionar link
                    </Button>
                  )}
                </div>

                {cardLinks.length > 0 ? (
                  <div className="space-y-[4px]">
                    {cardLinks.map((link, idx) => (
                      <div key={idx} className="flex items-center gap-[6px] rounded-md bg-[var(--color-accent)] px-[10px] py-[6px]">
                        <ExternalLink className="h-[13px] w-[13px] shrink-0 text-[var(--color-primary)]" />
                        <a
                          href={normalizeExternalUrl(link.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={link.url}
                          className="flex-1 truncate text-sm text-[var(--color-primary)] underline underline-offset-2 hover:opacity-75"
                        >
                          {link.label.trim() ? link.label : link.url}
                        </a>
                        {!(!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))) && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditLink(idx)}
                              className="shrink-0 rounded p-[2px] text-[var(--color-muted-foreground)] hover:bg-[var(--color-accent)] hover:text-[var(--color-foreground)]"
                              title="Editar"
                            >
                              <Pencil className="h-[13px] w-[13px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveCardLink(idx)}
                              className="shrink-0 rounded p-[2px] text-[var(--color-muted-foreground)] hover:bg-[var(--color-destructive)]/10 hover:text-[var(--color-destructive)]"
                              title="Remover"
                            >
                              <XCircle className="h-[14px] w-[14px]" />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--color-muted-foreground)]">
                    Nenhum link adicionado.
                  </p>
                )}

                {!(!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))) && showLinkForm && (
                  <div className="space-y-[6px] rounded-md border border-[var(--color-border)] p-[8px]">
                    <Input
                      placeholder="Apelido (opcional)"
                      value={newLinkLabel}
                      onChange={(e) => setNewLinkLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); submitCardLink(); }
                        else if (e.key === 'Escape') { e.preventDefault(); cancelLinkForm(); }
                      }}
                    />
                    <Input
                      type="url"
                      placeholder="URL do link (obrigatório)"
                      value={newLinkUrl}
                      autoFocus
                      onChange={(e) => setNewLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); submitCardLink(); }
                        else if (e.key === 'Escape') { e.preventDefault(); cancelLinkForm(); }
                      }}
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[var(--color-muted-foreground)]">
                        Pressione Enter para {editingLinkIdx !== null ? 'salvar' : 'adicionar'}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-[28px] text-[var(--color-muted-foreground)]"
                        onClick={cancelLinkForm}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--color-border)]" />

              {/* MESMO bloco de feedback do ProjectDetails, pelo mesmo
                  componente. Cards nascem pelas DUAS telas; se o campo só
                  existisse lá, marcar ou não a opção dependeria de onde a
                  pessoa clicou em "Novo Card". */}
              <CardFeedbackSection
                cardId={editingCard?.id ?? null}
                marcado={cardFormData.gerar_formulario_feedback}
                onMarcadoChange={(marcado) =>
                  setCardFormData({ ...cardFormData, gerar_formulario_feedback: marcado })
                }
                disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                mostrarCheckbox={!cardEhDeMonitoramento}
                // Valor SALVO, não o do formulário — ver o mesmo ponto no
                // ProjectDetails.
                podeTerLink={cardEhDeMonitoramento || !!editingCard?.gerar_formulario_feedback}
                onFalhaAoCopiar={(mensagem) => {
                  setAlertMessage(mensagem);
                  setAlertDialogOpen(true);
                }}
              />

              <div className="border-t border-[var(--color-border)]" />

              <CardAnexosSection
                cardId={editingCard?.id ?? null}
                disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
              />
            </div>

            <div className="grid grid-cols-2 gap-[16px]">
              <div className="space-y-[8px]">
                <Label htmlFor="card-area">Área *</Label>
                <select
                  id="card-area"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  value={cardFormData.area || ''}
                  onChange={(e) => {
                    setCardFormData({ ...cardFormData, area: e.target.value });
                  }}
                  required
                  disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                >
                  <option value="" disabled hidden>Selecionar área</option>
                  {opcoesDoCampo(CARD_AREAS_ATUAIS, CARD_AREAS_ANTIGAS, cardFormData.area).map((area) => (
                    <option key={area.value} value={area.value}>{area.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-[8px]">
                <Label htmlFor="card-tipo">Tipo *</Label>
                <select
                  id="card-tipo"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  value={cardFormData.tipo}
                  onChange={(e) => setCardFormData({ ...cardFormData, tipo: e.target.value })}
                  required
                  disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                >
                  {opcoesDoCampo(CARD_TYPES_ATUAIS, CARD_TYPES_ANTIGOS, cardFormData.tipo).map((tipo) => (
                    <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-[16px]">
              <div className="space-y-[8px]">
                <Label htmlFor="card-prioridade">Prioridade *</Label>
                <select
                  id="card-prioridade"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  value={cardFormData.prioridade}
                  onChange={(e) => setCardFormData({ ...cardFormData, prioridade: e.target.value })}
                  required
                  disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                >
                  <option value="" disabled hidden>Selecionar prioridade</option>
                  {opcoesDoCampo(CARD_PRIORITIES_ATUAIS, CARD_PRIORITIES_ANTIGAS, cardFormData.prioridade).map((prioridade) => (
                    <option key={prioridade.value} value={prioridade.value}>{prioridade.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-[8px]">
                <Label htmlFor="card-status">Status *</Label>
                <select
                  id="card-status"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  value={cardFormData.status}
                  onChange={(e) => {
                    const newStatus = e.target.value;
                    // Se mudou para em_desenvolvimento, sempre preencher data_inicio com data/hora atual
                    if (newStatus === 'em_desenvolvimento') {
                      const now = new Date();
                      // Formatar como YYYY-MM-DDTHH:mm
                      const year = now.getFullYear();
                      const month = String(now.getMonth() + 1).padStart(2, '0');
                      const day = String(now.getDate()).padStart(2, '0');
                      const hours = String(now.getHours()).padStart(2, '0');
                      const minutes = String(now.getMinutes()).padStart(2, '0');
                      const dateTimeStr = `${year}-${month}-${day}T${hours}:${minutes}`;
                      setCardFormData(prev => ({ ...prev, status: newStatus, data_inicio: dateTimeStr }));
                    } else if (newStatus === 'a_desenvolver') {
                      setCardFormData(prev => ({ ...prev, status: newStatus, data_inicio: '' }));
                    } else {
                      setCardFormData({ ...cardFormData, status: newStatus });
                    }
                  }}
                  required
                  disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                >
                  {(
                    selectedProjectForCard &&
                    projectKanbanStagesByProjectId[selectedProjectForCard]?.length
                      ? projectKanbanStagesByProjectId[selectedProjectForCard]
                      : DEFAULT_SPRINT_STAGE_CONFIGS
                  ).map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {editingCard && <CardDaTD cardId={editingCard.id} />}

            <CamposNovosCard
              valores={cardFormData}
              onChange={(parcial) => setCardFormData((prev) => ({ ...prev, ...parcial }))}
              exige={exigeCamposNovos(cardFormData.status, !editingCard)}
              desabilitado={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
              podeEditarPrazo={hasPermission(user, 'edit_prazo_solicitante')}
              prazoJaGravado={!!editingCard}
              piscarFaltantes={!!editingCard}
              travadas={datasTravadas(editingCard)}
              acaoDaData={(campo) => (
                <SolicitarMudancaDeData
                  card={editingCard}
                  campo={campo}
                  onSolicitar={(c) => {
                    setDueDateRequestCampo(c);
                    setDueDateRequestOpen(true);
                  }}
                />
              )}
              erros={{
                solicitante_id: errosCamposNovos.solicitante_id,
                contato_id: errosCamposNovos.contato_id,
                data_inicio_prevista: errosCamposNovos.data_inicio_prevista,
                data_fim_prevista: errosCamposNovos.data_fim_prevista,
                prazo_solicitante: errosCamposNovos.prazo_solicitante,
              }}
            />

            <div className="space-y-[8px]">
              <Label htmlFor="card-responsavel">Responsável</Label>
              <UserSelect
                users={users}
                value={cardFormData.responsavel || ''}
                onChange={(value) => setCardFormData({ ...cardFormData, responsavel: value })}
                disabled={!!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado'))}
                placeholder="Selecione um responsável"
              />
            </div>

            <div className="grid grid-cols-2 gap-[16px]">
              <div className="space-y-[8px]">
                <Label htmlFor="card-data_inicio">Data e Hora de Início</Label>
                <DateTimePicker
                  id="card-data_inicio"
                  value={cardFormData.data_inicio}
                  onChange={(e) => setCardFormData({ ...cardFormData, data_inicio: e.target.value })}
                  disabled={true}
                />
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  Preenchida automaticamente com a data e hora atual
                </p>
              </div>

              <div className="space-y-[8px]">
                <Label htmlFor="card-data_fim">Prazo de Entrega</Label>
                <DateTimePicker
                  id="card-data_fim"
                  value={cardFormData.data_fim}
                  onChange={(e) => {
                    const newDataFim = e.target.value;
                    setCardFormData({ ...cardFormData, data_fim: newDataFim });
                  }}
                  disabled={datasTravadas(editingCard).includes('data_fim')}
                />
                <SituacaoDoPrazo card={editingCard} />
                <SolicitarMudancaDeData
                  card={editingCard}
                  campo="data_fim"
                  onSolicitar={(c) => {
                    setDueDateRequestCampo(c);
                    setDueDateRequestOpen(true);
                  }}
                />
                {cardFormData.status === 'em_desenvolvimento' && (
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    * Obrigatório para cards em desenvolvimento (sugerida baseada na estimativa de complexidade)
                    
                  </p>
                )}
              </div>
            </div>

            {editingCard?.finalizado_em && (
              <div className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-card)]/40 p-[16px] space-y-[8px]">
                <h4 className="text-sm font-semibold text-[var(--color-foreground)]">Tempo em desenvolvimento</h4>
                <div className="grid grid-cols-3 gap-[16px] text-sm">
                  <div>
                    <span className="text-xs text-[var(--color-muted-foreground)]">Dias corridos</span>
                    <p className="font-medium">{editingCard.dias_corridos_desenvolvimento ?? '—'}</p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--color-muted-foreground)]">Dias úteis</span>
                    <p className="font-medium">{editingCard.dias_uteis_desenvolvimento ?? '—'}</p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--color-muted-foreground)]">Horas úteis</span>
                    <p className="font-medium">{editingCard.horas_uteis_desenvolvimento ?? '—'}</p>
                  </div>
                </div>
              </div>
            )}

            {cardFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {cardFormError}
              </div>
            )}

            <RequestDueDateChangeModal
              open={dueDateRequestOpen}
              onOpenChange={setDueDateRequestOpen}
              preselectedCardId={editingCard?.id || null}
              preselectedCampo={dueDateRequestCampo}
              onCreated={() => {
                void loadData({ force: true });
                // O pedido de quem aprova já muda a data: o formulário aberto ficaria
                // com o valor antigo, e salvá-lo bateria na trava. Reabre-se pelo card.
                closeCardDialog();
              }}
            />

            <HistoricoSprints cardId={editingCard?.id} />

            <DialogFooter>
              {/* Card fechado: o pedido de REABERTURA fica ao lado do "Fechar",
                  que é o único outro botão que sobra no rodapé de um card
                  encerrado. Solto no meio do formulário ele passava
                  despercebido — é a ação principal disponível ali. */}
              {['finalizado', 'inviabilizado'].includes(editingCard?.status ?? '') &&
                (String(editingCard?.responsavel ?? '') === String(user?.id) ||
                  hasPermission(user, 'manage_others_cards') ||
                  hasPermission(user, 'approve_card_reopen')) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    // Some com o card e põe a solicitação no lugar dele — um
                    // por vez, sem empilhar. Levantar `reopenRequestOpen` basta:
                    // o diálogo do card é `cardDialogOpen && !reopenRequestOpen`
                    // (ver o comentário lá), então o card se esconde agora e
                    // volta sozinho quando a solicitação fechar. NÃO chamamos
                    // `closeCardDialog()` de propósito: aquele navega para fora
                    // do card, e daí não haveria para onde voltar.
                    //
                    // Passa o CARD INTEIRO, não o id: é o que faz a solicitação
                    // abrir sem nenhuma requisição. A guarda acima já garante
                    // `editingCard` não-nulo (status vazio não é card fechado).
                    setReopenCard(editingCard);
                    setReopenRequestOpen(true);
                  }}
                >
                  Solicitar reabertura
                </Button>
              )}
              <Button type="button" variant="outline" onClick={closeCardDialog}>
                {(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado')) || (editingCard && isCardFromFinishedSprint(editingCard)) ? 'Fechar' : 'Cancelar'}
              </Button>
              {!(editingCard && (editingCard.status === 'finalizado' || editingCard.status === 'inviabilizado')) && !(editingCard && isCardFromFinishedSprint(editingCard)) && (
                <Button type="submit" disabled={cardFormLoading}>
                  {cardFormLoading ? (
                    <>
                      <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                      Salvando...
                    </>
                  ) : editingCard ? (
                    'Salvar Alterações'
                  ) : (
                    'Criar Card'
                  )}
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Project Confirmation Dialog */}
      <Dialog open={deleteProjectDialogOpen} onOpenChange={setDeleteProjectDialogOpen}>
        <DialogContent onClose={() => {
          setDeleteProjectDialogOpen(false);
          setProjectToDelete(null);
        }}>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              {projectToDelete
                ? `Tem certeza que deseja excluir o projeto "${projectToDelete.nome}" e todos os seus cards? Esta ação não pode ser desfeita.`
                : 'Tem certeza que deseja excluir este projeto e todos os seus cards? Esta ação não pode ser desfeita.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteProjectDialogOpen(false);
                setProjectToDelete(null);
              }}
              disabled={deleteProjectLoading}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDeleteProject}
              disabled={deleteProjectLoading}
            >
              {deleteProjectLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Card Confirmation Dialog */}
      <Dialog open={deleteCardDialogOpen} onOpenChange={setDeleteCardDialogOpen}>
        <DialogContent onClose={() => {
          setDeleteCardDialogOpen(false);
          setCardToDelete(null);
        }}>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              {cardToDelete
                ? `Tem certeza que deseja excluir o card "${cardToDelete.nome}"? Esta ação não pode ser desfeita.`
                : 'Tem certeza que deseja excluir este card? Esta ação não pode ser desfeita.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteCardDialogOpen(false);
                setCardToDelete(null);
              }}
              disabled={deleteCardLoading}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDeleteCard}
              disabled={deleteCardLoading}
            >
              {deleteCardLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Finalizar Sprint Confirmation Dialog */}
      <Dialog open={finalizarDialogOpen} onOpenChange={setFinalizarDialogOpen}>
        <DialogContent
          onClose={() => {
            setFinalizarDialogOpen(false);
            setFinalizarError('');
          }}
        >
          <DialogHeader>
            <DialogTitle>Finalizar sprint</DialogTitle>
            <DialogDescription>
              {sprint
                ? `Tem certeza que deseja finalizar a sprint "${sprint.nome}"? Projetos com cards não entregues serão replicados para a próxima sprint.`
                : 'Tem certeza que deseja finalizar esta sprint? Projetos com cards não entregues serão replicados para a próxima sprint.'}
            </DialogDescription>
            {finalizarError && (
              <p className="text-sm text-red-600 mt-2">{finalizarError}</p>
            )}
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFinalizarDialogOpen(false);
                setFinalizarError('');
              }}
              disabled={finalizarLoading}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmFinalizarSprint}
              disabled={finalizarLoading}
            >
              {finalizarLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Finalizando...
                </>
              ) : (
                'Finalizar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Sprint Confirmation Dialog */}
      <Dialog open={deleteSprintDialogOpen} onOpenChange={setDeleteSprintDialogOpen}>
        <DialogContent onClose={() => {
          setDeleteSprintDialogOpen(false);
        }}>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              {sprint
                ? `Tem certeza que deseja excluir a sprint "${sprint.nome}"? Esta ação não pode ser desfeita.`
                : 'Tem certeza que deseja excluir esta sprint? Esta ação não pode ser desfeita.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteSprintDialogOpen(false);
              }}
              disabled={deleteSprintLoading}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDeleteSprint}
              disabled={deleteSprintLoading}
            >
              {deleteSprintLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alert Dialog */}
      {/* Fluxos do arrasto na visão "Por status" */}
      <PendenciaModal
        isOpen={fluxoDoArrasto?.tipo === 'pendencia'}
        onClose={() => setFluxoDoArrasto(null)}
        onConfirm={confirmarFluxoDoArrasto}
        cardName={fluxoDoArrasto?.card.nome ?? ''}
      />
      <PendenciaModal
        isOpen={fluxoDoArrasto?.tipo === 'inviabilizar'}
        onClose={() => setFluxoDoArrasto(null)}
        onConfirm={confirmarFluxoDoArrasto}
        cardName={fluxoDoArrasto?.card.nome ?? ''}
        textos={{
          titulo: 'Motivo da Inviabilização',
          descricao: (nome) => `Descreva por que o card "${nome}" está sendo movido para "Inviabilizado".`,
          placeholder: 'Descreva o motivo da inviabilização...',
          obrigatorio: 'O motivo da inviabilização é obrigatório.',
          erroAoSalvar: 'Erro ao inviabilizar o card. Tente novamente.',
        }}
      />
      <ConclusaoModal
        isOpen={fluxoDoArrasto?.tipo === 'concluir'}
        onClose={() => setFluxoDoArrasto(null)}
        onConfirm={() => void confirmarFluxoDoArrasto()}
        card={fluxoDoArrasto?.tipo === 'concluir' ? fluxoDoArrasto.card : undefined}
        cardName={fluxoDoArrasto?.card.nome}
      />

      <Dialog open={alertDialogOpen} onOpenChange={setAlertDialogOpen}>
        <DialogContent onClose={() => {
          setAlertDialogOpen(false);
          setAlertMessage('');
        }}>
          <DialogHeader>
            <DialogTitle>Atenção</DialogTitle>
            <DialogDescription>
              {alertMessage}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="default"
              onClick={() => {
                setAlertDialogOpen(false);
                setAlertMessage('');
              }}
            >
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Card Logs Modal */}
      {/* Retrato de um card numa sprint que ele já deixou (RF9). */}
      <VerCardModal aberto={!!retrato} card={retrato} onClose={() => setRetrato(null)} />

      <CardLogsModal
        cardId={editingCard?.id || null}
        isOpen={logsModalOpen}
        onClose={() => setLogsModalOpen(false)}
        refreshTrigger={logsRefreshTrigger}
      />

      {/* Fica FORA do diálogo do card de propósito: renderizado dentro dele, o
          modal empilhava por cima em vez de substituí-lo, e desmontaria junto
          quando o card fechasse — o que impediria justamente o vai-e-volta
          entre os dois. `reopenCard` serve a duas coisas: é o próprio card
          sobre o qual a solicitação é feita (por isso o modal abre sem baixar
          nada) e o sinal de que existe um card para reabrir atrás. */}
      <RequestCardReopenModal
        open={reopenRequestOpen}
        onOpenChange={(aberto) => {
          setReopenRequestOpen(aberto);
          if (!aberto) setReopenCard(null);
        }}
        card={reopenCard}
        onCreated={() => {
          void loadData({ force: true });
        }}
      />

      <QuickCreateCardModal isOpen={quickCreateOpen} onClose={() => setQuickCreateOpen(false)} />

      {compartilharOpen && sprint && (
        <CompartilharSetoresDialog
          recurso="sprints"
          itemId={sprint.id}
          itemNome={sprint.nome}
          open={compartilharOpen}
          onOpenChange={setCompartilharOpen}
        />
      )}
    </div>
  );
}

function normalizeProjectName(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
