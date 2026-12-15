"""Avisa quem tem card com data salva de que as datas vão travar (PRD RF2).

Roda UMA vez, antes de publicar a versão que trava as datas: no dia da
publicação, o que já está preenchido deixa de se editar direto, e quem não
souber vai tropeçar no formulário. A decisão é do Robert (14/12/2026): cards que
já têm data ficam travados no dia da publicação, e os devs são avisados antes.

Sem `--executar` só conta quem receberia (ensaio). Com ele, manda uma notificação
por pessoa. Rodar duas vezes avisa duas vezes: não há controle de "já avisado".
"""
from django.core.management.base import BaseCommand
from django.db.models import Q

from apps.projects.models import CARD_STATUS_FECHADOS, Card, NotificationType
from apps.projects.notification_utils import send_notification

TITULO = 'As datas dos cards vão travar'
MENSAGEM = (
    'A partir de {quando}, a data já salva em um card (início, prazo de entrega e as '
    'datas previstas) não muda mais direto no card: use "Solicitar mudança de data", '
    'com o novo valor e o motivo. Você tem {n} card(s) com data salva.'
)


def responsaveis_com_data(Card=Card):
    """{usuário: quantidade de cards abertos com ao menos uma data salva}."""
    com_data = (Q(data_inicio__isnull=False) | Q(data_fim__isnull=False)
                | Q(data_inicio_prevista__isnull=False) | Q(data_fim_prevista__isnull=False))
    cards = (Card.objects.filter(com_data, responsavel__isnull=False, responsavel__is_active=True,
                                 projeto__is_system=False)
             .exclude(status__in=CARD_STATUS_FECHADOS)
             .values_list('responsavel_id', flat=True))
    contagem = {}
    for uid in cards:
        contagem[uid] = contagem.get(uid, 0) + 1
    return contagem


class Command(BaseCommand):
    help = 'Avisa os responsáveis com data salva de que as datas vão travar (RF2).'

    def add_arguments(self, parser):
        parser.add_argument('--quando', required=True,
                            help='Dia em que a trava passa a valer, como aparece no aviso (ex.: 18/12/2026).')
        parser.add_argument('--executar', action='store_true',
                            help='Envia as notificações. Sem isto, só conta.')

    def handle(self, *args, **opts):
        contagem = responsaveis_com_data()
        self.stdout.write(f'{len(contagem)} pessoa(s) com card aberto e data salva.')
        if not opts['executar']:
            self.stdout.write('Ensaio: nada enviado. Rode com --executar para avisar.')
            return
        for uid, n in contagem.items():
            send_notification(
                user_id=uid, tipo=NotificationType.CARD_UPDATED, titulo=TITULO,
                mensagem=MENSAGEM.format(quando=opts['quando'], n=n))
        self.stdout.write(self.style.SUCCESS(f'{len(contagem)} aviso(s) enviado(s).'))
