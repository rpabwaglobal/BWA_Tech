/**
 * O projeto ainda precisa de alguém: falta o Dono, o Segundo dono, ou os dois
 * (PRD RF13).
 *
 * Fonte única do critério. A visão "Projetos sem dono", o contador da aba e o
 * aviso da tabela por pessoa respondem à MESMA pergunta; se cada um refizesse a
 * conta por conta própria, o número da aba e o da lista divergiriam no primeiro
 * projeto que tem só um dos dois.
 *
 * Aceita `undefined` além de `null` porque o dado vem de uma resposta HTTP e um
 * campo ausente significa "ninguém", não "preenchido".
 */
export function projetoIncompleto(p: {
  dono?: number | null;
  segundo_dono?: number | null;
}): boolean {
  return !p.dono || !p.segundo_dono;
}
