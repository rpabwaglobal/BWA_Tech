import { useEffect, useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FilterSelect } from '@/components/ui/filter-select';
import { projectService, type ProjetoComDonos } from '@/services/projectService';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Só o que o diálogo precisa. Não é um `User` porque há dono de projeto que não
   * vem em `/users/` (conta admin) e mesmo assim precisa ser editável. */
  pessoa: { id: number; nome: string } | null;
  projetos: ProjetoComDonos[];
  /** Chamado com a lista nova depois de gravar (inclusive gravação parcial). */
  onSaved: (projetos: ProjetoComDonos[]) => void;
};

type Papel = 'dono' | 'segundo_dono';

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
 * Edita, numa tela só, de quais projetos UMA pessoa é Dono e de quais é Segundo
 * dono (PRD RF13: "use Editar na pessoa"). Só abre para quem tem
 * `manage_donos_projeto`; quem decide é o servidor (sem a permissão, 403).
 *
 * Cada projeto tem um único Dono e um único Segundo dono. Por isso escolher um
 * projeto que já é de outra pessoa TIRA o projeto dela, e a tela avisa quem sai
 * antes de gravar. A mesma pessoa não pode ocupar os dois papéis do mesmo
 * projeto: ao marcar num papel, o projeto sai do outro.
 *
 * Grava só ao clicar em "Salvar" (um pedido por projeto alterado, com os dois
 * papéis juntos, porque o servidor confere o estado final e não o passo a
 * passo). Se algum projeto for recusado, os demais ficam gravados e o motivo
 * aparece aqui.
 */
export function EditarDonosDaPessoaDialog({ open, onClose, pessoa, projetos, onSaved }: Props) {
  const [donoDe, setDonoDe] = useState<number[]>([]);
  const [segundoDe, setSegundoDe] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<string[]>([]);

  const pessoaId = pessoa ? pessoa.id : null;

  // Ao abrir (ou trocar de pessoa), parte do que está gravado hoje.
  useEffect(() => {
    if (!open || pessoaId == null) return;
    setDonoDe(projetos.filter((p) => p.dono === pessoaId).map((p) => p.project_id));
    setSegundoDe(projetos.filter((p) => p.segundo_dono === pessoaId).map((p) => p.project_id));
    setErros([]);
    // `projetos` fica de fora de propósito: depois de um "Salvar" parcial a lista
    // muda e não queremos zerar a escolha que a pessoa ainda está ajustando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pessoaId]);

  const ordenados = useMemo(
    () => [...projetos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [projetos],
  );
  const porId = useMemo(() => new Map(projetos.map((p) => [p.project_id, p])), [projetos]);

  const opcoes = (papel: Papel) =>
    ordenados.map((p) => {
      const atual = papel === 'dono' ? p.dono : p.segundo_dono;
      const nomeAtual = papel === 'dono' ? p.dono_name : p.segundo_dono_name;
      const deOutro = atual != null && atual !== pessoaId;
      return {
        value: String(p.project_id),
        // Quem já ocupa o papel aparece na lista: escolher o projeto o substitui.
        label: deOutro && nomeAtual ? `${p.nome} (hoje: ${nomeAtual})` : p.nome,
      };
    });

  const alternar = (papel: Papel, ids: string[]) => {
    const novos = ids.map(Number);
    if (papel === 'dono') {
      setDonoDe(novos);
      // Mesma pessoa nos dois papéis do mesmo projeto não existe: sai do outro.
      setSegundoDe((s) => s.filter((id) => !novos.includes(id)));
    } else {
      setSegundoDe(novos);
      setDonoDe((d) => d.filter((id) => !novos.includes(id)));
    }
  };

  const remover = (papel: Papel, id: number) => {
    if (papel === 'dono') setDonoDe((d) => d.filter((x) => x !== id));
    else setSegundoDe((s) => s.filter((x) => x !== id));
  };

  // O que vai mudar, projeto a projeto. Fonte única do aviso, do botão e da gravação.
  const alteracoes = useMemo(() => {
    const lista: { projeto: ProjetoComDonos; payload: { dono?: number | null; segundo_dono?: number | null } }[] = [];
    if (pessoaId == null) return lista;
    for (const p of projetos) {
      const payload: { dono?: number | null; segundo_dono?: number | null } = {};
      const eraDono = p.dono === pessoaId;
      const seraDono = donoDe.includes(p.project_id);
      if (eraDono && !seraDono) payload.dono = null;
      if (!eraDono && seraDono) payload.dono = pessoaId;
      const eraSegundo = p.segundo_dono === pessoaId;
      const seraSegundo = segundoDe.includes(p.project_id);
      if (eraSegundo && !seraSegundo) payload.segundo_dono = null;
      if (!eraSegundo && seraSegundo) payload.segundo_dono = pessoaId;
      if (Object.keys(payload).length > 0) lista.push({ projeto: p, payload });
    }
    return lista;
  }, [projetos, donoDe, segundoDe, pessoaId]);

  // Quem perde o papel por causa desta escolha (só vale para outra pessoa).
  const substituicoes = useMemo(() => {
    const itens: string[] = [];
    for (const { projeto: p, payload } of alteracoes) {
      if (payload.dono === pessoaId && p.dono != null && p.dono !== pessoaId && p.dono_name) {
        itens.push(`${p.dono_name} deixa de ser Dono de ${p.nome}`);
      }
      if (payload.segundo_dono === pessoaId && p.segundo_dono != null && p.segundo_dono !== pessoaId && p.segundo_dono_name) {
        itens.push(`${p.segundo_dono_name} deixa de ser Segundo dono de ${p.nome}`);
      }
    }
    return itens;
  }, [alteracoes, pessoaId]);

  const salvar = async () => {
    if (pessoaId == null || alteracoes.length === 0) return;
    setSalvando(true);
    setErros([]);
    let atual = projetos;
    const falhas: string[] = [];
    for (const { projeto, payload } of alteracoes) {
      try {
        await projectService.definirDonos(projeto.project_id, payload);
        atual = atual.map((x) => {
          if (x.project_id !== projeto.project_id) return x;
          const nome = pessoa ? pessoa.nome : null;
          const proximo = { ...x };
          if ('dono' in payload) {
            proximo.dono = payload.dono ?? null;
            proximo.dono_name = payload.dono == null ? null : nome;
          }
          if ('segundo_dono' in payload) {
            proximo.segundo_dono = payload.segundo_dono ?? null;
            proximo.segundo_dono_name = payload.segundo_dono == null ? null : nome;
          }
          return proximo;
        });
      } catch (e) {
        falhas.push(`${projeto.nome}: ${mensagemDeErro(e)}`);
      }
    }
    // Mesmo com falha parcial, o que foi gravado já vale na tela de trás.
    onSaved(atual);
    setSalvando(false);
    if (falhas.length === 0) onClose();
    else setErros(falhas);
  };

  const titulo = pessoa ? pessoa.nome : '';

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !salvando && onClose()}>
      <DialogContent onClose={() => !salvando && onClose()} className="max-w-[640px]">
        <DialogHeader>
          <DialogTitle>Editar donos de {titulo}</DialogTitle>
          <DialogDescription>
            Cada projeto tem um único Dono e um único Segundo dono. Escolher um projeto que já é de
            outra pessoa passa o projeto para {titulo || 'esta pessoa'}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {(['dono', 'segundo_dono'] as const).map((papel) => {
            const ids = papel === 'dono' ? donoDe : segundoDe;
            const rotulo = papel === 'dono' ? 'Dono de' : 'Segundo dono de';
            return (
              <div key={papel}>
                <p className="mb-1.5 text-sm font-medium text-[var(--color-foreground)]">{rotulo}</p>
                <FilterSelect
                  multiple
                  clearable={false}
                  options={opcoes(papel)}
                  values={ids.map(String)}
                  onValuesChange={(v) => alternar(papel, v)}
                  placeholder="Escolher projetos..."
                  searchPlaceholder="Buscar projeto..."
                  disabled={salvando}
                />
                <div className="mt-2 flex min-h-[28px] flex-wrap gap-1.5">
                  {ids.length === 0 ? (
                    <span className="text-xs text-[var(--color-muted-foreground)]">Nenhum projeto.</span>
                  ) : (
                    [...ids]
                      .sort((a, b) => (porId.get(a)?.nome ?? '').localeCompare(porId.get(b)?.nome ?? '', 'pt-BR'))
                      .map((id) => (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
                          style={
                            papel === 'dono'
                              ? { backgroundColor: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', color: 'var(--color-primary)' }
                              : { backgroundColor: 'var(--color-muted)', color: 'var(--color-foreground)' }
                          }
                        >
                          {porId.get(id)?.nome ?? `Projeto ${id}`}
                          <button
                            type="button"
                            aria-label={`Tirar ${porId.get(id)?.nome ?? 'projeto'}`}
                            disabled={salvando}
                            onClick={() => remover(papel, id)}
                            className="rounded-sm opacity-70 hover:opacity-100 disabled:opacity-40"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))
                  )}
                </div>
              </div>
            );
          })}

          {substituicoes.length > 0 && (
            <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-muted)] px-3 py-2 text-xs text-[var(--color-foreground)]">
              <p className="mb-1 font-medium">Ao salvar:</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {substituicoes.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {erros.length > 0 && (
            <div className="rounded-md border border-[var(--color-destructive)] px-3 py-2 text-xs text-[var(--color-destructive)]">
              <p className="mb-1 font-medium">Alguns projetos não foram gravados:</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {erros.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando || alteracoes.length === 0}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Salvar{alteracoes.length > 0 ? ` (${alteracoes.length})` : ''}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
