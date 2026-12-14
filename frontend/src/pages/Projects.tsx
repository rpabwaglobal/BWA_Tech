import { useCallback, useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { projectService, type Project, type BulkDeletePreview } from '@/services/projectService';
import { cardService, CARD_AREAS, CARD_TYPES, CARD_PRIORITIES, CARD_STATUSES, type Card as CardType } from '@/services/cardService';
import { sprintService, type Sprint } from '@/services/sprintService';
import { kanbanStageService, type KanbanStage } from '@/services/kanbanStageService';
import { formatDate, formatDateTime } from '@/lib/dateUtils';
import { sprintFimDiaParaCalendario } from '@/lib/sprintFechamento';
import { isProjetoMonitoramento } from '@/lib/monitoramentoFeedback';
import {
  Plus,
  FolderKanban,
  Calendar,
  User as UserIcon,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Loader2,
  Pencil,
  Trash2,
  ArrowRight,
  CheckSquare,
  Archive,
  ArchiveRestore,
  Search,
  AlertTriangle,
  RotateCcw,
  Lightbulb,
  CalendarClock,
  ChevronRight,
} from 'lucide-react';
import { cn, normalizeExternalUrl } from '@/lib/utils';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RequestDueDateChangeModal } from '@/components/RequestDueDateChangeModal';
import { RequestCardReopenModal, SelectCardToReopenDialog } from '@/components/RequestCardReopenModal';
import { cardDateChangeRequestService, type CardDueDateChangeRequest } from '@/services/cardDateChangeRequestService';
import { cardReopenRequestService, type CardReopenRequest } from '@/services/cardReopenRequestService';
import { ROUTES } from '@/routes';
import { TelaComCarregamento } from '@/components/TelaComCarregamento';

/** Abas do painel de Pendências. Fora do useState para o cast do
 *  `onValueChange` do Radix (que entrega `string`) ter um alvo tipado. */
type PendingTab = 'demandas' | 'datas' | 'reaberturas';

/**
 * As três portas de entrada do painel, com o que cada uma significa.
 *
 * FORA DO COMPONENTE, e como dados: os três caminhos têm exatamente a mesma
 * anatomia (ícone, nome, o que acontece depois), e escritos como três blocos de
 * JSX repetidos era só questão de tempo até um deles ganhar um espaçamento ou
 * uma variante diferente dos outros — foi o que aconteceu com a versão
 * anterior, em que o primeiro botão era `primary` e os outros dois `outline`.
 *
 * AS DESCRIÇÕES DIZEM O QUE ACONTECE EM SEGUIDA, e não o que o botão é. "Vai
 * para a fila de avaliação" é a informação que falta a quem está decidindo;
 * "cria uma demanda" a pessoa já sabe, porque acabou de ler o nome.
 */
const OPCOES_DE_CRIACAO = [
  {
    chave: 'demanda' as const,
    Icone: Lightbulb,
    titulo: 'Criar uma demanda',
    descricao:
      'Um pedido de trabalho novo. Entra na fila "Demandas a avaliar", e quem avalia aceita — escolhendo sprint e projeto — ou recusa.',
  },
  {
    chave: 'data' as const,
    Icone: CalendarClock,
    titulo: 'Solicitar ajuste de data',
    descricao:
      'Pedir um novo prazo de entrega para um card que já existe. O prazo só muda depois que alguém com permissão aprova.',
  },
  {
    chave: 'reabertura' as const,
    Icone: RotateCcw,
    titulo: 'Solicitar reabertura de card',
    descricao:
      'Trazer de volta um card já fechado, com um novo prazo. Também passa por aprovação antes de o card voltar a "A Desenvolver".',
  },
];

/**
 * Visual das abas de Pendências, copiado das abas da página de Prioridades
 * (`Priorities.tsx`): sublinhado na cor primária para a ativa, texto apagado
 * para as demais. Ficou numa constante porque são três abas com exatamente o
 * mesmo estilo — repetir a string tripla convidaria as três a divergirem.
 * O `hover:bg-accent` vem do `variant="ghost"` que as abas de Prioridades usam:
 * sem ele o realce de passagem do mouse não existiria e o visual só ficaria
 * "parecido".
 */
const PENDING_TAB_TRIGGER_CLASS =
  'shrink-0 rounded-none border-b-2 border-transparent bg-transparent px-[16px] py-[8px] h-auto text-sm ' +
  'text-[var(--color-muted-foreground)] shadow-none transition-colors ' +
  'hover:bg-[var(--color-accent)] hover:text-[var(--color-foreground)] ' +
  'data-[state=active]:border-[var(--color-primary)] data-[state=active]:bg-transparent ' +
  'data-[state=active]:text-[var(--color-primary)] data-[state=active]:font-semibold data-[state=active]:shadow-none';

export default function Projects() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [archivedProjects, setArchivedProjects] = useState<Project[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [cards, setCards] = useState<CardType[]>([]);
  const [loading, setLoading] = useState(true);

  // Sistema de tabs (Em desenvolvimento / Arquivados) + busca persistente.
  const [archiveTab, setArchiveTab] = useState<'active' | 'archived'>('active');
  const [searchQuery, setSearchQuery] = useState('');

  // Seleção múltipla espelhando o padrão do kanban (ProjectDetails). Só
  // supervisor + admin podem entrar nesse modo — checagem no JSX.
  const [projectSelectionMode, setProjectSelectionMode] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [unarchiveDialogOpen, setUnarchiveDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePreview, setDeletePreview] = useState<BulkDeletePreview | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  const canManageProjects = hasPermission(user, 'manage_projects');
  
  // Estados para formulário de sugestão
  const [suggestionDialogOpen, setSuggestionDialogOpen] = useState(false);
  const [suggestionFormData, setSuggestionFormData] = useState({
    nome: '',
    descricao: '',
    script_url: '',
    area: 'backend',
    tipo: 'feature',
    prioridade: 'media',
  });
  const [suggestionFormLoading, setSuggestionFormLoading] = useState(false);
  const [suggestionFormError, setSuggestionFormError] = useState('');
  
  // Estados para visualização de demanda
  const [demandViewDialogOpen, setDemandViewDialogOpen] = useState(false);
  const [selectedDemand, setSelectedDemand] = useState<CardType | null>(null);
  
  // Estados para edição de demanda
  const [editingDemand, setEditingDemand] = useState<CardType | null>(null);
  const [editDemandDialogOpen, setEditDemandDialogOpen] = useState(false);
  const [editDemandFormData, setEditDemandFormData] = useState({
    nome: '',
    descricao: '',
    script_url: '',
    area: 'backend',
    tipo: 'feature',
    prioridade: 'media',
  });
  const [editDemandFormLoading, setEditDemandFormLoading] = useState(false);
  const [editDemandFormError, setEditDemandFormError] = useState('');
  
  // Estados para avaliação de sugestão
  const [evaluationDialogOpen, setEvaluationDialogOpen] = useState(false);
  const [selectedCard, setSelectedCard] = useState<any>(null);
  const [evaluationFormData, setEvaluationFormData] = useState({
    sprint: '',
    projeto: '',
  });
  const [evaluationFormLoading, setEvaluationFormLoading] = useState(false);
  const [evaluationFormError, setEvaluationFormError] = useState('');
  
  // Estados para criação de projeto
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  
  // Delete/Alert dialogs
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [demandToDiscard, setDemandToDiscard] = useState<any>(null);
  /**
   * QUAL DAS DUAS SAÍDAS o diálogo de confirmação está prestes a executar.
   *
   * As duas passam pelo mesmo diálogo, mas fazem coisas OPOSTAS: 'deletar' é o
   * autor retirando a própria demanda, e apaga o card; 'recusar' é o avaliador
   * negando, e arquiva o card em "Projetos Descartados".
   *
   * Antes a escolha era inferida de QUEM clicou (`card.criado_por === user.id`),
   * o que funcionava só porque avaliador não tinha botão nenhum. Com "Recusar"
   * na tela, um avaliador que também fosse o autor da demanda recusaria e o
   * código DELETARIA o card — perda silenciosa de dados por uma coincidência de
   * identidade. A intenção agora é declarada por quem clica, não deduzida.
   */
  const [demandAction, setDemandAction] = useState<'deletar' | 'recusar'>('deletar');
  const [discardLoading, setDiscardLoading] = useState(false);
  const [createDemandChoiceOpen, setCreateDemandChoiceOpen] = useState(false);
  const [dateChangeRequestModalOpen, setDateChangeRequestModalOpen] = useState(false);
  // Esta é a ÚNICA porta de entrada da reabertura sem card em mãos, e por isso
  // a única que precisa escolher um: primeiro o seletor, depois o formulário
  // sobre o card escolhido. Separar os dois é o que mantém o caminho principal
  // (abrir a solicitação de dentro do card) livre de qualquer lista.
  const [reopenPickerOpen, setReopenPickerOpen] = useState(false);
  const [reopenCard, setReopenCard] = useState<CardType | null>(null);
  const [pendingTab, setPendingTab] = useState<PendingTab>('demandas');
  const [dateChangeRequests, setDateChangeRequests] = useState<CardDueDateChangeRequest[]>([]);
  const [loadingDateChangeRequests, setLoadingDateChangeRequests] = useState(false);
  const [reopenRequests, setReopenRequests] = useState<CardReopenRequest[]>([]);
  const [loadingReopenRequests, setLoadingReopenRequests] = useState(false);

  // Regra diferente para cada fila de pendência.
  // Demandas: quem gerencia projetos.
  // Solicitação de data: quem aprova mudança de prazo.
  // Reabertura: permissão PRÓPRIA (`approve_card_reopen`) — reabrir um card
  // fechado devolve trabalho ao quadro e refaz métricas, decisão diferente de
  // apenas empurrar um prazo, então as duas podem ser concedidas separadamente.
  const canEvaluateDemands = hasPermission(user, 'manage_projects');
  const canEvaluateDateRequests = hasPermission(user, 'approve_due_date_requests');
  const canEvaluateReopenRequests = hasPermission(user, 'approve_card_reopen');

  // As três tabs devem aparecer para todos.
  // Apenas aprovar/recusar continua restrito.

  const [alertDialogOpen, setAlertDialogOpen] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectFormData, setProjectFormData] = useState({
    nome: '',
    descricao: '',
    sprint: '',
  });
  const [projectFormLoading, setProjectFormLoading] = useState(false);
  const [projectFormError, setProjectFormError] = useState('');

  // Seleção de etapas iniciais ao criar projeto (supervisor ou admin)
  const DEFAULT_STAGE_KEYS_ORDER = ['a_desenvolver', 'em_desenvolvimento', 'parado_pendencias', 'em_homologacao', 'finalizado', 'inviabilizado'];
  const [projectStageSelectionLoading, setProjectStageSelectionLoading] = useState(false);
  const [projectGlobalStages, setProjectGlobalStages] = useState<KanbanStage[]>([]);
  const [selectedInitialStageKeys, setSelectedInitialStageKeys] = useState<string[]>([]);
  
  // Estados para paginação infinita de cada subseção
  const [projetosEmSprintPage, setProjetosEmSprintPage] = useState(1);
  const [projetosEmPlanejamentoPage, setProjetosEmPlanejamentoPage] = useState(1);
  const [projetosConcluidosPage, setProjetosConcluidosPage] = useState(1);
  const itemsPerPage = 50;
  
  // Refs para os elementos de scroll infinito
  const sprintScrollRef = useRef<HTMLDivElement>(null);
  const planejamentoScrollRef = useRef<HTMLDivElement>(null);
  const concluidosScrollRef = useRef<HTMLDivElement>(null);

  /** Número da carga mais recente. Cada execução de `loadData` guarda o seu e
   *  só aplica os `setState` enquanto continuar sendo a última — sem isso duas
   *  cargas concorrentes venceriam por "última resposta a chegar", e uma carga
   *  lenta iniciada ANTES de uma aprovação poderia ressuscitar na tela a linha
   *  que acabou de ser aprovada. */
  const cargaSeqRef = useRef(0);
  /** Timer do debounce dos eventos de tempo real (ver o efeito mais abaixo). */
  const recargaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** `silent`: recarrega sem acender o `loading`. O render tem early-return em
   *  `if (loading)`, então uma recarga vinda de evento com o loading ligado
   *  faria o painel inteiro sumir e voltar — o oposto literal de "atualizar sem
   *  recarregar a página". Molde: Priorities.tsx. */
  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    const seq = ++cargaSeqRef.current;
    const aindaEACargaAtual = () => seq === cargaSeqRef.current;
    try {
      if (!silent) setLoading(true);
      // Esta tela NÃO lista pessoas: não há seletor de responsável nem filtro
      // por pessoa aqui, então nenhuma lista de usuários é buscada (havia uma,
      // carregada a cada recarga e nunca renderizada). Se um dia entrar um
      // seletor de responsável neste arquivo, a fonte é
      // `userService.getParticipantes()` — nunca `getAll()`, que traz também
      // quem só visualiza e não pode receber trabalho.
      const [projectsData, archivedData, sprintsData] = await Promise.all([
        projectService.getAll(),
        projectService.getArchived().catch(() => []), // não bloqueia se falhar
        sprintService.getAll(),
      ]);
      if (!aindaEACargaAtual()) return;
      // Garantir que os dados são arrays
      setProjects(Array.isArray(projectsData) ? projectsData : []);
      setArchivedProjects(Array.isArray(archivedData) ? archivedData : []);
      setSprints(Array.isArray(sprintsData) ? sprintsData : []);

      // Carregar apenas as "Demandas a avaliar" (cards do projeto "Sugestões" com status a_desenvolver)
      const normalizedProjects = Array.isArray(projectsData) ? projectsData : [];
      const sugestoesProjectLocal = normalizedProjects.find((p) => p.nome === 'Sugestões');
      if (sugestoesProjectLocal?.id) {
        const sugestoesCardsData = await cardService.getByProjectAndStatus(
          sugestoesProjectLocal.id,
          'a_desenvolver',
          { includeSuggestions: true }
        );
        if (!aindaEACargaAtual()) return;
        setCards(Array.isArray(sugestoesCardsData) ? sugestoesCardsData : []);
      } else {
        setCards([]);
      }

      // Carregar solicitações pendentes para exibir a lista a todos os usuários.
      // Aprovar/Recusar continua restrito no front (e no backend).
      if (!silent) {
        // Numa recarga silenciosa o esqueleto das filas também não deve
        // aparecer: quem está olhando o painel veria a lista piscar.
        setLoadingDateChangeRequests(true);
        setLoadingReopenRequests(true);
      }
      try {
        const [dateReqs, reopenReqs] = await Promise.all([
          cardDateChangeRequestService.list({ status: 'pending' }).catch(() => []),
          // Mesma regra da fila de datas: a lista é visível a todos, a ação é
          // que exige permissão. Uma falha aqui não pode derrubar a outra fila.
          cardReopenRequestService
            .list({ status: 'pending', ordering: '-created_at' })
            .catch(() => [] as CardReopenRequest[]),
        ]);
        if (!aindaEACargaAtual()) return;
        setDateChangeRequests(Array.isArray(dateReqs) ? dateReqs : []);
        setReopenRequests(Array.isArray(reopenReqs) ? reopenReqs : []);
      } catch {
        if (!aindaEACargaAtual()) return;
        setDateChangeRequests([]);
        setReopenRequests([]);
      } finally {
        setLoadingDateChangeRequests(false);
        setLoadingReopenRequests(false);
      }

    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Tempo real do painel de Demandas/Solicitações. O backend empurra
  // `solicitacoes_changed` (SEM payload) pelo socket global, o
  // NotificationContext re-emite como CustomEvent de `window` e a página refaz
  // os GETs — quem decide o que cada um vê continua sendo o servidor.
  // Debounce de 250ms (molde do Dashboard) porque `loadData` são ~7 chamadas de
  // serviço, várias delas percorrendo TODAS as páginas da DRF: uma rajada de
  // solicitações não pode virar dezenas de GETs.
  useEffect(() => {
    const agendarRecarga = () => {
      if (recargaTimerRef.current) clearTimeout(recargaTimerRef.current);
      recargaTimerRef.current = setTimeout(() => {
        void loadData({ silent: true });
      }, 250);
    };
    window.addEventListener('solicitacoesChanged', agendarRecarga);
    return () => {
      window.removeEventListener('solicitacoesChanged', agendarRecarga);
      if (recargaTimerRef.current) {
        clearTimeout(recargaTimerRef.current);
        recargaTimerRef.current = null;
      }
    };
  }, [loadData]);

  const openSuggestionDialog = () => {
    setSuggestionFormData({
      nome: '',
      descricao: '',
      script_url: '',
      area: 'backend',
      tipo: 'feature',
      prioridade: 'media',
    });
    setSuggestionFormError('');
    setSuggestionDialogOpen(true);
  };

  const openCreateDemandChoice = () => {
    setCreateDemandChoiceOpen(true);
  };

  const handleApproveDateChange = async (id: number) => {
    try {
      await cardDateChangeRequestService.approve(id);
      // Recarregar lista
      const reqs = await cardDateChangeRequestService.list({ status: 'pending' });
      setDateChangeRequests(Array.isArray(reqs) ? reqs : []);
      // Recarregar cards/projetos para refletir nova data no resto do sistema.
      // `silent`: quem acabou de aprovar não deve ver a tela virar
      // "Carregando projetos..." por causa do próprio clique.
      loadData({ silent: true });
    } catch (e) {
      setAlertMessage('Erro ao aprovar solicitação.');
      setAlertDialogOpen(true);
    }
  };

  const handleRejectDateChange = async (id: number) => {
    try {
      await cardDateChangeRequestService.reject(id);
      const reqs = await cardDateChangeRequestService.list({ status: 'pending' });
      setDateChangeRequests(Array.isArray(reqs) ? reqs : []);
    } catch (e) {
      setAlertMessage('Erro ao recusar solicitação.');
      setAlertDialogOpen(true);
    }
  };

  /** Mensagem do backend (regra de sprint fechada, corrida de duplo clique,
   *  card já reaberto na mão) diz muito mais do que um texto genérico. */
  const mensagemDeErroDoBackend = (e: unknown, fallback: string): string => {
    const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    return fallback;
  };

  const recarregarReaberturas = async () => {
    const reqs = await cardReopenRequestService
      .list({ status: 'pending', ordering: '-created_at' })
      .catch(() => [] as CardReopenRequest[]);
    setReopenRequests(Array.isArray(reqs) ? reqs : []);
  };

  const handleApproveReopen = async (id: number) => {
    try {
      await cardReopenRequestService.approve(id);
      await recarregarReaberturas();
      // O card volta para "A Desenvolver" com nova data: recarregar para que os
      // contadores de projeto/sprint desta tela reflitam a mudança — silencioso
      // pelo mesmo motivo do aprovar de datas logo acima.
      loadData({ silent: true });
    } catch (e) {
      setAlertMessage(mensagemDeErroDoBackend(e, 'Erro ao aprovar solicitação de reabertura.'));
      setAlertDialogOpen(true);
      // Pode ter sido recusa por estado (card já reaberto, pedido já avaliado):
      // ressincroniza a fila para não deixar na tela um item que já morreu.
      await recarregarReaberturas();
    }
  };

  const handleRejectReopen = async (id: number) => {
    try {
      await cardReopenRequestService.reject(id);
      await recarregarReaberturas();
    } catch (e) {
      setAlertMessage(mensagemDeErroDoBackend(e, 'Erro ao recusar solicitação de reabertura.'));
      setAlertDialogOpen(true);
      await recarregarReaberturas();
    }
  };

  const openCreateProjectDialog = async () => {
    setEditingProject(null);
    setProjectFormData({
      nome: '',
      descricao: '',
      sprint: '',
    });
    setProjectFormError('');

    if (hasPermission(user, 'manage_projects')) {
      setProjectStageSelectionLoading(true);
      try {
        const global = await kanbanStageService.getAll();
        setProjectGlobalStages(global);
        const defaults = DEFAULT_STAGE_KEYS_ORDER.filter((k) =>
          global.some((s) => s.key === k),
        );
        setSelectedInitialStageKeys(defaults);
      } catch (e) {
        console.error('Erro ao carregar etapas globais:', e);
        setProjectGlobalStages([]);
        setSelectedInitialStageKeys([]);
      } finally {
        setProjectStageSelectionLoading(false);
      }
    } else {
      setProjectGlobalStages([]);
      setSelectedInitialStageKeys([]);
    }

    setProjectDialogOpen(true);
  };

  const handleProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProjectFormError('');
    
    if (!projectFormData.nome.trim()) {
      setProjectFormError('O nome do projeto é obrigatório.');
      return;
    }
    
    if (!projectFormData.sprint) {
      setProjectFormError('A sprint é obrigatória.');
      return;
    }
    
    setProjectFormLoading(true);

    try {
      const selectedStageKeys = selectedInitialStageKeys;

      if (editingProject) {
        await projectService.update(editingProject.id, projectFormData);
      } else {
        const created = await projectService.create(projectFormData);

        // Se for supervisor/admin e escolheu etapas iniciais, aplicamos a configuração
        if (hasPermission(user, 'manage_projects') && selectedStageKeys?.length && created?.id) {
          try {
            const selectedSet = new Set(selectedStageKeys);
            const defaultKeys = DEFAULT_STAGE_KEYS_ORDER;

            const orderedSelectedKeys = [
              ...defaultKeys.filter((k) => selectedSet.has(k)),
              ...projectGlobalStages
                .filter((s) => selectedSet.has(s.key) && !defaultKeys.includes(s.key))
                .map((s) => s.key),
            ];

            // Remover etapas padrão não selecionadas (projeto recém-criado está vazio)
            const keysToRemove = defaultKeys.filter((k) => !selectedSet.has(k));
            await Promise.all(
              keysToRemove.map((key) =>
                projectService.removeKanbanStage(created.id, key).catch(() => null),
              ),
            );

            // Adicionar quaisquer etapas selecionadas que não sejam parte do padrão
            const keysToAdd = orderedSelectedKeys.filter((k) => !defaultKeys.includes(k));
            await Promise.all(
              keysToAdd.map((key) =>
                projectService.addKanbanStage(created.id, key).catch(() => null),
              ),
            );

            // Definir ordem final
            await projectService.updateKanbanConfigReorder(created.id, orderedSelectedKeys);
          } catch (e) {
            console.error('Erro ao aplicar etapas iniciais:', e);
          }
        }
      }
      setProjectDialogOpen(false);
      loadData();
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
        } else if (errorData.nome) {
          errorMessage = Array.isArray(errorData.nome) ? errorData.nome[0] : errorData.nome;
        } else if (errorData.sprint) {
          errorMessage = Array.isArray(errorData.sprint) ? errorData.sprint[0] : errorData.sprint;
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

  const handleSuggestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuggestionFormError('');
    setSuggestionFormLoading(true);

    try {
      // Buscar projeto "Sugestões" (independente de ter sprint ou não)
      let sugestoesProject = projects.find(p => p.nome === 'Sugestões');
      
      if (!sugestoesProject) {
        // Se não existe, criar projeto "Sugestões"
        // Precisamos de uma sprint, então vamos usar a primeira sprint disponível
        const firstSprint = sprints[0];
        if (!firstSprint) {
          setSuggestionFormError('É necessário ter pelo menos uma sprint cadastrada.');
          setSuggestionFormLoading(false);
          return;
        }
        
        sugestoesProject = await projectService.create({
          nome: 'Sugestões',
          descricao: 'Projeto para armazenar sugestões de novos projetos',
          sprint: firstSprint.id,
        });
        // Recarregar dados para garantir que temos o projeto atualizado
        await loadData();
        // Buscar novamente após recarregar
        const updatedProjects = await projectService.getAll();
        sugestoesProject = updatedProjects.find(p => p.nome === 'Sugestões');
        if (!sugestoesProject) {
          setSuggestionFormError('Erro ao criar projeto Sugestões.');
          setSuggestionFormLoading(false);
          return;
        }
      }

      // Criar card no projeto "Sugestões" com status "a_desenvolver"
      const newCard = await cardService.create({
        nome: suggestionFormData.nome,
        descricao: suggestionFormData.descricao || '',
        script_url: suggestionFormData.script_url || null,
        projeto: sugestoesProject.id,
        area: suggestionFormData.area,
        tipo: suggestionFormData.tipo,
        prioridade: suggestionFormData.prioridade,
        status: 'a_desenvolver',
      });
      
      // Recarregar o card completo para garantir que temos o criado_por
      const fullCard = await cardService.getById(newCard.id);

      // Adicionar o novo card localmente sem recarregar tudo
      setCards((prevCards) => [...prevCards, fullCard]);

      setSuggestionDialogOpen(false);
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao criar sugestão';
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        } else if (errorData.nome) {
          errorMessage = Array.isArray(errorData.nome) ? errorData.nome[0] : errorData.nome;
        } else {
          const firstError = Object.values(errorData)[0];
          if (Array.isArray(firstError)) {
            errorMessage = firstError[0] as string;
          }
        }
      }
      setSuggestionFormError(errorMessage);
    } finally {
      setSuggestionFormLoading(false);
    }
  };

  const openDemandViewDialog = (card: CardType) => {
    setSelectedDemand(card);
    setDemandViewDialogOpen(true);
  };

  const openEditDemandDialog = (card: CardType) => {
    setEditingDemand(card);
    setEditDemandFormData({
      nome: card.nome,
      descricao: card.descricao || '',
      script_url: card.script_url || '',
      area: card.area,
      tipo: card.tipo,
      prioridade: card.prioridade,
    });
    setEditDemandFormError('');
    setEditDemandDialogOpen(true);
    setDemandViewDialogOpen(false);
  };

  const handleEditDemandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDemand) return;
    
    setEditDemandFormError('');
    setEditDemandFormLoading(true);

    try {
      const updatedCard = await cardService.update(editingDemand.id, {
        nome: editDemandFormData.nome,
        descricao: editDemandFormData.descricao || '',
        script_url: editDemandFormData.script_url || null,
        area: editDemandFormData.area,
        tipo: editDemandFormData.tipo,
        prioridade: editDemandFormData.prioridade,
      });

      // Atualizar o card localmente sem recarregar tudo
      setCards((prevCards) =>
        prevCards.map((card) => (card.id === editingDemand.id ? updatedCard : card))
      );

      setEditDemandDialogOpen(false);
      setEditingDemand(null);
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao atualizar demanda';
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
      setEditDemandFormError(errorMessage);
    } finally {
      setEditDemandFormLoading(false);
    }
  };

  const openEvaluationDialog = (card: CardType) => {
    setSelectedCard(card);
    setEvaluationFormData({
      sprint: '',
      projeto: '',
    });
    setEvaluationFormError('');
    setEvaluationDialogOpen(true);
    setDemandViewDialogOpen(false);
  };

  const confirmDiscardDemand = async () => {
    if (!demandToDiscard) return;
    if (demandAction === 'recusar') {
      await handleRejectDemand(demandToDiscard);
    } else {
      await handleDiscardDemand(demandToDiscard);
    }
    setDiscardDialogOpen(false);
    setDemandToDiscard(null);
  };

  /** O nome entre aspas, ou um genérico quando o estado ainda não chegou. */
  const nomeDaDemanda = demandToDiscard?.nome
    ? `a demanda "${demandToDiscard.nome}"`
    : 'esta demanda';

  /**
   * Recusa a demanda: sai da fila de avaliação e fica arquivada.
   *
   * Uma chamada só, e o servidor faz o resto — ver `cardService.recusarDemanda`
   * para o porquê de não ser um `update` daqui.
   */
  const handleRejectDemand = async (card: CardType) => {
    setDiscardLoading(true);
    try {
      await cardService.recusarDemanda(card.id);
      // A demanda sai da lista, que é "cards de Sugestões em a_desenvolver".
      setCards((prevCards) => prevCards.filter((c) => c.id !== card.id));
      setDemandViewDialogOpen(false);
    } catch (e) {
      // A mensagem do backend diz o que aconteceu de verdade — demanda já
      // avaliada por outra pessoa, projeto fora do alcance do setor —, e é
      // muito mais útil que um "erro ao recusar" genérico.
      setAlertMessage(mensagemDeErroDoBackend(e, 'Erro ao recusar demanda.'));
      setAlertDialogOpen(true);
    } finally {
      setDiscardLoading(false);
    }
  };

  const handleDiscardDemand = async (card: CardType) => {
    setDiscardLoading(true);
    try {
      // Se o usuário for o criador da demanda, deletar diretamente
      if (card.criado_por && String(card.criado_por) === String(user?.id)) {
        await cardService.delete(card.id);
        // Remover o card localmente sem recarregar tudo
        setCards((prevCards) => prevCards.filter((c) => c.id !== card.id));
        setDemandViewDialogOpen(false);
        setAlertMessage('Demanda deletada com sucesso.');
        setAlertDialogOpen(true);
        return;
      }
      
      // Se não for o criador (supervisor/admin), mover para "Projetos Descartados"
      // Buscar ou criar projeto "Projetos Descartados"
      let descartadosProject = projects.find(p => p.nome === 'Projetos Descartados');
      
      if (!descartadosProject) {
        // Criar projeto "Projetos Descartados" se não existir
        // Precisamos de uma sprint, então vamos usar a primeira sprint disponível
        const firstSprint = sprints[0];
        if (!firstSprint) {
          setAlertMessage('É necessário ter pelo menos uma sprint cadastrada.');
          setAlertDialogOpen(true);
          return;
        }
        
        descartadosProject = await projectService.create({
          nome: 'Projetos Descartados',
          descricao: 'Projetos e demandas descartadas',
          sprint: firstSprint.id,
        });
        
        // Recarregar dados para garantir que temos o projeto atualizado
        await loadData();
        // Buscar novamente após recarregar
        const updatedProjects = await projectService.getAll();
        descartadosProject = updatedProjects.find(p => p.nome === 'Projetos Descartados');
        
        if (!descartadosProject) {
          setAlertMessage('Erro ao criar projeto Projetos Descartados.');
          setAlertDialogOpen(true);
          return;
        }
      }

      // Mover o card para o projeto "Projetos Descartados"
      const updatedCard = await cardService.update(card.id, {
        projeto: descartadosProject.id,
        status: 'a_desenvolver', // Manter status, mas em projeto descartado
      });

      // Atualizar o card localmente sem recarregar tudo
      // Como a card saiu do projeto "Sugestões", removemos do estado local
      // (este estado agora contém apenas as demandas Sugestões/a_desenvolver).
      setCards((prevCards) => prevCards.filter((c) => c.id !== card.id));

      setDemandViewDialogOpen(false);
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao descartar demanda';
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        }
      }
      setAlertMessage(errorMessage);
      setAlertDialogOpen(true);
    } finally {
      setDiscardLoading(false);
    }
  };

  const handleEvaluationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard) return;
    
    setEvaluationFormError('');
    
    if (!evaluationFormData.sprint || !evaluationFormData.projeto) {
      setEvaluationFormError('Selecione uma sprint e um projeto.');
      return;
    }

    setEvaluationFormLoading(true);

    try {
      // Atualizar o card para o novo projeto e mudar status para "a_desenvolver"
      await cardService.update(selectedCard.id, {
        projeto: evaluationFormData.projeto,
        status: 'a_desenvolver',
      });

      setEvaluationDialogOpen(false);
      loadData();
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = 'Erro ao avaliar sugestão';
      if (errorData) {
        if (typeof errorData === 'string') {
          errorMessage = errorData;
        } else if (errorData.message) {
          errorMessage = errorData.message;
        } else if (errorData.detail) {
          errorMessage = errorData.detail;
        }
      }
      setEvaluationFormError(errorMessage);
    } finally {
      setEvaluationFormLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'criado':
        return 'bg-blue-100 text-blue-800';
      case 'em_avaliacao':
        return 'bg-yellow-100 text-yellow-800';
      case 'aprovado':
        return 'bg-green-100 text-green-800';
      case 'em_desenvolvimento':
        return 'bg-purple-100 text-purple-800';
      case 'entregue':
        return 'bg-gray-100 text-gray-800';
      case 'homologado':
        return 'bg-emerald-100 text-emerald-800';
      case 'adiado':
        return 'bg-orange-100 text-orange-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'criado':
        return <FolderKanban className="h-4 w-4" />;
      case 'em_avaliacao':
        return <AlertCircle className="h-4 w-4" />;
      case 'aprovado':
        return <CheckCircle2 className="h-4 w-4" />;
      case 'em_desenvolvimento':
        return <Clock className="h-4 w-4" />;
      case 'entregue':
        return <CheckCircle2 className="h-4 w-4" />;
      case 'homologado':
        return <CheckCircle2 className="h-4 w-4" />;
      case 'adiado':
        return <XCircle className="h-4 w-4" />;
      default:
        return <FolderKanban className="h-4 w-4" />;
    }
  };

  // Filtrar projetos que são sugestões (projeto "Sugestões") — usa SEMPRE a
  // lista ativa, mesmo na tab Arquivados (sugestões não são arquiváveis).
  const sugestoesProject = projects.find(p => p.nome === 'Sugestões');
  const sugestoesCards = cards;

  // Fonte da listagem principal: ativos (default) ou arquivados (tab).
  const projectListForTab: Project[] = archiveTab === 'archived' ? archivedProjects : projects;
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const matchesSearch = (p: Project) =>
    !normalizedSearch || p.nome.toLowerCase().includes(normalizedSearch);

  // A busca textual é aplicada aqui no topo. Os projetos "Sugestões" /
  // "Projetos Descartados" são especiais e ficam fora das tabs.
  //
  // O `!p.is_system` foi ACRESCENTADO ao corte por nome, não o substituiu.
  // Motivo: os dois nomes acima ainda são procurados por nome em vários pontos
  // desta tela (criar sugestão, descartar demanda), então trocar o critério aqui
  // só criaria duas verdades. Para eles o comportamento é idêntico — já estão
  // marcados como sistêmicos desde a migration 0042.
  // O que a flag ACRESCENTA é o projeto "Monitoramento de Feedbacks": ele é
  // sistêmico, não tem nome cravado em lugar nenhum e apareceria na listagem
  // principal como um projeto qualquer. É literalmente o que o comentário de
  // `Project.is_system` no backend diz que a flag existe para fazer.
  const projetosNormais = projectListForTab
    .filter(p => !p.is_system && p.nome !== 'Sugestões' && p.nome !== 'Projetos Descartados')
    .filter(matchesSearch);
  
  // Projetos descartados (projeto especial "Projetos Descartados")
  const projetosDescartadosProject = projects.find(p => p.nome === 'Projetos Descartados');
  const projetosDescartados = projetosDescartadosProject ? [projetosDescartadosProject] : [];
  
  // Categorizar projetos
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  
  const projetosConcluidos = projetosNormais.filter((project) => {
    // Projetos com status "entregue" ou "homologado" são concluídos
    if (project.status === 'entregue' || project.status === 'homologado') {
      return true;
    }
    
    // Projetos que não estão em sprint mas pertenceram a sprints passadas são concluídos
    const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
    if (projectSprint?.fechamento_em) {
      // Sprint encerrada pelo instante de fechamento definido na sprint
      if (Date.now() > new Date(projectSprint.fechamento_em).getTime()) {
        return true;
      }
    }
    
    return false;
  });
  
  // Projetos que não estão concluídos
  const projetosNaoConcluidos = projetosNormais.filter((project) => {
    return !projetosConcluidos.some(p => String(p.id || '') === String(project.id || ''));
  });
  
  const projetosEmPlanejamento = projetosNaoConcluidos.filter((project) => {
    const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
    if (!projectSprint) return true; // Sem sprint = em planejamento
    
    const sprintInicio = new Date(projectSprint.data_inicio);
    sprintInicio.setHours(0, 0, 0, 0);
    
    // Se a sprint ainda não começou, está em planejamento
    return hoje < sprintInicio;
  });
  
  const projetosEmSprintNormais = projetosNaoConcluidos.filter((project) => {
    const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
    if (!projectSprint) return false;

    const sprintInicio = new Date(projectSprint.data_inicio);
    sprintInicio.setHours(0, 0, 0, 0);
    const fechamento = new Date(projectSprint.fechamento_em);
    const agora = new Date();

    return hoje >= sprintInicio && agora <= fechamento;
  });

  /**
   * "Monitoramento de Feedbacks" FIXADO em primeiro, antes dos projetos reais.
   *
   * Ele não entra por `projetosNormais`, e não é esquecimento: aquele filtro
   * corta `is_system` de propósito (Suporte, Sugestões, Projetos Descartados
   * não são trabalho de sprint). O monitoramento é sistêmico pelo mesmo motivo
   * — fica fora de métrica e de ação em massa —, mas, ao contrário dos outros,
   * é um lugar que se VISITA todo dia para copiar link de feedback. Por isso
   * ele volta aqui pela porta da frente, e só ele.
   *
   * Vem de `projects` (a lista completa), NÃO de `projetosNormais`: passar pelo
   * filtro de `is_system` só para desfazê-lo depois seria dar a volta.
   *
   * A busca por texto continua valendo — quem digita no campo de busca espera
   * filtrar tudo, inclusive o item fixado.
   */
  /* O fluxo de feedback NÃO aparece mais aqui. Ele passou a viver na página
     de Relatórios, na aba "Feedbacks" — continua sendo um projeto por dentro,
     mas deixou de se misturar aos projetos de trabalho na listagem. */
  const projetosEmSprint = projetosEmSprintNormais;

  // Configurar IntersectionObserver para cada subseção (após calcular as variáveis)
  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    
    // Observer para Projetos em Sprint
    if (sprintScrollRef.current && projetosEmSprint.length > projetosEmSprintPage * itemsPerPage) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && projetosEmSprint.length > projetosEmSprintPage * itemsPerPage) {
            setProjetosEmSprintPage(prev => prev + 1);
          }
        },
        { threshold: 0.1 }
      );
      observer.observe(sprintScrollRef.current);
      observers.push(observer);
    }
    
    // Observer para Projetos em Planejamento
    if (planejamentoScrollRef.current && projetosEmPlanejamento.length > projetosEmPlanejamentoPage * itemsPerPage) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && projetosEmPlanejamento.length > projetosEmPlanejamentoPage * itemsPerPage) {
            setProjetosEmPlanejamentoPage(prev => prev + 1);
          }
        },
        { threshold: 0.1 }
      );
      observer.observe(planejamentoScrollRef.current);
      observers.push(observer);
    }
    
    // Observer para Projetos Concluídos
    if (concluidosScrollRef.current && projetosConcluidos.length > projetosConcluidosPage * itemsPerPage) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && projetosConcluidos.length > projetosConcluidosPage * itemsPerPage) {
            setProjetosConcluidosPage(prev => prev + 1);
          }
        },
        { threshold: 0.1 }
      );
      observer.observe(concluidosScrollRef.current);
      observers.push(observer);
    }
    
    return () => {
      observers.forEach(observer => observer.disconnect());
    };
  }, [projetosEmSprint.length, projetosEmPlanejamento.length, projetosConcluidos.length, projetosEmSprintPage, projetosEmPlanejamentoPage, projetosConcluidosPage]);

  // ------------------------------------------------------------------
  // Tabs / busca / seleção múltipla — handlers
  // ------------------------------------------------------------------

  const exitSelectionMode = () => {
    setProjectSelectionMode(false);
    setSelectedProjectIds([]);
  };

  const toggleProjectSelected = (id: string) => {
    setSelectedProjectIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  // Contadores das tabs (visíveis nos rótulos "Em desenvolvimento (N) / Arquivados (M)").
  const activeCount = projects.filter(
    (p) => !p.is_system && p.nome !== 'Sugestões' && p.nome !== 'Projetos Descartados',
  ).length;
  const archivedCount = archivedProjects.length;

  /** Helper: mostra alerta resumindo o resultado de uma bulk action quando há
   * discrepância entre solicitado e executado (já arquivados, projetos sistêmicos
   * bloqueados, etc.). Silencioso quando bate tudo. */
  const reportBulkResult = (
    actionDoneLabel: string,
    affected: number,
    requested: number,
    blockedSystem: number,
  ) => {
    const diff = requested - affected;
    if (diff <= 0 && blockedSystem === 0) return; // nada a reportar
    const parts: string[] = [`${affected} de ${requested} projeto(s) ${actionDoneLabel}.`];
    if (blockedSystem > 0) {
      parts.push(
        `${blockedSystem} foi(ram) ignorado(s) por serem projetos internos do sistema.`,
      );
    }
    const remainingDiff = diff - blockedSystem;
    if (remainingDiff > 0) {
      parts.push(`${remainingDiff} não estava(m) elegível(is) para esta ação.`);
    }
    setAlertMessage(parts.join(' '));
    setAlertDialogOpen(true);
  };

  const handleArchiveConfirm = async () => {
    if (selectedProjectIds.length === 0) return;
    setArchiveLoading(true);
    try {
      const result = await projectService.bulkArchive(selectedProjectIds);
      const affected = result.arquivados ?? 0;
      // Update local sem refetch — move dos ativos para arquivados.
      const comTrabalho = result.com_cards_em_aberto ?? [];
      const arquivados = projects
        .filter((p) => selectedProjectIds.includes(String(p.id)) && !comTrabalho.includes(p.nome))
        .map((p) => String(p.id));
      const movedProjects = projects.filter((p) => arquivados.includes(String(p.id)));
      const nowIso = new Date().toISOString();
      const updatedMoved = movedProjects.map((p) => ({
        ...p,
        arquivado: true,
        arquivado_em: nowIso,
        arquivado_por: user?.id ?? null,
        arquivado_por_name: user?.first_name || user?.username || null,
      }));
      setProjects((prev) => prev.filter((p) => !arquivados.includes(String(p.id))));
      setArchivedProjects((prev) => [...updatedMoved, ...prev]);
      setArchiveDialogOpen(false);
      exitSelectionMode();
      if (comTrabalho.length > 0) {
        setAlertMessage(
          `Não dá para arquivar projeto com card em aberto. Ficaram de fora: ${comTrabalho.join(', ')}.`,
        );
        setAlertDialogOpen(true);
      } else {
        reportBulkResult('arquivado(s)', affected, result.requested, result.blocked_system_projects);
      }
    } catch (err: any) {
      setArchiveDialogOpen(false);
      setAlertMessage(
        err?.response?.data?.detail || 'Erro ao arquivar projetos. Tente novamente.',
      );
      setAlertDialogOpen(true);
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleUnarchiveConfirm = async () => {
    if (selectedProjectIds.length === 0) return;
    setArchiveLoading(true);
    try {
      const result = await projectService.bulkUnarchive(selectedProjectIds);
      const affected = result.desarquivados ?? 0;
      // Update local: move dos arquivados de volta pros ativos.
      const movedProjects = archivedProjects.filter((p) =>
        selectedProjectIds.includes(String(p.id)),
      );
      const updatedMoved = movedProjects.map((p) => ({ ...p, arquivado: false }));
      setArchivedProjects((prev) =>
        prev.filter((p) => !selectedProjectIds.includes(String(p.id))),
      );
      setProjects((prev) => [...updatedMoved, ...prev]);
      setUnarchiveDialogOpen(false);
      exitSelectionMode();
      reportBulkResult('desarquivado(s)', affected, result.requested, result.blocked_system_projects);
    } catch (err: any) {
      setUnarchiveDialogOpen(false);
      setAlertMessage(
        err?.response?.data?.detail || 'Erro ao desarquivar projetos. Tente novamente.',
      );
      setAlertDialogOpen(true);
    } finally {
      setArchiveLoading(false);
    }
  };

  const openDeletePreviewDialog = async () => {
    if (selectedProjectIds.length === 0) return;
    setPreviewLoading(true);
    setDeletePreview(null);
    setDeleteDialogOpen(true);
    try {
      const preview = await projectService.bulkDeletePreview(selectedProjectIds);
      setDeletePreview(preview);
    } catch (err: any) {
      setDeleteDialogOpen(false);
      setAlertMessage(
        err?.response?.data?.detail || 'Erro ao calcular impacto da exclusão.',
      );
      setAlertDialogOpen(true);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (selectedProjectIds.length === 0) return;
    setDeleteLoading(true);
    try {
      const result = await projectService.bulkDelete(selectedProjectIds);
      const affected = result.deleted_projects ?? 0;
      // Update local: remove dos dois buckets (delete pode vir de qualquer tab).
      setProjects((prev) => prev.filter((p) => !selectedProjectIds.includes(String(p.id))));
      setArchivedProjects((prev) => prev.filter((p) => !selectedProjectIds.includes(String(p.id))));
      setDeleteDialogOpen(false);
      setDeletePreview(null);
      exitSelectionMode();
      reportBulkResult('excluído(s)', affected, result.requested, result.blocked_system_projects);
    } catch (err: any) {
      setDeleteDialogOpen(false);
      setAlertMessage(
        err?.response?.data?.detail || 'Erro ao excluir projetos. Tente novamente.',
      );
      setAlertDialogOpen(true);
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <TelaComCarregamento carregando={loading} mensagem="Carregando projetos…" className="space-y-[16px]">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-foreground)]">Demandas / Solicitações</h1>
          <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
            Todos os projetos cadastrados no sistema
          </p>
        </div>
        <Button onClick={openCreateDemandChoice} className="min-w-[151px]">
          <Plus className="h-4 w-4 mr-2" />
          Criar Demanda
        </Button>
      </div>

      {/* Painel de Pendências (Demandas vs Solicitações) - visível para todos; ações restritas */}
      <Card className="mb-[24px]">
          <Tabs value={pendingTab} onValueChange={(v) => setPendingTab(v as PendingTab)}>
            {/* Sem título nem subtítulo: os rótulos das abas já dizem o que há
                aqui, e a dupla "Pendências / Demandas a avaliar, solicitações
                de..." repetia em prosa o que a linha de baixo mostra em três
                palavras.

                Abas no visual da página de Prioridades: linha com border-b e a
                ativa marcada por border-b-2 na cor primária. Mantive o
                componente Tabs (Radix) e só re-estilizei List/Trigger — trocar
                por botões soltos custaria o role="tablist" e a navegação por
                seta que o Radix já entrega de graça.
                O `pt` substitui o espaço que o CardHeader dava; o `px` repete o
                padding horizontal do Card para a linha do border-b acompanhar a
                largura do conteúdo. */}
            <div className="px-[24px] pt-[24px]">
              <TabsList className="h-auto w-full justify-end gap-[8px] overflow-x-auto rounded-none border-b border-[var(--color-border)] bg-transparent p-0 text-[var(--color-muted-foreground)]">
                <TabsTrigger value="demandas" className={PENDING_TAB_TRIGGER_CLASS}>
                  Demandas a avaliar ({sugestoesCards.length})
                </TabsTrigger>
                <TabsTrigger value="datas" className={PENDING_TAB_TRIGGER_CLASS}>
                  Solicitações de data ({dateChangeRequests.length})
                </TabsTrigger>
                <TabsTrigger value="reaberturas" className={PENDING_TAB_TRIGGER_CLASS}>
                  Reabertura de cards ({reopenRequests.length})
                </TabsTrigger>
              </TabsList>
            </div>

            <CardContent className="pt-[16px]">
              <TabsContent value="demandas" className="mt-0">
                {sugestoesCards.length === 0 ? (
                  <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                    Não há demandas para serem avaliadas no momento.
                  </p>
                ) : (
                  <div className="space-y-[8px] max-h-[400px] overflow-y-auto pr-2">
                    {sugestoesCards.map((card, iEntrada) => {
                      const isCreator = card.criado_por && String(card.criado_por) === String(user?.id);
                      return (
                        <div
                          key={card.id}
                          className="card-entra flex items-center justify-between gap-3 p-[12px] border border-[var(--color-border)] rounded-[8px] hover:bg-[var(--color-accent)] transition-colors cursor-pointer min-w-0"
                          style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                          onClick={() => openDemandViewDialog(card)}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-[var(--color-foreground)] truncate">{card.nome}</div>
                            {card.descricao && (
                              <div className="text-sm text-[var(--color-muted-foreground)] mt-1 line-clamp-2 overflow-hidden break-words">
                                {card.descricao}
                              </div>
                            )}
                            <div className="flex items-center gap-2 mt-2">
                              <Badge variant="outline">{card.area_display || card.area}</Badge>
                              <Badge variant="outline">{card.tipo_display || card.tipo}</Badge>
                              <Badge variant="outline">{card.prioridade_display || card.prioridade}</Badge>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 ml-4 shrink-0">
                            {isCreator && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditDemandDialog(card);
                                  }}
                                  title="Editar demanda"
                                  className="h-8 w-8 p-0"
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDemandToDiscard(card);
                                    setDemandAction('deletar');
                                    setDiscardDialogOpen(true);
                                  }}
                                  title="Deletar demanda"
                                  className="h-8 w-8 p-0"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                            {/* AS DUAS SAÍDAS DA AVALIAÇÃO, LADO A LADO.
                                Antes existia só "Avaliar", que abre o formulário
                                de sprint e projeto — ou seja, só dava para
                                ACEITAR. Recusar exigia conhecer o caminho
                                escondido de descarte, disponível apenas para o
                                autor da demanda.
                                A ordem e as variantes copiam as abas irmãs
                                ("Solicitações de data" e "Reaberturas"), logo
                                abaixo nesta mesma tela: negar à esquerda em
                                `outline`, ação primária à direita. Três filas de
                                aprovação no mesmo painel têm de se parecer. */}
                            {canEvaluateDemands && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDemandToDiscard(card);
                                    setDemandAction('recusar');
                                    setDiscardDialogOpen(true);
                                  }}
                                >
                                  Recusar
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEvaluationDialog(card);
                                  }}
                                >
                                  Aceitar
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="datas" className="mt-0">
                  {loadingDateChangeRequests ? (
                    <div className="flex items-center justify-center py-8 text-[var(--color-muted-foreground)]">
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      Carregando solicitações...
                    </div>
                  ) : dateChangeRequests.length === 0 ? (
                    <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                      Não há solicitações pendentes no momento.
                    </p>
                  ) : (
                    <div className="space-y-[8px] max-h-[400px] overflow-y-auto pr-2">
                      {dateChangeRequests.map((req, iEntrada) => (
                        <div
                          key={req.id}
                          className="card-entra flex items-center justify-between gap-3 p-[12px] border border-[var(--color-border)] rounded-[8px] hover:bg-[var(--color-accent)] transition-colors min-w-0"
                          style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-[var(--color-foreground)] truncate">
                              {req.card_detail?.nome || `Card #${req.card}`}
                            </div>
                            <div className="text-sm text-[var(--color-muted-foreground)] mt-1">
                              Solicitante: {req.requested_by_name || req.requested_by}
                            </div>
                            <div className="text-sm text-[var(--color-muted-foreground)] mt-1 flex items-center gap-2">
                              <span>
                                Data atual: {formatDate(req.card_detail?.data_fim || '')}
                              </span>
                              <ArrowRight className="h-4 w-4 text-[var(--color-muted-foreground)]" />
                              <span className="whitespace-nowrap">
                                Nova data/hora: {formatDateTime(req.requested_date)}
                              </span>
                            </div>
                            {req.reason && (
                              <div className="text-sm text-[var(--color-muted-foreground)] mt-1 line-clamp-2">
                                Motivo: {req.reason}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canEvaluateDateRequests ? (
                              <>
                                <Button variant="outline" onClick={() => handleRejectDateChange(req.id)}>
                                  Recusar
                                </Button>
                                <Button onClick={() => handleApproveDateChange(req.id)}>Aprovar</Button>
                              </>
                            ) : (
                              <Badge variant="secondary">Somente avaliadores</Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>

              <TabsContent value="reaberturas" className="mt-0">
                {loadingReopenRequests ? (
                  <div className="flex items-center justify-center py-8 text-[var(--color-muted-foreground)]">
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Carregando solicitações...
                  </div>
                ) : reopenRequests.length === 0 ? (
                  <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                    Não há solicitações de reabertura pendentes no momento.
                  </p>
                ) : (
                  <div className="space-y-[8px] max-h-[400px] overflow-y-auto pr-2">
                    {reopenRequests.map((req, iEntrada) => {
                      // Quem avalia precisa saber que o card ESTÁ fechado e
                      // desde quando: é o fato que justifica (ou não) reabrir.
                      const etapaFechada =
                        req.card_detail?.status_display || req.card_detail?.status || 'Fechado';
                      const fechadoEm = req.card_detail?.finalizado_em || null;
                      return (
                        <div
                          key={req.id}
                          className="card-entra flex items-center justify-between gap-3 p-[12px] border border-[var(--color-border)] rounded-[8px] hover:bg-[var(--color-accent)] transition-colors min-w-0"
                          style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-[var(--color-foreground)] truncate">
                              {req.card_detail?.nome || `Card #${req.card}`}
                            </div>
                            <div className="text-sm text-[var(--color-muted-foreground)] mt-1">
                              Solicitante: {req.requested_by_name || req.requested_by}
                              {req.card_detail?.projeto_detail?.nome
                                ? ` · Projeto: ${req.card_detail.projeto_detail.nome}`
                                : ''}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-2">
                              <Badge variant="outline">{etapaFechada}</Badge>
                              <span className="text-sm text-[var(--color-muted-foreground)]">
                                {fechadoEm
                                  ? `Fechado em ${formatDateTime(fechadoEm)}`
                                  : 'Data de fechamento não registrada'}
                              </span>
                            </div>
                            <div className="text-sm text-[var(--color-muted-foreground)] mt-1 flex items-center gap-2">
                              <RotateCcw className="h-4 w-4 shrink-0" />
                              <span className="whitespace-nowrap">
                                Volta para “A Desenvolver” com entrega em {formatDateTime(req.nova_data_entrega)}
                              </span>
                            </div>
                            {req.reason && (
                              <div className="text-sm text-[var(--color-muted-foreground)] mt-1 line-clamp-2">
                                Motivo: {req.reason}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {canEvaluateReopenRequests ? (
                              <>
                                <Button variant="outline" onClick={() => handleRejectReopen(req.id)}>
                                  Recusar
                                </Button>
                                <Button onClick={() => handleApproveReopen(req.id)}>Aprovar</Button>
                              </>
                            ) : (
                              <Badge variant="secondary">Somente avaliadores</Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            </CardContent>
          </Tabs>
        </Card>


      {/* Lista de Projetos */}
      <div className="space-y-[24px]">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-[var(--color-foreground)]">Projetos Criados</h1>
          <Button onClick={openCreateProjectDialog} className="min-w-[151px]">
            <Plus className="h-4 w-4 mr-2" />
            Criar Projeto
          </Button>
        </div>

        {/* Tabs (Em desenvolvimento / Arquivados) + busca + botão Selecionar */}
        <div className="flex flex-col gap-[12px] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-[8px] border-b border-[var(--color-border)]">
            <Button
              variant="ghost"
              onClick={() => {
                setArchiveTab('active');
                exitSelectionMode();
              }}
              className={cn(
                'rounded-none border-b-2 border-transparent px-[16px] py-[8px] h-auto',
                archiveTab === 'active'
                  ? 'border-[var(--color-primary)] text-[var(--color-primary)] font-semibold'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]',
              )}
            >
              Em desenvolvimento ({activeCount})
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setArchiveTab('archived');
                exitSelectionMode();
              }}
              className={cn(
                'rounded-none border-b-2 border-transparent px-[16px] py-[8px] h-auto',
                archiveTab === 'archived'
                  ? 'border-[var(--color-primary)] text-[var(--color-primary)] font-semibold'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]',
              )}
            >
              Arquivados ({archivedCount})
            </Button>
          </div>

          <div className="flex flex-col items-stretch gap-[8px] sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-[260px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted-foreground)]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar projeto..."
                className="pl-9"
              />
            </div>
            {canManageProjects && (
              <Button
                type="button"
                variant={projectSelectionMode ? 'default' : 'outline'}
                onClick={() => {
                  if (projectSelectionMode) exitSelectionMode();
                  else setProjectSelectionMode(true);
                }}
              >
                <CheckSquare className="h-4 w-4 mr-2" />
                {projectSelectionMode ? 'Sair da seleção' : 'Selecionar projetos'}
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-[24px]">
          {/* Tab Arquivados: lista plana ordenada por arquivado_em desc.
              Para essa tab, escondemos a categorização em sprint/planejamento/
              concluídos (não faz sentido pra projetos fora de operação). */}
          {archiveTab === 'archived' && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {projetosNormais.length} {projetosNormais.length === 1 ? 'Projeto Arquivado' : 'Projetos Arquivados'}
                </CardTitle>
                <CardDescription>
                  Projetos retirados de circulação. Cards e métricas dos arquivados
                  não aparecem em telas operacionais (Kanban, Prioridades, Dashboard).
                </CardDescription>
              </CardHeader>
              <CardContent>
                {projetosNormais.length === 0 ? (
                  <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                    Nenhum projeto arquivado{searchQuery ? ' corresponde à busca' : ''}.
                  </p>
                ) : (
                  <div className="grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
                    {projetosNormais.map((project, iEntrada) => {
                      const totalCards = project.cards_count ?? 0;
                      const cardsEntregues = project.cards_entregues_count ?? 0;
                      return (
                        <Card
                          key={project.id}
                          style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                          className={cn(
                            'card-entra cursor-pointer hover:shadow-md transition-shadow',
                            projectSelectionMode && selectedProjectIds.includes(String(project.id)) &&
                              'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)]',
                          )}
                          onClick={() => {
                            if (projectSelectionMode) {
                              toggleProjectSelected(String(project.id));
                            } else {
                              navigate(ROUTES.projeto(String(project.id)));
                            }
                          }}
                        >
                          <CardHeader>
                            <div className="flex items-start justify-between">
                              <CardTitle className="text-lg">{project.nome}</CardTitle>
                              <Badge variant="secondary" className="shrink-0">
                                <Archive className="h-3 w-3 mr-1" />
                                Arquivado
                              </Badge>
                            </div>
                            {project.descricao && (
                              <CardDescription className="mt-2">{project.descricao}</CardDescription>
                            )}
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-2 text-sm text-[var(--color-muted-foreground)]">
                              {project.arquivado_em && (
                                <div className="flex items-center gap-2">
                                  <Archive className="h-4 w-4" />
                                  <span>
                                    Arquivado em {formatDate(project.arquivado_em)}
                                    {project.arquivado_por_name && ` por ${project.arquivado_por_name}`}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                <FolderKanban className="h-4 w-4" />
                                <span>{totalCards} cards total</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="h-4 w-4 text-green-500" />
                                <span>{cardsEntregues} entregues</span>
                              </div>
                              {project.gerente_name && (
                                <div className="flex items-center gap-2">
                                  <UserIcon className="h-4 w-4" />
                                  <span>Gerente: {project.gerente_name}</span>
                                </div>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* As 3 seções categorizadas (em sprint / em planejamento / concluídos)
              + Projetos Descartados ficam ESCONDIDAS quando estamos na tab Arquivados. */}
          {archiveTab === 'active' && (<>
          {/* Projetos em Sprint */}
          <Card>
          <CardHeader>
            <CardTitle>{projetosEmSprint.length} {projetosEmSprint.length === 1 ? 'Projeto em Sprint' : 'Projetos em Sprint'}</CardTitle>
            <CardDescription>
              Projetos atualmente em execução em sprints ativas
            </CardDescription>
          </CardHeader>
          <CardContent>
            {projetosEmSprint.length === 0 ? (
              <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                Nenhum projeto em sprint ativa no momento.
              </p>
            ) : (
              <>
                <div className="grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
                  {projetosEmSprint.slice(0, projetosEmSprintPage * itemsPerPage).map((project) => {
                  const totalCards = project.cards_count ?? 0;
                  const cardsEntregues = project.cards_entregues_count ?? 0;
                  const cardsEmDesenvolvimento = project.cards_em_desenvolvimento_count ?? 0;
                  const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
                  const ehMonitoramento = isProjetoMonitoramento(project);

                  return (
                    <Card
                      key={project.id}
                      className={cn(
                        'cursor-pointer hover:shadow-md transition-shadow',
                        projectSelectionMode && selectedProjectIds.includes(String(project.id)) &&
                          'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)]',
                        // Projeto SISTÊMICO: degradê do sistema bem apagado, para
                        // o card ficar levemente diferente sem virar banner. A
                        // posição sozinha não bastaria — o primeiro item de uma
                        // lista longa não parece fixo, parece o mais recente.
                        project.is_system && 'bg-projeto-sistema border-[var(--color-primary)]/30',
                      )}
                      onClick={() => {
                        // O fluxo fixado não participa de seleção em massa:
                        // arquivar/excluir em lote não pode alcançar um projeto
                        // sistêmico. Clicar sempre abre.
                        if (projectSelectionMode && !ehMonitoramento) {
                          toggleProjectSelected(String(project.id));
                        } else {
                          navigate(ROUTES.projeto(String(project.id)));
                        }
                      }}
                    >
                      <CardHeader>
                        <div className="flex items-start justify-between">
                          <CardTitle className="text-lg">{project.nome}</CardTitle>
                          {ehMonitoramento ? (
                            <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                              Sistema
                            </Badge>
                          ) : (
                            <Badge className={getStatusColor(project.status)}>
                              <div className="flex items-center gap-1">
                                {getStatusIcon(project.status)}
                                <span>{project.status_display || project.status}</span>
                              </div>
                            </Badge>
                          )}
                        </div>
                        {ehMonitoramento ? (
                          <CardDescription className="mt-2">
                            Os formulários de feedback dos projetos entregues chegam aqui sozinhos —
                            é onde se copia o link para enviar.
                          </CardDescription>
                        ) : project.descricao ? (
                          <CardDescription className="mt-2">{project.descricao}</CardDescription>
                        ) : null}
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2 text-sm text-[var(--color-muted-foreground)]">
                          {/* Sem linha de sprint no fixado: ele não pertence a
                              nenhuma sprint de trabalho, e mostrar a sistêmica
                              seria expor encanamento. */}
                          {projectSprint && !ehMonitoramento && (
                            <div className="flex items-center gap-2">
                              <Calendar className="h-4 w-4" />
                              <span>Em Sprint: {projectSprint.nome}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <FolderKanban className="h-4 w-4" />
                            <span>{totalCards} cards total</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                            <span>{cardsEntregues} entregues</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-blue-500" />
                            <span>{cardsEmDesenvolvimento} em desenvolvimento</span>
                          </div>
                          {project.gerente_name && (
                            <div className="flex items-center gap-2">
                              <UserIcon className="h-4 w-4" />
                              <span>Gerente: {project.gerente_name}</span>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                    );
                  })}
                  </div>
                  {projetosEmSprint.length > projetosEmSprintPage * itemsPerPage && (
                    <div 
                      ref={sprintScrollRef}
                      className="mt-[16px] text-center"
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)] mx-auto" />
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Projetos em Planejamento */}
          <Card>
            <CardHeader>
              <CardTitle>{projetosEmPlanejamento.length} {projetosEmPlanejamento.length === 1 ? 'Projeto em Planejamento' : 'Projetos em Planejamento'}</CardTitle>
              <CardDescription>
                Projetos aguardando início de desenvolvimento
              </CardDescription>
            </CardHeader>
            <CardContent>
              {projetosEmPlanejamento.length === 0 ? (
                <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                  Nenhum projeto em planejamento no momento.
                </p>
              ) : (
                <>
                  <div className="grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
                    {projetosEmPlanejamento.slice(0, projetosEmPlanejamentoPage * itemsPerPage).map((project) => {
                  const totalCards = project.cards_count ?? 0;
                  const cardsEntregues = project.cards_entregues_count ?? 0;
                  const cardsEmDesenvolvimento = project.cards_em_desenvolvimento_count ?? 0;
                  const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
                  
                  return (
                    <Card
                      key={project.id}
                      className={cn(
                        'cursor-pointer hover:shadow-md transition-shadow',
                        projectSelectionMode && selectedProjectIds.includes(String(project.id)) &&
                          'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)]',
                      )}
                      onClick={() => {
                        if (projectSelectionMode) {
                          toggleProjectSelected(String(project.id));
                        } else {
                          navigate(ROUTES.projeto(String(project.id)));
                        }
                      }}
                    >
                      <CardHeader>
                        <div className="flex items-start justify-between">
                          <CardTitle className="text-lg">{project.nome}</CardTitle>
                          <Badge className={getStatusColor(project.status)}>
                            <div className="flex items-center gap-1">
                              {getStatusIcon(project.status)}
                              <span>{project.status_display || project.status}</span>
                            </div>
                          </Badge>
                        </div>
                        {project.descricao && (
                          <CardDescription className="mt-2">{project.descricao}</CardDescription>
                        )}
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2 text-sm text-[var(--color-muted-foreground)]">
                          {projectSprint && (
                            <div className="flex items-center gap-2">
                              <Calendar className="h-4 w-4" />
                              <span>Sprint: {projectSprint.nome}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <FolderKanban className="h-4 w-4" />
                            <span>{totalCards} cards total</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                            <span>{cardsEntregues} entregues</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-blue-500" />
                            <span>{cardsEmDesenvolvimento} em desenvolvimento</span>
                          </div>
                          {project.gerente_name && (
                            <div className="flex items-center gap-2">
                              <UserIcon className="h-4 w-4" />
                              <span>Gerente: {project.gerente_name}</span>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                    );
                  })}
                  </div>
                  {projetosEmPlanejamento.length > projetosEmPlanejamentoPage * itemsPerPage && (
                    <div 
                      ref={planejamentoScrollRef}
                      className="mt-[16px] text-center"
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)] mx-auto" />
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Projetos Concluídos */}
          <Card>
            <CardHeader>
              <CardTitle>{projetosConcluidos.length} {projetosConcluidos.length === 1 ? 'Projeto Concluído' : 'Projetos Concluídos'}</CardTitle>
              <CardDescription>
                Projetos finalizados e entregues
              </CardDescription>
            </CardHeader>
            <CardContent>
              {projetosConcluidos.length === 0 ? (
                <p className="text-center py-[32px] text-[var(--color-muted-foreground)]">
                  Nenhum projeto concluído no momento.
                </p>
              ) : (
                <>
                  <div className="grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
                    {projetosConcluidos.slice(0, projetosConcluidosPage * itemsPerPage).map((project) => {
                  const totalCards = project.cards_count ?? 0;
                  const cardsEntregues = project.cards_entregues_count ?? 0;
                  const cardsEmDesenvolvimento = project.cards_em_desenvolvimento_count ?? 0;
                  const projectSprint = sprints.find(s => String(s.id || '') === String(project.sprint || ''));
                  
                  return (
                    <Card
                      key={project.id}
                      className={cn(
                        'cursor-pointer hover:shadow-md transition-shadow',
                        projectSelectionMode && selectedProjectIds.includes(String(project.id)) &&
                          'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)]',
                      )}
                      onClick={() => {
                        if (projectSelectionMode) {
                          toggleProjectSelected(String(project.id));
                        } else {
                          navigate(ROUTES.projeto(String(project.id)));
                        }
                      }}
                    >
                      <CardHeader>
                        <div className="flex items-start justify-between">
                          <CardTitle className="text-lg">{project.nome}</CardTitle>
                          <Badge className={getStatusColor(project.status)}>
                            <div className="flex items-center gap-1">
                              {getStatusIcon(project.status)}
                              <span>{project.status_display || project.status}</span>
                            </div>
                          </Badge>
                        </div>
                        {project.descricao && (
                          <CardDescription className="mt-2">{project.descricao}</CardDescription>
                        )}
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2 text-sm text-[var(--color-muted-foreground)]">
                          {projectSprint && (
                            <div className="flex items-center gap-2">
                              <Calendar className="h-4 w-4" />
                              <span>Sprint: {projectSprint.nome}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <FolderKanban className="h-4 w-4" />
                            <span>{totalCards} cards total</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-green-500" />
                            <span>{cardsEntregues} entregues</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-blue-500" />
                            <span>{cardsEmDesenvolvimento} em desenvolvimento</span>
                          </div>
                          {project.gerente_name && (
                            <div className="flex items-center gap-2">
                              <UserIcon className="h-4 w-4" />
                              <span>Gerente: {project.gerente_name}</span>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                    );
                  })}
                  </div>
                  {projetosConcluidos.length > projetosConcluidosPage * itemsPerPage && (
                    <div 
                      ref={concluidosScrollRef}
                      className="mt-[16px] text-center"
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)] mx-auto" />
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Projetos Descartados */}
          {projetosDescartados.length > 0 && (
            <div>
              <h3 className="text-lg font-medium text-[var(--color-foreground)] mb-4">
                {projetosDescartados.length} Projetos Descartados
              </h3>
              <div className="grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
                {projetosDescartados.map((project) => {
                const totalCards = project.cards_count ?? 0;
                const cardsEntregues = project.cards_entregues_count ?? 0;
                const cardsEmDesenvolvimento = project.cards_em_desenvolvimento_count ?? 0;
                
                return (
                  <Card
                    key={project.id}
                    className={cn(
                      'cursor-pointer hover:shadow-md transition-shadow',
                      // "Projetos Descartados" é sistêmico: mesmo fundo dos demais.
                      project.is_system && 'bg-projeto-sistema',
                    )}
                    onClick={() => navigate(ROUTES.projeto(String(project.id)))}
                  >
                    <CardHeader>
                      <div className="flex items-start justify-between">
                        <CardTitle className="text-lg">{project.nome}</CardTitle>
                        <Badge className="bg-red-100 text-red-800">
                          <div className="flex items-center gap-1">
                            <XCircle className="h-4 w-4" />
                            <span>Descartado</span>
                          </div>
                        </Badge>
                      </div>
                      {project.descricao && (
                        <CardDescription className="mt-2">{project.descricao}</CardDescription>
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2 text-sm text-[var(--color-muted-foreground)]">
                        <div className="flex items-center gap-2">
                          <FolderKanban className="h-4 w-4" />
                          <span>{totalCards} demandas descartadas</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-green-500" />
                          <span>{cardsEntregues} entregues</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-blue-500" />
                          <span>{cardsEmDesenvolvimento} em desenvolvimento</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
                })}
              </div>
            </div>
          )}
          </>)}{/* fecha o `{archiveTab === 'active' && (<>` */}
        </div>
      </div>


      {/* Dialog de Visualização de Demanda */}
      <Dialog open={demandViewDialogOpen} onOpenChange={setDemandViewDialogOpen}>
        <DialogContent className="max-w-[700px]">
          <DialogHeader>
            <DialogTitle>Detalhes da Demanda</DialogTitle>
            <DialogDescription>
              Informações completas da demanda
            </DialogDescription>
          </DialogHeader>

          {selectedDemand && (
            <div className="space-y-[16px] mt-[16px]">
              {/* Informações do Criador */}
              <div className="flex items-center gap-4 p-[16px] border border-[var(--color-border)] rounded-[8px] bg-[var(--color-muted)]/30">
                <Avatar className="h-[48px] w-[48px]">
                  {selectedDemand.criado_por_profile_picture_url ? (
                    <AvatarImage src={selectedDemand.criado_por_profile_picture_url} alt={selectedDemand.criado_por_name || ''} />
                  ) : null}
                  <AvatarFallback>
                    {selectedDemand.criado_por_name
                      ? selectedDemand.criado_por_name.substring(0, 2).toUpperCase()
                      : 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1">
                  <div className="font-medium text-[var(--color-foreground)]">
                    {selectedDemand.criado_por_name || 'Usuário desconhecido'}
                  </div>
                  {selectedDemand.created_at && (
                    <div className="text-xs text-[var(--color-muted-foreground)] mt-1">
                      Criado em: {new Date(selectedDemand.created_at).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Informações da Demanda */}
              <div className="space-y-[16px]">
                <div className="space-y-[8px]">
                  <Label>Nome da Demanda</Label>
                  <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px]">
                    {selectedDemand.nome}
                  </div>
                </div>

                <div className="space-y-[8px]">
                  <Label>Descrição / Instruções</Label>
                  <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px] min-h-[100px] whitespace-pre-wrap">
                    {selectedDemand.descricao || 'Sem descrição'}
                  </div>
                </div>

                {selectedDemand.script_url && (
                  <div className="space-y-[8px]">
                    <Label>Link do Script</Label>
                    <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px]">
                      <a 
                        href={normalizeExternalUrl(selectedDemand.script_url)} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-[var(--color-primary)] hover:underline"
                      >
                        {selectedDemand.script_url}
                      </a>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-[16px]">
                  <div className="space-y-[8px]">
                    <Label>Área</Label>
                    <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px] min-h-[48px] flex items-center">
                      {selectedDemand.area_display || selectedDemand.area}
                    </div>
                  </div>

                  <div className="space-y-[8px]">
                    <Label>Tipo</Label>
                    <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px] min-h-[48px] flex items-center">
                      {selectedDemand.tipo_display || selectedDemand.tipo}
                    </div>
                  </div>

                  <div className="space-y-[8px]">
                    <Label>Prioridade</Label>
                    <div className="p-[12px] bg-[var(--color-background)] border border-[var(--color-border)] rounded-[8px] min-h-[48px] flex items-center">
                      {selectedDemand.prioridade_display || selectedDemand.prioridade}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <div className="flex items-center justify-between w-full">
              <div className="flex gap-2">
                {/* FECHAR FICA DE ESTE LADO, longe de "Aceitar" e "Recusar".
                    Encostado neles, era o terceiro botão de uma fileira em que
                    os outros dois DECIDEM o destino da demanda — e sair da
                    leitura não é uma terceira decisão. Separado, o par de
                    decisões fica sozinho no canto de ação. */}
                <Button type="button" variant="outline" onClick={() => setDemandViewDialogOpen(false)}>
                  Fechar
                </Button>
                {/* Botões de editar/deletar apenas para o criador */}
                {selectedDemand && selectedDemand.criado_por && String(selectedDemand.criado_por) === String(user?.id) && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        if (selectedDemand) {
                          openEditDemandDialog(selectedDemand);
                        }
                      }}
                    >
                      <Pencil className="h-4 w-4 mr-2" />
                      Editar
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => {
                        setDemandToDiscard(selectedDemand);
                        setDemandAction('deletar');
                        setDiscardDialogOpen(true);
                        setDemandViewDialogOpen(false);
                      }}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Deletar
                    </Button>
                  </>
                )}
              </div>
              <div className="flex gap-2">
                {/* As mesmas duas saídas da lista, para quem abriu a demanda
                    para ler antes de decidir — que é justamente quando a decisão
                    acontece. Ter "Aceitar" aqui e só "Recusar" na lista (ou o
                    contrário) obrigaria a fechar o diálogo para negar. */}
                {selectedDemand && canEvaluateDemands && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setDemandToDiscard(selectedDemand);
                        setDemandAction('recusar');
                        setDiscardDialogOpen(true);
                        setDemandViewDialogOpen(false);
                      }}
                    >
                      Recusar
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        setDemandViewDialogOpen(false);
                        openEvaluationDialog(selectedDemand);
                      }}
                    >
                      Aceitar
                    </Button>
                  </>
                )}
              </div>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de Edição de Demanda */}
      <Dialog open={editDemandDialogOpen} onOpenChange={setEditDemandDialogOpen}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Editar Demanda</DialogTitle>
            <DialogDescription>
              Atualize as informações da demanda
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditDemandSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="edit-demand-nome">Nome do Projeto *</Label>
              <Input
                id="edit-demand-nome"
                placeholder="Ex: Certidões PE"
                value={editDemandFormData.nome}
                onChange={(e) => setEditDemandFormData({ ...editDemandFormData, nome: e.target.value })}
                required
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="edit-demand-descricao">Descrição / Instruções</Label>
              <Textarea
                id="edit-demand-descricao"
                placeholder="Descreva o projeto, requisitos, objetivos, etc..."
                value={editDemandFormData.descricao}
                onChange={(e) => setEditDemandFormData({ ...editDemandFormData, descricao: e.target.value })}
                rows={4}
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="edit-demand-script_url">Link do Script</Label>
              <Input
                id="edit-demand-script_url"
                type="url"
                placeholder="https://exemplo.com/script..."
                value={editDemandFormData.script_url}
                onChange={(e) => setEditDemandFormData({ ...editDemandFormData, script_url: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-[16px]">
              <div className="space-y-[8px]">
                <Label htmlFor="edit-demand-area">Área *</Label>
                <select
                  id="edit-demand-area"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2"
                  value={editDemandFormData.area}
                  onChange={(e) => setEditDemandFormData({ ...editDemandFormData, area: e.target.value })}
                  required
                >
                  {CARD_AREAS.map((area) => (
                    <option key={area.value} value={area.value}>{area.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-[8px]">
                <Label htmlFor="edit-demand-tipo">Tipo *</Label>
                <select
                  id="edit-demand-tipo"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2"
                  value={editDemandFormData.tipo}
                  onChange={(e) => setEditDemandFormData({ ...editDemandFormData, tipo: e.target.value })}
                  required
                >
                  {CARD_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{type.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="edit-demand-prioridade">Prioridade *</Label>
              <select
                id="edit-demand-prioridade"
                className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm ring-offset-[var(--color-background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2"
                value={editDemandFormData.prioridade}
                onChange={(e) => setEditDemandFormData({ ...editDemandFormData, prioridade: e.target.value })}
                required
              >
                {CARD_PRIORITIES.map((priority) => (
                  <option key={priority.value} value={priority.value}>{priority.label}</option>
                ))}
              </select>
            </div>

            {editDemandFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {editDemandFormError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditDemandDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={editDemandFormLoading}>
                {editDemandFormLoading ? 'Salvando...' : 'Salvar Alterações'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog de Sugestão */}
      <Dialog open={suggestionDialogOpen} onOpenChange={setSuggestionDialogOpen}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Nova Sugestão de Projeto</DialogTitle>
            <DialogDescription>
              Crie uma sugestão de novo projeto. Ela será avaliada e poderá ser atribuída a uma sprint.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSuggestionSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="suggestion-nome">Nome do Projeto *</Label>
              <Input
                id="suggestion-nome"
                placeholder="Ex: Certidões PE"
                value={suggestionFormData.nome}
                onChange={(e) => setSuggestionFormData({ ...suggestionFormData, nome: e.target.value })}
                required
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="suggestion-descricao">Descrição / Instruções</Label>
              <Textarea
                id="suggestion-descricao"
                placeholder="Descreva o projeto, requisitos, objetivos, etc..."
                value={suggestionFormData.descricao}
                onChange={(e) => setSuggestionFormData({ ...suggestionFormData, descricao: e.target.value })}
                rows={4}
              />
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="suggestion-script_url">Link do Script</Label>
              <Input
                id="suggestion-script_url"
                type="url"
                placeholder="https://exemplo.com/script..."
                value={suggestionFormData.script_url}
                onChange={(e) => setSuggestionFormData({ ...suggestionFormData, script_url: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-[16px]">
              <div className="space-y-[8px]">
                <Label htmlFor="suggestion-area">Área *</Label>
                <select
                  id="suggestion-area"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                  value={suggestionFormData.area}
                  onChange={(e) => setSuggestionFormData({ ...suggestionFormData, area: e.target.value })}
                  required
                >
                  {CARD_AREAS.map((area) => (
                    <option key={area.value} value={area.value}>{area.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-[8px]">
                <Label htmlFor="suggestion-tipo">Tipo *</Label>
                <select
                  id="suggestion-tipo"
                  className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                  value={suggestionFormData.tipo}
                  onChange={(e) => setSuggestionFormData({ ...suggestionFormData, tipo: e.target.value })}
                  required
                >
                  {CARD_TYPES.map((tipo) => (
                    <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="suggestion-prioridade">Prioridade *</Label>
              <select
                id="suggestion-prioridade"
                className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                value={suggestionFormData.prioridade}
                onChange={(e) => setSuggestionFormData({ ...suggestionFormData, prioridade: e.target.value })}
                required
              >
                {CARD_PRIORITIES.map((prioridade) => (
                  <option key={prioridade.value} value={prioridade.value}>{prioridade.label}</option>
                ))}
              </select>
            </div>

            {suggestionFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {suggestionFormError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSuggestionDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={suggestionFormLoading}>
                {suggestionFormLoading ? 'Criando...' : 'Criar Demanda'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de escolha: criar demanda vs solicitar data */}
      {/* AS TRÊS PORTAS DE ENTRADA DO PAINEL, explicadas.
          Antes eram três botões de 112px de altura com um rótulo centralizado e
          nada mais — e o primeiro vinha em `primary` enquanto os outros dois
          eram `outline`, o que lia como "esta já está escolhida" num diálogo em
          que nada está escolhido ainda. Pior: os rótulos não diziam o que cada
          caminho FAZ. "Solicitar ajuste de data" e "Solicitar reabertura" são
          pedidos que vão para uma fila de aprovação, e isso não aparecia em
          lugar nenhum; quem clicava descobria depois.
          Agora são linhas de mesmo peso visual, com ícone, nome e uma frase
          dizendo o que acontece em seguida. O formato é o mesmo das listas do
          painel logo acima (borda, canto de 8px, realce no hover), para o
          diálogo não parecer de outro sistema. */}
      <Dialog open={createDemandChoiceOpen} onOpenChange={setCreateDemandChoiceOpen}>
        <DialogContent className="max-w-[560px]">
          <DialogHeader>
            <DialogTitle>O que você quer criar?</DialogTitle>
            <DialogDescription>
              As três opções abrem um pedido que passa por avaliação antes de virar trabalho.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-[8px] flex flex-col gap-[8px]">
            {OPCOES_DE_CRIACAO.map(({ chave, Icone, titulo, descricao }, i) => (
              <button
                key={chave}
                type="button"
                onClick={() => {
                  setCreateDemandChoiceOpen(false);
                  if (chave === 'demanda') openSuggestionDialog();
                  else if (chave === 'data') setDateChangeRequestModalOpen(true);
                  else setReopenPickerOpen(true);
                }}
                // `card-entra` com atraso crescente: as três opções entram em
                // cascata, do mesmo jeito que as listas do painel — é a mesma
                // animação, não uma segunda inventada para este diálogo.
                className="card-entra group flex w-full items-center gap-[14px] rounded-[8px] border border-[var(--color-border)] p-[14px] text-left transition-colors hover:bg-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
                style={{ animationDelay: `${60 + i * 45}ms` }}
              >
                <span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
                  <Icone className="h-[20px] w-[20px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-[var(--color-foreground)]">{titulo}</span>
                  <span className="mt-[2px] block text-sm text-[var(--color-muted-foreground)]">
                    {descricao}
                  </span>
                </span>
                <ChevronRight className="h-[16px] w-[16px] shrink-0 text-[var(--color-muted-foreground)] transition-transform group-hover:translate-x-[2px]" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <RequestDueDateChangeModal
        open={dateChangeRequestModalOpen}
        onOpenChange={setDateChangeRequestModalOpen}
        // `silent` pela MESMA razão do irmão de reabertura logo abaixo: o
        // render tem early-return em `if (loading)`, então uma recarga não
        // silenciosa faria o painel inteiro sumir e voltar por causa do próprio
        // clique de quem acabou de criar a solicitação. A recarga completa que
        // chega pelo evento de tempo real já é silenciosa — deixar esta ruidosa
        // fazia a MESMA ação piscar ou não dependendo da porta de entrada.
        onCreated={() => loadData({ silent: true })}
      />

      <SelectCardToReopenDialog
        open={reopenPickerOpen}
        onOpenChange={setReopenPickerOpen}
        onSelect={(card) => {
          // Um diálogo por vez: o seletor sai e o formulário entra já com o
          // card escolhido, então ele também não busca nada.
          setReopenPickerOpen(false);
          setReopenCard(card);
        }}
      />

      <RequestCardReopenModal
        open={!!reopenCard}
        onOpenChange={(aberto) => {
          if (!aberto) setReopenCard(null);
        }}
        card={reopenCard}
        onCreated={() => {
          // Resposta imediata ao próprio clique: 1 requisição em vez das ~7 de
          // `loadData`, e sem piscar. A recarga completa vem pelo evento de
          // tempo real (que o autor também recebe), já coalescida pelo debounce
          // — é assim que o eco fica barato, em vez de filtrado por autor no
          // payload (o grupo é `user_{id}` e filtrar calaria as OUTRAS abas
          // desta mesma pessoa, que são o caso de uso do pedido).
          setPendingTab('reaberturas');
          void recarregarReaberturas();
        }}
      />

      {/* Dialog de Avaliação */}
      <Dialog open={evaluationDialogOpen} onOpenChange={setEvaluationDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Avaliar Sugestão</DialogTitle>
            <DialogDescription>
              Atribua esta sugestão a uma sprint e projeto para iniciar o desenvolvimento.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEvaluationSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="evaluation-sprint">Sprint *</Label>
              <select
                id="evaluation-sprint"
                className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                value={evaluationFormData.sprint}
                onChange={(e) => {
                  setEvaluationFormData({ ...evaluationFormData, sprint: e.target.value, projeto: '' });
                }}
                required
              >
                <option value="">Selecione uma sprint</option>
                {sprints.map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.nome} ({formatDate(sprint.data_inicio)} - {formatDate(sprintFimDiaParaCalendario(sprint))})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-[8px]">
              <Label htmlFor="evaluation-projeto">Projeto *</Label>
              <select
                id="evaluation-projeto"
                className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                value={evaluationFormData.projeto}
                onChange={(e) => setEvaluationFormData({ ...evaluationFormData, projeto: e.target.value })}
                required
                disabled={!evaluationFormData.sprint}
              >
                <option value="">Selecione um projeto</option>
                {evaluationFormData.sprint &&
                  projects
                    .filter((p) => String(p.sprint || '') === String(evaluationFormData.sprint || ''))
                    // Nenhum projeto sistêmico é destino de avaliação — inclusive
                    // o de Monitoramento, cujos cards são gerados pelo backend.
                    .filter((p) => !p.is_system && p.nome !== 'Sugestões')
                    .map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.nome}
                      </option>
                    ))}
              </select>
            </div>

            {evaluationFormError && (
              <div className="p-[8px] text-sm text-[var(--color-destructive)] bg-red-50 border border-red-200 rounded-[8px]">
                {evaluationFormError}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEvaluationDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={evaluationFormLoading}>
                {evaluationFormLoading ? 'Atribuindo...' : 'Atribuir e Iniciar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog de Criação/Edição de Projeto */}
      <Dialog open={projectDialogOpen} onOpenChange={setProjectDialogOpen}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle>
              {editingProject ? 'Editar Projeto' : 'Criar Projeto'}
            </DialogTitle>
            <DialogDescription>
              {editingProject 
                ? 'Atualize as informações do projeto.'
                : 'Crie um novo projeto e atribua-o a uma sprint.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleProjectSubmit} className="space-y-[16px] mt-[16px]">
            <div className="space-y-[8px]">
              <Label htmlFor="project-nome">Nome do Projeto *</Label>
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

            <div className="space-y-[8px]">
              <Label htmlFor="project-sprint">Sprint *</Label>
              <select
                id="project-sprint"
                className="flex h-[40px] w-full rounded-[8px] border border-[var(--color-input)] bg-[var(--color-background)] px-[12px] py-[8px] text-sm"
                value={projectFormData.sprint}
                onChange={(e) => setProjectFormData({ ...projectFormData, sprint: e.target.value })}
                required
                disabled={!!editingProject}
              >
                <option value="">Selecione uma sprint</option>
                {sprints.map((sprint) => (
                  <option key={sprint.id} value={sprint.id}>
                    {sprint.nome} ({formatDate(sprint.data_inicio)} - {formatDate(sprintFimDiaParaCalendario(sprint))})
                  </option>
                ))}
              </select>
            </div>

            {/* Etapas iniciais (supervisor ou admin) */}
            {(hasPermission(user, 'manage_projects')) && !editingProject && (
              <div className="space-y-[8px]">
                <Label>Etapas iniciais do Kanban</Label>
                {projectStageSelectionLoading ? (
                  <div className="flex items-center gap-[8px] text-sm text-[var(--color-muted-foreground)]">
                    <Loader2 className="h-[16px] w-[16px] animate-spin" />
                    Carregando etapas...
                  </div>
                ) : (
                  <>
                    <div className="max-h-[200px] overflow-y-auto space-y-[8px] p-[12px] rounded-[10px] border border-[var(--color-border)] bg-[var(--color-muted)]/20">
                      {projectGlobalStages
                        .slice()
                        .sort((a, b) => {
                          const ai = DEFAULT_STAGE_KEYS_ORDER.indexOf(a.key);
                          const bi = DEFAULT_STAGE_KEYS_ORDER.indexOf(b.key);
                          const ax = ai === -1 ? 999 : ai;
                          const bx = bi === -1 ? 999 : bi;
                          if (ax !== bx) return ax - bx;
                          return a.key.localeCompare(b.key);
                        })
                        .map((stage) => {
                          const checked = selectedInitialStageKeys.includes(stage.key);
                          return (
                            <label
                              key={stage.key}
                              className="flex items-center gap-[10px] cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const isChecked = e.target.checked;
                                  setSelectedInitialStageKeys((prev) => {
                                    if (isChecked) {
                                      return Array.from(new Set([...prev, stage.key]));
                                    }
                                    return prev.filter((k) => k !== stage.key);
                                  });
                                }}
                              />
                              <span className="text-sm">{stage.label}</span>
                            </label>
                          );
                        })}
                    </div>
                    <p className="text-xs text-[var(--color-muted-foreground)]">
                      Se nenhuma etapa for selecionada, o projeto será criado com as etapas padrão.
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

      {/* Discard Demand Confirmation Dialog */}
      <Dialog open={discardDialogOpen} onOpenChange={setDiscardDialogOpen}>
        <DialogContent onClose={() => {
          setDiscardDialogOpen(false);
          setDemandToDiscard(null);
        }}>
          {/* O TEXTO SEGUE A INTENÇÃO, porque as duas saídas fazem coisas
              opostas e a confirmação é a última chance de perceber isso.
              Este diálogo dizia sempre "será movida para Projetos Descartados"
              — e era exibido APENAS para o autor da demanda, para quem o código
              executa `cardService.delete`. Ou seja: prometia arquivamento e
              apagava, exatamente para quem não podia recuperar depois. */}
          <DialogHeader>
            <DialogTitle>
              {demandAction === 'recusar' ? 'Recusar demanda' : 'Deletar demanda'}
            </DialogTitle>
            <DialogDescription>
              {demandAction === 'recusar'
                ? `Recusar ${nomeDaDemanda}? Ela sai da fila de avaliação e fica arquivada em "Projetos Descartados" — dá para recuperar depois.`
                : `Deletar ${nomeDaDemanda}? Esta ação não pode ser desfeita.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDiscardDialogOpen(false);
                setDemandToDiscard(null);
              }}
              disabled={discardLoading}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDiscardDemand}
              disabled={discardLoading}
            >
              {discardLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  {demandAction === 'recusar' ? 'Recusando...' : 'Deletando...'}
                </>
              ) : (
                demandAction === 'recusar' ? 'Recusar' : 'Deletar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alert Dialog */}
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

      {/* Barra inferior flutuante (mesmo padrão do kanban) */}
      {selectedProjectIds.length > 0 && (
        // PORTAL PARA O `body`: sem ele a barra não fica no rodapé da JANELA.
        // `fixed` só se resolve contra o viewport quando nenhum ancestral cria
        // containing block, e a tela vive dentro de `.pagina-entra`, que anima
        // `transform`. O bloco da página tem altura de CONTEÚDO (quem rola é o
        // documento), então `bottom-6` passava a valer 24px acima do FIM DA
        // LISTA: com a lista maior que uma tela — o caso normal — a pessoa
        // selecionava itens e não via barra nenhuma até rolar até o fim. E
        // `inset-x-0` cobria só a área de conteúdo, então a barra centralizava
        // 128px à direita do centro real da janela.
        createPortal(
          <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
            <div className="pointer-events-auto flex max-w-[min(100%,640px)] flex-wrap items-center justify-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-5 py-3 shadow-lg">
              <span className="text-sm font-medium text-[var(--color-foreground)]">
                {selectedProjectIds.length} projeto(s) selecionado(s)
              </span>
              {archiveTab === 'active' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setArchiveDialogOpen(true)}
                >
                  <Archive className="h-4 w-4 mr-2" />
                  Arquivar
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setUnarchiveDialogOpen(true)}
                >
                  <ArchiveRestore className="h-4 w-4 mr-2" />
                  Desarquivar
                </Button>
              )}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={openDeletePreviewDialog}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Excluir
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={exitSelectionMode}>
                Cancelar
              </Button>
            </div>
          </div>,
          document.body,
        )
      )}

      {/* Dialog: confirmar arquivamento em massa */}
      <Dialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
        <DialogContent onClose={() => setArchiveDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>Arquivar projetos selecionados</DialogTitle>
            <DialogDescription>
              {selectedProjectIds.length} projeto(s) serão arquivados. Eles saem
              do Kanban, Prioridades, Dashboard e Métricas — mas os cards e
              logs continuam preservados. Você pode desarquivar a qualquer
              momento na aba "Arquivados".
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setArchiveDialogOpen(false)}
              disabled={archiveLoading}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => void handleArchiveConfirm()}
              disabled={archiveLoading}
            >
              {archiveLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Arquivando...
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4 mr-2" />
                  Arquivar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: confirmar desarquivamento em massa */}
      <Dialog open={unarchiveDialogOpen} onOpenChange={setUnarchiveDialogOpen}>
        <DialogContent onClose={() => setUnarchiveDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>Desarquivar projetos selecionados</DialogTitle>
            <DialogDescription>
              {selectedProjectIds.length} projeto(s) voltarão para "Em
              desenvolvimento" e seus cards reaparecerão no Kanban e demais
              telas operacionais.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setUnarchiveDialogOpen(false)}
              disabled={archiveLoading}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => void handleUnarchiveConfirm()}
              disabled={archiveLoading}
            >
              {archiveLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Desarquivando...
                </>
              ) : (
                <>
                  <ArchiveRestore className="h-4 w-4 mr-2" />
                  Desarquivar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: confirmar exclusão em massa com preview de cards em jogo */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent
          onClose={() => {
            setDeleteDialogOpen(false);
            setDeletePreview(null);
          }}
          className="max-w-[640px]"
        >
          <DialogHeader>
            <DialogTitle>Excluir projetos selecionados</DialogTitle>
            <DialogDescription>
              Esta ação não pode ser desfeita. Cards, logs, comentários,
              fixações — tudo será apagado em cascata.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[400px] overflow-y-auto space-y-3">
            {previewLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />
                <span className="ml-2 text-sm text-[var(--color-muted-foreground)]">
                  Calculando impacto...
                </span>
              </div>
            ) : deletePreview ? (
              <>
                {deletePreview.blocked_system_projects > 0 && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40 p-2 text-xs text-amber-900 dark:text-amber-200">
                    {deletePreview.blocked_system_projects} projeto(s) interno(s) do
                    sistema (ex.: "Sugestões", "Projetos Descartados") foram
                    ignorado(s) e não serão excluído(s).
                  </div>
                )}
                {deletePreview.projects.map((p) => {
                  const totalEmJogo = p.cards_em_jogo_total ?? p.cards_em_jogo.length;
                  const hiddenFromBackend = totalEmJogo - p.cards_em_jogo.length;
                  const grouped = p.cards_em_jogo.reduce<Record<string, typeof p.cards_em_jogo>>((acc, c) => {
                    const key = c.status_display || c.status;
                    if (!acc[key]) acc[key] = [];
                    acc[key].push(c);
                    return acc;
                  }, {});
                  const groupOrder = Object.keys(grouped);
                  return (
                    <div
                      key={p.id}
                      className="rounded-md border border-[var(--color-border)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--color-foreground)]">{p.nome}</span>
                        <span className="text-xs text-[var(--color-muted-foreground)] shrink-0">
                          {p.total_cards} card(s) total
                        </span>
                      </div>
                      {p.em_sprint_ativa && (
                        <div className="mt-2 flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40 p-2 text-xs text-amber-900 dark:text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Este projeto está na sprint ativa{p.sprint_nome ? ` (${p.sprint_nome})` : ''} — cards em andamento serão excluídos.
                        </div>
                      )}
                      {totalEmJogo > 0 && (
                        <div className="mt-2 rounded-md border border-[var(--color-destructive)]/30 bg-[var(--color-destructive)]/10 p-3">
                          <div className="space-y-2.5">
                            {groupOrder.map((etapa) => (
                              <div key={etapa}>
                                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
                                  {etapa}
                                </p>
                                <ul className="mt-1 ml-4 list-disc text-sm text-[var(--color-foreground)]/90 space-y-0.5">
                                  {grouped[etapa].map((c) => (
                                    <li key={c.id}>
                                      <span className="font-medium">{c.nome}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                            {p.cards_em_jogo_truncated && (
                              <p className="text-xs font-medium text-amber-700 dark:text-amber-300 italic">
                                ⚠ Lista resumida pelo servidor: exibindo {p.cards_em_jogo.length} de {totalEmJogo} cards. Outros {hiddenFromBackend} serão excluídos mas não estão listados acima.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setDeletePreview(null);
              }}
              disabled={deleteLoading}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteConfirm()}
              disabled={deleteLoading || previewLoading}
            >
              {deleteLoading ? (
                <>
                  <Loader2 className="mr-[8px] h-[16px] w-[16px] animate-spin" />
                  Excluindo...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Confirmar exclusão
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TelaComCarregamento>
  );
}
