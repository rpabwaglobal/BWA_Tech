import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronDown, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { UserSelect } from '@/components/ui/user-select';
import { CardDaTabelaDialog } from '@/components/CardDaTabelaDialog';
import { filtrosDoEndereco } from '@/lib/indicadores';
import { pilulaDaPrioridade } from '@/lib/capacidade';
import { exportCardsToCSV, exportCardsToXLSX } from '@/lib/exportCards';
import {
  COLUNAS, COLUNAS_TD, FILTROS_TD, PERIODOS, consultaDaTD, linhasDaTabela, opcoesDeStatus, paramsDaTabela, proximaOrdem,
  type Filtros, type LinhaDaTabela,
} from '@/lib/tabelaDeCards';
import {
  CARD_AREAS, CARD_PRIORITIES, CARD_STATUSES, CARD_TYPES, cardService,
} from '@/services/cardService';
import { projectService, type Project } from '@/services/projectService';
import { transformacaoService, type ConfiguracaoTD } from '@/services/transformacaoService';
import { ROUTES } from '@/routes';
import { sprintService, type Sprint } from '@/services/sprintService';
import { userService, type User as UserType } from '@/services/userService';

const TAMANHO = 50;

/** O conteúdo de uma célula: prioridade vira pílula colorida, o nome do card ganha peso e o vazio vira "—". */
function Celula({ coluna, card }: { coluna: (typeof COLUNAS)[number]; card: LinhaDaTabela }) {
  const texto = coluna.valor(card);
  if (!texto) return <span className="text-[var(--color-muted-foreground)]/60">—</span>;
  if (coluna.rotulo === 'Prioridade') {
    return (
      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${pilulaDaPrioridade(card.prioridade)}`}>
        {texto}
      </span>
    );
  }
  if (coluna.rotulo === 'Card') return <span className="font-medium">{texto}</span>;
  return <>{texto}</>;
}

function Periodo({ rotulo, chave, filtros, mudar }: {
  rotulo: string; chave: string; filtros: Filtros; mudar: (chave: string, valor: string) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="text-xs text-[var(--color-muted-foreground)]">{rotulo}</span>
      <div className="flex items-center gap-2">
        <Input type="date" aria-label={`${rotulo}, de`} value={filtros[`${chave}_de`] ?? ''}
          onChange={(e) => mudar(`${chave}_de`, e.target.value)} />
        <span className="text-xs">até</span>
        <Input type="date" aria-label={`${rotulo}, até`} value={filtros[`${chave}_ate`] ?? ''}
          onChange={(e) => mudar(`${chave}_ate`, e.target.value)} />
      </div>
    </div>
  );
}

/**
 * A Tela de cards (PRD RF7): todos os cards numa tabela, com filtro por campo,
 * ordenação, paginação e exportação. Filtrar e ordenar é no servidor — são mais
 * de mil cards, e a página só traz 50.
 */
export default function Cards() {
  // Quem chega pelas Métricas traz o recorte no endereço (`/cards?area=rpa`).
  const { search } = useLocation();
  const navigate = useNavigate();
  const [td, setTd] = useState<ConfiguracaoTD | null>(null);
  const [filtros, setFiltros] = useState<Filtros>(() => filtrosDoEndereco(search));
  const [ordem, setOrdem] = useState('-criacao');
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<{ count: number; results: LinhaDaTabela[] } | null>(null);
  const [erro, setErro] = useState(false);
  const [aberto, setAberto] = useState<LinhaDaTabela | null>(null);
  const [projetos, setProjetos] = useState<Project[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [usuarios, setUsuarios] = useState<UserType[]>([]);
  const [exportando, setExportando] = useState(false);
  // Sobe a cada gravação feita na própria tela, para a página ser lida de novo.
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    projectService.getAll().then(setProjetos).catch(() => setProjetos([]));
    sprintService.getAll().then(setSprints).catch(() => setSprints([]));
    userService.getAll().then(setUsuarios).catch(() => setUsuarios([]));
    // Sem isto a tela segue igual, só sem os filtros da Transformação Digital.
    transformacaoService.configuracao().then(setTd).catch(() => setTd(null));
  }, []);

  // O texto digitado espera um instante: uma consulta por tecla seria demais.
  const [busca, setBusca] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setFiltros((f) => (f.busca === busca ? f : { ...f, busca }));
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const consulta = useMemo(
    () => paramsDaTabela(filtros, { pagina, tamanho: TAMANHO, ordem }),
    [filtros, pagina, ordem],
  );

  useEffect(() => {
    let ativo = true;
    cardService
      .tabela(consulta)
      .then((d) => {
        if (!ativo) return;
        setErro(false);
        setDados(d);
      })
      .catch(() => ativo && setErro(true));
    return () => {
      ativo = false;
    };
  }, [consulta, versao]);

  const mudar = useCallback((chave: string, valor: string) => {
    setFiltros((f) => ({ ...f, [chave]: valor }));
    setPagina(1);
  }, []);

  const daTD = consultaDaTD(filtros, td?.projeto);
  const colunas = daTD ? [...COLUNAS, ...COLUNAS_TD] : COLUNAS;
  const totalPaginas = Math.max(1, Math.ceil((dados?.count ?? 0) / TAMANHO));

  const exportar = async (formato: 'xlsx' | 'csv') => {
    setExportando(true);
    try {
      // Todas as páginas do que está filtrado, não só a que está na tela.
      const todas: LinhaDaTabela[] = [];
      for (let p = 1; p <= 200; p++) {
        const r = await cardService.tabela(paramsDaTabela(filtros, { pagina: p, tamanho: 200, ordem }));
        todas.push(...r.results);
        if (todas.length >= r.count || r.results.length === 0) break;
      }
      const rows = linhasDaTabela(todas, colunas);
      const headers = colunas.map((c) => c.rotulo);
      if (formato === 'csv') {
        exportCardsToCSV({ filename: 'cards.csv', headers, rows, delimiter: ';' });
      } else {
        await exportCardsToXLSX({ filename: 'cards.xlsx', headers, rows, sheetName: 'Cards' });
      }
    } finally {
      setExportando(false);
    }
  };

  const opcoes = (lista: { value: string; label: string }[]) => lista;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Cards</h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" disabled={exportando} className="gap-2">
              <Download className="h-4 w-4" />
              {exportando ? 'Exportando…' : 'Exportar'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => exportar('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
            <DropdownMenuItem onClick={() => exportar('csv')}>CSV</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
          <Input placeholder="Buscar por nome…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <FilterSelect
            options={projetos.map((p) => ({ value: String(p.id), label: p.nome }))}
            value={filtros.projeto ?? ''} onChange={(v) => mudar('projeto', v)} placeholder="Projeto" />
          <FilterSelect
            options={sprints.map((s) => ({ value: String(s.id), label: s.nome }))}
            value={filtros.sprint ?? ''} onChange={(v) => mudar('sprint', v)} placeholder="Sprint" />
          <FilterSelect options={[...opcoesDeStatus(CARD_STATUSES),
            ...(daTD ? td?.etapas ?? [] : []).filter((e) => e.key.startsWith('td_')).map((e) => ({ value: e.key, label: `${e.nome} (TD)` }))]}
            value={filtros.status ?? ''} onChange={(v) => mudar('status', v)} placeholder="Status" />
          <FilterSelect options={opcoes(CARD_AREAS)}
            value={filtros.area ?? ''} onChange={(v) => mudar('area', v)} placeholder="Área" />
          <FilterSelect options={opcoes(CARD_TYPES)}
            value={filtros.tipo ?? ''} onChange={(v) => mudar('tipo', v)} placeholder="Tipo" />
          <FilterSelect options={opcoes(CARD_PRIORITIES)}
            value={filtros.prioridade ?? ''} onChange={(v) => mudar('prioridade', v)} placeholder="Prioridade" />
          <UserSelect users={usuarios} value={filtros.responsavel ?? ''}
            onChange={(v) => mudar('responsavel', v)} placeholder="Responsável" />
          <Input placeholder="Solicitante" value={filtros.solicitante ?? ''}
            onChange={(e) => mudar('solicitante', e.target.value)} />
          <Input placeholder="Contato" value={filtros.contato ?? ''}
            onChange={(e) => mudar('contato', e.target.value)} />
        </div>

        <details className="group mt-3 border-t border-[var(--color-border)] pt-2.5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
            Períodos
            <ChevronDown className="h-4 w-4 text-[var(--color-muted-foreground)] transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {PERIODOS.map((p) => (
              <Periodo key={p.chave} rotulo={p.rotulo} chave={p.chave} filtros={filtros} mudar={mudar} />
            ))}
          </div>
        </details>

        {td?.preparada && (
          <details className="group mt-3 border-t border-[var(--color-border)] pt-2.5" open={daTD || undefined}>
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
              Transformação Digital
              <ChevronDown className="h-4 w-4 text-[var(--color-muted-foreground)] transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
              <Input className="col-span-2" placeholder="Buscar nos textos da TD…" aria-label="Buscar nos textos da TD" value={filtros.td_texto ?? ''}
                onChange={(e) => mudar('td_texto', e.target.value)} />
              <Input placeholder="Dono do processo" value={filtros.td_dono_processo ?? ''}
                onChange={(e) => mudar('td_dono_processo', e.target.value)} />
              {FILTROS_TD.opcoes.map(([campo, rotulo]) => (
                <FilterSelect key={campo} options={td.opcoes[campo]} value={filtros[`td_${campo}`] ?? ''}
                  onChange={(v) => mudar(`td_${campo}`, v)} placeholder={rotulo} />
              ))}
              {FILTROS_TD.sistemas.map(([campo, rotulo]) => (
                <FilterSelect key={campo} options={td.sistemas.map((x) => ({ value: x, label: x }))} value={filtros[`td_${campo}`] ?? ''}
                  onChange={(v) => mudar(`td_${campo}`, v)} placeholder={rotulo} />
              ))}
              <UserSelect users={usuarios} value={filtros.td_responsavel_tecnico ?? ''}
                onChange={(v) => mudar('td_responsavel_tecnico', v)} placeholder="Responsável técnico" />
              <FilterSelect options={[{ value: 'sim', label: 'Bloqueados' }, { value: 'nao', label: 'Não bloqueados' }]}
                value={filtros.td_bloqueado ?? ''} onChange={(v) => mudar('td_bloqueado', v)} placeholder="Bloqueio" />
              <FilterSelect options={[{ value: 'sim', label: 'Com aceite do dono' }, { value: 'nao', label: 'Sem aceite do dono' }]}
                value={filtros.td_aceite_dono ?? ''} onChange={(v) => mudar('td_aceite_dono', v)} placeholder="Aceite do dono" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-3 md:grid-cols-4">
              {FILTROS_TD.minimos.map(([campo, rotulo]) => (
                <label key={campo} className="space-y-1">
                  <span className="block truncate text-xs text-[var(--color-muted-foreground)]" title={`${rotulo}, a partir de`}>{rotulo}, mín.</span>
                  <Input type="number" min={0} value={filtros[`td_${campo}_min`] ?? ''} onChange={(e) => mudar(`td_${campo}_min`, e.target.value)} />
                </label>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              {FILTROS_TD.periodos.map(([campo, rotulo]) => (
                <Periodo key={campo} rotulo={rotulo} chave={`td_${campo}`} filtros={filtros} mudar={mudar} />
              ))}
            </div>
          </details>
        )}
      </section>

      {/* Cabem 10 linhas na vista; o resto da página (50) se alcança pela rolagem, com o cabeçalho fixo. */}
      <div className="max-h-[min(34rem,calc(100vh-27rem))] min-h-[12rem] overflow-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-sm">
        <table className="w-full min-w-[1400px] text-sm">
          <thead className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-left">
            <tr>
              {colunas.map((c) => (
                <th key={c.rotulo} className="whitespace-nowrap px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                  {c.ordem ? (
                    <button type="button" className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-[var(--color-foreground)]"
                      onClick={() => { setOrdem(proximaOrdem(ordem, c.ordem!)); setPagina(1); }}>
                      {c.rotulo}
                      {ordem === c.ordem && <ArrowUp className="h-3 w-3" />}
                      {ordem === `-${c.ordem}` && <ArrowDown className="h-3 w-3" />}
                    </button>
                  ) : c.rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dados?.results.map((card) => (
              <tr key={card.id} onClick={() => (card.td ? navigate(ROUTES.transformacaoCard(String(card.id))) : setAberto(card))}
                className="cursor-pointer border-t border-[var(--color-border)]/60 transition-colors hover:bg-[var(--color-accent)]">
                {colunas.map((c) => (
                  <td key={c.rotulo} title={c.valor(card)}
                    className="max-w-[360px] truncate whitespace-nowrap px-4 py-2.5 tabular-nums"><Celula coluna={c} card={card} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {erro && <p className="p-4 text-sm text-[var(--color-destructive)]">Não foi possível carregar os cards.</p>}
        {!erro && dados && dados.results.length === 0 && (
          <p className="p-4 text-sm text-[var(--color-muted-foreground)]">Nenhum card com esses filtros.</p>
        )}
        {!dados && !erro && <p className="p-4 text-sm text-[var(--color-muted-foreground)]">Carregando…</p>}
      </div>

      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--color-muted-foreground)]">{dados?.count ?? 0} card(s)</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </Button>
          <span>Página {pagina} de {totalPaginas}</span>
          <Button variant="outline" size="sm" disabled={pagina >= totalPaginas}
            onClick={() => setPagina(pagina + 1)}>
            Próxima
          </Button>
        </div>
      </div>

      <CardDaTabelaDialog card={aberto} onFechar={() => setAberto(null)}
        onAtualizado={() => setVersao((v) => v + 1)} />
    </div>
  );
}
