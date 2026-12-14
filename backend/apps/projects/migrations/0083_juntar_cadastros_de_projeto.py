"""Um cadastro por projeto (PRD RF9). IRREVERSÍVEL: faça backup antes."""

from django.db import migrations

from apps.projects.juntar_projetos import juntar


def aplicar(apps, schema_editor):
    antes, depois = juntar(apps)
    if antes != depois:
        print(f'\n  [RF9] cadastros de projeto: {antes} -> {depois}')


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0082_projeto_segue_entre_sprints'),
        ('timeline', '__first__'),
    ]

    operations = [migrations.RunPython(aplicar)]
