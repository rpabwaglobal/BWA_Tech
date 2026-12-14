import { describe, expect, it } from 'vitest';
import { parseEmpresa } from './suporteParsers';

describe('empresa do chamado', () => {
  it('mostra o nome quando o Portal manda só o nome', () => {
    // O formato que o Portal v6 envia: exigir 3 partes escondia a empresa.
    expect(parseEmpresa('ACME COMERCIO LTDA')).toEqual({ nome: 'ACME COMERCIO LTDA', cnpj: '', uuid: '' });
  });

  it('separa nome, CNPJ e UUID no formato completo', () => {
    expect(parseEmpresa('ACME||00.000.000/0001-00||abc||2')).toEqual({
      nome: 'ACME', cnpj: '00.000.000/0001-00', uuid: 'abc',
    });
  });

  it('não inventa empresa quando não há nada', () => {
    for (const vazio of [null, undefined, '', '   ', '||||||']) {
      expect(parseEmpresa(vazio)).toBeNull();
    }
  });
});
