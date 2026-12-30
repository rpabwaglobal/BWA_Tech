import { describe, expect, it } from 'vitest';
import type { ConfiguracaoTD, Iniciativa } from '@/services/transformacaoService';
import { SEM_FILTRO, filtrar, itensAbertos } from './transformacao';
import { alertas, fluxo, resumo, riscos, valor } from './visaoGeral';

const config = {
  limite_descoberta: 1,
  prazos: { pendencia: 7, parado_na_descoberta: 25, sem_movimento: 14, revisao_30: 30, revisao_90: 90 },
  fases: [], etapas: [['td_entrada', 'Entrada'], ['td_descoberta', 'Descoberta'], ['td_implantado', 'Valor'], ['inviabilizado', 'Saída']]
    .map(([key, fase]) => ({ key, fase })),
} as unknown as ConfiguracaoTD;

let id = 0;
const ini = (extra: Partial<Iniciativa>) => ({
  id: ++id, nome: `Card ${id}`, descricao: '', etapa: 'td_entrada', etapa_nome: '', dias_na_etapa: 1, solicitante_nome: 'Fiscal',
  tipos_retorno: [], prioridade: '', bloqueio: null, pendencias: [], horas_mes: null, horas_medidas: null, pontuacao: null,
  revisao: null, percurso: [], criado_em: '2026-12-01T12:00:00Z', prontidao: { atendidos: 0, total: 10, desconsiderados: 0 },
  checklist: [], dados_sensiveis: '', inviabilizacao: null, data_implantacao: null, ...extra,
}) as Iniciativa;
const pend = (dias: number, bloqueia = true) =>
  ({ id: ++id, codigo: 'P-01', de_quem: 'TI', aberta_em: '2026-12-01', dias, bloqueia, resolvida: false }) as Iniciativa['pendencias'][number];
const bloqueio = { motivo: 'm', de_quem: 'Fornecedor', desde: '2026-12-01', dias: 5 };

describe('visão geral da TD', () => {
  it('CA-11: cada número do resumo bate com a lista que ele abre', () => {
    const lista = [
      ini({ horas_mes: 40, bloqueio }), ini({ etapa: 'td_descoberta', horas_mes: 10.5, pendencias: [pend(2)] }),
      ini({ etapa: 'td_implantado', horas_mes: 20, horas_medidas: 15 }), ini({ etapa: 'td_valor_confirmado', horas_mes: 8, horas_medidas: 9 }),
      ini({ etapa: 'inviabilizado', horas_mes: 99, solicitante_nome: '' }), ini({ solicitante_nome: '' }),
    ];
    const r = resumo(lista, config);
    expect(r.ativos).toBe(filtrar(lista, { ...SEM_FILTRO, exibir: 'ativos' }).length);
    expect(r.abertos).toBe(itensAbertos(lista).length);
    expect([r.horasEmAndamento, r.horasImplantadas, r.horasRealizadas]).toEqual([50.5, 28, 24]);
    expect([...r.porEtapa.values()].reduce((a, b) => a + b, 0)).toBe(lista.length);
    const naoInviabilizados = filtrar(lista, { ...SEM_FILTRO, exibir: 'no_funil' }).length;
    expect(r.porSolicitante.reduce((t, s) => t + s.total, 0)).toBe(naoInviabilizados);
    expect(r.porSolicitante.map((s) => [s.nome, s.total])).toEqual([['Fiscal', 4], ['', 1]]);
  });

  it('atenção: os seis motivos, do mais grave ao menos, cada um no seu limite', () => {
    const lista = [
      ini({ nome: 'triar' }),
      ini({ nome: 'parado', etapa: 'td_descoberta', dias_na_etapa: 25 }), ini({ etapa: 'td_descoberta', dias_na_etapa: 24 }),
      ini({ nome: 'pendente', etapa: 'td_validacao', pendencias: [pend(8), pend(20)] }), ini({ etapa: 'td_validacao', pendencias: [pend(7), pend(30, false)] }),
      ini({ nome: 'preso', etapa: 'td_validacao', dias_na_etapa: 60, bloqueio }),
      ini({ nome: 'medir', etapa: 'td_implantado', revisao: { situacao: 'revisao_90', dias: 91 } }),
      ini({ etapa: 'td_implantado', revisao: { situacao: 'revisao_30', dias: 40 } }),
    ];
    const a = alertas(lista, config);
    expect(a.map((x) => x.titulo)).toEqual([
      'Descoberta acima do limite: 2 cards para 1 vagas', 'Revisão de 90 dias vencida: medir', 'Bloqueado há 5 dias: preso',
      'P-01 bloqueante há 20 dias: pendente', '25 dias na mesma etapa: parado', '1 demanda espera a triagem',
    ]);
    expect(alertas([], config)).toEqual([]);
  });

  it('o percentual realizado compara só os cards já medidos', () => {
    const v = valor([ini({ etapa: 'td_implantado', horas_mes: 100 }), ini({ etapa: 'td_implantado', horas_mes: 20, horas_medidas: 15 })]);
    expect([v.horasImplantadas, v.horasRealizadas, v.percentual]).toEqual([120, 15, 75]);
    expect(valor([]).percentual).toBeNull();
  });

  it('tempos: usa a primeira chegada, conta cada permanência e ignora o trecho incompleto', () => {
    const p = (etapa: string, desde: string, ate: string | null) => ({ etapa, desde, ate });
    const f = fluxo([
      ini({ percurso: [p('td_entrada', '2026-12-01T12:00:00Z', '2026-12-05T12:00:00Z'), p('td_passagem', '2026-12-05T12:00:00Z', '2026-12-06T12:00:00Z'),
        p('td_entrada', '2026-12-06T12:00:00Z', null)] }),
      ini({}),
    ], Date.parse('2026-12-08T12:00:00Z'));
    expect([f.ateAPassagem, f.ateAImplantacao, f.porEtapa.get('td_entrada'), f.porEtapa.get('td_passagem')]).toEqual([4, null, 3, 1]);
  });

  it('riscos: sensíveis e motivos', () => {
    const r = riscos([
      ini({ dados_sensiveis: 'nao' }), ini({ dados_sensiveis: 'pessoais' }), ini({}),
      ini({ etapa: 'inviabilizado', dados_sensiveis: 'pessoais', inviabilizacao: { motivo: 'custo' } as Iniciativa['inviabilizacao'] }),
    ]);
    expect(r.sensiveis).toHaveLength(1);
    expect([...r.porMotivo]).toEqual([['custo', 1]]);
  });
});
