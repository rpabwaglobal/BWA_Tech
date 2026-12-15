import { describe, expect, it } from 'vitest';
import { agruparOutros, filtrarCardsDasMetricas, filtrosDoEndereco, larguraDaBarra, linkParaCards, paramsDeIndicadores, percentual, rotuloDe } from './indicadores';

describe('indicadores', () => {
  it('só manda o que está preenchido', () => {
    expect(paramsDeIndicadores({ sprint: '3', area: '' })).toEqual({ sprint: '3' });
  });
  it('o link para a Tela de cards leva os filtros e a barra clicada', () => {
    expect(linkParaCards({ sprint: '3', criacao_de: '2026-12-01' }, { area: 'rpa' }))
      .toBe('/cards?sprint=3&criacao_de=2026-12-01&area=rpa');
    expect(linkParaCards({})).toBe('/cards');
  });
  it('a Tela de cards só lê do endereço o que conhece', () => {
    expect(filtrosDoEndereco('?area=rpa&evil=1&sprint=2')).toEqual({ area: 'rpa', sprint: '2' });
  });
  it('rótulo cai no valor quando é antigo', () => {
    expect(rotuloDe([{ value: 'rpa', label: 'RPA' }], 'rpa')).toBe('RPA');
    expect(rotuloDe([{ value: 'rpa', label: 'RPA' }], 'backend')).toBe('backend');
  });
  it('barra e percentual', () => {
    expect(larguraDaBarra(5, 10)).toBe(50);
    expect(larguraDaBarra(0, 0)).toBe(0);
    expect(percentual(33.3)).toBe('33,3%');
    expect(percentual(null)).toBe('—');
  });
});

describe('agruparOutros', () => {
  const l = (valor: string, quantidade: number) => ({ valor, quantidade });
  it('ordena do maior para o menor e não mexe numa lista curta', () => {
    expect(agruparOutros([l('a', 1), l('b', 5)], 3).map((x) => x.valor)).toEqual(['b', 'a']);
  });
  it('soma o que passa do limite numa linha "Outros"', () => {
    const r = agruparOutros([l('a', 9), l('b', 8), l('c', 3), l('d', 2), l('e', 1)], 2);
    expect(r).toHaveLength(3);
    expect(r[2]).toEqual({ valor: 'outros', quantidade: 6, outros: 3 });
  });
});

describe('filtrarCardsDasMetricas', () => {
  const base = { responsavel: 1, area: 'rpa', tipo: 'bug', prioridade: 'urgente',
    solicitante_nome: 'Bruno Alves', contato_nome: 'Carla Dias', created_at: '2026-12-10T10:00:00Z' };
  const cards = [
    { ...base, id: 1, sprint: 'A' },
    { ...base, id: 2, sprint: 'B', responsavel: 2, area: 'painel', created_at: '2026-11-01T10:00:00Z' },
    { ...base, id: 3, sprint: 'B', tipo: 'feature', prioridade: 'demais_pedidos', solicitante_nome: 'Marina' },
  ];
  const sprintDe = (c: { sprint: string }) => c.sprint;
  const ids = (f: Record<string, string>) => filtrarCardsDasMetricas(cards, f, sprintDe).map((c) => c.id);

  it('sem filtro devolve tudo', () => expect(ids({})).toEqual([1, 2, 3]));
  it('cada filtro recorta', () => {
    expect(ids({ sprint: 'B' })).toEqual([2, 3]);
    expect(ids({ responsavel: '2' })).toEqual([2]);
    expect(ids({ area: 'rpa' })).toEqual([1, 3]);
    expect(ids({ tipo: 'feature' })).toEqual([3]);
    expect(ids({ prioridade: 'urgente' })).toEqual([1, 2]);
  });
  it('solicitante e contato são busca por trecho, sem diferenciar maiúsculas', () => {
    expect(ids({ solicitante: 'bruno' })).toEqual([1, 2]);
    expect(ids({ contato: 'DIAS' })).toEqual([1, 2, 3]);
  });
  it('o período é a data de criação, com os dois extremos incluídos', () => {
    expect(ids({ criacao_de: '2026-12-01' })).toEqual([1, 3]);
    expect(ids({ criacao_ate: '2026-11-01' })).toEqual([2]);
  });
  it('os filtros se somam', () => expect(ids({ sprint: 'B', area: 'rpa' })).toEqual([3]));
});
