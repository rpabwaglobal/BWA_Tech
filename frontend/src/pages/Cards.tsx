import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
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
  CABECALHO, COLUNAS, PERIODOS, linhasDaTabela, opcoesDeStatus, paramsDaTabela, proximaOrdem,
  type Filtros, type LinhaDaTabela,
} from '@/lib/tabelaDeCards';
import {
  CARD_AREAS, CARD_PRIORITIES, CARD_STATUSES, CARD_TYPES, cardService,
} from '@/services/cardService';
import { projectService, type Project } from '@/services/projectService';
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

/**
 * A Tela de cards (PRD RF7): todos os cards numa tabela, com filtro por campo,
 * ordenação, paginação e exportação. Filtrar e ordenar é no servidor — são mais
 * de mil cards, e a página só traz 50.
 */
export default function Cards() {
  // Quem chega pelas Métricas traz o recorte no endereço (`/cards?area=rpa`).
  const { search } = useLocation();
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
      const rows = linhasDaTabela(todas);
      if (formato === 'csv') {
        exportCardsToCSV({ filename: 'cards.csv', headers: CABECALHO, rows, delimiter: ';' });
      } else {
        await exportCardsToXLSX({ filename: 'cards.xlsx', headers: CABECALHO, rows, sheetName: 'Cards' });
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
          <FilterSelect options={opcoesDeStatus(CARD_STATUSES)}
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
              <div key={p.chave} className="space-y-1">
                <span className="text-xs text-[var(--color-muted-foreground)]">{p.rotulo}</span>
                <div className="flex items-center gap-2">
                  <Input type="date" value={filtros[`${p.chave}_de`] ?? ''}
                    onChange={(e) => mudar(`${p.chave}_de`, e.target.value)} />
                  <span className="text-xs">até</span>
                  <Input type="date" value={filtros[`${p.chave}_ate`] ?? ''}
                    onChange={(e) => mudar(`${p.chave}_ate`, e.target.value)} />
                </div>
              </div>
            ))}
          </div>
        </details>
      </section>

      {/* Cabem 10 linhas na vista; o resto da página (50) se alcança pela rolagem, com o cabeçalho fixo. */}
      <div className="max-h-[min(34rem,calc(100vh-27rem))] min-h-[12rem] overflow-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-sm">
        <table className="w-full min-w-[1400px] text-sm">
          <thead className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-left">
            <tr>
              {COLUNAS.map((c) => (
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
              <tr key={card.id} onClick={() => setAberto(card)}
                className="cursor-pointer border-t border-[var(--color-border)]/60 transition-colors hover:bg-[var(--color-accent)]">
                {COLUNAS.map((c) => (
                  <td key={c.rotulo} className="whitespace-nowrap px-4 py-2.5 tabular-nums"><Celula coluna={c} card={card} /></td>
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
