"""RF11: junta todos os grupos do Geek Day num só.

Antes cada setor era o próprio grupo (ou o admin juntava alguns). Agora a lista
é única. Esta migração leva os dados existentes para o grupo mais antigo — em
produção, o "Geek Day", que é o que tem o ciclo corrente da casa.

Idempotente e SEM id fixo: o sobrevivente é "o grupo de menor pk" e os demais
são achados por exclusão. Rodar de novo, ou rodar num banco que nunca teve dois
grupos (instalação nova, teste), não faz nada.

O que acontece com cada grupo que sobra (G):
  1. os setores dele passam para o sobrevivente (o vínculo é OneToOne no setor,
     então é um UPDATE do `grupo`, sem risco de duplicar);
  2. os sorteios do CICLO CORRENTE de G entram no ciclo corrente do
     sobrevivente. É isto que impede quem já apresentou de apresentar de novo
     logo depois da união; as datas (`data_sorteio`) ficam como estavam;
  3. os sorteios de ciclos ANTERIORES de G mudam de grupo mas mantêm o número
     do ciclo — são histórico, e não participam de "quem já foi sorteado no
     ciclo atual";
  4. G é apagado (a FK do sorteio é PROTECT, e a essa altura ele já não tem
     nenhum).
Por fim, todo setor do catálogo sem vínculo é ligado ao sobrevivente, para que
`usuarios_do_grupo` encontre as pessoas deles.

Sem reversa: separar de volta exigiria saber de que grupo cada sorteio veio, e
essa informação não é guardada. O dump feito antes é o caminho de volta.
"""
from django.db import migrations


def unifica(apps, schema_editor):
    Grupo = apps.get_model('geekday', 'GeekDayGrupo')
    Vinculo = apps.get_model('geekday', 'GeekDayGrupoSetor')
    Draw = apps.get_model('geekday', 'GeekDayDraw')
    Setor = apps.get_model('accounts', 'SetorCatalogo')

    sobrevivente = Grupo.objects.order_by('pk').first()
    if sobrevivente is None:
        return

    for grupo in Grupo.objects.exclude(pk=sobrevivente.pk).order_by('pk'):
        Vinculo.objects.filter(grupo=grupo).update(grupo=sobrevivente)
        Draw.objects.filter(grupo=grupo, cycle=grupo.current_cycle).update(
            grupo=sobrevivente, cycle=sobrevivente.current_cycle)
        Draw.objects.filter(grupo=grupo).update(grupo=sobrevivente)
        grupo.delete()

    ja_vinculados = Vinculo.objects.values_list('setor_id', flat=True)
    for setor in Setor.objects.exclude(pk__in=ja_vinculados):
        Vinculo.objects.create(grupo=sobrevivente, setor=setor)


class Migration(migrations.Migration):

    dependencies = [
        ('geekday', '0009_geekdayexcluido'),
        ('accounts', '0016_seed_setor_padrao'),
    ]

    operations = [
        migrations.RunPython(unifica, migrations.RunPython.noop),
    ]
