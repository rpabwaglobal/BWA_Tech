"""BUG2: marca como lidos os avisos de prazo de cards de sprint FINALIZADA.

A tarefa `check_card_deadlines` varria o sistema inteiro e, em produção, gerou
mais de 357 mil avisos de "Card Atrasado" (~2.250 por dia), quase todos de
cards que ficaram abertos em sprints já encerradas. O código já não gera mais
isso; esta migração limpa o que ficou acumulado no sino.

Marca como LIDA, e não apaga: é reversível na prática (nada se perde) e não
mexe no histórico. Só os quatro tipos de aviso de PRAZO, e só de cards de sprint
finalizada — aviso de card da sprint em andamento continua como estava, e os
demais tipos (card movido, criado, etc.) não são tocados.

`Notification.card_id` é um inteiro solto (não é FK), por isso o filtro vai por
subconsulta de ids. Idempotente: rodar de novo não acha mais nada a marcar.
Sem reversa: não há como saber quais já estavam lidas antes.
"""
from django.db import migrations

TIPOS_DE_PRAZO = ['card_overdue', 'card_due_24h', 'card_due_1h', 'card_due_10min']


def marca_como_lidas(apps, schema_editor):
    Notification = apps.get_model('projects', 'Notification')
    Card = apps.get_model('projects', 'Card')
    de_sprint_finalizada = Card.objects.filter(
        projeto__sprint__finalizada=True).values('id')
    Notification.objects.filter(
        lida=False,
        tipo__in=TIPOS_DE_PRAZO,
        card_id__in=de_sprint_finalizada,
    ).update(lida=True)


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0068_feriado_dia_de_santos_reis'),
    ]

    operations = [
        migrations.RunPython(marca_como_lidas, migrations.RunPython.noop),
    ]
