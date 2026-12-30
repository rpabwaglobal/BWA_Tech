// Transformação Digital: o que a tela calcula sem perguntar ao servidor. Nenhuma
// regra de passagem mora aqui (elas são de `apps/transformacao/regras.py`).
import type { Project } from '@/services/projectService';
import type { Exigencia, Iniciativa, Opcao, PendenciaTD } from '@/services/transformacaoService';

export const ENTRADA = 'td_entrada';
export const TRIAGEM = 'td_triagem';
export const FILA = 'td_fila';
export const DESCOBERTA = 'td_descoberta';
export const ESPECIFICACAO = 'td_especificacao';
export const VALIDACAO = 'td_validacao';
export const PASSAGEM = 'td_passagem';
export const HOMOLOGACAO = 'td_homologacao';
export const DESENVOLVIMENTO = 'td_desenvolvimento';
export const IMPLANTADO = 'td_implantado';
export const VALOR = 'td_valor_confirmado';
export const INVIABILIZADO = 'inviabilizado';

export const ehProjetoDaTD = (p: Pick<Project, 'fluxo'> | null | undefined) =>
  p?.fluxo === 'transformacao_digital';

/** Quais cards entram: todos, só os que estão no funil, só os ativos ou só os bloqueados. */
export type ExibirTD = '' | 'no_funil' | 'ativos' | 'bloqueados';
export const EXIBIR: Opcao[] = [
  { value: 'ativos', label: 'Só ativos' },
  { value: 'no_funil', label: 'Sem os inviabilizados' },
  { value: 'bloqueados', label: 'Só bloqueados' },
];
export type FiltrosTD = {
  busca: string; solicitante: string; retorno: string; prioridade: string; responsavel: string; exibir: ExibirTD;
};
export const SEM_FILTRO: FiltrosTD = { busca: '', solicitante: '', retorno: '', prioridade: '', responsavel: '', exibir: '' };
/** Valor de filtro para "o campo está vazio": um indicador de "Sem solicitante" abre estes cards. */
export const VAZIO = '__vazio__';

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const bate = (filtro: string, valor: string) => !filtro || (filtro === VAZIO ? !valor : filtro === valor);

export function filtrar(lista: Iniciativa[], f: FiltrosTD): Iniciativa[] {
  const busca = semAcento(f.busca.trim());
  return lista.filter((i) =>
    (!busca || semAcento([i.nome, i.descricao, `#${i.id}`, i.solicitante_nome, i.contato_nome,
      i.dono_processo, i.responsavel_nome].join(' ')).includes(busca))
    && bate(f.solicitante, i.solicitante_nome)
    && bate(f.prioridade, i.prioridade)
    && bate(f.responsavel, String(i.responsavel ?? ''))
    && (!f.retorno || (f.retorno === VAZIO ? i.tipos_retorno.length === 0 : i.tipos_retorno.includes(f.retorno)))
    && (f.exibir !== 'ativos' || estaAtivo(i))
    && (f.exibir !== 'no_funil' || i.etapa !== INVIABILIZADO)
    && (f.exibir !== 'bloqueados' || !!i.bloqueio));
}

/** As opções de um filtro a partir do que os cards têm, com "Sem …" só quando algum está vazio. */
export function opcoesDosCards(
  lista: Iniciativa[], ler: (i: Iniciativa) => [valor: string, nome: string], vazio: string,
): Opcao[] {
  const m = new Map(lista.map(ler));
  const temVazio = m.delete('');
  const opcoes = [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  return temVazio ? [...opcoes, { value: VAZIO, label: vazio }] : opcoes;
}

export type ColunaDaLista = 'nome' | 'etapa' | 'solicitante' | 'prioridade' | 'pontuacao' | 'ganho' | 'prontidao' | 'pendencias' | 'dias' | 'responsavel';

/** Ordena a Lista. Vazio vai para o fim nos dois sentidos, como na tela Cards. */
export function ordenarLista(
  lista: Iniciativa[], coluna: ColunaDaLista, crescente: boolean, etapas: string[], prioridades: string[],
): Iniciativa[] {
  const valor = (i: Iniciativa): string | number | null => {
    switch (coluna) {
      case 'nome': return semAcento(i.nome);
      case 'etapa': return etapas.indexOf(i.etapa);
      case 'solicitante': return semAcento(i.solicitante_nome) || null;
      // Escala antiga, fora da lista, depois das atuais.
      case 'prioridade': return i.prioridade ? (prioridades.includes(i.prioridade) ? prioridades.indexOf(i.prioridade) : 99) : null;
      case 'pontuacao': return i.pontuacao;
      case 'ganho': return i.horas_mes;
      case 'prontidao': return i.prontidao.atendidos;
      case 'pendencias': return pendenciasAbertas(i).length;
      case 'dias': return i.dias_na_etapa;
      case 'responsavel': return semAcento(i.responsavel_nome) || null;
    }
  };
  return [...lista].sort((a, b) => {
    const x = valor(a), y = valor(b);
    if (x === null || y === null) return x === y ? a.id - b.id : x === null ? 1 : -1;
    const d = typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR') : x - Number(y);
    return (crescente ? d : -d) || a.id - b.id;
  });
}

/** Maior pontuação primeiro; sem pontuação vai para o fim; empate, o mais antigo na etapa. */
export function porPontuacao(a: Iniciativa, b: Iniciativa): number {
  return (b.pontuacao ?? -1) - (a.pontuacao ?? -1) || a.etapa_desde.localeCompare(b.etapa_desde);
}

export const estaAtivo = (i: Iniciativa) => i.etapa !== INVIABILIZADO && i.etapa !== VALOR;

export const pendenciasAbertas = (i: Iniciativa) => i.pendencias.filter((p) => !p.resolvida);
export const bloqueantesAbertas = (i: Iniciativa) => pendenciasAbertas(i).filter((p) => p.bloqueia);

export type ItemAberto = {
  chave: string; tipo: 'bloqueio' | 'pendencia'; iniciativa: Iniciativa;
  de_quem: string; texto: string; desde: string; dias: number; pendencia?: PendenciaTD;
};

/** Bloqueios e pendências abertas dos cards ativos, dos mais antigos para os mais novos (RF-26). */
export function itensAbertos(lista: Iniciativa[]): ItemAberto[] {
  const saida: ItemAberto[] = [];
  for (const i of lista.filter(estaAtivo)) {
    if (i.bloqueio) {
      saida.push({
        chave: `b${i.id}`, tipo: 'bloqueio', iniciativa: i, de_quem: i.bloqueio.de_quem,
        texto: i.bloqueio.motivo, desde: i.bloqueio.desde, dias: i.bloqueio.dias,
      });
    }
    for (const p of pendenciasAbertas(i)) {
      saida.push({
        chave: `p${p.id}`, tipo: 'pendencia', iniciativa: i, de_quem: p.de_quem,
        texto: p.descricao, desde: p.aberta_em, dias: p.dias, pendencia: p,
      });
    }
  }
  return saida.sort((a, b) => a.desde.localeCompare(b.desde));
}

/** Junta os itens de mesma chave, na ordem em que apareceram. */
export function agruparIguais<T>(itens: T[], chave: (x: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const x of itens) m.set(chave(x), [...(m.get(chave(x)) ?? []), x]);
  return [...m.values()];
}

/** Agrupa mantendo a ordem: o grupo com o item mais antigo vem primeiro. */
export function agrupar(itens: ItemAberto[], por: 'responsavel' | 'card'): [string, ItemAberto[]][] {
  // "TI" e "ti " são a mesma pessoa esperando: o nome mostrado é o do primeiro.
  return agruparIguais(itens, (i) => (por === 'card' ? String(i.iniciativa.id) : semAcento(i.de_quem.trim()))).map((g) =>
    [por === 'card' ? g[0].iniciativa.nome : g[0].de_quem.trim(), g]);
}

const numero = (n: number, casas = 0) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });

export const textoDaNota = (n: number | null) =>
  n === null ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** O ganho estimado numa linha: "40 h/mês · R$ 1.200/mês". Vazio quando não há. */
export function textoDoGanho(i: Pick<Iniciativa, 'horas_mes' | 'custo_mes' | 'receita_ano'>): string {
  return [
    i.horas_mes ? `${numero(i.horas_mes, 1)} h/mês` : '',
    i.custo_mes ? `R$ ${numero(i.custo_mes)}/mês` : '',
    i.receita_ano ? `R$ ${numero(i.receita_ano)}/ano` : '',
  ].filter(Boolean).join(' · ');
}

export const textoDoDesvio = (p: number | null) =>
  p === null ? '' : `${p > 0 ? '+' : ''}${p}% em relação ao estimado`;

export const dias = (n: number) => (n === 1 ? '1 dia' : `${n} dias`);

export function dataBr(d: string | null | undefined): string {
  if (!d) return '';
  const [a, m, dia] = d.slice(0, 10).split('-');
  return `${dia}/${m}/${a}`;
}

/** Hoje no fuso de quem usa: `toISOString` viraria amanhã depois das 21h. */
export function hojeIso(agora = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
}

/** Os campos que travam a próxima etapa, para marcar "necessário para avançar" (RF-11). */
export const camposQueFaltam = (exigencias: Exigencia[] | undefined) =>
  new Set((exigencias ?? []).filter((e) => !e.ok && e.campo).map((e) => e.campo));

/** "Ana, Beto" -> ['Ana', 'Beto'] */
export const emLista = (texto: string) =>
  [...new Set(texto.split(/[,;\n]/).map((t) => t.trim()).filter(Boolean))];

/** Guia de cada nota (RF-15): o que valem o 1, o 3 e o 5. */
export const GUIA_DAS_NOTAS = {
  nota_valor: ['Até 10 h/mês ou ganho pequeno', '10 a 40 h/mês, ou custo evitado relevante', 'Mais de 40 h/mês, receita nova ou muitos clientes'],
  nota_urgencia: ['Pode esperar mais de 6 meses', 'Prazo interno ou meta do semestre', 'Prazo legal, fim de contrato ou ferramenta sem manutenção'],
  nota_risco: ['Risco baixo hoje', 'Erros recorrentes ou retrabalho', 'Risco de multa, de LGPD ou de parar a operação'],
} as const;

export function guiaDaNota(campo: keyof typeof GUIA_DAS_NOTAS, nota: number | null): string {
  const [um, tres, cinco] = GUIA_DAS_NOTAS[campo];
  if (nota === null) return `1: ${um}. 5: ${cinco}.`;
  return { 1: um, 2: 'Entre os níveis 1 e 3', 3: tres, 4: 'Entre os níveis 3 e 5', 5: cinco }[nota] ?? '';
}

/** Só para MOSTRAR a conta; quem calcula a pontuação é `regras.pontuacao`. */
const PESO_DO_ESFORCO: Record<string, number> = { P: 1, M: 2, G: 3, GG: 5 };
export function contaDaPontuacao(i: Pick<Iniciativa, 'nota_valor' | 'nota_urgencia' | 'nota_risco' | 'esforco' | 'confianca' | 'pontuacao'>): string {
  if (i.pontuacao === null) return '';
  return `(${i.nota_valor} + ${i.nota_urgencia} + ${i.nota_risco}) ÷ ${PESO_DO_ESFORCO[i.esforco]} × ${i.confianca.replace('.', ',')} = ${textoDaNota(i.pontuacao)}`;
}

/** Situação da revisão de ganho (RF-41), em texto curto. */
export function textoDaRevisao(i: Pick<Iniciativa, 'revisao'>): string {
  const r = i.revisao;
  if (!r) return '';
  return {
    feita: 'Ganho medido', no_prazo: 'Revisão no prazo',
    revisao_30: 'Revisão de 30 dias', revisao_90: 'Revisão de 90 dias vencida',
  }[r.situacao];
}
