"""Encurta a frase de transferência já gravada na linha do tempo dos cards.

"Card transferido da sprint "A" para a sprint "B" ao finalizar a sprint anterior."
vira "Card transferido de "A" para "B".". Só muda a
redação; data e autor ficam. A troca é igual em todas as linhas, o que mantém
iguais os eventos repetidos que `reconstruir_historico_sprints` compara.
"""
import re

from django.db import migrations

ANTIGA = re.compile(
    r'^Card transferido da sprint "(.*)" para a sprint "(.*)" ao finalizar a sprint anterior\.$')


def encurtar(apps, schema_editor):
    CardLog = apps.get_model('projects', 'CardLog')
    mudadas = []
    for log in CardLog.objects.filter(
            tipo_evento='transferido_sprint',
            descricao__startswith='Card transferido da sprint ').iterator():
        achado = ANTIGA.match(log.descricao)
        if achado:
            origem, destino = achado.groups()
            log.descricao = f'Card transferido de "{origem}" para "{destino}".'
            mudadas.append(log)
    CardLog.objects.bulk_update(mudadas, ['descricao'], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0080_projeto_sprint_preenche'),
    ]

    operations = [
        migrations.RunPython(encurtar, migrations.RunPython.noop),
    ]
