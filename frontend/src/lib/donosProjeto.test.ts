/**
 * "Projetos sem dono" inclui o projeto que tem só um dos dois.
 *
 * Pedido de produto: um projeto com Dono mas sem Segundo dono (ou o contrário)
 * continua na lista até ficar completo, e a linha só sai quando os dois estão
 * preenchidos. É o que impede o projeto de sumir quando se escolhe o Dono, antes
 * de dar tempo de escolher o Segundo dono.
 */
import { describe, expect, it } from 'vitest';

import { projetoIncompleto } from './donosProjeto';

describe('projetoIncompleto', () => {
  it('sem nenhum dos dois: incompleto', () => {
    expect(projetoIncompleto({ dono: null, segundo_dono: null })).toBe(true);
  });

  it('só com o Dono: continua incompleto (falta o Segundo dono)', () => {
    expect(projetoIncompleto({ dono: 3, segundo_dono: null })).toBe(true);
  });

  it('só com o Segundo dono: continua incompleto (falta o Dono)', () => {
    expect(projetoIncompleto({ dono: null, segundo_dono: 5 })).toBe(true);
  });

  it('com os dois: completo, e a linha sai da lista', () => {
    expect(projetoIncompleto({ dono: 3, segundo_dono: 5 })).toBe(false);
  });

  it('campo ausente na resposta conta como vazio, não como preenchido', () => {
    expect(projetoIncompleto({})).toBe(true);
    expect(projetoIncompleto({ dono: 3 })).toBe(true);
  });
});
