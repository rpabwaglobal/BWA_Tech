import { describe, expect, it } from 'vitest';
import { formatDateTime, isCardAtrasado } from './dateUtils';

describe('formatDateTime', () => {
  it('hora com fuso UTC aparece no horário de Brasília (o caso da notificação em tempo real)', () => {
    expect(formatDateTime('2026-12-15T16:59:01.965648+00:00')).toContain('13:59');
    expect(formatDateTime('2026-12-15T16:59:01Z')).toContain('13:59');
  });
  it('hora que já vem em Brasília não muda', () => {
    expect(formatDateTime('2026-12-15T13:59:01.965648-03:00')).toContain('13:59');
  });
  it('sem fuso, lê como está', () => {
    expect(formatDateTime('2026-12-15T13:59')).toContain('13:59');
  });
});

describe('isCardAtrasado', () => {
  const vencido = '2020-01-01T18:00:00-03:00';
  it('card em desenvolvimento com prazo vencido é atrasado', () => {
    expect(isCardAtrasado({ status: 'em_desenvolvimento', data_fim: vencido })).toBe(true);
  });
  describe('retrato (card que seguiu para outra sprint)', () => {
    const foto = (data_fim: string, fechamento_em?: string) => ({
      status: 'em_desenvolvimento', data_fim, seguiu_para: 'Sprint 15.26',
      projeto_detail: { sprint_detail: { fechamento_em } },
    });
    it('prazo DEPOIS do fechamento da sprint da foto: não saiu atrasado, ainda que o prazo já tenha passado hoje', () => {
      // O caso real: prazo 08/12 18:00, sprint 14.26 fechada em 07/12.
      expect(isCardAtrasado(foto('2026-12-08T18:00:00-03:00', '2026-12-07T00:10:00-03:00'))).toBe(false);
    });
    it('prazo ANTES do fechamento: saiu atrasado', () => {
      expect(isCardAtrasado(foto('2026-11-13T18:00:00-03:00', '2026-12-07T00:10:00-03:00'))).toBe(true);
    });
    it('sem a data da sprint da foto, não chuta: sem selo', () => {
      expect(isCardAtrasado(foto('2020-01-01T18:00:00-03:00'))).toBe(false);
    });
  });
  it('outros status não acendem o selo', () => {
    expect(isCardAtrasado({ status: 'finalizado', data_fim: vencido })).toBe(false);
  });
});
