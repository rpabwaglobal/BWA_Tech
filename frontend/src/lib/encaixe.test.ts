import { describe, expect, it } from 'vitest';
import { CAMPOS_NOVOS_VAZIOS } from './camposNovos';
import { camposFaltando, corpoDoEncaixe, errosEmLista, MODOS_DE_ENCAIXE, ZONAS_DE_SOLTAR, pedidoDeSimulacao, diaSeguinte, motivoDeEstarFora, textoDaCarga, textoDoAlvo } from './encaixe';

describe('pedidoDeSimulacao', () => {
  it('espera o dev e a data de fim', () => {
    expect(pedidoDeSimulacao({ modo: 'agora', dev: '', dataFim: '2026-12-20', manual: null })).toBeNull();
    expect(pedidoDeSimulacao({ modo: 'agora', dev: '3', dataFim: '', manual: null })).toBeNull();
  });
  it('manda modo, dev e data de fim', () => {
    expect(pedidoDeSimulacao({ modo: 'fila', dev: '3', dataFim: '2026-12-20', manual: null }))
      .toEqual({ modo: 'fila', responsavel: 3, data_fim: '2026-12-20' });
  });
  it('depois de arrastar vale o início e a duração do arraste, sem data de fim', () => {
    expect(pedidoDeSimulacao({ modo: 'manual', dev: '4', dataFim: '', manual: { inicio: '2026-12-17', duracao: 2 } }))
      .toEqual({ modo: 'manual', responsavel: 4, inicio: '2026-12-17', duracao: 2 });
  });
  it('modo manual sem arraste volta ao agora', () => {
    expect(pedidoDeSimulacao({ modo: 'manual', dev: '4', dataFim: '2026-12-20', manual: null })?.modo).toBe('agora');
  });
});

describe('corpoDoEncaixe', () => {
  it('junta o card e o pedido, sem mandar datas do card', () => {
    const c = corpoDoEncaixe({
      nome: ' Novo ', descricao: '', script: '', projeto: 'p1', area: 'rpa', tipo: '', prioridade: 'urgente',
      novos: { ...CAMPOS_NOVOS_VAZIOS, solicitante_id: 's', contato_id: 'c' },
      pedido: { modo: 'agora', responsavel: 3, data_fim: '2026-12-20' },
    });
    expect(c).toMatchObject({ nome: 'Novo', projeto: 'p1', modo: 'agora', responsavel: 3, script_url: null });
    expect(c).not.toHaveProperty('data_inicio');
    expect(c).not.toHaveProperty('data_fim_prevista');
  });
});

describe('o que falta e o que o servidor recusou', () => {
  const vazio = { nome: '', projeto: '', area: '', tipo: '', prioridade: '', solicitante_id: '', contato_id: '', dev: '', dataFim: '', arrastado: false };
  it('lista os obrigatórios vazios na ordem da tela', () => {
    expect(camposFaltando(vazio)).toEqual(
      ['nome', 'projeto', 'area', 'tipo', 'prioridade', 'solicitante_id', 'contato_id', 'responsavel', 'data_fim']);
  });
  it('depois de arrastar a data de fim não é cobrada', () => {
    expect(camposFaltando({ ...vazio, arrastado: true })).not.toContain('data_fim');
  });
  it('nada falta quando tudo está preenchido', () => {
    expect(camposFaltando({ nome: 'a', projeto: 'p', area: 'rpa', tipo: 't', prioridade: 'urgente',
      solicitante_id: 's', contato_id: 'c', dev: '3', dataFim: '2026-12-20', arrastado: false })).toEqual([]);
  });
  it('erros do servidor viram "Campo: mensagem"', () => {
    expect(errosEmLista({ script_url: 'URL inválida.', detail: 'Sem permissão.' }))
      .toEqual(['Link do script: URL inválida.', 'Sem permissão.']);
  });
});

describe('textoDaCarga', () => {
  it('conta os abertos e só fala de vencidos quando há', () => {
    expect(textoDaCarga({ abertos: 1 })).toBe('1 card aberto');
    expect(textoDaCarga({ abertos: 7, atrasados: 2 })).toBe('7 cards abertos, 2 vencidos');
    expect(textoDaCarga({ abertos: 3, atrasados: 1 })).toBe('3 cards abertos, 1 vencido');
    expect(textoDaCarga({})).toBe('0 cards abertos');
  });
});

describe('zonas de soltar o card arrastado', () => {
  it('cada zona é um modo que a tela e o servidor entendem, e são os três do PRD', () => {
    const modos = ZONAS_DE_SOLTAR.map((z) => z.modo);
    expect(modos).toEqual(['agora', 'paralelo', 'fila']);
    expect(modos.every((m) => MODOS_DE_ENCAIXE.some((x) => x.valor === m))).toBe(true);
  });
  it('um arraste solto numa zona vira pedido daquele modo, sem início manual', () => {
    for (const z of ZONAS_DE_SOLTAR) {
      expect(pedidoDeSimulacao({ modo: z.modo, dev: '4', dataFim: '2026-12-20', manual: null })?.modo).toBe(z.modo);
    }
  });
});

describe('textoDoAlvo e pedido com dia escolhido', () => {
  it('diz o modo e o dia detectados ao arrastar', () => {
    expect(textoDoAlvo('paralelo', '2026-12-18', '2026-12-15')).toBe('Em paralelo · 18/12');
    expect(textoDoAlvo('agora', '2026-12-15', '2026-12-15')).toBe('Encaixar agora · hoje');
    expect(textoDoAlvo('agora', '2026-12-10', '2026-12-15')).toBe('Encaixar agora · hoje');
    expect(textoDoAlvo('fila', '2026-12-18', '2026-12-15')).toContain('Final da fila');
    expect(textoDoAlvo('x', '', '2026-12-15')).toBe('');
  });
  it('agora e paralelo com dia escolhido mandam o início e a duração, e mantêm o modo', () => {
    const manual = { inicio: '2026-12-18', duracao: 3 };
    expect(pedidoDeSimulacao({ modo: 'paralelo', dev: '4', dataFim: '', manual }))
      .toEqual({ modo: 'paralelo', responsavel: 4, inicio: '2026-12-18', duracao: 3 });
    expect(pedidoDeSimulacao({ modo: 'agora', dev: '4', dataFim: '', manual })?.modo).toBe('agora');
  });
  it('fila ignora o dia escolhido', () => {
    expect(pedidoDeSimulacao({ modo: 'fila', dev: '4', dataFim: '2026-12-20', manual: { inicio: '2026-12-18', duracao: 3 } }))
      .toEqual({ modo: 'fila', responsavel: 4, data_fim: '2026-12-20' });
  });
});

describe('motivoDeEstarFora', () => {
  const sprint = { nome: 'Sprint 7', fim: '2027-01-09' };
  const f = (d: string) => d.slice(8) + '/' + d.slice(5, 7);

  it('diz "fora da sprint" quando o card passa do fim dela', () => {
    const r = motivoDeEstarFora('2027-01-14', sprint, f);
    expect(r.titulo).toBe('fora da sprint');
    expect(r.detalhe).toContain('09/01');
    expect(r.detalhe).toContain('14/01');
  });

  it('diz só "fora dos dias mostrados" quando ainda cabe na sprint', () => {
    const r = motivoDeEstarFora('2027-01-08', sprint, f);
    expect(r.titulo).toBe('fora dos dias mostrados');
    expect(r.detalhe).toContain('cabe na sprint');
  });

  it('sem sprint de referência, só fala do período', () => {
    expect(motivoDeEstarFora('2027-01-14', null, f).titulo).toBe('fora dos dias mostrados');
  });
});

describe('encaixe entre cards', () => {
  it('diaSeguinte vira o mês e o ano', () => {
    expect(diaSeguinte('2026-12-17')).toBe('2026-12-18');
    expect(diaSeguinte('2026-12-31')).toBe('2027-01-01');
    expect(diaSeguinte('2028-02-28')).toBe('2028-02-29');
  });

  it('a nota "Antes de X" / "Depois de X" substitui o nome da zona', () => {
    expect(textoDoAlvo('agora', '2026-12-22', '2026-12-15', 'Depois de Fulano')).toBe('Depois de Fulano · 22/12');
    expect(textoDoAlvo('agora', '', '2026-12-15', 'Antes de Fulano')).toBe('Antes de Fulano · hoje');
  });
});
