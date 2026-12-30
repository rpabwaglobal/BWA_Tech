import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { situacaoDoDev } from '@/lib/capacidade';
import { projetoNaSprint } from '@/lib/projetoSprint';
import { capacidadeService, type DevDoCalendario } from '@/services/capacidadeService';
import type { Card } from '@/services/cardService';
import { projectService, type Project } from '@/services/projectService';
import { sprintService, type Sprint } from '@/services/sprintService';

const SELECT =
  'h-9 min-w-0 rounded-md border border-[var(--color-input)] bg-[var(--color-background)] px-2 text-sm';

export type AceiteDaDemanda = {
  sprint: string;
  cards: { nome: string; projeto: string; responsavel: string | null }[];
};

type Linha = { chave: number; nome: string; projeto: string; responsavel: string };

/** Aceitar é dizer em que sprint, projeto e com quem a demanda vira trabalho (RF-31). */
export function AceitarDemanda({ card, projetoSugerido, exigeResponsavel, onAceitar, onCancelar }: {
  card: Card;
  projetoSugerido?: number | null;
  /** Demanda da TD: o servidor recusa card sem responsável. */
  exigeResponsavel: boolean;
  onAceitar: (aceite: AceiteDaDemanda) => Promise<void>;
  onCancelar: () => void;
}) {
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [projetos, setProjetos] = useState<Project[]>([]);
  const [devs, setDevs] = useState<DevDoCalendario[]>([]);
  const [falhou, setFalhou] = useState(false);
  const [sprintId, setSprintId] = useState('');
  const [linhas, setLinhas] = useState<Linha[]>([
    { chave: 0, nome: card.nome, projeto: '', responsavel: card.responsavel ? String(card.responsavel) : '' },
  ]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let ativo = true;
    Promise.all([
      sprintService.getAll(), projectService.getAll(), capacidadeService.calendario({ periodo: '7' }),
    ]).then(([s, p, c]) => {
      if (!ativo) return;
      setSprints(s.filter((x) => !x.is_system && !x.finalizada));
      setProjetos(p.filter((x) => !x.is_system && !x.arquivado && x.nome !== 'Sugestões'));
      setDevs(c.devs);
    }).catch(() => ativo && setFalhou(true));
    return () => { ativo = false; };
  }, []);

  const daSprint = (id: string) => projetos.filter((p) => projetoNaSprint(p, id))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const sugerido = (id: string) =>
    (projetoSugerido && daSprint(id).some((p) => String(p.id) === String(projetoSugerido)) ? String(projetoSugerido) : '');
  const mudar = (chave: number, parcial: Partial<Linha>) =>
    setLinhas((l) => l.map((x) => (x.chave === chave ? { ...x, ...parcial } : x)));

  const completo = !!sprintId && linhas.every((l) =>
    l.nome.trim() && l.projeto && (!exigeResponsavel || l.responsavel));

  return (
    <div className="mt-3 space-y-[12px] rounded-lg border border-[var(--color-border)] p-3">
      {falhou && <p className="text-[var(--color-destructive)]">Não foi possível carregar sprints, projetos e devs. Cancele e tente de novo.</p>}
      <select aria-label="Sprint" className={`${SELECT} w-full sm:w-64`} value={sprintId}
        onChange={(e) => {
          const id = e.target.value;
          const validos = new Set(daSprint(id).map((p) => String(p.id)));
          setSprintId(id);
          setLinhas((l) => l.map((x) => ({ ...x, projeto: validos.has(x.projeto) ? x.projeto : sugerido(id) })));
        }}>
        <option value="">Sprint...</option>
        {sprints.map((s) => <option key={s.id} value={String(s.id)}>{s.nome}</option>)}
      </select>

      {linhas.map((l, n) => (
        <div key={l.chave} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_36px]">
          <Input className="h-9" aria-label={`Nome do card ${n + 1}`} maxLength={200} value={l.nome}
            placeholder="Nome do card" onChange={(e) => mudar(l.chave, { nome: e.target.value })} />
          <select aria-label={`Projeto do card ${n + 1}`} className={SELECT} value={l.projeto} disabled={!sprintId}
            onChange={(e) => mudar(l.chave, { projeto: e.target.value })}>
            <option value="">Projeto...</option>
            {daSprint(sprintId).map((p) => <option key={p.id} value={String(p.id)}>{p.nome}</option>)}
          </select>
          <select aria-label={`Responsável do card ${n + 1}`} className={SELECT} value={l.responsavel}
            onChange={(e) => mudar(l.chave, { responsavel: e.target.value })}>
            <option value="">{exigeResponsavel ? 'Responsável...' : 'Sem responsável'}</option>
            {devs.map((d) => {
              const s = situacaoDoDev(d);
              return (
                <option key={d.id} value={String(d.id)}>
                  {d.nome} · {s.tipo === 'data' ? `livre em ${s.titulo}` : [s.titulo, s.detalhe].filter(Boolean).join(', ')}
                </option>
              );
            })}
          </select>
          {n > 0 && (
            <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Tirar o card ${n + 1}`}
              onClick={() => setLinhas((x) => x.filter((y) => y.chave !== l.chave))}><X className="h-4 w-4" /></Button>
          )}
        </div>
      ))}

      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" size="sm" variant="ghost" className="gap-1.5" disabled={linhas.length >= 20}
          onClick={() => setLinhas((l) => [...l, {
            chave: Math.max(...l.map((x) => x.chave)) + 1, nome: '', projeto: sugerido(sprintId), responsavel: '',
          }])}><Plus className="h-4 w-4" />Outro card</Button>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onCancelar}>Cancelar</Button>
          <Button type="button" size="sm" disabled={!completo || salvando}
            onClick={async () => {
              setSalvando(true);
              await onAceitar({
                sprint: sprintId,
                cards: linhas.map((l) => ({ nome: l.nome.trim(), projeto: l.projeto, responsavel: l.responsavel || null })),
              });
              setSalvando(false);
            }}>
            {linhas.length > 1 ? `Criar ${linhas.length} cards` : 'Criar card'}
          </Button>
        </div>
      </div>
    </div>
  );
}
