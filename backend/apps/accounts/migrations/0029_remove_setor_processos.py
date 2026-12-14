"""Remove o setor "Processos" do catálogo.

Decisão do produto (dez/2026): a área não usa mais o sistema. Só apaga se o
setor estiver ocioso — sem usuário, sem card, sem projeto, sem sprint, sem
chamado e sem compartilhamento. Se alguma coisa ainda o referencia, a migração
NÃO apaga e deixa um aviso; apagar levaria junto, por CASCADE, o que estiver
pendurado nele.

Idempotente: sem o setor (já apagado, ou banco novo), não faz nada. Procura por
nome e por `is_system=False`: nunca toca em setor de sistema.
"""
from django.db import migrations


def remove(apps, schema_editor):
    Setor = apps.get_model('accounts', 'SetorCatalogo')
    setor = Setor.objects.filter(nome='Processos', is_system=False).first()
    if setor is None:
        return

    relacoes = [
        r for r in Setor._meta.related_objects
        if r.one_to_many or r.one_to_one or r.many_to_many
    ]
    em_uso = []
    for rel in relacoes:
        acessor = rel.get_accessor_name()
        if acessor is None:
            continue
        # O vínculo com o grupo do Geek Day é só "em que fila este setor cai"
        # (a migração geekday/0010 liga todo setor ao grupo único). Some junto,
        # sem perda — não conta como uso.
        if acessor in ('geekday_vinculo', 'geekday_grupos'):
            continue
        manager = getattr(setor, acessor)
        if rel.one_to_one:
            if manager is not None:
                em_uso.append(acessor)
        elif manager.exists():
            em_uso.append(acessor)

    if em_uso:
        print(f'\n  [accounts.0029] Setor "Processos" NAO removido: em uso ({", ".join(em_uso)}).')
        return
    setor.delete()


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0028_concede_manage_feriados'),
    ]

    operations = [
        migrations.RunPython(remove, migrations.RunPython.noop),
    ]
