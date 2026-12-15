import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Archive, ArchiveRestore, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { projetosDoPainel } from '@/lib/projetoSprint';
import { projectService, type BulkDeletePreview, type Project } from '@/services/projectService';
import { alternarSelecao, idsParaExcluir } from '@/lib/excluirEmLote';
import { sprintService, type Sprint } from '@/services/sprintService';
import { ROUTES } from '@/routes';
import { retornoPara } from '@/lib/voltar';

type Aba = 'todos' | 'arquivados';

/**
 * "Gerenciar Projetos" (PRD RF9): o que a tela de Projetos fazia, dentro da
 * tela de Sprint.
 */
export function GerenciarProjetosDialog({
  open,
  onOpenChange,
  sprintAtualId,
  podeArquivar,
  onNovoProjeto,
  onMudou,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  sprintAtualId: string;
  podeArquivar: boolean;
  /** Ausente quando não se pode criar projeto aqui. */
  onNovoProjeto?: () => void;
  onMudou: () => void;
}) {
  const navigate = useNavigate();
  const [aba, setAba] = useState<Aba>('todos');
  const [sprintId, setSprintId] = useState(sprintAtualId);
  const [busca, setBusca] = useState('');
  const [projetos, setProjetos] = useState<Project[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState<string | null>(null);
  // Exclusão em lote: marcar, ver a prévia do que se perde e só então confirmar.
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [previa, setPrevia] = useState<BulkDeletePreview | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [excluindo, setExcluindo] = useState(false);

  const carregar = async () => {
    setCarregando(true);
    try {
      const [listaProjetos, listaSprints] = await Promise.all([
        projectService.getAllComArquivados(),
        sprintService.getAll(),
      ]);
      setProjetos(listaProjetos);
      setSprints(
        listaSprints
          .filter((s) => !s.is_system)
          .sort((a, b) => b.data_inicio.localeCompare(a.data_inicio)),
      );
    } catch {
      setAviso('Não foi possível carregar os projetos.');
    } finally {
      setCarregando(false);
    }
  };

  // Cada abertura começa do estado atual: o que mudou fora daqui aparece.
  useEffect(() => {
    if (!open) return;
    setAba('todos');
    setSprintId(sprintAtualId);
    setBusca('');
    setAviso('');
    setSelecionados([]);
    setConfirmando(false);
    setPrevia(null);
    void carregar();
  }, [open, sprintAtualId]);

  // Trocar de aba ou de sprint muda a lista: a seleção feita na outra não vale mais.
  useEffect(() => { setSelecionados([]); }, [aba, sprintId]);

  const arquivar = async (projeto: Project) => {
    setSalvando(String(projeto.id));
    setAviso('');
    try {
      if (projeto.arquivado) {
        await projectService.bulkUnarchive([projeto.id]);
      } else {
        const resultado = await projectService.bulkArchive([projeto.id]);
        if (resultado.com_cards_em_aberto?.length) {
          setAviso(`"${projeto.nome}" tem card em aberto. Conclua, inviabilize ou mova antes de arquivar.`);
          return;
        }
      }
      await carregar();
      onMudou();
    } catch (erro) {
      const detalhe = (erro as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      setAviso(detalhe || 'Não foi possível salvar. Tente novamente.');
    } finally {
      setSalvando(null);
    }
  };

  const lista = projetosDoPainel(projetos, { aba, sprintId, busca });
  // Só vale o que está na lista agora: uma seleção escondida pela busca não pode ser apagada.
  const paraExcluir = idsParaExcluir(selecionados, lista);

  const abrirConfirmacao = async () => {
    if (paraExcluir.length === 0) return;
    setConfirmando(true);
    setPrevia(null);
    setCarregandoPrevia(true);
    try {
      setPrevia(await projectService.bulkDeletePreview(paraExcluir));
    } catch (erro) {
      setConfirmando(false);
      const detalhe = (erro as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      setAviso(detalhe || 'Não foi possível calcular o que seria apagado.');
    } finally {
      setCarregandoPrevia(false);
    }
  };

  const excluir = async () => {
    setExcluindo(true);
    try {
      const resultado = await projectService.bulkDelete(paraExcluir);
      setConfirmando(false);
      setPrevia(null);
      setSelecionados([]);
      setAviso(`${resultado.deleted_projects ?? 0} de ${resultado.requested} projeto(s) excluído(s).`);
      await carregar();
      onMudou();
    } catch (erro) {
      setConfirmando(false);
      const detalhe = (erro as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      setAviso(detalhe || 'Não foi possível excluir. Tente novamente.');
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} containerClassName="max-w-2xl">
      <DialogContent onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>Gerenciar Projetos</DialogTitle>
          <DialogDescription>
            O projeto segue de uma sprint para a outra até ser arquivado.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['todos', 'arquivados'] as Aba[]).map((valor) => (
              <Button
                key={valor}
                type="button"
                size="sm"
                variant={aba === valor ? 'default' : 'outline'}
                onClick={() => setAba(valor)}
              >
                {valor === 'todos' ? 'Todos' : 'Arquivados'}
              </Button>
            ))}
            {aba === 'todos' && (
              <select
                aria-label="Sprint"
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                className="h-9 rounded-md border border-[var(--color-input)] bg-[var(--color-background)] px-2 text-sm"
              >
                {sprints.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.nome}
                  </option>
                ))}
              </select>
            )}
            {podeArquivar && paraExcluir.length > 0 && !confirmando && (
              <Button type="button" size="sm" variant="destructive" className="ml-auto gap-1"
                onClick={() => void abrirConfirmacao()}>
                <Trash2 className="h-4 w-4" />
                Excluir ({paraExcluir.length})
              </Button>
            )}
            {onNovoProjeto && (
              <Button type="button" size="sm" className={`gap-1 ${podeArquivar && paraExcluir.length > 0 && !confirmando ? '' : 'ml-auto'}`} onClick={onNovoProjeto}>
                <Plus className="h-4 w-4" />
                Projeto
              </Button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted-foreground)]" />
            <Input
              placeholder="Buscar projeto..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="pl-9"
            />
          </div>

          {aviso && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {aviso}
            </div>
          )}

          {confirmando && (
            <div className="space-y-3 rounded-md border border-[var(--color-destructive)]/40 p-3">
              <p className="text-sm font-semibold">Excluir {paraExcluir.length} projeto(s)?</p>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Esta ação não pode ser desfeita: os cards, logs e comentários dos projetos são apagados junto.
              </p>
              {carregandoPrevia && (
                <div className="flex items-center gap-2 text-sm text-[var(--color-muted-foreground)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Calculando o que seria apagado...
                </div>
              )}
              {previa && (
                <div className="max-h-[32vh] space-y-2 overflow-y-auto">
                  {previa.blocked_system_projects > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                      {previa.blocked_system_projects} projeto(s) interno(s) do sistema foram ignorados e não serão excluídos.
                    </div>
                  )}
                  {previa.projects.map((p) => {
                    const emJogo = p.cards_em_jogo_total ?? p.cards_em_jogo.length;
                    return (
                      <div key={p.id} className="rounded-md border border-[var(--color-border)] p-2">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-medium">{p.nome}</span>
                          <span className="shrink-0 text-xs text-[var(--color-muted-foreground)]">{p.total_cards} card(s) no total</span>
                        </div>
                        {emJogo > 0 && (
                          <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                            <p className="mb-1 flex items-center gap-1 font-semibold">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {emJogo} card(s) em andamento numa sprint ativa serão apagados:
                            </p>
                            <ul className="ml-4 list-disc">
                              {p.cards_em_jogo.map((c) => (
                                <li key={c.id}>{c.nome} <span className="opacity-70">({c.status_display}{c.sprint_nome ? ` · ${c.sprint_nome}` : ''})</span></li>
                              ))}
                            </ul>
                            {p.cards_em_jogo_truncated && (
                              <p className="mt-1 italic">Lista resumida: há mais {emJogo - p.cards_em_jogo.length} que também serão apagados.</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" disabled={excluindo}
                  onClick={() => { setConfirmando(false); setPrevia(null); }}>
                  Voltar
                </Button>
                <Button type="button" size="sm" variant="destructive" className="gap-1"
                  disabled={excluindo || carregandoPrevia || !previa}
                  onClick={() => void excluir()}>
                  {excluindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Confirmar exclusão
                </Button>
              </div>
            </div>
          )}

          <div className="max-h-[50vh] space-y-1 overflow-y-auto pr-1">
            {lista.map((projeto) => (
              <div
                key={projeto.id}
                className="flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2"
              >
                {podeArquivar && (
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${projeto.nome}`}
                    checked={selecionados.includes(String(projeto.id))}
                    disabled={confirmando}
                    onChange={(e) => setSelecionados((prev) => alternarSelecao(prev, String(projeto.id), e.target.checked))}
                  />
                )}
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline"
                  onClick={() => navigate(ROUTES.projeto(String(projeto.id)), {
                    // Na volta, a Sprint reabre esta mesma lista, em vez de cair numa tela sem o diálogo.
                    state: retornoPara(ROUTES.sprintPorId(sprintAtualId), 'Gerenciar Projetos', 'gerenciar_projetos'),
                  })}
                >
                  {projeto.nome}
                </button>
                {projeto.arquivado && (
                  <Badge variant="secondary" className="shrink-0">
                    Arquivado
                    {projeto.arquivado_em
                      ? ` em ${new Date(projeto.arquivado_em).toLocaleDateString('pt-BR')}`
                      : ''}
                  </Badge>
                )}
                {podeArquivar && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1"
                    disabled={salvando === String(projeto.id)}
                    onClick={() => void arquivar(projeto)}
                  >
                    {projeto.arquivado ? (
                      <ArchiveRestore className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                    {projeto.arquivado ? 'Desarquivar' : 'Arquivar'}
                  </Button>
                )}
              </div>
            ))}
            {!carregando && lista.length === 0 && (
              <p className="py-6 text-center text-sm text-[var(--color-muted-foreground)]">
                Nenhum projeto aqui.
              </p>
            )}
            {carregando && lista.length === 0 && (
              <p className="py-6 text-center text-sm text-[var(--color-muted-foreground)]">
                Carregando...
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
