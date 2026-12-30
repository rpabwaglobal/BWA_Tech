// Visão geral da Transformação Digital (RF-44 e RF-45). Os números saem dos mesmos
// cards que a tela já tem, e não de outra consulta: por isso batem com eles (CA-11).
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import {
  DESCOBERTA, DESENVOLVIMENTO, ENTRADA, ESPECIFICACAO, IMPLANTADO, INVIABILIZADO, PASSAGEM, TRIAGEM, VALIDACAO, VALOR,
  agrupar, bloqueantesAbertas, dataBr, dias, estaAtivo, itensAbertos, type FiltrosTD,
} from './transformacao';

const NA_DESCOBERTA = [DESCOBERTA, VALIDACAO, ESPECIFICACAO];
const EM_USO = [IMPLANTADO, VALOR];
const somar = (lista: Iniciativa[], ler: (i: Iniciativa) => number | null) =>
  Math.round(lista.reduce((t, i) => t + (ler(i) ?? 0), 0) * 100) / 100;

/** Para onde um indicador leva: um card, uma aba, uma fase do quadro ou a lista filtrada. */
export type Destino =
  | { card: number; aba?: 'resumo' | 'valor' | 'descoberta' | 'entrega' }
  | { tela: 'triagem' | 'bloqueios' }
  | { fase: string }
  | { filtros: Partial<FiltrosTD> };

export function resumo(lista: Iniciativa[], config: Pick<ConfiguracaoTD, 'etapas' | 'fases'>) {
  const abertos = itensAbertos(lista);
  const porEtapa = new Map(config.etapas.map((e) => [e.key, 0]));
  for (const i of lista) porEtapa.set(i.etapa, (porEtapa.get(i.etapa) ?? 0) + 1);
  const faseDe = new Map(config.etapas.map((e) => [e.key, e.fase]));

  const solicitantes = new Map<string, Record<string, number>>();
  for (const i of lista) {
    if (i.etapa === INVIABILIZADO) continue;
    const fases = solicitantes.get(i.solicitante_nome) ?? {};
    const fase = faseDe.get(i.etapa) ?? '';
    solicitantes.set(i.solicitante_nome, { ...fases, [fase]: (fases[fase] ?? 0) + 1 });
  }
  return {
    ativos: lista.filter(estaAtivo).length,
    emDescoberta: porEtapa.get(DESCOBERTA) ?? 0,
    ...horas(lista),
    abertos: abertos.length,
    maisAntigo: abertos[0]?.dias ?? 0,
    porEtapa,
    porSolicitante: [...solicitantes]
      .map(([nome, fases]) => ({ nome, fases, total: Object.values(fases).reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR')),
  };
}

function horas(lista: Iniciativa[]) {
  const emUso = lista.filter((i) => EM_USO.includes(i.etapa));
  return {
    /** Da Entrada à Homologação: estimado e ainda não entregue. */
    horasEmAndamento: somar(lista.filter((i) => estaAtivo(i) && i.etapa !== IMPLANTADO), (i) => i.horas_mes),
    horasImplantadas: somar(emUso, (i) => i.horas_mes),
    horasRealizadas: somar(emUso, (i) => i.horas_medidas),
    emUso,
  };
}

export type Alerta = { nivel: 'critico' | 'atencao' | 'info'; titulo: string; detalhe: string; destino: Destino };

/** "Precisa de atenção" (RF-45), do mais grave para o menos. */
export function alertas(
  lista: Iniciativa[], config: Pick<ConfiguracaoTD, 'limite_descoberta' | 'prazos'>,
): Alerta[] {
  const ativos = lista.filter(estaAtivo);
  const saida: Alerta[] = [];
  const emDescoberta = lista.filter((i) => i.etapa === DESCOBERTA).length;
  if (emDescoberta > config.limite_descoberta) {
    saida.push({
      nivel: 'critico', titulo: `Descoberta acima do limite: ${emDescoberta} cards para ${config.limite_descoberta} vagas`,
      detalhe: 'Conclua ou devolva uma descoberta antes de iniciar outra.', destino: { fase: 'Descoberta' },
    });
  }
  for (const i of ativos.filter((x) => x.revisao?.situacao === 'revisao_90')) {
    saida.push({
      nivel: 'critico', titulo: `Revisão de 90 dias vencida: ${i.nome}`,
      detalhe: `Implantado em ${dataBr(i.data_implantacao)}, ainda sem ganho medido.`, destino: { card: i.id, aba: 'valor' },
    });
  }
  for (const i of ativos) {
    if (i.bloqueio) {
      saida.push({
        nivel: 'critico', titulo: `Bloqueado há ${dias(i.bloqueio.dias)}: ${i.nome}`,
        detalhe: `Esperando ${i.bloqueio.de_quem}.`, destino: { card: i.id },
      });
    }
  }
  for (const i of ativos) {
    const antigas = bloqueantesAbertas(i).filter((p) => p.dias > config.prazos.pendencia).sort((a, b) => b.dias - a.dias);
    if (antigas.length > 0) {
      saida.push({
        nivel: 'atencao', titulo: `${antigas[0].codigo} bloqueante há ${dias(antigas[0].dias)}: ${i.nome}`,
        detalhe: `Esperando ${antigas[0].de_quem}.${antigas.length > 1 ? ` Há mais ${antigas.length - 1} neste card.` : ''}`,
        destino: { card: i.id, aba: 'descoberta' },
      });
    }
  }
  // Bloqueado já apareceu acima: o bloqueio é o motivo de estar parado.
  for (const i of ativos.filter((x) => !x.bloqueio && NA_DESCOBERTA.includes(x.etapa)
    && x.dias_na_etapa >= config.prazos.parado_na_descoberta)) {
    saida.push({
      nivel: 'atencao', titulo: `${dias(i.dias_na_etapa)} na mesma etapa: ${i.nome}`,
      detalhe: `Etapa atual: ${i.etapa_nome}.`, destino: { card: i.id },
    });
  }
  const triar = lista.filter((i) => i.etapa === ENTRADA || i.etapa === TRIAGEM).length;
  if (triar > 0) {
    saida.push({
      nivel: 'info', titulo: triar === 1 ? '1 demanda espera a triagem' : `${triar} demandas esperam a triagem`,
      detalhe: 'Dê as notas e decida o destino.', destino: { tela: 'triagem' },
    });
  }
  return saida;
}

const contar = <T,>(lista: T[], chaves: (x: T) => string[]) => {
  const m = new Map<string, number>();
  for (const x of lista) for (const k of chaves(x)) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

export function valor(lista: Iniciativa[]) {
  const ativos = lista.filter(estaAtivo);
  const h = horas(lista);
  return {
    ...h,
    /** Realizado contra o estimado só dos cards já medidos: comparar com os que ainda
     *  esperam a revisão faria a entrega parecer pior do que é. */
    percentual: (() => {
      const medidos = h.emUso.filter((i) => i.horas_medidas !== null && i.horas_mes);
      const estimado = somar(medidos, (i) => i.horas_mes);
      return estimado ? Math.round((somar(medidos, (i) => i.horas_medidas) / estimado) * 100) : null;
    })(),
    matriz: ativos.filter((i) => i.pontuacao !== null)
      .map((i) => ({ ini: i, esforco: i.esforco, soma: i.nota_valor! + i.nota_urgencia! + i.nota_risco! })),
    porPrioridade: contar(ativos, (i) => [i.prioridade]),
    porRetorno: contar(ativos, (i) => (i.tipos_retorno.length ? i.tipos_retorno : [''])),
  };
}

const DIA = 86_400_000;
const entre = (de: string, ate: string | number) => Math.max(0, (new Date(ate).getTime() - new Date(de).getTime()) / DIA);
const media = (ns: number[]) => (ns.length ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 10) / 10 : null);

/** Tempos do funil. Só entra na média o trecho que o sistema viu começar e terminar. */
export function fluxo(lista: Iniciativa[], agora = Date.now()) {
  const inicio = (i: Iniciativa, etapas: string[]) => i.percurso.find((p) => etapas.includes(p.etapa))?.desde;
  const aosDevs = (i: Iniciativa) => inicio(i, [PASSAGEM, DESENVOLVIMENTO]);
  const trecho = (de: (i: Iniciativa) => string | undefined, ate: (i: Iniciativa) => string | undefined) =>
    media(lista.flatMap((i) => {
      const [a, b] = [de(i), ate(i)];
      return a && b ? [entre(a, b)] : [];
    }));
  const permanencias = new Map<string, number[]>();
  for (const i of lista) {
    for (const p of i.percurso) permanencias.set(p.etapa, [...(permanencias.get(p.etapa) ?? []), entre(p.desde, p.ate ?? agora)]);
  }
  return {
    ateAPassagem: trecho((i) => i.criado_em, aosDevs),
    ateAImplantacao: trecho(aosDevs, (i) => inicio(i, [IMPLANTADO])),
    ateOValor: trecho((i) => i.criado_em, (i) => inicio(i, [VALOR])),
    porEtapa: new Map([...permanencias].map(([k, v]) => [k, media(v)])),
    prontidao: lista.filter((i) => NA_DESCOBERTA.includes(i.etapa))
      .map((ini) => ({ ini, ...ini.prontidao, parciais: ini.checklist.filter((c) => c.situacao === 'parcial').length }))
      .sort((a, b) => b.atendidos - a.atendidos || a.ini.nome.localeCompare(b.ini.nome, 'pt-BR')),
  };
}

export function riscos(lista: Iniciativa[]) {
  return {
    porResponsavel: agrupar(itensAbertos(lista), 'responsavel').map(([nome, itens]) => ({
      nome, itens: itens.length, dias: itens[0].dias,
      cards: [...new Map(itens.map((x) => [x.iniciativa.id, x.iniciativa])).values()],
    })),
    sensiveis: lista.filter((i) => i.etapa !== INVIABILIZADO && i.dados_sensiveis !== '' && i.dados_sensiveis !== 'nao'),
    porMotivo: contar(lista.filter((i) => i.etapa === INVIABILIZADO), (i) => [i.inviabilizacao?.motivo ?? '']),
  };
}
