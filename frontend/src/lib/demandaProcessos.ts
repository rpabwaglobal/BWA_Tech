import type { DemandaDeProcesso } from '@/services/demandaProcessosService';

/** O que já se sabe da demanda, para o formulário de card abrir preenchido. */
export function cardDaDemanda(demanda: DemandaDeProcesso) {
  return {
    nome: demanda.titulo,
    descricao: demanda.descricao,
    ...(demanda.tipo ? { tipo: demanda.tipo } : {}),
  };
}
