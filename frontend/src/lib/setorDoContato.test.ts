import { describe, expect, it } from 'vitest';
import { solicitanteDoContato } from './setorDoContato';

const SETORES = [
  { id: 's1', nome: 'Fiscal' }, { id: 's2', nome: 'Gestão de Gente' },
  { id: 's3', nome: 'Comercial' }, { id: 's4', nome: 'Comercial' }, { id: 's5', nome: '' },
];

describe('solicitanteDoContato', () => {
  it('acha o setor do contato pelo nome', () => {
    expect(solicitanteDoContato('Fiscal', SETORES)).toBe('s1');
  });
  it('ignora caixa, acento e espaço nas pontas', () => {
    expect(solicitanteDoContato(' GESTAO DE GENTE ', SETORES)).toBe('s2');
  });
  it('não preenche contato sem setor, nem casa com setor sem nome', () => {
    expect(solicitanteDoContato('', SETORES)).toBe('');
    expect(solicitanteDoContato('  ', SETORES)).toBe('');
  });
  it('não preenche setor fora da lista, nem por semelhança', () => {
    expect(solicitanteDoContato('Fisc', SETORES)).toBe('');
    expect(solicitanteDoContato('Jurídico', SETORES)).toBe('');
  });
  it('não escolhe entre dois setores de mesmo nome', () => {
    expect(solicitanteDoContato('Comercial', SETORES)).toBe('');
  });
});
