import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { projectService, type LinhaDoLogDoProjeto } from '@/services/projectService';

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** O que a linha diz, em uma frase. */
function descricao(l: LinhaDoLogDoProjeto): string {
  switch (l.acao) {
    case 'card_criado':
      return `Card criado: ${l.detalhe}`;
    case 'dono':
    case 'segundo_dono': {
      const papel = l.acao === 'dono' ? 'Dono' : 'Segundo dono';
      return `${papel}: ${l.valor_anterior || 'sem dono'} → ${l.valor_novo || 'sem dono'}`;
    }
    case 'editado':
      return `${l.detalhe}: ${l.valor_anterior || '(vazio)'} → ${l.valor_novo || '(vazio)'}`;
    default:
      return l.detalhe ? `${l.acao_display}. ${l.detalhe}` : l.acao_display;
  }
}

/** Log do projeto (PRD RF9): fica no próprio projeto, vale para todas as sprints. */
export function LogDoProjetoDialog({
  projetoId,
  aberto,
  onFechar,
}: {
  projetoId: string | number | null;
  aberto: boolean;
  onFechar: () => void;
}) {
  const [linhas, setLinhas] = useState<LinhaDoLogDoProjeto[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    if (!aberto || projetoId === null) return;
    let ativo = true;
    projectService
      .getLog(projetoId)
      .then((dados) => {
        if (!ativo) return;
        setErro(false);
        setLinhas(dados);
      })
      .catch(() => {
        if (!ativo) return;
        setErro(true);
        setLinhas([]);
      });
    return () => {
      ativo = false;
    };
  }, [aberto, projetoId]);

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log do projeto</DialogTitle>
          <DialogDescription>
            Criação, edições, arquivamento, troca de Dono e cards criados, em todas as sprints.
          </DialogDescription>
        </DialogHeader>
        {linhas === null ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">Carregando…</p>
        ) : erro ? (
          <p className="text-sm text-[var(--color-destructive)]">Não foi possível carregar o log.</p>
        ) : linhas.length === 0 ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Nada registrado ainda. O log começou a valer na versão que o criou; o que aconteceu
            antes não está aqui.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]">
            {linhas.map((l) => (
              <li key={l.id} className="py-2 text-sm">
                <div>{descricao(l)}</div>
                <div className="text-xs text-[var(--color-muted-foreground)]">
                  {l.usuario_nome} · {dataHora(l.criado_em)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
