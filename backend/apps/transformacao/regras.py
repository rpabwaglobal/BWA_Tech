"""As regras de passagem do funil da TD. Sem gravação: só respondem.

É o ÚNICO lugar que decide se um card pode mudar de etapa. A tela (arrastar,
campo Status e botão Avançar) mostra o que sai daqui, e `servicos.mover` pergunta
aqui antes de gravar; por isso as três formas de mover dão a mesma resposta (RF-03).

AS ETAPAS 7 E 8 SÃO AUTOMÁTICAS. "Passagem para Dev" e "Em Desenvolvimento" seguem
os cards dos devs: ninguém avança o card à mão a partir delas. A condição está em
`condicao_automatica`, e quem a observa é `passagem.sincronizar`.
"""
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from apps.projects.models import (
    AREAS_ATUAIS, CARD_STATUS_FECHADOS, PRIORIDADES_ATUAIS, TIPOS_ATUAIS, CardStatus, Priority,
)

from .etapas import (
    DESCOBERTA, DESENVOLVIMENTO, ENCERRADAS, ENTRADA, ESPECIFICACAO, FILA, FUNIL,
    HOMOLOGACAO, IMPLANTADO, INVIABILIZADO, PASSAGEM, ROTULOS, TRIAGEM, VALIDACAO, VALOR,
)
from .opcoes import PESO_ESFORCO, SituacaoItem

#: Quem tira o card daqui são os cards dos devs (RF-05).
AUTOMATICAS = (PASSAGEM, DESENVOLVIMENTO)

ATENDIDOS = (SituacaoItem.FEITO, SituacaoItem.DESCONSIDERADO)


@dataclass
class Exigencia:
    campo: str      # âncora do campo na tela; vazio = nada a preencher no card
    rotulo: str
    aba: str        # resumo | valor | descoberta | entrega
    ok: bool
    etapa: str = ''

    def como_dict(self):
        return {'campo': self.campo, 'rotulo': self.rotulo, 'aba': self.aba,
                'ok': self.ok, 'etapa': self.etapa, 'etapa_nome': ROTULOS.get(self.etapa, 'Bloqueio')}


@dataclass
class Avaliacao:
    destino: str
    tipo: str                 # avancar | voltar | inviabilizar | reabrir | recusado
    motivo: str = ''          # por que foi recusado, quando não é campo faltando
    exigencias: list = field(default_factory=list)
    confirmar: bool = False   # pede uma confirmação explícita antes de gravar

    @property
    def faltam(self):
        return [e for e in self.exigencias if not e.ok]

    @property
    def liberado(self):
        return self.tipo != 'recusado' and not self.faltam


# ── Pontuação e prioridade ────────────────────────────────────────────────────

def pontuacao(ini):
    """(Valor + Urgência + Risco) ÷ Esforço × Confiança, com uma casa. `None` se
    faltar alguma nota."""
    notas = (ini.nota_valor, ini.nota_urgencia, ini.nota_risco)
    if None in notas or not ini.esforco or not ini.confianca:
        return None
    # `Decimal` e arredondamento comercial: com float, 0,85 viraria 0,8 ou 0,9
    # conforme o erro binário, e a fila é ordenada por este número.
    bruto = Decimal(sum(notas)) / PESO_ESFORCO[ini.esforco] * Decimal(ini.confianca)
    return bruto.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)


def ganho_informado(ini):
    return any(v is not None and v > 0 for v in (ini.horas_mes, ini.custo_mes, ini.receita_ano))


def prioridade_sugerida(ini):
    """RF-19. Nunca sugere "Prioridade BWA", que só é definida à mão."""
    if ini.nota_urgencia == 5:
        return Priority.URGENTE
    if ganho_informado(ini) or (ini.nota_valor or 0) >= 3:
        return Priority.MELHORIA_COM_GANHO
    return Priority.DEMAIS_PEDIDOS


def desvio_percentual(ini):
    """Realizado contra estimado, em %. `None` sem um dos dois (ou estimado zero)."""
    if ini.horas_medidas is None or not ini.horas_mes:
        return None
    return int(((ini.horas_medidas - ini.horas_mes) / ini.horas_mes * 100)
               .quantize(Decimal('1'), rounding=ROUND_HALF_UP))


# ── Prazos: revisão do ganho e o que está parado ──────────────────────────────

#: Dias de cada alerta e lembrete (RF-41, RF-45 e RF-47). A tela recebe estes números
#: em `/td/configuracao/`, para não ter uma cópia deles.
PRAZOS = {
    'pendencia': 7,             # bloqueante aberta há MAIS de 7
    'parado_na_descoberta': 25,  # 25 ou mais na mesma etapa de descoberta
    'sem_movimento': 14,        # MAIS de 14 na mesma etapa
    'revisao_30': 30,
    'revisao_90': 90,
}


def revisao(ini, hoje):
    """Situação da revisão de ganho em "Implantado" (RF-41): `no_prazo`, `revisao_30`,
    `revisao_90` ou `feita`. `None` fora de Implantado ou sem a data."""
    if ini.card.status == VALOR:
        return {'situacao': 'feita', 'dias': None}
    if ini.card.status != IMPLANTADO or not ini.data_implantacao:
        return None
    dias = max(0, (hoje - ini.data_implantacao).days)
    if ini.horas_medidas is not None:
        situacao = 'feita'
    elif dias > PRAZOS['revisao_90']:
        situacao = 'revisao_90'
    elif dias > PRAZOS['revisao_30']:
        situacao = 'revisao_30'
    else:
        situacao = 'no_prazo'
    return {'situacao': situacao, 'dias': dias}


# ── Checklist, pendências e vínculos ──────────────────────────────────────────

def situacoes_do_checklist(ini, itens):
    """[(item, situacao, justificativa)] dos itens ATIVOS. Sem resposta = Não."""
    respostas = {r.item_id: r for r in ini.respostas.all()}
    saida = []
    for item in itens:
        r = respostas.get(item.pk)
        saida.append((item, r.situacao if r else SituacaoItem.NAO, r.justificativa if r else ''))
    return saida


def prontidao(ini, itens):
    situacoes = [s for _i, s, _j in situacoes_do_checklist(ini, itens)]
    return {
        'atendidos': sum(s in ATENDIDOS for s in situacoes),
        'total': len(situacoes),
        'desconsiderados': situacoes.count(SituacaoItem.DESCONSIDERADO),
    }


def pendencias_bloqueantes(ini):
    return [p for p in ini.pendencias.all() if p.bloqueia and not p.resolvida_em]


def _vinculados(ini):
    return [v.card for v in ini.vinculos.all()]


# ── O que cada etapa exige para sair ──────────────────────────────────────────

def _texto(v):
    return bool((v or '').strip())


def _contato_da_td(etapa, tem_contato):
    return Exigencia('', 'Contato da TD escolhido em Etapas e regras', '', tem_contato, etapa)


def exigencias_da_etapa(ini, etapa, itens, vagas, tem_contato):
    """O que falta e o que já está pronto para SAIR de `etapa`."""
    c = ini.card

    def e(campo, rotulo, aba, ok):
        return Exigencia(campo, rotulo, aba, bool(ok), etapa)

    if etapa == ENTRADA:
        return [
            e('solicitante_id', 'Solicitante', 'resumo', c.solicitante_id or c.solicitante_nome),
            e('contato_id', 'Contato', 'resumo', c.contato_id or c.contato_nome),
            e('descricao', 'Descrição', 'resumo', _texto(c.descricao)),
            e('tipos_retorno', 'Tipo de retorno', 'valor', ini.tipos_retorno),
        ]
    if etapa == TRIAGEM:
        return [
            e('dono_processo', 'Dono do processo', 'resumo', _texto(ini.dono_processo)),
            e('responsavel', 'Responsável', 'resumo', c.responsavel_id),
            e('natureza', 'Natureza', 'resumo', ini.natureza),
            e('pontuacao', 'Pontuação completa', 'valor', pontuacao(ini) is not None),
            e('prioridade', 'Prioridade', 'valor', c.prioridade),
        ]
    if etapa == FILA:
        return [e('', 'Vaga dentro do limite da descoberta', '', vagas > 0)]
    if etapa == DESCOBERTA:
        return [
            e('versao_ddo', 'Versão do DDO', 'descoberta', _texto(ini.versao_ddo)),
            e('pontos_focais', 'Pontos focais', 'resumo', ini.pontos_focais),
            e('sistemas_envolvidos', 'Sistemas envolvidos', 'resumo', ini.sistemas_envolvidos),
            e('dados_sensiveis', 'Dados sensíveis', 'resumo', ini.dados_sensiveis),
            e('volume', 'Volume afetado', 'valor', _texto(ini.volume)),
        ]
    if etapa == VALIDACAO:
        return [
            e('horas_mes', 'Ganho estimado (horas, custo ou receita)', 'valor', ganho_informado(ini)),
            e('base_estimativa', 'Base da estimativa', 'valor', ini.base_estimativa),
            e('sistema_recebe', 'Sistema que recebe a solução', 'resumo', ini.sistema_recebe),
            e('riscos', 'Riscos', 'descoberta', _texto(ini.riscos)),
            e('fora_escopo', 'Fora do escopo', 'descoberta', _texto(ini.fora_escopo)),
        ]
    if etapa == ESPECIFICACAO:
        p = prontidao(ini, itens)
        return [
            e('checklist', f'Checklist de prontidão ({p["atendidos"]} de {p["total"]})',
              'descoberta', p['atendidos'] == p['total']),
            e('link_prd', 'Link do PRD', 'descoberta', ini.link_prd),
            e('pontuacao', 'Esforço', 'valor', ini.esforco),
            # Só os valores da escala atual: card novo nasce sem Área e o migrado
            # pode trazer "Backend", que os devs não usam mais.
            e('area', 'Área', 'entrega', c.area in AREAS_ATUAIS),
            e('tipo', 'Tipo', 'entrega', c.tipo in TIPOS_ATUAIS),
            e('projeto_destino', 'Projeto sugerido', 'entrega', ini.projeto_destino_id),
            e('prazo_solicitante', 'Prazo para o solicitante', 'entrega', c.prazo_solicitante),
            e('pendencias', 'Nenhuma pendência bloqueante aberta', 'descoberta',
              not pendencias_bloqueantes(ini)),
            _contato_da_td(etapa, tem_contato),
        ]
    if etapa == PASSAGEM:
        return [e('vinculos', 'Um card dos devs vinculado e fora de "A Desenvolver"', 'entrega',
                  any(v.status not in (CardStatus.A_DESENVOLVER, CardStatus.INVIABILIZADO)
                      for v in _vinculados(ini)))]
    if etapa == DESENVOLVIMENTO:
        cards = _vinculados(ini)
        return [e('vinculos', 'Todos os cards dos devs concluídos', 'entrega',
                  # Card dos devs inviabilizado não segura a iniciativa, mas só
                  # inviabilizados também não é entrega.
                  any(v.status == CardStatus.FINALIZADO for v in cards)
                  and all(v.status in CARD_STATUS_FECHADOS for v in cards))]
    if etapa == HOMOLOGACAO:
        return [
            e('aceite_dono', 'Aceite do dono do processo', 'entrega', ini.aceite_dono),
            e('data_implantacao', 'Data de implantação', 'entrega', ini.data_implantacao),
        ]
    if etapa == IMPLANTADO:
        # Zero é medição: "implantamos e não ganhou nada" é resposta, vazio não é.
        return [e('horas_medidas', 'Horas medidas por mês', 'valor',
                  ini.horas_medidas is not None)]
    return []


def condicao_automatica(ini, etapa):
    """Os cards dos devs já permitem sair de `etapa` (Passagem ou Desenvolvimento)?"""
    return all(e.ok for e in exigencias_da_etapa(ini, etapa, (), 0, True))


# ── A decisão ─────────────────────────────────────────────────────────────────

def avaliar(ini, destino, itens, vagas, tem_contato):
    """Pode ir de onde está para `destino`? (`destino` tem de ser etapa da TD.)"""
    atual = ini.card.status
    if destino == INVIABILIZADO:
        return Avaliacao(destino, 'inviabilizar')
    if atual == INVIABILIZADO:
        if destino == ENTRADA:
            return Avaliacao(destino, 'reabrir')
        return Avaliacao(destino, 'recusado',
                         'Card inviabilizado só pode ser reaberto na Entrada.')
    de, para = FUNIL.index(atual), FUNIL.index(destino)
    if para < de:
        # Voltar é livre (RF-04), menos para uma etapa automática que já se cumpriu:
        # dali o card não sairia mais, porque a condição não vai se cumprir de novo.
        if destino in AUTOMATICAS and condicao_automatica(ini, destino):
            return Avaliacao(destino, 'recusado',
                             f'"{ROTULOS[destino]}" segue os cards dos devs, que já passaram '
                             'desse ponto. Volte para uma etapa anterior ou abra uma correção.')
        return Avaliacao(destino, 'voltar')

    passagem = FUNIL.index(PASSAGEM)
    if de < passagem < para:
        return Avaliacao(destino, 'recusado',
                         f'Para chegar a "{ROTULOS[destino]}", o card precisa passar por '
                         '"Passagem para Dev" e pelo desenvolvimento.')
    if atual in AUTOMATICAS:
        return Avaliacao(destino, 'recusado',
                         'Esta passagem é automática: o card segue os cards dos devs.')

    exigencias = []
    if ini.bloqueado:
        exigencias.append(Exigencia('bloqueio', 'Remover o bloqueio do card', 'resumo', False))
    for etapa in FUNIL[de:para]:
        exigencias += exigencias_da_etapa(ini, etapa, itens, vagas, tem_contato)
    return Avaliacao(destino, 'avancar', exigencias=exigencias, confirmar=destino == PASSAGEM)


def avaliar_envio_direto(ini, tem_contato):
    """RF-16: bug ou ajuste pequeno vai da triagem aos devs, sem descoberta."""
    if ini.card.status not in (ENTRADA, TRIAGEM):
        return Avaliacao(PASSAGEM, 'recusado', 'Só dá para enviar direto a partir da triagem.')
    c = ini.card
    exigencias = []
    if ini.bloqueado:
        exigencias.append(Exigencia('bloqueio', 'Remover o bloqueio do card', 'resumo', False))
    exigencias += exigencias_da_etapa(ini, ENTRADA, (), 0, tem_contato)
    exigencias += [
        Exigencia('responsavel', 'Responsável', 'resumo', bool(c.responsavel_id), TRIAGEM),
        Exigencia('prioridade', 'Prioridade', 'valor', c.prioridade in PRIORIDADES_ATUAIS, TRIAGEM),
        Exigencia('area', 'Área', 'entrega', c.area in AREAS_ATUAIS, TRIAGEM),
        Exigencia('tipo', 'Tipo', 'entrega', c.tipo in TIPOS_ATUAIS, TRIAGEM),
        _contato_da_td(TRIAGEM, tem_contato),
    ]
    return Avaliacao(PASSAGEM, 'avancar', exigencias=exigencias, confirmar=True)


def proxima_etapa(ini, itens, vagas, tem_contato):
    """A avaliação da próxima etapa do funil, ou `None` se não há (RF-07)."""
    if ini.card.status in ENCERRADAS or ini.card.status not in FUNIL:
        return None
    return avaliar(ini, FUNIL[FUNIL.index(ini.card.status) + 1], itens, vagas, tem_contato)


assert VALOR == FUNIL[-1]
