"""Datas travadas e mudança de data (PRD RF2).

A regra: o primeiro preenchimento de cada uma das quatro datas é livre; depois de
salva, ela só muda por uma solicitação. Pedido de quem aprova vale na hora; o dos
demais fica pendente e o card mantém a data antiga.

Por que a trava mora no servidor (`CardSerializer`) e não só no formulário: o
formulário é uma tela, e a API é o que de fato escreve. Fica de fora dela o que
não é a pessoa editando uma data: a virada de sprint, a reabertura aprovada e a
aprovação de uma solicitação gravam pelo ORM, sem passar pelo serializer.
"""
import datetime as dt

from django.utils import timezone

from .models import CAMPOS_DE_DATA_SOMENTE_DIA, CardDataCampo

CAMPOS_TRAVADOS = tuple(c.value for c in CardDataCampo)


def _ao_minuto(valor):
    """Compara datas sem segundos: o campo da tela só tem hora e minuto."""
    if isinstance(valor, dt.datetime):
        if timezone.is_naive(valor):
            valor = timezone.make_aware(valor, timezone.get_current_timezone())
        return valor.replace(second=0, microsecond=0)
    return valor


def mudou(antes, depois):
    return _ao_minuto(antes) != _ao_minuto(depois)


def campos_travados_alterados(card, attrs, status_final):
    """As datas já salvas que `attrs` quer mudar. Vazio = nada a barrar.

    `data_inicio` some sozinha quando o card volta para A Desenvolver (o início
    real recomeça), e isso é o fluxo, não uma pessoa mexendo na data.
    """
    alteradas = []
    for campo in CAMPOS_TRAVADOS:
        if campo not in attrs:
            continue
        atual = getattr(card, campo)
        if atual is None:
            continue  # primeiro preenchimento
        if campo == 'data_inicio' and status_final == 'a_desenvolver':
            continue
        if mudou(atual, attrs[campo]):
            alteradas.append(campo)
    return alteradas


def valor_para_o_campo(campo, instante):
    """O instante pedido, no tipo do campo do card (dia ou data e hora)."""
    if timezone.is_naive(instante):
        instante = timezone.make_aware(instante, timezone.get_current_timezone())
    if campo in CAMPOS_DE_DATA_SOMENTE_DIA:
        return timezone.localtime(instante).date()
    return instante


def como_instante(valor):
    """O valor do campo do card como instante, para exibir e comparar."""
    if valor is None:
        return None
    if isinstance(valor, dt.datetime):
        return valor
    return timezone.make_aware(
        dt.datetime.combine(valor, dt.time.min), timezone.get_current_timezone())


def passa_do_prazo_do_solicitante(card, campo, instante):
    """A nova data de FIM passa do Prazo para o Solicitante? (a aprovação avisa)"""
    if campo not in ('data_fim', 'data_fim_prevista') or not card.prazo_solicitante:
        return False
    return valor_para_o_campo('data_fim_prevista', instante) > card.prazo_solicitante


def texto_da_data(valor):
    """A data como o log de mudanças a mostra (`log_mudancas._legivel`)."""
    if valor is None:
        return ''
    if isinstance(valor, dt.datetime):
        if timezone.is_aware(valor):
            valor = timezone.localtime(valor)
        return valor.strftime('%d/%m/%Y %H:%M:%S')
    return valor.strftime('%d/%m/%Y')


def registrar_evento(card, campo, acao, usuario, antes, depois, motivo=''):
    """Linha do log de mudanças para um PEDIDO ou uma RECUSA de data.

    O card não muda nesses dois momentos, então o `save()` não grava nada; por
    isso a linha é escrita aqui. A aprovação, essa sim, sai do `Card.save()`.
    """
    from .log_mudancas import _nome_usuario
    from .models import CardMudanca, CardMudancaTipoData

    CardMudanca.objects.create(
        card_pk=card.pk, card_nome=card.nome,
        usuario_pk=usuario.pk if usuario else None, usuario_nome=_nome_usuario(usuario),
        campo=campo, campo_rotulo=CardDataCampo(campo).label,
        valor_anterior=texto_da_data(antes), valor_novo=texto_da_data(depois),
        tipo_data=(CardMudancaTipoData.PREVISTA if campo in CAMPOS_DE_DATA_SOMENTE_DIA
                   else CardMudancaTipoData.REAL if campo in ('data_inicio', 'data_fim') else ''),
        acao=acao, motivo=motivo,
    )


def registrar_encaixe(card, usuario, papel, modo=''):
    """Linha-marca de que o card participou de um encaixe (RF5): `criado` (o card novo) ou
    `empurrado` (um que andou). É o que o indicador "Encaixes" das Métricas conta; as datas que
    mudaram já têm a própria linha, escrita pelo `save()`."""
    from .log_mudancas import _nome_usuario
    from .models import CardMudanca, CardMudancaAcao

    CardMudanca.objects.create(
        card_pk=card.pk, card_nome=card.nome,
        usuario_pk=usuario.pk if usuario else None, usuario_nome=_nome_usuario(usuario),
        campo='encaixe', campo_rotulo='Encaixe', valor_novo=papel,
        acao=CardMudancaAcao.ENCAIXE, motivo=f'Modo: {modo}' if modo else '',
        aprovado_por='Automático' if papel == 'empurrado' else '',
    )
