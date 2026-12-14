/**
 * Em que sprints o projeto existiu (PRD RF9).
 *
 * `project.sprint` diz só onde ele está AGORA: a virada leva o mesmo cadastro
 * adiante. "É desta sprint?" se responde pela lista `sprints` da API, que já
 * deixa de fora as sprints em que ele estava arquivado.
 */
type ComSprints = {
  sprint?: string | number | null;
  sprints?: Array<string | number> | null;
};

export function sprintsDoProjeto(projeto: ComSprints): string[] {
  // Lista vazia é resposta: arquivado em todas. Só a ausência dela cai na atual.
  if (projeto.sprints) return projeto.sprints.map(String);
  return projeto.sprint ? [String(projeto.sprint)] : [];
}

export function projetoNaSprint(projeto: ComSprints, sprintId: string | number): boolean {
  return sprintsDoProjeto(projeto).includes(String(sprintId));
}

/**
 * Ordem das colunas na tela de Sprint (PRD RF9): do projeto com mais cards na
 * sprint exibida para o com menos; empate, inclusive sem card, por nome. O que
 * `noFim` apontar fica depois de todos: não é projeto da sprint.
 */
export function ordenarPorCards<T extends { id: string | number; nome: string }>(
  projetos: T[],
  cards: Array<{ projeto?: string | number | null }>,
  noFim: (projeto: T) => boolean = () => false,
): T[] {
  const total = new Map<string, number>();
  for (const card of cards) {
    const id = String(card.projeto);
    total.set(id, (total.get(id) ?? 0) + 1);
  }
  const quantos = (p: T) => total.get(String(p.id)) ?? 0;
  return [...projetos].sort(
    (a, b) =>
      Number(noFim(a)) - Number(noFim(b)) ||
      quantos(b) - quantos(a) ||
      a.nome.localeCompare(b.nome, 'pt-BR'),
  );
}

const semAcento = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Quem aparece no "Gerenciar Projetos" (PRD RF9). Em **Todos**, os que
 * existiam na sprint escolhida, inclusive os arquivados depois; em
 * **Arquivados**, os arquivados hoje, de qualquer sprint.
 */
export function projetosDoPainel<
  T extends ComSprints & { nome: string; arquivado?: boolean; is_system?: boolean },
>(projetos: T[], filtro: { aba: 'todos' | 'arquivados'; sprintId: string; busca: string }): T[] {
  const busca = semAcento(filtro.busca.trim());
  return projetos
    .filter((p) => !p.is_system)
    .filter((p) =>
      filtro.aba === 'arquivados' ? !!p.arquivado : projetoNaSprint(p, filtro.sprintId),
    )
    .filter((p) => !busca || semAcento(p.nome).includes(busca))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
