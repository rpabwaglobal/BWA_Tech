import type { ValoresCamposNovos } from '@/lib/camposNovos';
import type { PedidoDeEncaixe } from '@/services/capacidadeService';

/** Os três modos do PRD. O "manual" não aparece na lista: nasce de arrastar o card. */
export const MODOS_DE_ENCAIXE = [
  { valor: 'agora', rotulo: 'Encaixar agora', explica: 'Começa hoje e empurra os cards do dev' },
  { valor: 'paralelo', rotulo: 'Em paralelo', explica: 'Começa hoje numa linha nova do dev, sem empurrar nenhum card' },
  { valor: 'fila', rotulo: 'Na fila do dev', explica: 'Começa quando o dev ficar livre' },
];

/**
 * O pedido de simulação, ou null enquanto faltam dev e data de fim. Depois de
 * arrastar, o início e a duração são os do arraste e a data de fim não conta.
 */
export function pedidoDeSimulacao(entrada: {
  modo: string;
  dev: string;
  dataFim: string;
  manual: { inicio: string; duracao: number } | null;
}): PedidoDeEncaixe | null {
  const dev = Number(entrada.dev);
  if (!dev) return null;
  // Soltar o card na grade (dia x modo): "agora" e "em paralelo" começam no dia escolhido e
  // mantêm a duração; o "manual" antigo é o mesmo gesto sem modo.
  if (entrada.manual && (entrada.modo === 'agora' || entrada.modo === 'paralelo')) {
    return { modo: entrada.modo, responsavel: dev, inicio: entrada.manual.inicio, duracao: entrada.manual.duracao };
  }
  if (entrada.modo === 'manual' && entrada.manual) {
    return { modo: 'manual', responsavel: dev, inicio: entrada.manual.inicio, duracao: entrada.manual.duracao };
  }
  if (!entrada.dataFim) return null;
  const modo = entrada.modo === 'manual' ? 'agora' : entrada.modo;
  return { modo, responsavel: dev, data_fim: entrada.dataFim };
}

/** Corpo do `POST /cards/encaixar/`: o card do Criar Card mais o pedido (modo, dev, datas). */
export function corpoDoEncaixe(e: {
  nome: string;
  descricao: string;
  script: string;
  projeto: string;
  area: string;
  tipo: string;
  prioridade: string;
  novos: ValoresCamposNovos;
  pedido: PedidoDeEncaixe;
}): Record<string, unknown> {
  return {
    nome: e.nome.trim(),
    descricao: e.descricao,
    script_url: e.script.trim() || null,
    projeto: e.projeto,
    area: e.area || undefined,
    tipo: e.tipo || undefined,
    prioridade: e.prioridade || undefined,
    solicitante_id: e.novos.solicitante_id,
    contato_id: e.novos.contato_id,
    prazo_solicitante: e.novos.prazo_solicitante || null,
    ...e.pedido,
  };
}

/** Os campos do painel, com o nome que a pessoa vê, para dizer o que falta e o que o servidor recusou. */
export const ROTULO_DO_CAMPO: Record<string, string> = {
  nome: 'Nome',
  descricao: 'Descrição / Instruções',
  script_url: 'Link do script',
  projeto: 'Projeto',
  area: 'Área',
  tipo: 'Tipo',
  prioridade: 'Prioridade',
  solicitante_id: 'Solicitante',
  contato_id: 'Contato',
  prazo_solicitante: 'Prazo para o solicitante',
  responsavel: 'Responsável (dev)',
  data_fim: 'Data de fim',
  inicio: 'Início',
  modo: 'Modo',
  duracao: 'Duração',
  detail: 'Aviso',
  non_field_errors: 'Aviso',
};

/** Obrigatórios do painel que ainda estão vazios, na ordem em que aparecem na tela. */
export function camposFaltando(v: {
  nome: string; projeto: string; area: string; tipo: string; prioridade: string;
  solicitante_id: string; contato_id: string; dev: string; dataFim: string; arrastado: boolean;
}): string[] {
  const falta: string[] = [];
  if (!v.nome.trim()) falta.push('nome');
  if (!v.projeto) falta.push('projeto');
  if (!v.area) falta.push('area');
  if (!v.tipo) falta.push('tipo');
  if (!v.prioridade) falta.push('prioridade');
  if (!v.solicitante_id) falta.push('solicitante_id');
  if (!v.contato_id) falta.push('contato_id');
  if (!v.dev) falta.push('responsavel');
  if (!v.dataFim && !v.arrastado) falta.push('data_fim');
  return falta;
}

/** A resposta de erro do servidor ({campo: ['mensagem']}) como linhas "Campo: mensagem". */
export function errosEmLista(erros: Record<string, string>): string[] {
  return Object.entries(erros).map(([campo, msg]) => {
    const rotulo = ROTULO_DO_CAMPO[campo];
    return rotulo && rotulo !== 'Aviso' ? `${rotulo}: ${msg}` : msg;
  });
}

/** A carga do dev numa frase curta ("7 cards abertos, 2 vencidos"), para explicar uma sugestão. */
export function textoDaCarga(s: { abertos?: number; atrasados?: number }): string {
  const abertos = s.abertos ?? 0;
  const partes = [abertos === 1 ? '1 card aberto' : `${abertos} cards abertos`];
  if (s.atrasados) partes.push(s.atrasados === 1 ? '1 vencido' : `${s.atrasados} vencidos`);
  return partes.join(', ');
}

/** As três zonas em que o card do encaixe pode ser solto, em cada dev: é o modo escolhido pelo gesto. */
export const ZONAS_DE_SOLTAR = [
  { modo: 'agora', rotulo: 'Encaixar agora', dica: 'começa hoje e empurra' },
  { modo: 'paralelo', rotulo: 'Em paralelo', dica: 'começa hoje, sem empurrar' },
  { modo: 'fila', rotulo: 'Final da fila', dica: 'depois do último card' },
];

/**
 * Por que o "Novo card" está fora do calendário, em palavras de quem usa.
 * "Fora da janela" sozinho não diz se o problema é a sprint ou só o período escolhido:
 * o card cabe na sprint e basta um período maior, ou ele passa do fim dela e vale repensar.
 */
export function motivoDeEstarFora(
  fim: string,
  sprint: { nome: string; fim: string } | null,
  formatar: (dia: string) => string,
): { titulo: string; detalhe: string } {
  if (sprint && fim > sprint.fim) {
    return {
      titulo: 'fora da sprint',
      detalhe: `A sprint ${sprint.nome} termina em ${formatar(sprint.fim)}; o card ficaria até ${formatar(fim)}, depois do fim dela.`,
    };
  }
  return {
    titulo: 'fora dos dias mostrados',
    detalhe: sprint
      ? `O card ainda cabe na sprint ${sprint.nome} (termina em ${formatar(sprint.fim)}), mas cai fora dos dias mostrados. Escolha um período maior.`
      : 'O card cai fora dos dias mostrados. Escolha um período maior.',
  };
}

/** O dia seguinte (calendário) de 'AAAA-MM-DD'. O servidor leva isso ao próximo dia útil. */
export function diaSeguinte(dia: string): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * O que o ponteiro está escolhendo, para o card fantasma dizer enquanto se arrasta:
 * "Em paralelo · hoje", "Encaixar agora · 18/12", "Final da fila" ou, sobre a borda de um card,
 * "Antes de X" / "Depois de X" (`nota`).
 */
export function textoDoAlvo(modo: string, dia: string, hoje: string, nota = ''): string {
  if (nota) return !dia || dia <= hoje ? `${nota} · hoje` : `${nota} · ${dia.split('-')[2]}/${dia.split('-')[1]}`;
  const zona = ZONAS_DE_SOLTAR.find((z) => z.modo === modo);
  if (!zona) return '';
  if (modo === 'fila') return `${zona.rotulo} (depois do último card)`;
  if (!dia || dia <= hoje) return `${zona.rotulo} · hoje`;
  const [, m, d] = dia.split('-');
  return `${zona.rotulo} · ${d}/${m}`;
}
