"""Visão de capacidade (PRD RF4): o calendário por dev, sem HTTP.

Aqui mora só a conta: quais dias o calendário mostra, que intervalo cada card
ocupa, em qual linha de cada dev ele cai e quando o dev fica livre. A consulta e
os filtros ficam na view, que escopa por setor.
"""
import datetime as dt

from django.utils import timezone

from .feriados import e_dia_util, feriados_entre

# Cards que já começaram: valem as datas REAIS. Os demais valem as previstas.
EM_ANDAMENTO = ('em_desenvolvimento', 'parado_pendencias', 'em_homologacao')


def dias_uteis(inicio: dt.date, fim: dt.date) -> list[dt.date]:
    """Os dias úteis de `inicio` a `fim`, inclusive."""
    if fim < inicio:
        return []
    feriados = feriados_entre(inicio, fim)
    dias, dia = [], inicio
    while dia <= fim:
        if e_dia_util(dia, feriados):
            dias.append(dia)
        dia += dt.timedelta(days=1)
    return dias


# Nenhum calendário mostra mais colunas que isto (a sprint sistêmica dura ~100 anos).
MAXIMO_DE_DIAS = 60


def dias_do_periodo(periodo: str, hoje: dt.date) -> list[dt.date]:
    """Os dias úteis de um período do seletor do calendário (sem sprint).

    semana: segunda a sexta da semana de `hoje`; 15 e 30: dias CORRIDOS a partir de hoje, só os úteis
    contam; qualquer outra coisa (inclusive o padrão "7"): os próximos 7 dias úteis.
    """
    if periodo == 'semana':
        segunda = hoje - dt.timedelta(days=hoje.weekday())
        return dias_uteis(segunda, segunda + dt.timedelta(days=4))
    if periodo in ('15', '30'):
        return dias_uteis(hoje, hoje + dt.timedelta(days=int(periodo) - 1))
    return proximos_dias_uteis(hoje)


def proximos_dias_uteis(hoje: dt.date, quantos: int = 7) -> list[dt.date]:
    """Os próximos `quantos` dias úteis, contando hoje se for útil. Atravessa sprints."""
    # 30 dias de folga cobrem qualquer sequência de feriados.
    candidatos = dias_uteis(hoje, hoje + dt.timedelta(days=quantos * 3 + 30))
    return candidatos[:quantos]


def _dia(valor):
    if valor is None:
        return None
    if isinstance(valor, dt.datetime):
        if timezone.is_aware(valor):
            valor = timezone.localtime(valor)
        return valor.date()
    return valor


def intervalo_do_card(card, hoje=None):
    """(início, fim) do card como dias, ou None quando ele não tem datas para isso.

    Em andamento: as datas reais, com a data de fim prevista como socorro se o
    prazo real não foi posto. Demais: só as previstas. Com uma ponta só, o card
    ocupa aquele dia. Sem nenhuma, fica de fora do calendário (selo "sem data").

    Com `hoje`, o card EM ANDAMENTO que passou do prazo segue ocupando o dev até hoje: o prazo
    venceu, mas o trabalho não acabou, e é ele que ainda segura o dev (a cada dia o fim anda um
    dia). Sem isso o card ficava desenhado só até o dia que venceu, e o dev parecia livre
    justamente quando está mais enrolado. Card que nem começou (a desenvolver) não estica.
    """
    if card.status in EM_ANDAMENTO:
        inicio = _dia(card.data_inicio) or card.data_inicio_prevista
        fim = _dia(card.data_fim) or card.data_fim_prevista
    else:
        inicio, fim = card.data_inicio_prevista, card.data_fim_prevista
    inicio, fim = inicio or fim, fim or inicio
    if inicio is None:
        return None
    if hoje is not None and card.status in EM_ANDAMENTO:
        fim = max(fim, hoje)
    return (inicio, max(inicio, fim))


def campos_do_intervalo(card):
    """Os campos de data de onde `intervalo_do_card` tirou o início e o fim (None se a ponta
    não existe no card). É por eles que o encaixe empurra o card sem mudar o que ele usa."""
    if card.status in EM_ANDAMENTO:
        inicio = 'data_inicio' if card.data_inicio else (
            'data_inicio_prevista' if card.data_inicio_prevista else None)
        fim = 'data_fim' if card.data_fim else (
            'data_fim_prevista' if card.data_fim_prevista else None)
    else:
        inicio = 'data_inicio_prevista' if card.data_inicio_prevista else None
        fim = 'data_fim_prevista' if card.data_fim_prevista else None
    return inicio, fim


def distribuir_em_linhas(itens: list[dict]) -> list[dict]:
    """Põe cada item na primeira linha livre do dev: os que se sobrepõem no tempo
    ficam em linhas separadas ("em paralelo"). Os itens precisam de `inicio` e
    `fim` (dias). Devolve os mesmos itens, ordenados, com `linha` preenchida."""
    fim_de_cada_linha: list[dt.date] = []
    for item in sorted(itens, key=lambda i: (i['inicio'], i['fim'], i.get('id', 0))):
        for numero, termina in enumerate(fim_de_cada_linha):
            if item['inicio'] > termina:
                fim_de_cada_linha[numero] = item['fim']
                item['linha'] = numero
                break
        else:
            fim_de_cada_linha.append(item['fim'])
            item['linha'] = len(fim_de_cada_linha) - 1
    return sorted(itens, key=lambda i: (i['linha'], i['inicio']))


def livre_em(fins: list[dt.date], hoje: dt.date):
    """Quando o dev termina o último card. None = já está livre (nada a fazer, ou
    tudo que tinha já devia ter acabado)."""
    if not fins:
        return None
    ultimo = max(fins)
    return ultimo if ultimo >= hoje else None
