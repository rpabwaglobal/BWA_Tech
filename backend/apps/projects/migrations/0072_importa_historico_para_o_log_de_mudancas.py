from django.db import migrations

LOTE = 2000


def importar(apps, schema_editor):
    """Leva o histórico que já existe na Timeline para o log de mudanças (RF3).

    Cada `CardLog` vira uma linha com a ação "Histórico importado": o texto
    original da Timeline vai em `valor_novo`, e a data e o autor são preservados.
    A Timeline continua lendo o `CardLog`, que NÃO é apagado.

    Repetível: `origem_cardlog` é único, então rodar de novo não duplica (as linhas
    já importadas são puladas). Em lotes, para não carregar a tabela inteira.
    """
    CardLog = apps.get_model('projects', 'CardLog')
    CardMudanca = apps.get_model('projects', 'CardMudanca')
    ja = set(CardMudanca.objects.exclude(origem_cardlog=None).values_list('origem_cardlog', flat=True))
    lote = []
    qs = CardLog.objects.select_related('card', 'usuario').order_by('pk').iterator(chunk_size=LOTE)
    for log in qs:
        if log.pk in ja:
            continue
        u = log.usuario
        lote.append(CardMudanca(
            criado_em=log.data,
            card_pk=log.card_id, card_nome=log.card.nome,
            usuario_pk=u.pk if u else None,
            usuario_nome=(f'{u.first_name} {u.last_name}'.strip() or u.username) if u else 'Sistema',
            campo='historico', campo_rotulo=log.get_tipo_evento_display(),
            valor_anterior='', valor_novo=log.descricao,
            acao='historico_importado', origem_cardlog=log.pk,
        ))
        if len(lote) >= LOTE:
            CardMudanca.objects.bulk_create(lote)
            lote = []
    if lote:
        CardMudanca.objects.bulk_create(lote)


class Migration(migrations.Migration):

    dependencies = [
        ('projects', '0071_log_de_mudancas_do_card'),
    ]

    operations = [
        # Sem reversão: o gatilho de imutabilidade impede apagar as linhas, e
        # desfazer a importação não faz sentido (o CardLog original continua lá).
        migrations.RunPython(importar, migrations.RunPython.noop),
    ]
