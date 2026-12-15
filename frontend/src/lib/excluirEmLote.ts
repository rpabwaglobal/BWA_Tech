/**
 * Exclusão de projetos em lote (Gerenciar Projetos). O PRD não fala de exclusão: volta o que a
 * tela de Projetos já fazia antes de sair do menu, com a mesma prévia do que se perde.
 *
 * O PERIGO é a seleção que o olho não vê: marcar três projetos, buscar outro nome e clicar em
 * excluir apagaria os três escondidos. Por isso só vale o que está na lista visível agora.
 */
export function idsParaExcluir(selecionados: string[], visiveis: { id: string | number }[]): string[] {
  const aVista = new Set(visiveis.map((p) => String(p.id)));
  return selecionados.filter((id) => aVista.has(String(id)));
}

/** Marca ou desmarca um projeto, sem repetir. */
export function alternarSelecao(selecionados: string[], id: string, marcado: boolean): string[] {
  return marcado ? Array.from(new Set([...selecionados, id])) : selecionados.filter((x) => x !== id);
}
