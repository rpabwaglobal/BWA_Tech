"""RF9, etapa 1: preenche `Card.sprint` com a sprint do projeto de cada card.

Um UPDATE só, resolvido no banco. Não passa por `Card.save()` de propósito: não é
uma alteração do usuário e não deve gerar linha no log de mudanças (RF3) nem mexer
em `updated_at`. Reversível sem perda: a coluna é espelho, e `projeto.sprint`
continua sendo a verdade enquanto cada sprint tiver o seu projeto.
"""
from django.db import migrations
from django.db.models import OuterRef, Subquery


def preencher(apps, schema_editor):
    Card = apps.get_model('projects', 'Card')
    Project = apps.get_model('projects', 'Project')
    sprint_do_projeto = Project.objects.filter(pk=OuterRef('projeto_id')).values('sprint_id')[:1]
    Card.objects.filter(sprint__isnull=True).update(sprint_id=Subquery(sprint_do_projeto))


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0075_card_sprint'),
    ]

    operations = [
        migrations.RunPython(preencher, migrations.RunPython.noop),
    ]
