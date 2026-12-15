/**
 * Valores dos campos que o RF1 (PRD de dez/2026) acrescenta ao card, exceto
 * Prioridade, Área e Tipo, que ficam nos selects de cada tela. Fica fora do
 * componente porque o ESLint (fast refresh) não aceita arquivo de componente
 * que também exporta constante.
 */
export type ValoresCamposNovos = {
  solicitante_id: string;
  contato_id: string;
  /** Só para exibir o contato já salvo sem depender do Portal estar no ar. */
  contato_nome: string;
  contato_setor: string;
  data_inicio_prevista: string;
  data_fim_prevista: string;
  prazo_solicitante: string;
};

export const CAMPOS_NOVOS_VAZIOS: ValoresCamposNovos = {
  solicitante_id: '',
  contato_id: '',
  contato_nome: '',
  contato_setor: '',
  data_inicio_prevista: '',
  data_fim_prevista: '',
  prazo_solicitante: '',
};

export const NOME_DO_DADO = {
  responsavel: 'desenvolvedor atribuído',
  data_inicio: 'data de início',
  data_fim: 'prazo de entrega',
} as const;

/**
 * Responsável, início e prazo são cobrados só nas colunas que os exigem. Os
 * campos do RF1 têm regra própria (valem em qualquer coluna no card novo), e
 * por isso não podem arrastar estes três junto.
 */
export function dadosBasicosFaltando(
  card: { responsavel?: unknown; data_inicio?: unknown; data_fim?: unknown },
  colunaExige: boolean,
): Array<'responsavel' | 'data_inicio' | 'data_fim'> {
  if (!colunaExige) return [];
  return (['responsavel', 'data_inicio', 'data_fim'] as const).filter((campo) => !card[campo]);
}

type Opcao = { value: string; label: string };
type ListaDoCampo = { atuais: Opcao[]; antigas: Opcao[] };

/**
 * A mensagem de "o que falta" para salvar o card numa etapa de trabalho. Dizer só
 * "Prioridade" confunde quando o campo ATÉ está preenchido, mas com um valor de
 * antes da mudança (ex.: "Alta"): a pessoa olha, vê o valor, e não entende o que
 * está errado. Aqui os dois casos são ditos com todas as letras, e o valor antigo
 * vem com o caminho para sair dele.
 */
export function explicarPendencias(
  faltando: string[],
  card: { prioridade?: string; area?: string; tipo?: string },
  listas: { prioridade: ListaDoCampo; area: ListaDoCampo; tipo: ListaDoCampo },
): string {
  const campos = { prioridade: 'prioridade', 'área': 'area', tipo: 'tipo' } as const;
  return faltando
    .map((item, i) => {
      const nome = item.charAt(0).toUpperCase() + item.slice(1);
      const chave = campos[item as keyof typeof campos];
      const valor = chave ? card[chave] : undefined;
      if (chave && valor) {
        const lista = listas[chave];
        const rotulo = [...lista.atuais, ...lista.antigas].find((o) => o.value === valor)?.label ?? valor;
        return `${i + 1}. ${nome}: o valor "${rotulo}" é antigo e não vale mais para este status. `
          + `Escolha uma das opções atuais: ${lista.atuais.map((o) => o.label).join(', ')}.`;
      }
      return `${i + 1}. ${nome}: não preenchido.`;
    })
    .join('\n');
}
