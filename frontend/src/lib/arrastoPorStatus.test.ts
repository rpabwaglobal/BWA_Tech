import { describe, expect, it } from 'vitest';
import { decidirMovimento, type CardParaArrastar, type EntradaDaDecisao, type EtapaDoProjeto } from './arrastoPorStatus';

const ETAPAS: EtapaDoProjeto[] = [
  { id: 'a_desenvolver', label: 'A Desenvolver', is_terminal: false, requires_required_data: false },
  { id: 'em_desenvolvimento', label: 'Em Desenvolvimento', is_terminal: false, requires_required_data: true },
  { id: 'parado_pendencias', label: 'Parado por Pendências', is_terminal: false, requires_required_data: true },
  { id: 'finalizado', label: 'Finalizado', is_terminal: true, requires_required_data: true },
  { id: 'inviabilizado', label: 'Inviabilizado', is_terminal: true, requires_required_data: false },
];

const COMPLETO = {
  status: 'a_desenvolver', responsavel: '1', data_inicio: '2026-12-01', data_fim: '2026-12-20',
  prioridade: 'x', area: 'x', tipo: 'x', solicitante_id: 's', contato_id: 'c',
};

function entrada(sobre: Omit<Partial<EntradaDaDecisao>, 'card'> & { card?: Partial<CardParaArrastar> }): EntradaDaDecisao {
  const { card, ...resto } = sobre;
  return {
    card: { ...COMPLETO, ...card },
    destino: 'em_desenvolvimento',
    etapasDoProjeto: ETAPAS,
    rotuloDoDestino: 'Em Desenvolvimento',
    nomeDoProjeto: 'Portal',
    sprintFechada: false,
    projetoDeSistema: false,
    impedimentoParaConcluir: null,
    opcaoAtual: () => true,
    ...resto,
  };
}

describe('decidirMovimento', () => {
  it('move direto quando o card tem tudo', () => {
    expect(decidirMovimento(entrada({}))).toEqual({ tipo: 'mover', preencherDataInicio: false });
  });

  it('recusa em sprint fechada', () => {
    expect(decidirMovimento(entrada({ sprintFechada: true })).tipo).toBe('recusar');
  });

  it('ignora card já entregue e soltar na própria coluna', () => {
    expect(decidirMovimento(entrada({ card: { status: 'finalizado' } }))).toEqual({ tipo: 'ignorar' });
    expect(decidirMovimento(entrada({ destino: 'a_desenvolver' }))).toEqual({ tipo: 'ignorar' });
  });

  it('recusa coluna que o projeto do card não tem, dizendo qual', () => {
    const r = decidirMovimento(entrada({
      destino: 'em_homologacao', rotuloDoDestino: 'Em Homologação',
    }));
    expect(r.tipo).toBe('recusar');
    expect(r.tipo === 'recusar' && r.mensagem).toContain('Em Homologação');
  });

  it('pendência e inviabilização pedem o motivo antes de mover', () => {
    expect(decidirMovimento(entrada({ destino: 'parado_pendencias' })).tipo).toBe('pendencia');
    expect(decidirMovimento(entrada({ destino: 'inviabilizado' })).tipo).toBe('inviabilizar');
  });

  it('finalizar pede confirmação, e barra por data pendente ou dado faltando', () => {
    expect(decidirMovimento(entrada({ destino: 'finalizado' })).tipo).toBe('concluir');
    expect(decidirMovimento(entrada({ destino: 'finalizado', impedimentoParaConcluir: 'data pendente' })))
      .toEqual({ tipo: 'recusar', mensagem: 'data pendente' });
    expect(decidirMovimento(entrada({ destino: 'finalizado', card: { data_fim: '' } })))
      .toEqual({ tipo: 'faltam_dados', faltando: ['prazo de entrega'] });
  });

  it('entrar em desenvolvimento sem início preenche o início em vez de barrar', () => {
    expect(decidirMovimento(entrada({ card: { data_inicio: '' } })))
      .toEqual({ tipo: 'mover', preencherDataInicio: true });
  });

  it('etapa de trabalho cobra os campos novos; projeto de sistema é isento', () => {
    const semSolicitante = { solicitante_id: '' };
    expect(decidirMovimento(entrada({ card: semSolicitante })))
      .toEqual({ tipo: 'faltam_dados', faltando: ['solicitante'] });
    expect(decidirMovimento(entrada({ card: semSolicitante, projetoDeSistema: true })).tipo).toBe('mover');
  });

  it('valor antigo de prioridade conta como pendência', () => {
    const r = decidirMovimento(entrada({ opcaoAtual: (campo) => campo !== 'prioridade' }));
    expect(r).toEqual({ tipo: 'faltam_dados', faltando: ['prioridade'] });
  });

  it('coluna que não exige dados não cobra nada', () => {
    const r = decidirMovimento(entrada({
      card: { status: 'em_desenvolvimento', responsavel: '', data_inicio: '', data_fim: '' },
      destino: 'a_desenvolver', rotuloDoDestino: 'A Desenvolver',
    }));
    expect(r).toEqual({ tipo: 'mover', preencherDataInicio: false });
  });
});
