import { useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, Info, ShieldAlert, TriangleAlert } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { NumeroCrescente } from '@/components/NumeroCrescente';
import { corDaPrioridade } from '@/lib/priorityColors';
import { VAZIO, agruparIguais, dias, textoDaNota, textoDaRevisao } from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import { alertas, fluxo, resumo, riscos, valor, type Alerta, type Destino } from '@/lib/visaoGeral';
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import { TOM, pilula, tomDaRevisao, tomDosDias } from './tons';

const PARTES = [['resumo', 'Resumo'], ['valor', 'Valor'], ['fluxo', 'Fluxo'], ['riscos', 'Riscos']] as const;
type Parte = (typeof PARTES)[number][0];
type Props = { lista: Iniciativa[]; config: ConfiguracaoTD; ir: (d: Destino) => void };

const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const suave = 'text-[var(--color-muted-foreground)]';
const clicavel = 'rounded-md text-left transition-colors hover:bg-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]';

/** A primeira aba da TD (RF-44): cada número abre o card, a etapa ou a lista de onde saiu. */
export function VisaoGeral(props: Props) {
  const [parte, setParte] = useState<Parte>('resumo');
  return (
    <div className="space-y-[16px]">
      <div role="group" aria-label="Parte da visão geral"
        className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-[2px]">
        {PARTES.map(([id, nome]) => (
          <button key={id} type="button" aria-pressed={parte === id} onClick={() => setParte(id)}
            className={cn('rounded px-3 py-1.5 text-sm transition-colors', parte === id
              ? 'bg-[var(--color-primary)] font-medium text-[var(--color-primary-foreground)]' : 'hover:bg-[var(--color-accent)]')}>{nome}</button>
        ))}
      </div>
      {parte === 'resumo' && <Resumo {...props} />}
      {parte === 'valor' && <Valor {...props} />}
      {parte === 'fluxo' && <Fluxo {...props} />}
      {parte === 'riscos' && <Riscos {...props} />}
    </div>
  );
}

// ── Peças ─────────────────────────────────────────────────────────────────────

function Numero({ rotulo, valor: v, unidade, detalhe, onClick, tom }: {
  rotulo: string; valor: number | null; unidade?: string; detalhe: string; onClick?: () => void; tom?: 'bom' | 'alerta';
}) {
  const conteudo = (
    <>
      <span className={cn('block text-sm font-medium', suave)}>{rotulo}</span>
      <span className={cn('mt-2 block text-2xl font-bold tabular-nums',
        tom === 'bom' && 'text-emerald-700 dark:text-emerald-300', tom === 'alerta' && 'text-red-700 dark:text-red-300')}>
        {v === null ? '—' : Number.isInteger(v) ? <NumeroCrescente valor={v} /> : num(v)}
        {unidade && v !== null && <span className={cn('ml-1 text-sm font-normal', suave)}>{unidade}</span>}
      </span>
      <span className={cn('mt-1 block text-xs', suave)}>{detalhe}</span>
    </>
  );
  const base = 'block h-full w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 text-left shadow';
  return onClick
    ? <button type="button" onClick={onClick} className={cn(base, 'transition-colors hover:border-[var(--color-primary)]/50 hover:bg-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]')}>{conteudo}</button>
    : <div className={base}>{conteudo}</div>;
}

function Bloco({ titulo, detalhe, children, className }: {
  titulo: string; detalhe?: string; children: ReactNode; className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="p-5 pb-4">
        <CardTitle className="text-base">{titulo}</CardTitle>
        {detalhe && <CardDescription className="text-xs">{detalhe}</CardDescription>}
      </CardHeader>
      <CardContent className="p-5 pt-0">{children}</CardContent>
    </Card>
  );
}

const Vazio = ({ children }: { children: ReactNode }) => <p className={cn('py-6 text-center text-sm', suave)}>{children}</p>;

/** Uma barra com nome e número; `partes` empilha mais de um valor na mesma barra. */
function Barra({ nome, texto, partes, maximo, onClick }: {
  nome: string; texto: string; maximo: number; onClick?: () => void;
  partes: { id: string; valor: number; cor: string; nome?: string }[];
}) {
  const dica = [nome, ...partes.filter((p) => p.nome && p.valor > 0).map((p) => `${p.nome}: ${num(p.valor)}`)].join('\n');
  const conteudo = (
    <>
      <span className="w-32 shrink-0 truncate text-sm sm:w-44">{nome}</span>
      <span className="flex h-2.5 min-w-0 flex-1 gap-0.5">
        {partes.filter((p) => p.valor > 0).map((p) => (
          <span key={p.id} className="h-full last:rounded-r"
            style={{ width: `${(p.valor / Math.max(1, maximo)) * 100}%`, backgroundColor: p.cor }} />
        ))}
      </span>
      <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums">{texto}</span>
    </>
  );
  const linha = 'flex w-full items-center gap-3 px-2 py-1.5';
  return onClick
    ? <button type="button" title={dica} onClick={onClick} className={cn(linha, clicavel)}>{conteudo}</button>
    : <div title={dica} className={linha}>{conteudo}</div>;
}

const Legenda = ({ itens }: { itens: { nome: string; cor: string }[] }) => (
  <div className={cn('mb-3 flex flex-wrap gap-x-4 gap-y-1 px-2 text-xs', suave)}>
    {itens.map((i) => (
      <span key={i.nome} className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: i.cor }} />{i.nome}
      </span>
    ))}
  </div>
);

const celula = 'px-4 py-2.5';
function Tabela({ colunas, children, vazio }: { colunas: string[]; children: ReactNode; vazio: string | null }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-b border-[var(--color-border)] text-left">
          <tr>{colunas.map((c) => (
            <th key={c} className={cn('whitespace-nowrap px-4 py-3 text-[11px] font-semibold uppercase tracking-wider', suave)}>{c}</th>
          ))}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {vazio && <Vazio>{vazio}</Vazio>}
    </div>
  );
}

// ── Resumo ────────────────────────────────────────────────────────────────────

const ICONE: Record<Alerta['nivel'], { Icone: typeof Info; cor: string; nome: string }> = {
  critico: { Icone: CircleAlert, cor: 'text-red-700 dark:text-red-300', nome: 'Crítico' },
  atencao: { Icone: TriangleAlert, cor: 'text-amber-700 dark:text-amber-300', nome: 'Atenção' },
  info: { Icone: Info, cor: 'text-[var(--color-primary)]', nome: 'Informação' },
};

function Resumo({ lista, config, ir }: Props) {
  const r = useMemo(() => resumo(lista, config), [lista, config]);
  const avisos = useMemo(() => alertas(lista, config), [lista, config]);
  const fases = config.fases.filter((f) => f.id !== 'Saída');
  const maior = Math.max(1, ...config.etapas.filter((e) => e.fase !== 'Saída').map((e) => r.porEtapa.get(e.key) ?? 0));
  const maiorSolicitante = Math.max(1, ...r.porSolicitante.map((s) => s.total));
  return (
    <div className="space-y-[16px]">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Numero rotulo="Cards ativos" valor={r.ativos} detalhe={`${r.emDescoberta} em descoberta, limite de ${config.limite_descoberta}`}
          onClick={() => ir({ filtros: { exibir: 'ativos' } })} />
        <Numero rotulo="Ganho em andamento" valor={r.horasEmAndamento} unidade="h/mês" detalhe="Estimado, ainda não entregue"
          onClick={() => ir({ filtros: { exibir: 'ativos' } })} />
        <Numero rotulo="Ganho realizado" valor={r.horasRealizadas} unidade="h/mês" tom="bom"
          detalhe={`De ${num(r.horasImplantadas)} h/mês estimadas nas implantadas`} onClick={() => ir({ fase: 'Valor' })} />
        <Numero rotulo="Esperando terceiros" valor={r.abertos} tom={r.abertos ? 'alerta' : undefined}
          detalhe={r.abertos ? `O mais antigo há ${dias(r.maisAntigo)}` : 'Nada bloqueado nem pendente'} onClick={() => ir({ tela: 'bloqueios' })} />
      </div>

      <Bloco titulo="Cards por etapa" detalhe="Clique numa etapa para abrir a fase no quadro">
        <div className="flex gap-6 overflow-x-auto pb-1">
          {fases.map((f) => {
            const etapas = config.etapas.filter((e) => e.fase === f.id);
            return (
              <div key={f.id} style={{ flexGrow: etapas.length }} className="min-w-fit basis-0">
                <div className="mb-2 flex items-center gap-2 border-b border-[var(--color-border)] px-1 pb-2 text-sm font-semibold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: f.cor }} />{f.id}
                  <span className={cn('ml-auto tabular-nums', suave)}>{etapas.reduce((t, e) => t + (r.porEtapa.get(e.key) ?? 0), 0)}</span>
                </div>
                <div className="flex gap-1">
                  {etapas.map((e) => {
                    const n = r.porEtapa.get(e.key) ?? 0;
                    return (
                      <button key={e.key} type="button" title={`${e.nome}: ${n}`} aria-label={`${e.nome}: ${n} card(s)`}
                        onClick={() => ir({ fase: f.id })} className={cn('min-w-[84px] flex-1 px-1 py-2 text-center', clicavel, 'text-center')}>
                        <span className="flex h-24 flex-col items-center justify-end">
                          <span className="mb-1 text-sm font-semibold tabular-nums">{n}</span>
                          <span className="w-6 rounded-t" style={{ height: `${(n / maior) * 72}px`, backgroundColor: f.cor }} />
                        </span>
                        <span className="block h-px bg-[var(--color-border)]" />
                        <span className={cn('mt-1.5 block text-xs', suave)}>{e.curto}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Bloco>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Bloco titulo="Precisa de atenção" detalhe={avisos.length ? `${avisos.length} ${avisos.length === 1 ? 'item' : 'itens'}, do mais grave ao menos` : undefined}>
          {avisos.length === 0 ? <Vazio>Nada pendente.</Vazio> : (
            <ul className="-mx-2 max-h-[420px] divide-y divide-[var(--color-border)]/60 overflow-y-auto">
              {avisos.map((a) => {
                const { Icone, cor, nome } = ICONE[a.nivel];
                return (
                  <li key={a.titulo + a.detalhe}>
                    <button type="button" onClick={() => ir(a.destino)} className={cn('flex w-full items-start gap-3 px-2 py-2.5', clicavel)}>
                      <Icone className={cn('mt-0.5 h-4 w-4 shrink-0', cor)} aria-label={nome} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{a.titulo}</span>
                        <span className={cn('block text-xs', suave)}>{a.detalhe}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Bloco>
        <Bloco titulo="Cards por solicitante" detalhe="Por fase, sem os inviabilizados">
          <Legenda itens={fases.map((f) => ({ nome: f.id, cor: f.cor }))} />
          {r.porSolicitante.length === 0 && <Vazio>Nenhum card no funil.</Vazio>}
          <div className="-mx-2">
            {r.porSolicitante.map((s) => (
              <Barra key={s.nome} nome={s.nome || 'Sem solicitante'} texto={String(s.total)} maximo={maiorSolicitante}
                partes={fases.map((f) => ({ id: f.id, nome: f.id, valor: s.fases[f.id] ?? 0, cor: f.cor }))}
                onClick={() => ir({ filtros: { solicitante: s.nome || VAZIO, exibir: 'no_funil' } })} />
            ))}
          </div>
        </Bloco>
      </div>
    </div>
  );
}

// ── Valor ─────────────────────────────────────────────────────────────────────

function Valor({ lista, config, ir }: Props) {
  const v = useMemo(() => valor(lista), [lista]);
  const base = (k: string) => config.opcoes.base_estimativa.find((o) => o.value === k)?.label ?? '—';
  const roxo = 'var(--color-primary)';
  const linhas = (mapa: Map<string, number>, opcoes: { value: string; label: string }[], semValor: string) => {
    const conhecidas = opcoes.filter((o) => mapa.has(o.value));
    const antigas = [...mapa.keys()].filter((k) => k && !opcoes.some((o) => o.value === k))
      .map((k) => ({ value: k, label: `${lista.find((i) => i.prioridade === k)?.prioridade_nome ?? k} (antiga)` }));
    return [...conhecidas, ...antigas, ...(mapa.has('') ? [{ value: '', label: semValor }] : [])]
      .map((o) => ({ ...o, total: mapa.get(o.value) ?? 0 }));
  };
  const prioridades = linhas(v.porPrioridade, config.opcoes.prioridade, 'A definir');
  const retornos = linhas(v.porRetorno, config.opcoes.tipos_retorno, 'Sem tipo de retorno').sort((a, b) => b.total - a.total);
  return (
    <div className="space-y-[16px]">
      <div className="grid gap-4 md:grid-cols-3">
        <Numero rotulo="Estimado no portfólio" valor={v.horasEmAndamento} unidade="h/mês" detalhe="Da entrada até a homologação"
          onClick={() => ir({ filtros: { exibir: 'ativos' } })} />
        <Numero rotulo="Estimado nas implantadas" valor={v.horasImplantadas} unidade="h/mês"
          detalhe={`${v.emUso.length} ${v.emUso.length === 1 ? 'card em uso' : 'cards em uso'}`} onClick={() => ir({ fase: 'Valor' })} />
        <Numero rotulo="Realizado" valor={v.horasRealizadas} unidade="h/mês" tom="bom" onClick={() => ir({ fase: 'Valor' })}
          detalhe={v.percentual === null ? 'Nenhum ganho medido ainda' : `${v.percentual}% do estimado nos cards já medidos`} />
      </div>

      <Tabela colunas={['Card', 'Solicitante', 'Base da estimativa', 'Estimado', 'Realizado', 'Desvio', 'Revisão']}
        vazio={v.emUso.length === 0 ? 'Nenhum card implantado ainda.' : null}>
        {v.emUso.map((i) => (
          <tr key={i.id} onClick={() => ir({ card: i.id, aba: 'valor' })}
            className="cursor-pointer border-t border-[var(--color-border)]/60 first:border-t-0 hover:bg-[var(--color-accent)]">
            <td className={cn(celula, 'font-medium')}><button type="button" className="text-left hover:underline">{i.nome}</button></td>
            <td className={celula}>{i.solicitante_nome || '—'}</td>
            <td className={celula}>{base(i.base_estimativa)}</td>
            <td className={cn(celula, 'whitespace-nowrap tabular-nums')}>{i.horas_mes === null ? '—' : `${num(i.horas_mes)} h/mês`}</td>
            <td className={cn(celula, 'whitespace-nowrap tabular-nums')}>{i.horas_medidas === null ? '—' : `${num(i.horas_medidas)} h/mês`}</td>
            <td className={celula}>{i.desvio_percentual === null ? '—' : (
              <span className={cn(pilula, 'tabular-nums', i.desvio_percentual < -25 ? TOM.ruim : i.desvio_percentual < 0 ? TOM.atencao : TOM.bom)}>
                {i.desvio_percentual > 0 && '+'}{i.desvio_percentual}%</span>)}</td>
            <td className={celula}>{i.revisao ? <span className={cn(pilula, tomDaRevisao(i))}>{textoDaRevisao(i)}</span> : '—'}</td>
          </tr>
        ))}
      </Tabela>

      <div className="grid items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Bloco titulo="Valor e esforço" detalhe="Cards ativos com pontuação. Clique num ponto para abrir o card.">
          {v.matriz.length === 0 ? <Vazio>Nenhum card ativo com as cinco notas.</Vazio> : <Matriz pontos={v.matriz} abrir={(id) => ir({ card: id, aba: 'valor' })} />}
        </Bloco>
        <div className="space-y-[16px]">
          <Bloco titulo="Cards por prioridade" detalhe="Só os ativos">
            {prioridades.length === 0 && <Vazio>Nenhum card ativo.</Vazio>}
            <div className="-mx-2">
              {prioridades.map((p) => (
                <Barra key={p.value} nome={p.label} texto={String(p.total)} maximo={Math.max(...prioridades.map((x) => x.total))}
                  partes={[{ id: 'p', valor: p.total, cor: corDaPrioridade(p.value) }]}
                  onClick={() => ir({ filtros: { prioridade: p.value || VAZIO, exibir: 'ativos' } })} />
              ))}
            </div>
          </Bloco>
          <Bloco titulo="Cards por tipo de retorno" detalhe="Só os ativos. Um card pode ter mais de um tipo.">
            {retornos.length === 0 && <Vazio>Nenhum card ativo.</Vazio>}
            <div className="-mx-2">
              {retornos.map((x) => (
                <Barra key={x.value} nome={x.label} texto={String(x.total)} maximo={retornos[0].total}
                  partes={[{ id: 'r', valor: x.total, cor: roxo }]}
                  onClick={() => ir({ filtros: { retorno: x.value || VAZIO, exibir: 'ativos' } })} />
              ))}
            </div>
          </Bloco>
        </div>
      </div>
    </div>
  );
}

/** Soma de valor, urgência e risco (3 a 15) por esforço. Cards na mesma posição viram
 *  pontos lado a lado, para nenhum ficar escondido debaixo do outro. */
function Matriz({ pontos, abrir }: { pontos: ReturnType<typeof valor>['matriz']; abrir: (id: number) => void }) {
  const ESFORCOS = ['P', 'M', 'G', 'GG'];
  const [L, A, esq, dir, topo, base] = [640, 340, 56, 16, 12, 48];
  const larg = (L - esq - dir) / 4, alt = A - topo - base;
  const x = (e: string) => esq + (ESFORCOS.indexOf(e) + 0.5) * larg;
  const y = (soma: number) => topo + alt - ((soma - 3) / 12) * (alt - 84) - 42;
  const grupos = agruparIguais(pontos, (p) => `${p.esforco}:${p.soma}`);
  const meioX = esq + larg * 2, meioY = topo + alt / 2;
  const rotulo = 'fill-[var(--color-muted-foreground)] text-[12px]';
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${L} ${A}`} className="w-full min-w-[480px]" role="group" aria-label="Matriz de valor por esforço">
        <rect x={esq} y={topo} width={L - esq - dir} height={alt} rx={8} className="fill-[var(--color-muted)]/40" />
        <line x1={meioX} x2={meioX} y1={topo} y2={topo + alt} className="stroke-[var(--color-border)]" />
        <line x1={esq} x2={L - dir} y1={meioY} y2={meioY} className="stroke-[var(--color-border)]" />
        {([['Ganhos rápidos', esq + 10, topo + 18, 'start'], ['Grandes apostas', L - dir - 10, topo + 18, 'end'],
          ['Ajustes', esq + 10, topo + alt - 10, 'start'], ['Rever', L - dir - 10, topo + alt - 10, 'end']] as const).map(([t, tx, ty, ancora]) => (
          <text key={t} x={tx} y={ty} textAnchor={ancora} className={cn(rotulo, 'font-semibold')}>{t}</text>
        ))}
        {ESFORCOS.map((e) => <text key={e} x={x(e)} y={A - 28} textAnchor="middle" className={rotulo}>{e}</text>)}
        <text x={(L + esq) / 2} y={A - 8} textAnchor="middle" className={rotulo}>Esforço</text>
        <text transform={`translate(12 ${topo + alt / 2}) rotate(-90)`} textAnchor="middle" className={rotulo}>Valor + urgência + risco</text>
        {[3, 9, 15].map((n) => <text key={n} x={esq - 8} y={y(n) + 4} textAnchor="end" className={rotulo}>{n}</text>)}
        {grupos.flatMap((g) => {
          return g.map((p, n) => {
            // Até seis por linha; o resto desce, sem sair da coluna do esforço.
            const naLinha = Math.min(6, g.length - Math.floor(n / 6) * 6);
            const cx = x(p.esforco) + ((n % 6) - (naLinha - 1) / 2) * 20;
            const cy = y(p.soma) + Math.floor(n / 6) * 20;
            const texto = `${p.ini.nome}, pontuação ${textoDaNota(p.ini.pontuacao)}`;
            return (
              <g key={p.ini.id} role="button" tabIndex={0} aria-label={texto} onClick={() => abrir(p.ini.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(p.ini.id); } }}
                className="cursor-pointer outline-none [&:focus-visible>circle:last-of-type]:stroke-[var(--color-foreground)] [&:hover>circle:last-of-type]:opacity-75">
                <title>{texto}</title>
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <circle cx={cx} cy={cy} r={8} strokeWidth={2}
                  className="fill-[var(--color-primary)] stroke-[var(--color-card)]" />
              </g>
            );
          });
        })}
      </svg>
    </div>
  );
}

// ── Fluxo ─────────────────────────────────────────────────────────────────────

function Fluxo({ lista, config, ir }: Props) {
  // A hora de "agora" é a da carga dos cards: recalcular a cada render mudaria os números sozinhos.
  const f = useMemo(() => fluxo(lista), [lista]);
  const etapas = config.etapas.filter((e) => e.fase !== 'Saída' && e.nome !== 'Valor confirmado');
  const maior = Math.max(1, ...etapas.map((e) => f.porEtapa.get(e.key) ?? 0));
  const cor = (fase: string) => config.fases.find((x) => x.id === fase)?.cor ?? '';
  const semDados = 'Nenhum card fez este trecho ainda';
  return (
    <div className="space-y-[16px]">
      <div className="grid gap-4 md:grid-cols-3">
        <Numero rotulo="Da entrada à passagem" valor={f.ateAPassagem} unidade="dias" detalhe={f.ateAPassagem === null ? semDados : 'Até a demanda chegar aos devs'}
          onClick={() => ir({ fase: 'Descoberta' })} />
        <Numero rotulo="Da passagem à implantação" valor={f.ateAImplantacao} unidade="dias" detalhe={f.ateAImplantacao === null ? semDados : 'Construção e homologação'}
          onClick={() => ir({ fase: 'Entrega' })} />
        <Numero rotulo="Da entrada ao valor" valor={f.ateOValor} unidade="dias" detalhe={f.ateOValor === null ? semDados : 'Até o ganho ser confirmado'}
          onClick={() => ir({ fase: 'Valor' })} />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Bloco titulo="Tempo médio por etapa" detalhe="Em dias, contando também quem ainda está nela. Nos cards migrados, conta da etapa em que chegaram.">
          <Legenda itens={config.fases.filter((x) => x.id !== 'Saída').map((x) => ({ nome: x.id, cor: x.cor }))} />
          <div className="-mx-2">
            {etapas.map((e) => {
              const m = f.porEtapa.get(e.key) ?? null;
              return <Barra key={e.key} nome={e.nome} texto={m === null ? '—' : num(m)} maximo={maior}
                partes={[{ id: 'm', valor: m ?? 0, cor: cor(e.fase) }]} onClick={() => ir({ fase: e.fase })} />;
            })}
          </div>
        </Bloco>
        <Bloco titulo="Prontidão para a passagem" detalhe="Checklist dos cards em descoberta. O desconsiderado conta como atendido.">
          <Legenda itens={[{ nome: 'Atendido', cor: '#4d8f1f' }, { nome: 'Parcial', cor: '#c27c0e' }]} />
          {f.prontidao.length === 0 && <Vazio>Nenhum card em descoberta.</Vazio>}
          <div className="-mx-2">
            {f.prontidao.map((p) => (
              <Barra key={p.ini.id} nome={p.ini.nome} texto={`${p.atendidos}/${p.total}`} maximo={p.total}
                partes={[{ id: 'a', nome: 'Atendido', valor: p.atendidos, cor: '#4d8f1f' }, { id: 'p', nome: 'Parcial', valor: p.parciais, cor: '#c27c0e' }]}
                onClick={() => ir({ card: p.ini.id, aba: 'descoberta' })} />
            ))}
          </div>
        </Bloco>
      </div>
    </div>
  );
}

// ── Riscos ────────────────────────────────────────────────────────────────────

function Riscos({ lista, config, ir }: Props) {
  const r = useMemo(() => riscos(lista), [lista]);
  const rotulo = (campo: string, v: string) => config.opcoes[campo].find((o) => o.value === v)?.label ?? '';
  const motivos = [...r.porMotivo].map(([k, n]) => ({ k, n, nome: rotulo('motivo_inviabilizacao', k) || 'Motivo não registrado' }))
    .sort((a, b) => b.n - a.n);
  return (
    <div className="space-y-[16px]">
      <Tabela colunas={['Esperando resposta de', 'Itens', 'Mais antigo', 'Cards']}
        vazio={r.porResponsavel.length === 0 ? 'Nenhum item aberto.' : null}>
        {r.porResponsavel.map((x) => (
          <tr key={x.nome} className="border-t border-[var(--color-border)]/60 first:border-t-0">
            <td className={cn(celula, 'font-medium')}>
              <button type="button" className="text-left hover:underline" onClick={() => ir({ tela: 'bloqueios' })}>{x.nome}</button></td>
            <td className={cn(celula, 'tabular-nums')}>{x.itens}</td>
            <td className={celula}><span className={cn(pilula, 'tabular-nums', tomDosDias(x.dias))}>{dias(x.dias)}</span></td>
            <td className={celula}>
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {x.cards.map((c) => (
                  <button key={c.id} type="button" className="text-left underline-offset-4 hover:underline" onClick={() => ir({ card: c.id })}>{c.nome}</button>
                ))}
              </span>
            </td>
          </tr>
        ))}
      </Tabela>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Bloco titulo="Cards com dados sensíveis" detalhe={`${r.sensiveis.length} ${r.sensiveis.length === 1 ? 'pede' : 'pedem'} cuidado de LGPD`}>
          {r.sensiveis.length === 0 && <Vazio>Nenhum card marcado com dados sensíveis.</Vazio>}
          <div className="-mx-2">
            {r.sensiveis.map((i) => (
              <button key={i.id} type="button" onClick={() => ir({ card: i.id })} className={cn('flex w-full items-start gap-3 px-2 py-2', clicavel)}>
                <ShieldAlert className={cn('mt-0.5 h-4 w-4 shrink-0', suave)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{i.nome}</span>
                  <span className={cn('block text-xs', suave)}>{rotulo('dados_sensiveis', i.dados_sensiveis).replace('Sim, ', 'Dado ')} · {i.etapa_nome}</span>
                </span>
              </button>
            ))}
          </div>
        </Bloco>
        <Bloco titulo="Inviabilizados por motivo">
          {motivos.length === 0 && <Vazio>Nenhum card inviabilizado.</Vazio>}
          <div className="-mx-2">
            {motivos.map((m) => (
              <Barra key={m.k} nome={m.nome} texto={String(m.n)} maximo={motivos[0].n}
                partes={[{ id: 'm', valor: m.n, cor: '#8a8699' }]} onClick={() => ir({ fase: 'Saída' })} />
            ))}
          </div>
        </Bloco>
      </div>
    </div>
  );
}
