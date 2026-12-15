import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { corDaPrioridade } from '@/lib/capacidade';
import {
  agruparOutros, larguraDaBarra, linkParaCards, paramsDeIndicadores, percentual, rotuloDe,
  type FiltrosDeIndicadores,
} from '@/lib/indicadores';
import {
  CARD_AREAS, CARD_PRIORITIES, CARD_TYPES, cardService, type Indicadores,
} from '@/services/cardService';

type Opcao = { value: string; label: string };

/** Quantas sprints cabem no gráfico pequeno do card: mais que isso vira uma régua ilegível. */
const SPRINTS_NO_GRAFICO = 6;

/**
 * Uma coluna por sprint, na altura do valor, esticada na largura do card: é a "evolução por
 * sprint" dos números. A última sprint vem mais forte, porque é a que se compara com a anterior.
 */
function Evolucao({ itens }: { itens: { sprint: string; valor: number; texto: string }[] }) {
  if (itens.length === 0) return <div className="h-14" />;
  const recentes = itens.slice(-SPRINTS_NO_GRAFICO);
  const maior = Math.max(1, ...recentes.map((i) => i.valor));
  return (
    <div className="mt-auto flex h-14 items-end gap-1.5 pt-4">
      {recentes.map((i, n) => (
        <div key={i.sprint} title={`${i.sprint}: ${i.texto}`} className="flex h-full flex-1 flex-col justify-end">
          <div className={`rounded-t-md ${n === recentes.length - 1 ? 'bg-[var(--color-primary)]/60' : 'bg-[var(--color-primary)]/30'}`}
            style={{ height: `${Math.max(8, larguraDaBarra(i.valor, maior))}%` }} />
        </div>
      ))}
    </div>
  );
}

/** Cartão de número grande: título pequeno, o número, uma linha de contexto e a evolução embaixo. */
function Numero({ titulo, valor, contexto, aviso, onClicar, children }: {
  titulo: string; valor: string | number; contexto: string; aviso?: string;
  onClicar: () => void; children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-sm">
      <h3 className="text-sm font-medium leading-snug text-[var(--color-muted-foreground)]">{titulo}</h3>
      <button type="button" onClick={onClicar} title="Ver estes cards" className="mt-2 text-left">
        <div className="text-4xl font-bold tracking-tight">{valor}</div>
        <div className="mt-1 text-sm text-[var(--color-muted-foreground)]">{contexto}</div>
      </button>
      {aviso && <p className="mt-2 text-[11px] text-[var(--color-muted-foreground)]">{aviso}</p>}
      {children}
    </div>
  );
}

function Barras({ titulo, linhas, opcoes, onClicar, cor }: {
  titulo: string;
  linhas: { valor: string; quantidade: number; rotulo?: string }[];
  opcoes: Opcao[];
  onClicar: (valor: string) => void;
  /** Classe de fundo da barra de cada linha; sem ela, tudo na cor da marca. */
  cor?: (valor: string) => string;
}) {
  const maior = Math.max(0, ...linhas.map((l) => l.quantidade));
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-sm">
      <h3 className="mb-4 text-sm font-semibold">{titulo}</h3>
      <div className="space-y-3">
        {linhas.map((l) => {
          const outros = (l as { outros?: number }).outros;
          const rotulo = outros ? `Outros (${outros} itens)` : (l.rotulo ?? rotuloDe(opcoes, l.valor));
          const corpo = (
            <>
              <span className="w-32 shrink-0 truncate text-sm">{rotulo}</span>
              <div className="h-2.5 flex-1 rounded-full bg-[var(--color-muted)]">
                <div className={`h-2.5 rounded-full ${outros ? 'bg-[var(--color-muted-foreground)]/50' : (cor?.(l.valor) ?? 'bg-[var(--color-primary)]')}`}
                  style={{ width: `${Math.max(l.quantidade > 0 ? 3 : 0, larguraDaBarra(l.quantidade, maior))}%` }} />
              </div>
              <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums">{l.quantidade}</span>
            </>
          );
          // "Outros" junta vários valores: não há um filtro único para abrir.
          return outros ? (
            <div key={l.valor} className="flex items-center gap-3">{corpo}</div>
          ) : (
            <button key={l.valor} type="button" onClick={() => onClicar(l.valor)} title="Ver estes cards"
              className="flex w-full items-center gap-3 rounded-md text-left hover:bg-[var(--color-muted)]/40">{corpo}</button>
          );
        })}
        {linhas.length === 0 && <p className="text-xs text-[var(--color-muted-foreground)]">Sem cards neste recorte.</p>}
      </div>
    </div>
  );
}

/**
 * Indicadores novos da tela Métricas (PRD RF6), sobre os filtros do topo da página. Os números
 * vêm calculados do servidor, todos sobre o MESMO conjunto de cards. Clicar num
 * número ou numa barra abre a Tela de cards com o mesmo recorte.
 *
 * Os filtros vêm da página (`FiltrosDasMetricas`) e valem também para os gráficos antigos.
 */
export function IndicadoresDoPrd({ filtros }: { filtros: FiltrosDeIndicadores }) {
  const navigate = useNavigate();
  const [dados, setDados] = useState<Indicadores | null>(null);
  const [erro, setErro] = useState(false);

  const params = useMemo(() => paramsDeIndicadores(filtros), [filtros]);
  useEffect(() => {
    let ativo = true;
    cardService.indicadores(params)
      .then((d) => { if (ativo) { setDados(d); setErro(false); } })
      .catch(() => ativo && setErro(true));
    return () => { ativo = false; };
  }, [params]);

  const abrir = (extra: Record<string, string> = {}) => navigate(linkParaCards(filtros, extra));

  const real = dados?.solicitacoes.real;
  const previsto = dados?.solicitacoes.previsto;

  return (
    <section className="space-y-4">
      {erro && <p className="text-sm text-red-600">Não foi possível carregar os indicadores.</p>}

      {dados && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Numero titulo="Prazo ao solicitante em até 2 dias úteis"
              valor={percentual(dados.prazo_ao_solicitante.percentual)}
              contexto={`${dados.prazo_ao_solicitante.no_prazo} de ${dados.prazo_ao_solicitante.total} cards criados`}
              aviso={dados.prazo_ao_solicitante.sem_registro > 0
                ? `${dados.prazo_ao_solicitante.sem_registro} card(s) têm prazo mas são anteriores ao log e não entram na conta.`
                : undefined}
              onClicar={() => abrir()}>
              <Evolucao itens={dados.prazo_ao_solicitante.por_sprint.map((s) => ({
                sprint: s.sprint, valor: s.percentual, texto: percentual(s.percentual) }))} />
            </Numero>

            {([['Solicitações de mudança · prazo real', real], ['Solicitações de mudança · prazo previsto', previsto]] as const).map(([titulo, v]) => (
              <Numero key={titulo} titulo={titulo} valor={v?.total ?? 0}
                contexto={`${v?.aprovadas ?? 0} aprovadas · ${v?.recusadas ?? 0} recusadas`}
                onClicar={() => abrir()}>
                <Evolucao itens={(v?.por_sprint ?? []).map((s) => ({
                  sprint: s.sprint, valor: s.total, texto: `${s.total} (${s.aprovadas} aprov., ${s.recusadas} rec.)` }))} />
              </Numero>
            ))}

            <Numero titulo="Encaixes" valor={dados.encaixes.criados}
              contexto={`${dados.encaixes.empurrados} cards empurrados`} onClicar={() => abrir()}>
              <Evolucao itens={dados.encaixes.por_sprint.map((s) => ({
                sprint: s.sprint, valor: s.criados + s.empurrados, texto: `${s.criados} criados, ${s.empurrados} empurrados` }))} />
            </Numero>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Barras titulo="Cards por projeto"
              linhas={agruparOutros(dados.por_projeto.map((p) => ({ valor: String(p.projeto), quantidade: p.quantidade, rotulo: p.valor })), 6)}
              opcoes={[]} onClicar={(v) => abrir({ projeto: v })} />
            <Barras titulo="Cards por área" linhas={agruparOutros(dados.por_area, 6)} opcoes={CARD_AREAS}
              onClicar={(v) => abrir({ area: v })} />
            <Barras titulo="Cards por tipo" linhas={agruparOutros(dados.por_tipo, 6)} opcoes={CARD_TYPES}
              onClicar={(v) => abrir({ tipo: v })} />
            <Barras titulo="Cards por prioridade" linhas={dados.por_prioridade} opcoes={CARD_PRIORITIES}
              cor={(v) => corDaPrioridade(v).split(' ')[0]} onClicar={(v) => abrir({ prioridade: v })} />
          </div>
        </>
      )}
    </section>
  );
}
