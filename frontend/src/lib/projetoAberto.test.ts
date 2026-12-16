import { describe, expect, it } from 'vitest';
import type { Card } from '@/services/cardService';
import {
  CABECALHO_DA_EXPORTACAO,
  chaveDoCard,
  filtrarPorSprintEStatus,
  linhasDaExportacao,
  opcoesDeSprint,
  sprintDoCard,
  sprintsDosCards,
} from './projetoAberto';

const card = (id: string, status: string, sprint?: number, extra: Partial<Card> = {}) =>
  ({
    id, nome: `Card ${id}`, status, projeto: '1',
    projeto_detail: sprint === undefined ? undefined : {
      nome: 'Flow', sprint: String(sprint), sprint_detail: { nome: `Sprint ${sprint}` },
    },
    ...extra,
  }) as unknown as Card;

describe('opcoesDeSprint', () => {
  const sprints = [{ id: '15', nome: 'Sprint 15.26' }, { id: '14', nome: 'Sprint 14.26' }, { id: '9', nome: 'Sprint 9.26' }];
  it('lista as sprints do projeto mesmo sem nenhum card delas carregado', () => {
    // Só a sprint atual foi baixada, mas o filtro tem de oferecer as outras.
    const so15 = [card('1', 'a_desenvolver', 15)];
    expect(opcoesDeSprint([15, '14', 9], sprints, so15).map((o) => o.nome))
      .toEqual(['Sprint 15.26', 'Sprint 14.26', 'Sprint 9.26']);
  });
  it('não oferece sprint em que o projeto não existiu', () => {
    expect(opcoesDeSprint(['15'], sprints, []).map((o) => o.id)).toEqual(['15']);
  });
  it('sprint fora da lista geral ganha um nome provisório em vez de sumir', () => {
    expect(opcoesDeSprint(['99'], sprints, [])).toEqual([{ id: '99', nome: 'Sprint 99' }]);
  });
});

describe('chaveDoCard', () => {
  it('o card vivo usa o id; cada retrato do mesmo card tem chave própria', () => {
    const vivo = card('7', 'a_desenvolver', 15);
    const retratoA = card('7', 'a_desenvolver', 13, { seguiu_para: 'Sprint 14' });
    const retratoB = card('7', 'a_desenvolver', 14, { seguiu_para: 'Sprint 15' });
    const chaves = [vivo, retratoA, retratoB].map(chaveDoCard);
    expect(chaves[0]).toBe('7');
    expect(new Set(chaves).size).toBe(3);
  });
});

describe('projeto aberto', () => {
  const cards = [
    card('1', 'finalizado', 3), card('2', 'em_desenvolvimento', 15),
    card('3', 'finalizado', 15), card('4', 'a_desenvolver', 9),
  ];

  it('lê a sprint do card e não a do projeto', () => {
    expect(sprintDoCard(cards[0])).toEqual({ id: '3', nome: 'Sprint 3' });
    expect(sprintDoCard(card('x', 'finalizado'))).toBeNull();
  });

  it('lista cada sprint uma vez, da mais recente para a mais antiga', () => {
    expect(sprintsDosCards(cards).map((s) => s.id)).toEqual(['15', '9', '3']);
  });

  it('filtra por sprint, por status, pelos dois, e vazio é todos', () => {
    expect(filtrarPorSprintEStatus(cards, {}).length).toBe(4);
    expect(filtrarPorSprintEStatus(cards, { sprint: '15' }).map((c) => c.id)).toEqual(['2', '3']);
    expect(filtrarPorSprintEStatus(cards, { status: 'finalizado' }).map((c) => c.id)).toEqual(['1', '3']);
    expect(filtrarPorSprintEStatus(cards, { sprint: '15', status: 'finalizado' }).map((c) => c.id)).toEqual(['3']);
  });

  it('exporta uma linha por card com tantas células quanto o cabeçalho', () => {
    const linhas = linhasDaExportacao([
      card('1', 'finalizado', 3, { status_display: 'Finalizado', responsavel_name: 'Ana', data_fim: '2026-01-05T12:00:00Z' }),
    ]);
    expect(linhas[0].length).toBe(CABECALHO_DA_EXPORTACAO.length);
    expect(linhas[0].slice(0, 4)).toEqual(['Card 1', 'Flow', 'Sprint 3', 'Finalizado']);
    expect(linhas[0][7]).toBe('Ana');
  });
});
