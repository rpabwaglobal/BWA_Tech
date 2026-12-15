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

import { explicarPendencias } from './camposNovos';

describe('explicarPendencias', () => {
  const listas = {
    prioridade: { atuais: [{ value: 'urgente', label: 'Urgente' }], antigas: [{ value: 'alta', label: 'Alta' }] },
    area: { atuais: [{ value: 'rpa', label: 'RPA' }], antigas: [{ value: 'backend', label: 'Backend' }] },
    tipo: { atuais: [{ value: 'bug', label: 'Bug' }], antigas: [] },
  };
  it('valor antigo diz que é antigo e mostra as opções atuais', () => {
    expect(explicarPendencias(['prioridade'], { prioridade: 'alta' }, listas)).toBe(
      '1. Prioridade: o valor "Alta" é antigo e não vale mais para este status. Escolha uma das opções atuais: Urgente.');
  });
  it('campo vazio diz que não foi preenchido', () => {
    expect(explicarPendencias(['área', 'tipo'], { area: '', tipo: undefined }, listas))
      .toBe('1. Área: não preenchido.\n2. Tipo: não preenchido.');
  });
  it('o que não é Prioridade, Área ou Tipo segue como não preenchido', () => {
    expect(explicarPendencias(['solicitante'], {}, listas)).toBe('1. Solicitante: não preenchido.');
  });
});
