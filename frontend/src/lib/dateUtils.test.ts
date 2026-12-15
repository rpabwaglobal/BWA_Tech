import { describe, expect, it } from 'vitest';
import { formatDateTime } from './dateUtils';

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
