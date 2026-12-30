import { useState } from 'react';
import { Check, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DESCOBERTA, ENTRADA, FILA, INVIABILIZADO, PASSAGEM, TRIAGEM, dias, porPontuacao, textoDaNota } from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import {
  CampoContato, CampoMultiplo, CampoOpcao, CampoPessoa, CampoSolicitante, CampoTexto, PainelDeNotas,
} from './campos';
import { ProvedorDeEdicao, type SalvarTD } from './ProvedorDeEdicao';
import { PilulaDePrioridade } from './CardResumido';
import type { User } from '@/services/userService';

/** Entrada e Triagem numa lista, com as notas ao lado, e a Fila priorizada (RF-15 a RF-18). */
export function Triagem({ lista, config, usuarios, salvar, abrir, mover }: {
  lista: Iniciativa[]; config: ConfiguracaoTD; usuarios: User[]; salvar: SalvarTD;
  abrir: (id: number) => void; mover: (ini: Iniciativa, destino: string, extra?: { direto?: boolean }) => void;
}) {
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const naTriagem = lista.filter((i) => i.etapa === ENTRADA || i.etapa === TRIAGEM)
    .sort((a, b) => a.criado_em.localeCompare(b.criado_em));
  const fila = lista.filter((i) => i.etapa === FILA).sort(porPontuacao);
  const emDescoberta = lista.filter((i) => i.etapa === DESCOBERTA).length;
  const semVaga = emDescoberta >= config.limite_descoberta;
  const atual = naTriagem.find((i) => i.id === escolhida) ?? naTriagem[0];
  const faltam = atual?.para_a_fila?.exigencias.filter((e) => !e.ok) ?? [];

  return (
    <div className="space-y-[24px]">
      <div className="grid items-start gap-4 lg:grid-cols-[280px_1fr]">
        <div className="space-y-[8px]">
          <h2 className="text-sm font-semibold">Para triar ({naTriagem.length})</h2>
          {naTriagem.length === 0 && (
            <p className="rounded-xl border border-dashed border-[var(--color-border)] p-6 text-center text-sm text-[var(--color-muted-foreground)]">
              Nenhuma demanda esperando triagem.
            </p>
          )}
          {naTriagem.map((i) => (
            <button key={i.id} type="button" onClick={() => setEscolhida(i.id)} aria-pressed={i.id === atual?.id}
              className={cn('block w-full rounded-xl border bg-[var(--color-card)] p-3 text-left transition-colors hover:bg-[var(--color-accent)]',
                i.id === atual?.id ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]' : 'border-[var(--color-border)]')}>
              <div className="text-sm font-medium">{i.nome}</div>
              <div className="mt-1 text-xs text-[var(--color-muted-foreground)]">
                {[i.solicitante_nome, i.etapa_nome, dias(i.dias_na_etapa)].filter(Boolean).join(' · ')}
              </div>
            </button>
          ))}
        </div>

        {atual && (
          <ProvedorDeEdicao key={atual.id} ini={atual} config={config} usuarios={usuarios} salvar={salvar}
            exigencias={atual.para_a_fila?.exigencias}>
            <div className="space-y-[20px] rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="text-lg font-semibold">{atual.nome}</h2>
                <Button variant="outline" size="sm" onClick={() => abrir(atual.id)}>Abrir card</Button>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <CampoSolicitante />
                <CampoContato />
                <CampoTexto campo="descricao" rotulo="Descrição" linhas={4} className="md:col-span-2" />
                <CampoTexto campo="como_e_hoje" rotulo="Como é feito hoje" linhas={2} className="md:col-span-2" />
                <CampoMultiplo campo="tipos_retorno" rotulo="Tipo de retorno" opcoes={config.opcoes.tipos_retorno} />
                <CampoOpcao campo="natureza" rotulo="Natureza" opcoes={config.opcoes.natureza} />
                <CampoTexto campo="dono_processo" rotulo="Dono do processo" />
                <CampoPessoa campo="responsavel" rotulo="Responsável" />
              </div>
              <PainelDeNotas />
              {config.pode_editar && (
                <div className="space-y-[12px] border-t border-[var(--color-border)] pt-4">
                  {faltam.length > 0 && (
                    <p className="text-sm text-[var(--color-muted-foreground)]">
                      Para aceitar, falta: <b className="text-[var(--color-foreground)]">{faltam.map((f) => f.rotulo).join(', ')}</b>.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={!atual.para_a_fila?.liberado} onClick={() => mover(atual, FILA)} className="gap-2">
                      <Check className="h-4 w-4" />Aceitar na fila
                    </Button>
                    <Button variant="outline" onClick={() => mover(atual, PASSAGEM, { direto: true })} className="gap-2"
                      title="Para bug ou ajuste pequeno: cria a demanda sem passar pela descoberta">
                      <Send className="h-4 w-4" />Enviar direto aos devs
                    </Button>
                    <Button variant="outline" onClick={() => mover(atual, INVIABILIZADO)} className="gap-2">
                      <X className="h-4 w-4" />Recusar
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </ProvedorDeEdicao>
        )}
      </div>

      <section className="space-y-[12px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Fila priorizada</h2>
          <span className={cn('text-sm', semVaga ? 'font-medium text-red-700 dark:text-red-300' : 'text-[var(--color-muted-foreground)]')}>
            {emDescoberta} de {config.limite_descoberta} vagas da descoberta em uso
          </span>
        </div>
        {fila.length === 0 && <p className="text-sm text-[var(--color-muted-foreground)]">A fila está vazia.</p>}
        <ol className="space-y-[8px]">
          {fila.map((i, n) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3">
              <span className="w-5 text-sm tabular-nums text-[var(--color-muted-foreground)]">{n + 1}</span>
              <span className="w-10 text-lg font-bold tabular-nums">{textoDaNota(i.pontuacao) || '—'}</span>
              <button type="button" onClick={() => abrir(i.id)} className="min-w-[200px] flex-1 text-left">
                <span className="block truncate text-sm font-medium hover:underline">{i.nome}</span>
                <span className="text-xs text-[var(--color-muted-foreground)]">
                  {[i.solicitante_nome, `na fila há ${dias(i.dias_na_etapa)}`, i.bloqueio && 'bloqueado'].filter(Boolean).join(' · ')}
                </span>
              </button>
              <PilulaDePrioridade ini={i} />
              {config.pode_editar && (
                <Button size="sm" variant="outline" disabled={semVaga || !!i.bloqueio}
                  title={semVaga ? 'Não há vaga na descoberta' : i.bloqueio ? 'Remova o bloqueio antes' : undefined}
                  onClick={() => mover(i, DESCOBERTA)}>Iniciar descoberta</Button>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
