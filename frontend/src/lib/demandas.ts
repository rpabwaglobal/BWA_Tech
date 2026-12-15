/** O painel de demandas é montado no Layout; este evento o abre de qualquer tela. */
export const EVENTO_ABRIR_DEMANDAS = 'abrirDemandas';

export type AbaDeDemanda = 'nova' | 'minhas';

export function abrirDemandas(aba: AbaDeDemanda = 'nova') {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_DEMANDAS, { detail: { aba } }));
}

/** A mensagem que o servidor mandou, ou a genérica. Vale para erro de campo, `detail` e texto. */
export function mensagemDeErro(e: unknown, padrao: string): string {
  const dados = (e as { response?: { data?: unknown } })?.response?.data;
  if (typeof dados === 'string' && dados) return dados;
  if (dados && typeof dados === 'object') {
    const obj = dados as Record<string, unknown>;
    if (typeof obj.detail === 'string') return obj.detail;
    if (typeof obj.message === 'string') return obj.message;
    const primeiro = Object.values(obj)[0];
    if (Array.isArray(primeiro) && typeof primeiro[0] === 'string') return primeiro[0];
    if (typeof primeiro === 'string') return primeiro;
  }
  return padrao;
}

/** Só quem criou a demanda a edita e a retira: avaliar é outra coisa (Aprovações). */
export function ehAutorDaDemanda(
  card: { criado_por?: string | number | null },
  usuarioId?: string | number | null,
): boolean {
  return card.criado_por != null && usuarioId != null && String(card.criado_por) === String(usuarioId);
}
