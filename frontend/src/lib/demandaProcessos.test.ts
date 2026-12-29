import { describe, expect, it } from 'vitest';
import { cardDaDemanda } from './demandaProcessos';

const demanda = {
  id: '1',
  codigo: 'GDP-2026-0001',
  titulo: 'Robô de guias',
  descricao: 'Precisamos de um robô',
  solicitante_nome: 'Pessoa Um',
  enviado_por_nome: '',
  tipo: '',
  created_at: '',
};

describe('cardDaDemanda', () => {
  it('leva só título e descrição, sem inventar o tipo', () => {
    expect(cardDaDemanda(demanda)).toEqual({
      nome: 'Robô de guias',
      descricao: 'Precisamos de um robô',
    });
  });

  it('leva o tipo quando o Portal sugere um', () => {
    expect(cardDaDemanda({ ...demanda, tipo: 'bug' }).tipo).toBe('bug');
  });
});
