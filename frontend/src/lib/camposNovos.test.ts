import { describe, expect, it } from 'vitest';
import { dadosBasicosFaltando } from './camposNovos';

describe('dadosBasicosFaltando', () => {
  it('não cobra início numa coluna que não exige dados', () => {
    expect(dadosBasicosFaltando({ responsavel: 'x', data_fim: '2026-12-29' }, false)).toEqual([]);
  });

  it('cobra o que falta na coluna que exige', () => {
    expect(dadosBasicosFaltando({ responsavel: 'x' }, true)).toEqual(['data_inicio', 'data_fim']);
  });
});
