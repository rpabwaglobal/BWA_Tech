"""RF9, etapa 2: registra a sprint em que cada linha de projeto existe hoje.

Feito antes de juntar os cadastros: depois da junção não há mais como saber. Para
sprint já encerrada, grava a descrição e o arquivamento de agora, que é o que há.
Separada da 0079 porque o Postgres não aceita inserir na mesma transação que ainda
vai criar as chaves da tabela.
"""
from django.db import migrations


def registrar(apps, schema_editor):
    Project = apps.get_model('projects', 'Project')
    ProjetoSprint = apps.get_model('projects', 'ProjetoSprint')
    ProjetoSprint.objects.bulk_create(
        [
            ProjetoSprint(
                projeto_id=p['id'], sprint_id=p['sprint_id'],
                descricao=p['descricao'] or '', arquivado=p['arquivado'])
            for p in Project.objects.values('id', 'sprint_id', 'descricao', 'arquivado')
        ],
        ignore_conflicts=True,
        batch_size=500,
    )


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0079_projeto_sprint'),
    ]

    operations = [
        migrations.RunPython(registrar, migrations.RunPython.noop),
    ]
