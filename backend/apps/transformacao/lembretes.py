"""Lembretes automáticos ao Líder TD (RF-47), uma vez por dia.

Cada situação avisa UMA vez: a chave leva o que a identifica (a pendência, a entrada
na etapa, a data de implantação). Mudou o fato, a chave é outra e o aviso volta a
valer; a tarefa rodar duas vezes no mesmo dia não repete nada.
"""
import logging

from django.db import transaction
from django.utils import timezone

from . import regras, servicos
from .etapas import ENCERRADAS, IMPLANTADO, ROTULOS
from .models import Lembrete

logger = logging.getLogger(__name__)


def do_card(ini, hoje):
    """[(chave, título, mensagem)] do que está vencido hoje neste card."""
    etapa, nome = ini.card.status, ini.card.nome
    if etapa in ENCERRADAS:
        return []
    avisos = []
    for p in regras.pendencias_bloqueantes(ini):
        dias = (hoje - p.aberta_em).days
        if dias > regras.PRAZOS['pendencia']:
            avisos.append((
                f'pendencia:{p.pk}:{p.aberta_em}', 'Pendência bloqueante sem resposta',
                f'{p.codigo} de "{nome}" está aberta há {dias} dias, esperando {p.de_quem}.'))

    # Em Implantado o que se espera é a medição, que tem lembretes próprios: 14 dias
    # ali não é estar parado.
    parado = (hoje - timezone.localtime(ini.etapa_desde).date()).days
    if etapa != IMPLANTADO and parado > regras.PRAZOS['sem_movimento']:
        avisos.append((
            f'parado:{ini.etapa_desde:%Y-%m-%dT%H:%M:%S}', 'Card parado na mesma etapa',
            f'"{nome}" está em {ROTULOS[etapa]} há {parado} dias.'))

    # Só a revisão mais adiantada: card que já chega com 90 dias não recebe também a de 30.
    revisao = regras.revisao(ini, hoje)
    if revisao and revisao['situacao'] != 'feita':
        for prazo in ('revisao_90', 'revisao_30'):
            if revisao['dias'] >= regras.PRAZOS[prazo]:
                avisos.append((
                    f'{prazo}:{ini.data_implantacao}',
                    f'Revisão de {regras.PRAZOS[prazo]} dias do ganho',
                    f'"{nome}" foi implantado há {revisao["dias"]} dias e ainda não tem as horas '
                    'medidas. Registre o ganho realizado.'))
                break
    return avisos


def enviar(hoje=None):
    """Manda os lembretes que ainda não foram. Devolve quantos saíram."""
    hoje = hoje or timezone.localdate()
    enviados = 0
    for ini in servicos.consulta().exclude(card__status__in=ENCERRADAS):
        try:
            for chave, titulo, mensagem in do_card(ini, hoje):
                # A trava é o índice único: grava e avisa juntos, ou nenhum dos dois.
                with transaction.atomic():
                    _l, novo = Lembrete.objects.get_or_create(iniciativa=ini, chave=chave)
                    if novo:
                        servicos.avisar_lider(ini.card, titulo, mensagem)
                        enviados += 1
        except Exception:
            logger.exception('TD: falha ao enviar os lembretes do card %s', ini.pk)
    return enviados
