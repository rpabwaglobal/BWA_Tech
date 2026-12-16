import { NOME_DO_DADO, dadosBasicosFaltando } from './camposNovos';

/**
 * O QUE FAZER QUANDO UM CARD É SOLTO NUMA COLUNA DA VISÃO "POR STATUS".
 *
 * O quadro do projeto (`ProjectDetails.handleDragEnd`) já decide isto; aqui está
 * o mesmo conjunto de regras, em função pura, porque a visão por status mistura
 * cards de VÁRIOS projetos e a pergunta passa a ser "esta coluna existe no
 * projeto DESTE card?". Se ao mudar uma regra lá você não mudar aqui, os dois
 * quadros passam a discordar sobre o que um card pode fazer.
 *
 * Quem executa o resultado é a tela: esta função só decide e diz o porquê.
 */

export type EtapaDoProjeto = {
  id: string;
  label: string;
  is_terminal: boolean;
  requires_required_data: boolean;
};

export type CardParaArrastar = {
  status: string;
  responsavel?: unknown;
  data_inicio?: unknown;
  data_fim?: unknown;
  prioridade?: string;
  area?: string;
  tipo?: string;
  solicitante_id?: unknown;
  contato_id?: unknown;
};

export type Decisao =
  | { tipo: 'ignorar' }
  | { tipo: 'recusar'; mensagem: string }
  /** Pede o motivo antes de mover (Parado por Pendências). */
  | { tipo: 'pendencia' }
  /** Pede o motivo antes de mover (Inviabilizado). */
  | { tipo: 'inviabilizar' }
  /** Confirmação de conclusão; o card tem tudo o que precisa. */
  | { tipo: 'concluir' }
  /** Falta dado para a coluna de destino: o card NÃO se move. */
  | { tipo: 'faltam_dados'; faltando: string[] }
  /** Move direto. `preencherDataInicio`: entrou em desenvolvimento sem início. */
  | { tipo: 'mover'; preencherDataInicio: boolean };

export type EntradaDaDecisao = {
  card: CardParaArrastar;
  destino: string;
  /** Etapas do quadro do projeto DO CARD (não as da união das colunas). */
  etapasDoProjeto: EtapaDoProjeto[];
  /** Rótulo do destino, para a mensagem quando o projeto não tem a etapa. */
  rotuloDoDestino: string;
  nomeDoProjeto: string;
  sprintFechada: boolean;
  /** Projeto de sistema é isento dos campos novos do RF1. */
  projetoDeSistema: boolean;
  /** Mensagem de `impedimentoParaConcluir` (pedido de data pendente), se houver. */
  impedimentoParaConcluir: string | null;
  /** `ehOpcaoAtual` dos campos Prioridade/Área/Tipo, injetada para manter esta função pura. */
  opcaoAtual: (campo: 'prioridade' | 'area' | 'tipo', valor: string | undefined) => boolean;
};

/** Campos do RF1 cobrados em etapa de trabalho; ESPELHA `projects/campos_novos.py`. */
function camposNovosFaltando(e: EntradaDaDecisao): string[] {
  const falta: string[] = [];
  if (!e.opcaoAtual('prioridade', e.card.prioridade)) falta.push('prioridade');
  if (!e.opcaoAtual('area', e.card.area)) falta.push('área');
  if (!e.opcaoAtual('tipo', e.card.tipo)) falta.push('tipo');
  if (!e.card.solicitante_id) falta.push('solicitante');
  if (!e.card.contato_id) falta.push('contato');
  return falta;
}

export function decidirMovimento(e: EntradaDaDecisao): Decisao {
  const { card, destino } = e;

  if (e.sprintFechada) {
    return { tipo: 'recusar', mensagem: 'Cards de sprints finalizadas não podem ser movidos.' };
  }
  // Entregue ou inviabilizado não volta arrastando (reabrir é um pedido, RF3).
  if (card.status === 'finalizado' || card.status === 'inviabilizado') return { tipo: 'ignorar' };
  if (card.status === destino) return { tipo: 'ignorar' };

  // A coluna existe na tela porque ALGUM projeto a tem. Soltar o card numa coluna
  // que o projeto dele não desenha o faria sumir do quadro dele.
  const etapa = e.etapasDoProjeto.find((s) => s.id === destino);
  if (!etapa) {
    return {
      tipo: 'recusar',
      mensagem: `O projeto "${e.nomeDoProjeto}" não tem a etapa "${e.rotuloDoDestino}". `
        + 'O card só pode ir para as etapas do próprio projeto.',
    };
  }

  if (destino === 'inviabilizado') return { tipo: 'inviabilizar' };
  if (destino === 'parado_pendencias') return { tipo: 'pendencia' };

  if (destino === 'finalizado') {
    if (e.impedimentoParaConcluir) return { tipo: 'recusar', mensagem: e.impedimentoParaConcluir };
    const faltando = dadosBasicosFaltando(card, true).map((c) => NOME_DO_DADO[c]);
    return faltando.length > 0 ? { tipo: 'faltam_dados', faltando } : { tipo: 'concluir' };
  }

  // Em desenvolvimento sem início: o início é o instante da entrada. Conta ANTES de
  // validar, senão o card seria barrado por um campo que se preenche sozinho.
  const preencherDataInicio = destino === 'em_desenvolvimento' && !card.data_inicio;

  if (etapa.requires_required_data) {
    const alvo = preencherDataInicio ? { ...card, data_inicio: 'agora' } : card;
    const faltando: string[] = dadosBasicosFaltando(alvo, true).map((c) => NOME_DO_DADO[c]);
    // Campos novos: só em etapa de trabalho (exige dados e não é terminal), e nunca
    // em projeto de sistema.
    if (!e.projetoDeSistema && !etapa.is_terminal) faltando.push(...camposNovosFaltando(e));
    if (faltando.length > 0) return { tipo: 'faltam_dados', faltando };
  }

  return { tipo: 'mover', preencherDataInicio };
}
