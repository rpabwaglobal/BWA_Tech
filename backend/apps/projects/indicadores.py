"""Indicadores da tela Métricas (PRD RF6): a conta, no servidor.

Todos partem do MESMO conjunto de cards: o dos filtros do topo (sprint, dev,
período de criação, Área, Tipo, Prioridade, Solicitante, Contato). Assim os sete
números e as barras sempre falam dos mesmos cards, e clicar num deles abre a Tela
de cards com o filtro correspondente.

Projeto de sistema (Suporte, Sugestões) fica de fora: não é trabalho de sprint.
"""
import datetime as dt
from collections import defaultdict

from django.db.models import Count
from django.utils import timezone

from .feriados import e_dia_util, feriados_entre
from .models import (
    Card, CardDueDateChangeRequest, CardMudanca, CardMudancaAcao, CAMPOS_DE_DATA_SOMENTE_DIA,
)

DIAS_UTEIS_DO_PRAZO = 2
SEM_SPRINT = 'Sem sprint'


def _dia(valor):
    if isinstance(valor, dt.datetime):
        return timezone.localtime(valor).date() if timezone.is_aware(valor) else valor.date()
    return valor


def limite_do_prazo(criado: dt.date, feriados) -> dt.date:
    """O último dia que vale como "até 2 dias úteis após a criação" (o dia da criação é o dia 0)."""
    dia, contados = criado, 0
    while contados < DIAS_UTEIS_DO_PRAZO:
        dia += dt.timedelta(days=1)
        if e_dia_util(dia, feriados):
            contados += 1
    return dia


def _por_sprint(linhas):
    """[(sprint, ordem, valor...)] já agrupado: devolve a lista na ordem cronológica das sprints."""
    return sorted(linhas, key=lambda x: (x['ordem'], x['sprint']))


def prazo_ao_solicitante(cards):
    """Cards cujo Prazo para o Solicitante foi preenchido em até 2 dias úteis após a criação ÷ criados.

    A data do preenchimento vem do log de mudanças (a primeira linha do campo). Card
    com prazo mas sem linha de log é anterior ao log: não dá para provar, então não
    entra no numerador e é contado à parte em `sem_registro`.
    """
    if not cards:
        return {'total': 0, 'no_prazo': 0, 'percentual': None, 'sem_registro': 0, 'por_sprint': []}
    ids = [c.pk for c in cards]
    primeira = {}
    for pk, quando in (CardMudanca.objects.filter(card_pk__in=ids, campo='prazo_solicitante')
                       .exclude(valor_novo='').order_by('criado_em')
                       .values_list('card_pk', 'criado_em')):
        primeira.setdefault(pk, _dia(quando))
    criados = [_dia(c.created_at) for c in cards]
    feriados = feriados_entre(min(criados), max(criados) + dt.timedelta(days=15))
    por, sem_registro, no_prazo = defaultdict(lambda: [0, 0, None]), 0, 0
    for c, criado in zip(cards, criados):
        nome = c.sprint.nome if c.sprint_id else SEM_SPRINT
        linha = por[nome]
        linha[2] = c.sprint.data_inicio if c.sprint_id else None
        linha[0] += 1
        preenchido = primeira.get(c.pk)
        if preenchido is None:
            sem_registro += 1 if c.prazo_solicitante else 0
        elif preenchido <= limite_do_prazo(criado, feriados):
            linha[1] += 1
            no_prazo += 1
    return {
        'total': len(cards), 'no_prazo': no_prazo, 'sem_registro': sem_registro,
        'percentual': round(100 * no_prazo / len(cards), 1),
        'por_sprint': _por_sprint([
            {'sprint': n, 'ordem': str(o or ''), 'total': t, 'no_prazo': k,
             'percentual': round(100 * k / t, 1)} for n, (t, k, o) in por.items()]),
    }


def solicitacoes_de_prazo(cards):
    """Pedidos de mudança de data, separados em prazo REAL (início e entrega) e PREVISTO."""
    ids = [c.pk for c in cards]
    sprint_de = {c.pk: (c.sprint.nome if c.sprint_id else SEM_SPRINT,
                        str(c.sprint.data_inicio) if c.sprint_id else '') for c in cards}
    saida = {'real': None, 'previsto': None}
    pedidos = list(CardDueDateChangeRequest.objects.filter(card_id__in=ids)
                   .values_list('card_id', 'campo', 'status'))
    for chave, previstas in (('real', False), ('previsto', True)):
        total = {'total': 0, 'aprovadas': 0, 'recusadas': 0, 'pendentes': 0}
        por = defaultdict(lambda: {'total': 0, 'aprovadas': 0, 'recusadas': 0, 'pendentes': 0})
        for card_id, campo, status in pedidos:
            if (campo in CAMPOS_DE_DATA_SOMENTE_DIA) != previstas:
                continue
            nome = sprint_de[card_id][0]
            for alvo in (total, por[nome]):
                alvo['total'] += 1
                if status == 'approved':
                    alvo['aprovadas'] += 1
                elif status == 'rejected':
                    alvo['recusadas'] += 1
                else:
                    alvo['pendentes'] += 1
        ordem = {n: o for n, o in sprint_de.values()}
        saida[chave] = {**total, 'por_sprint': _por_sprint(
            [{'sprint': n, 'ordem': ordem.get(n, ''), **v} for n, v in por.items()])}
    return saida


def encaixes(cards):
    """Cards criados por encaixe e cards empurrados por eles (cada card conta uma vez)."""
    ids = {c.pk for c in cards}
    sprint_de = {c.pk: (c.sprint.nome if c.sprint_id else SEM_SPRINT,
                        str(c.sprint.data_inicio) if c.sprint_id else '') for c in cards}
    criados, empurrados = set(), set()
    for pk, papel in (CardMudanca.objects.filter(
            acao=CardMudancaAcao.ENCAIXE, campo='encaixe', card_pk__in=ids)
            .values_list('card_pk', 'valor_novo')):
        (criados if papel == 'criado' else empurrados).add(pk)
    por = defaultdict(lambda: {'criados': 0, 'empurrados': 0})
    for pk in criados:
        por[sprint_de[pk][0]]['criados'] += 1
    for pk in empurrados:
        por[sprint_de[pk][0]]['empurrados'] += 1
    ordem = {n: o for n, o in sprint_de.values()}
    return {'criados': len(criados), 'empurrados': len(empurrados),
            'por_sprint': _por_sprint([{'sprint': n, 'ordem': ordem.get(n, ''), **v} for n, v in por.items()])}


def contagem_por(queryset, campo):
    """Quantos cards há em cada valor de `campo` (Área, Tipo, Prioridade), do maior para o menor."""
    return [{'valor': linha[campo], 'quantidade': linha['n']}
            for linha in queryset.order_by().values(campo).annotate(n=Count('pk')).order_by('-n', campo)]


def contagem_por_projeto(queryset):
    """Quantos cards há em cada PROJETO, do maior para o menor.

    Agrupa pelo nome, e não pelo id: o mesmo projeto existe uma vez por sprint (RF9 junta os
    cards, mas as linhas antigas continuam), e a pergunta da tela é "quanto trabalho foi para
    o Portal", não "para qual das cópias do Portal". `projeto` vai junto para o clique abrir
    a Tela de cards no projeto certo.
    """
    por_nome = {}
    for linha in queryset.order_by().values('projeto', 'projeto__nome').annotate(n=Count('pk')):
        nome = linha['projeto__nome']
        atual = por_nome.setdefault(nome, {'valor': nome, 'projeto': linha['projeto'], 'quantidade': 0})
        atual['quantidade'] += linha['n']
    return sorted(por_nome.values(), key=lambda x: (-x['quantidade'], x['valor']))


def calcular(queryset):
    """Todos os indicadores sobre `queryset` (cards já filtrados e escopados)."""
    cards = list(queryset.select_related('sprint'))
    return {
        'total_de_cards': len(cards),
        'prazo_ao_solicitante': prazo_ao_solicitante(cards),
        'solicitacoes': solicitacoes_de_prazo(cards),
        'encaixes': encaixes(cards),
        'por_area': contagem_por(queryset, 'area'),
        'por_tipo': contagem_por(queryset, 'tipo'),
        'por_prioridade': contagem_por(queryset, 'prioridade'),
        'por_projeto': contagem_por_projeto(queryset),
    }
