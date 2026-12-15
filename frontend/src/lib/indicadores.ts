/**
 * Lógica pura dos indicadores novos da tela Métricas (PRD RF6): os filtros do topo
 * viram parâmetros, e cada número ou barra vira o link da Tela de cards já filtrada.
 */

export type FiltrosDeIndicadores = Partial<Record<
  'sprint' | 'responsavel' | 'criacao_de' | 'criacao_ate' | 'area' | 'tipo' | 'prioridade' | 'solicitante' | 'contato',
  string
>>;

export function paramsDeIndicadores(filtros: FiltrosDeIndicadores): Record<string, string> {
  return Object.fromEntries(Object.entries(filtros).filter(([, v]) => v));
}

/** O endereço da Tela de cards com estes filtros (e mais `extra`, ex.: a barra clicada). */
export function linkParaCards(filtros: FiltrosDeIndicadores, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams({ ...paramsDeIndicadores(filtros), ...extra });
  const texto = p.toString();
  return texto ? `/cards?${texto}` : '/cards';
}

/** Os filtros que a Tela de cards aceita pelo endereço (lista fechada, como a do servidor). */
const ACEITOS_NO_ENDERECO = [
  'busca', 'projeto', 'sprint', 'status', 'area', 'tipo', 'prioridade', 'responsavel', 'solicitante', 'contato',
  'criacao_de', 'criacao_ate',
];

export function filtrosDoEndereco(busca: string): Record<string, string> {
  const p = new URLSearchParams(busca);
  const saida: Record<string, string> = {};
  for (const chave of ACEITOS_NO_ENDERECO) {
    const v = p.get(chave);
    if (v) saida[chave] = v;
  }
  return saida;
}

export function rotuloDe(lista: { value: string; label: string }[], valor: string): string {
  return lista.find((o) => o.value === valor)?.label ?? valor;
}

/** Largura (0–100) de uma barra em relação à maior; a maior ocupa tudo, e zero fica vazio. */
export function larguraDaBarra(valor: number, maior: number): number {
  return maior > 0 ? Math.round((100 * valor) / maior) : 0;
}

/**
 * Mantém as `max` maiores linhas e soma o resto numa última, "Outros (N tipos)": uma lista de 14
 * tipos viraria uma parede de barras. A ordem é do maior para o menor.
 */
export function agruparOutros<T extends { valor: string; quantidade: number }>(
  linhas: T[], max: number,
): (T | { valor: string; quantidade: number; outros: number })[] {
  const ordenadas = [...linhas].sort((a, b) => b.quantidade - a.quantidade);
  if (ordenadas.length <= max) return ordenadas;
  const resto = ordenadas.slice(max);
  return [...ordenadas.slice(0, max),
    { valor: 'outros', quantidade: resto.reduce((t, l) => t + l.quantidade, 0), outros: resto.length }];
}

export function percentual(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? '—' : `${String(valor).replace('.', ',')}%`;
}

/** Os campos do card das Métricas que os filtros do topo olham. */
export type CardDasMetricas = {
  responsavel: number | string | null;
  area: string;
  tipo: string;
  prioridade?: string;
  solicitante_nome?: string;
  contato_nome?: string;
  created_at: string;
};

const contem = (texto: string | undefined, busca: string) =>
  (texto ?? '').toLowerCase().includes(busca.trim().toLowerCase());

/**
 * Aplica no navegador os MESMOS filtros do topo das Métricas que os indicadores novos mandam ao
 * servidor, para a página inteira (gráficos antigos incluídos) mostrar o mesmo recorte. A sprint
 * é resolvida por quem chama, porque o card nem sempre traz a sua (cai na do projeto).
 * Solicitante e Contato são busca por trecho, como no servidor; o período é a data de criação.
 */
export function filtrarCardsDasMetricas<T extends CardDasMetricas>(
  cards: T[], filtros: FiltrosDeIndicadores, sprintDoCard: (c: T) => string | null,
): T[] {
  const ativo = Object.values(filtros).some((v) => v);
  if (!ativo) return cards;
  return cards.filter((c) => {
    if (filtros.sprint && sprintDoCard(c) !== filtros.sprint) return false;
    if (filtros.responsavel && String(c.responsavel ?? '') !== filtros.responsavel) return false;
    if (filtros.area && c.area !== filtros.area) return false;
    if (filtros.tipo && c.tipo !== filtros.tipo) return false;
    if (filtros.prioridade && c.prioridade !== filtros.prioridade) return false;
    if (filtros.solicitante && !contem(c.solicitante_nome, filtros.solicitante)) return false;
    if (filtros.contato && !contem(c.contato_nome, filtros.contato)) return false;
    const criado = (c.created_at ?? '').slice(0, 10);
    if (filtros.criacao_de && criado < filtros.criacao_de) return false;
    if (filtros.criacao_ate && criado > filtros.criacao_ate) return false;
    return true;
  });
}
