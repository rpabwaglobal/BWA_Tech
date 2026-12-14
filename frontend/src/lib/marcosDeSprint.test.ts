import { describe, expect, it } from 'vitest';

import type { PassagemDeSprint } from '@/services/cardService';
import { marcosDeSprint } from './marcosDeSprint';

const passagem = (extra: Partial<PassagemDeSprint>): PassagemDeSprint => ({
  sprint: 'Sprint 1', encerrada_em: '2026-03-01T12:00:00Z', status: 'a_desenvolver',
  status_rotulo: 'A Desenvolver', responsavel_nome: 'Ana', data_fim: null,
  finalizado_em: null, atual: false, aberta_aqui: false, ...extra,
});

describe('marcosDeSprint', () => {
  it('vira um evento na data do fechamento, com estado e responsável', () => {
    const [marco] = marcosDeSprint('7', [passagem({})]);

    expect(marco.data).toBe('2026-03-01T12:00:00Z');
    expect(marco.descricao).toBe('Sprint 1 encerrada com o card em "A Desenvolver", com Ana.');
  });

  it('não marca a sprint que ainda está aberta', () => {
    const marcos = marcosDeSprint('7', [
      passagem({}), passagem({ sprint: 'Sprint 2', encerrada_em: null, atual: true }),
    ]);

    expect(marcos).toHaveLength(1);
  });
});
