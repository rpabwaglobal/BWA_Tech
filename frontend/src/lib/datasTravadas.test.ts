import { describe, expect, it } from 'vitest';
import type { Card } from '@/services/cardService';
import { datasPendentes, datasTravadas, instanteParaApi } from './datasTravadas';

const card = (extra: Partial<Card>) =>
  ({ id: '1', nome: 'c', status: 'em_desenvolvimento', ...extra }) as unknown as Card;

describe('datas travadas', () => {
  it('trava só as datas já preenchidas', () => {
    const c = card({ data_fim: '2026-12-20T10:00:00Z', data_fim_prevista: '2026-12-19' });
    expect(datasTravadas(c)).toEqual(['data_fim', 'data_fim_prevista']);
    expect(datasTravadas(card({}))).toEqual([]);
  });

  it('projeto de sistema e card encerrado não travam', () => {
    const datas = { data_fim: '2026-12-20T10:00:00Z' };
    expect(datasTravadas(card({ ...datas, projeto_detail: { is_system: true } as never }))).toEqual([]);
    expect(datasTravadas(card({ ...datas, status: 'finalizado' }))).toEqual([]);
    expect(datasTravadas(null)).toEqual([]);
  });

  it('lê as datas pendentes do card', () => {
    expect(datasPendentes(card({ datas_pendentes: ['data_fim'] }))).toEqual(['data_fim']);
    expect(datasPendentes(card({}))).toEqual([]);
  });

  it('manda dia como meia-noite e data e hora com segundos', () => {
    expect(instanteParaApi('data_fim_prevista', '2026-12-22')).toBe('2026-12-22T00:00:00');
    expect(instanteParaApi('data_fim', '2026-12-22T15:30')).toBe('2026-12-22T15:30:00');
    expect(instanteParaApi('data_fim', '')).toBe('');
  });
});

import { impedimentoParaConcluir, MOTIVO_DATA_PENDENTE } from './datasTravadas';

describe('impedimentoParaConcluir', () => {
  it('com pedido de data pendente não deixa concluir', () => {
    expect(impedimentoParaConcluir(card({ datas_pendentes: ['data_fim'] }))).toBe(MOTIVO_DATA_PENDENTE);
  });
  it('sem pedido pendente deixa', () => {
    expect(impedimentoParaConcluir(card({}))).toBeNull();
    expect(impedimentoParaConcluir(null)).toBeNull();
  });
});
