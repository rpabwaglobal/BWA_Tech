"""Empurra as datas previstas dos cards "a desenvolver" que ficam atrás de um card atrasado.

A REGRA (Robert, 15/12/2026): o dev que tem um card EM ANDAMENTO com o prazo vencido continua
ocupado por ele (a Capacidade desenha o card até hoje, e a cada dia o fim anda um dia). Os cards
dele "a desenvolver" que já tinham data prevista e que começariam enquanto ele ainda está preso
nesse card têm de andar junto, senão a agenda do dev mente. Só andam:

- cards A DESENVOLVER com data de início e/ou de fim prevista (sem data não há o que empurrar);
- que NÃO estejam em paralelo: o card cujas datas se sobrepõem às de outro card do dev é um
  trabalho simultâneo de propósito, e empurrá-lo desfaria o que alguém decidiu.

POR QUE É IDEMPOTENTE. Rodar duas vezes no mesmo dia não anda duas vezes: o card só se mexe se
ainda começa ANTES do primeiro dia livre do dev (o dia útil seguinte a hoje). Depois de empurrado
ele já começa nesse dia ou depois, e a segunda rodada não encontra nada. Por isso a tarefa pode
falhar, repetir ou rodar à mão sem efeito colateral.

CASCATA. Empurrar um card pode fazê-lo encostar no seguinte; o seguinte, se não for paralelo e
agora começar antes do fim do anterior, anda também, na mesma rodada.
"""
import datetime as dt

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import capacidade
from .encaixe import deslocar, duracao_em_dias_uteis, primeiro_util
from .models import CARD_STATUS_FECHADOS, Card, CardMudancaAcao

MOTIVO = 'Empurrado porque o responsável está com um card atrasado em andamento ("{card}").'


def _em_paralelo(intervalos):
    """Ids dos cards cujo intervalo (início, fim) se sobrepõe ao de outro card do mesmo dev."""
    ids = set()
    itens = list(intervalos.items())
    for i, (a, (ia, fa)) in enumerate(itens):
        for b, (ib, fb) in itens[i + 1:]:
            if ia <= fb and ib <= fa:
                ids.update((a, b))
    return ids


def calcular(hoje=None):
    """O que mudaria, sem gravar: lista de dicts com o card, o que andou e quem o segura.

    Cada item: `card`, `responsavel`, `motivo_card` (o card atrasado que segura o dev),
    `inicio_antes/fim_antes` e `inicio_depois/fim_depois`.
    """
    hoje = hoje or timezone.localdate()
    livre = primeiro_util(hoje + dt.timedelta(days=1))

    # Os mesmos cards que a Capacidade enxerga: abertos, de projeto comum e de sprint em aberto
    # (a cópia antiga numa sprint encerrada não conta: o card já seguiu adiante em outra).
    abertos = (Card.objects.exclude(status__in=CARD_STATUS_FECHADOS)
               .filter(projeto__is_system=False, responsavel__isnull=False, responsavel__is_active=True)
               .filter(Q(sprint__isnull=True) | Q(sprint__finalizada=False))
               .select_related('projeto', 'responsavel'))

    por_dev = {}
    for card in abertos:
        por_dev.setdefault(card.responsavel_id, []).append(card)

    saida = []
    for cards in por_dev.values():
        intervalos = {}
        for c in cards:
            iv = capacidade.intervalo_do_card(c)
            if iv:
                intervalos[c.pk] = iv
        # O card que segura o dev: em andamento, com o prazo (real) já vencido.
        seguram = [c for c in cards if c.status in capacidade.EM_ANDAMENTO
                   and c.pk in intervalos and intervalos[c.pk][1] < hoje]
        if not seguram:
            continue
        segura = max(seguram, key=lambda c: intervalos[c.pk][1])
        paralelos = _em_paralelo(intervalos)

        candidatos = sorted(
            (c for c in cards if c.status == 'a_desenvolver' and c.pk in intervalos
             and c.pk not in paralelos
             and (c.data_inicio_prevista or c.data_fim_prevista)),
            key=lambda c: (intervalos[c.pk][0], c.pk))
        proximo_livre = livre
        for c in candidatos:
            inicio, fim = intervalos[c.pk]
            if inicio >= proximo_livre:
                proximo_livre = max(proximo_livre, primeiro_util(fim + dt.timedelta(days=1)))
                continue
            duracao = duracao_em_dias_uteis(inicio, fim)
            novo_inicio = proximo_livre
            novo_fim = deslocar(novo_inicio, duracao - 1)
            saida.append({
                'card': c, 'responsavel': c.responsavel, 'motivo_card': segura,
                'inicio_antes': inicio, 'fim_antes': fim,
                'inicio_depois': novo_inicio, 'fim_depois': novo_fim,
            })
            proximo_livre = primeiro_util(novo_fim + dt.timedelta(days=1))
    return saida


def aplicar(hoje=None):
    """Grava o que `calcular` mostra, com a linha do tempo e o log de mudanças de cada card."""
    itens = calcular(hoje)
    with transaction.atomic():
        for item in itens:
            card = Card.objects.select_for_update(of=('self',)).get(pk=item['card'].pk)
            campo_ini = 'data_inicio_prevista' if card.data_inicio_prevista else None
            campo_fim = 'data_fim_prevista' if card.data_fim_prevista else None
            for campo, dia in ((campo_ini, item['inicio_depois']), (campo_fim, item['fim_depois'])):
                if campo:
                    setattr(card, campo, dia)
            card._request_user = None
            card._empurrao_por_atraso = True
            card._log_acao = CardMudancaAcao.ALTERACAO
            card._log_motivo = MOTIVO.format(card=item['motivo_card'].nome)
            card._log_aprovado_por = 'Automático'
            card.save()
    return itens
