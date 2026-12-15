import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CardDaTabelaDialog } from '@/components/CardDaTabelaDialog';
import { cardService } from '@/services/cardService';
import type { LinhaDaTabela } from '@/lib/tabelaDeCards';
import { retornoPara } from '@/lib/voltar';
import { ZONAS_DE_SOLTAR, diaSeguinte, motivoDeEstarFora, textoDoAlvo } from '@/lib/encaixe';
import { ROUTES } from '@/routes';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EncaixePanel, type Soltar } from '@/components/EncaixePanel';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { UserSelect } from '@/components/ui/user-select';
import {
  EXPLICACAO_DO_LIVRE, LEGENDA_DE_PRIORIDADES, PERIODOS_DO_CALENDARIO, amostraDaPrioridade, andar,
  bordaDoMouse, diaCurto, diaDaSemana, estiloDoCard, gradienteDoAvatar, iniciaisDoNome, janelaDeDias,
  situacaoDoDev, tamanhoDaJanela, textoDeParalelo,
  paramsDaCapacidade, linhaDoNovoCard, posicaoDoNovoCard, posicaoNaJanela, textoDoPrazo,
} from '@/lib/capacidade';
import {
  CARD_AREAS, CARD_PRIORITIES, CARD_TYPES,
} from '@/services/cardService';
import {
  capacidadeService, type Calendario, type CardDaCapacidade, type ChamadoDaCapacidade,
  type SimulacaoDeEncaixe,
} from '@/services/capacidadeService';
import { projectService, type Project } from '@/services/projectService';
import { sprintService, type Sprint } from '@/services/sprintService';
import { userService, type User as UserType } from '@/services/userService';

type Aba = 'backlog' | 'suporte' | 'cards' | 'terceira';
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'backlog', rotulo: 'Backlog' },
  { id: 'suporte', rotulo: 'Suporte' },
  { id: 'cards', rotulo: 'Cards dos devs' },
  { id: 'terceira', rotulo: '3ª sprint' },
];

const ALTURA_DA_LINHA = 48;
function dataBr(d: string | null | undefined) {
  if (!d) return '—';
  const [a, m, dia] = d.slice(0, 10).split('-');
  return `${dia}/${m}/${a}`;
}

/**
 * Visão de capacidade (PRD RF4): quem está ocupado com o quê, dia a dia, e o que
 * espera na fila. Só leitura — o encaixe de card (RF5) vem depois, em cima dela.
 */
export default function Capacidade() {
  const [filtros, setFiltros] = useState<Record<string, string>>({});
  const [cal, setCal] = useState<Calendario | null>(null);
  const [erro, setErro] = useState(false);
  const [deslocamento, setDeslocamento] = useState(0);
  const [cheia, setCheia] = useState(false);
  const [aba, setAba] = useState<Aba>('backlog');
  const [dev, setDev] = useState('');
  const [lista, setLista] = useState<CardDaCapacidade[]>([]);
  const [chamados, setChamados] = useState<ChamadoDaCapacidade[]>([]);
  const [projetos, setProjetos] = useState<Project[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [usuarios, setUsuarios] = useState<UserType[]>([]);
  const navigate = useNavigate();
  // O card aberto por um clique nas abas de baixo.
  const [aberto, setAberto] = useState<LinhaDaTabela | null>(null);
  const abrirCard = (id: number | string) => {
    cardService.tabela({ id, tamanho: 1 }).then((r) => setAberto(r.results[0] ?? null)).catch(() => setAberto(null));
  };
  // Encaixe (RF5): o painel aberto, a simulação em vigor e onde o card foi solto.
  // O período só vale para o calendário (as abas não têm janela de dias). Só em "sprint inteira" a
  // Sprint do filtro manda nos dias; nos demais o filtro só recorta os cards.
  // Abre na sprint atual (filtro) e na semana atual (período).
  const [periodo, setPeriodo] = useState('semana');
  // O calendário só carrega depois de a sprint atual entrar no filtro (senão pediria duas vezes).
  const [pronto, setPronto] = useState(false);
  const [encaixando, setEncaixando] = useState(false);
  const [sim, setSim] = useState<SimulacaoDeEncaixe | null>(null);
  const [soltar, setSoltar] = useState<Soltar | null>(null);
  const [arrastando, setArrastando] = useState(false);
  // Enquanto arrasta: onde está o ponteiro (o card fantasma o segue) e a zona sob ele.
  const [ponteiro, setPonteiro] = useState<{ x: number; y: number } | null>(null);
  const [alvo, setAlvo] = useState<{ dev: number; modo: string; dia: string; nota: string } | null>(null);
  // Sobe quando um encaixe é gravado: o calendário e a aba se leem de novo.
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    projectService.getAll().then(setProjetos).catch(() => setProjetos([]));
    sprintService.getAll()
      .then((lista) => {
        setSprints(lista);
        const agora = Date.now();
        // A sprint atual: em andamento e comum. A sistêmica dura ~100 anos e não é "a sprint".
        const atual = lista.find((s) => !s.finalizada && !s.is_system
          && new Date(s.data_inicio).getTime() <= agora && new Date(s.fechamento_em).getTime() >= agora);
        if (atual) setFiltros((f) => (f.sprint ? f : { ...f, sprint: String(atual.id) }));
      })
      .catch(() => setSprints([]))
      .finally(() => setPronto(true));
    userService.getAll().then(setUsuarios).catch(() => setUsuarios([]));
  }, []);

  const params = useMemo(() => paramsDaCapacidade(filtros), [filtros]);
  const paramsDoCalendario = useMemo(() => ({ ...params, periodo }), [params, periodo]);

  useEffect(() => {
    if (!pronto) return;
    let ativo = true;
    capacidadeService
      .calendario(paramsDoCalendario)
      .then((d) => { if (ativo) { setCal(d); setErro(false); setDeslocamento(0); } })
      .catch(() => ativo && setErro(true));
    return () => { ativo = false; };
  }, [paramsDoCalendario, versao, pronto]);

  // As abas usam os mesmos filtros do calendário e mais o Dev (menos o Backlog,
  // que é a fila de quem ainda não tem dono).
  const paramsDaAba = useMemo(
    () => (aba === 'backlog' ? params : paramsDaCapacidade({ ...filtros, ...(dev ? { responsavel: dev } : {}) })),
    [aba, params, filtros, dev],
  );
  useEffect(() => {
    let ativo = true;
    const busca =
      aba === 'backlog' ? capacidadeService.backlog(paramsDaAba)
      : aba === 'cards' ? capacidadeService.cardsDosDevs(paramsDaAba)
      : aba === 'terceira' ? capacidadeService.terceiraSprint(paramsDaAba)
      : null;
    if (busca) {
      busca.then((d) => ativo && setLista(d)).catch(() => ativo && setLista([]));
    } else {
      capacidadeService.suporte(paramsDaAba).then((d) => ativo && setChamados(d)).catch(() => ativo && setChamados([]));
    }
    return () => { ativo = false; };
  }, [aba, paramsDaAba, versao]);

  const mudar = useCallback((chave: string, valor: string) => {
    setFiltros((f) => ({ ...f, [chave]: valor }));
  }, []);

  const total = cal?.dias.length ?? 0;
  const tamanho = tamanhoDaJanela(periodo, total);
  const janela = useMemo(() => janelaDeDias(cal?.dias ?? [], deslocamento, tamanho), [cal, deslocamento, tamanho]);
  const passo = useCallback(
    (n: number) => setDeslocamento((d) => andar(d, n, total, tamanho)),
    [total, tamanho],
  );

  // Arrastar o card do encaixe: ele (um fantasma) segue o ponteiro, e cada dev vira uma grade de
  // dia x modo. Soltar numa célula escolhe o dev DA LINHA, o modo DA FAIXA e o dia DA COLUNA
  // ("final da fila" é uma faixa só, sem dia); fora da grade, nada muda.
  const hojeDoCalendario = cal?.hoje ?? '';
  const duracaoDoCard = sim?.duracao ?? 1;
  useEffect(() => {
    if (!arrastando) return;
    const zona = (e: PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)
      ?.closest<HTMLElement>('[data-zona]') ?? null;
    const mover = (e: PointerEvent) => {
      setPonteiro({ x: e.clientX, y: e.clientY });
      const z = zona(e);
      setAlvo(z ? { dev: Number(z.dataset.dev), modo: z.dataset.zona!, dia: z.dataset.dia ?? '', nota: z.dataset.nota ?? '' } : null);
    };
    const encerrar = () => { setArrastando(false); setPonteiro(null); setAlvo(null); };
    const soltou = (e: PointerEvent) => {
      const z = zona(e);
      encerrar();
      if (z) {
        const modo = z.dataset.zona!;
        // Hoje (ou antes) e o final da fila não fixam início: é o encaixe comum do modo.
        const dia = modo !== 'fila' && z.dataset.dia && z.dataset.dia > hojeDoCalendario ? z.dataset.dia : '';
        setSoltar((s) => ({ dev: Number(z.dataset.dev), modo, dia, duracao: duracaoDoCard, n: (s?.n ?? 0) + 1 }));
      }
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') encerrar(); };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltou, { once: true });
    window.addEventListener('pointercancel', encerrar, { once: true });
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltou);
      window.removeEventListener('pointercancel', encerrar);
      window.removeEventListener('keydown', esc);
    };
  }, [arrastando, hojeDoCalendario, duracaoDoCard]);

  // Encostar o mouse na borda do calendário anda um dia a cada 450 ms, enquanto ficar lá.
  const [borda, setBorda] = useState<-1 | 0 | 1>(0);
  useEffect(() => {
    if (borda === 0) return;
    const t = setInterval(() => passo(borda), 450);
    return () => clearInterval(t);
  }, [borda, passo]);

  // Deslizar o dedo (ou o mouse) para o lado também anda o calendário.
  const toque = useRef<number | null>(null);

  const COLUNAS = `220px repeat(${janela.length}, minmax(0,1fr)) 120px`;
  const hoje = cal?.hoje ?? '';

  const calendario = (
    <div
      className="select-none"
      onPointerLeave={() => setBorda(0)}
      onPointerMove={(e) => {
        // Só mouse: no toque o dedo já desliza, e o dedo parado numa ponta não deve andar sozinho.
        if (e.pointerType !== 'mouse') return;
        const caixa = e.currentTarget.getBoundingClientRect();
        setBorda(bordaDoMouse(e.clientX, caixa.left, caixa.right));
      }}
      onPointerDown={(e) => { toque.current = e.clientX; }}
      onPointerUp={(e) => {
        if (toque.current === null) return;
        const delta = e.clientX - toque.current;
        toque.current = null;
        if (Math.abs(delta) > 80) passo(delta < 0 ? 3 : -3);
      }}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-base font-semibold">
            {cal?.sprint ? `Sprint ${cal.sprint.nome}` : (PERIODOS_DO_CALENDARIO.find((p) => p.value === periodo)?.label ?? '')}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-muted-foreground)]">
            {LEGENDA_DE_PRIORIDADES.map((p) => (
              <span key={p.chave} className="inline-flex items-center gap-1">
                <span className={`inline-block h-3 w-5 rounded border ${amostraDaPrioridade(p.chave)}`} /> {p.rotulo}
              </span>
            ))}
            <span className="text-[var(--color-border)]">|</span>
            <span>Fundo forte: em andamento · fundo leve: a desenvolver · tracejado: mudança pendente</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Período do calendário" value={periodo}
            onChange={(e) => setPeriodo(e.target.value)}
            className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2 text-sm disabled:opacity-50">
            {PERIODOS_DO_CALENDARIO.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <Button variant={encaixando ? 'default' : 'outline'} onClick={() => setEncaixando((v) => !v)}>
            Encaixar card
          </Button>
          <Button variant="outline" size="icon" aria-label={cheia ? 'Sair da tela cheia' : 'Tela cheia'}
            onClick={() => setCheia((v) => !v)}>
            {cheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-sm">
        <div className="overflow-x-auto">
          <div style={{ minWidth: 340 + janela.length * 64 }}>
            <div className="grid border-b border-[var(--color-border)] text-xs"
              style={{ gridTemplateColumns: COLUNAS }}>
              <div className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                Responsável
              </div>
              {janela.map((d) => {
                const eHoje = d === hoje;
                return (
                  <div key={d} className={`py-2 text-center ${eHoje ? 'bg-red-500/5' : ''}`}>
                    <div className={`text-[11px] ${eHoje ? 'font-semibold text-red-500' : 'text-[var(--color-muted-foreground)]'}`}>
                      {diaDaSemana(d)}
                    </div>
                    <div className={`text-sm ${eHoje ? 'font-bold text-red-500' : 'font-medium'}`}>{diaCurto(d)}</div>
                  </div>
                );
              })}
              <div title={EXPLICACAO_DO_LIVRE}
                className="cursor-help px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                Livre em ⓘ
              </div>
            </div>

            {cal?.devs.map((d) => {
              const comPrevia = sim?.responsavel === d.id;
              const existentes = Math.max(1, d.linhas);
              // O novo card fica na linha onde cabe (ao lado dos outros); só ganha linha própria
              // quando se sobrepõe a alguém.
              // Fora dos dias mostrados ele não está "ao lado" de ninguém: fica na linha de baixo, como
              // um paralelo, até o período ser grande o bastante para mostrar o vão.
              const foraDaJanela = comPrevia && posicaoDoNovoCard(janela, sim!.inicio, sim!.fim)?.fora != null;
              const linhaDoNovo = !comPrevia ? 0 : foraDaJanela ? existentes
                : linhaDoNovoCard(d.cards, arrastando ? [] : sim!.empurrados, sim!.inicio, sim!.fim, existentes);
              const linhas = existentes + (comPrevia && linhaDoNovo >= existentes ? 1 : 0);
              const paralelo = textoDeParalelo(d.linhas);
              return (
                <div key={d.id} className="grid border-b border-[var(--color-border)] last:border-b-0"
                  style={{ gridTemplateColumns: COLUNAS }}>
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                      style={{ background: gradienteDoAvatar(d.id) }}>
                      {iniciaisDoNome(d.nome)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold">{d.nome}</span>
                        {d.sem_data > 0 && (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            {d.sem_data} sem data
                          </span>
                        )}
                      </div>
                      {paralelo && <div className="text-xs text-[var(--color-muted-foreground)]">{paralelo}</div>}
                    </div>
                  </div>

                  {/* As colunas dos dias são desenhadas pelo grid de fundo; os cards ficam por cima. */}
                  <div className="relative grid py-2"
                    style={{
                      gridColumn: `2 / span ${janela.length}`,
                      gridTemplateColumns: `repeat(${janela.length}, minmax(0,1fr))`,
                      gridAutoRows: ALTURA_DA_LINHA,
                      minHeight: Math.max(linhas * ALTURA_DA_LINHA + 16, arrastando ? 96 : 0),
                    }}>
                    {janela.map((dia, i) => (
                      <div key={dia} data-dev={d.id} data-dia={dia}
                        className={`relative border-l border-[var(--color-border)]/60 ${dia === hoje ? 'bg-red-500/5' : ''}`}
                        style={{ gridColumn: i + 1, gridRow: `1 / span ${linhas}`, margin: '-8px 0' }}>
                        {dia === hoje && <div className="absolute inset-y-0 left-1/2 w-px bg-red-500/70" />}
                      </div>
                    ))}

                    {arrastando && (
                      <div className="absolute inset-0 z-30 grid gap-px p-px"
                        style={{ gridTemplateColumns: `repeat(${janela.length}, minmax(0,1fr))`, gridTemplateRows: 'repeat(3, minmax(0,1fr))' }}>
                        {ZONAS_DE_SOLTAR.map((z, faixa) => {
                          const ativa = alvo?.dev === d.id && alvo.modo === z.modo && !alvo.nota;
                          // As zonas são invisíveis: só a que está sob o ponteiro aparece, para a pessoa ver onde vai soltar.
                          const tom = (em: boolean) => (em ? 'border-violet-500 bg-violet-500/35' : 'border-transparent bg-transparent');
                          // O final da fila não tem dia: é uma célula que atravessa a faixa inteira.
                          if (z.modo === 'fila') {
                            return (
                              <div key={z.modo} data-dev={d.id} data-zona={z.modo}
                                className={`flex items-center justify-center rounded border border-dashed text-[11px] font-semibold text-violet-700 dark:text-violet-200 ${tom(ativa)}`}
                                style={{ gridColumn: '1 / -1', gridRow: faixa + 1 }}>
                                {ativa && <>{z.rotulo} <span className="ml-1 hidden font-normal opacity-80 lg:inline">· {z.dica}</span></>}
                              </div>
                            );
                          }
                          return janela.map((dia, i) => (
                            <div key={`${z.modo}-${dia}`} data-dev={d.id} data-zona={z.modo} data-dia={dia}
                              className={`flex items-center justify-center overflow-hidden rounded border border-dashed text-[10px] font-semibold text-violet-700 dark:text-violet-200 ${tom(alvo?.dev === d.id && alvo.modo === z.modo && alvo.dia === dia && !alvo.nota)}`}
                              style={{ gridColumn: i + 1, gridRow: faixa + 1 }}>
                              {alvo?.dev === d.id && alvo.modo === z.modo && alvo.dia === dia && !alvo.nota ? z.rotulo : ''}
                            </div>
                          ));
                        })}
                      </div>
                    )}

                    {comPrevia && (() => {
                      const pos = posicaoDoNovoCard(janela, sim!.inicio, sim!.fim);
                      if (!pos) return null;
                      const fora = pos.fora;
                      const motivo = fora ? motivoDeEstarFora(sim!.fim, cal?.sprint_referencia ?? null, diaCurto) : null;
                      return (
                        <div title={motivo ? `${motivo.detalhe} O card ficaria de ${diaCurto(sim!.inicio)} a ${diaCurto(sim!.fim)}. Arraste para outra posição, ou escolha um período maior.` : 'Arraste até Encaixar agora, Em paralelo ou Final da fila'}
                          onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); setPonteiro({ x: e.clientX, y: e.clientY }); setArrastando(true); }}
                          className={`z-20 mx-0.5 flex cursor-grab flex-col justify-center overflow-hidden rounded-lg border border-dashed px-2.5 ${fora ? 'border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300' : 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'} ${arrastando ? 'pointer-events-none opacity-40' : ''}`}
                          style={{ gridColumn: `${pos.coluna} / span ${pos.largura}`, gridRow: linhaDoNovo + 1, height: ALTURA_DA_LINHA - 6, alignSelf: 'center', touchAction: 'none' }}>
                          <span className="truncate text-xs font-semibold">
                            {fora === 'antes' ? '◂ ' : ''}Novo card{motivo ? ` (${motivo.titulo})` : ''}{fora === 'depois' ? ' ▸' : ''}
                          </span>
                          <span className="truncate text-[10px] opacity-80">{diaCurto(sim!.inicio)} a {diaCurto(sim!.fim)}</span>
                        </div>
                      );
                    })()}

                    {/* Encaixe ENTRE cards: ao arrastar, a borda de cada card vira duas zonas, "antes" e
                        "depois" dele. Ambas são o modo "agora" num dia: antes = o dia em que o card começa
                        (ele e os seguintes andam), depois = o dia seguinte ao fim dele (só os seguintes andam). */}
                    {arrastando && d.cards.map((c) => {
                      const pos = posicaoNaJanela(janela, c.inicio!, c.fim!);
                      if (!pos) return null;
                      const zonas = [
                        { chave: 'antes', ok: !pos.cortadoAntes, dia: c.inicio!, nota: `Antes de ${c.nome}`, rotulo: '◂ antes', lado: 'left-0' },
                        { chave: 'depois', ok: !pos.cortadoDepois, dia: diaSeguinte(c.fim!), nota: `Depois de ${c.nome}`, rotulo: 'depois ▸', lado: 'right-0' },
                      ];
                      return (
                        <div key={`entre-${c.id}`} className="pointer-events-none relative z-40"
                          style={{ gridColumn: `${pos.coluna} / span ${pos.largura}`, gridRow: (c.linha ?? 0) + 1, height: ALTURA_DA_LINHA - 6, alignSelf: 'center' }}>
                          {zonas.filter((z) => z.ok).map((z) => {
                            const ativa = alvo?.dev === d.id && alvo.nota === z.nota;
                            return (
                              <div key={z.chave} data-dev={d.id} data-zona="agora" data-dia={z.dia} data-nota={z.nota}
                                title={z.nota}
                                className={`pointer-events-auto absolute inset-y-0 ${z.lado} flex w-9 max-w-[45%] items-center justify-center overflow-hidden rounded-md border-2 border-dashed text-[9px] font-bold leading-none ${ativa ? 'border-violet-600 bg-violet-500/70 text-violet-50' : 'border-transparent bg-transparent text-transparent'}`}>
                                {z.rotulo}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}

                    {d.cards.map((c) => {
                      // Enquanto se arrasta, os cards ficam onde ESTÃO de verdade: as zonas "antes" e "depois" são
                      // calculadas sobre eles, e a simulação anterior (com cards empurrados) é descartada ao soltar.
                      // Mostrar o card empurrado faria a zona ficar em outro lugar que o card que se vê.
                      const empurrado = comPrevia && !arrastando ? sim!.empurrados.find((e) => e.id === c.id) : undefined;
                      // O card empurrado é desenhado onde VAI ficar (↻), para a pessoa ver o efeito antes de confirmar.
                      const pos = posicaoNaJanela(janela, empurrado?.inicio_depois ?? c.inicio!, empurrado?.fim_depois ?? c.fim!);
                      if (!pos) return null;
                      const tracejado = c.mudanca_pendente || !!empurrado;
                      const legenda = c.fim_original && !empurrado
                        ? `venceu ${diaCurto(c.fim_original)} · segue em andamento`
                        : c.prazo_solicitante
                          ? `prazo ${diaCurto(c.prazo_solicitante)}`
                          : `até ${diaCurto(empurrado?.fim_depois ?? c.fim!)}`;
                      return (
                        <div key={c.id}
                          title={`${c.nome} — ${c.projeto_nome} (${c.prioridade_display})`}
                          className={`z-10 mx-0.5 flex flex-col justify-center overflow-hidden border px-2.5 ${estiloDoCard(c.prioridade, !!c.real)} ${tracejado ? 'border-dashed' : ''} ${pos.cortadoAntes ? 'rounded-l-none' : 'rounded-l-lg'} ${pos.cortadoDepois ? 'rounded-r-none' : 'rounded-r-lg'}`}
                          style={{
                            gridColumn: `${pos.coluna} / span ${pos.largura}`,
                            gridRow: (c.linha ?? 0) + 1,
                            height: ALTURA_DA_LINHA - 6,
                            alignSelf: 'center',
                          }}>
                          <div className="flex items-center gap-1">
                            <span className="truncate text-xs font-semibold">{empurrado ? '↻ ' : ''}{c.nome}</span>
                            {c.mudanca_pendente && (
                              <span className="shrink-0 rounded-full bg-amber-500/25 px-1.5 text-[9px] font-medium text-amber-700 dark:text-amber-300">
                                Mudança pendente
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10px] text-[var(--color-muted-foreground)]">
                            {c.projeto_nome} · {legenda}{pos.cortadoDepois ? ' ▸' : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-col justify-center px-4 py-3">
                    {(() => {
                      const sit = situacaoDoDev(d);
                      const cor = sit.tipo === 'atrasado' ? 'text-red-500'
                        : sit.tipo === 'livre' ? 'text-emerald-600 dark:text-emerald-400' : '';
                      return (
                        <>
                          <span className={`text-sm font-bold ${cor}`}>{sit.titulo}</span>
                          {sit.detalhe && (
                            <span className="text-[10px] text-[var(--color-muted-foreground)]">{sit.detalhe}</span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
            {cal && cal.devs.length === 0 && (
              <div className="p-6 text-center text-sm text-[var(--color-muted-foreground)]">
                Nenhum dev encontrado com esses filtros.
              </div>
            )}
          </div>
        </div>

        {/* Setas redondas nas pontas, como num carrossel: aparecem só quando há mais dias para ver. */}
        {deslocamento > 0 && (
          <button type="button" aria-label="Dias anteriores" onClick={() => passo(-3)}
            className="absolute left-[228px] top-1/2 z-30 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-card)] shadow">
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
        {deslocamento < total - tamanho && (
          <button type="button" aria-label="Próximos dias" onClick={() => passo(3)}
            className="absolute right-[128px] top-1/2 z-30 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-card)] shadow">
            <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  const tabela = ({ colunas, linhas, aoClicar }: {
    colunas: string[]; linhas: (string | ReactNode)[][]; aoClicar?: (indice: number) => void;
  }) => (
    <div className="overflow-x-auto rounded-md border border-[var(--color-border)]">
      <table className="w-full text-sm">
        <thead className="bg-[var(--color-muted)]/40 text-left">
          <tr>{colunas.map((c) => <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">{c}</th>)}</tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} onClick={aoClicar ? () => aoClicar(i) : undefined}
              className={`border-t border-[var(--color-border)] ${aoClicar ? 'cursor-pointer transition-colors hover:bg-[var(--color-accent)]' : ''}`}>
              {l.map((v, j) => <td key={j} className="px-3 py-2">{v}</td>)}
            </tr>
          ))}
          {linhas.length === 0 && (
            <tr><td colSpan={colunas.length} className="p-6 text-center text-[var(--color-muted-foreground)]">
              Nada por aqui.
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );

  const selo = (texto: string | null, cor = 'bg-slate-100 text-slate-700') =>
    texto ? <span className={`rounded px-1.5 py-0.5 text-[11px] ${cor}`}>{texto}</span> : null;

  const abaAtual = () => {
    if (aba === 'suporte') {
      return tabela({
        colunas: ['Chamado', 'Empresa', 'Tipo', 'Item', 'Status', 'Responsável', 'Aberto em'],
        linhas: chamados.map((c) => [
          `#${c.id} ${c.usuario_nome}`, c.empresa, c.tipo, c.item, c.status, c.responsavel || '—', dataBr(c.data_abertura),
        ]),
        // O chamado vive na tela de Suporte, com o histórico e a resposta dele.
        aoClicar: () => navigate(ROUTES.suporte),
      });
    }
    const comResponsavel = aba !== 'backlog';
    return tabela({
      aoClicar: (i) => abrirCard(lista[i].id),
      colunas: ['Card', 'Projeto', 'Prioridade', ...(comResponsavel ? ['Responsável'] : []),
        'Prazo p/ solicitante', ...(aba === 'terceira' ? ['Sprints'] : ['Prevista'])],
      linhas: lista.map((c) => [
        <span key="n" className="font-medium">{c.nome}</span>,
        c.projeto_nome,
        c.prioridade_display,
        ...(comResponsavel ? [c.responsavel_name] : []),
        <span key="p" className="flex flex-wrap items-center gap-1">
          {dataBr(c.prazo_solicitante)}
          {selo(textoDoPrazo(c.prazo_solicitante, hoje), 'bg-red-100 text-red-800')}
        </span>,
        aba === 'terceira'
          ? `${c.sprints}ª sprint`
          : <span key="f" className="flex flex-wrap items-center gap-1">
              {dataBr(c.data_fim_prevista)}
              {c.sem_data_prevista && selo('Sem data prevista', 'bg-amber-100 text-amber-800')}
            </span>,
      ]),
    });
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Capacidade</h1>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <FilterSelect options={sprints.map((s) => ({ value: String(s.id), label: s.nome }))}
          value={filtros.sprint ?? ''} onChange={(v) => mudar('sprint', v)} placeholder="Sprint" />
        <UserSelect users={usuarios} value={filtros.responsavel ?? ''}
          onChange={(v) => mudar('responsavel', v)} placeholder="Responsável" />
        <FilterSelect options={projetos.map((p) => ({ value: String(p.id), label: p.nome }))}
          value={filtros.projeto ?? ''} onChange={(v) => mudar('projeto', v)} placeholder="Projeto" />
        <FilterSelect options={CARD_AREAS} value={filtros.area ?? ''}
          onChange={(v) => mudar('area', v)} placeholder="Área" />
        <FilterSelect options={CARD_TYPES} value={filtros.tipo ?? ''}
          onChange={(v) => mudar('tipo', v)} placeholder="Tipo" />
        <FilterSelect options={CARD_PRIORITIES} value={filtros.prioridade ?? ''}
          onChange={(v) => mudar('prioridade', v)} placeholder="Prioridade" />
        <Input placeholder="Solicitante" value={filtros.solicitante ?? ''}
          onChange={(e) => mudar('solicitante', e.target.value)} />
      </div>

      {erro && <p className="text-sm text-red-600">Não foi possível carregar o calendário.</p>}

      {!cheia && calendario}
      {encaixando && (
        <EncaixePanel
          projetos={projetos}
          usuarios={usuarios}
          soltar={soltar}
          onSimulacao={setSim}
          onGravou={() => { setVersao((v) => v + 1); setSoltar(null); }}
          onFechar={() => { setEncaixando(false); setSim(null); setSoltar(null); }}
        />
      )}
      {/* Tela cheia por portal: um `fixed` dentro da página herda o transform da
          animação de entrada e deixa de cobrir a janela. */}
      {cheia && createPortal(
        <div className="fixed inset-0 z-50 overflow-auto bg-[var(--color-background)] p-4">{calendario}</div>,
        document.body,
      )}

      {arrastando && ponteiro && sim && createPortal(
        <div className="pointer-events-none fixed z-[70] rounded-lg border border-dashed border-violet-500 bg-violet-500/25 px-3 py-1.5 text-violet-800 shadow-lg backdrop-blur-sm dark:text-violet-100"
          style={{ left: ponteiro.x + 14, top: ponteiro.y + 14 }}>
          <div className="text-xs font-semibold">Novo card</div>
          <div className="text-[10px] opacity-80">
            {alvo ? textoDoAlvo(alvo.modo, alvo.dia, hojeDoCalendario, alvo.nota) : `${sim.duracao} dia(s) útil(eis) · solte na grade de um dev`}
          </div>
        </div>,
        document.body,
      )}

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-[var(--color-border)]">
          {ABAS.map((a) => (
            <button key={a.id} type="button" onClick={() => setAba(a.id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                aba === a.id ? 'border-[var(--color-primary)] font-medium' : 'border-transparent text-[var(--color-muted-foreground)]'}`}>
              {a.rotulo}
            </button>
          ))}
          {aba !== 'backlog' && (
            <div className="ml-auto w-56 pb-1">
              <UserSelect users={usuarios} value={dev} onChange={setDev} placeholder="Dev" />
            </div>
          )}
        </div>
        {abaAtual()}
      </div>

      <CardDaTabelaDialog card={aberto} onFechar={() => setAberto(null)}
        onAtualizado={() => setVersao((v) => v + 1)} usuarios={usuarios}
        retorno={retornoPara(ROUTES.capacidade, 'Capacidade')} />
    </div>
  );
}

