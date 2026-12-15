/**
 * "Voltar" entre telas que se abrem por um botão de outra (Pessoas → Gerenciar usuários).
 *
 * Quem abre manda no estado da navegação para onde a pessoa volta; a tela de destino só mostra
 * o botão quando esse estado existe. Quem chega pelo menu lateral não o traz, e então não há
 * botão — voltar para onde, se não veio de lugar nenhum?
 */
export type Retorno = {
  voltarPara: string;
  voltarRotulo: string;
  /** Algo para a tela de destino abrir sozinha ao voltar (ex.: o diálogo de onde se saiu). */
  abrirAoVoltar?: string;
};

export const retornoPara = (voltarPara: string, voltarRotulo: string, abrirAoVoltar?: string): Retorno =>
  (abrirAoVoltar ? { voltarPara, voltarRotulo, abrirAoVoltar } : { voltarPara, voltarRotulo });

/** O estado de navegação a mandar ao voltar, para a tela de destino reabrir o que estava aberto. */
export const estadoAoVoltar = (r: Retorno): { abrir: string } | undefined =>
  r.abrirAoVoltar ? { abrir: r.abrirAoVoltar } : undefined;

/** O que a tela mandou abrir ao chegar (ver `estadoAoVoltar`), ou null. */
export function lerAbrir(estado: unknown): string | null {
  if (!estado || typeof estado !== 'object') return null;
  const abrir = (estado as Record<string, unknown>).abrir;
  return typeof abrir === 'string' && abrir ? abrir : null;
}

/**
 * Lê o estado da navegação com cuidado: ele pode estar ausente ou mal formado (recarregar a
 * página o mantém, links antigos não o têm), e o destino só vale se for uma rota interna —
 * um "//outro-site" ou "http://…" não vira botão.
 */
export function lerRetorno(estado: unknown): Retorno | null {
  if (!estado || typeof estado !== 'object') return null;
  const { voltarPara, voltarRotulo, abrirAoVoltar } = estado as Record<string, unknown>;
  if (typeof voltarPara !== 'string' || typeof voltarRotulo !== 'string') return null;
  if (!/^\/(?!\/)/.test(voltarPara) || !voltarRotulo.trim()) return null;
  const retorno: Retorno = { voltarPara, voltarRotulo: voltarRotulo.trim() };
  if (typeof abrirAoVoltar === 'string' && abrirAoVoltar) retorno.abrirAoVoltar = abrirAoVoltar;
  return retorno;
}
