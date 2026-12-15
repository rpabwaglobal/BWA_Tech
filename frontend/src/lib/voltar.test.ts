import { describe, expect, it } from 'vitest';
import { estadoAoVoltar, lerAbrir, lerRetorno, retornoPara } from './voltar';

describe('lerRetorno', () => {
  it('lê o que retornoPara escreveu', () => {
    expect(lerRetorno(retornoPara('/pessoas', 'Pessoas'))).toEqual({ voltarPara: '/pessoas', voltarRotulo: 'Pessoas' });
  });
  it('sem estado, ou com estado estranho, não há botão', () => {
    expect(lerRetorno(null)).toBeNull();
    expect(lerRetorno(undefined)).toBeNull();
    expect(lerRetorno('x')).toBeNull();
    expect(lerRetorno({ voltarPara: 3, voltarRotulo: 'Pessoas' })).toBeNull();
    expect(lerRetorno({ voltarPara: '/pessoas', voltarRotulo: '  ' })).toBeNull();
  });
  it('só aceita rota interna', () => {
    expect(lerRetorno({ voltarPara: 'https://outro.site', voltarRotulo: 'x' })).toBeNull();
    expect(lerRetorno({ voltarPara: '//outro.site', voltarRotulo: 'x' })).toBeNull();
  });
});

describe('voltar e reabrir', () => {
  it('guarda o que reabrir ao voltar e o entrega como estado de navegação', () => {
    const r = lerRetorno(retornoPara('/sprint/3', 'Gerenciar Projetos', 'gerenciar_projetos'));
    expect(r?.abrirAoVoltar).toBe('gerenciar_projetos');
    expect(estadoAoVoltar(r!)).toEqual({ abrir: 'gerenciar_projetos' });
    expect(lerAbrir({ abrir: 'gerenciar_projetos' })).toBe('gerenciar_projetos');
  });
  it('sem pedido de reabrir, nada é enviado', () => {
    expect(estadoAoVoltar(retornoPara('/pessoas', 'Pessoas'))).toBeUndefined();
    expect(lerAbrir(null)).toBeNull();
    expect(lerAbrir({ abrir: 3 })).toBeNull();
  });
});
