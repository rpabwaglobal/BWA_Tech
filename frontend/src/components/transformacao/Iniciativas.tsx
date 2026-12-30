import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext, DragOverlay, PointerSensor, pointerWithin, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { ArrowDown, ArrowUp, KanbanSquare, List } from 'lucide-react';
import { ArrastoEstilingue } from '@/components/kanban/ArrastoEstilingue';
import { Badge } from '@/components/ui/badge';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { ANIMACAO_DE_SOLTAR_ESTILINGUE, MEDICAO_DO_ARRASTO, marcarArrastoNoDocumento } from '@/lib/arrastar';
import { readShowPriorityColorsOnKanbanCards } from '@/lib/kanbanCardDisplayPreference';
import {
  DESCOBERTA, EXIBIR, FILA, SEM_FILTRO, VAZIO, dias, filtrar, opcoesDosCards, ordenarLista, pendenciasAbertas, porPontuacao,
  textoDaNota, textoDoGanho, type ColunaDaLista, type ExibirTD, type FiltrosTD,
} from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import type { ConfiguracaoTD, EtapaTD, Iniciativa } from '@/services/transformacaoService';
import { CardArrastavel, CardResumido, PilulaDePrioridade } from './CardResumido';

/** O que a tela Iniciativas lembra ao trocar de aba, e o que a Visão geral ajusta ao abri-la. */
export type VistaTD = { filtros: FiltrosTD; fase: string; modo: 'quadro' | 'lista' };

const COLUNAS_DA_LISTA: [ColunaDaLista, string][] = [
  ['nome', 'Card'], ['solicitante', 'Solicitante'], ['etapa', 'Status'], ['prioridade', 'Prioridade'], ['pontuacao', 'Pontuação'],
  ['ganho', 'Ganho estimado'], ['prontidao', 'Prontidão'], ['pendencias', 'Pendências'], ['dias', 'Na etapa há'], ['responsavel', 'Responsável'],
];

/** Alvo na faixa do topo: solta o card em qualquer etapa, mesmo de outra fase. */
function EtapaDaFaixa({ etapa, total, limite, visivel, abrirFase }: {
  etapa: EtapaTD; total: number; limite?: number; visivel: boolean; abrirFase: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `faixa:${etapa.key}` });
  return (
    <button ref={setNodeRef} type="button" onClick={abrirFase} title={etapa.descricao}
      className={cn(
        'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--color-accent)]',
        visivel && 'font-semibold',
        isOver && 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]',
      )}>
      {etapa.curto}
      <span className="tabular-nums opacity-75">{limite ? `${total}/${limite}` : total}</span>
    </button>
  );
}

function Coluna({ etapa, cor, cards, ocupadas, filtrando, config, abrir, pode, colorido }: {
  etapa: EtapaTD; cor: string; cards: Iniciativa[]; config: ConfiguracaoTD;
  /** Vagas em uso, sem os filtros: o limite vale para todos os cards da etapa. */
  ocupadas: number; filtrando: boolean;
  abrir: (id: number) => void; pode: boolean; colorido: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `coluna:${etapa.key}` });
  const limitada = etapa.key === DESCOBERTA;
  const acima = limitada && ocupadas > config.limite_descoberta;
  return (
    <section ref={setNodeRef} aria-label={etapa.nome}
      className={cn('flex h-full min-w-[300px] flex-1 flex-col rounded-[12px] border-2 border-[var(--color-border)] bg-[var(--color-muted)]/30 transition-all duration-200',
        isOver && 'coluna-recebendo')}>
      <header className="shrink-0 border-b border-[var(--color-border)] p-[16px]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 font-semibold">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cor }} />
            <span className="truncate">{etapa.nome}</span>
          </h3>
          <Badge variant={acima ? 'destructive' : 'secondary'} className="shrink-0 text-xs tabular-nums"
            title={limitada ? `${ocupadas} de ${config.limite_descoberta} vagas em uso` : undefined}>
            {limitada && !filtrando ? `${cards.length} de ${config.limite_descoberta}` : cards.length}
          </Badge>
        </div>
        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
          {acima ? `Acima do limite de ${config.limite_descoberta}.` : etapa.descricao}
        </p>
      </header>
      <div className="min-h-0 flex-1 space-y-[8px] overflow-y-auto p-[16px]">
        {cards.map((i, n) => (
          // A animação de entrada fica no invólucro: no card, ela disputaria o `transform` do arraste.
          <div key={i.id} className="card-entra" style={{ animationDelay: `${Math.min(n, 10) * 45}ms` }}>
            <CardArrastavel ini={i} config={config} pode={pode} colorido={colorido} abrir={() => abrir(i.id)} />
          </div>
        ))}
        {cards.length === 0 && (
          <p className="py-[24px] text-center text-sm text-[var(--color-muted-foreground)]">Nenhum card</p>
        )}
      </div>
    </section>
  );
}

/** Rótulo em cima do campo, como na barra de filtros dos projetos. */
const Filtro = ({ rotulo, children, className }: { rotulo: string; children: ReactNode; className?: string }) => (
  <div className={cn('min-w-0', className)}>
    <span className="mb-[4px] block text-xs text-[var(--color-muted-foreground)]">{rotulo}</span>
    {children}
  </div>
);

/** O quadro da TD: uma fase por vez, com a contagem de todas as etapas no topo (RF-01). */
export function Iniciativas({ lista, config, vista, mudarVista, emTransito, abrir, mover }: {
  lista: Iniciativa[]; config: ConfiguracaoTD;
  vista: VistaTD; mudarVista: (p: Partial<VistaTD>) => void;
  /** Card solto numa etapa, esperando a resposta: já aparece no destino, e volta se for recusado. */
  emTransito: { id: number; destino: string } | null;
  abrir: (id: number) => void; mover: (ini: Iniciativa, destino: string) => void;
}) {
  const { filtros, fase, modo } = vista;
  const [ordem, setOrdem] = useState<{ coluna: ColunaDaLista; crescente: boolean }>({ coluna: 'etapa', crescente: true });
  const [arrastando, setArrastando] = useState<Iniciativa | null>(null);
  const [colorido] = useState(readShowPriorityColorsOnKanbanCards);
  // 4px de folga, como nos outros quadros: clicar para abrir não pode virar um arraste.
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const visiveis = useMemo(() => filtrar(lista, filtros), [lista, filtros]);
  const porEtapa = useMemo(() => {
    const m = new Map<string, Iniciativa[]>(config.etapas.map((e) => [e.key, []]));
    for (const i of visiveis) m.get(emTransito?.id === i.id ? emTransito.destino : i.etapa)?.push(i);
    for (const [k, v] of m) v.sort(k === FILA ? porPontuacao : (a, b) => a.etapa_desde.localeCompare(b.etapa_desde));
    return m;
  }, [visiveis, config.etapas, emTransito]);
  const linhas = useMemo(
    () => ordenarLista(visiveis, ordem.coluna, ordem.crescente, config.etapas.map((e) => e.key), config.opcoes.prioridade.map((p) => p.value)),
    [visiveis, ordem, config]);
  const opcoes = useMemo(() => ({
    solicitante: opcoesDosCards(lista, (i) => [i.solicitante_nome, i.solicitante_nome], 'Sem solicitante'),
    responsavel: opcoesDosCards(lista, (i) => [String(i.responsavel ?? ''), i.responsavel_nome], 'Sem responsável'),
    prioridade: opcoesDosCards(lista, (i) => [i.prioridade, i.prioridade_nome], 'A definir'),
    retorno: [...config.opcoes.tipos_retorno, ...(lista.some((i) => !i.tipos_retorno.length) ? [{ value: VAZIO, label: 'Sem tipo de retorno' }] : [])],
  }), [lista, config.opcoes.tipos_retorno]);
  const ocupadas = lista.filter((i) => i.etapa === DESCOBERTA).length;
  const mudar = (p: Partial<FiltrosTD>) => mudarVista({ filtros: { ...filtros, ...p } });
  const filtrando = JSON.stringify(filtros) !== JSON.stringify(SEM_FILTRO);
  const cor = (id: string) => config.fases.find((f) => f.id === id)?.cor ?? '#9a96a8';
  const largar = () => { setArrastando(null); marcarArrastoNoDocumento(false); };

  return (
    <DndContext sensors={sensores} collisionDetection={pointerWithin} measuring={MEDICAO_DO_ARRASTO}
      onDragStart={(e) => { setArrastando(lista.find((i) => String(i.id) === e.active.id) ?? null); marcarArrastoNoDocumento(true); }}
      onDragCancel={largar}
      onDragEnd={(e) => {
        const ini = arrastando;
        largar();
        const destino = e.over ? String(e.over.id).split(':')[1] : '';
        if (ini && destino && destino !== ini.etapa) mover(ini, destino);
      }}>
      <div className="flex h-full min-h-0 flex-col gap-4">
        <div className="grid shrink-0 grid-cols-2 items-end gap-3 md:grid-cols-3 xl:grid-cols-[minmax(200px,1.6fr)_repeat(5,minmax(0,1fr))_auto]">
          <Filtro rotulo="Buscar cards" className="col-span-2 md:col-span-1">
            <Input className="h-10" placeholder="Nome, solicitante, contato, responsável…" value={filtros.busca}
              aria-label="Buscar cards" onChange={(e) => mudar({ busca: e.target.value })} />
          </Filtro>
          <Filtro rotulo="Solicitante">
            <FilterSelect placeholder="Todos" value={filtros.solicitante} options={opcoes.solicitante} onChange={(v) => mudar({ solicitante: v })} />
          </Filtro>
          <Filtro rotulo="Tipo de retorno">
            <FilterSelect placeholder="Todos" value={filtros.retorno} options={opcoes.retorno} onChange={(v) => mudar({ retorno: v })} />
          </Filtro>
          <Filtro rotulo="Prioridade">
            <FilterSelect placeholder="Todas" value={filtros.prioridade} options={opcoes.prioridade} onChange={(v) => mudar({ prioridade: v })} />
          </Filtro>
          <Filtro rotulo="Responsável">
            <FilterSelect placeholder="Todos" value={filtros.responsavel} options={opcoes.responsavel} onChange={(v) => mudar({ responsavel: v })} />
          </Filtro>
          <Filtro rotulo="Exibir">
            <FilterSelect placeholder="Todos" value={filtros.exibir} options={EXIBIR} onChange={(v) => mudar({ exibir: v as ExibirTD })} />
          </Filtro>
          <div className="flex h-10 w-fit rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-[2px]" role="group" aria-label="Visão">
            {([['quadro', 'Quadro', KanbanSquare], ['lista', 'Lista', List]] as const).map(([id, nome, Icone]) => (
              <button key={id} type="button" aria-pressed={modo === id} onClick={() => mudarVista({ modo: id })}
                className={cn('flex items-center gap-1.5 rounded px-3 text-sm transition-colors', modo === id
                  ? 'bg-[var(--color-primary)] font-medium text-[var(--color-primary-foreground)]' : 'hover:bg-[var(--color-accent)]')}>
                <Icone className="h-4 w-4" />{nome}
              </button>
            ))}
          </div>
        </div>
        {filtrando && (
          <div className="flex shrink-0 items-center gap-3 text-sm text-[var(--color-muted-foreground)]">
            {visiveis.length} de {lista.length} cards
            <button type="button" className="font-medium text-[var(--color-primary)] underline-offset-4 hover:underline"
              onClick={() => mudarVista({ filtros: SEM_FILTRO })}>Limpar filtros</button>
          </div>
        )}

        {modo === 'quadro' && (
        <div className="flex shrink-0 gap-2 overflow-x-auto">
          {config.fases.map((f) => {
            const etapas = config.etapas.filter((e) => e.fase === f.id);
            const total = etapas.reduce((n, e) => n + (porEtapa.get(e.key)?.length ?? 0), 0);
            const ativa = fase === f.id;
            return (
              <div key={f.id}
                className={cn('min-w-fit flex-1 rounded-xl border bg-[var(--color-card)] p-2',
                  ativa ? 'border-[var(--color-foreground)]/30 shadow-sm' : 'border-[var(--color-border)]')}>
                <button type="button" onClick={() => mudarVista({ fase: f.id })} aria-pressed={ativa}
                  className="flex w-full items-center gap-2 px-2 pb-1 text-sm font-semibold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: f.cor }} />
                  {f.id}
                  <span className="ml-auto tabular-nums text-[var(--color-muted-foreground)]">{total}</span>
                </button>
                <div className="flex">
                  {etapas.map((e) => (
                    <EtapaDaFaixa key={e.key} etapa={e} total={porEtapa.get(e.key)?.length ?? 0} visivel={ativa}
                      limite={e.key === DESCOBERTA && !filtrando ? config.limite_descoberta : undefined}
                      abrirFase={() => mudarVista({ fase: f.id })} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        )}

        {modo === 'quadro' ? (
          <div className="flex min-h-0 flex-1 -m-[5px] gap-[16px] overflow-x-auto p-[5px]">
            {config.etapas.filter((e) => e.fase === fase).map((e) => (
              <Coluna key={e.key} etapa={e} cor={cor(e.fase)} cards={porEtapa.get(e.key) ?? []}
                ocupadas={ocupadas} filtrando={filtrando} config={config} abrir={abrir} pode={config.pode_editar} colorido={colorido} />
            ))}
          </div>
        ) : (
          <div className="min-h-0 overflow-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-sm">
            <table className="w-full min-w-[1240px] text-sm">
              <thead className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-left">
                <tr>{COLUNAS_DA_LISTA.map(([id, nome]) => (
                  <th key={id} aria-sort={ordem.coluna !== id ? undefined : ordem.crescente ? 'ascending' : 'descending'}
                    className="whitespace-nowrap px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                    <button type="button" className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-[var(--color-foreground)]"
                      onClick={() => setOrdem((o) => ({ coluna: id, crescente: o.coluna === id ? !o.crescente : true }))}>
                      {nome}
                      {ordem.coluna === id && (ordem.crescente ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                    </button>
                  </th>))}</tr>
              </thead>
              <tbody>
                {linhas.map((i) => (
                  <tr key={i.id} onClick={() => abrir(i.id)}
                    className="cursor-pointer border-t border-[var(--color-border)]/60 transition-colors hover:bg-[var(--color-accent)]">
                    <td className="min-w-[260px] px-4 py-2.5 font-medium">
                      <button type="button" className="text-left hover:underline">{i.nome}</button>
                      {i.bloqueio && <span className="ml-2 whitespace-nowrap text-xs font-medium text-red-700 dark:text-red-300">Bloqueado há {dias(i.bloqueio.dias)}</span>}
                    </td>
                    <td className="px-4 py-2.5">{i.solicitante_nome || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">{i.etapa_nome}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">{i.prioridade ? <PilulaDePrioridade ini={i} /> : '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{textoDaNota(i.pontuacao) || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">{textoDoGanho(i) || '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{i.prontidao.atendidos}/{i.prontidao.total}</td>
                    <td className="px-4 py-2.5 tabular-nums">{pendenciasAbertas(i).length}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{dias(i.dias_na_etapa)}</td>
                    <td className="px-4 py-2.5">{i.responsavel_nome || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visiveis.length === 0 && (
              <p className="p-6 text-center text-sm text-[var(--color-muted-foreground)]">Nenhuma iniciativa com esses filtros.</p>
            )}
          </div>
        )}
      </div>
      {/* No body: a animação de entrada da página usa transform, e um `fixed` dentro
          dela deixa de seguir a janela. */}
      {createPortal(
        // Abaixo dos diálogos: soltar pode abrir um, e o card em voo passaria por cima dele.
        <DragOverlay dropAnimation={ANIMACAO_DE_SOLTAR_ESTILINGUE} zIndex={40} className="pointer-events-none">
          {arrastando && (
            <ArrastoEstilingue>
              <CardResumido ini={arrastando} config={config} colorido={colorido}
                className="shadow-[0_16px_34px_rgba(30,25,45,.3)]" />
            </ArrastoEstilingue>
          )}
        </DragOverlay>, document.body)}
    </DndContext>
  );
}
