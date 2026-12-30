import { useMemo, useState } from 'react';
import { Lock, LockOpen, MessageCircleWarning } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { agrupar, dataBr, dias, itensAbertos, type ItemAberto } from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import { pilula, tomDosDias } from './tons';
import type { Iniciativa } from '@/services/transformacaoService';

/** Tudo que espera alguém: cards bloqueados e pendências abertas (RF-26). */
export function Bloqueios({ lista, pode, abrir, resolver }: {
  lista: Iniciativa[]; pode: boolean; abrir: (id: number) => void; resolver: (item: ItemAberto) => void;
}) {
  const [por, setPor] = useState<'responsavel' | 'card'>('responsavel');
  const itens = useMemo(() => itensAbertos(lista), [lista]);
  const grupos = useMemo(() => agrupar(itens, por), [itens, por]);
  return (
    <div className="space-y-[16px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--color-muted-foreground)]">
          {itens.filter((i) => i.tipo === 'bloqueio').length} card(s) bloqueado(s) e{' '}
          {itens.filter((i) => i.tipo === 'pendencia').length} pendência(s) aberta(s), dos mais antigos para os mais novos.
        </p>
        <div className="flex rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-[2px]" role="group" aria-label="Agrupar por">
          {([['responsavel', 'Por responsável'], ['card', 'Por card']] as const).map(([id, nome]) => (
            <button key={id} type="button" aria-pressed={por === id} onClick={() => setPor(id)}
              className={cn('rounded px-3 py-1.5 text-sm transition-colors', por === id
                ? 'bg-[var(--color-primary)] font-medium text-[var(--color-primary-foreground)]' : 'hover:bg-[var(--color-accent)]')}>{nome}</button>
          ))}
        </div>
      </div>
      {grupos.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[var(--color-border)] p-10 text-center text-sm text-[var(--color-muted-foreground)]">
          Nada bloqueado e nenhuma pendência aberta.
        </p>
      )}
      {grupos.map(([nome, doGrupo]) => (
        <section key={doGrupo[0].chave} className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)]">
          <h2 className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold">
            {nome}
            <Badge variant="secondary" className="px-2 text-xs tabular-nums">{doGrupo.length}</Badge>
            {doGrupo.length > 1 && (
              <span className={cn(pilula, 'ml-auto tabular-nums', tomDosDias(doGrupo[0].dias))}>mais antigo há {dias(doGrupo[0].dias)}</span>
            )}
          </h2>
          {doGrupo.map((i) => (
            <div key={i.chave} className="flex flex-wrap items-center gap-3 border-t border-[var(--color-border)]/60 px-4 py-3">
              {i.tipo === 'bloqueio'
                ? <Lock className="h-4 w-4 shrink-0 text-red-600" aria-label="Bloqueio" />
                : <MessageCircleWarning className="h-4 w-4 shrink-0 text-amber-600" aria-label="Pendência" />}
              <div className="min-w-0 flex-1">
                <div className="text-sm">
                  {i.pendencia && <b className="mr-1.5">{i.pendencia.codigo}</b>}{i.texto}
                  {i.pendencia?.bloqueia && <span className="ml-2 text-xs font-medium text-red-700 dark:text-red-300">bloqueia a passagem</span>}
                </div>
                <div className="text-xs text-[var(--color-muted-foreground)]">
                  <button type="button" className="hover:underline" onClick={() => abrir(i.iniciativa.id)}>{i.iniciativa.nome}</button>
                  {' · '}{i.iniciativa.etapa_nome}{por === 'card' && ` · esperando ${i.de_quem}`}
                </div>
              </div>
              <span className={cn(pilula, 'tabular-nums', tomDosDias(i.dias))} title={`Desde ${dataBr(i.desde)}`}>há {dias(i.dias)}</span>
              {pode && (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => resolver(i)}>
                  {i.tipo === 'bloqueio' ? <><LockOpen className="h-3.5 w-3.5" />Desbloquear</> : 'Resolver'}
                </Button>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
