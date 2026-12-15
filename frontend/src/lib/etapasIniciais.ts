/**
 * Etapas escolhidas ao criar um projeto (Gerenciar Projetos / "Projeto" nos Atalhos Rápidos).
 *
 * O projeto nasce com as seis etapas padrão. Escolher é descartar as que não servem e pendurar as
 * extras (etapas globais fora do padrão, como Backlog), na ordem escolhida. O servidor não tem
 * "criar com estas etapas": a tela cria o projeto e aplica a diferença em seguida. Foi o que a tela
 * de Projetos fazia antes de sair do menu, e este é o mesmo cálculo, agora testável.
 */
export const ETAPAS_PADRAO = ['a_desenvolver', 'em_desenvolvimento', 'parado_pendencias', 'em_homologacao', 'finalizado', 'inviabilizado'];

/** As etapas globais na ordem de exibição: as padrão primeiro, as extras por ordem alfabética. */
export function ordenarEtapas<T extends { key: string }>(etapas: T[]): T[] {
  const peso = (k: string) => { const i = ETAPAS_PADRAO.indexOf(k); return i === -1 ? 999 : i; };
  return etapas.slice().sort((a, b) => peso(a.key) - peso(b.key) || a.key.localeCompare(b.key));
}

/** O que fazer com o projeto recém-criado para ele ficar só com as etapas escolhidas. */
export function diferencaDeEtapas(escolhidas: string[], globais: { key: string }[]) {
  const sel = new Set(escolhidas);
  const ordem = [
    ...ETAPAS_PADRAO.filter((k) => sel.has(k)),
    ...ordenarEtapas(globais).filter((s) => sel.has(s.key) && !ETAPAS_PADRAO.includes(s.key)).map((s) => s.key),
  ];
  return {
    remover: ETAPAS_PADRAO.filter((k) => !sel.has(k)),
    adicionar: ordem.filter((k) => !ETAPAS_PADRAO.includes(k)),
    ordem,
  };
}
