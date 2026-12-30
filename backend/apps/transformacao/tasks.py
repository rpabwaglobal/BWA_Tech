"""Tarefa diária da TD. O nome explícito desacopla a agenda do caminho do módulo."""
from celery import shared_task

from . import lembretes


@shared_task(name='transformacao.enviar_lembretes')
def enviar_lembretes() -> dict:
    return {'enviados': lembretes.enviar()}
