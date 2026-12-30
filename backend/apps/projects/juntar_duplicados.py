"""Junta um card duplicado no card que fica (15/12/2026).

Dois cards do mesmo projeto, sprint, nome e responsável que são o mesmo trabalho
lançado duas vezes (caso real: 2517 e 2529, "Inteligência Contábil - Layout", sprint
14.26, com a mesma descrição). Fica o card MAIS NOVO; o antigo deixa de existir, mas
não se perde: uma linha no log do que fica guarda quem ele era, as datas, o tempo de
desenvolvimento e cada linha do log dele.

Não é a mesma coisa que o histórico de sprints. Aquele liga o MESMO card em sprints
seguidas (a virada copia o card). Aqui os dois estão na MESMA sprint, e nada os ligou.

O que o comando se recusa a fazer, de propósito: apagar um duplicado que tenha algo
que a linha de log não carrega (score, anexo, pedido de feedback, pedido de data ou
de reabertura, evento, link, comentário). Apagar isso seria perder dado sem avisar.
"""
from django.db import transaction

from .models import Card, CardLog, CardLogEventType

# O que um duplicado PODE ter e ainda assim ser apagado: o log (vai para o card que
# fica, em texto) e a foto do histórico de sprints (o card que fica tem a dele).
PODE_TER = {'CardLog', 'CardSprintHistorico'}


class JuncaoRecusada(Exception):
    """O par não é uma duplicata segura de juntar; a mensagem diz o porquê."""


def _o_que_o_duplicado_tem_a_mais(duplicado):
    achados = []
    for rel in Card._meta.related_objects:
        if rel.related_model.__name__ in PODE_TER:
            continue
        n = rel.related_model.objects.filter(**{rel.field.name: duplicado}).count()
        if n:
            achados.append(f'{rel.related_model.__name__} ({n})')
    if duplicado.links:
        achados.append('links')
    if duplicado.card_comment:
        achados.append('comentário do card')
    return achados


def validar(base_pk, duplicado_pk):
    if base_pk == duplicado_pk:
        raise JuncaoRecusada('O card que fica e o duplicado são o mesmo.')
    cards = {c.pk: c for c in Card.objects.filter(pk__in=[base_pk, duplicado_pk])
             .select_related('projeto', 'sprint', 'responsavel')}
    for pk in (base_pk, duplicado_pk):
        if pk not in cards:
            raise JuncaoRecusada(f'O card {pk} não existe.')
    base, dup = cards[base_pk], cards[duplicado_pk]
    for campo in ('projeto_id', 'sprint_id', 'nome', 'responsavel_id'):
        if getattr(base, campo) != getattr(dup, campo):
            raise JuncaoRecusada(
                f'Não são o mesmo trabalho: {campo.removesuffix("_id")} difere '
                f'(card {base.pk} e card {dup.pk}).')
    if dup.created_at > base.created_at:
        raise JuncaoRecusada(
            f'O card {dup.pk} é mais novo que o {base.pk}. Fica o mais novo: inverta o par.')
    a_mais = _o_que_o_duplicado_tem_a_mais(dup)
    if a_mais:
        raise JuncaoRecusada(
            f'O card {dup.pk} tem dados que a junção perderia: {", ".join(a_mais)}.')
    return base, dup


def _data(d):
    from django.utils import timezone
    return timezone.localtime(d).strftime('%d/%m/%Y %H:%M') if d else '-'


def texto_do_log(base, dup):
    linhas = [
        f'Card duplicado #{dup.pk} juntado a este card (mesmo projeto, sprint, nome e responsável).',
        f'Duplicado: criado em {_data(dup.created_at)}, finalizado em {_data(dup.finalizado_em)}, '
        f'status {dup.get_status_display()}, {dup.dias_uteis_desenvolvimento or 0} dia(s) útil(eis) '
        f'de desenvolvimento.',
        'Log do card duplicado:',
    ]
    for log in dup.logs.order_by('data', 'id'):
        quem = log.usuario.get_full_name() if log.usuario_id else 'sistema'
        linhas.append(f'- {_data(log.data)} · {log.get_tipo_evento_display()} · {quem}: '
                      f'{log.descricao.replace(chr(10), " / ")}')
    return '\n'.join(linhas)


def juntar(base_pk, duplicado_pk, executar=False):
    """Valida e, com `executar`, grava o log no card que fica e apaga o duplicado."""
    base, dup = validar(base_pk, duplicado_pk)
    texto = texto_do_log(base, dup)
    if executar:
        with transaction.atomic():
            CardLog.objects.create(card=base, tipo_evento=CardLogEventType.ATUALIZADO,
                                   descricao=texto, usuario=None)
            # O aviso "Card Deletado" iria para o dev e para o gerente de um card que continua
            # existindo com o mesmo nome. O sinal respeita esta marca.
            # O vínculo com a Transformação Digital segue com o card que fica.
            dup.vinculos_td.exclude(
                iniciativa__in=base.vinculos_td.values('iniciativa')).update(card=base)
            dup._juncao_de_duplicado = True
            dup.delete()
    return {'base': base, 'duplicado': dup, 'texto': texto}
