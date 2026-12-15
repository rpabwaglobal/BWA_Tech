/**
 * Lógica pura da tela de Capacidade (PRD RF4): onde cada card cai no calendário,
 * a janela de dias visível e os textos dos selos. Fica fora do componente para
 * ser testada — a tela em si não tem teste.
 */

/** Dias que cabem na tela de uma vez; o resto se alcança pelas setas. */
export const DIAS_NA_JANELA = 7;

/** Prioridade → classe de cor. Quatro cores, fixas: é o que o PRD pede ("cor pela prioridade"). */
export const COR_DA_PRIORIDADE: Record<string, string> = {
  urgente: 'bg-red-500 border-red-500 text-red-700',
  prioridade_bwa: 'bg-orange-500 border-orange-500 text-orange-700',
  melhoria_com_ganho: 'bg-sky-500 border-sky-500 text-sky-700',
  demais_pedidos: 'bg-slate-500 border-slate-500 text-slate-700',
};

export function corDaPrioridade(prioridade: string): string {
  return COR_DA_PRIORIDADE[prioridade] ?? 'bg-slate-400 border-slate-400 text-slate-600';
}

/** A janela de `tamanho` dias a partir de `deslocamento`, sempre dentro da lista. */
export function janelaDeDias(dias: string[], deslocamento: number, tamanho = DIAS_NA_JANELA): string[] {
  const max = Math.max(0, dias.length - tamanho);
  const ini = Math.min(Math.max(0, deslocamento), max);
  return dias.slice(ini, ini + tamanho);
}

/** Largura da faixa, em px, nas bordas do calendário onde o mouse faz o calendário andar. */
export const FAIXA_DA_BORDA = 48;

/** O mouse está na borda esquerda (-1), na direita (1) ou fora delas (0)? */
export function bordaDoMouse(x: number, esquerda: number, direita: number, faixa = FAIXA_DA_BORDA): -1 | 0 | 1 {
  if (direita - esquerda < faixa * 3) return 0; // calendário estreito demais: sem borda, para não andar sozinho
  if (x >= esquerda && x <= esquerda + faixa) return -1;
  if (x <= direita && x >= direita - faixa) return 1;
  return 0;
}

/** Quanto andar com a seta, sem passar do começo nem do fim. */
export function andar(deslocamento: number, passo: number, total: number, tamanho = DIAS_NA_JANELA): number {
  return Math.min(Math.max(0, deslocamento + passo), Math.max(0, total - tamanho));
}

/**
 * Coluna (1-based, para o grid) e quantas colunas o card ocupa dentro da janela.
 * `null` quando o card não toca nenhum dia visível. O card cortado pela janela
 * é recortado, e `cortadoAntes/Depois` avisa que ele continua além.
 */
export function posicaoNaJanela(janela: string[], inicio: string, fim: string) {
  if (janela.length === 0) return null;
  if (fim < janela[0] || inicio > janela[janela.length - 1]) return null;
  let primeira = janela.findIndex((d) => d >= inicio);
  if (primeira < 0) primeira = janela.length - 1;
  let ultima = -1;
  for (let i = janela.length - 1; i >= 0; i--) {
    if (janela[i] <= fim) { ultima = i; break; }
  }
  if (ultima < primeira) ultima = primeira; // card de um dia que cai num fim de semana
  return {
    coluna: primeira + 1,
    largura: ultima - primeira + 1,
    cortadoAntes: inicio < janela[0],
    cortadoDepois: fim > janela[janela.length - 1],
  };
}

/**
 * Onde desenhar o card do encaixe. Ele nunca pode SUMIR: um "final da fila" depois do último dia
 * visível (a fila do dev passa do fim da sprint) tem posição nula em `posicaoNaJanela`, e o card
 * deixava de existir na tela, sem como arrastá-lo nem saber onde foi parar. Fora da janela, vira um
 * marcador de até 3 colunas encostado na ponta certa (`fora` diz qual), com as datas escritas.
 */
export function posicaoDoNovoCard(janela: string[], inicio: string, fim: string) {
  if (janela.length === 0) return null;
  const pos = posicaoNaJanela(janela, inicio, fim);
  if (pos) return { ...pos, fora: null as 'antes' | 'depois' | null };
  const largura = Math.min(3, janela.length);
  if (inicio > janela[janela.length - 1]) {
    return { coluna: janela.length - largura + 1, largura, cortadoAntes: false, cortadoDepois: false, fora: 'depois' as const };
  }
  return { coluna: 1, largura, cortadoAntes: false, cortadoDepois: false, fora: 'antes' as const };
}

/** "vence em 3 dias", "vence hoje", "venceu há 2 dias" — a partir de um prazo `AAAA-MM-DD`. */
export function textoDoPrazo(prazo: string | null | undefined, hoje: string): string | null {
  if (!prazo) return null;
  const dia = 86_400_000;
  const dias = Math.round((Date.parse(`${prazo.slice(0, 10)}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / dia);
  if (dias === 0) return 'vence hoje';
  if (dias === 1) return 'vence em 1 dia';
  if (dias > 1) return `vence em ${dias} dias`;
  return dias === -1 ? 'venceu há 1 dia' : `venceu há ${-dias} dias`;
}

/** "03/12" para o cabeçalho do calendário. */
export function diaCurto(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${d}/${m}`;
}

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export function diaDaSemana(dia: string): string {
  return SEMANA[new Date(`${dia}T12:00:00`).getDay()];
}

/** Parâmetros dos filtros do calendário e das abas (só os preenchidos). */
export function paramsDaCapacidade(filtros: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== ''));
}

/** Duas letras para o avatar: primeira do primeiro nome e primeira do último. */
export function iniciaisDoNome(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const a = partes[0][0];
  const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (a + b).toUpperCase();
}

/** Degradê do avatar: o mesmo dev tem sempre a mesma cor, e devs diferentes se distinguem. */
export function gradienteDoAvatar(id: number): string {
  const matiz = (id * 47) % 360;
  return `linear-gradient(135deg, hsl(${matiz} 65% 62%), hsl(${(matiz + 40) % 360} 65% 50%))`;
}

/**
 * Cores do card no calendário, pela prioridade. Em andamento tem fundo forte; a
 * desenvolver tem um fundo leve da mesma cor. Nos dois a borda é forte e a esquerda
 * é mais grossa, para a cor aparecer mesmo em tema escuro. Transparência no fundo
 * para valer nos dois temas.
 */
const TINTA_DA_PRIORIDADE: Record<string, { cheio: string; leve: string }> = {
  urgente: { cheio: 'bg-red-500/35 border-red-500', leve: 'bg-red-500/10 border-red-500/70' },
  prioridade_bwa: { cheio: 'bg-orange-500/35 border-orange-500', leve: 'bg-orange-500/10 border-orange-500/70' },
  melhoria_com_ganho: { cheio: 'bg-sky-500/35 border-sky-500', leve: 'bg-sky-500/10 border-sky-500/70' },
  demais_pedidos: { cheio: 'bg-slate-500/30 border-slate-400', leve: 'bg-slate-500/10 border-slate-500/60' },
};

/** Prioridades de antes da mudança (Baixa/Média/Alta/Absoluta) caem na cor da atual mais próxima. */
const PRIORIDADE_ANTIGA: Record<string, string> = {
  absoluta: 'urgente', alta: 'urgente', media: 'prioridade_bwa', baixa: 'demais_pedidos',
};

export const LEGENDA_DE_PRIORIDADES = [
  { chave: 'urgente', rotulo: 'Urgente' },
  { chave: 'prioridade_bwa', rotulo: 'Prioridade BWA' },
  { chave: 'melhoria_com_ganho', rotulo: 'Melhoria com Ganho' },
  { chave: 'demais_pedidos', rotulo: 'Demais Pedidos' },
];

/** Pílula da prioridade nas tabelas: fundo suave e texto da mesma cor, legível nos dois temas. */
const PILULA_DA_PRIORIDADE: Record<string, string> = {
  urgente: 'bg-red-500/15 text-red-600 dark:text-red-300 ring-red-500/30',
  prioridade_bwa: 'bg-orange-500/15 text-orange-600 dark:text-orange-300 ring-orange-500/30',
  melhoria_com_ganho: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 ring-sky-500/30',
  demais_pedidos: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 ring-slate-500/30',
};

export function pilulaDaPrioridade(prioridade: string): string {
  const chave = PRIORIDADE_ANTIGA[prioridade] ?? prioridade;
  return PILULA_DA_PRIORIDADE[chave] ?? PILULA_DA_PRIORIDADE.demais_pedidos;
}

export function estiloDoCard(prioridade: string, emAndamento: boolean): string {
  const chave = PRIORIDADE_ANTIGA[prioridade] ?? prioridade;
  const t = TINTA_DA_PRIORIDADE[chave] ?? TINTA_DA_PRIORIDADE.demais_pedidos;
  return `border-l-4 ${emAndamento ? t.cheio : t.leve}`;
}

/** Só o fundo e a borda de uma prioridade, para a legenda. */
export function amostraDaPrioridade(prioridade: string): string {
  return estiloDoCard(prioridade, true).replace('border-l-4 ', '');
}

/** "3 cards em paralelo", ou nada quando o dev só tem uma linha. */
export function textoDeParalelo(linhas: number): string {
  return linhas > 1 ? `${linhas} cards em paralelo` : '';
}

/** Períodos que o calendário sabe mostrar. `sprint` usa a sprint escolhida ou, sem ela, a em andamento. */
export const PERIODOS_DO_CALENDARIO = [
  { value: 'semana', label: 'Semana atual' },
  { value: '7', label: 'Próximos 7 dias úteis' },
  { value: '15', label: 'Próximos 15 dias' },
  { value: '30', label: 'Próximos 30 dias' },
  { value: 'sprint', label: 'Sprint inteira' },
];

/**
 * Quantos dias cabem na tela de uma vez. Só o período padrão (7 dias úteis) pagina com
 * as setas; nos outros o usuário escolheu ver o período todo, e ele cabe inteiro.
 */
export function tamanhoDaJanela(periodo: string, totalDeDias: number): number {
  return periodo === '7' ? DIAS_NA_JANELA : Math.max(totalDeDias, DIAS_NA_JANELA);
}

/**
 * O que a coluna "Livre em" diz de um dev. Atraso vem antes de tudo: quem tem card aberto
 * com prazo vencido NÃO está livre, por mais que não tenha nada com data pela frente.
 */
export function situacaoDoDev(dev: { livre_em: string | null; atrasados?: number; sem_data: number }) {
  if ((dev.atrasados ?? 0) > 0) {
    return { tipo: 'atrasado' as const, titulo: 'Em atraso',
      detalhe: `${dev.atrasados} card${dev.atrasados === 1 ? '' : 's'} vencido${dev.atrasados === 1 ? '' : 's'}` };
  }
  if (dev.livre_em) {
    return { tipo: 'data' as const, titulo: diaCurto(dev.livre_em), detalhe: 'livre a partir daqui' };
  }
  return { tipo: 'livre' as const, titulo: 'Livre',
    detalhe: dev.sem_data > 0 ? `${dev.sem_data} sem data` : '' };
}

export const EXPLICACAO_DO_LIVRE =
  'Primeiro dia útil depois do último card com data do dev. Card vencido deixa o dev "Em atraso"; '
  + 'card sem data não entra na conta (aparece como "N sem data").';

/**
 * A linha do dev em que o "Novo card" cabe: a primeira em que nenhum card (já na posição que terá
 * depois do encaixe) cruza os dias dele. É assim que "depois de X" fica AO LADO de X, na mesma
 * linha, e só um encaixe que de fato se sobrepõe a alguém (em paralelo) ganha linha própria.
 * Devolve `linhasUsadas` quando nenhuma serve: o card vai para uma linha nova, embaixo.
 */
export function linhaDoNovoCard(
  cards: { id: number; inicio?: string; fim?: string; linha?: number }[],
  empurrados: { id: number; inicio_depois: string; fim_depois: string }[],
  inicio: string,
  fim: string,
  linhasUsadas: number,
): number {
  const depois = new Map(empurrados.map((e) => [e.id, e]));
  const ocupadas = new Set<number>();
  for (const c of cards) {
    const e = depois.get(c.id);
    const i = e?.inicio_depois ?? c.inicio;
    const f = e?.fim_depois ?? c.fim;
    if (i && f && i <= fim && f >= inicio) ocupadas.add(c.linha ?? 0);
  }
  for (let r = 0; r < linhasUsadas; r++) if (!ocupadas.has(r)) return r;
  return linhasUsadas;
}
