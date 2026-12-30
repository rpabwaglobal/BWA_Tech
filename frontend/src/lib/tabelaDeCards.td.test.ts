import { describe, expect, it } from 'vitest';
import { COLUNAS, COLUNAS_TD, consultaDaTD, linhasDaTabela, type LinhaDaTabela } from './tabelaDeCards';

describe('campos da Transformação Digital na tela de cards', () => {
  it('só aparecem com filtro da TD ou com o projeto dela filtrado', () => {
    expect(consultaDaTD({}, 7)).toBe(false);
    expect(consultaDaTD({ projeto: '8' }, 7)).toBe(false);
    expect(consultaDaTD({ td_natureza: '' }, 7)).toBe(false);
    expect(consultaDaTD({ projeto: '7' }, 7)).toBe(true);
    expect(consultaDaTD({ td_natureza: 'ia' }, null)).toBe(true);
  });

  it('a exportação leva as colunas da TD, e card comum fica com elas vazias', () => {
    const base = { nome: 'A', status: 'x', status_display: 'X' } as LinhaDaTabela;
    const colunas = [...COLUNAS, ...COLUNAS_TD];
    const nota = colunas.findIndex((c) => c.rotulo === 'Pontuação');
    const [td, comum] = linhasDaTabela([{ ...base, td: { pontuacao: '2,5' } }, { ...base, td: null }], colunas);
    expect(td).toHaveLength(colunas.length);
    expect([td[nota], comum[nota]]).toEqual(['2,5', '']);
  });
});
