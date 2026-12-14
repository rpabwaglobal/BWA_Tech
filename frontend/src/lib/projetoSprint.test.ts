import { describe, expect, it } from 'vitest';
import { ordenarPorCards, projetoNaSprint, projetosDoPainel, sprintsDoProjeto } from './projetoSprint';

describe('projetoNaSprint', () => {
  it('continua na sprint por onde passou, depois de avançar', () => {
    const projeto = { sprint: 2, sprints: [1, 2] };
    expect(projetoNaSprint(projeto, '1')).toBe(true);
    expect(projetoNaSprint(projeto, 2)).toBe(true);
    expect(projetoNaSprint(projeto, '3')).toBe(false);
  });

  it('sem a lista, vale a sprint atual', () => {
    expect(sprintsDoProjeto({ sprint: 2 })).toEqual(['2']);
    expect(sprintsDoProjeto({ sprint: null })).toEqual([]);
    expect(sprintsDoProjeto({ sprint: 2, sprints: [] })).toEqual([]);
  });
});

describe('ordenarPorCards', () => {
  it('mais cards primeiro, empate por nome, e o separado no fim', () => {
    const projetos = [
      { id: 1, nome: 'Zeta' },
      { id: 2, nome: 'Avulso' },
      { id: 3, nome: 'Monitoramento' },
      { id: 4, nome: 'Portal' },
    ];
    const cards = [{ projeto: '4' }, { projeto: 4 }, { projeto: 3 }, { projeto: 3 }, { projeto: 3 }];
    const nomes = ordenarPorCards(projetos, cards, (p) => p.id === 3).map((p) => p.nome);
    expect(nomes).toEqual(['Portal', 'Avulso', 'Zeta', 'Monitoramento']);
  });
});

describe('projetosDoPainel', () => {
  const projetos = [
    { nome: 'Antigo arquivado depois', sprints: [1], arquivado: true },
    { nome: 'Automação', sprints: [1, 2] },
    { nome: 'Só na atual', sprints: [2] },
    { nome: 'Suporte', sprints: [1, 2], is_system: true },
  ];
  const nomes = (aba: 'todos' | 'arquivados', sprintId: string, busca = '') =>
    projetosDoPainel(projetos, { aba, sprintId, busca }).map((p) => p.nome);

  it('na sprint passada mostra também quem foi arquivado depois', () => {
    expect(nomes('todos', '1')).toEqual(['Antigo arquivado depois', 'Automação']);
    expect(nomes('todos', '2')).toEqual(['Automação', 'Só na atual']);
  });

  it('arquivados independe da sprint, e a busca ignora acento', () => {
    expect(nomes('arquivados', '2')).toEqual(['Antigo arquivado depois']);
    expect(nomes('todos', '2', 'automacao')).toEqual(['Automação']);
  });
});
