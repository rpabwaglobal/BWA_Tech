import { describe, expect, it } from 'vitest';
import { ehAutorDaDemanda, mensagemDeErro } from './demandas';

describe('demandas', () => {
  it('só o autor edita e retira a própria demanda', () => {
    expect(ehAutorDaDemanda({ criado_por: 7 }, '7')).toBe(true);
    expect(ehAutorDaDemanda({ criado_por: '7' }, 8)).toBe(false);
    expect(ehAutorDaDemanda({ criado_por: null }, 7)).toBe(false);
    expect(ehAutorDaDemanda({ criado_por: 7 }, undefined)).toBe(false);
  });

  it('extrai a mensagem do servidor em cada formato', () => {
    const erro = (data: unknown) => ({ response: { data } });
    expect(mensagemDeErro(erro('texto'), 'x')).toBe('texto');
    expect(mensagemDeErro(erro({ detail: 'sem permissão' }), 'x')).toBe('sem permissão');
    expect(mensagemDeErro(erro({ nome: ['obrigatório'] }), 'x')).toBe('obrigatório');
    expect(mensagemDeErro(new Error('rede'), 'padrão')).toBe('padrão');
  });
});
