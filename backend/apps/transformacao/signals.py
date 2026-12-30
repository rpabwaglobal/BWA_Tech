"""O gancho do lado dos devs: mudou ou sumiu um card vinculado, a TD acompanha.

O movimento em massa de coluna usa `.update()`, que não dispara signal: ele chama
`passagem.ao_mudar_status` direto (`projects.views._move_project_cards_status`).
"""
import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_delete
from django.dispatch import receiver

from apps.projects.models import Card, CardLogEventType

from . import passagem, servicos
from .models import Iniciativa, VinculoCard

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Card, dispatch_uid='td_segue_card_dos_devs')
def card_mudou(sender, instance, created, raw=False, **kwargs):
    antes = getattr(instance, '_previous_status', None)
    if raw or created or not antes or antes == instance.status:
        return
    passagem.ao_mudar_status(
        instance, antes, instance.status, getattr(instance, '_request_user', None))


@receiver(pre_delete, sender=Card, dispatch_uid='td_guarda_vinculos_do_excluido')
def card_vai_sumir(sender, instance, **kwargs):
    # O vínculo cai em cascata antes do card: depois já não dá para saber de quem era.
    instance._td_vinculado_a = list(
        VinculoCard.objects.filter(card_id=instance.pk).values_list('iniciativa_id', flat=True))


@receiver(post_delete, sender=Card, dispatch_uid='td_segue_card_excluido')
def card_sumiu(sender, instance, **kwargs):
    for ini_pk in getattr(instance, '_td_vinculado_a', ()):
        try:
            with transaction.atomic():
                ini = Iniciativa.objects.select_related('card').filter(pk=ini_pk).first()
                if ini is None:
                    continue
                usuario = getattr(instance, '_request_user', None)
                servicos.registrar(ini.card, usuario, CardLogEventType.ATUALIZADO,
                                   f'Card dos devs excluído: "{instance.nome}"')
                passagem.sincronizar(ini_pk, usuario)
        except Exception:
            logger.exception('TD: falha ao seguir a exclusão do card %s', instance.nome)
