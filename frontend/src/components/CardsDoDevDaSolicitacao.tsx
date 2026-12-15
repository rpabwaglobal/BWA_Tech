import { useState } from 'react';
import { capacidadeService, type CardDaCapacidade } from '@/services/capacidadeService';

function dia(d: string | null | undefined) {
  return d ? d.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '—';
}

/**
 * Os cards abertos do dev dono do pedido (PRD RF2: o painel de aprovação mostra "os
 * cards do dev, com o da solicitação em destaque"). Só é buscado quando a pessoa
 * abre a lista: com dezenas de pedidos pendentes, uma consulta por linha seria
 * desperdício, e quase ninguém abre todas.
 */
export function CardsDoDevDaSolicitacao({ devId, cardId }: { devId: number | string | null | undefined; cardId: number | string }) {
  const [cards, setCards] = useState<CardDaCapacidade[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState(false);

  if (!devId) return null;

  const alternar = () => {
    const abrir = !aberto;
    setAberto(abrir);
    if (abrir && cards === null) {
      capacidadeService
        .cardsDosDevs({ responsavel: String(devId) })
        .then(setCards)
        .catch(() => setErro(true));
    }
  };

  return (
    <div className="mt-2">
      <button type="button" onClick={alternar} className="text-xs font-medium text-[var(--color-primary)] underline">
        {aberto ? 'Esconder cards do dev' : 'Ver cards do dev'}
      </button>
      {aberto && (
        <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-md border border-[var(--color-border)] p-2 text-xs">
          {erro && <p className="text-red-600">Não foi possível carregar os cards do dev.</p>}
          {cards === null && !erro && <p>Carregando…</p>}
          {cards?.length === 0 && <p>O dev não tem outros cards abertos.</p>}
          {cards?.map((c) => (
            <div key={c.id}
              className={`flex justify-between gap-2 rounded px-1.5 py-1 ${String(c.id) === String(cardId) ? 'bg-amber-500/20 font-semibold' : ''}`}>
              <span className="truncate">{String(c.id) === String(cardId) ? '➜ ' : ''}{c.nome} · {c.projeto_nome}</span>
              <span className="shrink-0">
                {c.sem_data_prevista ? 'sem data prevista' : `${dia(c.data_inicio_prevista)} a ${dia(c.data_fim_prevista ?? c.data_fim)}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
