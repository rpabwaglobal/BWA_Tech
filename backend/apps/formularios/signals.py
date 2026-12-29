"""Card aberto a partir de uma demanda de processos: status e prazo seguem para o Portal."""
import logging

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from rest_framework.exceptions import APIException

from apps.projects.models import Card

from . import portal_demandas

logger = logging.getLogger(__name__)
_CAMPOS = ('status', 'data_fim_prevista')


@receiver(pre_save, sender=Card, dispatch_uid='demanda_processos_antes')
def guardar_o_anterior(sender, instance, **kwargs):
    if not instance.demanda_processos:
        return
    anterior = Card.objects.filter(pk=instance.pk).values_list(*_CAMPOS).first() if instance.pk else None
    instance._andamento_mudou = anterior != tuple(getattr(instance, c) for c in _CAMPOS)


@receiver(post_save, sender=Card, dispatch_uid='demanda_processos_depois')
def avisar_o_portal(sender, instance, **kwargs):
    if not getattr(instance, '_andamento_mudou', False):
        return
    instance._andamento_mudou = False

    def enviar():
        try:
            portal_demandas.enviar_andamento(instance)
        except APIException as erro:
            # A tarefa periódica reenvia.
            logger.warning('Andamento do card %s não enviado: %s', instance.pk, erro.detail)

    transaction.on_commit(enviar)
