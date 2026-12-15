import { describe, expect, it } from 'vitest';
import {
  CABECALHO, COLUNAS, ehCardLegado, linhasDaTabela, paramsDaTabela, opcoesDeStatus, proximaOrdem, rotuloDoStatus,
  type LinhaDaTabela,
} from './tabelaDeCards';

const linha = (extra: Partial<LinhaDaTabela> = {}) =>
  ({
    id: 1, nome: 'Card', projeto_nome: 'Flow', sprint_nome: 'S1', status: 'finalizado',
    status_display: 'Finalizado', area: 'rpa', area_display: 'RPA', tipo: 'feature',
    tipo_display: 'Feature', prioridade: 'urgente', prioridade_display: 'Urgente',
    solicitante_nome: 'Financeiro', contato_nome: 'Ana', contato_setor: 'RH',
    responsavel_name: 'Davi', created_at: null, data_inicio: null, data_fim: null,
    finalizado_em: null, data_inicio_prevista: null, data_fim_prevista: '2026-12-20',
    prazo_solicitante: null, ...extra,
  }) as LinhaDaTabela;

describe('tela de cards', () => {
  it('a exportação tem uma célula por coluna e a mesma ordem do cabeçalho', () => {
    const [primeira] = linhasDaTabela([linha()]);
    expect(primeira.length).toBe(CABECALHO.length);
    expect(primeira[0]).toBe('Card');
    expect(primeira[CABECALHO.indexOf('Contato')]).toBe('Ana · RH');
    // data pura não pode virar o dia anterior por causa do fuso
    expect(primeira[CABECALHO.indexOf('Fim previsto')]).toBe('20/12/2026');
  });

  it('só manda os filtros preenchidos, com página e ordem', () => {
    expect(paramsDaTabela({ busca: ' ab ', area: '' }, { pagina: 2, tamanho: 50, ordem: '-entrega' }))
      .toEqual({ page: 2, page_size: 50, busca: 'ab', ordem: '-entrega' });
  });

  it('o cabeçalho alterna crescente e decrescente', () => {
    expect(proximaOrdem('', 'nome')).toBe('nome');
    expect(proximaOrdem('nome', 'nome')).toBe('-nome');
    expect(proximaOrdem('-nome', 'nome')).toBe('nome');
  });

  it('só o card encerrado com classificação antiga é legado', () => {
    const atuais = { area: ['rpa'], tipo: ['feature'], prioridade: ['urgente'] };
    expect(ehCardLegado(linha(), atuais)).toBe(false);
    expect(ehCardLegado(linha({ prioridade: 'alta' }), atuais)).toBe(true);
    expect(ehCardLegado(linha({ prioridade: 'alta', status: 'em_desenvolvimento' }), atuais)).toBe(false);
  });

  it('toda coluna que ordena tem um nome que o servidor conhece', () => {
    const aceitas = ['nome', 'projeto', 'sprint', 'status', 'area', 'tipo', 'prioridade', 'solicitante',
      'contato', 'responsavel', 'criacao', 'inicio', 'entrega', 'inicio_prevista', 'fim_prevista',
      'prazo_solicitante'];
    for (const c of COLUNAS) if (c.ordem) expect(aceitas).toContain(c.ordem);
  });
});

describe('rotuloDoStatus', () => {
  it('usa o rótulo do servidor quando existe', () => {
    expect(rotuloDoStatus({ status: 'a_desenvolver', status_display: 'A Desenvolver' })).toBe('A Desenvolver');
  });
  it('transforma o código cru em frase quando o servidor não tem rótulo', () => {
    expect(rotuloDoStatus({ status: 'etapa_nova_do_quadro', status_display: 'etapa_nova_do_quadro' })).toBe('Etapa nova do quadro');
  });
});

describe('etapas do quadro no filtro de Status', () => {
  const fixos = [{ value: 'a_desenvolver', label: 'A Desenvolver' }];
  it('o filtro ganha Backlog, Em Descoberta e Demandas Recebidas, sem repetir os fixos', () => {
    const v = opcoesDeStatus(fixos).map((o) => o.value);
    expect(v).toEqual(['a_desenvolver', 'backlog', 'em_descoberta', 'demandas_recebidas']);
    expect(opcoesDeStatus([...fixos, { value: 'backlog', label: 'Backlog' }]).filter((o) => o.value === 'backlog')).toHaveLength(1);
  });
  it('o rótulo do backlog vem com a grafia certa', () => {
    expect(rotuloDoStatus({ status: 'backlog', status_display: 'backlog' })).toBe('Backlog');
    expect(rotuloDoStatus({ status: 'em_descoberta', status_display: 'em_descoberta' })).toBe('Em Descoberta');
  });
});
