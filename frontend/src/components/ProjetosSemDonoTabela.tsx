import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { UserSelect } from '@/components/ui/user-select';
import { projetoIncompleto } from '@/lib/donosProjeto';
import { projectService, type ProjetoComDonos } from '@/services/projectService';
import type { User } from '@/services/userService';

type Props = {
  projetos: ProjetoComDonos[];
  users: User[];
  podeEditar: boolean;
  busca: string;
  /** Chamado com a lista nova depois de cada gravação aceita pelo servidor. */
  onChange: (projetos: ProjetoComDonos[]) => void;
};

type Campo = 'dono' | 'segundo_dono';

function mensagemDeErro(erro: unknown): string {
  const dados = (erro as { response?: { data?: Record<string, unknown> } })?.response?.data;
  if (dados) {
    if (typeof dados.detail === 'string') return dados.detail;
    for (const v of Object.values(dados)) {
      if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
      if (typeof v === 'string') return v;
    }
  }
  return 'Não foi possível salvar. Tente de novo.';
}

/**
 * Projetos a que ainda falta o Dono ou o Segundo dono (PRD RF13), com os dois
 * editáveis na própria linha.
 *
 * A visão existe porque a tabela por pessoa não consegue mostrar um projeto sem
 * dono: ela só tem linhas de pessoas. Aqui a linha é o projeto.
 *
 * A linha SAI da lista no instante em que o projeto fica com os dois
 * preenchidos. Quem tem só um dos dois continua aqui, então escolher o Dono
 * primeiro não faz a linha sumir antes de dar tempo de escolher o Segundo dono.
 *
 * Cada escolha grava na hora (são dezenas de projetos, e uma escolha esquecida
 * sem "Salvar" passaria despercebida). Se o servidor recusar, a linha NÃO muda e
 * o motivo aparece nela. Só edita quem tem `manage_donos_projeto`; o servidor
 * confere, e sem a permissão a gravação devolve 403.
 */
export function ProjetosSemDonoTabela({ projetos, users, podeEditar, busca, onChange }: Props) {
  const [salvando, setSalvando] = useState<number | null>(null);
  const [erro, setErro] = useState<{ projectId: number; texto: string } | null>(null);

  const linhas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return projetos
      .filter(projetoIncompleto)
      .filter((p) => !q || p.nome.toLowerCase().includes(q))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [projetos, busca]);

  const nomeDe = (id: string): string | null => {
    if (!id) return null;
    const u = users.find((x) => String(x.id) === String(id));
    if (!u) return null;
    return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username;
  };

  const salvar = async (p: ProjetoComDonos, campo: Campo, valor: string) => {
    const novo = valor ? Number(valor) : null;
    if (novo === p[campo]) return;
    setSalvando(p.project_id);
    setErro(null);
    try {
      await projectService.definirDonos(p.project_id, { [campo]: novo });
      onChange(
        projetos.map((x) =>
          x.project_id === p.project_id ? { ...x, [campo]: novo, [`${campo}_name`]: nomeDe(valor) } : x,
        ),
      );
    } catch (e) {
      setErro({ projectId: p.project_id, texto: mensagemDeErro(e) });
    } finally {
      setSalvando(null);
    }
  };

  if (linhas.length === 0) {
    return (
      <p className="py-16 text-center text-sm text-[var(--color-muted-foreground)]">
        {busca.trim()
          ? 'Nenhum projeto sem Dono ou Segundo dono corresponde à busca.'
          : 'Todos os projetos têm Dono e Segundo dono.'}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="bg-[var(--color-muted)] text-left text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            <th className="w-[30%] px-4 py-3">Projeto</th>
            <th className="w-[35%] px-4 py-3">Dono</th>
            <th className="w-[35%] px-4 py-3">Segundo dono</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((p) => (
            <tr key={p.project_id} className="border-t border-[var(--color-border)] align-top">
              <td className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[var(--color-foreground)]">{p.nome}</span>
                  {salvando === p.project_id && (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--color-muted-foreground)]" />
                  )}
                </div>
                {erro?.projectId === p.project_id && (
                  <p className="mt-1 text-xs text-[var(--color-destructive)]">{erro.texto}</p>
                )}
              </td>
              <td className="px-4 py-3">
                {podeEditar ? (
                  <UserSelect
                    users={users}
                    value={p.dono ? String(p.dono) : ''}
                    onChange={(v) => salvar(p, 'dono', v)}
                    disabled={salvando === p.project_id}
                    placeholder="Sem dono"
                  />
                ) : (
                  <span className="text-[var(--color-muted-foreground)]">{p.dono_name ?? '–'}</span>
                )}
              </td>
              <td className="px-4 py-3">
                {podeEditar ? (
                  <UserSelect
                    users={users}
                    value={p.segundo_dono ? String(p.segundo_dono) : ''}
                    onChange={(v) => salvar(p, 'segundo_dono', v)}
                    disabled={salvando === p.project_id}
                    placeholder="Sem segundo dono"
                  />
                ) : (
                  <span className="text-[var(--color-muted-foreground)]">{p.segundo_dono_name ?? '–'}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
