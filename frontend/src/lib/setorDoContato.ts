type Setor = { id: string; nome: string };

const chave = (nome: string) => nome.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * O Solicitante que corresponde ao setor de um contato, ou `''` se não houver um só.
 *
 * Casa pelo NOME porque o contato do Portal traz o setor só como texto; as duas listas
 * passam pela mesma normalização no servidor. Sem setor, fora da lista ou com nome
 * repetido, não adivinha: a pessoa escolhe. Recebe só os setores, e não as opções de
 * Gestão, que não são setor do Portal.
 */
export function solicitanteDoContato(setorDoContato: string, setores: Setor[]): string {
  const procurado = chave(setorDoContato);
  if (!procurado) return '';
  const iguais = setores.filter((s) => chave(s.nome) === procurado);
  return iguais.length === 1 ? iguais[0].id : '';
}
