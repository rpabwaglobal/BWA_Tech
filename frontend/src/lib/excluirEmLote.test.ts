import { describe, expect, it } from 'vitest';
import { alternarSelecao, idsParaExcluir } from './excluirEmLote';

describe('idsParaExcluir', () => {
  it('só conta o que está na lista visível', () => {
    expect(idsParaExcluir(['1', '2', '3'], [{ id: 1 }, { id: '3' }])).toEqual(['1', '3']);
  });

  it('seleção escondida pela busca não é excluída', () => {
    expect(idsParaExcluir(['7'], [{ id: 8 }])).toEqual([]);
  });
});

describe('alternarSelecao', () => {
  it('marca sem repetir e desmarca', () => {
    expect(alternarSelecao(['1'], '1', true)).toEqual(['1']);
    expect(alternarSelecao(['1'], '2', true)).toEqual(['1', '2']);
    expect(alternarSelecao(['1', '2'], '1', false)).toEqual(['2']);
  });
});
