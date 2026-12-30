import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AceitarDemanda } from '@/components/AceitarDemanda';
import { OrigemNaTD } from '@/components/transformacao/DadosDaTD';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';
import { usePendencias } from '@/hooks/usePendencias';
import { EVENTO_ABRIR_APROVACOES, filasQueAvalia } from '@/lib/aprovacoes';
import { ehSoDia, rotuloDaData } from '@/lib/datasTravadas';
import { projetoNaSprint } from '@/lib/projetoSprint';
import { ROUTES } from '@/routes';
import { CardsDoDevDaSolicitacao } from '@/components/CardsDoDevDaSolicitacao';
import { Input } from '@/components/ui/input';
import type { AbaDeAprovacao } from '@/services/aprovacoesService';
import { cardDateChangeRequestService } from '@/services/cardDateChangeRequestService';
import { cardReopenRequestService } from '@/services/cardReopenRequestService';
import { cardService } from '@/services/cardService';
import { demandaProcessosService } from '@/services/demandaProcessosService';
import { projectService, type Project } from '@/services/projectService';
import { sprintService, type Sprint } from '@/services/sprintService';
import { transformacaoService, type OrigemTD } from '@/services/transformacaoService';

const ABAS: { chave: AbaDeAprovacao; rotulo: string }[] = [
  { chave: 'demandas', rotulo: 'Demandas a avaliar' },
  { chave: 'processos', rotulo: 'Demandas de processos' },
  { chave: 'datas', rotulo: 'Solicitações de data' },
  { chave: 'reaberturas', rotulo: 'Reabertura de cards' },
];

const dataHora = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-';

/** Data prevista é só o dia; as reais levam a hora. */
const formatarData = (campo: string | undefined, iso?: string | null) =>
  !iso ? '-' : ehSoDia(campo ?? 'data_fim')
    ? new Date(iso).toLocaleDateString('pt-BR')
    : dataHora(iso);

const SELECT =
  'h-9 rounded-md border border-[var(--color-input)] bg-[var(--color-background)] px-2 text-sm';

/**
 * Sprint e projeto da demanda de PROCESSOS. O resto se preenche no formulário de card, que é
 * onde ela é aceita; por isso não usa o `AceitarDemanda`, que já cria os cards.
 */
function EscolherDestino({
  onAceitar,
  onCancelar,
}: {
  onAceitar: (sprintId: string, projetoId: string) => Promise<void> | void;
  onCancelar: () => void;
}) {
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [projetos, setProjetos] = useState<Project[]>([]);
  const [sprintId, setSprintId] = useState('');
  const [projetoId, setProjetoId] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    void Promise.all([sprintService.getAll(), projectService.getAll()]).then(([s, p]) => {
      setSprints(s.filter((x) => !x.is_system && !x.finalizada));
      setProjetos(p);
    });
  }, []);

  const daSprint = projetos
    .filter((p) => !p.is_system && !p.arquivado && p.nome !== 'Sugestões')
    .filter((p) => projetoNaSprint(p, sprintId))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select
        aria-label="Sprint"
        className={`${SELECT} w-36`}
        value={sprintId}
        onChange={(e) => {
          setSprintId(e.target.value);
          setProjetoId('');
        }}
      >
        <option value="">Sprint...</option>
        {sprints.map((s) => (
          <option key={s.id} value={String(s.id)}>
            {s.nome}
          </option>
        ))}
      </select>
      <select
        aria-label="Projeto"
        className={`${SELECT} w-0 min-w-[12rem] flex-1`}
        value={projetoId}
        disabled={!sprintId}
        onChange={(e) => setProjetoId(e.target.value)}
      >
        <option value="">Projeto...</option>
        {daSprint.map((p) => (
          <option key={p.id} value={String(p.id)}>
            {p.nome}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        disabled={!sprintId || !projetoId || salvando}
        onClick={async () => {
          setSalvando(true);
          await onAceitar(sprintId, projetoId);
          setSalvando(false);
        }}
      >
        Confirmar
      </Button>
      <Button size="sm" variant="outline" onClick={onCancelar}>
        Cancelar
      </Button>
    </div>
  );
}

function Linha({ titulo, children, acoes }: { titulo: string; children: ReactNode; acoes: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-[var(--color-border)] p-3">
      <div className="min-w-0 flex-1 text-sm">
        <div className="truncate font-medium">{titulo}</div>
        {children}
      </div>
      <div className="flex shrink-0 gap-2">{acoes}</div>
    </div>
  );
}

/** O painel "Aprovações" (PRD RF9): as três filas que viviam na tela de Projetos. */
export function AprovacoesDialog() {
  const { user } = useAuth();
  const avalia = filasQueAvalia(user);
  const [open, setOpen] = useState(false);
  const navegar = useNavigate();
  const [aba, setAba] = useState<AbaDeAprovacao>('demandas');
  const [aberta, setAberta] = useState<string | null>(null);
  const [aceitando, setAceitando] = useState<string | null>(null);
  const [recusando, setRecusando] = useState<string | null>(null);
  // O motivo da recusa de data é obrigatório e fica no log do card (RF2).
  const [motivoRecusa, setMotivoRecusa] = useState('');
  const [erro, setErro] = useState('');
  const { pendencias, carregando, recarregar } = usePendencias(open);

  // As demandas que vieram da Transformação Digital, com os dados do card de lá.
  const [origens, setOrigens] = useState<Record<string, OrigemTD[]>>({});
  const idsDasDemandas = pendencias.demandas.map((c) => c.id).join(',');
  useEffect(() => {
    if (!open || !idsDasDemandas) return;
    let ativo = true;
    transformacaoService.origem(idsDasDemandas.split(','))
      .then((r) => ativo && setOrigens(r))
      .catch(() => undefined);
    return () => { ativo = false; };
  }, [open, idsDasDemandas]);

  useEffect(() => {
    const abrir = (e: Event) => {
      const pedida = (e as CustomEvent<{ aba?: AbaDeAprovacao }>).detail?.aba;
      const comPendencia = ABAS.find((a) => a.chave === pedida)?.chave;
      setAba(comPendencia ?? 'demandas');
      setErro('');
      setAceitando(null);
      setRecusando(null);
      setAberta(null);
      setOpen(true);
    };
    window.addEventListener(EVENTO_ABRIR_APROVACOES, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_APROVACOES, abrir);
  }, []);

  const executar = async (acao: () => Promise<unknown>) => {
    setErro('');
    try {
      await acao();
      setAceitando(null);
      setRecusando(null);
      setMotivoRecusa('');
    } catch (e) {
      const data = (e as { response?: { data?: Record<string, unknown> } }).response?.data;
      const primeiro = data ? (data.detail ?? Object.values(data)[0]) : null;
      setErro(String(Array.isArray(primeiro) ? primeiro[0] : primeiro || 'Não foi possível salvar.'));
    }
    // Mesmo na falha: o pedido pode já ter sido avaliado por outra pessoa.
    window.dispatchEvent(new CustomEvent('solicitacoesChanged'));
    await recarregar();
  };

  /** Recusa que exige motivo. A falha é de propósito: `executar` mostra o texto e deixa o campo aberto. */
  const comMotivo = (enviar: (motivo: string) => Promise<unknown>): Promise<unknown> => {
    const motivo = motivoRecusa.trim();
    return motivo
      ? enviar(motivo)
      : Promise.reject({ response: { data: { detail: 'Informe o motivo da recusa.' } } });
  };

  /** Recusar pede um segundo clique: não há como desfazer pela tela. */
  const decisao = (chave: string, aprovar: () => void, recusar: () => Promise<unknown>, rotulo = 'Aprovar') => (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (recusando === chave) return void executar(recusar);
          // O motivo digitado para outro pedido não pode ir junto com este.
          setMotivoRecusa('');
          setRecusando(chave);
        }}
      >
        {recusando === chave ? 'Confirmar recusa' : 'Recusar'}
      </Button>
      <Button size="sm" onClick={aprovar}>
        {rotulo}
      </Button>
    </>
  );

  const vazio = (texto: string) => (
    <p className="py-6 text-center text-sm text-[var(--color-muted-foreground)]">
      {carregando ? 'Carregando...' : texto}
    </p>
  );
  const fraco = 'mt-1 text-[var(--color-muted-foreground)]';

  return (
    <Dialog open={open} onOpenChange={setOpen} containerClassName="max-w-3xl">
      <DialogContent onClose={() => setOpen(false)}>
        <DialogHeader>
          <DialogTitle>Aprovações</DialogTitle>
          <DialogDescription>O que está esperando uma decisão.</DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {ABAS.map((a) => (
              <Button
                key={a.chave}
                type="button"
                size="sm"
                variant={aba === a.chave ? 'default' : 'outline'}
                onClick={() => setAba(a.chave)}
              >
                {a.rotulo} ({pendencias[a.chave].length})
              </Button>
            ))}
          </div>

          {erro && (
            <div className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-[var(--color-destructive)] dark:border-red-900 dark:bg-red-950/40">
              {erro}
            </div>
          )}

          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {aba === 'demandas' &&
              (pendencias.demandas.length === 0
                ? vazio('Não há demandas para serem avaliadas.')
                : pendencias.demandas.map((card) => {
                  const daTD = origens[String(card.id)]?.[0];
                  return (
                    <Linha
                      key={card.id}
                      titulo={card.nome}
                      acoes={
                        avalia.demandas && aceitando !== String(card.id)
                          ? decisao(
                              `demanda-${card.id}`,
                              () => setAceitando(String(card.id)),
                              () => (daTD
                                ? comMotivo((motivo) => cardService.recusarDemanda(card.id, motivo))
                                : cardService.recusarDemanda(card.id)),
                              'Aceitar',
                            )
                          : null
                      }
                    >
                      <div className={fraco}>
                        {card.criado_por_name || 'Usuário desconhecido'} · {dataHora(card.created_at)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge variant="outline">{card.area_display || card.area}</Badge>
                        <Badge variant="outline">{card.tipo_display || card.tipo}</Badge>
                        <Badge variant="outline">{card.prioridade_display || card.prioridade}</Badge>
                      </div>
                      {daTD && <div className="mt-2"><OrigemNaTD origem={daTD} /></div>}
                      {card.descricao && (
                        <button
                          type="button"
                          className={`${fraco} block w-full whitespace-pre-wrap break-words text-left ${
                            aberta === String(card.id) ? '' : 'line-clamp-2'
                          }`}
                          onClick={() => setAberta(aberta === String(card.id) ? null : String(card.id))}
                        >
                          {card.descricao}
                        </button>
                      )}
                      {card.script_url && /^https?:\/\//i.test(card.script_url) && (
                        <a
                          href={card.script_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 block truncate text-[var(--color-primary)] hover:underline"
                        >
                          {card.script_url}
                        </a>
                      )}
                      {aceitando === String(card.id) && (
                        <AceitarDemanda
                          card={card}
                          onCancelar={() => setAceitando(null)}
                          projetoSugerido={daTD?.projeto_sugerido}
                          exigeResponsavel={!!daTD}
                          onAceitar={(aceite) => executar(() => cardService.aceitarDemanda(card.id, aceite))}
                        />
                      )}
                      {daTD && recusando === `demanda-${card.id}` && (
                        <Input
                          className="mt-2"
                          autoFocus
                          placeholder="Motivo da devolução (obrigatório)"
                          value={motivoRecusa}
                          onChange={(e) => setMotivoRecusa(e.target.value)}
                        />
                      )}
                    </Linha>
                  );
                }))}

            {aba === 'processos' &&
              (pendencias.processos.length === 0
                ? vazio('Não há demandas de processos para serem avaliadas.')
                : pendencias.processos.map((demanda) => (
                    <Linha
                      key={demanda.id}
                      titulo={demanda.titulo}
                      acoes={
                        avalia.processos && aceitando !== `processo-${demanda.id}`
                          ? decisao(
                              `processo-${demanda.id}`,
                              () => setAceitando(`processo-${demanda.id}`),
                              () => {
                                // Falha de propósito: o `executar` mostra o texto e deixa o campo aberto.
                                if (!motivoRecusa.trim()) {
                                  return Promise.reject({
                                    response: {
                                      data: { detail: 'Informe a justificativa da recusa.' },
                                    },
                                  });
                                }
                                return demandaProcessosService.recusar(demanda.id, motivoRecusa.trim());
                              },
                              'Aceitar',
                            )
                          : null
                      }
                    >
                      <div className={fraco}>
                        {demanda.codigo} · {demanda.solicitante_nome || 'Solicitante não informado'} ·{' '}
                        {dataHora(demanda.created_at)}
                      </div>
                      <div className={`${fraco} whitespace-pre-wrap break-words`}>{demanda.descricao}</div>
                      {recusando === `processo-${demanda.id}` && (
                        <Input
                          className="mt-2"
                          placeholder="Justificativa da recusa (obrigatória)"
                          value={motivoRecusa}
                          onChange={(e) => setMotivoRecusa(e.target.value)}
                        />
                      )}
                      {aceitando === `processo-${demanda.id}` && (
                        <EscolherDestino
                          onCancelar={() => setAceitando(null)}
                          // Abre o formulário de card do projeto, preenchido; a demanda só é
                          // aceita quando o card for salvo.
                          onAceitar={(sprintId, projetoId) => {
                            setOpen(false);
                            navegar(
                              `${ROUTES.projeto(projetoId)}?newCard=1&demandaProcessos=${demanda.id}&naSprint=${sprintId}`,
                            );
                          }}
                        />
                      )}
                    </Linha>
                  )))}

            {aba === 'datas' &&
              (pendencias.datas.length === 0
                ? vazio('Não há solicitações de data pendentes.')
                : pendencias.datas.map((req) => (
                    <Linha
                      key={req.id}
                      titulo={req.card_detail?.nome || `Card #${req.card}`}
                      acoes={
                        avalia.datas
                          ? decisao(
                              `data-${req.id}`,
                              () => void executar(() => cardDateChangeRequestService.approve(req.id)),
                              () => comMotivo((motivo) => cardDateChangeRequestService.reject(req.id, motivo)),
                            )
                          : <Badge variant="secondary">Somente avaliadores</Badge>
                      }
                    >
                      <div className={fraco}>Solicitante: {req.requested_by_name || req.requested_by}</div>
                      <div className={fraco}>
                        {rotuloDaData(req.campo ?? 'data_fim')}:{' '}
                        {formatarData(req.campo, req.valor_atual ?? req.card_detail?.data_fim)} → Nova:{' '}
                        <strong>{formatarData(req.campo, req.requested_date)}</strong>
                      </div>
                      {req.prazo_solicitante && (
                        <div className={fraco}>
                          Prazo para o solicitante:{' '}
                          {new Date(`${req.prazo_solicitante}T00:00:00`).toLocaleDateString('pt-BR')}
                        </div>
                      )}
                      {req.passa_do_prazo_solicitante && (
                        <div className="mt-1 font-medium text-amber-700">
                          Atenção: a nova data passa do prazo combinado com o solicitante.
                        </div>
                      )}
                      {req.reason && <div className={fraco}>Motivo: {req.reason}</div>}
                      <CardsDoDevDaSolicitacao devId={req.card_detail?.responsavel} cardId={req.card} />
                      {recusando === `data-${req.id}` && (
                        <Input
                          className="mt-2"
                          placeholder="Motivo da recusa (obrigatório)"
                          value={motivoRecusa}
                          onChange={(e) => setMotivoRecusa(e.target.value)}
                        />
                      )}
                    </Linha>
                  )))}

            {aba === 'reaberturas' &&
              (pendencias.reaberturas.length === 0
                ? vazio('Não há solicitações de reabertura pendentes.')
                : pendencias.reaberturas.map((req) => (
                    <Linha
                      key={req.id}
                      titulo={req.card_detail?.nome || `Card #${req.card}`}
                      acoes={
                        avalia.reaberturas
                          ? decisao(
                              `reabertura-${req.id}`,
                              () => void executar(() => cardReopenRequestService.approve(req.id)),
                              () => cardReopenRequestService.reject(req.id),
                            )
                          : <Badge variant="secondary">Somente avaliadores</Badge>
                      }
                    >
                      <div className={fraco}>
                        Solicitante: {req.requested_by_name || req.requested_by}
                        {req.card_detail?.projeto_detail?.nome
                          ? ` · Projeto: ${req.card_detail.projeto_detail.nome}`
                          : ''}
                      </div>
                      <div className={fraco}>
                        {req.card_detail?.status_display || 'Fechado'}
                        {req.card_detail?.finalizado_em
                          ? ` em ${dataHora(req.card_detail.finalizado_em)}`
                          : ''}
                        {' → volta para "A Desenvolver" com entrega em '}
                        {dataHora(req.nova_data_entrega)}
                      </div>
                      {req.reason && <div className={fraco}>Motivo: {req.reason}</div>}
                    </Linha>
                  )))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
