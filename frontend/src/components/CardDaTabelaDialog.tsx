import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserSelect } from '@/components/ui/user-select';
import type { User } from '@/services/userService';
import type { Retorno } from '@/lib/voltar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';
import { mensagemDeErro } from '@/lib/demandas';
import { hasPermission } from '@/lib/permissions';
import { COLUNAS, ehCardLegado, type LinhaDaTabela } from '@/lib/tabelaDeCards';
import {
  CARD_AREAS_ATUAIS,
  CARD_PRIORITIES_ATUAIS,
  CARD_TYPES_ATUAIS,
  cardService,
  type LinhaDoLog,
} from '@/services/cardService';

const SELECT =
  'h-9 w-full rounded-md border border-[var(--color-input)] bg-[var(--color-background)] px-2 text-sm';

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const ATUAIS = {
  area: CARD_AREAS_ATUAIS.map((o) => o.value),
  tipo: CARD_TYPES_ATUAIS.map((o) => o.value),
  prioridade: CARD_PRIORITIES_ATUAIS.map((o) => o.value),
};

/**
 * O card aberto na Tela de cards (PRD RF7): os dados e o log de mudanças dele. O
 * log só vem para quem tem `view_card_log`. Card encerrado com classificação
 * antiga pode ser reclassificado aqui, só com as opções novas (RF8).
 */
export function CardDaTabelaDialog({
  card,
  onFechar,
  onAtualizado,
  usuarios,
  retorno,
}: {
  card: LinhaDaTabela | null;
  onFechar: () => void;
  onAtualizado: () => void;
  /** Com a lista de pessoas, o diálogo deixa trocar o responsável (a Capacidade usa para atribuir o backlog). */
  usuarios?: User[];
  /** Para onde o "Voltar" do projeto leva (a tela que abriu este diálogo). */
  retorno?: Retorno;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const podeVerLog = hasPermission(user, 'view_card_log');
  const [log, setLog] = useState<LinhaDoLog[] | null>(null);
  const [novo, setNovo] = useState({ area: '', tipo: '', prioridade: '' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [responsavel, setResponsavel] = useState('');

  useEffect(() => {
    if (!card) return;
    let ativo = true;
    setErro('');
    setResponsavel(card.responsavel != null ? String(card.responsavel) : '');
    setNovo({
      area: ATUAIS.area.includes(card.area) ? card.area : '',
      tipo: ATUAIS.tipo.includes(card.tipo) ? card.tipo : '',
      prioridade: ATUAIS.prioridade.includes(card.prioridade) ? card.prioridade : '',
    });
    setLog(null);
    if (podeVerLog) {
      cardService
        .logMudancas(card.id)
        .then((l) => ativo && setLog(l))
        .catch(() => ativo && setLog([]));
    }
    return () => {
      ativo = false;
    };
  }, [card, podeVerLog]);

  const legado = card ? ehCardLegado(card, ATUAIS) : false;

  const trocarResponsavel = async () => {
    if (!card) return;
    setSalvando(true);
    setErro('');
    try {
      await cardService.update(String(card.id), { responsavel: responsavel || null });
      onAtualizado();
      onFechar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível trocar o responsável.'));
    } finally {
      setSalvando(false);
    }
  };

  const reclassificar = async () => {
    if (!card) return;
    setSalvando(true);
    setErro('');
    try {
      await cardService.update(String(card.id), {
        area: novo.area,
        tipo: novo.tipo,
        prioridade: novo.prioridade,
      });
      onAtualizado();
      onFechar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível reclassificar o card.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={card !== null} onOpenChange={(v) => !v && onFechar()} containerClassName="max-w-3xl">
      <DialogContent onClose={onFechar} className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{card?.nome}</DialogTitle>
          <DialogDescription>
            {card?.projeto_nome} · {card?.sprint_nome || 'sem sprint'}
          </DialogDescription>
        </DialogHeader>

        {card && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {COLUNAS.slice(3).map((c) => (
                <div key={c.rotulo}>
                  <dt className="text-xs text-[var(--color-muted-foreground)]">{c.rotulo}</dt>
                  <dd>{c.valor(card) || '—'}</dd>
                </div>
              ))}
            </dl>

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/projeto/${card.projeto}/card/${card.id}`, { state: retorno })}
              >
                Abrir no projeto para editar
              </Button>
            </div>

            {usuarios && (
              <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
                <div className="text-sm font-medium">Responsável</div>
                <UserSelect users={usuarios} value={responsavel} onChange={setResponsavel} placeholder="Sem responsável" />
                {erro && !legado && <p className="text-sm text-[var(--color-destructive)]">{erro}</p>}
                <Button size="sm" disabled={salvando || responsavel === (card.responsavel != null ? String(card.responsavel) : '')}
                  onClick={trocarResponsavel}>
                  {salvando ? 'Salvando…' : 'Salvar responsável'}
                </Button>
              </div>
            )}

            {legado && (
              <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
                <div className="text-sm font-medium">Reclassificar (card com classificação antiga)</div>
                <div className="grid grid-cols-3 gap-2">
                  <select className={SELECT} value={novo.area}
                    onChange={(e) => setNovo({ ...novo, area: e.target.value })}>
                    <option value="">Área…</option>
                    {CARD_AREAS_ATUAIS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <select className={SELECT} value={novo.tipo}
                    onChange={(e) => setNovo({ ...novo, tipo: e.target.value })}>
                    <option value="">Tipo…</option>
                    {CARD_TYPES_ATUAIS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <select className={SELECT} value={novo.prioridade}
                    onChange={(e) => setNovo({ ...novo, prioridade: e.target.value })}>
                    <option value="">Prioridade…</option>
                    {CARD_PRIORITIES_ATUAIS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                {erro && <p className="text-sm text-[var(--color-destructive)]">{erro}</p>}
                <Button size="sm" disabled={salvando || !novo.area || !novo.tipo || !novo.prioridade}
                  onClick={reclassificar}>
                  {salvando ? 'Salvando…' : 'Reclassificar'}
                </Button>
              </div>
            )}

            <div>
              <div className="mb-1 text-sm font-medium">Log de mudanças</div>
              {!podeVerLog ? (
                <p className="text-sm text-[var(--color-muted-foreground)]">
                  O log do card é de supervisor ou gerente.
                </p>
              ) : log === null ? (
                <p className="text-sm text-[var(--color-muted-foreground)]">Carregando…</p>
              ) : log.length === 0 ? (
                <p className="text-sm text-[var(--color-muted-foreground)]">Nenhuma mudança registrada.</p>
              ) : (
                <ul className="divide-y divide-[var(--color-border)] text-sm">
                  {log.map((l) => (
                    <li key={l.id} className="py-2">
                      <div>
                        <strong>{l.campo_rotulo}</strong>: {l.valor_anterior || '(vazio)'} →{' '}
                        {l.valor_novo || '(vazio)'}{' '}
                        <span className="text-xs text-[var(--color-muted-foreground)]">({l.acao_display})</span>
                      </div>
                      <div className="text-xs text-[var(--color-muted-foreground)]">
                        {l.usuario_nome} · {dataHora(l.criado_em)}
                        {l.aprovado_por ? ` · aprovado por ${l.aprovado_por}` : ''}
                        {l.motivo ? ` · motivo: ${l.motivo}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
