import { describe, expect, it } from 'vitest';
import {
  andar, bordaDoMouse, estiloDoCard, situacaoDoDev, tamanhoDaJanela, gradienteDoAvatar, iniciaisDoNome, janelaDeDias,
  paramsDaCapacidade, pilulaDaPrioridade, linhaDoNovoCard, posicaoDoNovoCard, posicaoNaJanela, textoDeParalelo, textoDoPrazo,
} from './capacidade';

const dias = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

describe('posicaoNaJanela', () => {
  it('põe o card nas colunas dos seus dias', () => {
    expect(posicaoNaJanela(dias, '2026-12-15', '2026-12-17'))
      .toEqual({ coluna: 2, largura: 3, cortadoAntes: false, cortadoDepois: false });
  });
  it('recorta o card que começa antes e termina depois', () => {
    expect(posicaoNaJanela(dias, '2026-12-01', '2026-12-30'))
      .toEqual({ coluna: 1, largura: 5, cortadoAntes: true, cortadoDepois: true });
  });
  it('devolve null fora da janela', () => {
    expect(posicaoNaJanela(dias, '2026-12-19', '2026-12-21')).toBeNull();
    expect(posicaoNaJanela(dias, '2026-12-01', '2026-12-10')).toBeNull();
  });
  it('card de um dia que cai entre dias úteis ocupa uma coluna', () => {
    expect(posicaoNaJanela(dias, '2026-12-19', '2026-12-19')).toBeNull();
    const r = posicaoNaJanela(['2026-12-18', '2026-12-21'], '2026-12-19', '2026-12-20');
    expect(r?.largura).toBe(1);
  });
});

describe('janela e setas', () => {
  const muitos = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
  it('a janela nunca passa do fim', () => {
    expect(janelaDeDias(muitos, 99)).toHaveLength(7);
    expect(janelaDeDias(muitos, 99)[6]).toBe('2026-12-12');
  });
  it('a seta não sai dos limites', () => {
    expect(andar(0, -3, 12)).toBe(0);
    expect(andar(4, 3, 12)).toBe(5);
    expect(andar(0, 3, 5)).toBe(0);
  });
});

describe('textoDoPrazo', () => {
  it('conta os dias', () => {
    expect(textoDoPrazo('2026-12-18', '2026-12-15')).toBe('vence em 3 dias');
    expect(textoDoPrazo('2026-12-15', '2026-12-15')).toBe('vence hoje');
    expect(textoDoPrazo('2026-12-13', '2026-12-15')).toBe('venceu há 2 dias');
    expect(textoDoPrazo(null, '2026-12-15')).toBeNull();
  });
});

it('paramsDaCapacidade tira o vazio', () => {
  expect(paramsDaCapacidade({ sprint: '3', area: '' })).toEqual({ sprint: '3' });
});

describe('bordaDoMouse', () => {
  it('só anda nas faixas das pontas', () => {
    expect(bordaDoMouse(110, 100, 900)).toBe(-1);
    expect(bordaDoMouse(890, 100, 900)).toBe(1);
    expect(bordaDoMouse(500, 100, 900)).toBe(0);
    expect(bordaDoMouse(50, 100, 900)).toBe(0); // fora do calendário
  });
  it('calendário estreito não tem borda', () => {
    expect(bordaDoMouse(110, 100, 200)).toBe(0);
  });
});

describe('visual do calendário', () => {
  it('iniciais do avatar', () => {
    expect(iniciaisDoNome('Douglas Matheus')).toBe('DM');
    expect(iniciaisDoNome('Ilton')).toBe('I');
    expect(iniciaisDoNome('Ana Maria de Souza')).toBe('AS');
    expect(iniciaisDoNome('  ')).toBe('?');
  });
  it('cor do avatar é estável e muda de dev para dev', () => {
    expect(gradienteDoAvatar(3)).toBe(gradienteDoAvatar(3));
    expect(gradienteDoAvatar(3)).not.toBe(gradienteDoAvatar(4));
  });
  it('em andamento é cheio, a desenvolver só contorno, e prioridade desconhecida não quebra', () => {
    expect(estiloDoCard('urgente', true)).toContain('bg-red-500/35');
    expect(estiloDoCard('urgente', false)).not.toContain('bg-red-500/35');
    expect(estiloDoCard('urgente', false)).toContain('border-red-500');
    expect(estiloDoCard('antiga_qualquer', true)).toContain('slate');
  });
  it('texto de paralelo', () => {
    expect(textoDeParalelo(1)).toBe('');
    expect(textoDeParalelo(3)).toBe('3 cards em paralelo');
  });
});

describe('cor por prioridade antiga', () => {
  it('Alta e Absoluta pintam como Urgente, Média como Prioridade BWA, Baixa como Demais Pedidos', () => {
    expect(estiloDoCard('alta', true)).toBe(estiloDoCard('urgente', true));
    expect(estiloDoCard('absoluta', false)).toBe(estiloDoCard('urgente', false));
    expect(estiloDoCard('media', true)).toBe(estiloDoCard('prioridade_bwa', true));
    expect(estiloDoCard('baixa', true)).toBe(estiloDoCard('demais_pedidos', true));
  });
});

describe('situacaoDoDev', () => {
  it('atraso vem antes de tudo', () => {
    expect(situacaoDoDev({ livre_em: null, atrasados: 2, sem_data: 1 }))
      .toEqual({ tipo: 'atrasado', titulo: 'Em atraso', detalhe: '2 cards vencidos' });
    expect(situacaoDoDev({ livre_em: '2026-12-20', atrasados: 1, sem_data: 0 }).detalhe).toBe('1 card vencido');
  });
  it('com data pela frente mostra o dia', () => {
    expect(situacaoDoDev({ livre_em: '2026-12-20', atrasados: 0, sem_data: 0 }))
      .toEqual({ tipo: 'data', titulo: '20/12', detalhe: 'livre a partir daqui' });
  });
  it('livre de verdade, avisando dos sem data', () => {
    expect(situacaoDoDev({ livre_em: null, sem_data: 2 })).toEqual({ tipo: 'livre', titulo: 'Livre', detalhe: '2 sem data' });
    expect(situacaoDoDev({ livre_em: null, sem_data: 0 }).detalhe).toBe('');
  });
});

describe('tamanhoDaJanela', () => {
  it('só o padrão pagina; os outros períodos mostram tudo', () => {
    expect(tamanhoDaJanela('7', 7)).toBe(7);
    expect(tamanhoDaJanela('30', 22)).toBe(22);
    expect(tamanhoDaJanela('semana', 5)).toBe(7);
  });
});

describe('pilulaDaPrioridade', () => {
  it('cada prioridade atual tem a sua cor, e as antigas caem na mais próxima', () => {
    expect(pilulaDaPrioridade('urgente')).toContain('red');
    expect(pilulaDaPrioridade('prioridade_bwa')).toContain('orange');
    expect(pilulaDaPrioridade('melhoria_com_ganho')).toContain('sky');
    expect(pilulaDaPrioridade('alta')).toBe(pilulaDaPrioridade('urgente'));
    expect(pilulaDaPrioridade('media')).toBe(pilulaDaPrioridade('prioridade_bwa'));
  });
  it('prioridade desconhecida não quebra: usa a neutra', () => {
    expect(pilulaDaPrioridade('x')).toBe(pilulaDaPrioridade('demais_pedidos'));
  });
});

describe('posicaoDoNovoCard', () => {
  const j = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  it('dentro da janela é a posição normal', () => {
    expect(posicaoDoNovoCard(j, '2026-12-15', '2026-12-16')).toMatchObject({ coluna: 2, largura: 2, fora: null });
  });
  it('um final da fila depois do último dia visível NÃO some: vira marcador na ponta direita', () => {
    expect(posicaoDoNovoCard(j, '2027-01-10', '2027-01-12')).toMatchObject({ coluna: 3, largura: 3, fora: 'depois' });
  });
  it('antes do primeiro dia, marcador na ponta esquerda', () => {
    expect(posicaoDoNovoCard(j, '2026-12-01', '2026-12-02')).toMatchObject({ coluna: 1, largura: 3, fora: 'antes' });
  });
  it('janela curta limita a largura e janela vazia não desenha nada', () => {
    expect(posicaoDoNovoCard(['2026-12-14', '2026-12-15'], '2027-01-10', '2027-01-12')).toMatchObject({ coluna: 1, largura: 2, fora: 'depois' });
    expect(posicaoDoNovoCard([], '2026-12-15', '2026-12-16')).toBeNull();
  });
});

describe('linhaDoNovoCard', () => {
  const cards = [
    { id: 1, inicio: '2026-12-14', fim: '2026-12-17', linha: 0 },
    { id: 2, inicio: '2026-12-18', fim: '2026-12-23', linha: 0 },
  ];

  it('usa o vão da mesma linha quando os cards seguintes já andaram', () => {
    const empurrados = [{ id: 2, inicio_depois: '2026-12-22', fim_depois: '2026-12-28' }];
    expect(linhaDoNovoCard(cards, empurrados, '2026-12-18', '2026-12-21', 1)).toBe(0);
  });

  it('vai para uma linha nova quando cruza um card que não andou (em paralelo)', () => {
    expect(linhaDoNovoCard(cards, [], '2026-12-15', '2026-12-16', 1)).toBe(1);
  });

  it('procura entre as linhas existentes antes de abrir outra', () => {
    const duas = [...cards, { id: 3, inicio: '2026-12-14', fim: '2026-12-30', linha: 0 }, { id: 4, inicio: '2026-12-28', fim: '2026-12-30', linha: 1 }];
    expect(linhaDoNovoCard(duas, [], '2026-12-15', '2026-12-16', 2)).toBe(1);
  });
});
