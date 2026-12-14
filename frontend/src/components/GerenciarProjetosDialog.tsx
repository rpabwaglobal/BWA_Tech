import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Plus, Search } from 'lucide-react';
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
import { projectService, type Project } from '@/services/projectService';
import { sprintService, type Sprint } from '@/services/sprintService';
import { ROUTES } from '@/routes';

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
    void carregar();
  }, [open, sprintAtualId]);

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
            {onNovoProjeto && (
              <Button type="button" size="sm" className="ml-auto gap-1" onClick={onNovoProjeto}>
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

          <div className="max-h-[50vh] space-y-1 overflow-y-auto pr-1">
            {lista.map((projeto) => (
              <div
                key={projeto.id}
                className="flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline"
                  onClick={() => navigate(ROUTES.projeto(String(projeto.id)))}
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
