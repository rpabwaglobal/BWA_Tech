import { FilterSelect } from '@/components/ui/filter-select';
import { Input } from '@/components/ui/input';
import { UserSelect } from '@/components/ui/user-select';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import type { FiltrosDeIndicadores } from '@/lib/indicadores';
import { CARD_AREAS, CARD_PRIORITIES, CARD_TYPES } from '@/services/cardService';
import type { Sprint } from '@/services/sprintService';
import type { User } from '@/services/userService';

type Props = {
  filtros: FiltrosDeIndicadores;
  onMudar: (chave: keyof FiltrosDeIndicadores, valor: string) => void;
  onLimpar: () => void;
  sprints: Sprint[];
  usuarios: User[];
  /** Quantos cards sobram depois dos filtros, para a pessoa ver o tamanho do recorte. */
  total: number;
};

/**
 * Os filtros da tela Métricas, num lugar só (aba Projetos e Cards). Valem para a página
 * inteira — indicadores, rankings, mapa de calor, projetos —, então filtrar a sprint aqui
 * é filtrar a sprint em todo gráfico que tem sprint. O período é a data de criação do card.
 */
export function FiltrosDasMetricas({ filtros, onMudar, onLimpar, sprints, usuarios, total }: Props) {
  const ativos = Object.values(filtros).filter((v) => v).length;
  return (
    <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Filtros</h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Valem para todos os gráficos da página. O período é a data de criação do card.
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-[var(--color-muted-foreground)]">{total} card(s) no recorte</span>
          {ativos > 0 && (
            <Button variant="outline" size="sm" className="gap-1" onClick={onLimpar}>
              <X className="h-3.5 w-3.5" /> Limpar ({ativos})
            </Button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
        <FilterSelect options={sprints.map((s) => ({ value: String(s.id), label: s.nome }))}
          value={filtros.sprint ?? ''} onChange={(v) => onMudar('sprint', v)} placeholder="Sprint" />
        <UserSelect users={usuarios} value={filtros.responsavel ?? ''}
          onChange={(v) => onMudar('responsavel', v)} placeholder="Dev" />
        <FilterSelect options={CARD_AREAS} value={filtros.area ?? ''} onChange={(v) => onMudar('area', v)} placeholder="Área" />
        <FilterSelect options={CARD_TYPES} value={filtros.tipo ?? ''} onChange={(v) => onMudar('tipo', v)} placeholder="Tipo" />
        <FilterSelect options={CARD_PRIORITIES} value={filtros.prioridade ?? ''}
          onChange={(v) => onMudar('prioridade', v)} placeholder="Prioridade" />
        <Input type="date" aria-label="Criados a partir de" value={filtros.criacao_de ?? ''}
          onChange={(e) => onMudar('criacao_de', e.target.value)} />
        <Input type="date" aria-label="Criados até" value={filtros.criacao_ate ?? ''}
          onChange={(e) => onMudar('criacao_ate', e.target.value)} />
        <Input placeholder="Solicitante" value={filtros.solicitante ?? ''}
          onChange={(e) => onMudar('solicitante', e.target.value)} />
        <Input placeholder="Contato" value={filtros.contato ?? ''}
          onChange={(e) => onMudar('contato', e.target.value)} />
      </div>
    </section>
  );
}
