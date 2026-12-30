import { describe, expect, it } from 'vitest';
import type { Iniciativa } from '@/services/transformacaoService';
import {
  SEM_FILTRO, VAZIO, agrupar, camposQueFaltam, contaDaPontuacao, emLista, filtrar, guiaDaNota, hojeIso, itensAbertos,
  opcoesDosCards, ordenarLista, porPontuacao, textoDoDesvio, textoDoGanho, type ExibirTD,
} from './transformacao';

const ini = (extra: Partial<Iniciativa>) => ({
  id: 1, nome: 'Conciliação', descricao: '', etapa: 'td_fila', etapa_desde: '2026-12-01',
  solicitante_nome: 'Fiscal', tipos_retorno: ['economia_horas'], pontuacao: null, bloqueio: null,
  pendencias: [], horas_mes: null, custo_mes: null, receita_ano: null, ...extra,
}) as Iniciativa;
const pend = (id: number, de_quem: string, aberta_em: string, resolvida = false) =>
  ({ id, codigo: `P-0${id}`, descricao: 'x', de_quem, aberta_em, resolvida, bloqueia: false, dias: 1 }) as Iniciativa['pendencias'][number];

describe('transformação digital', () => {
  it('a busca ignora acento e os filtros se somam', () => {
    const lista = [ini({}), ini({ id: 2, nome: 'Outra', solicitante_nome: 'RH' })];
    expect(filtrar(lista, { ...SEM_FILTRO, busca: 'conciliacao' }).map((i) => i.id)).toEqual([1]);
    expect(filtrar(lista, { ...SEM_FILTRO, solicitante: 'RH' }).map((i) => i.id)).toEqual([2]);
    expect(filtrar(lista, { ...SEM_FILTRO, busca: '#2' }).map((i) => i.id)).toEqual([2]);
    expect(filtrar(lista, { ...SEM_FILTRO, busca: 'conciliacao', solicitante: 'RH' })).toEqual([]);
  });

  it('exibir: ativos, no funil e bloqueados são recortes diferentes', () => {
    const b = { motivo: 'm', de_quem: 'TI', desde: '2026-12-07', dias: 3 };
    const lista = [ini({ id: 1 }), ini({ id: 2, etapa: 'td_valor_confirmado' }), ini({ id: 3, etapa: 'inviabilizado' }), ini({ id: 4, bloqueio: b })];
    const ids = (exibir: ExibirTD) => filtrar(lista, { ...SEM_FILTRO, exibir }).map((i) => i.id);
    expect([ids(''), ids('no_funil'), ids('ativos'), ids('bloqueados')]).toEqual([[1, 2, 3, 4], [1, 2, 4], [1, 4], [4]]);
  });

  it('"Sem …" só é oferecido quando há card assim, e acha exatamente esses', () => {
    const lista = [ini({}), ini({ id: 2, solicitante_nome: '', tipos_retorno: [] })];
    const ler = (i: Iniciativa): [string, string] => [i.solicitante_nome, i.solicitante_nome];
    expect(opcoesDosCards(lista, ler, 'Sem solicitante').map((o) => o.label)).toEqual(['Fiscal', 'Sem solicitante']);
    expect(opcoesDosCards([lista[0]], ler, 'Sem solicitante')).toHaveLength(1);
    expect(filtrar(lista, { ...SEM_FILTRO, solicitante: VAZIO }).map((i) => i.id)).toEqual([2]);
    expect(filtrar(lista, { ...SEM_FILTRO, retorno: VAZIO }).map((i) => i.id)).toEqual([2]);
  });

  it('a lista ordena nos dois sentidos com o vazio sempre no fim', () => {
    const lista = [ini({ id: 1, pontuacao: 2 }), ini({ id: 2 }), ini({ id: 3, pontuacao: 9 })];
    const ids = (cresce: boolean) => ordenarLista(lista, 'pontuacao', cresce, [], []).map((i) => i.id);
    expect([ids(true), ids(false)]).toEqual([[1, 3, 2], [3, 1, 2]]);
  });

  it('a conta da pontuação aparece com os números, e a guia segue a nota', () => {
    const n = ini({ nota_valor: 4, nota_urgencia: 3, nota_risco: 3, esforco: 'M', confianca: '0.5', pontuacao: 2.5 });
    expect(contaDaPontuacao(n)).toBe('(4 + 3 + 3) ÷ 2 × 0,5 = 2,5');
    expect(contaDaPontuacao(ini({}))).toBe('');
    expect(guiaDaNota('nota_valor', 2)).toBe('Entre os níveis 1 e 3');
    expect(guiaDaNota('nota_valor', null)).toContain('5: Mais de 40');
  });

  it('a fila vai da maior nota para a menor, com os sem nota no fim', () => {
    const ordem = [ini({ id: 1 }), ini({ id: 2, pontuacao: 2.5 }), ini({ id: 3, pontuacao: 0 }), ini({ id: 4, pontuacao: 9 })];
    expect(ordem.sort(porPontuacao).map((i) => i.id)).toEqual([4, 2, 3, 1]);
  });

  it('bloqueios: só cards ativos e pendências abertas, do mais antigo ao mais novo', () => {
    const lista = [
      ini({ id: 1, pendencias: [pend(1, 'TI', '2026-12-10'), pend(2, 'ti ', '2026-12-05'), pend(3, 'RH', '2026-01-01', true)] }),
      ini({ id: 2, bloqueio: { motivo: 'm', de_quem: 'Fornecedor', desde: '2026-12-07', dias: 3 } }),
      ini({ id: 3, etapa: 'inviabilizado', pendencias: [pend(4, 'TI', '2025-01-01')] }),
    ];
    const itens = itensAbertos(lista);
    expect(itens.map((i) => i.chave)).toEqual(['p2', 'b2', 'p1']);
    expect(agrupar(itens, 'responsavel').map(([nome, g]) => [nome, g.length])).toEqual([['ti', 2], ['Fornecedor', 1]]);
    expect(agrupar(itens, 'card')).toHaveLength(2);
  });

  it('textos de ganho e desvio', () => {
    expect(textoDoGanho(ini({ horas_mes: 40, custo_mes: 1200 }))).toBe('40 h/mês · R$ 1.200/mês');
    expect(textoDoGanho(ini({}))).toBe('');
    expect(textoDoDesvio(-25)).toBe('-25% em relação ao estimado');
    expect(textoDoDesvio(10)).toBe('+10% em relação ao estimado');
  });

  it('marca só o que falta, e a vaga (sem campo) não marca nada', () => {
    const e = (campo: string, ok: boolean) => ({ campo, ok, rotulo: '', aba: '' as const, etapa: '', etapa_nome: '' });
    expect([...camposQueFaltam([e('area', false), e('tipo', true), e('', false)])]).toEqual(['area']);
  });

  it('hoje é o dia local, mesmo tarde da noite', () => {
    expect(hojeIso(new Date(2026, 11, 30, 23, 30))).toBe('2026-12-30');
    expect(emLista('Ana, Beto;Ana\n')).toEqual(['Ana', 'Beto']);
  });
});
