import { useEffect, useState, useRef, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { participaDoTrabalho } from '@/services/userService';
import {
  geekdayService,
  geekdayGrupoService,
  type GeekDayUserStatus,
  type GeekDayDraw,
  type GeekDayGrupo,
  type GeekDayParticipante,
} from '@/services/geekdayService';
import {
  Check, Loader2, RotateCcw, Settings2, Trophy, Users,
} from 'lucide-react';
import { formatDate } from '@/lib/dateUtils';
import { cn } from '@/lib/utils';
import { DatePicker } from '@/components/ui/date-picker';
import { PrizeWheel } from '@mertercelik/react-prize-wheel';
import type { Sector, PrizeWheelRef } from '@mertercelik/react-prize-wheel';
import '@mertercelik/react-prize-wheel/style.css';
import './GeekDay.css';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DndContext,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  useDroppable,
} from '@dnd-kit/core';
import {
  useSortable,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TelaComCarregamento } from '@/components/TelaComCarregamento';

/** Mensagem de erro vinda da API. O backend do Geek Day já responde em
 * português (`detail` ou erro de campo); o fallback só entra quando a falha é
 * de rede e não há corpo nenhum para mostrar. */
function extractApiError(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: Record<string, unknown> } })?.response?.data;
  if (data) {
    const k = Object.keys(data)[0];
    const v = k ? data[k] : undefined;
    if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
    if (typeof v === 'string') return v;
  }
  return fallback;
}

type QuemParticipaDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Avisa a tela a cada mudança, para a roleta e as listas atualizarem sem
   * o gestor precisar fechar o diálogo. */
  onChanged: () => void;
};

/**
 * Escolha de quem entra na roleta do Geek Day (RF11).
 *
 * A lista do Geek Day é única; o piso automático (ativo, não-admin, com acesso
 * a sprints e cards) já filtra quem PODE ser sorteado. Este diálogo é o corte
 * do gestor por cima: desmarcar alguém tira a pessoa da roleta e da coluna de
 * disponíveis, sem apagar o que ela já apresentou. Pessoa nova entra marcada —
 * é a lista de EXCLUÍDOS que fica guardada, para esquecer de incluir alguém
 * nunca ser um erro silencioso.
 *
 * Vive num diálogo, e não na própria tela, porque a tela do sorteio ocupa a
 * altura toda com a roleta e as duas listas. Exige `manage_geekday`; o
 * endpoint também.
 */
function QuemParticipaDialog({ open, onOpenChange, onChanged }: QuemParticipaDialogProps) {
  const [pessoas, setPessoas] = useState<GeekDayParticipante[]>([]);
  const [loading, setLoading] = useState(true);
  /** Ids com a chamada em andamento: trava só a linha mexida, não o diálogo. */
  const [salvando, setSalvando] = useState<Set<string>>(new Set());
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelado = false;
    setLoading(true);
    setErro('');
    setBusca('');
    void (async () => {
      try {
        const lista = await geekdayService.getParticipantes();
        if (!cancelado) setPessoas(lista);
      } catch (err) {
        if (!cancelado) setErro(extractApiError(err, 'Não foi possível carregar a lista de participantes.'));
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => { cancelado = true; };
  }, [open]);

  const alternar = async (pessoa: GeekDayParticipante, participa: boolean) => {
    setErro('');
    setSalvando((prev) => new Set(prev).add(pessoa.id));
    try {
      await geekdayService.definirParticipacao(pessoa.id, participa);
      setPessoas((prev) => prev.map((p) => (p.id === pessoa.id ? { ...p, participa } : p)));
      onChanged();
    } catch (err) {
      setErro(extractApiError(err, 'Não foi possível salvar. Tente de novo.'));
    } finally {
      setSalvando((prev) => {
        const proximo = new Set(prev);
        proximo.delete(pessoa.id);
        return proximo;
      });
    }
  };

  const nomeDe = (p: GeekDayParticipante) =>
    [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username;

  const visiveis = pessoas.filter((p) => {
    const termo = busca.trim().toLowerCase();
    return termo === '' || nomeDe(p).toLowerCase().includes(termo) || p.username.toLowerCase().includes(termo);
  });
  const dentro = pessoas.filter((p) => p.participa).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} containerClassName="max-w-lg">
      <DialogContent onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[var(--color-primary)]" />
            Quem participa do sorteio
          </DialogTitle>
          <DialogDescription>
            Desmarque quem não deve entrar na roleta. Vale para os próximos sorteios — o que
            a pessoa já apresentou continua no histórico.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-muted-foreground)]" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar pessoa..."
                className="max-w-[240px]"
              />
              <span className="text-xs text-[var(--color-muted-foreground)]">
                {dentro} de {pessoas.length} na roleta
              </span>
            </div>

            <div className="max-h-[360px] overflow-y-auto rounded-lg border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
              {visiveis.length === 0 ? (
                <p className="p-4 text-center text-sm text-[var(--color-muted-foreground)]">
                  {pessoas.length === 0
                    ? 'Ninguém atende aos requisitos para entrar na roleta.'
                    : 'Ninguém encontrado.'}
                </p>
              ) : (
                visiveis.map((p) => (
                  <label
                    key={p.id}
                    className="flex cursor-pointer items-center gap-3 p-2.5 hover:bg-[var(--color-accent)]"
                  >
                    <Checkbox
                      checked={p.participa}
                      disabled={salvando.has(p.id)}
                      onCheckedChange={(v) => void alternar(p, v)}
                      aria-label={`${nomeDe(p)} participa do sorteio`}
                    />
                    <Avatar className="h-8 w-8">
                      {p.profile_picture_url ? (
                        <AvatarImage src={p.profile_picture_url} alt={nomeDe(p)} />
                      ) : null}
                      <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)] text-xs">
                        {p.first_name?.charAt(0) || p.username.charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate text-sm font-medium', !p.participa && 'text-[var(--color-muted-foreground)] line-through')}>
                        {nomeDe(p)}
                      </p>
                      <p className="truncate text-xs text-[var(--color-muted-foreground)]">
                        {getRoleDisplayName(p.role)}
                      </p>
                    </div>
                    {salvando.has(p.id) && (
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--color-muted-foreground)]" />
                    )}
                  </label>
                ))
              )}
            </div>
          </div>
        )}

        {erro && <p className="mt-3 text-sm text-[var(--color-destructive)]">{erro}</p>}

        <DialogFooter className="mt-6 gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


/* ─── Helpers puros, no escopo do módulo ───────────────────────────────
   Estavam dentro de `GeekDay`, recriados a cada render sem precisar: não
   leem estado nenhum. Subiram junto com os dois componentes de arrasto, que
   dependiam deles — um componente de módulo não enxerga o corpo da função.
   ───────────────────────────────────────────────────────────────────── */
const getRoleDisplayName = (role: string): string => {
  switch (role) {
    case 'supervisor':
      return 'Supervisor';
    case 'gerente':
      return 'Gerente de Projeto';
    case 'desenvolvedor':
      return 'Desenvolvedor';
    case 'dados':
      return 'Dados';
    case 'processos':
      return 'Processos';
    case 'admin':
      return 'Admin';
    default:
      return role.charAt(0).toUpperCase() + role.slice(1);
  }
};

const getUserDisplayName = (user: GeekDayUserStatus) => {
  if (user.first_name && user.last_name) {
    return `${user.first_name} ${user.last_name}`;
  } else if (user.first_name) {
    return user.first_name;
  } else if (user.last_name) {
    return user.last_name;
  }
  return user.username;
};

/** Rótulo do cargo para exibir. Prefere o `role_display` que o backend já
 * manda pronto (vem do catálogo, então cobre cargos criados pelo admin); o
 * mapa fixo abaixo é só retaguarda. O CODENAME (`role`) continua sendo o que
 * decide cor e ordem na roleta. */
const rotuloCargo = (u: GeekDayUserStatus): string =>
  u.role_display || getRoleDisplayName(u.role || 'desenvolvedor');


/* ─── Os dois componentes de arrasto, NO ESCOPO DO MÓDULO ─────────────────

   Eles viviam dentro do corpo de `GeekDay`, como arrow functions. Isso os
   recriava a cada render: o `type` do elemento React mudava, e o React
   DESTRUÍA e REMONTAVA as duas listas inteiras em vez de atualizá-las.

   Duas consequências, e a segunda é correção e não estética:

   1. `handleDragStart` chama `setActiveId` e `setDragging` — ou seja, o próprio
      ato de pegar um card dispara um render, e portanto a remontagem. Cada item
      está embrulhado em `.card-entra`, que é `backwards` e mantém opacity 0
      durante todo o atraso. Nó novo = a animação recomeça: as duas colunas
      apagavam e voltavam em onda por até ~750ms NO INSTANTE em que o dedo
      segurava o card. De novo ao soltar, e uma terceira vez quando o `setUsers`
      chegava.

   2. O scroller com `overflow-y-auto` vive dentro de `DroppableList`. Nó DOM
      novo significa `scrollTop` de volta a zero: numa lista rolada, ela saltava
      para o topo no mesmo quadro do "pegar". O card de origem saía de debaixo do
      cursor e o `closestCorners` passava a enxergar outros alvos — o card podia
      ser solto no lugar errado.

   O arrasto em si sobrevivia à remontagem (o dnd-kit guarda o último nó em
   `useCachedNode` e congela o rect do invólucro), por isso o sintoma era visual
   e de precisão de destino, e não "o arrasto não funciona".
   ───────────────────────────────────────────────────────────────────────── */

const DraggableUserCard = ({
  user,
  isSorted,
  isSupervisor,
}: {
  user: GeekDayUserStatus;
  isSorted: boolean;
  /** Vem por prop porque este componente saiu de dentro de `GeekDay`: no
   *  escopo do módulo ele não enxerga mais o corpo daquela função. */
  isSupervisor: boolean;
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ 
    id: user.id, 
    disabled: !isSupervisor 
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const canDrag = isSupervisor;

  if (isSorted) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        className={cn(
          "rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] hover:bg-[var(--color-accent)] transition-colors",
          !canDrag ? 'opacity-50 cursor-not-allowed' : 'cursor-move'
        )}
      >
        <CardContent className="flex items-center gap-3 p-[10px]">
          <Avatar className="h-[40px] w-[40px]">
            {user.profile_picture_url ? (
              <AvatarImage src={user.profile_picture_url} alt={getUserDisplayName(user)} />
            ) : null}
            <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)]">
              {user.first_name?.charAt(0) || user.username?.charAt(0) || 'U'}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-medium text-sm truncate text-green-500">
                {getUserDisplayName(user)}
              </p>
              <Check className="h-4 w-4 text-green-500 shrink-0" strokeWidth={3} />
            </div>
            <p className="text-xs text-green-500 truncate">
              {rotuloCargo(user)}
            </p>
            {/* Está aqui só por causa do sorteio DESTE ciclo: não participa
                mais do trabalho, então pode sair da lista mas não volta para
                a fila. Sem esta linha o gestor arrastaria o card de volta e
                o veria sumir, sem entender o porquê. */}
            {!participaDoTrabalho(user) && (
              <p className="text-[11px] text-[var(--color-muted-foreground)] truncate">
                Não participa do sorteio — arraste para desfazer
              </p>
            )}
          </div>
        </CardContent>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        "rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-card-foreground)] shadow hover:shadow-md transition-shadow",
        !canDrag ? 'opacity-50 cursor-not-allowed' : 'cursor-move'
      )}
    >
      <CardContent className="flex items-center gap-3 p-4">
        <Avatar className="h-[40px] w-[40px]">
          {user.profile_picture_url ? (
            <AvatarImage src={user.profile_picture_url} alt={getUserDisplayName(user)} />
          ) : null}
          <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)]">
            {user.first_name?.charAt(0) || user.username?.charAt(0) || 'U'}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">
            {getUserDisplayName(user)}
          </p>
          <p className="text-xs text-[var(--color-muted-foreground)] truncate">
            {rotuloCargo(user)}
          </p>
        </div>
      </CardContent>
    </div>
  );
};

// Componente de área droppable
const DroppableList = ({
  id,
  title,
  count,
  children,
  isEmpty,
  isSupervisor,
}: {
  id: string;
  title: string;
  count: number;
  children: React.ReactNode;
  isEmpty: boolean;
  /** Vem por prop porque este componente saiu de dentro de `GeekDay`: no
   *  escopo do módulo ele não enxerga mais o corpo daquela função. */
  isSupervisor: boolean;
}) => {
  const { setNodeRef, isOver } = useDroppable({ 
    id,
    disabled: !isSupervisor
  });

  return (
    <Card 
      ref={setNodeRef} 
      className={cn(
        "flex flex-col min-h-0 h-full",
        isOver && isSupervisor ? 'ring-2 ring-[var(--color-primary)]' : ''
      )}
    >
      <CardHeader className="shrink-0 pb-3">
        <CardTitle className="text-base">{title} ({count})</CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-hidden pt-0">
        <div className="space-y-1 h-full overflow-y-auto pr-2">
          {isEmpty ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <p className="text-sm text-[var(--color-muted-foreground)]">
                {id === 'available-list' 
                  ? 'Todos os usuários já foram sorteados!'
                  : 'Nenhum usuário sorteado ainda'}
              </p>
            </div>
          ) : (
            children
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default function GeekDay() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'sorteio' | 'historico'>('sorteio');
  const [users, setUsers] = useState<GeekDayUserStatus[]>([]);
  const [historico, setHistorico] = useState<GeekDayDraw[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSpinning, setIsSpinning] = useState(false);
  /** Roleta em primeiro plano durante o sorteio. Entra ANTES do giro e sai
   *  quando o resultado é confirmado — ver `handleSpin`/`handleSpinEnd`. */
  const [roletaEmDestaque, setRoletaEmDestaque] = useState(false);
  const [winner, setWinner] = useState<GeekDayUserStatus | null>(null);
  const [showWinnerDialog, setShowWinnerDialog] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmingWinner, setConfirmingWinner] = useState(false);
  const [winnerPresentationDate, setWinnerPresentationDate] = useState<string>('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  /** O grupo do Geek Day. Desde o RF11 é um só para a empresa; a tela só
   * precisa dele para mostrar o ciclo corrente. */
  const [meuGrupo, setMeuGrupo] = useState<GeekDayGrupo | null>(null);
  const [showParticipantesDialog, setShowParticipantesDialog] = useState(false);
  const wheelRef = useRef<PrizeWheelRef>(null);
  const confettiFiredRef = useRef(false);
  const winnerAvatarRef = useRef<HTMLDivElement>(null);

  // As 3 flags abaixo controlavam ações distintas (arrastar cards, girar a
  // roleta, resetar) com listas de cargos ligeiramente diferentes entre si —
  // mas o backend sempre usou a MESMA regra (supervisor/gerente/admin) pras
  // 4 ações equivalentes. Unificadas na permissão granular `manage_geekday`,
  // que reflete exatamente essa regra (editável por usuário na tela de
  // Gerenciamento de Usuários).
  const isSupervisor = hasPermission(user, 'manage_geekday');
  const isGestor = hasPermission(user, 'manage_geekday');
  const canReset = hasPermission(user, 'manage_geekday');

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  /** `meu` devolve o grupo único (e o cria se a base ainda não tem nenhum),
   * por isso a tela sempre tem ciclo para mostrar. */
  const recarregarGrupo = async () => {
    try {
      setMeuGrupo(await geekdayGrupoService.meu());
    } catch (error: any) {
      console.error('Erro ao carregar o grupo do Geek Day:', error);
    }
  };

  useEffect(() => {
    void recarregarGrupo();
  }, []);

  useEffect(() => {
    loadData();
  }, [activeTab]);

  // Confetti em tela cheia: dispara sempre que o modal do ganhador abre (com foto ou só iniciais)
  useEffect(() => {
    if (!showWinnerDialog || !winner) {
      confettiFiredRef.current = false;
      return;
    }
    if (confettiFiredRef.current) return;
    confettiFiredRef.current = true;

    const colors = ['#a786ff', '#fd8bbc', '#eca184', '#f8deb1'];

    const fireFromCenter = () => {
      // Origem: centro do avatar (foto ou iniciais) ou centro da tela se ref ainda não montou
      let originX = 0.5;
      let originY = 0.5;
      const el = winnerAvatarRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        originX = (rect.left + rect.width / 2) / window.innerWidth;
        originY = (rect.top + rect.height / 2) / window.innerHeight;
      }

      const end = Date.now() + 4 * 1000; // 4 segundos
      const angles = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

      const frame = () => {
        if (Date.now() > end) return;
        const angle = angles[Math.floor(Math.random() * angles.length)];
        confetti({
          particleCount: 12,
          angle,
          spread: 55,
          startVelocity: 55,
          origin: { x: originX, y: originY },
          colors,
          zIndex: 55,
        });
        requestAnimationFrame(frame);
      };
      frame();

      // Cliques devem passar pelo canvas do confetti para o backdrop
      const styleCanvas = () => {
        document.body.querySelectorAll('canvas').forEach((c) => {
          if (Number((c as HTMLCanvasElement).style.zIndex) === 55)
            (c as HTMLCanvasElement).style.pointerEvents = 'none';
        });
      };
      setTimeout(styleCanvas, 100);
    };

    // Dar tempo ao portal do Dialog montar antes de disparar (ref pode estar null no primeiro tick)
    const t = setTimeout(fireFromCenter, 350);
    return () => clearTimeout(t);
  }, [showWinnerDialog, winner]);

  // Polling para atualização em tempo real (apenas na aba de sorteio)
  // Desabilitado durante drag para evitar conflitos
  useEffect(() => {
    if (activeTab !== 'sorteio') return;

    const interval = setInterval(() => {
      // Recarregar dados a cada 10 segundos para sincronização em tempo real
      // Não recarregar se estiver arrastando ou se a página não estiver visível
      if (!dragging && document.visibilityState === 'visible') {
        loadData(false); // Não mostrar loading durante polling
      }
    }, 10000); // Aumentado para 10 segundos para reduzir requisições

    return () => clearInterval(interval);
  }, [activeTab, dragging]);

  const loadData = async (showLoading = true) => {
    try {
      if (showLoading) {
        setLoading(true);
      }
      if (activeTab === 'sorteio') {
        const usersData = await geekdayService.getUsersStatus();
        setUsers(usersData);
      } else {
        const historicoData = await geekdayService.getHistorico();
        setHistorico(historicoData);
      }
    } catch (error: any) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  };

  // Função para obter cor baseada no role do usuário
  const getRoleColor = (role: string): string => {
    switch (role) {
      case 'supervisor':
        return '#93c5fd';
      case 'gerente':
        return '#86efac';
      case 'desenvolvedor':
        return '#fdba74';
      case 'dados':
        return '#c4b5fd';
      case 'processos':
        return '#fca5a5';
      case 'admin':
        return '#c4b5fd';
      default:
        return '#9ca3af';
    }
  };

  /** Está na FILA quem ainda não foi sorteado no ciclo E participa do trabalho.
   *
   * O segundo teste é o "visitante não é sorteado". O backend já não manda
   * visitante nenhum que não tenha sorteio no ciclo, mas manda o que JÁ foi
   * sorteado — senão não haveria card para arrastar de volta e desfazer. Esse
   * fica só em "Já Sorteados": desmarcá-lo é permitido, recolocá-lo na fila
   * não. Repetir o critério aqui também evita que afrouxar o backend um dia
   * devolva o visitante à roleta em silêncio. */
  const estaNaFila = (u: GeekDayUserStatus) => !u.ja_sorteado && participaDoTrabalho(u);

  // Converter usuários disponíveis em setores para a roleta
  // Ordena por role para agrupar cores similares
  const getSectors = (): Sector[] => {
    const availableUsers = users.filter(estaNaFila);

    // A biblioteca requer entre 2 e 24 setores
    if (availableUsers.length === 0 || availableUsers.length < 2) {
      return [];
    }

    // Se houver mais de 24 usuários, limitar a 24 para a roleta
    const usersForWheel = availableUsers.slice(0, 24);

    // Ordenar por role para agrupar cores similares
    const roleOrder = ['supervisor', 'gerente', 'desenvolvedor', 'dados', 'processos', 'admin'];
    const sortedUsers = [...usersForWheel].sort((a, b) => {
      const aIndex = roleOrder.indexOf(a.role || 'desenvolvedor');
      const bIndex = roleOrder.indexOf(b.role || 'desenvolvedor');
      return aIndex - bIndex;
    });

    // Criar setores com probabilidade igual para todos
    return sortedUsers.map((user, index) => ({
      id: user.id,
      label: getUserDisplayName(user),
      text: getUserDisplayName(user),
      probability: 10, // Probabilidade igual para todos
    }));
  };

  // Obter array de cores para a roleta
  // A biblioteca alterna entre dois tons de azul claro
  const getWheelColors = (): [string, string] => {
    return ['#93c5fd', '#bfdbfe']; // Azul claro (blue-300) e azul mais claro (blue-200)
  };


  const handleSpinStart = () => {
    setIsSpinning(true);
    setWinner(null);
    setShowWinnerDialog(false);
    setWinnerPresentationDate('');
  };

  const handleSpinEnd = (sector: Sector) => {
    setIsSpinning(false);
    setRoletaEmDestaque(false);
    
    // Encontrar o usuário correspondente ao setor sorteado pela roleta
    const usuarioSorteado = users.find(u => String(u.id) === String(sector.id));
    
    if (usuarioSorteado) {
      // O ganhador é definido pela roleta
      setWinner(usuarioSorteado);
      setShowWinnerDialog(true);
      setWinnerPresentationDate('');
    }
  };

  const handleSpin = () => {
    if (!wheelRef.current || isSpinning || sectors.length === 0) return;
    // SÓ EXPANDE AQUI. Quem dispara o giro é o fim da transição de tamanho
    // (`onTransitionEnd` no elemento da roleta): girar junto com o movimento
    // somaria duas animações no mesmo instante e a roleta pareceria tremer.
    setRoletaEmDestaque(true);
  };

  /** Chamado quando a expansão termina. É daqui que o giro parte. */
  const iniciarGiroAposExpandir = useCallback(() => {
    if (isSpinning || !wheelRef.current) return;
    wheelRef.current.spin();
  }, [isSpinning]);

  // REDE DE SEGURANÇA, E NÃO REDUNDÂNCIA.
  //
  // O giro parte do `transitionend` da expansão — mas quem tem
  // `prefers-reduced-motion` recebe `transition: none`, e aí o evento NUNCA
  // dispara: sem isto, o sorteio simplesmente não aconteceria para essas
  // pessoas, e o botão pareceria quebrado. O tempo é folgado de propósito
  // (maior que os 320ms da transição), então em uso normal quem chega primeiro
  // é sempre o evento; a guarda de `isSpinning` impede o giro em dobro.
  useEffect(() => {
    if (!roletaEmDestaque) return;
    const t = window.setTimeout(iniciarGiroAposExpandir, 450);
    return () => window.clearTimeout(t);
  }, [roletaEmDestaque, iniciarGiroAposExpandir]);

  const handleConfirmWinner = async () => {
    if (!winner || confirmingWinner) return;

    setConfirmingWinner(true);
    try {
      // Marcar o usuário escolhido pela roleta como sorteado no backend
      const resultado = await geekdayService.marcarComoSorteado(
        String(winner.id),
        'Sorteado pela roleta',
        winnerPresentationDate || null,
      );
      console.log('Sorteio confirmado no backend:', resultado);
      
      // Fechar o modal e limpar o winner
      setShowWinnerDialog(false);
      const winnerId = winner.id;
      setWinner(null);
      setWinnerPresentationDate('');
      
      // Aguardar um pouco para garantir que o backend processou completamente
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Recarregar dados do backend para garantir sincronização
      await loadData();
      
      // Verificar se o usuário foi atualizado corretamente
      const updatedUsers = await geekdayService.getUsersStatus();
      const updatedUser = updatedUsers.find(u => String(u.id) === String(winnerId));
      console.log('Usuário após recarregar:', updatedUser ? { id: updatedUser.id, ja_sorteado: updatedUser.ja_sorteado } : 'não encontrado');
      
      if (updatedUser && !updatedUser.ja_sorteado) {
        console.error('Usuário não foi marcado como sorteado. Tentando recarregar novamente...');
        await loadData();
      }
    } catch (error: any) {
      console.error('Erro ao confirmar sorteio:', error);
      // Mesmo com erro, fechar o modal
      setShowWinnerDialog(false);
      setWinner(null);
      setWinnerPresentationDate('');
    } finally {
      setConfirmingWinner(false);
    }
  };

  const handleResetar = async () => {
    if (resetting || !canReset) return;

    setResetting(true);
    try {
      await geekdayService.resetarSorteios();
      setShowResetDialog(false);
      setWinner(null);
      // A tela mostra o número do ciclo: recarregar o grupo evita exibir o
      // ciclo anterior até o próximo refresh.
      await recarregarGrupo();
      loadData();
    } catch (error: any) {
      console.error('Erro ao resetar sorteios:', error);
    } finally {
      setResetting(false);
    }
  };

  // Handlers para drag and drop
  const handleDragStart = (event: any) => {
    if (!isSupervisor) {
      console.log('Drag bloqueado: usuário não é supervisor');
      return;
    }
    console.log('Drag iniciado:', event.active.id);
    setActiveId(event.active.id);
    setDragging(true);
  };

  const handleDragEnd = async (event: any) => {
    const { active, over } = event;
    const wasDragging = dragging;
    console.log('Drag finalizado:', { active: active.id, over: over?.id, wasDragging, isSupervisor });
    setActiveId(null);
    setDragging(false);

    if (!over || !isSupervisor || !wasDragging) {
      console.log('Drag cancelado:', { over: !!over, isSupervisor, wasDragging });
      return;
    }

    const draggedUser = users.find(u => String(u.id) === String(active.id));
    if (!draggedUser) return;

    // Identificar a lista de destino
    let targetList = over.id;
    
    // Se o over.id não for uma das listas, pode ser que seja um card dentro da lista
    // Nesse caso, precisamos encontrar em qual lista o card está
    if (targetList !== 'sorted-list' && targetList !== 'available-list') {
      // Verificar se é um card (usuário) - se for, encontrar em qual lista ele está
      const targetUser = users.find(u => String(u.id) === String(targetList));
      if (targetUser) {
        // Se soltou em um card, usar a lista onde esse card está
        targetList = targetUser.ja_sorteado ? 'sorted-list' : 'available-list';
      } else {
        // Se não é um usuário, tentar encontrar o droppable através do DOM
        // Usar o elemento que está sendo arrastado para encontrar a posição
        const activeElement = document.querySelector(`[data-id="${active.id}"]`);
        if (activeElement) {
          // Verificar em qual lista o elemento ativo está atualmente
          const currentList = draggedUser.ja_sorteado ? 'sorted-list' : 'available-list';
          
          const sortedListElement = document.querySelector('[data-droppable-id="sorted-list"]');
          const availableListElement = document.querySelector('[data-droppable-id="available-list"]');
          
          // Se soltou em um elemento que não é uma lista válida, usar heurística: se soltou em um card de outra lista,
          // usar a lista oposta
          if (currentList === 'sorted-list') {
            targetList = 'available-list';
          } else {
            targetList = 'sorted-list';
          }
        } else {
          // Se não conseguiu identificar, não fazer nada
          console.log('Lista de destino não identificada:', targetList, over);
          return;
        }
      }
    }

    const isTargetSorted = targetList === 'sorted-list';
    const isTargetAvailable = targetList === 'available-list';

    // Se não identificou uma lista válida, não fazer nada
    if (!isTargetSorted && !isTargetAvailable) {
      console.log('Lista de destino não identificada:', targetList);
      return;
    }

    // Se arrastou para a mesma lista, não fazer nada
    if ((isTargetSorted && draggedUser.ja_sorteado) || 
        (isTargetAvailable && !draggedUser.ja_sorteado)) {
      return;
    }

    try {
      if (isTargetSorted) {
        // Marcar como sorteado
        await geekdayService.marcarComoSorteado(
          String(draggedUser.id), 'Movido manualmente pelo supervisor', null,
        );
      } else if (isTargetAvailable) {
        // Desmarcar como sorteado
        await geekdayService.desmarcarComoSorteado(String(draggedUser.id));
      }
      
      // Atualizar estado local imediatamente para feedback visual
      setUsers(prev => prev.map(u => 
        String(u.id) === String(draggedUser.id) 
          ? { ...u, ja_sorteado: isTargetSorted }
          : u
      ));
      
      // Aguardar um pouco antes de recarregar para evitar conflitos
      setTimeout(() => {
        if (!dragging) {
          loadData();
        }
      }, 500);
    } catch (error: any) {
      console.error('Erro ao mover usuário:', error);
      // Reverter mudança local em caso de erro
      await loadData();
    }
  };

  // Componente de card arrastável





  const getUserInitials = (user: GeekDayUserStatus) => {
    if (user.first_name && user.last_name) {
      return `${user.first_name[0]}${user.last_name[0]}`.toUpperCase();
    } else if (user.first_name) {
      return user.first_name.substring(0, 2).toUpperCase();
    } else if (user.last_name) {
      return user.last_name.substring(0, 2).toUpperCase();
    }
    return user.username.substring(0, 2).toUpperCase();
  };

  const availableUsers = users.filter(estaNaFila);
  const sortedUsers = users.filter(u => u.ja_sorteado);
  const sectors = getSectors();

  // A biblioteca da roleta exige de 2 a 24 fatias. Com o Geek Day por grupo de
  // setores isso passou a acontecer bem mais (grupo pequeno, ou fila quase no
  // fim), então só a ROLETA some — as listas continuam na tela para o gestor
  // marcar quem falta arrastando.
  const roletaIndisponivel = sectors.length < 2;

  return (
    <TelaComCarregamento carregando={loading} mensagem="Carregando Geek Day…" className="flex flex-col h-[calc(100vh-128px)] space-y-[24px]">
      <div className="shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[var(--color-foreground)]">Geek Day</h1>
            <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
              Sorteio único da empresa
              {meuGrupo ? <> — ciclo atual: {meuGrupo.current_cycle}</> : null}
            </p>
          </div>

          {/* Escolha de quem entra na roleta: só para quem administra o ritual. */}
          {isGestor && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => setShowParticipantesDialog(true)}
            >
              <Settings2 className="h-4 w-4" />
              Quem participa
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-[8px] border-b border-[var(--color-border)] shrink-0">
        <Button
          variant="ghost"
          onClick={() => setActiveTab('sorteio')}
          className={cn(
            "rounded-none border-b-2 border-transparent px-[16px] py-[8px] h-auto",
            activeTab === 'sorteio'
              ? "border-[var(--color-primary)] text-[var(--color-primary)] font-semibold"
              : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          )}
        >
          Sorteio
        </Button>
        <Button
          variant="ghost"
          onClick={() => setActiveTab('historico')}
          className={cn(
            "rounded-none border-b-2 border-transparent px-[16px] py-[8px] h-auto",
            activeTab === 'historico'
              ? "border-[var(--color-primary)] text-[var(--color-primary)] font-semibold"
              : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          )}
        >
          Histórico
        </Button>
        {canReset && activeTab === 'sorteio' && (
          <div className="ml-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetDialog(true)}
              className="gap-2"
            >
              <RotateCcw className="h-4 w-4" />
              Resetar Sorteios
            </Button>
          </div>
        )}
      </div>

      {/* Conteúdo da aba Sorteio */}
      {activeTab === 'sorteio' && (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Área de sorteio */}
          <Card className="card-entra flex-1 min-h-0 flex flex-col">
            <CardContent className="flex-1 min-h-0 overflow-hidden p-6">
              {users.length > 0 ? (
                <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 h-full">
                  {/* Coluna esquerda: Roleta */}
                  <div className="lg:col-span-2 flex flex-col items-center justify-center space-y-3 h-full min-h-0">
                    <div className="w-full flex-1 flex items-center justify-center min-h-0 relative">
                      {/* Fundo desfocado do sorteio. Fica FORA do elemento da
                          roleta para não desfocá-la também. */}
                      {roletaEmDestaque && <div className="roleta-destaque-fundo" />}
                      <div
                        onAnimationEnd={(e) => {
                          // Só a animação de ENTRADA dispara o giro. O filtro
                          // pelo nome existe porque este elemento também recebe
                          // a cascata `.card-entra` no carregamento da página —
                          // sem ele, a roleta giraria sozinha ao abrir a tela.
                          if (e.animationName.includes('roleta-destaque-entra')) {
                            iniciarGiroAposExpandir();
                          }
                        }}
                        className={cn(
                        // A ALTURA manda, e a largura acompanha.
                        //
                        // Antes eram `w-full` E `h-full` junto com
                        // `aspect-square`: os tres brigam, a caixa ficava mais
                        // LARGA que alta, a roleta era dimensionada pela
                        // largura e o `overflow-hidden` cortava o circulo em
                        // baixo. Com a altura mandando (`h-full` + `w-auto`), o
                        // quadrado sempre cabe na vertical; `max-w-full` cobre
                        // o caso oposto, de uma coluna estreita demais.
                        "h-full max-h-[500px] w-auto max-w-full aspect-square relative rounded-2xl overflow-hidden roulette-wrapper",
                        roletaIndisponivel && "bg-[var(--color-muted)]",
                        roletaEmDestaque && "roleta-em-destaque",
                      )}>
                        {!roletaIndisponivel && (
                          <PrizeWheel
                            ref={wheelRef}
                            sectors={sectors}
                            onSpinStart={handleSpinStart}
                            onSpinEnd={handleSpinEnd}
                            duration={4}
                            minSpins={5}
                            maxSpins={8}
                            wheelColors={getWheelColors()}
                            textColor="#ffffff"
                            textFontSize={16}
                          />
                        )}
                        {/* Overlay escuro quando não está sorteando. Some
                            durante a expansão: manter o botão sobre a roleta
                            enquanto ela cresce faz a cena parecer travada. */}
                        {!isSpinning && !roletaEmDestaque && (
                          <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center z-10 backdrop-blur-sm">
                            {roletaIndisponivel ? (
                              <div className="text-center p-6">
                                <p className="text-white font-semibold text-lg mb-2">
                                  {availableUsers.length === 0
                                    ? 'Todos já foram sorteados neste grupo!'
                                    : 'Falta só 1 participante na fila.'}
                                </p>
                                <p className="text-white/80 text-sm mb-4">
                                  {availableUsers.length === 0
                                    ? 'Use "Resetar Sorteios" para abrir um novo ciclo — o histórico é preservado.'
                                    : 'A roleta precisa de pelo menos 2 na fila. Marque quem falta arrastando o card para "Já Sorteados".'}
                                </p>
                                {canReset && availableUsers.length === 0 && (
                                  <Button
                                    variant="default"
                                    size="lg"
                                    onClick={() => setShowResetDialog(true)}
                                    className="gap-2 shadow-lg"
                                  >
                                    <RotateCcw className="h-5 w-5" />
                                    Resetar Sorteios
                                  </Button>
                                )}
                              </div>
                            ) : (
                              /* Botão de sorteio sobreposto */
                              isGestor && (
                                <Button
                                  onClick={handleSpin}
                                  disabled={isSpinning || availableUsers.length < 2}
                                  size="lg"
                                  className="gap-2 shadow-lg"
                                >
                                  <Trophy className="h-5 w-5" />
                                  Girar Roleta
                                </Button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Resultado do sorteio */}
                    {winner && (
                      <div className="flex flex-col items-center justify-center p-3 bg-green-50 dark:bg-green-900/20 rounded-lg border-2 border-green-500 w-full max-w-xs flex-shrink-0">
                        <Trophy className="h-8 w-8 text-green-500 mb-2" />
                        <h3 className="text-base font-bold text-green-700 dark:text-green-400 mb-1">
                          Parabéns!
                        </h3>
                        <p className="text-xs text-green-600 dark:text-green-300 text-center">
                          {getUserDisplayName(winner)} foi sorteado!
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Coluna direita: Listas de usuários */}
                  <div className="lg:col-span-3 flex flex-col min-h-0 h-full">
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCorners}
                      onDragStart={handleDragStart}
                      onDragEnd={handleDragEnd}
                    >
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-full">
                        {/* Lista de usuários participando do sorteio */}
                        <DroppableList
                          id="available-list"
                          title="Participantes"
                          count={availableUsers.length}
                          isEmpty={availableUsers.length === 0}
                          isSupervisor={isSupervisor}
                        >
                          {availableUsers.map((user, iEntrada) => (
                            // Invólucro: o card é arrastável e o nó dele
                            // recebe transform do dnd — animar ali o faria
                            // escapar do dedo.
                            <div
                              key={user.id}
                              className="card-entra"
                              style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                            >
                              <DraggableUserCard user={user} isSorted={false} isSupervisor={isSupervisor} />
                            </div>
                          ))}
                        </DroppableList>

                        {/* Lista de usuários já sorteados */}
                        <DroppableList
                          id="sorted-list"
                          title="Já Sorteados"
                          count={sortedUsers.length}
                          isEmpty={sortedUsers.length === 0}
                          isSupervisor={isSupervisor}
                        >
                          {sortedUsers.map((user, iEntrada) => (
                            // Invólucro: o card é arrastável e o nó dele
                            // recebe transform do dnd — animar ali o faria
                            // escapar do dedo.
                            <div
                              key={user.id}
                              className="card-entra"
                              style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                            >
                              <DraggableUserCard user={user} isSorted={true} isSupervisor={isSupervisor} />
                            </div>
                          ))}
                        </DroppableList>
                      </div>
                      <DragOverlay>
                        {activeId ? (() => {
                          const activeUser = users.find(u => String(u.id) === String(activeId));
                          return (
                            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg p-4">
                              <div className="flex items-center gap-3">
                                <Avatar className="h-[40px] w-[40px]">
                                  {activeUser?.profile_picture_url ? (
                                    <AvatarImage src={activeUser.profile_picture_url} alt={getUserDisplayName(activeUser || users[0])} />
                                  ) : null}
                                  <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)]">
                                    {activeUser?.first_name?.charAt(0) || activeUser?.username?.charAt(0) || 'U'}
                                  </AvatarFallback>
                                </Avatar>
                                <div>
                                  <p className="font-medium text-sm">
                                    {getUserDisplayName(activeUser || users[0])}
                                  </p>
                                </div>
                              </div>
                            </div>
                          );
                        })() : null}
                      </DragOverlay>
                    </DndContext>
                  </div>
                </div>
                  ) : (
                    /* Ninguém na roleta: o roster é montado pelo piso automático
                       (ativo, não-admin, com acesso a sprints e cards) menos
                       quem o gestor tirou em "Quem participa". */
                    <div className="flex flex-col items-center justify-center h-full min-h-0">
                      <div className="w-full max-w-lg h-full max-h-[500px] aspect-square relative rounded-2xl overflow-hidden roulette-wrapper bg-[var(--color-muted)] flex items-center justify-center">
                        {/* Overlay escuro com mensagem */}
                        <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center z-10 backdrop-blur-sm">
                          <div className="text-center p-6">
                            <p className="text-white font-semibold text-lg mb-2">
                              Ainda não há ninguém na roleta.
                            </p>
                            <p className="text-white/80 text-sm mb-4">
                              Participa do sorteio quem trabalha em sprints, projetos e cards
                              e não foi tirado da roleta — quem só assiste ao Geek Day não entra.
                              {isGestor && ' Use "Quem participa" para conferir a lista.'}
                            </p>
                            {isGestor && (
                              <Button
                                variant="default"
                                size="lg"
                                onClick={() => setShowParticipantesDialog(true)}
                                className="gap-2 shadow-lg"
                              >
                                <Settings2 className="h-5 w-5" />
                                Quem participa
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Conteúdo da aba Histórico */}
      {activeTab === 'historico' && (
        <Card className="card-entra flex-1 min-h-0 flex flex-col">
          <CardHeader className="shrink-0">
            <CardTitle>Histórico de Sorteios</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 min-h-0 overflow-y-auto">
            {historico.length === 0 ? (
              <div className="text-center p-8 text-[var(--color-muted-foreground)]">
                <p>Nenhum sorteio realizado ainda.</p>
              </div>
            ) : (
              // Linha, e nao um Card dentro de outro Card. O aninhamento
              // duplicava borda e sombra em volta de cada item, o que pesa a
              // lista inteira; o padrao das demais listas do projeto (demandas,
              // solicitacoes, usuarios sem card) e a linha com borda fina.
              <div className="space-y-[8px]">
                {historico.map((draw, iEntrada) => (
                  <div
                    key={draw.id}
                    className="card-entra flex items-center justify-between gap-[12px] p-[12px] rounded-[8px] border border-[var(--color-border)] hover:bg-[var(--color-accent)] transition-colors min-w-0"
                    style={{ animationDelay: `${60 + Math.min(iEntrada, 6) * 45}ms` }}
                  >
                    <div className="flex items-center gap-[12px] min-w-0">
                      <Avatar className="h-[40px] w-[40px] shrink-0">
                        {draw.usuario_profile_picture ? (
                          <AvatarImage src={draw.usuario_profile_picture} alt={draw.usuario_name} />
                        ) : null}
                        <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)]">
                          {draw.usuario_name?.charAt(0) || 'U'}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--color-foreground)] truncate">
                          {draw.usuario_name}
                        </p>
                        {/* Uma linha so de apoio, com o que responde "quando e
                            de onde": o resto vai para a direita, onde o olho
                            varre a coluna inteira de uma vez. */}
                        <p className="text-xs text-[var(--color-muted-foreground)] truncate">
                          {formatDate(draw.data_sorteio)}
                          {draw.grupo_nome && ` · ${draw.grupo_nome}`}
                          {draw.sorteado_por_name && ` · por ${draw.sorteado_por_name}`}
                        </p>
                      </div>
                    </div>

                    {/* Alinhado a DIREITA e em coluna: a data de apresentacao e
                        a informacao que se procura varrendo a lista, e ela so
                        existe em parte dos sorteios — deixa-la no meio do texto
                        fazia o olho cacar item a item. */}
                    <div className="flex flex-col items-end gap-[4px] shrink-0">
                      {draw.data_apresentacao ? (
                        <Badge variant="outline" className="text-xs whitespace-nowrap">
                          Apresenta em {formatDate(draw.data_apresentacao)}
                        </Badge>
                      ) : (
                        <span className="text-xs text-[var(--color-muted-foreground)]">
                          Sem data definida
                        </span>
                      )}
                      {draw.marcado_manual && (
                        <span className="text-[10px] uppercase tracking-wide text-[var(--color-muted-foreground)]">
                          marcado a mao
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dialog de ganhador do sorteio */}
      <Dialog open={showWinnerDialog} onOpenChange={(open) => {
        if (!open && !confirmingWinner) {
          // Não permitir fechar enquanto está confirmando
          setShowWinnerDialog(false);
          setWinner(null);
          setWinnerPresentationDate('');
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-center">Ganhador do Sorteio!</DialogTitle>
            <DialogDescription className="text-center">
              A roleta escolheu o ganhador
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-6">
            {/* Ref para origem do confetti (centro do avatar – foto ou iniciais) */}
            <div ref={winnerAvatarRef}>
              <Avatar className="h-24 w-24 shrink-0 mb-4 ring-4 ring-green-500/30">
              {winner?.profile_picture_url ? (
                <AvatarImage src={winner.profile_picture_url} alt={winner ? getUserDisplayName(winner) : ''} />
              ) : null}
              <AvatarFallback className="bg-[var(--color-muted)] text-[var(--color-muted-foreground)] text-2xl">
                {winner
                  ? (winner.first_name && winner.last_name
                      ? `${winner.first_name.charAt(0)}${winner.last_name.charAt(0)}`.toUpperCase()
                      : winner.first_name?.charAt(0) || winner.username?.substring(0, 2).toUpperCase() || 'U')
                  : 'U'}
              </AvatarFallback>
            </Avatar>
            </div>
            <Trophy className="h-8 w-8 text-green-500 mb-2" aria-hidden />
            <h3 className="text-2xl font-bold text-green-700 dark:text-green-400 mb-2 text-center">
              {winner && getUserDisplayName(winner)}
            </h3>
            <p className="text-sm text-[var(--color-muted-foreground)] text-center">
              {winner && rotuloCargo(winner)}
            </p>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">
              Data de apresentação (opcional)
            </label>
            <DatePicker
              value={winnerPresentationDate}
              onChange={(e) => setWinnerPresentationDate(e.target.value)}
              title="Selecionar Data de Apresentação"
              placeholder="Clique para selecionar a data"
            />
          </div>
          <DialogFooter>
            <Button
              onClick={handleConfirmWinner}
              disabled={confirmingWinner}
              className="w-full gap-2"
            >
              {confirmingWinner ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Confirmando...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Confirmar e Fechar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de resetar sorteios */}
      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resetar Sorteios</DialogTitle>
            <DialogDescription>
              Abre um novo ciclo: todos os participantes voltam a poder ser sorteados.
              O histórico é preservado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowResetDialog(false)}
              disabled={resetting}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleResetar}
              disabled={resetting}
            >
              {resetting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Resetando...
                </>
              ) : (
                'Resetar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quem entra na roleta — só para quem tem manage_geekday */}
      {isGestor && (
        <QuemParticipaDialog
          open={showParticipantesDialog}
          onOpenChange={setShowParticipantesDialog}
          // A mudança vale na hora: o roster (e portanto a roleta) é remontado
          // a cada alteração, sem o gestor precisar fechar o diálogo.
          onChanged={() => void loadData(false)}
        />
      )}
    </TelaComCarregamento>
  );
}
