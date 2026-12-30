import { useDraggable } from '@dnd-kit/core';
import { Clock, Lock, User as Pessoa } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { getRoleColor, getRoleLabel } from '@/components/ui/user-select';
import { pilulaDaPrioridade } from '@/lib/capacidade';
import { getPriorityStyle, kanbanCardInkTextClass, kanbanMutedChipOnPastelClass } from '@/lib/priorityColors';
import {
  DESCOBERTA, DESENVOLVIMENTO, ESPECIFICACAO, HOMOLOGACAO, PASSAGEM, VALIDACAO,
  dias, pendenciasAbertas, textoDaNota, textoDaRevisao, textoDoGanho,
} from '@/lib/transformacao';
import { cn } from '@/lib/utils';
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import { tomDaRevisao } from './tons';

export function PilulaDePrioridade({ ini }: { ini: Pick<Iniciativa, 'prioridade' | 'prioridade_nome'> }) {
  if (!ini.prioridade) return null;
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${pilulaDaPrioridade(ini.prioridade)}`}>
      {ini.prioridade_nome}
    </span>
  );
}

// Sobre o pastel da prioridade as etiquetas usam só o tom claro, como nos outros
// quadros: a variante escura some contra o fundo.
const ETIQUETA = 'inline-flex items-center rounded-full px-[6px] py-[2px] text-[10px]';
const CLARAS = {
  neutra: kanbanMutedChipOnPastelClass, roxa: 'bg-purple-100 text-purple-800', azul: 'bg-blue-100 text-blue-800',
  verde: 'bg-emerald-100 text-emerald-800', ambar: 'bg-amber-100 text-amber-900', vermelha: 'bg-red-100 text-red-800',
};
type Cor = keyof typeof CLARAS;

/** O que importa saber em cada etapa, sem abrir o card. */
function etiquetasDaEtapa(i: Iniciativa): [string, Cor, string?][] {
  const saida: [string, Cor, string?][] = [];
  const abertas = pendenciasAbertas(i).length;
  if ([DESCOBERTA, VALIDACAO, ESPECIFICACAO].includes(i.etapa)) {
    saida.push([`Prontidão ${i.prontidao.atendidos}/${i.prontidao.total}`, 'azul', 'Checklist de prontidão']);
  }
  if (abertas > 0) saida.push([abertas === 1 ? '1 pendência' : `${abertas} pendências`, 'ambar', 'Pendências abertas']);
  if (i.etapa === PASSAGEM) saida.push([i.passagem?.situacao === 'aguardando' ? 'Aguardando aceite' : 'Aceita pelos devs', 'azul']);
  if ([PASSAGEM, DESENVOLVIMENTO, HOMOLOGACAO].includes(i.etapa) && i.vinculos.length > 0) {
    saida.push([`Cards dos devs ${i.vinculos.filter((v) => v.concluido).length}/${i.vinculos.length}`, 'azul', 'Encerrados e total']);
  }
  if (i.etapa === HOMOLOGACAO) saida.push(i.aceite_dono ? ['Aceite registrado', 'verde'] : ['Falta o aceite do dono', 'ambar']);
  if (i.inviabilizacao) saida.push([i.inviabilizacao.motivo_nome || 'Motivo não registrado', 'neutra']);
  const ganho = textoDoGanho(i);
  if (ganho) saida.push([ganho, 'verde', 'Ganho estimado']);
  return saida;
}

/** O card no quadro: mesma forma e mesmas cores dos cards dos devs (RF-20). */
export function CardResumido({ ini, config, colorido, className }: {
  ini: Iniciativa; config: ConfiguracaoTD; colorido: boolean; className?: string;
}) {
  const natureza = config.opcoes.natureza.find((o) => o.value === ini.natureza)?.label;
  // Sem prioridade não há pastel, e a tinta preta não apareceria no tema escuro.
  const pastel = colorido && !!ini.prioridade;
  const ink = kanbanCardInkTextClass(pastel);
  return (
    <div
      className={cn('rounded-[8px] border-l-[3px] bg-[var(--color-kanban-card)] p-[12px] text-left shadow-sm',
        !pastel && 'border-l-[var(--color-border)]', className)}
      style={pastel ? getPriorityStyle(ini.prioridade) : undefined}
    >
      <div className="flex items-start justify-between gap-[8px]">
        <span className={cn('line-clamp-2 min-w-0 flex-1 text-sm font-medium', ink)} title={ini.nome}>{ini.nome}</span>
        {ini.pontuacao !== null && (
          <span title="Pontuação da triagem"
            className="inline-flex shrink-0 items-center rounded-full bg-[var(--color-primary)] px-[6px] py-[2px] text-[10px] font-semibold tabular-nums text-[var(--color-primary-foreground)]">
            {textoDaNota(ini.pontuacao)}
          </span>
        )}
      </div>
      <div className={cn('mt-[6px] flex items-center gap-[4px] text-xs', ink)}>
        <Clock className="h-[12px] w-[12px]" />{dias(ini.dias_na_etapa)} na etapa
      </div>
      {ini.bloqueio && (
        <div className={cn(ETIQUETA, CLARAS.vermelha, 'mt-[8px] max-w-full gap-[4px] font-semibold')} title={ini.bloqueio.motivo}>
          <Lock className="h-[10px] w-[10px] shrink-0" />
          <span className="truncate">Bloqueado há {dias(ini.bloqueio.dias)} · {ini.bloqueio.de_quem}</span>
        </div>
      )}
      <div className="mt-[8px] flex flex-wrap gap-[4px]">
        <span className={cn(ETIQUETA, ini.solicitante_nome ? CLARAS.roxa : CLARAS.ambar)}>{ini.solicitante_nome || 'Sem solicitante'}</span>
        {natureza && <span className={cn(ETIQUETA, CLARAS.neutra)}>{natureza}</span>}
        {ini.revisao && ini.etapa !== 'td_valor_confirmado' && <span className={cn(ETIQUETA, tomDaRevisao(ini))}>{textoDaRevisao(ini)}</span>}
        {ini.etapa === 'td_valor_confirmado' && ini.horas_medidas !== null && (
          <span className={cn(ETIQUETA, CLARAS.verde)}>{ini.horas_medidas.toLocaleString('pt-BR')} h/mês medidas</span>)}
        {etiquetasDaEtapa(ini).map(([texto, cor, dica]) => (
          <span key={texto} title={dica} className={cn(ETIQUETA, CLARAS[cor])}>{texto}</span>
        ))}
      </div>
      {ini.descricao && <p className={cn('mt-[8px] line-clamp-2 text-xs', ink)}>{ini.descricao}</p>}
      <div className="mt-[8px] flex items-center justify-between gap-[8px]">
        <div className={cn('flex min-w-0 items-center gap-[6px] text-xs', ink)}>
          {ini.responsavel_cargo
            ? <Badge variant="secondary" className={`shrink-0 whitespace-nowrap rounded-full px-[6px] py-[2px] text-[10px] ${getRoleColor(ini.responsavel_cargo)}`}>{getRoleLabel(ini.responsavel_cargo)}</Badge>
            : <Pessoa className="h-[12px] w-[12px] shrink-0" />}
          <span className="truncate">{ini.responsavel_nome || 'Sem usuário atribuído'}</span>
        </div>
        <span className={cn(ETIQUETA, 'shrink-0 font-medium', pastel ? CLARAS.neutra : cn('bg-[var(--color-muted)]', ink))}>
          {ini.prioridade_nome || 'A definir'}
        </span>
      </div>
    </div>
  );
}

export function CardArrastavel({ ini, config, colorido, pode, abrir }: {
  ini: Iniciativa; config: ConfiguracaoTD; colorido: boolean; pode: boolean; abrir: () => void;
}) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: String(ini.id), disabled: !pode });
  return (
    <button ref={setNodeRef} type="button" data-card-id={ini.id} {...(pode ? { ...attributes, ...listeners } : {})} onClick={abrir}
      className={cn('block w-full rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]',
        pode ? 'card-arrastavel cursor-grab touch-none' : 'cursor-pointer', isDragging && 'card-fantasma')}>
      <CardResumido ini={ini} config={config} colorido={colorido} className="transition-shadow hover:shadow-md" />
    </button>
  );
}
