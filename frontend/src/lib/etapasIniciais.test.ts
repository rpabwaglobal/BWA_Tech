import { describe, expect, it } from 'vitest';
import { diferencaDeEtapas, ETAPAS_PADRAO, ordenarEtapas } from './etapasIniciais';

const globais = [...ETAPAS_PADRAO, 'backlog', 'em_descoberta'].map((key) => ({ key }));

describe('diferencaDeEtapas', () => {
  it('sem mudar nada não remove nem adiciona', () => {
    const r = diferencaDeEtapas(ETAPAS_PADRAO, globais);
    expect(r.remover).toEqual([]);
    expect(r.adicionar).toEqual([]);
    expect(r.ordem).toEqual(ETAPAS_PADRAO);
  });

  it('remove as padrão desmarcadas e acrescenta as extras marcadas, extras no fim', () => {
    const r = diferencaDeEtapas(['a_desenvolver', 'em_desenvolvimento', 'finalizado', 'em_descoberta', 'backlog'], globais);
    expect(r.remover).toEqual(['parado_pendencias', 'em_homologacao', 'inviabilizado']);
    expect(r.adicionar).toEqual(['backlog', 'em_descoberta']);
    expect(r.ordem).toEqual(['a_desenvolver', 'em_desenvolvimento', 'finalizado', 'backlog', 'em_descoberta']);
  });

  it('ignora etapa escolhida que não existe entre as globais', () => {
    expect(diferencaDeEtapas(['a_desenvolver', 'fantasma'], globais).ordem).toEqual(['a_desenvolver']);
  });
});

describe('ordenarEtapas', () => {
  it('põe as padrão antes das extras', () => {
    expect(ordenarEtapas([{ key: 'backlog' }, { key: 'finalizado' }, { key: 'a_desenvolver' }]).map((e) => e.key))
      .toEqual(['a_desenvolver', 'finalizado', 'backlog']);
  });
});
